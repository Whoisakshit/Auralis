"""
XLS-R 300M + AASIST Voice Anti-Spoofing Architecture
----------------------------------------------------
Combines:
  1. Front-end: facebook/wav2vec2-xls-r-300m (1024-dim frame-level speech
     representations at ~50 Hz, cross-lingual including Hindi).
  2. Back-end:  AASIST (Audio Anti-Spoofing using Integrated Spectro-Temporal
     Graph Attention Networks) operating on projected XLS-R representations.

Class mapping (fixed):
  0 -> REAL (bonafide human speech)
  1 -> FAKE (spoofed / AI-cloned / synthetic speech)
"""

import torch
import torch.nn as nn
import torch.nn.functional as F
from transformers import Wav2Vec2Config, Wav2Vec2Model


class GraphAttentionLayer(nn.Module):
    """Graph Attention Network layer (GAT) over node embeddings."""

    def __init__(self, in_dim: int, out_dim: int, temperature: float = 1.0):
        super().__init__()
        self.proj = nn.Linear(in_dim, out_dim, bias=False)
        self.att_proj = nn.Linear(out_dim, out_dim)
        self.att_vec = nn.Parameter(torch.empty(out_dim, 1))
        nn.init.xavier_uniform_(self.att_vec)

        self.bn = nn.BatchNorm1d(out_dim)
        self.act = nn.SELU(inplace=True)
        self.temperature = temperature

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # x: (B, N, in_dim)
        h = self.proj(x)  # (B, N, out_dim)
        b, n, d = h.shape

        # Pairwise node interaction: (B, N, N, d)
        h_i = h.unsqueeze(2).expand(b, n, n, d)
        h_j = h.unsqueeze(1).expand(b, n, n, d)
        e = torch.tanh(self.att_proj(h_i * h_j))
        attn = torch.matmul(e, self.att_vec).squeeze(-1) / self.temperature
        attn = F.softmax(attn, dim=-1)

        out = torch.bmm(attn, h) + h  # residual connection
        out = self.bn(out.transpose(1, 2)).transpose(1, 2)
        return self.act(out)


class GraphPool(nn.Module):
    """Top-k differentiable graph pooling layer."""

    def __init__(self, k_ratio: float, in_dim: int):
        super().__init__()
        self.k_ratio = k_ratio
        self.score_proj = nn.Linear(in_dim, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # x: (B, N, D)
        n = x.size(1)
        k = max(1, int(n * self.k_ratio))
        scores = torch.sigmoid(self.score_proj(x).squeeze(-1))  # (B, N)
        topk_scores, topk_idx = torch.topk(scores, k, dim=1)
        idx_expanded = topk_idx.unsqueeze(-1).expand(-1, -1, x.size(-1))
        pooled = torch.gather(x, 1, idx_expanded)
        return pooled * topk_scores.unsqueeze(-1)


class HtrgGraphAttentionLayer(nn.Module):
    """Heterogeneous Graph Attention Layer fusing spectral & temporal nodes + master node."""

    def __init__(self, in_dim: int, out_dim: int, temperature: float = 1.0):
        super().__init__()
        self.proj_type1 = nn.Linear(in_dim, out_dim, bias=False)
        self.proj_type2 = nn.Linear(in_dim, out_dim, bias=False)
        self.att_proj = nn.Linear(out_dim, out_dim)
        self.att_vec = nn.Parameter(torch.empty(out_dim, 1))
        nn.init.xavier_uniform_(self.att_vec)

        self.master_proj = nn.Linear(out_dim, out_dim)
        self.bn = nn.BatchNorm1d(out_dim)
        self.act = nn.SELU(inplace=True)
        self.temperature = temperature

    def forward(
        self, x1: torch.Tensor, x2: torch.Tensor, master: torch.Tensor
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        h1 = self.proj_type1(x1)
        h2 = self.proj_type2(x2)
        h = torch.cat([h1, h2], dim=1)  # (B, N1+N2, D)

        b, n, d = h.shape
        h_i = h.unsqueeze(2).expand(b, n, n, d)
        h_j = h.unsqueeze(1).expand(b, n, n, d)
        e = torch.tanh(self.att_proj(h_i * h_j))
        attn = torch.matmul(e, self.att_vec).squeeze(-1) / self.temperature
        attn = F.softmax(attn, dim=-1)

        out = torch.bmm(attn, h) + h
        out = self.bn(out.transpose(1, 2)).transpose(1, 2)
        out = self.act(out)

        n1 = x1.size(1)
        out1, out2 = out[:, :n1, :], out[:, n1:, :]

        # Update master node by attending over all heterogeneous nodes
        m_ctx = out.mean(dim=1, keepdim=True)
        master_out = self.act(self.master_proj(m_ctx) + master)
        return out1, out2, master_out


class AASISTBackend(nn.Module):
    """
    AASIST spectro-temporal graph attention backend operating on XLS-R 300M
    hidden states (B, T, 1024).
    """

    def __init__(self, input_dim: int = 1024, hidden_dim: int = 64, num_classes: int = 2):
        super().__init__()
        # Down-project 1024-dim XLS-R representations into compact spectro-temporal map
        self.ll = nn.Linear(input_dim, 128)
        self.first_bn = nn.BatchNorm2d(1)
        self.selu = nn.SELU(inplace=True)

        # Residual conv encoder to extract local spectro-temporal patterns
        self.conv1 = nn.Conv2d(1, 32, kernel_size=(3, 3), padding=1)
        self.bn1 = nn.BatchNorm2d(32)
        self.conv2 = nn.Conv2d(32, hidden_dim, kernel_size=(3, 3), padding=1)
        self.bn2 = nn.BatchNorm2d(hidden_dim)

        # Spectral & Temporal Graph Attention branches
        self.gat_s = GraphAttentionLayer(hidden_dim, hidden_dim, temperature=2.0)
        self.pool_s = GraphPool(0.5, hidden_dim)

        self.gat_t = GraphAttentionLayer(hidden_dim, hidden_dim, temperature=2.0)
        self.pool_t = GraphPool(0.5, hidden_dim)

        # Heterogeneous graph fusion (2 parallel branches)
        self.master1 = nn.Parameter(torch.randn(1, 1, hidden_dim))
        self.master2 = nn.Parameter(torch.randn(1, 1, hidden_dim))

        self.htrg1 = HtrgGraphAttentionLayer(hidden_dim, hidden_dim, temperature=1.0)
        self.pool_h1 = GraphPool(0.5, hidden_dim)
        self.htrg2 = HtrgGraphAttentionLayer(hidden_dim, hidden_dim, temperature=1.0)

        # Readout: 5 pooled vectors * hidden_dim -> logits
        self.drop = nn.Dropout(0.3)
        self.out_layer = nn.Linear(hidden_dim * 5, num_classes)

    def forward(self, ssl_features: torch.Tensor) -> torch.Tensor:
        # ssl_features: (B, T, 1024)
        x = self.selu(self.ll(ssl_features))  # (B, T, 128)
        x = x.transpose(1, 2).unsqueeze(1)  # (B, 1, 128, T)
        x = self.selu(self.first_bn(x))

        # Spectro-temporal conv encoder
        x = self.selu(self.bn1(self.conv1(x)))
        x = F.max_pool2d(x, kernel_size=(2, 1))  # (B, 32, 64, T)
        x = self.selu(self.bn2(self.conv2(x)))
        x = F.max_pool2d(x, kernel_size=(2, 2))  # (B, hidden_dim, 32, T//2)

        # Spectral nodes: max over time -> (B, S, C)
        e_s = x.amax(dim=3).transpose(1, 2)
        e_s = self.pool_s(self.gat_s(e_s))

        # Temporal nodes: max over frequency -> (B, T', C)
        e_t = x.amax(dim=2).transpose(1, 2)
        e_t = self.pool_t(self.gat_t(e_t))

        b = ssl_features.size(0)
        m1 = self.master1.expand(b, -1, -1)
        m2 = self.master2.expand(b, -1, -1)

        # Heterogeneous graph attention
        s1, t1, m1 = self.htrg1(e_s, e_t, m1)
        s1 = self.pool_h1(s1)
        t1 = self.pool_h1(t1)

        s2, t2, m2 = self.htrg2(s1, t1, m2)

        # Global readout (max + mean pooling)
        out_s = torch.max(s2, dim=1).values
        out_t = torch.max(t2, dim=1).values
        out_s_mean = torch.mean(s2, dim=1)
        out_t_mean = torch.mean(t2, dim=1)
        out_m = m2.squeeze(1)

        feat = torch.cat([out_s, out_t, out_s_mean, out_t_mean, out_m], dim=1)
        feat = self.drop(feat)
        return self.out_layer(feat)


class XLSR_AASIST(nn.Module):
    """End-to-end XLS-R 300M + AASIST anti-spoofing classifier."""

    ID2LABEL = {0: "REAL", 1: "FAKE"}
    LABEL2ID = {"REAL": 0, "FAKE": 1}

    def __init__(self, ssl_model: Wav2Vec2Model):
        super().__init__()
        self.ssl_model = ssl_model
        hidden_size = getattr(ssl_model.config, "hidden_size", 1024)
        self.backend = AASISTBackend(input_dim=hidden_size, hidden_dim=64, num_classes=2)

    @classmethod
    def from_pretrained_xlsr(
        cls,
        xlsr_model_name: str = "facebook/wav2vec2-xls-r-300m",
        local_files_only: bool = False,
    ) -> "XLSR_AASIST":
        ssl_model = Wav2Vec2Model.from_pretrained(
            xlsr_model_name,
            local_files_only=local_files_only,
        )
        return cls(ssl_model)

    @classmethod
    def from_random_xlsr_config(cls) -> "XLSR_AASIST":
        """Offline/fallback initializer when HF weights cannot be downloaded."""
        config = Wav2Vec2Config(
            hidden_size=1024,
            num_hidden_layers=24,
            num_attention_heads=16,
            intermediate_size=4096,
        )
        return cls(Wav2Vec2Model(config))

    def forward(
        self,
        input_values: torch.Tensor,
        attention_mask: torch.Tensor | None = None,
    ) -> torch.Tensor:
        outputs = self.ssl_model(
            input_values=input_values,
            attention_mask=attention_mask,
        )
        return self.backend(outputs.last_hidden_state)

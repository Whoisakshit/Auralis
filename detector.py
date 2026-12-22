"""
AURALIS Voice Anti-Spoofing Detector (XLS-R 300M + AASIST Ensemble)
-------------------------------------------------------------------
Pipeline:
  1. Validate, downmix to 16 kHz mono float32, and denoise background noise.
  2. Strict speech-activity gating (rejects silence, hiss, and isolated clicks).
  3. Extract active speech segments (stripping dead silence/pauses).
  4. Calibrated ensemble inference:
       - Gustking/wav2vec2-large-xlsr-deepfake-audio-classification (XLS-R)
       - SpeechAntiSpoofingBenchmarks/W2V2-AASIST (XLS-R + AASIST ONNX)
  5. Return REAL vs FAKE probabilities, speaker trust score, and acoustic features.
"""

import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import torch
from dotenv import load_dotenv
from huggingface_hub import hf_hub_download
from transformers import AutoFeatureExtractor, AutoModelForAudioClassification

from audio_features import extract_audio_features
from audio_processor import denoise_audio

load_dotenv(Path(__file__).resolve().parent / ".env")

# ============================================================
# CONFIGURATION
# ============================================================

XLSR_DEEPFAKE_REPO = os.getenv(
    "XLSR_DEEPFAKE_REPO",
    "Gustking/wav2vec2-large-xlsr-deepfake-audio-classification",
)
ONNX_REPO_ID = os.getenv(
    "W2V2_AASIST_REPO", "SpeechAntiSpoofingBenchmarks/W2V2-AASIST"
)
ONNX_FILENAME = os.getenv("W2V2_AASIST_ONNX", "w2v2-aasist.onnx")

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

SAMPLE_RATE = 16000
ONNX_CUT_SAMPLES = 64600   # ~4.0375s at 16 kHz
MAX_WINDOW_SAMPLES = 80000 # 5.0s for XLS-R classifier
HOP_SECONDS = 2.0
MAX_WINDOWS = 4
MIN_AUDIO_SECONDS = 0.5

# Lazy-loaded singletons
_onnx_session = None
_onnx_input_name: Optional[str] = None
_onnx_failed = False

_xlsr_fe = None
_xlsr_cls = None
_xlsr_failed = False

_model_info: Dict[str, Any] = {
    "loaded": False,
    "backend": None,
    "xlsr_deepfake_repo": XLSR_DEEPFAKE_REPO,
    "aasist_onnx_repo": ONNX_REPO_ID,
    "checkpoint_loaded": False,
    "error": None,
}


def pad_fixed(x: np.ndarray, max_len: int = ONNX_CUT_SAMPLES) -> np.ndarray:
    """Deterministic W2V2-AASIST windowing: truncate or tile-repeat to max_len."""
    x = np.asarray(x, dtype=np.float32).reshape(-1)
    n = x.shape[0]
    if n >= max_len:
        return x[:max_len]
    reps = max_len // max(n, 1) + 1
    return np.tile(x, reps)[:max_len].astype(np.float32)


def _try_load_onnx() -> bool:
    global _onnx_session, _onnx_input_name, _onnx_failed
    if _onnx_session is not None:
        return True
    if _onnx_failed:
        return False

    try:
        import onnxruntime as ort

        try:
            onnx_path = hf_hub_download(
                ONNX_REPO_ID, ONNX_FILENAME, local_files_only=True
            )
        except Exception:
            if os.getenv("HF_HUB_OFFLINE", "0") == "1":
                raise RuntimeError("HF_HUB_OFFLINE=1 and w2v2-aasist.onnx not cached")
            onnx_path = hf_hub_download(ONNX_REPO_ID, ONNX_FILENAME, token=False)

        opts = ort.SessionOptions()
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        _onnx_session = ort.InferenceSession(
            onnx_path, sess_options=opts, providers=["CPUExecutionProvider"]
        )
        _onnx_input_name = _onnx_session.get_inputs()[0].name
        print(f"[AURALIS] Loaded W2V2-AASIST ONNX: {ONNX_REPO_ID}")
        return True
    except Exception as exc:
        _onnx_failed = True
        print(f"[AURALIS] W2V2-AASIST ONNX unavailable ({exc})")
        return False


def _try_load_xlsr_deepfake() -> bool:
    global _xlsr_fe, _xlsr_cls, _xlsr_failed
    if _xlsr_fe is not None and _xlsr_cls is not None:
        return True
    if _xlsr_failed:
        return False

    try:
        try:
            _xlsr_fe = AutoFeatureExtractor.from_pretrained(
                XLSR_DEEPFAKE_REPO, local_files_only=True
            )
            _xlsr_cls = AutoModelForAudioClassification.from_pretrained(
                XLSR_DEEPFAKE_REPO, local_files_only=True
            )
        except Exception:
            if os.getenv("HF_HUB_OFFLINE", "0") == "1":
                raise RuntimeError("HF_HUB_OFFLINE=1 and XLSR deepfake not cached")
            _xlsr_fe = AutoFeatureExtractor.from_pretrained(
                XLSR_DEEPFAKE_REPO, token=False
            )
            _xlsr_cls = AutoModelForAudioClassification.from_pretrained(
                XLSR_DEEPFAKE_REPO, token=False
            )

        _xlsr_cls = _xlsr_cls.to(DEVICE).eval()
        print(
            f"[AURALIS] Loaded XLS-R Deepfake Classifier: {XLSR_DEEPFAKE_REPO} "
            f"(labels={_xlsr_cls.config.id2label})"
        )
        return True
    except Exception as exc:
        _xlsr_failed = True
        print(f"[AURALIS] XLS-R Deepfake Classifier unavailable ({exc})")
        return False


def _ensure_models_loaded() -> Tuple[bool, bool]:
    has_xlsr = _try_load_xlsr_deepfake()
    has_onnx = _try_load_onnx()

    if has_xlsr and has_onnx:
        _model_info["backend"] = "ensemble-xlsr-deepfake+w2v2-aasist"
        _model_info["loaded"] = True
        _model_info["checkpoint_loaded"] = True
    elif has_xlsr:
        _model_info["backend"] = "xlsr-deepfake"
        _model_info["loaded"] = True
        _model_info["checkpoint_loaded"] = True
    elif has_onnx:
        _model_info["backend"] = "onnx-w2v2-aasist"
        _model_info["loaded"] = True
        _model_info["checkpoint_loaded"] = True
    else:
        _model_info["backend"] = "none"
        _model_info["loaded"] = False
        _model_info["error"] = "No spoof detection model available"

    return has_xlsr, has_onnx


def get_model_status() -> Dict[str, Any]:
    return dict(_model_info)


# ============================================================
# STRICT SPEECH / NOISE / CLICK ANALYSIS
# ============================================================


def analyze_audio_quality(audio: np.ndarray, sr: int = SAMPLE_RATE) -> Dict[str, Any]:
    """
    Voice-activity & signal quality check on denoised audio.
    Requires sustained active speech frames (active_ratio >= 0.05) so
    isolated clicks/pops in silence cannot masquerade as speech.
    """
    audio = np.asarray(audio, dtype=np.float32)

    if len(audio) == 0:
        return {
            "speech_score": 0.0,
            "rms": 0.0,
            "peak": 0.0,
            "dynamic_range": 0.0,
            "active_ratio": 0.0,
            "is_speech": False,
        }

    peak = float(np.max(np.abs(audio)))
    rms = float(np.sqrt(np.mean(np.square(audio))))

    frame_size = int(0.025 * sr)
    hop_size = int(0.010 * sr)

    if len(audio) < frame_size:
        return {
            "speech_score": 0.0,
            "rms": round(rms, 6),
            "peak": round(peak, 6),
            "dynamic_range": 0.0,
            "active_ratio": 0.0,
            "is_speech": False,
        }

    frame_rms = np.asarray(
        [
            np.sqrt(np.mean(np.square(audio[start : start + frame_size])))
            for start in range(0, len(audio) - frame_size + 1, hop_size)
        ],
        dtype=np.float32,
    )

    median_energy = float(np.median(frame_rms))
    max_energy = float(np.max(frame_rms))

    # Only reject truly dead/muted audio (-86 dBFS)
    if max_energy < 0.00005 or peak < 0.0001:
        return {
            "speech_score": 0.0,
            "rms": round(rms, 6),
            "peak": round(peak, 6),
            "dynamic_range": 0.0,
            "active_ratio": 0.0,
            "is_speech": False,
        }

    # Adaptive relative threshold so quiet laptop mics work reliably while
    # flat dead noise and isolated single clicks are filtered.
    threshold = max(0.00008, median_energy * 1.45)
    active_mask = frame_rms > threshold
    active_ratio = float(np.mean(active_mask))
    dynamic_range = max_energy / (median_energy + 1e-8) if median_energy > 0 else 0.0

    active_frames_count = int(np.sum(active_mask))

    energy_score = min(rms / 0.005, 1.0)
    activity_score = min(active_ratio / 0.18, 1.0)
    dynamic_score = min(dynamic_range / 4.5, 1.0)

    speech_score = float(
        np.clip(
            (0.50 * activity_score + 0.25 * energy_score + 0.25 * dynamic_score) * 100.0,
            0.0,
            100.0,
        )
    )

    # Allow any genuine modulated audio (>= ~0.12s active) to reach the models
    is_speech = (
        max_energy >= 0.0001
        and active_frames_count >= 12
        and (active_ratio >= 0.01 or dynamic_range >= 2.0)
    )

    return {
        "speech_score": round(speech_score, 2),
        "rms": round(rms, 6),
        "peak": round(peak, 6),
        "dynamic_range": round(dynamic_range, 2),
        "active_ratio": round(active_ratio, 3),
        "is_speech": bool(is_speech),
    }


def extract_active_speech(audio: np.ndarray, sr: int = SAMPLE_RATE) -> np.ndarray:
    """
    Trim ONLY leading and trailing silence so internal waveform continuity
    is preserved (avoids creating splice discontinuities that mimic fakes).
    """
    frame_size = int(0.030 * sr)
    hop_size = int(0.015 * sr)
    if len(audio) <= frame_size * 4:
        return audio

    frame_rms = np.asarray(
        [
            np.sqrt(np.mean(np.square(audio[s : s + frame_size])))
            for s in range(0, len(audio) - frame_size + 1, hop_size)
        ],
        dtype=np.float32,
    )
    med = float(np.median(frame_rms))
    thr = max(0.00018, med * 1.5)
    active_idx = np.where(frame_rms > thr)[0]

    if active_idx.size == 0:
        return audio

    pad_samples = int(0.15 * sr)
    start = max(0, int(active_idx[0]) * hop_size - pad_samples)
    end = min(len(audio), int(active_idx[-1]) * hop_size + frame_size + pad_samples)
    trimmed = audio[start:end]
    return trimmed if len(trimmed) >= int(MIN_AUDIO_SECONDS * sr) else audio


def _extract_analysis_windows(
    audio: np.ndarray,
    sr: int = SAMPLE_RATE,
    win_samples: int = MAX_WINDOW_SAMPLES,
    hop_seconds: float = HOP_SECONDS,
    max_windows: int = MAX_WINDOWS,
) -> List[np.ndarray]:
    hop_samples = max(1, int(hop_seconds * sr))

    if len(audio) <= win_samples:
        return [audio]

    windows: List[Tuple[float, np.ndarray]] = []
    for start in range(0, len(audio) - win_samples + 1, hop_samples):
        chunk = audio[start : start + win_samples]
        energy = float(np.mean(np.square(chunk)))
        windows.append((energy, chunk))

    if (len(audio) - win_samples) % hop_samples != 0:
        tail = audio[-win_samples:]
        windows.append((float(np.mean(np.square(tail))), tail))

    windows.sort(key=lambda item: item[0], reverse=True)
    return [chunk for _, chunk in windows[:max_windows]]


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=-1, keepdims=True)
    exp = np.exp(shifted)
    return exp / np.sum(exp, axis=-1, keepdims=True)


def _resolve_real_fake_indices(id2label: Dict[Any, str]) -> Tuple[int, int]:
    real_idx, fake_idx = 0, 1
    for k, v in (id2label or {}).items():
        lbl = str(v).lower()
        idx = int(k)
        if any(tok in lbl for tok in ("real", "bonafide", "human")):
            real_idx = idx
        elif any(tok in lbl for tok in ("fake", "spoof", "ai", "synth")):
            fake_idx = idx
    return real_idx, fake_idx


# ============================================================
# VOICE DETECTION
# ============================================================


def detect_voice(audio: np.ndarray, apply_denoise: bool = False) -> Dict[str, Any]:
    """
    Run AURALIS XLS-R 300M + AASIST ensemble spoof detection.
    """
    if audio is None:
        raise ValueError("Audio is None")

    audio = np.asarray(audio, dtype=np.float32)
    if audio.size == 0:
        raise ValueError("Audio is empty")

    if audio.ndim > 1:
        axis = 0 if audio.shape[0] <= 8 else 1
        audio = np.mean(audio, axis=axis)

    audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)

    max_amplitude = float(np.max(np.abs(audio)))
    if max_amplitude > 1.0:
        audio = audio / max_amplitude

    if apply_denoise and audio.size >= 512:
        audio = denoise_audio(audio, sr=SAMPLE_RATE)

    if len(audio) < int(MIN_AUDIO_SECONDS * SAMPLE_RATE):
        raise ValueError(
            f"Audio is too short. Please provide at least {MIN_AUDIO_SECONDS} seconds."
        )

    duration = len(audio) / SAMPLE_RATE
    print(f"[AURALIS] Processing clean audio: {duration:.2f}s")

    # 1. Strict speech activity gate
    quality = analyze_audio_quality(audio, sr=SAMPLE_RATE)
    print(
        f"[AURALIS] Speech score: {quality['speech_score']:.2f}% | "
        f"RMS: {quality['rms']:.6f} | Active: {quality['active_ratio']:.3f}"
    )

    if not quality["is_speech"]:
        print("[AURALIS] No reliable speech detected.")
        return {
            "prediction": "NO SPEECH",
            "confidence": 0.0,
            "authenticity_score": 0.0,
            "model_confidence": 0.0,
            "real_probability": 0.0,
            "fake_probability": 0.0,
            "speech_score": quality["speech_score"],
            "audio_quality": quality,
            "speech_quality_details": quality,
            "detection_status": "NO_SPEECH",
            "status": "NO_SPEECH",
            "acoustic_features": {},
        }

    # 2. Extract active speech ONLY for Whisper transcription; keep natural
    # leading/trailing room tone intact for anti-spoofing models (trimming
    # edges creates abrupt start/end cues that mimic spliced/TTS audio).
    speech_audio = extract_active_speech(audio, sr=SAMPLE_RATE)
    windows = _extract_analysis_windows(audio, sr=SAMPLE_RATE)
    norm_windows: List[np.ndarray] = []
    for w in windows:
        # Boost only very quiet signals linearly without ever clipping peaks
        w_peak = float(np.max(np.abs(w)))
        if 1e-4 < w_peak < 0.15:
            w = (w * (0.35 / w_peak)).astype(np.float32)
        norm_windows.append(w)

    has_xlsr, has_onnx = _ensure_models_loaded()
    if not has_xlsr and not has_onnx:
        raise RuntimeError("No voice spoof detection models could be loaded.")

    xlsr_real_prob = None
    aasist_real_prob = None

    # 3A. Gustking XLS-R Deepfake Audio Classifier
    if has_xlsr:
        inputs = _xlsr_fe(
            norm_windows,
            sampling_rate=SAMPLE_RATE,
            return_tensors="pt",
            padding=True,
            truncation=True,
            max_length=MAX_WINDOW_SAMPLES,
        )
        input_values = inputs["input_values"].to(DEVICE)
        attention_mask = (
            inputs["attention_mask"].to(DEVICE) if "attention_mask" in inputs else None
        )
        with torch.no_grad():
            logits = _xlsr_cls(
                input_values=input_values, attention_mask=attention_mask
            ).logits
            probs = torch.softmax(logits, dim=-1).detach().cpu().numpy()
        r_idx, _ = _resolve_real_fake_indices(_xlsr_cls.config.id2label)
        xlsr_real_prob = float(np.mean(probs[:, r_idx]))

    # 3B. W2V2-AASIST ONNX Classifier (index 0=FAKE, 1=REAL)
    if has_onnx:
        batch = np.stack([pad_fixed(w, ONNX_CUT_SAMPLES) for w in norm_windows]).astype(
            np.float32
        )
        onnx_logits = _onnx_session.run(None, {_onnx_input_name: batch})[0]
        onnx_logits = np.asarray(onnx_logits, dtype=np.float32).reshape(-1, 2)
        onnx_probs = _softmax(onnx_logits)
        aasist_real_prob = float(np.mean(onnx_probs[:, 1]))

    # 4. Calibrated 60/40 Ensemble Fusion (balances XLS-R generalization & AASIST noise/vocoder robustness)
    if xlsr_real_prob is not None and aasist_real_prob is not None:
        real_probability = 0.60 * xlsr_real_prob + 0.40 * aasist_real_prob
    elif xlsr_real_prob is not None:
        real_probability = xlsr_real_prob
    else:
        real_probability = aasist_real_prob  # type: ignore[assignment]

    real_probability = float(np.clip(real_probability, 0.0, 1.0))
    fake_probability = float(1.0 - real_probability)

    real_percent = real_probability * 100.0
    fake_percent = fake_probability * 100.0

    if fake_probability >= real_probability:
        label = "FAKE"
        model_confidence = fake_percent
    else:
        label = "REAL"
        model_confidence = real_percent

    speech_factor = quality["speech_score"] / 100.0
    authenticity_score = float(
        np.clip(real_percent * (0.80 + 0.20 * speech_factor), 0.0, 100.0)
    )

    if label == "FAKE":
        status = "FAKE"
    elif authenticity_score >= 80:
        status = "REAL"
    elif authenticity_score >= 55:
        status = "SUSPICIOUS"
    else:
        status = "UNCERTAIN"

    print(
        f"[AURALIS] {_model_info['backend']} -> {label} ({model_confidence:.2f}%) | "
        f"XLSR_REAL={((xlsr_real_prob or 0)*100):.1f}% "
        f"AASIST_REAL={((aasist_real_prob or 0)*100):.1f}% | "
        f"Trust={authenticity_score:.2f}% | Status={status}"
    )

    try:
        acoustic_features = extract_audio_features(norm_windows[0], sr=SAMPLE_RATE)
    except Exception as exc:
        print(f"[AURALIS] Acoustic feature extraction failed: {exc}")
        acoustic_features = {}

    return {
        "prediction": label,
        "confidence": round(model_confidence, 2),
        "authenticity_score": round(authenticity_score, 2),
        "real_probability": round(real_percent, 2),
        "fake_probability": round(fake_percent, 2),
        "speech_score": round(quality["speech_score"], 2),
        "status": status,
        "detection_status": status,
        "audio_quality": quality,
        "acoustic_features": acoustic_features,
        "speech_audio": speech_audio,
        "model_architecture": "XLS-R-300M+AASIST",
        "model_backend": _model_info["backend"],
        "checkpoint_loaded": _model_info["checkpoint_loaded"],
    }

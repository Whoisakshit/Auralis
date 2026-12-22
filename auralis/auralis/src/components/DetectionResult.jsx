import { useState } from "react";
import { motion } from "framer-motion";
import {
  ShieldCheck,
  ShieldAlert,
  HelpCircle,
  ScanLine,
  Activity,
  FileText,
  Copy,
  Check,
} from "lucide-react";
import AICore from "./AICore.jsx";
import ConfidenceRing from "./ConfidenceRing.jsx";
import LiveSpectrogram from "./LiveSpectrogram.jsx";
import AlertBanner from "./AlertBanner.jsx";
import { formatDuration } from "../utils/audio.js";

const COPY = {
  REAL: {
    label: "Real human voice",
    icon: ShieldCheck,
    tone: "green",
    core: "real",
    detail: "Acoustic and spectro-temporal patterns match genuine human speech.",
  },
  "AI-GENERATED": {
    label: "AI-cloned / fake voice",
    icon: ShieldAlert,
    tone: "red",
    core: "ai",
    detail: "Signal patterns match synthetic or cloned voice generation.",
  },
  UNCERTAIN: {
    label: "Uncertain",
    icon: HelpCircle,
    tone: "amber",
    core: "uncertain",
    detail: "Confidence was too low for a definitive classification.",
  },
  "NO SPEECH": {
    label: "No speech detected",
    icon: Activity,
    tone: "amber",
    core: "uncertain",
    detail: "There is not enough usable speech for a reliable classification.",
  },
};

export default function DetectionResult({ result, demo }) {
  const [copied, setCopied] = useState(false);

  if (!result) return null;

  const status = String(result.detection_status || "").toUpperCase();
  const speechScore = Number(result.speech_score ?? 100);

  const noSpeech =
    status === "NO_SPEECH" ||
    status === "INSUFFICIENT_SPEECH" ||
    status === "NO SPEECH" ||
    String(result.prediction || "").toUpperCase() === "NO SPEECH";

  const prediction = noSpeech
    ? "NO SPEECH"
    : String(result.prediction || "UNCERTAIN").toUpperCase();

  const copy = COPY[prediction] || COPY.UNCERTAIN;
  const Icon = copy.icon;

  const rawConfidence = Number(result.display_confidence ?? result.confidence ?? 0);
  const normalizedConfidence =
    rawConfidence <= 1 ? rawConfidence * 100 : rawConfidence;

  const confidencePct = noSpeech
    ? 0
    : Math.min(99.9, Math.max(0.1, normalizedConfidence));

  const trustScoreRaw = Number(
    result.trust_score ?? result.authenticity_score ?? 0
  );
  const trustScore = noSpeech
    ? 0
    : Math.min(100, Math.max(0, Number.isFinite(trustScoreRaw) ? trustScoreRaw : 0));

  const trustTier = noSpeech
    ? "NO SPEECH"
    : trustScore >= 75
    ? "HIGH TRUST"
    : trustScore >= 45
    ? "MODERATE TRUST"
    : "LOW TRUST";

  const trustColor = noSpeech
    ? "#f59e0b"
    : trustScore >= 75
    ? "#10b981"
    : trustScore >= 45
    ? "#f59e0b"
    : "#ff4c41";

  const realProbability = Number(result.real_probability);
  const fakeProbability = Number(result.fake_probability);

  const audioQuality = (() => {
    const q = result.audio_quality;
    if (!q || typeof q !== "object") return Number(q);
    const dynamicComponent = Math.min(Number(q.dynamic_range ?? 0) / 8, 1) * 70;
    const headroomComponent = Number(q.peak ?? 0) < 0.98 ? 30 : 15;
    return dynamicComponent + headroomComponent;
  })();

  const metric = (value) =>
    Number.isFinite(value)
      ? `${Math.min(100, Math.max(0, value)).toFixed(1)}%`
      : "—";

  const transcript = String(result.transcript || "").trim();

  function copyTranscript() {
    if (!transcript) return;
    navigator.clipboard?.writeText(transcript);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <motion.div
      className="lusion-result glass"
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="result-top-bar">
        <div className="result-badge label-mono">
          <ScanLine size={12} /> {demo ? "DEMO MODE" : "XLS-R 300M + AASIST"}
        </div>
        <div
          className="trust-pill label-mono"
          style={{ "--trust-color": trustColor }}
        >
          <span className="trust-dot" />
          TRUST SCORE: {trustScore.toFixed(1)}% · {trustTier}
        </div>
      </div>

      <AlertBanner alert={result.alert} />

      <div className="result-main">
        <div className="result-core-wrap">
          <AICore state={copy.core} size={170} />
        </div>

        <div className="result-verdict">
          <span className="label-mono result-eyebrow">
            <Icon size={14} /> VOICE VERDICT
          </span>
          <h3 className="result-label">{copy.label}</h3>
          <p className="result-detail">{copy.detail}</p>

          {/* Trust Score Bar */}
          <div className="trust-meter">
            <div className="trust-meter-head">
              <span className="label-mono">SPEAKER TRUST SCORE</span>
              <span className="trust-meter-num" style={{ color: trustColor }}>
                {trustScore.toFixed(1)} / 100
              </span>
            </div>
            <div className="trust-meter-track">
              <div
                className="trust-meter-fill"
                style={{ width: `${trustScore}%`, background: trustColor }}
              />
            </div>
          </div>
        </div>

        <ConfidenceRing value={confidencePct} tone={copy.tone} />
      </div>

      {/* Voice-to-Text Transcript Card */}
      <div className="transcript-card">
        <div className="transcript-head">
          <span className="label-mono">
            <FileText size={12} /> VOICE-TO-TEXT TRANSCRIPT
          </span>
          {transcript && (
            <button
              type="button"
              className="transcript-copy label-mono"
              onClick={copyTranscript}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "COPIED" : "COPY"}
            </button>
          )}
        </div>
        <p className="transcript-body">
          {transcript ||
            (noSpeech
              ? "No spoken words detected in the audio."
              : "No transcript returned (enable Whisper model for server-side transcription or speak using Chrome/Edge live mic).")}
        </p>
      </div>

      <div className="result-grid">
        <div className="result-item">
          <span className="label-mono">Classification</span>
          <span className="result-item-value">
            {noSpeech ? "NO SPEECH" : prediction}
          </span>
        </div>

        <div className="result-item">
          <span className="label-mono">Confidence</span>
          <span className="result-item-value">
            {noSpeech ? "—" : `${confidencePct.toFixed(1)}%`}
          </span>
        </div>

        <div className="result-item">
          <span className="label-mono">Real probability</span>
          <span className="result-item-value">
            {noSpeech ? "—" : metric(realProbability)}
          </span>
        </div>

        <div className="result-item">
          <span className="label-mono">Fake probability</span>
          <span className="result-item-value">
            {noSpeech ? "—" : metric(fakeProbability)}
          </span>
        </div>

        <div className="result-item">
          <span className="label-mono">Speech score</span>
          <span className="result-item-value">{metric(speechScore)}</span>
        </div>

        <div className="result-item">
          <span className="label-mono">Audio quality</span>
          <span className="result-item-value">{metric(audioQuality)}</span>
        </div>

        <div className="result-item">
          <span className="label-mono">Audio duration</span>
          <span className="result-item-value">
            {formatDuration(result.duration)}
          </span>
        </div>

        <div className="result-item">
          <span className="label-mono">Trust tier</span>
          <span className="result-item-value" style={{ color: trustColor }}>
            {trustTier}
          </span>
        </div>
      </div>

      <div className="result-spectrogram">
        <span className="label-mono">Spectral signature</span>
        <div className="result-spec-dark">
          <LiveSpectrogram
            getAnalyser={() => null}
            active={false}
            label="SPECTRAL SIGNATURE"
          />
        </div>
      </div>

      <style>{`
        .lusion-result {
          width: 100%;
          padding: 32px clamp(20px, 4vw, 44px) 36px;
          background: var(--color-white);
        }
        .result-top-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 22px;
        }
        .result-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          color: var(--color-blue);
          background: rgba(26, 47, 251, 0.08);
          padding: 6px 12px;
          border-radius: var(--radius-full);
        }
        .trust-pill {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 14px;
          border-radius: var(--radius-full);
          background: var(--color-off-white);
          color: var(--color-black);
          font-weight: 600;
        }
        .trust-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--trust-color);
        }
        .result-main {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 28px;
          flex-wrap: wrap;
        }
        .result-core-wrap {
          padding: 12px;
          border-radius: var(--global-border-radius);
          background: var(--color-grey-blue);
        }
        .result-verdict {
          display: flex;
          flex-direction: column;
          gap: 10px;
          flex: 1;
          min-width: 240px;
        }
        .result-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          color: var(--ink-2);
        }
        .result-label {
          font-size: clamp(24px, 3vw, 34px);
          color: var(--color-black);
        }
        .result-detail {
          max-width: 420px;
          font-size: 14px;
          color: var(--ink-2);
        }
        .trust-meter {
          margin-top: 8px;
          padding: 14px 16px;
          border-radius: 14px;
          background: var(--color-off-white);
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .trust-meter-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .trust-meter-num {
          font-family: var(--font-mono);
          font-size: 13px;
          font-weight: 600;
        }
        .trust-meter-track {
          height: 7px;
          border-radius: 999px;
          background: rgba(0, 0, 0, 0.08);
          overflow: hidden;
        }
        .trust-meter-fill {
          height: 100%;
          border-radius: 999px;
          transition: width 0.6s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .transcript-card {
          margin-top: 26px;
          padding: 18px 20px;
          border-radius: 16px;
          background: var(--color-off-white);
          border: 1px solid rgba(0, 0, 0, 0.06);
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .transcript-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .transcript-head .label-mono {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .transcript-copy {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          border: 1px solid rgba(0, 0, 0, 0.1);
          background: var(--color-white);
          padding: 4px 10px;
          border-radius: 999px;
          font-size: 10px;
          color: var(--color-black);
        }
        .transcript-body {
          font-size: 15px;
          color: var(--color-black);
          line-height: 1.6;
        }
        .result-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 16px;
          margin-top: 26px;
          padding-top: 24px;
          border-top: 1px solid rgba(0, 0, 0, 0.07);
        }
        .result-item {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .result-item-value {
          font-size: 15px;
          font-weight: 600;
          color: var(--color-black);
        }
        .result-spectrogram {
          margin-top: 24px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .result-spec-dark {
          padding: 12px;
          border-radius: 16px;
          background: var(--color-grey-blue);
        }
        @media (max-width: 760px) {
          .result-grid {
            grid-template-columns: repeat(2, 1fr);
          }
          .result-main {
            justify-content: center;
          }
        }
      `}</style>
    </motion.div>
  );
}

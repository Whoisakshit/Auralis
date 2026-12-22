import { motion } from "framer-motion";
import { Mic2, Cpu, ScanEye, FileText } from "lucide-react";

const STAGES = [
  {
    n: "01",
    tag: "CAPTURE · 16 KHZ MONO",
    title: "Acoustic Signal Ingestion",
    icon: Mic2,
    body: "Live microphone streams and uploaded audio are normalized to 16 kHz mono PCM and gated against background noise before inference.",
  },
  {
    n: "02",
    tag: "REPRESENTATION · XLS-R 300M",
    title: "Cross-Lingual Speech Embeddings",
    icon: Cpu,
    body: "Facebook's Wav2Vec2 XLS-R 300M extracts 1024-dimensional frame-level representations across Hindi, English, and 128+ languages.",
  },
  {
    n: "03",
    tag: "ANTI-SPOOFING · AASIST",
    title: "Spectro-Temporal Graph Attention",
    icon: ScanEye,
    body: "AASIST fuses spectral and temporal graph attention nodes to isolate neural vocoder artifacts and output a 0–100% speaker Trust Score.",
  },
  {
    n: "04",
    tag: "TRANSCRIPTION · WHISPER",
    title: "Voice-to-Text Intelligence",
    icon: FileText,
    body: "Every analyzed utterance is transcribed into readable text alongside real-time risk alerts so callers can verify both voice and intent.",
  },
];

export default function HowItWorks() {
  return (
    <section id="how" className="lusion-work section">
      <div className="work-head">
        <div>
          <span className="eyebrow">
            <span className="dot" /> ARCHITECTURE
          </span>
          <h2 className="work-title">Four-Stage Defense Pipeline</h2>
        </div>
        <p className="work-desc label-mono">
          LOCALLY HOSTED · REAL-TIME INFERENCE · ZERO THIRD-PARTY AUDIO SHARING
        </p>
      </div>

      <div className="work-grid">
        {STAGES.map((stage, i) => {
          const Icon = stage.icon;
          return (
            <motion.article
              key={stage.n}
              className="work-card glass"
              initial={{ opacity: 0, y: 28 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.55, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="work-card-top">
                <span className="label-mono">{stage.tag}</span>
                <span className="work-icon">
                  <Icon size={18} />
                </span>
              </div>
              <h3 className="work-card-title">{stage.title}</h3>
              <p className="work-card-body">{stage.body}</p>
            </motion.article>
          );
        })}
      </div>

      <style>{`
        .work-head {
          display: grid;
          grid-template-columns: 1.2fr 0.8fr;
          gap: 24px;
          align-items: end;
          margin-bottom: 40px;
        }
        .work-title {
          font-size: clamp(28px, 4vw, 48px);
          margin-top: 10px;
          color: var(--color-black);
        }
        .work-desc {
          text-align: right;
          font-size: 10.5px;
          color: var(--ink-2);
        }
        .work-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 24px;
        }
        .work-card {
          padding: 32px;
          background: var(--color-white);
          display: flex;
          flex-direction: column;
          gap: 14px;
          transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.3s ease;
        }
        .work-card:hover {
          transform: translateY(-4px);
          box-shadow: 0 28px 70px rgba(26, 47, 251, 0.09);
        }
        .work-card-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .work-icon {
          width: 40px;
          height: 40px;
          border-radius: 50%;
          background: var(--color-off-white);
          color: var(--color-blue);
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .work-card-title {
          font-size: 22px;
          color: var(--color-black);
        }
        .work-card-body {
          font-size: 14.5px;
          color: var(--ink-2);
        }
        @media (max-width: 800px) {
          .work-head,
          .work-grid {
            grid-template-columns: 1fr;
          }
          .work-desc {
            text-align: left;
          }
        }
      `}</style>
    </section>
  );
}

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import LusionCanvas from "./LusionCanvas.jsx";

export default function Hero() {
  const [crossDeg, setCrossDeg] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      setCrossDeg(Math.min(180, window.scrollY * 0.25));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <section id="top" className="lusion-hero">
      <div className="hero-top-row">
        <motion.h1
          className="hero-headline"
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
        >
          We decode synthetic voices before they deceive.
        </motion.h1>

        <motion.div
          className="hero-meta-col"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.75, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
        >
          <p className="hero-lead">
            AURALIS fuses XLS-R 300M representations, AASIST graph attention, and
            Whisper voice-to-text to score speaker trust in real time.
          </p>
          <div className="hero-pills">
            <a href="#detect" className="btn btn-primary">
              Start Detection <ArrowRight size={14} />
            </a>
            <a href="#how" className="btn btn-ghost">
              Architecture
            </a>
          </div>
        </motion.div>
      </div>

      <motion.div
        className="hero-stage"
        initial={{ opacity: 0, scale: 0.98, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.85, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
      >
        <LusionCanvas variant="hero" />

        <div className="hero-stage-hud">
          <span className="stage-tag label-mono">01 · XLS-R 300M + AASIST</span>
          <span className="stage-tag label-mono">02 · TRUST SCORE ENGINE</span>
          <span className="stage-tag label-mono">03 · VOICE TO TEXT</span>
        </div>
      </motion.div>

      <div className="hero-bottom-bar">
        {[0, 1, 2, 3].map((idx) => (
          <span
            key={idx}
            className="hero-cross"
            style={{ transform: `rotate(${crossDeg}deg)` }}
            aria-hidden="true"
          >
            +
          </span>
        ))}
        <span className="hero-scroll-label label-mono">SCROLL TO EXPLORE</span>
      </div>

      <style>{`
        .lusion-hero {
          max-width: var(--container);
          margin: 0 auto;
          padding: 112px var(--edge) 32px;
          display: flex;
          flex-direction: column;
          gap: 28px;
        }
        .hero-top-row {
          display: grid;
          grid-template-columns: 1.25fr 0.75fr;
          gap: 32px;
          align-items: end;
        }
        .hero-headline {
          font-size: clamp(36px, 5.2vw, 72px);
          line-height: 0.98;
          letter-spacing: -0.035em;
          color: var(--color-black);
        }
        .hero-meta-col {
          display: flex;
          flex-direction: column;
          gap: 18px;
        }
        .hero-lead {
          font-size: 14.5px;
          color: var(--ink-1);
        }
        .hero-pills {
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
        }
        .hero-stage {
          position: relative;
          width: 100%;
          height: clamp(340px, 52vh, 520px);
          border-radius: var(--global-border-radius);
          overflow: hidden;
          background: var(--color-grey-blue);
          box-shadow: 0 30px 90px rgba(18, 20, 22, 0.16);
        }
        .hero-stage-hud {
          position: absolute;
          left: 24px;
          right: 24px;
          bottom: 20px;
          display: flex;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          pointer-events: none;
        }
        .stage-tag {
          padding: 6px 12px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.08);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: rgba(255, 255, 255, 0.85);
          backdrop-filter: blur(8px);
          font-size: 10px;
        }
        .hero-bottom-bar {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-top: 4px;
        }
        .hero-cross {
          font-family: var(--font-mono);
          font-size: 15px;
          color: var(--ink-2);
          transition: transform 0.1s linear;
          user-select: none;
        }
        .hero-scroll-label {
          position: absolute;
          left: 50%;
          transform: translateX(-50%);
          font-size: 10px;
          letter-spacing: 0.18em;
          color: var(--ink-2);
        }
        @media (max-width: 900px) {
          .hero-top-row {
            grid-template-columns: 1fr;
          }
          .hero-scroll-label {
            display: none;
          }
        }
      `}</style>
    </section>
  );
}

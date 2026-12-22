import { ArrowUp } from "lucide-react";

export default function Footer() {
  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <footer id="about" className="lusion-footer-wrap">
      <div className="lusion-footer">
        <div className="footer-grid">
          <div className="footer-left">
            <span className="footer-brand">AURALIS</span>
            <h2 className="footer-heading">
              Real-time voice authenticity & anti-spoofing intelligence.
            </h2>
            <p className="footer-sub">
              Powered by XLS-R 300M, AASIST Graph Attention, and Whisper
              Voice-to-Text. Built for Smart India Hackathon.
            </p>
          </div>

          <div className="footer-right">
            <div className="footer-col">
              <span className="label-mono">PIPELINE</span>
              <a href="#detect">Voice Studio</a>
              <a href="#how">XLS-R 300M + AASIST</a>
              <a href="#detect">Voice-to-Text</a>
            </div>
            <div className="footer-col">
              <span className="label-mono">PRIVACY</span>
              <span>Local Audio Processing</span>
              <span>Zero External Audio Upload</span>
              <span>MongoDB Auth</span>
            </div>
          </div>
        </div>

        <div className="footer-meta">
          <span className="label-mono">© AURALIS · VOICE SECURITY PLATFORM</span>
          <button
            type="button"
            className="footer-top-btn focus-ring"
            onClick={scrollToTop}
            aria-label="Back to top"
          >
            <ArrowUp size={18} />
          </button>
        </div>
      </div>

      {/* Lusion-style bottom #000 bar with #c1ff00 accent */}
      <div className="footer-next-bar">
        <div className="next-bar-inner">
          <span className="label-mono" style={{ color: "rgba(255,255,255,0.6)" }}>
            AURALIS ENGINE READY
          </span>
          <a href="#detect" className="next-bar-title">
            LAUNCH VOICE DETECTOR
          </a>
        </div>
        <div className="next-bar-lime" />
      </div>

      <style>{`
        .lusion-footer-wrap {
          background: var(--color-white);
          border-top: 1px solid rgba(0, 0, 0, 0.06);
        }
        .lusion-footer {
          max-width: var(--container);
          margin: 0 auto;
          padding: 72px var(--edge) 40px;
        }
        .footer-grid {
          display: grid;
          grid-template-columns: 1.2fr 0.8fr;
          gap: 40px;
          padding-bottom: 48px;
          border-bottom: 1px solid rgba(0, 0, 0, 0.08);
        }
        .footer-brand {
          display: inline-block;
          font-size: 13px;
          font-weight: 700;
          letter-spacing: 0.24em;
          margin-bottom: 16px;
        }
        .footer-heading {
          font-size: clamp(24px, 3vw, 36px);
          max-width: 520px;
          color: var(--color-black);
          margin-bottom: 14px;
        }
        .footer-sub {
          max-width: 440px;
          font-size: 14px;
          color: var(--ink-2);
        }
        .footer-right {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 24px;
        }
        .footer-col {
          display: flex;
          flex-direction: column;
          gap: 10px;
          font-size: 14px;
          color: var(--ink-1);
        }
        .footer-col a:hover {
          color: var(--color-blue);
        }
        .footer-meta {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-top: 28px;
        }
        .footer-top-btn {
          width: 48px;
          height: 48px;
          border-radius: 50%;
          border: none;
          background: var(--color-black);
          color: var(--color-white);
          display: flex;
          align-items: center;
          justify-content: center;
          transition: transform 0.25s ease, background 0.25s ease;
        }
        .footer-top-btn:hover {
          transform: translateY(-3px);
          background: var(--color-blue);
        }
        .footer-next-bar {
          position: relative;
          background: var(--color-black);
          color: var(--color-white);
          padding: 34px var(--edge);
        }
        .next-bar-inner {
          max-width: var(--container);
          margin: 0 auto;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
        }
        .next-bar-title {
          font-size: clamp(20px, 2.8vw, 32px);
          font-weight: 500;
          letter-spacing: -0.02em;
        }
        .next-bar-title:hover {
          color: var(--color-green);
        }
        .next-bar-lime {
          position: absolute;
          left: 0;
          bottom: 0;
          height: 3px;
          width: 100%;
          background: var(--color-green);
        }
        @media (max-width: 800px) {
          .footer-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </footer>
  );
}

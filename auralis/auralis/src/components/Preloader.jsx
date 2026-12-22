import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

export default function Preloader({ onDone }) {
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const start = performance.now();
    const duration = 850;
    let raf;

    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setProgress(Math.round(eased * 100));
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setTimeout(() => {
          setVisible(false);
          if (onDone) onDone();
        }, 180);
      }
    }

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onDone]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="lusion-preloader"
          initial={{ opacity: 1 }}
          exit={{ y: "-100%", transition: { duration: 0.65, ease: [0.76, 0, 0.24, 1] } }}
        >
          <div className="preloader-center">
            <div className="preloader-bar-track">
              <div className="preloader-bar-fill" style={{ width: `${progress}%` }} />
            </div>
            <span className="preloader-brand">AURALIS</span>
          </div>

          <div className="preloader-counter label-mono">
            <span>{String(progress).padStart(3, "0")}</span>
            <span className="preloader-sub">XLS-R 300M · AASIST · WHISPER</span>
          </div>

          <style>{`
            .lusion-preloader {
              position: fixed;
              inset: 0;
              z-index: 999;
              background: #000000;
              color: #ffffff;
              display: flex;
              align-items: center;
              justify-content: center;
            }
            .preloader-center {
              display: flex;
              flex-direction: column;
              align-items: center;
              gap: 16px;
              width: min(260px, 65vw);
            }
            .preloader-bar-track {
              width: 100%;
              height: 2px;
              background: rgba(255, 255, 255, 0.14);
              overflow: hidden;
            }
            .preloader-bar-fill {
              height: 100%;
              background: #1a2ffb;
              box-shadow: 0 0 18px #1a2ffb;
              transition: width 0.05s linear;
            }
            .preloader-brand {
              font-size: 13px;
              letter-spacing: 0.35em;
              font-weight: 600;
            }
            .preloader-counter {
              position: fixed;
              left: max(5vw, 32px);
              bottom: 32px;
              display: flex;
              align-items: baseline;
              gap: 18px;
              color: rgba(255, 255, 255, 0.7);
              font-size: 32px;
              letter-spacing: -0.04em;
            }
            .preloader-sub {
              font-size: 10px;
              letter-spacing: 0.16em;
              color: rgba(255, 255, 255, 0.4);
            }
          `}</style>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

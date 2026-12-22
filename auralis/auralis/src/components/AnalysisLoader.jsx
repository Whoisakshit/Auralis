import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import AICore from "./AICore.jsx";

const STAGES = [
  { key: "signal", label: "Voice signal" },
  { key: "features", label: "Feature extraction" },
  { key: "model", label: "Model analysis" },
  { key: "authenticity", label: "Authenticity check" },
];

// Indeterminate, staged progress — these are UI processing stages, not a
// fabricated percentage standing in for real model progress.
export default function AnalysisLoader() {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timers = STAGES.map((_, i) =>
      setTimeout(() => setActiveIndex(i + 1), (i + 1) * 700)
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div className="analysis-loader">
      <AICore state="analyzing" size={220} />
      <h3 className="analysis-title">Analyzing voice</h3>
      <ul className="analysis-stages">
        {STAGES.map((stage, i) => {
          const done = i < activeIndex;
          const current = i === activeIndex;
          return (
            <li key={stage.key} className={`analysis-stage ${done ? "is-done" : ""} ${current ? "is-current" : ""}`}>
              <span className="analysis-stage-icon">
                {done ? <Check size={13} /> : <span className="analysis-stage-dot" />}
              </span>
              <span className="label-mono">{stage.label}</span>
            </li>
          );
        })}
      </ul>

      <style>{`
        .analysis-loader { display: flex; flex-direction: column; align-items: center; gap: 18px; padding: 20px 0; }
        .analysis-title { font-size: 18px; color: var(--ink-0); text-transform: uppercase; letter-spacing: 0.04em; }
        .analysis-stages { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; width: 100%; max-width: 320px; }
        .analysis-stage { display: flex; align-items: center; gap: 10px; color: var(--ink-3); transition: color 0.3s ease; }
        .analysis-stage.is-done { color: var(--green-400); }
        .analysis-stage.is-current { color: var(--ink-0); }
        .analysis-stage-icon {
          width: 18px; height: 18px; border-radius: 50%;
          border: 1px solid currentColor;
          display: flex; align-items: center; justify-content: center;
          flex-shrink: 0;
        }
        .analysis-stage-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
        .analysis-stage.is-current .analysis-stage-icon { animation: glowPulse 1.2s ease-in-out infinite; }
      `}</style>
    </div>
  );
}

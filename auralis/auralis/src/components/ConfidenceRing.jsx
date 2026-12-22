import { useEffect, useState } from "react";

export default function ConfidenceRing({ value = 0, tone = "green", size = 168 }) {
  const [display, setDisplay] = useState(0);
  const radius = size / 2 - 10;
  const circumference = 2 * Math.PI * radius;

  useEffect(() => {
    let raf;
    const start = performance.now();
    const duration = 900;
    const from = display;
    const to = value;

    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(from + (to - from) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const offset = circumference - (display / 100) * circumference;
  const colors = {
    green: "#4be6a3",
    amber: "#e0c26a",
  };
  const stroke = colors[tone] || colors.green;

  return (
    <div className="ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="8"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ filter: `drop-shadow(0 0 10px ${stroke}aa)`, transition: "stroke 0.4s ease" }}
        />
      </svg>
      <div className="ring-center">
        <span className="ring-value">{display.toFixed(2)}%</span>
        <span className="ring-label label-mono">CONFIDENCE</span>
      </div>

      <style>{`
        .ring-wrap { position: relative; }
        .ring-center {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
        }
        .ring-value {
          font-size: 26px;
          font-weight: 700;
          color: var(--ink-0);
        }
        .ring-label { color: var(--ink-3); }
      `}</style>
    </div>
  );
}

import { useEffect, useRef } from "react";

// High-contrast, pixel-accurate scrolling spectrogram with frequency gridlines,
// harmonic detail, and a clear Quiet -> Voice -> Peak color legend.
export default function LiveSpectrogram({ getAnalyser, active, label = "LIVE SPECTROGRAM" }) {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      const w = canvas.clientWidth || 600;
      const h = canvas.clientHeight || 180;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#05070c";
      ctx.fillRect(0, 0, w, h);
    }

    resize();
    window.addEventListener("resize", resize);

    // High-contrast perceptual colormap:
    // Deep Black (#05070c) -> Cobalt (#1a2ffb) -> Cyan (#00d2ff) -> Lime (#c1ff00) -> White (#ffffff)
    function colorFor(raw) {
      // Apply gamma boost so quiet vocal harmonics stand out clearly
      const t = Math.pow(Math.min(1, Math.max(0, raw / 255)), 0.72);
      if (t < 0.06) return "#05070c";
      if (t < 0.28) {
        const a = (t - 0.06) / 0.22;
        return `rgb(${Math.round(8 + a * 18)}, ${Math.round(14 + a * 33)}, ${Math.round(40 + a * 211)})`;
      }
      if (t < 0.56) {
        const a = (t - 0.28) / 0.28;
        return `rgb(${Math.round(26 - a * 26)}, ${Math.round(47 + a * 163)}, ${Math.round(251 + a * 4)})`;
      }
      if (t < 0.82) {
        const a = (t - 0.56) / 0.26;
        return `rgb(${Math.round(a * 193)}, ${Math.round(210 + a * 45)}, ${Math.round(255 - a * 255)})`;
      }
      const a = (t - 0.82) / 0.18;
      return `rgb(${Math.round(193 + a * 62)}, 255, ${Math.round(a * 255)})`;
    }

    let mockTick = 0;

    function pushColumn(freqData) {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;

      const shift = 2;
      ctx.drawImage(canvas, shift * dpr, 0, (w - shift) * dpr, h * dpr, 0, 0, w - shift, h);
      ctx.fillStyle = "#05070c";
      ctx.fillRect(w - shift, 0, shift, h);

      // Focus on speech band (0 - ~8 kHz)
      const usableBins = Math.max(32, Math.floor(freqData.length * 0.65));

      // Draw per-pixel vertical resolution for crisp harmonic detail
      for (let y = 0; y < h; y += 2) {
        const normY = y / h;
        const binFloat = normY * (usableBins - 1);
        const b0 = Math.floor(binFloat);
        const b1 = Math.min(usableBins - 1, b0 + 1);
        const frac = binFloat - b0;
        const val = (freqData[b0] || 0) * (1 - frac) + (freqData[b1] || 0) * frac;

        if (val > 10) {
          ctx.fillStyle = colorFor(val);
          ctx.fillRect(w - shift, h - y - 2, shift, 2);
        }
      }
    }

    function frameLive() {
      const analyser = getAnalyser();
      if (analyser) {
        const freqData = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(freqData);
        pushColumn(freqData);
      }
      rafRef.current = requestAnimationFrame(frameLive);
    }

    function frameMock() {
      const bins = 160;
      const freqData = new Uint8Array(bins);
      for (let i = 0; i < bins; i++) {
        const harmonic =
          Math.exp(-Math.pow((i - 22) / 14, 2)) * 90 +
          Math.exp(-Math.pow((i - 54) / 20, 2)) * 55;
        const shimmer = Math.sin(mockTick * 0.04 + i * 0.12) * 14;
        freqData[i] = Math.max(0, Math.min(255, harmonic * 0.55 + shimmer + 16));
      }
      pushColumn(freqData);
      mockTick++;
      rafRef.current = requestAnimationFrame(frameMock);
    }

    rafRef.current = requestAnimationFrame(active ? frameLive : frameMock);

    return () => {
      window.removeEventListener("resize", resize);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active, getAnalyser]);

  return (
    <div className="spectrogram">
      <div className="spectrogram-head">
        <span className="label-mono" style={{ color: "rgba(255,255,255,0.75)" }}>{label}</span>
        <div className="spectrogram-right">
          <div className="spectrogram-legend label-mono">
            <span>QUIET</span>
            <span className="legend-bar" aria-hidden="true" />
            <span>PEAK</span>
          </div>
          <span className={`spectrogram-status ${active ? "is-live" : ""}`}>
            <span className="dot pulse-dot" />
            {active ? "LIVE" : "STANDBY"}
          </span>
        </div>
      </div>

      <div className="spectrogram-stage">
        <div className="spectrogram-freq-axis label-mono" aria-hidden="true">
          <span>8 kHz</span>
          <span>4 kHz</span>
          <span>1 kHz</span>
          <span>0 Hz</span>
        </div>
        <div className="spectrogram-canvas-wrap">
          <canvas ref={canvasRef} className="spectrogram-canvas" aria-hidden="true" />
          <div className="spectrogram-grid" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>

      <div className="spectrogram-axes">
        <span className="label-mono" style={{ color: "rgba(255,255,255,0.45)" }}>TIME →</span>
        <span className="label-mono" style={{ color: "rgba(255,255,255,0.45)" }}>HARMONIC FREQUENCY ↑</span>
      </div>

      <style>{`
        .spectrogram { position: relative; }
        .spectrogram-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 10px;
        }
        .spectrogram-right {
          display: flex;
          align-items: center;
          gap: 14px;
        }
        .spectrogram-legend {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 9.5px;
          color: rgba(255,255,255,0.55);
        }
        .legend-bar {
          width: 64px;
          height: 6px;
          border-radius: 999px;
          background: linear-gradient(90deg, #05070c, #1a2ffb, #00d2ff, #c1ff00, #ffffff);
          border: 1px solid rgba(255,255,255,0.18);
        }
        .spectrogram-status {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          font-family: var(--font-mono);
          font-size: 11px;
          letter-spacing: 0.1em;
          color: rgba(255,255,255,0.55);
        }
        .spectrogram-status .dot {
          width: 6px; height: 6px; border-radius: 50%;
          background: rgba(255,255,255,0.4);
        }
        .spectrogram-status.is-live { color: #c1ff00; }
        .spectrogram-status.is-live .dot {
          background: #c1ff00;
          box-shadow: 0 0 8px 2px rgba(193,255,0,0.7);
        }
        .spectrogram-stage {
          display: flex;
          gap: 8px;
          align-items: stretch;
        }
        .spectrogram-freq-axis {
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          font-size: 9.5px;
          color: rgba(255,255,255,0.45);
          padding: 4px 0;
          user-select: none;
          white-space: nowrap;
        }
        .spectrogram-canvas-wrap {
          position: relative;
          flex: 1;
          height: 180px;
          border-radius: 12px;
          overflow: hidden;
          border: 1px solid rgba(255,255,255,0.12);
          background: #05070c;
        }
        .spectrogram-canvas {
          width: 100%;
          height: 100%;
          display: block;
        }
        .spectrogram-grid {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          justify-content: space-evenly;
          pointer-events: none;
        }
        .spectrogram-grid span {
          width: 100%;
          height: 1px;
          background: rgba(255,255,255,0.07);
        }
        .spectrogram-axes {
          display: flex;
          justify-content: space-between;
          margin-top: 6px;
          padding-left: 42px;
        }
      `}</style>
    </div>
  );
}

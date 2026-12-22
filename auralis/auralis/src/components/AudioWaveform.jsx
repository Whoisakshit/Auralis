import { useEffect, useRef } from "react";

// Flowing, glowing waveform driven by an AnalyserNode's time-domain data.
// Deliberately not a bar-style frequency graph, per the brief.
export default function AudioWaveform({ getAnalyser, active }) {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);

    let phase = 0;

    function drawIdle() {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.clearRect(0, 0, w, h);
      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const y = h / 2 + Math.sin(x * 0.02 + phase) * 4;
        x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "rgba(75,230,163,0.35)";
      ctx.lineWidth = 2;
      ctx.stroke();
      phase += 0.05;
      rafRef.current = requestAnimationFrame(drawIdle);
    }

    function drawLive() {
      const analyser = getAnalyser();
      if (!analyser) {
        rafRef.current = requestAnimationFrame(drawLive);
        return;
      }
      const bufferLength = analyser.fftSize;
      const data = new Uint8Array(bufferLength);
      analyser.getByteTimeDomainData(data);

      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.shadowBlur = 14;
      ctx.shadowColor = "rgba(75,230,163,0.8)";
      ctx.beginPath();
      const slice = w / bufferLength;
      for (let i = 0; i < bufferLength; i++) {
        const v = data[i] / 128 - 1;
        const x = i * slice;
        const y = h / 2 + v * (h * 0.42);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "rgba(69,224,200,0.9)");
      grad.addColorStop(0.5, "rgba(75,230,163,1)");
      grad.addColorStop(1, "rgba(69,224,200,0.9)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();

      rafRef.current = requestAnimationFrame(drawLive);
    }

    if (active) {
      rafRef.current = requestAnimationFrame(drawLive);
    } else {
      rafRef.current = requestAnimationFrame(drawIdle);
    }

    return () => {
      window.removeEventListener("resize", resize);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active, getAnalyser]);

  return <canvas ref={canvasRef} className="waveform-canvas" aria-hidden="true" />;
}

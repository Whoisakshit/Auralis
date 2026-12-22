import { useEffect, useRef } from "react";

// Canvas-based aurora: several translucent organic ribbons drifting
// horizontally at different depths/speeds, plus a slow-drifting starfield.
// Responds subtly to pointer position via a target offset that is eased
// every frame (never snaps, never distracts from the UI on top of it).
export default function AuroraBackground() {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pointer = { x: 0.5, y: 0.5 };
    const eased = { x: 0.5, y: 0.5 };

    const stars = [];
    const ribbons = [
      { hue: "rgba(80,255,180,", speed: 0.00018, amp: 90, yBase: 0.28, width: 220, phase: 0 },
      { hue: "rgba(60,225,200,", speed: 0.00013, amp: 70, yBase: 0.42, width: 180, phase: 2 },
      { hue: "rgba(120,255,210,", speed: 0.00022, amp: 60, yBase: 0.2, width: 140, phase: 4 },
      { hue: "rgba(40,200,150,", speed: 0.0001, amp: 110, yBase: 0.55, width: 260, phase: 1.3 },
    ];

    function resize() {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      stars.length = 0;
      const count = Math.round((width * height) / 9000);
      for (let i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * width,
          y: Math.random() * height * 0.75,
          r: Math.random() * 1.2 + 0.2,
          tw: Math.random() * Math.PI * 2,
        });
      }
    }

    function drawRibbon(r, t) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const points = 8;
      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0, r.hue + "0)");
      grad.addColorStop(0.5, r.hue + "0.5)");
      grad.addColorStop(1, r.hue + "0)");

      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const px = (i / points) * width;
        const wobble =
          Math.sin(i * 0.9 + t * r.speed * 1000 + r.phase) * r.amp +
          Math.sin(t * r.speed * 400 + i) * r.amp * 0.3;
        const py = height * r.yBase + wobble + (eased.y - 0.5) * 40;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = r.width;
      ctx.filter = "blur(38px)";
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.restore();
    }

    function drawStars(t) {
      ctx.save();
      for (const s of stars) {
        const flicker = 0.5 + Math.sin(t * 0.0006 + s.tw) * 0.5;
        ctx.globalAlpha = 0.15 + flicker * 0.5;
        ctx.fillStyle = "#eafff4";
        ctx.beginPath();
        ctx.arc(s.x + (eased.x - 0.5) * -14, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    function frame(t) {
      ctx.clearRect(0, 0, width, height);
      eased.x += (pointer.x - eased.x) * 0.02;
      eased.y += (pointer.y - eased.y) * 0.02;

      drawStars(t);
      for (const r of ribbons) drawRibbon(r, t);

      if (!reduceMotion) {
        rafRef.current = requestAnimationFrame(frame);
      }
    }

    function onPointerMove(e) {
      pointer.x = e.clientX / window.innerWidth;
      pointer.y = e.clientY / window.innerHeight;
    }

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove);

    if (reduceMotion) {
      frame(0);
    } else {
      rafRef.current = requestAnimationFrame(frame);
    }

    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <div className="aurora-wrap" aria-hidden="true">
      <canvas ref={canvasRef} className="aurora-canvas" />
      <div className="aurora-grid" />
      <div className="aurora-noise" />
      <div className="aurora-vignette" />
    </div>
  );
}

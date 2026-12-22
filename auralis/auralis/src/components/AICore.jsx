import { useEffect, useRef } from "react";

// A canvas-drawn "AI Voice Analysis Core": a glowing translucent core with
// orbiting rings and particles. Behaviour changes with `state`:
//   idle        -> slow rotation, calm
//   recording   -> livelier pulse, driven by `level` (0-1 mic amplitude)
//   analyzing   -> rapid scanning rings
//   real        -> stable, smooth
//   ai          -> sharper, glitch-like particle jitter
//   uncertain   -> unstable, amber-tinted pulse
//
// Implemented with 2D canvas rather than a full WebGL/Three.js scene: it
// gives the same layered, glowing-orb read at a fraction of the runtime
// cost and with zero risk of a missing GPU context breaking the page.
export default function AICore({ state = "idle", level = 0, size = 360 }) {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);
  const stateRef = useRef(state);
  const levelRef = useRef(level);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    levelRef.current = level;
  }, [level]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const particles = Array.from({ length: 46 }, (_, i) => ({
      angle: (i / 46) * Math.PI * 2,
      radius: size * (0.28 + Math.random() * 0.22),
      speed: (Math.random() * 0.4 + 0.15) * (Math.random() > 0.5 ? 1 : -1),
      r: Math.random() * 1.8 + 0.6,
      wobble: Math.random() * Math.PI * 2,
    }));

    function palette(s) {
      if (s === "ai") return { core: "#7cf2c4", ring: "rgba(120,255,180,", warn: true };
      if (s === "uncertain") return { core: "#e0c26a", ring: "rgba(224,194,106,", warn: false };
      return { core: "#4be6a3", ring: "rgba(75,230,163,", warn: false };
    }

    function draw(t) {
      const s = stateRef.current;
      const lvl = levelRef.current;
      const cx = size / 2;
      const cy = size / 2;
      const pal = palette(s);

      ctx.clearRect(0, 0, size, size);

      const activity =
        s === "analyzing" ? 1 : s === "recording" ? 0.4 + lvl * 0.8 : s === "idle" ? 0.18 : 0.55;

      // Outer glow
      const glowR = size * (0.34 + Math.sin(t * 0.002) * 0.02 + activity * 0.03);
      const glow = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, glowR);
      glow.addColorStop(0, pal.ring + "0.55)");
      glow.addColorStop(0.5, pal.ring + "0.18)");
      glow.addColorStop(1, pal.ring + "0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
      ctx.fill();

      // Orbit rings
      const ringCount = 3;
      for (let i = 0; i < ringCount; i++) {
        const rr = size * (0.16 + i * 0.06);
        const speed = s === "analyzing" ? 0.0032 : 0.0009;
        const rot = t * speed * (i % 2 === 0 ? 1 : -1) + i;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, rr, rr * 0.32, 0, 0, Math.PI * 2);
        ctx.strokeStyle = pal.ring + (0.28 + activity * 0.25) + ")";
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }

      // Core sphere
      const coreR = size * (0.11 + activity * 0.02 + Math.sin(t * 0.004) * 0.008);
      const coreGrad = ctx.createRadialGradient(
        cx - coreR * 0.3,
        cy - coreR * 0.3,
        coreR * 0.1,
        cx,
        cy,
        coreR
      );
      coreGrad.addColorStop(0, "#eafff4");
      coreGrad.addColorStop(0.4, pal.core);
      coreGrad.addColorStop(1, pal.ring + "0.15)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Particles
      for (const p of particles) {
        let jitter = 0;
        if (pal.warn) {
          jitter = (Math.random() - 0.5) * 6 * activity;
        }
        const angle = p.angle + t * 0.0006 * p.speed;
        const rad = p.radius + Math.sin(t * 0.002 + p.wobble) * 6 * activity;
        const x = cx + Math.cos(angle) * rad + jitter;
        const y = cy + Math.sin(angle) * rad * 0.62 + jitter;
        ctx.globalAlpha = 0.4 + Math.sin(t * 0.003 + p.wobble) * 0.3;
        ctx.fillStyle = pal.core;
        ctx.beginPath();
        ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Analyzing scan sweep
      if (s === "analyzing") {
        const sweepY = ((t * 0.15) % size);
        const grad2 = ctx.createLinearGradient(0, sweepY - 20, 0, sweepY + 20);
        grad2.addColorStop(0, pal.ring + "0)");
        grad2.addColorStop(0.5, pal.ring + "0.35)");
        grad2.addColorStop(1, pal.ring + "0)");
        ctx.fillStyle = grad2;
        ctx.beginPath();
        ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillRect(0, sweepY - 20, size, 40);
      }

      if (!reduceMotion) {
        rafRef.current = requestAnimationFrame(draw);
      }
    }

    if (reduceMotion) {
      draw(0);
    } else {
      rafRef.current = requestAnimationFrame(draw);
    }

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size, display: "block" }}
      role="img"
      aria-label={`AURALIS AI core, current state: ${state}`}
    />
  );
}

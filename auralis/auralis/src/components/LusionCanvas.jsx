import { useEffect, useRef } from "react";

/**
 * Interactive 3D cobalt-blue acoustic sculpture & ribbon canvas inspired by lusion.co.
 * Supports two modes:
 *   - "hero": deep charcoal #121416 rounded card with mouse-reactive 3D wave sphere
 *   - "interlude": full-bleed #000000 floating prismatic shards
 */
export default function LusionCanvas({ variant = "hero" }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let raf;
    let width = 0;
    let height = 0;
    const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function onMove(e) {
      const rect = canvas.getBoundingClientRect();
      mouse.tx = (e.clientX - rect.left) / Math.max(1, rect.width);
      mouse.ty = (e.clientY - rect.top) / Math.max(1, rect.height);
    }

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });

    const start = performance.now();

    function drawHero(t) {
      ctx.fillStyle = "#121416";
      ctx.fillRect(0, 0, width, height);

      mouse.x += (mouse.tx - mouse.x) * 0.06;
      mouse.y += (mouse.ty - mouse.y) * 0.06;

      const cx = width * (0.5 + (mouse.x - 0.5) * 0.08);
      const cy = height * (0.5 + (mouse.y - 0.5) * 0.08);

      // Ambient cobalt-blue radial glow
      const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.55);
      glow.addColorStop(0, "rgba(26, 47, 251, 0.45)");
      glow.addColorStop(0.45, "rgba(0, 210, 255, 0.12)");
      glow.addColorStop(1, "rgba(18, 20, 22, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Sweeping 3D ribbons
      const ribbonCount = 7;
      for (let r = 0; r < ribbonCount; r++) {
        ctx.beginPath();
        const phase = t * 0.7 + r * 0.55;
        const amp = Math.min(width, height) * (0.12 + r * 0.018);
        for (let x = 0; x <= width; x += 14) {
          const nx = x / width;
          const envelope = Math.sin(nx * Math.PI);
          const y =
            cy +
            Math.sin(nx * 5.2 + phase) * amp * envelope +
            Math.cos(nx * 2.4 - phase * 0.8 + (mouse.x - 0.5) * 2) * amp * 0.45;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle =
          r % 2 === 0
            ? `rgba(26, 47, 251, ${0.42 - r * 0.04})`
            : `rgba(0, 210, 255, ${0.28 - r * 0.025})`;
        ctx.lineWidth = r === 2 ? 2.5 : 1.25;
        ctx.stroke();
      }

      // 3D Acoustic Sphere (Fibonacci lattice)
      const radius = Math.min(width, height) * 0.25;
      const points = 160;
      const rotY = t * 0.35 + (mouse.x - 0.5) * 1.4;
      const rotX = (mouse.y - 0.5) * 0.9;

      for (let i = 0; i < points; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / points);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        const pulse = 1 + 0.12 * Math.sin(t * 2.4 + phi * 4 + theta * 2);

        let x = radius * pulse * Math.sin(phi) * Math.cos(theta);
        let y = radius * pulse * Math.sin(phi) * Math.sin(theta);
        let z = radius * pulse * Math.cos(phi);

        // Rotate Y
        const x1 = x * Math.cos(rotY) - z * Math.sin(rotY);
        const z1 = x * Math.sin(rotY) + z * Math.cos(rotY);
        // Rotate X
        const y2 = y * Math.cos(rotX) - z1 * Math.sin(rotX);
        const z2 = y * Math.sin(rotX) + z1 * Math.cos(rotX);

        const scale = 380 / (380 + z2);
        const sx = cx + x1 * scale;
        const sy = cy + y2 * scale;
        const alpha = Math.max(0.12, Math.min(1, (z2 + radius) / (2 * radius)));

        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1.1, 2.8 * scale), 0, Math.PI * 2);
        ctx.fillStyle =
          i % 5 === 0
            ? `rgba(193, 255, 0, ${alpha * 0.85})`
            : i % 2 === 0
            ? `rgba(0, 210, 255, ${alpha * 0.9})`
            : `rgba(255, 255, 255, ${alpha * 0.8})`;
        ctx.fill();
      }
    }

    function drawInterlude(t) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;

      const glow = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(width, height) * 0.5);
      glow.addColorStop(0, "rgba(26, 47, 251, 0.36)");
      glow.addColorStop(0.6, "rgba(7, 27, 223, 0.08)");
      glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Floating prismatic shards
      for (let i = 0; i < 18; i++) {
        const angle = t * (0.18 + (i % 4) * 0.04) + i * 1.1;
        const orbitX = Math.cos(angle) * (width * 0.32);
        const orbitY = Math.sin(angle * 0.8 + i) * (height * 0.28);
        const sx = cx + orbitX;
        const sy = cy + orbitY;
        const size = 14 + (i % 5) * 9;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(angle * 1.5);
        ctx.beginPath();
        ctx.moveTo(0, -size);
        ctx.lineTo(size * 0.75, size * 0.6);
        ctx.lineTo(-size * 0.75, size * 0.6);
        ctx.closePath();
        ctx.strokeStyle = i % 3 === 0 ? "rgba(0, 210, 255, 0.55)" : "rgba(26, 47, 251, 0.65)";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = "rgba(26, 47, 251, 0.12)";
        ctx.fill();
        ctx.restore();
      }
    }

    function loop(now) {
      const t = (now - start) / 1000;
      if (variant === "interlude") drawInterlude(t);
      else drawHero(t);
      raf = requestAnimationFrame(loop);
    }

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
    };
  }, [variant]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ width: "100%", height: "100%", display: "block" }}
    />
  );
}

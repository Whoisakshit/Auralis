import { useEffect, useState } from "react";
import { ArrowUpRight, LogOut } from "lucide-react";

const LINKS = [
  { label: "HOME", href: "#top" },
  { label: "STUDIO", href: "#detect" },
  { label: "ARCHITECTURE", href: "#how" },
  { label: "ABOUT", href: "#about" },
];

export default function Navbar({ user, onLogout, sipStatus }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [overDark, setOverDark] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const interlude = document.getElementById("lusion-interlude");
      if (!interlude) return;
      const rect = interlude.getBoundingClientRect();
      setOverDark(rect.top < 64 && rect.bottom > 40);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <header className={`lusion-nav ${overDark ? "is-over-dark" : ""}`}>
        <a href="#top" className="lusion-wordmark focus-ring">
          AURALIS
        </a>

        <div className="lusion-nav-right">
          <button
            type="button"
            className={`lusion-wave-btn ${soundOn ? "is-active" : ""} focus-ring`}
            onClick={() => setSoundOn((v) => !v)}
            aria-label="Toggle acoustic monitor indicator"
            title="Acoustic monitor"
          >
            <svg viewBox="0 0 28 14" className="wave-svg" aria-hidden="true">
              {soundOn ? (
                <path
                  d="M1 7 Q4.5 1 8 7 T15 7 T22 7 T27 7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              ) : (
                <line
                  x1="2"
                  y1="7"
                  x2="26"
                  y2="7"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>

          <a href="#detect" className="lusion-talk-pill focus-ring">
            ANALYZE <span className="pill-dot" />
          </a>

          <button
            type="button"
            className={`lusion-menu-pill ${menuOpen ? "is-open" : ""} focus-ring`}
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
          >
            {menuOpen ? "CLOSE" : "MENU"}
            <span className="menu-dots">
              <i />
              <i />
            </span>
          </button>
        </div>
      </header>

      {menuOpen && (
        <div className="lusion-menu-stack" role="dialog" aria-label="Navigation menu">
          <div className="menu-card menu-card-white">
            <ul className="menu-list">
              {LINKS.map((item, idx) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    className="menu-item"
                    onClick={() => setMenuOpen(false)}
                  >
                    <span>{item.label}</span>
                    {idx === 0 && <span className="menu-active-dot" />}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="menu-card menu-card-white menu-card-account">
            <div className="label-mono">SESSION</div>
            <div className="menu-user-email">{user?.email || "Authenticated"}</div>
            {onLogout && (
              <button
                type="button"
                className="menu-logout-btn"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
              >
                <LogOut size={13} /> SIGN OUT
              </button>
            )}
          </div>

          <a
            href="#how"
            className="menu-card menu-card-black"
            onClick={() => setMenuOpen(false)}
          >
            <div className="menu-labs-top">
              <span className="label-mono" style={{ color: "rgba(255,255,255,0.55)" }}>
                SIP BRIDGE {sipStatus?.running ? "ONLINE" : "OFFLINE"}
              </span>
              <ArrowUpRight size={18} />
            </div>
            <div className="menu-labs-title">
              {sipStatus?.lan_ip
                ? `${sipStatus.lan_ip}:${sipStatus.port} · ${Object.keys(sipStatus.registered_users || {}).join(", ") || "no ext"}`
                : "XLS-R 300M + AASIST + WHISPER"}
            </div>
          </a>
        </div>
      )}

      <style>{`
        .lusion-nav {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          z-index: 80;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 24px var(--edge);
          pointer-events: none;
          transition: color 0.25s ease;
        }
        .lusion-wordmark {
          pointer-events: auto;
          font-size: 16px;
          font-weight: 700;
          letter-spacing: 0.22em;
          color: var(--color-black);
          transition: color 0.25s ease;
        }
        .lusion-nav.is-over-dark .lusion-wordmark {
          color: var(--color-white);
        }
        .lusion-nav-right {
          pointer-events: auto;
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .lusion-wave-btn {
          width: 40px;
          height: 40px;
          border-radius: 50%;
          border: none;
          background: var(--color-dark-white);
          color: var(--color-black);
          display: flex;
          align-items: center;
          justify-content: center;
          transition: transform 0.25s ease, background 0.25s ease;
        }
        .lusion-wave-btn:hover {
          transform: scale(1.06);
          background: var(--color-white);
        }
        .wave-svg {
          width: 22px;
          height: 12px;
        }
        .lusion-wave-btn.is-active .wave-svg {
          animation: lusionWave 1.4s ease-in-out infinite;
        }
        @keyframes lusionWave {
          0%, 100% { transform: scaleY(1); }
          50% { transform: scaleY(0.55); }
        }
        .lusion-talk-pill {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          height: 40px;
          padding: 0 18px;
          border-radius: 999px;
          background: var(--color-pill-dark);
          color: var(--color-white);
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.1em;
          transition: background 0.25s ease, transform 0.25s ease;
        }
        .lusion-talk-pill:hover {
          background: var(--color-blue);
          transform: translateY(-1px);
        }
        .pill-dot {
          width: 5px;
          height: 5px;
          border-radius: 50%;
          background: var(--color-green);
        }
        .lusion-menu-pill {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          height: 40px;
          padding: 0 18px;
          border-radius: 999px;
          border: 1px solid rgba(0, 0, 0, 0.08);
          background: var(--color-white);
          color: var(--color-black);
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.1em;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.06);
          transition: background 0.2s ease;
        }
        .lusion-menu-pill:hover {
          background: var(--color-dark-white);
        }
        .menu-dots {
          display: inline-flex;
          gap: 3px;
        }
        .menu-dots i {
          width: 4px;
          height: 4px;
          border-radius: 50%;
          background: currentColor;
          display: block;
        }
        .lusion-menu-stack {
          position: fixed;
          top: 76px;
          right: var(--edge);
          z-index: 79;
          width: min(300px, calc(100vw - 40px));
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .menu-card {
          border-radius: var(--global-border-radius);
          padding: 20px 22px;
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.16);
        }
        .menu-card-white {
          background: var(--color-white);
          color: var(--color-black);
        }
        .menu-card-black {
          background: var(--color-black);
          color: var(--color-white);
          display: flex;
          flex-direction: column;
          gap: 16px;
          transition: transform 0.25s ease, background 0.25s ease;
        }
        .menu-card-black:hover {
          background: var(--color-blue);
          transform: translateY(-2px);
        }
        .menu-list {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .menu-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 16px;
          font-weight: 500;
          letter-spacing: -0.01em;
          padding: 4px 0;
          transition: color 0.2s ease, transform 0.2s ease;
        }
        .menu-item:hover {
          color: var(--color-blue);
          transform: translateX(4px);
        }
        .menu-active-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--color-blue);
        }
        .menu-card-account {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .menu-user-email {
          font-size: 13px;
          color: var(--ink-1);
          word-break: break-all;
        }
        .menu-logout-btn {
          margin-top: 4px;
          align-self: flex-start;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 7px 12px;
          border-radius: 999px;
          border: 1px solid rgba(0, 0, 0, 0.12);
          background: var(--color-off-white);
          color: var(--color-black);
          font-size: 10px;
          font-weight: 600;
          letter-spacing: 0.1em;
        }
        .menu-logout-btn:hover {
          background: var(--color-black);
          color: var(--color-white);
        }
        .menu-labs-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .menu-labs-title {
          font-size: 15px;
          font-weight: 600;
          letter-spacing: 0.02em;
        }
        @media (max-width: 560px) {
          .lusion-talk-pill { display: none; }
        }
      `}</style>
    </>
  );
}

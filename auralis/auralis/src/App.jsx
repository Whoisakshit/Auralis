import { useEffect, useRef, useState } from "react";

import Preloader from "./components/Preloader.jsx";
import Navbar from "./components/Navbar.jsx";
import Hero from "./components/Hero.jsx";
import VoiceDetector from "./components/VoiceDetector.jsx";
import HowItWorks from "./components/HowItWorks.jsx";
import LusionCanvas from "./components/LusionCanvas.jsx";
import Footer from "./components/Footer.jsx";
import Login from "./components/Login.jsx";

import {
  isBackendConfigured,
  getLiveResult,
  getSipStatus,
  setSipLanguage,
  getCallHistory,
  deleteCallHistoryItem,
} from "./services/api.js";

function playSpoofChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [880, 660].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.0001, now + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.15);
    });
    setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch {
    // Ignore autoplay restrictions
  }
}

export default function App() {
  const [user, setUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem("auralis_user");
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  const [liveResult, setLiveResult] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [backendStatus, setBackendStatus] = useState("connecting");
  const [sipStatus, setSipStatus] = useState(null);
  const [callHistory, setCallHistory] = useState([]);
  const [alertMuted, setAlertMuted] = useState(false);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [spoofAlertActive, setSpoofAlertActive] = useState(false);
  const fakeStreakRef = useRef(0);
  const lastResultSigRef = useRef("");

  useEffect(() => {
    if (!user) {
      setLiveResult(null);
      setLastUpdated(null);
      setSipStatus(null);
      setCallHistory([]);
      setSpoofAlertActive(false);
      fakeStreakRef.current = 0;
      return;
    }

    let mounted = true;

    const refreshHistory = async () => {
      const items = await getCallHistory(20).catch(() => []);
      if (mounted) setCallHistory(items);
    };

    const fetchLiveResult = async () => {
      try {
        const [data, sip] = await Promise.all([
          getLiveResult(),
          getSipStatus().catch(() => null),
        ]);
        if (!mounted) return;
        setBackendStatus("connected");
        if (sip) setSipStatus(sip);
        if (data?.result) {
          const r = data.result;
          setLiveResult(r);
          setLastUpdated(new Date());

          const sig = `${r.source || ""}:${r.duration || 0}:${r.prediction || ""}:${r.trust_score ?? ""}`;
          if (sig !== lastResultSigRef.current) {
            lastResultSigRef.current = sig;
            const predUpper = String(r.prediction || "").toUpperCase();
            const tScore = Number(r.trust_score ?? r.authenticity_score ?? 100);
            if ((predUpper === "FAKE" || predUpper === "AI-GENERATED") && tScore < 45) {
              fakeStreakRef.current += 1;
              if (fakeStreakRef.current >= 2) {
                setSpoofAlertActive(true);
                setAlertDismissed(false);
                if (!alertMuted) playSpoofChime();
              }
            } else if (predUpper === "REAL") {
              fakeStreakRef.current = 0;
              setSpoofAlertActive(false);
            }
            if (String(r.source || "").startsWith("sip:")) {
              refreshHistory();
            }
          }
        }
      } catch (error) {
        if (!mounted) return;
        setBackendStatus("offline");
      }
    };

    fetchLiveResult();
    refreshHistory();
    const interval = setInterval(fetchLiveResult, 1500);
    const historyInterval = setInterval(refreshHistory, 10000);

    return () => {
      mounted = false;
      clearInterval(interval);
      clearInterval(historyInterval);
    };
  }, [user, alertMuted]);

  const handleLogin = (loggedInUser) => setUser(loggedInUser);

  const handleLogout = () => {
    localStorage.removeItem("auralis_token");
    localStorage.removeItem("auralis_user");
    setUser(null);
    setLiveResult(null);
    setLastUpdated(null);
  };

  const handleSipLanguageChange = async (lang) => {
    const res = await setSipLanguage(lang).catch(() => null);
    if (res) {
      setSipStatus((prev) => ({ ...(prev || {}), ...res }));
    }
  };

  const handleDeleteCall = async (callId) => {
    const ok = await deleteCallHistoryItem(callId).catch(() => false);
    if (ok) {
      setCallHistory((prev) => prev.filter((item) => item.id !== callId));
    }
  };

  if (!user) {
    return <Login onLogin={handleLogin} />;
  }

  const sipLang = sipStatus?.language || "hi";

  const prediction = liveResult?.prediction || "WAITING";
  const confidence =
    typeof liveResult?.confidence === "number"
      ? Math.round(liveResult.confidence * 100)
      : 0;
  const trustScore =
    liveResult?.trust_score ?? liveResult?.authenticity_score ?? null;
  const riskScore =
    liveResult?.alert?.risk_score ?? liveResult?.alert?.score ?? null;
  const riskLevel = liveResult?.alert?.risk_level ?? "UNKNOWN";

  return (
    <div className="app">
      <Preloader />
      <Navbar user={user} onLogout={handleLogout} sipStatus={sipStatus} />

      {spoofAlertActive && !alertDismissed && (
        <div className="spoof-alert-banner" role="alert">
          <div className="spoof-alert-copy">
            <strong>SPOOFED VOICE DETECTED</strong>
            <span>
              Live call trust score stayed below 45% across consecutive checks. Verify caller identity before sharing information.
            </span>
          </div>
          <div className="spoof-alert-actions">
            <button
              type="button"
              className="spoof-alert-btn"
              onClick={() => setAlertMuted((m) => !m)}
            >
              {alertMuted ? "UNMUTE" : "MUTE"}
            </button>
            <button
              type="button"
              className="spoof-alert-btn"
              onClick={() => setAlertDismissed(true)}
            >
              DISMISS
            </button>
          </div>
        </div>
      )}

      <main>
        <Hero />

        <section id="analysis" className="analysis-section">
          <VoiceDetector />
        </section>

        <HowItWorks />

        {callHistory.length > 0 && (
          <section id="call-history" className="call-history-section">
            <div className="call-history-inner">
              <div className="call-history-head">
                <div>
                  <span className="label-mono">LOCAL SQLITE CALL LOG</span>
                  <h2>Recent Verified Calls</h2>
                </div>
                <span className="label-mono">{callHistory.length} RECORDED</span>
              </div>
              <div className="call-history-list">
                {callHistory.map((call) => {
                  const isFake = String(call.final_prediction).toUpperCase().includes("FAKE");
                  return (
                    <article key={call.id} className="call-history-card">
                      <div className="call-history-top">
                        <span className={`call-pill ${isFake ? "fake" : "real"}`}>
                          {call.final_prediction}
                        </span>
                        <span className="label-mono">
                          {Number(call.duration || 0).toFixed(1)}s · {String(call.language || "hi").toUpperCase()}
                        </span>
                        <span className="label-mono">
                          AVG {Number(call.avg_trust_score || 0).toFixed(1)}% · MIN {Number(call.min_trust_score || 0).toFixed(1)}%
                        </span>
                        <button
                          type="button"
                          className="call-delete-btn label-mono"
                          onClick={() => handleDeleteCall(call.id)}
                        >
                          REMOVE
                        </button>
                      </div>
                      <p className="call-history-transcript">
                        {call.transcript || "No transcript captured."}
                      </p>
                      <div className="call-history-meta label-mono">
                        <span>{call.source_file}</span>
                        <span>{new Date(call.ended_at).toLocaleString()}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* Lusion-style #000000 immersive interlude */}
        <section id="lusion-interlude" className="lusion-interlude">
          <div className="interlude-canvas">
            <LusionCanvas variant="interlude" />
          </div>
          <div className="interlude-overlay">
            <span className="label-mono" style={{ color: "rgba(255,255,255,0.65)" }}>
              REAL-TIME ACOUSTIC DEFENSE
            </span>
            <h2>Is your voice pipeline protected?</h2>
            <p>
              Every call is scored for speaker trust, inspected for neural
              cloning artifacts, and transcribed in real time.
            </p>
            <a href="#detect" className="interlude-pill">
              TEST AUDIO NOW
            </a>
          </div>
        </section>
      </main>

      <Footer />

      {/* Status pill */}
      <div className="mode-badge label-mono" role="status">
        <span className="dot" />
        {isBackendConfigured()
          ? sipStatus?.running
            ? `SIP :${sipStatus.port} (${Object.keys(sipStatus.registered_users || {}).length} EXT · ${sipLang.toUpperCase()})`
            : "XLS-R + AASIST LIVE"
          : "DEMO MODE"}
      </div>

      {/* Live Telecom Result Card */}
      {liveResult && (
        <div className="telecom-result">
          <div className="telecom-header">
            <div className="telecom-title label-mono">AURALIS LIVE CALL</div>
            <div
              className={`live-indicator ${
                backendStatus === "connected" ? "connected" : "offline"
              }`}
            >
              <span className="live-dot" />
              {backendStatus === "connected" ? "LIVE" : "OFFLINE"}
            </div>
          </div>

          <div className="telecom-lang-bar" role="group" aria-label="Live call transcript language">
            {[
              { id: "hi", label: "HINDI" },
              { id: "en", label: "ENGLISH" },
              { id: "auto", label: "AUTO" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`telecom-lang-btn ${sipLang === opt.id ? "active" : ""}`}
                onClick={() => handleSipLanguageChange(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            className={`telecom-prediction ${
              prediction === "FAKE" || prediction === "AI-GENERATED"
                ? "fake"
                : prediction === "REAL"
                ? "real"
                : ""
            }`}
          >
            {prediction}
          </div>

          <div className="telecom-row">
            <span>Confidence</span>
            <strong>{confidence}%</strong>
          </div>
          {trustScore !== null && (
            <div className="telecom-row">
              <span>Trust Score</span>
              <strong>{Number(trustScore).toFixed(1)}%</strong>
            </div>
          )}
          <div className="telecom-row">
            <span>Risk Score</span>
            <strong>{riskScore !== null ? riskScore : "N/A"}</strong>
          </div>
          <div className="telecom-row">
            <span>Risk Level</span>
            <strong>{riskLevel}</strong>
          </div>
          <div className="telecom-transcript">
            <div className="telecom-transcript-label label-mono">
              {sipLang === "hi"
                ? "LIVE HINDI TRANSCRIPT"
                : sipLang === "en"
                ? "LIVE ENGLISH TRANSCRIPT"
                : "LIVE CALL TRANSCRIPT"}
            </div>
            <div className="telecom-transcript-body">
              {liveResult.transcript
                ? `“${liveResult.transcript}”`
                : "Listening for speech..."}
            </div>
          </div>
          {lastUpdated && (
            <div className="telecom-updated label-mono">
              Updated {lastUpdated.toLocaleTimeString()}
            </div>
          )}
        </div>
      )}

      <style>{`
        .lusion-interlude {
          position: relative;
          min-height: 460px;
          background: var(--color-black);
          color: var(--color-white);
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          padding: 80px var(--edge);
          text-align: center;
        }
        .interlude-canvas {
          position: absolute;
          inset: 0;
          z-index: 0;
        }
        .interlude-overlay {
          position: relative;
          z-index: 1;
          max-width: 680px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 18px;
        }
        .interlude-overlay h2 {
          font-size: clamp(32px, 5vw, 60px);
          color: var(--color-white);
        }
        .interlude-overlay p {
          color: rgba(255, 255, 255, 0.72);
          max-width: 500px;
        }
        .interlude-pill {
          margin-top: 8px;
          padding: 14px 26px;
          border-radius: 999px;
          background: var(--color-white);
          color: var(--color-black);
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.1em;
          transition: background 0.25s ease, color 0.25s ease, transform 0.25s ease;
        }
        .interlude-pill:hover {
          background: var(--color-green);
          transform: translateY(-2px);
        }
        .mode-badge {
          position: fixed;
          bottom: 18px;
          right: 18px;
          z-index: 50;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 8px 14px;
          border-radius: var(--radius-full);
          background: var(--color-white);
          border: 1px solid rgba(0, 0, 0, 0.08);
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.08);
          color: var(--color-black);
        }
        .mode-badge .dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--color-blue);
        }
        .telecom-result {
          position: fixed;
          bottom: 64px;
          right: 18px;
          z-index: 60;
          width: 295px;
          max-width: calc(100vw - 32px);
          padding: 18px;
          border-radius: var(--global-border-radius);
          background: var(--color-white);
          border: 1px solid rgba(0, 0, 0, 0.08);
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.14);
          color: var(--color-black);
        }
        .telecom-lang-bar {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 4px;
          margin-bottom: 10px;
          padding: 3px;
          border-radius: 999px;
          background: var(--color-off-white);
        }
        .telecom-lang-btn {
          border: 0;
          background: transparent;
          color: var(--ink-2);
          font-family: var(--font-mono);
          font-size: 9.5px;
          font-weight: 600;
          padding: 5px 6px;
          border-radius: 999px;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .telecom-lang-btn.active {
          background: var(--color-black);
          color: var(--color-white);
        }
        .telecom-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 8px;
        }
        .live-indicator {
          display: flex;
          align-items: center;
          gap: 5px;
          font-size: 9px;
          font-family: var(--font-mono);
        }
        .live-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--color-emerald);
        }
        .live-indicator.offline .live-dot {
          background: #9ca3af;
        }
        .telecom-prediction {
          font-size: 24px;
          font-weight: 700;
          margin-bottom: 10px;
        }
        .telecom-prediction.real {
          color: var(--color-emerald);
        }
        .telecom-prediction.fake {
          color: var(--color-danger);
        }
        .telecom-row {
          display: flex;
          justify-content: space-between;
          font-size: 12.5px;
          margin-top: 5px;
          color: var(--ink-1);
        }
        .telecom-transcript {
          margin-top: 10px;
          padding: 10px 12px;
          border-radius: 12px;
          background: var(--color-off-white);
          font-size: 12.5px;
          color: var(--color-black);
        }
        .telecom-transcript-label {
          font-size: 9px;
          letter-spacing: 0.08em;
          color: var(--ink-2);
          margin-bottom: 4px;
        }
        .telecom-transcript-body {
          max-height: 110px;
          overflow-y: auto;
          line-height: 1.45;
          word-break: break-word;
        }
        .telecom-updated {
          margin-top: 10px;
          padding-top: 8px;
          border-top: 1px solid rgba(0, 0, 0, 0.07);
          font-size: 10px;
        }
        .spoof-alert-banner {
          position: fixed;
          top: 76px;
          left: 50%;
          transform: translateX(-50%);
          z-index: 80;
          width: min(760px, calc(100vw - 32px));
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 14px 18px;
          border-radius: 16px;
          background: #dc2626;
          color: #ffffff;
          box-shadow: 0 20px 50px rgba(220, 38, 38, 0.35);
          animation: spoofPulse 1.4s ease-in-out infinite;
        }
        @keyframes spoofPulse {
          0%, 100% { box-shadow: 0 18px 45px rgba(220, 38, 38, 0.35); }
          50% { box-shadow: 0 22px 60px rgba(220, 38, 38, 0.65); }
        }
        .spoof-alert-copy {
          display: flex;
          flex-direction: column;
          gap: 2px;
          font-size: 12.5px;
        }
        .spoof-alert-copy strong {
          font-family: var(--font-mono);
          font-size: 11px;
          letter-spacing: 0.08em;
        }
        .spoof-alert-actions {
          display: flex;
          gap: 8px;
          flex-shrink: 0;
        }
        .spoof-alert-btn {
          border: 1px solid rgba(255, 255, 255, 0.45);
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
          font-family: var(--font-mono);
          font-size: 10px;
          font-weight: 600;
          padding: 6px 10px;
          border-radius: 999px;
          cursor: pointer;
        }
        .call-history-section {
          padding: 72px var(--edge);
          background: var(--color-off-white);
        }
        .call-history-inner {
          max-width: 1120px;
          margin: 0 auto;
        }
        .call-history-head {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 16px;
          margin-bottom: 24px;
        }
        .call-history-head h2 {
          font-size: clamp(28px, 3.6vw, 42px);
          margin-top: 6px;
        }
        .call-history-list {
          display: grid;
          gap: 12px;
        }
        .call-history-card {
          background: var(--color-white);
          border: 1px solid rgba(0, 0, 0, 0.07);
          border-radius: 16px;
          padding: 16px 18px;
        }
        .call-history-top {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 12px;
          margin-bottom: 10px;
        }
        .call-pill {
          font-family: var(--font-mono);
          font-size: 10px;
          font-weight: 700;
          padding: 4px 10px;
          border-radius: 999px;
        }
        .call-pill.real {
          background: rgba(16, 185, 129, 0.12);
          color: var(--color-emerald);
        }
        .call-pill.fake {
          background: rgba(239, 68, 68, 0.12);
          color: var(--color-danger);
        }
        .call-delete-btn {
          margin-left: auto;
          border: 1px solid rgba(0, 0, 0, 0.12);
          background: transparent;
          color: var(--ink-2);
          font-size: 9.5px;
          padding: 4px 10px;
          border-radius: 999px;
          cursor: pointer;
        }
        .call-history-transcript {
          font-size: 14px;
          line-height: 1.5;
          color: var(--color-black);
          margin: 0 0 10px;
        }
        .call-history-meta {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          font-size: 10px;
          color: var(--ink-2);
        }
      `}</style>
    </div>
  );
}

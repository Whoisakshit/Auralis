import { useState } from "react";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

export default function Login({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const body = mode === "login" ? { email, password } : { name, email, password };

      const response = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Authentication failed");
      }

      if (mode === "login") {
        localStorage.setItem("auralis_token", data.token);
        localStorage.setItem("auralis_user", JSON.stringify(data.user));
        onLogin(data.user);
      } else {
        setMode("login");
        setPassword("");
        setError("Account created successfully. Please sign in.");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="lusion-auth-page">
      <div className="lusion-auth-card">
        <div className="auth-head">
          <span className="auth-brand">AURALIS</span>
          <span className="label-mono">VOICE SECURITY</span>
        </div>

        <h1 className="auth-title">
          {mode === "login" ? "Welcome back" : "Create account"}
        </h1>

        <p className="auth-subtitle">
          {mode === "login"
            ? "Sign in to access real-time deepfake detection, trust scoring, and voice-to-text."
            : "Start verifying human vs. AI-cloned voices."}
        </p>

        <form onSubmit={submit}>
          {mode === "signup" && (
            <div className="auth-field">
              <label className="label-mono">Name</label>
              <input
                type="text"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}

          <div className="auth-field">
            <label className="label-mono">Email</label>
            <input
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="auth-field">
            <label className="label-mono">Password</label>
            <input
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
            />
          </div>

          {error && (
            <div
              className={`auth-msg ${
                error.includes("successfully") ? "is-success" : ""
              }`}
            >
              {error}
            </div>
          )}

          <button className="btn btn-primary auth-btn" type="submit" disabled={loading}>
            {loading
              ? "PROCESSING..."
              : mode === "login"
              ? "SIGN IN"
              : "CREATE ACCOUNT"}
          </button>
        </form>

        <div className="auth-switch">
          {mode === "login" ? (
            <>
              Don't have an account?
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError("");
                }}
              >
                Create one
              </button>
            </>
          ) : (
            <>
              Already have an account?
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </div>

      <style>{`
        .lusion-auth-page {
          min-height: 100vh;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px;
          background: var(--color-off-white);
        }
        .lusion-auth-card {
          width: min(440px, 100%);
          background: var(--color-white);
          border-radius: var(--global-border-radius);
          padding: 38px;
          box-shadow: 0 30px 80px rgba(18, 20, 22, 0.08);
          border: 1px solid rgba(0, 0, 0, 0.06);
        }
        .auth-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 26px;
        }
        .auth-brand {
          font-size: 14px;
          font-weight: 700;
          letter-spacing: 0.24em;
          color: var(--color-black);
        }
        .auth-title {
          font-size: 32px;
          color: var(--color-black);
        }
        .auth-subtitle {
          margin: 10px 0 26px;
          font-size: 14px;
          color: var(--ink-2);
        }
        .auth-field {
          display: flex;
          flex-direction: column;
          gap: 7px;
          margin-bottom: 16px;
        }
        .auth-field input {
          height: 48px;
          padding: 0 16px;
          border-radius: 14px;
          border: 1px solid rgba(0, 0, 0, 0.1);
          background: var(--color-off-white);
          color: var(--color-black);
          font-size: 14px;
          outline: none;
          transition: border-color 0.2s ease, background 0.2s ease;
        }
        .auth-field input:focus {
          border-color: var(--color-blue);
          background: var(--color-white);
        }
        .auth-msg {
          margin-bottom: 14px;
          padding: 10px 14px;
          border-radius: 12px;
          font-size: 12.5px;
          background: rgba(255, 76, 65, 0.1);
          color: #b91c1c;
        }
        .auth-msg.is-success {
          background: rgba(16, 185, 129, 0.1);
          color: #065f46;
        }
        .auth-btn {
          width: 100%;
          justify-content: center;
          margin-top: 6px;
        }
        .auth-switch {
          margin-top: 22px;
          text-align: center;
          font-size: 13px;
          color: var(--ink-2);
        }
        .auth-switch button {
          margin-left: 6px;
          border: none;
          background: transparent;
          color: var(--color-blue);
          font-weight: 600;
        }
      `}</style>
    </div>
  );
}

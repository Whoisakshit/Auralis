import { Mic, Square, AlertTriangle } from "lucide-react";

function formatTimer(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function MicrophoneRecorder({
  isRecording,
  elapsed,
  error,
  devices = [],
  selectedDeviceId = "",
  onSelectDevice,
  silentWarning = false,
  onStart,
  onStop,
}) {
  return (
    <div className="mic-panel">
      {devices.length > 0 && (
        <div className="mic-device-wrap">
          <label htmlFor="mic-device-select" className="label-mono">
            INPUT DEVICE
          </label>
          <select
            id="mic-device-select"
            className="mic-device-select focus-ring"
            value={selectedDeviceId}
            disabled={isRecording}
            onChange={(e) => onSelectDevice && onSelectDevice(e.target.value)}
          >
            {devices.map((d, idx) => (
              <option key={d.deviceId || idx} value={d.deviceId}>
                {d.label || `Microphone ${idx + 1}`}
              </option>
            ))}
          </select>
        </div>
      )}

      <button
        type="button"
        className={`mic-btn ${isRecording ? "is-recording" : ""} focus-ring`}
        onClick={isRecording ? onStop : onStart}
        aria-pressed={isRecording}
      >
        {isRecording ? <Square size={20} /> : <Mic size={20} />}
      </button>

      <div className="mic-status">
        {isRecording ? (
          <>
            <span className="mic-live label-mono">
              <span className="dot pulse-dot" /> RECORDING
            </span>
            <span className="mic-timer">{formatTimer(elapsed)}</span>
          </>
        ) : (
          <span className="label-mono mic-idle">USE MICROPHONE</span>
        )}
      </div>

      {silentWarning && isRecording && (
        <div className="mic-error" role="status">
          <AlertTriangle size={14} /> No audio signal detected — stop and pick another input device above (or unmute Brave/Windows mic).
        </div>
      )}

      {error && (
        <div className="mic-error" role="alert">
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      <style>{`
        .mic-panel { display: flex; flex-direction: column; align-items: center; gap: 12px; width: 100%; }
        .mic-device-wrap {
          display: flex;
          flex-direction: column;
          gap: 5px;
          width: 100%;
        }
        .mic-device-select {
          width: 100%;
          height: 38px;
          padding: 0 12px;
          border-radius: 10px;
          border: 1px solid rgba(0, 0, 0, 0.12);
          background: var(--color-off-white);
          color: var(--color-black);
          font-size: 12.5px;
          font-family: inherit;
        }
        .mic-device-select:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .mic-btn {
          width: 68px; height: 68px;
          border-radius: 50%;
          border: 1px solid rgba(26, 47, 251, 0.25);
          background: var(--color-pill-dark);
          color: var(--color-white);
          display: flex; align-items: center; justify-content: center;
          transition: box-shadow 0.25s ease, transform 0.2s ease, background 0.2s ease;
          box-shadow: 0 10px 28px rgba(18, 20, 22, 0.18);
        }
        .mic-btn:hover { transform: scale(1.05); background: var(--color-blue); }
        .mic-btn.is-recording {
          color: #ffffff;
          border-color: rgba(255, 76, 65, 0.6);
          background: #d92d20;
          animation: micPulse 1.6s ease-in-out infinite;
        }
        @keyframes micPulse {
          0%, 100% { box-shadow: 0 0 18px rgba(255, 76, 65, 0.3); }
          50% { box-shadow: 0 0 34px rgba(255, 76, 65, 0.55); }
        }
        .mic-status { display: flex; flex-direction: column; align-items: center; gap: 4px; }
        .mic-live { display: inline-flex; align-items: center; gap: 6px; color: #d92d20; }
        .mic-live .dot { width: 6px; height: 6px; border-radius: 50%; background: #ff4c41; }
        .mic-timer { font-family: var(--font-mono); font-size: 15px; color: var(--color-black); }
        .mic-idle { color: var(--ink-2); }
        .mic-error {
          display: flex; align-items: center; gap: 6px;
          font-size: 12px; color: #b45309;
          background: rgba(245, 158, 11, 0.1);
          border: 1px solid rgba(245, 158, 11, 0.3);
          padding: 8px 12px; border-radius: 10px;
          text-align: left;
        }
      `}</style>
    </div>
  );
}

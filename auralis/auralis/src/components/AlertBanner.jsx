import { motion } from "framer-motion";
import { ShieldAlert, PhoneCall, Mail, MessageSquareWarning } from "lucide-react";

const TONE = {
  LOW: { color: "#4be6a3", label: "Low risk" },
  MEDIUM: { color: "#e0a06a", label: "Medium risk" },
  HIGH: { color: "#ff6b6b", label: "High risk" },
  CRITICAL: { color: "#ff3b3b", label: "Critical risk" },
};

const CHANNEL_ICON = {
  ui: MessageSquareWarning,
  email: Mail,
  sms: PhoneCall,
};

// Pre-transaction warning prompt. Renders nothing for LOW risk — this is
// meant to interrupt only when a secondary verification step is actually
// recommended (the "Alerting and User Interaction Layer" in the spec).
export default function AlertBanner({ alert }) {
  if (!alert || !alert.shouldAlert) return null;

  const tone = TONE[alert.riskLevel] || TONE.MEDIUM;

  return (
    <motion.div
      className="alert-banner glass"
      role="alert"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      style={{ "--alert-color": tone.color }}
    >
      <div className="alert-banner-head">
        <ShieldAlert size={18} />
        <span className="label-mono">{tone.label.toUpperCase()} — VERIFICATION RECOMMENDED</span>
      </div>

      <p className="alert-banner-action">{alert.recommendedAction}</p>

      {alert.channels?.length > 0 && (
        <div className="alert-banner-channels">
          {alert.channels.map((channel) => {
            const Icon = CHANNEL_ICON[channel] || MessageSquareWarning;
            return (
              <span key={channel} className="alert-channel label-mono">
                <Icon size={12} /> {channel.toUpperCase()}
              </span>
            );
          })}
        </div>
      )}

      <style>{`
        .alert-banner {
          border: 1px solid color-mix(in srgb, var(--alert-color) 45%, transparent);
          background: color-mix(in srgb, var(--alert-color) 10%, rgba(255,255,255,0.02));
          padding: 16px 20px;
          border-radius: 14px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          width: 100%;
          margin-bottom: 22px;
        }
        .alert-banner-head {
          display: flex; align-items: center; gap: 8px;
          color: var(--alert-color);
        }
        .alert-banner-action {
          color: var(--ink-1);
          font-size: 14px;
          line-height: 1.5;
        }
        .alert-banner-channels {
          display: flex; gap: 10px; flex-wrap: wrap;
        }
        .alert-channel {
          display: inline-flex; align-items: center; gap: 5px;
          color: var(--ink-2);
        }
      `}</style>
    </motion.div>
  );
}

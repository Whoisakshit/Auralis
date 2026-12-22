"""
Real-Time Risk Scoring Engine + Alerting Layer
------------------------------------------------
Turns a raw model prediction + confidence into an actionable risk
assessment: a risk tier, a recommended response, and which alert
channels should fire. Thresholds are configurable per call scenario
(e.g. a high-value banking transaction should trigger alerts earlier
than a casual call).

This is intentionally dependency-free so it can be unit tested and
swapped into any endpoint (REST, WebSocket, batch) without pulling in
FastAPI or the model itself.
"""

from typing import Optional, Dict, Any, List

# --------------------------------------------------------------------
# THRESHOLDS (confidence is 0-100, matching detector.py's raw output)
# --------------------------------------------------------------------

DEFAULT_THRESHOLDS = {
    "high": 85,    # AI-flagged + confidence >= this -> HIGH (or CRITICAL)
    "medium": 60,  # AI-flagged + confidence >= this -> MEDIUM
}

# Scenarios where a missed detection is expensive, so we tighten the
# thresholds and escalate HIGH -> CRITICAL.
SENSITIVE_SCENARIOS = {"high_value_transaction", "privileged_access", "wire_transfer"}

RECOMMENDED_ACTIONS = {
    "LOW": "No action required. Continue normally.",
    "MEDIUM": "Recommend secondary verification (call back on a known, saved number).",
    "HIGH": "Escalate to a supervisor and require multi-factor verification before proceeding.",
    "CRITICAL": "Block the transaction/access request. Escalate immediately and require verified callback or in-person confirmation.",
}


def _is_ai_flag(prediction: str) -> bool:
    p = prediction.upper()
    return any(tok in p for tok in ("FAKE", "SPOOF", "AI", "CLON", "SYNTH"))


def compute_risk(
    prediction: str,
    confidence: float,
    context: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    prediction: label from the detector, e.g. "AI-GENERATED" or "REAL"
    confidence: 0-100 float (raw detector confidence, NOT the 0-1 value
                the frontend displays)
    context:    optional dict, e.g.
                {"scenario": "high_value_transaction", "known_contact": True}
    """

    context = context or {}
    scenario = context.get("scenario")

    thresholds = dict(DEFAULT_THRESHOLDS)
    if scenario in SENSITIVE_SCENARIOS:
        thresholds["high"] -= 15
        thresholds["medium"] -= 15

    ai_flag = _is_ai_flag(prediction)

    if not ai_flag:
        risk_level = "LOW"
    elif confidence >= thresholds["high"]:
        risk_level = "CRITICAL" if scenario in SENSITIVE_SCENARIOS else "HIGH"
    elif confidence >= thresholds["medium"]:
        risk_level = "MEDIUM"
    else:
        risk_level = "LOW"

    should_alert = risk_level in ("MEDIUM", "HIGH", "CRITICAL")

    channels: List[str] = []
    if should_alert:
        channels.append("ui")
    if risk_level in ("HIGH", "CRITICAL"):
        channels.extend(["email", "sms"])

    if "NO SPEECH" in prediction.upper() or "NO_SPEECH" in prediction.upper():
        risk_score = 0.0
    elif ai_flag:
        risk_score = round(float(confidence), 2)
    else:
        risk_score = round(max(0.0, 100.0 - float(confidence)), 2)

    return {
        "risk_level": risk_level,
        "risk_score": risk_score,
        "should_alert": should_alert,
        "confidence": round(float(confidence), 2),
        "recommended_action": RECOMMENDED_ACTIONS[risk_level],
        "alert_channels": channels,
        "scenario": scenario,
    }


def dispatch_alert(risk_result: Dict[str, Any], recipient: Optional[str] = None) -> None:
    """
    Stub for multi-channel dispatch. Swap the body of this function for a
    real SMS/email gateway call (e.g. Twilio, SES) or a message-queue
    publish once you have credentials. Kept separate from compute_risk()
    so the scoring logic stays testable without any network calls.
    """
    if not risk_result.get("should_alert"):
        return

    for channel in risk_result.get("alert_channels", []):
        print(
            f"[ALERT:{channel.upper()}] risk={risk_result['risk_level']} "
            f"recipient={recipient or 'default'} "
            f"action={risk_result['recommended_action']}"
        )

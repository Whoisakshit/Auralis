from config import (
    VOICE_WEIGHT,
    TEXT_WEIGHT,
    LOW_THRESHOLD,
    HIGH_THRESHOLD
)


def calculate_risk(voice_risk, text_risk):

    # Keep both inputs between 0 and 100
    voice_risk = max(0.0, min(100.0, float(voice_risk)))
    text_risk = max(0.0, min(100.0, float(text_risk)))

    # Combine voice and text risks
    integrated_risk = (
        VOICE_WEIGHT * voice_risk
        + TEXT_WEIGHT * text_risk
    )

    integrated_risk = round(integrated_risk, 2)

    # Determine risk level and verdict
    if integrated_risk < LOW_THRESHOLD:
        risk_level = "LOW"
        verdict = "LOW_RISK"

    elif integrated_risk < HIGH_THRESHOLD:
        risk_level = "MEDIUM"
        verdict = "SUSPICIOUS"

    else:
        risk_level = "HIGH"
        verdict = "SCAM_RISK"

    return {
        "voice_risk": round(voice_risk, 2),
        "text_risk": round(text_risk, 2),
        "integrated_risk": integrated_risk,
        "risk_level": risk_level,
        "verdict": verdict
    }
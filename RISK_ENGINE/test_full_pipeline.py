import sys
from pathlib import Path
import importlib.util

from risk_engine import calculate_risk


# ============================================================
# PATHS
# ============================================================

BASE_DIR = Path(__file__).resolve().parent
AURALIS_DIR = BASE_DIR.parent

CLASSIFIER_FILE = (
    AURALIS_DIR
    / "SCAM_CLASSIFIER"
    / "whisper_to_scam.py"
)

AUDIO_FILE = (
    AURALIS_DIR
    / "WHISPER"
    / "data"
    / "test_audio"
    / "test5_16k.wav"
)


# ============================================================
# LOAD CLASSIFIER
# ============================================================

spec = importlib.util.spec_from_file_location(
    "whisper_to_scam",
    CLASSIFIER_FILE
)

classifier_module = importlib.util.module_from_spec(spec)

spec.loader.exec_module(classifier_module)

analyze_audio_for_risk = (
    classifier_module.analyze_audio_for_risk
)


# ============================================================
# RUN WHISPER + SCAM CLASSIFIER
# ============================================================

print()
print("=" * 60)
print("        AURALIS FULL RISK PIPELINE TEST")
print("=" * 60)
print()

print("Running Whisper + Scam Classifier...")
print()

classifier_result = analyze_audio_for_risk(
    AUDIO_FILE
)


# ============================================================
# GET TEXT RISK
# ============================================================

text_risk = classifier_result["text_risk"]

print("-" * 60)
print("SCAM CLASSIFIER RESULT")
print("-" * 60)

print("Transcript :", classifier_result["transcript"])
print("Text Risk  :", text_risk)
print("Verdict    :", classifier_result["scam_verdict"])
print("Reason     :", classifier_result["reason"])


# ============================================================
# TEMPORARY VOICE RISK
# ============================================================

# Wav2Vec2 teammate's real output will replace this later.
voice_risk = 90


# ============================================================
# RISK ENGINE
# ============================================================

risk_result = calculate_risk(
    voice_risk,
    text_risk
)


# ============================================================
# FINAL OUTPUT
# ============================================================

print()
print("=" * 60)
print("              FINAL RISK ENGINE RESULT")
print("=" * 60)

print()

print("Voice Risk      :", risk_result["voice_risk"])
print("Text Risk       :", risk_result["text_risk"])
print("Integrated Risk :", risk_result["integrated_risk"])
print("Risk Level      :", risk_result["risk_level"])
print("Final Verdict   :", risk_result["verdict"])

print()

print("=" * 60)
print("           FULL PIPELINE TEST SUCCESSFUL")
print("=" * 60)
print()
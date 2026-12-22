
import sys
from pathlib import Path
import importlib.util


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


# ============================================================
# CHECK CLASSIFIER
# ============================================================

if not CLASSIFIER_FILE.exists():

    print("ERROR: Scam Classifier not found!")
    print("Expected:")
    print(CLASSIFIER_FILE)
    sys.exit(1)


# ============================================================
# LOAD SCAM CLASSIFIER
# ============================================================

spec = importlib.util.spec_from_file_location(
    "whisper_to_scam",
    CLASSIFIER_FILE
)

if spec is None or spec.loader is None:

    print("ERROR: Could not load Scam Classifier.")
    sys.exit(1)


classifier_module = importlib.util.module_from_spec(spec)

spec.loader.exec_module(classifier_module)


# ============================================================
# GET PUBLIC FUNCTION
# ============================================================

analyze_audio_for_risk = (
    classifier_module.analyze_audio_for_risk
)


# ============================================================
# TEST AUDIO
# ============================================================

audio_file = (
    AURALIS_DIR
    / "WHISPER"
    / "data"
    / "test_audio"
    / "test5_16k.wav"
)


if not audio_file.exists():

    print("ERROR: Test audio not found!")
    print("Expected:")
    print(audio_file)
    sys.exit(1)


# ============================================================
# RUN CLASSIFIER
# ============================================================

print()
print("=" * 60)
print("       TESTING SCAM CLASSIFIER → RISK ENGINE")
print("=" * 60)
print()

print("Audio:", audio_file)
print()
print("Running Whisper + GPT scam analysis...")
print()


try:

    result = analyze_audio_for_risk(
        audio_file
    )

except Exception as e:

    print()
    print("=" * 60)
    print("ERROR DURING CLASSIFIER TEST")
    print("=" * 60)
    print()
    print(str(e))
    print()

    sys.exit(1)


# ============================================================
# DISPLAY RESULT
# ============================================================

print("-" * 60)
print("CLASSIFIER OUTPUT")
print("-" * 60)

print()

print(
    "Transcript :",
    result["transcript"]
)

print(
    "Text Risk  :",
    result["text_risk"]
)

print(
    "Verdict    :",
    result["scam_verdict"]
)

print(
    "Reason     :",
    result["reason"]
)

print()

print("=" * 60)
print("CONNECTION TEST SUCCESSFUL")
print("=" * 60)
print()



import sys
import os
import json
import importlib.util
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI


# ============================================================
# PATHS
# ============================================================

BASE_DIR = Path(__file__).resolve().parent
AURALIS_DIR = BASE_DIR.parent

WHISPER_FILE = (
    AURALIS_DIR
    / "WHISPER"
    / "src"
    / "whisper_transcriber.py"
)


# ============================================================
# LOAD ENVIRONMENT
# ============================================================

ENV_FILE = BASE_DIR / ".env"

load_dotenv(ENV_FILE)

OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")

if not OPENAI_API_KEY:
    print("\nERROR: OPENAI_API_KEY not found!")
    print()
    print("Check this file:")
    print(ENV_FILE)
    print()
    print("It should contain:")
    print("OPENAI_API_KEY=YOUR_API_KEY")
    print()
    sys.exit(1)


# ============================================================
# OPENAI CLIENT
# ============================================================

client = OpenAI(
    api_key=OPENAI_API_KEY
)


# ============================================================
# LOAD WHISPER
# ============================================================

if not WHISPER_FILE.exists():

    print("\nERROR: whisper_transcriber.py not found!")
    print("Expected location:")
    print(WHISPER_FILE)
    sys.exit(1)


spec = importlib.util.spec_from_file_location(
    "whisper_transcriber",
    WHISPER_FILE
)

if spec is None or spec.loader is None:

    print("\nERROR: Could not load Whisper module.")
    sys.exit(1)


whisper_module = importlib.util.module_from_spec(spec)

spec.loader.exec_module(whisper_module)

WhisperTranscriber = whisper_module.WhisperTranscriber


# ============================================================
# GPT SCAM DETECTOR
# ============================================================

def detect_scam(transcript):

    prompt = f"""
You are the scam-risk detection engine for AURALIS.

AURALIS analyzes phone-call conversations to detect
scams, fraud, social engineering, and impersonation attacks.

Analyze the transcript below.

Look for indicators such as:

- OTP, PIN, password or credential requests
- Bank/account/payment fraud
- Requests to transfer money
- Fake bank/customer-support representatives
- Fake police/government/authority claims
- Impersonation
- Urgent threats or pressure
- Fake rewards, prizes or refunds
- Suspicious links
- Financial deception
- Identity theft
- Social engineering
- Other clearly fraudulent behavior

IMPORTANT:

1. Do NOT classify something as SCAM merely because
   money, banking, technology, AI or security is mentioned.

2. Normal business conversations can be NOT_SCAM.

3. Educational, technical, academic and harmless
   conversations should generally be NOT_SCAM.

4. Judge only the information present in the transcript.

5. Do not invent missing information.

6. Return ONLY valid JSON.

Use EXACTLY this structure:

{{
    "verdict": "SCAM",
    "risk_score": 0,
    "reason": "short explanation"
}}

Rules:

verdict:
- "SCAM" if the transcript shows strong evidence of scam/fraud.
- "NOT_SCAM" otherwise.

risk_score:
- Integer from 0 to 100.
- 0 = clearly safe
- 100 = extremely likely scam

Transcript:
{transcript}
"""

    response = client.responses.create(
        model="gpt-5.6-luna",
        input=prompt
    )

    raw_output = response.output_text.strip()

    return raw_output


# ============================================================
# PARSE GPT RESPONSE
# ============================================================

def parse_gpt_result(raw_output):

    try:

        data = json.loads(raw_output)

    except json.JSONDecodeError:

        # Sometimes the model may return markdown code fences.

        cleaned = (
            raw_output
            .replace("```json", "")
            .replace("```", "")
            .strip()
        )

        try:

            data = json.loads(cleaned)

        except json.JSONDecodeError:

            return {
                "verdict": "UNKNOWN",
                "risk_score": None,
                "reason": "Invalid JSON returned by GPT.",
                "raw_output": raw_output
            }


    # --------------------------------------------------------
    # VERDICT
    # --------------------------------------------------------

    verdict = str(
        data.get("verdict", "UNKNOWN")
    ).upper()

    if verdict not in ["SCAM", "NOT_SCAM"]:
        verdict = "UNKNOWN"


    # --------------------------------------------------------
    # RISK SCORE
    # --------------------------------------------------------

    risk_score = data.get(
        "risk_score",
        None
    )

    try:

        if risk_score is not None:

            risk_score = int(
                round(float(risk_score))
            )

            # Keep score between 0 and 100
            risk_score = max(
                0,
                min(100, risk_score)
            )

    except (ValueError, TypeError):

        risk_score = None


    # --------------------------------------------------------
    # REASON
    # --------------------------------------------------------

    reason = str(
        data.get(
            "reason",
            "No reason provided."
        )
    )


    return {
        "verdict": verdict,
        "risk_score": risk_score,
        "reason": reason,
        "raw_output": raw_output
    }


# ============================================================
# PUBLIC FUNCTION FOR RISK ENGINE
# ============================================================

def analyze_audio_for_risk(audio_path):
    """
    Run the complete Whisper + GPT scam analysis pipeline.

    This function is intended to be called by the Risk Engine.

    Returns:
        {
            "transcript": str,
            "text_risk": int or None,
            "scam_verdict": str,
            "reason": str
        }
    """

    audio_path = Path(audio_path)

    # --------------------------------------------------------
    # CHECK AUDIO
    # --------------------------------------------------------

    if not audio_path.exists():

        raise FileNotFoundError(
            f"Audio file not found: {audio_path}"
        )


    # --------------------------------------------------------
    # LOAD WHISPER
    # --------------------------------------------------------

    whisper = WhisperTranscriber(
        model_size="medium",
        device="cpu",
        compute_type="int8"
    )


    # --------------------------------------------------------
    # TRANSCRIBE AUDIO
    # --------------------------------------------------------

    whisper_result = whisper.transcribe(
        str(audio_path)
    )

    transcript = whisper_result["text"].strip()


    # --------------------------------------------------------
    # NO SPEECH
    # --------------------------------------------------------

    if not transcript:

        return {
            "transcript": "",
            "text_risk": 0,
            "scam_verdict": "NOT_SCAM",
            "reason": "No speech detected."
        }


    # --------------------------------------------------------
    # GPT SCAM ANALYSIS
    # --------------------------------------------------------

    raw_result = detect_scam(
        transcript
    )

    result = parse_gpt_result(
        raw_result
    )


    # --------------------------------------------------------
    # RETURN DATA FOR RISK ENGINE
    # --------------------------------------------------------

    return {
        "transcript": transcript,
        "text_risk": result["risk_score"],
        "scam_verdict": result["verdict"],
        "reason": result["reason"]
    }


# ============================================================
# MAIN PIPELINE
# ============================================================

def main(audio_path):

    audio_path = Path(audio_path)


    # --------------------------------------------------------
    # CHECK AUDIO
    # --------------------------------------------------------

    if not audio_path.exists():

        print("\nERROR: Audio file not found!")
        print(audio_path)
        sys.exit(1)


    # --------------------------------------------------------
    # HEADER
    # --------------------------------------------------------

    print()
    print("=" * 60)
    print("                    AURALIS")
    print("=" * 60)


    # --------------------------------------------------------
    # STEP 1: WHISPER
    # --------------------------------------------------------

    print()
    print("[1/3] Loading Whisper...")

    whisper = WhisperTranscriber(
        model_size="medium",
        device="cpu",
        compute_type="int8"
    )

    print("Whisper loaded successfully.")


    # --------------------------------------------------------
    # STEP 2: TRANSCRIPTION
    # --------------------------------------------------------

    print()
    print("[2/3] Transcribing audio...")
    print()

    whisper_result = whisper.transcribe(
        str(audio_path)
    )

    transcript = whisper_result["text"].strip()

    language = whisper_result["language"]

    language_probability = (
        whisper_result["language_probability"]
    )

    language_uncertain = (
        whisper_result["language_uncertain"]
    )


    print("-" * 60)
    print("                      TRANSCRIPTION")
    print("-" * 60)

    print(
        "Audio               :",
        audio_path.name
    )

    print(
        "Language            :",
        language
    )

    print(
        "Language Probability:",
        f"{language_probability:.4f}"
    )

    print(
        "Language Uncertain  :",
        language_uncertain
    )

    print()
    print("Transcript:")
    print(transcript)


    # --------------------------------------------------------
    # NO SPEECH
    # --------------------------------------------------------

    if not transcript:

        print()
        print("=" * 60)
        print("RESULT: NO SPEECH DETECTED")
        print("=" * 60)
        print()

        return


    # --------------------------------------------------------
    # STEP 3: GPT SCAM ANALYSIS
    # --------------------------------------------------------

    print()
    print("[3/3] Sending transcript to OpenAI...")
    print()


    try:

        raw_result = detect_scam(
            transcript
        )

    except Exception as e:

        print()
        print("=" * 60)
        print("ERROR: OpenAI API request failed.")
        print("=" * 60)
        print()
        print(str(e))
        print()

        return


    # --------------------------------------------------------
    # PARSE RESULT
    # --------------------------------------------------------

    result = parse_gpt_result(
        raw_result
    )


    # --------------------------------------------------------
    # DISPLAY SCAM ANALYSIS
    # --------------------------------------------------------

    print("-" * 60)
    print("                    SCAM ANALYSIS")
    print("-" * 60)

    print()

    print(
        "Verdict    :",
        result["verdict"]
    )

    if result["risk_score"] is not None:

        print(
            "Risk Score :",
            f'{result["risk_score"]}/100'
        )

    else:

        print(
            "Risk Score :",
            "UNKNOWN"
        )

    print(
        "Reason     :",
        result["reason"]
    )


    # --------------------------------------------------------
    # FINAL RESULT
    # --------------------------------------------------------

    print()
    print("=" * 60)
    print("                    FINAL RESULT")
    print("=" * 60)

    print()

    print(
        "SCAM VERDICT :",
        result["verdict"]
    )

    print(
        "TEXT RISK    :",
        result["risk_score"]
    )

    print(
        "REASON       :",
        result["reason"]
    )

    print()
    print("=" * 60)
    print("                  AURALIS COMPLETE")
    print("=" * 60)
    print()


# ============================================================
# ENTRY POINT
# ============================================================

if __name__ == "__main__":

    if len(sys.argv) < 2:

        print()
        print("Usage:")

        print(
            'python whisper_to_scam.py "path_to_audio.wav"'
        )

        print()

        print("Example:")

        print(
            'python whisper_to_scam.py '
            '"C:\\Users\\shrut\\Desktop\\AURALIS\\WHISPER\\data\\test_audio\\test5_16k.wav"'
        )

        print()

        sys.exit(1)


    audio_file = sys.argv[1]

    main(audio_file)


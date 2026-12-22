from fastapi import (
    FastAPI,
    UploadFile,
    File,
    Form,
    HTTPException,
    WebSocket,
    WebSocketDisconnect
)

from fastapi.middleware.cors import CORSMiddleware

import asyncio
from contextlib import asynccontextmanager
import shutil
import subprocess
import tempfile
import os
import io
import uuid

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly
from math import gcd

from dotenv import load_dotenv
from pydantic import BaseModel
import bcrypt
import jwt
from datetime import datetime, timedelta, timezone

from audio_processor import load_audio, denoise_audio
from db import (
    init_db,
    find_user_by_email,
    create_user,
    list_call_history,
    delete_call_history,
    DB_PATH,
)
from detector import detect_voice, get_model_status, SAMPLE_RATE
from risk_engine import compute_risk, dispatch_alert
from sip_bridge import SipRecordingWatcher
from sip_server import LocalSipServer
from transcriber import transcribe_audio


SIP_PORT = int(os.getenv("SIP_PORT", "5060"))
sip_server = LocalSipServer(port=SIP_PORT)


def _set_live_result(payload: dict) -> None:
    global LIVE_RESULT
    LIVE_RESULT = payload


sip_watcher = SipRecordingWatcher(on_result=_set_live_result)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await sip_server.start()
    sip_watcher.start()
    try:
        yield
    finally:
        sip_watcher.stop()
        sip_server.stop()


app = FastAPI(lifespan=lifespan)

# ==================================================
# LOCAL SQLITE DATABASE
# ==================================================

from pathlib import Path
load_dotenv(Path(__file__).resolve().parent / ".env")

init_db()
print(f"✅ Local SQLite database ready: {DB_PATH}")


# ==================================================
# AUTHENTICATION
# ==================================================

JWT_SECRET = os.getenv("JWT_SECRET", "auralis-local-dev-secret")


class SignupRequest(BaseModel):
    name: str
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


@app.post("/api/auth/signup")
async def signup(data: SignupRequest):

    email = data.email.strip().lower()

    existing_user = find_user_by_email(email)

    if existing_user:
        raise HTTPException(
            status_code=409,
            detail="Email already registered"
        )

    password_hash = bcrypt.hashpw(
        data.password.encode("utf-8"),
        bcrypt.gensalt()
    ).decode("utf-8")

    user_id = create_user(
        name=data.name.strip(),
        email=email,
        password_hash=password_hash,
    )

    return {
        "message": "Account created successfully",
        "user_id": str(user_id)
    }


@app.post("/api/auth/login")
async def login(data: LoginRequest):

    email = data.email.strip().lower()

    user = find_user_by_email(email)

    if not user:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    password_valid = bcrypt.checkpw(
        data.password.encode("utf-8"),
        user["password_hash"].encode("utf-8")
    )

    if not password_valid:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    token = jwt.encode(
        {
            "user_id": str(user["id"]),
            "email": user["email"],
            "exp": datetime.now(timezone.utc) + timedelta(hours=24)
        },
        JWT_SECRET,
        algorithm="HS256"
    )

    return {
        "message": "Login successful",
        "token": token,
        "user": {
            "id": str(user["id"]),
            "name": user["name"],
            "email": user["email"]
        }
    }


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

LIVE_RESULT = None

# ==================================================
# FIND FFMPEG AUTOMATICALLY
# ==================================================

FFMPEG_PATH = shutil.which("ffmpeg")

if FFMPEG_PATH is None:
    root = os.path.expandvars(
        r"%LOCALAPPDATA%\Microsoft\WinGet\Packages"
    )
    if os.path.isdir(root):
        for folder, subfolders, files in os.walk(root):
            if "ffmpeg.exe" in files:
                FFMPEG_PATH = os.path.join(folder, "ffmpeg.exe")
                break

print("FFmpeg:", FFMPEG_PATH)


# ==================================================
# HOME ROUTE
# ==================================================

@app.get("/")
def home():
    return {
        "message": "AURALIS Voice Cloning Detection Backend is running!",
        "status": "online",
        "model": get_model_status(),
        "sip": sip_server.status(),
    }


class SipLanguageRequest(BaseModel):
    language: str


@app.get("/api/sip/status")
def get_sip_status():
    return {
        **sip_server.status(),
        **sip_watcher.status(),
    }


@app.post("/api/sip/language")
def set_sip_language(body: SipLanguageRequest):
    lang = sip_watcher.set_language(body.language)
    return {
        "language": lang,
        **sip_watcher.status(),
    }


@app.get("/api/calls")
def get_calls(limit: int = 30):
    return {"calls": list_call_history(limit=limit)}


@app.delete("/api/calls/{call_id}")
def delete_call(call_id: int):
    ok = delete_call_history(call_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Call record not found")
    return {"deleted": True, "id": call_id}


# ==================================================
# HELPER — NORMALIZE CONFIDENCE
# ==================================================

def normalize_confidence(value):

    confidence = float(value)

    # Detector returns 0–100
    # Frontend expects 0–1
    if confidence > 1:
        confidence = confidence / 100.0

    return round(confidence, 4)


# ==================================================
# STEP 1–4: UPLOADED AUDIO DETECTION
# ==================================================

@app.post("/detect")
async def detect_voice_api(
    file: UploadFile = File(...),
    language: str = Form("auto"),
):

    # --------------------------------------------------
    # Check FFmpeg
    # --------------------------------------------------

    if FFMPEG_PATH is None:
        raise HTTPException(
            status_code=500,
            detail="FFmpeg was not found on the server"
        )

    # --------------------------------------------------
    # Validate uploaded file
    # --------------------------------------------------

    if not file.filename:
        raise HTTPException(
            status_code=400,
            detail="No file was uploaded"
        )

    allowed_extensions = {
        ".mp3",
        ".wav",
        ".m4a",
        ".flac",
        ".ogg",
        ".webm"
    }

    extension = os.path.splitext(
        file.filename
    )[1].lower()

    if extension not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail="Unsupported audio format"
        )

    # --------------------------------------------------
    # Read uploaded audio
    # --------------------------------------------------

    audio_data = await file.read()

    if len(audio_data) == 0:
        raise HTTPException(
            status_code=400,
            detail="Uploaded audio file is empty"
        )

    # --------------------------------------------------
    # File size limit
    # --------------------------------------------------

    MAX_FILE_SIZE = 10 * 1024 * 1024

    if len(audio_data) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=400,
            detail="Audio file is too large. Maximum size is 10 MB"
        )

    # --------------------------------------------------
    # Temporary files
    # --------------------------------------------------

    request_id = uuid.uuid4().hex
    tmp_dir = tempfile.gettempdir()
    input_file = os.path.join(tmp_dir, f"temp_input_{request_id}{extension}")
    output_file = os.path.join(tmp_dir, f"temp_output_{request_id}.wav")

    try:

        # Save uploaded file
        with open(input_file, "wb") as f:
            f.write(audio_data)

        # --------------------------------------------------
        # Convert → 16 kHz Mono WAV
        # --------------------------------------------------

        try:

            subprocess.run(
                [
                    FFMPEG_PATH,
                    "-y",
                    "-i",
                    input_file,
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    "-c:a",
                    "pcm_f32le",
                    output_file
                ],
                check=True,
                capture_output=True,
                text=True
            )

        except subprocess.CalledProcessError as e:

            print("FFmpeg error:")
            print(e.stderr)

            raise HTTPException(
                status_code=400,
                detail=(
                    "The uploaded audio could not be processed. "
                    "The file may be corrupted or invalid."
                )
            )

        # --------------------------------------------------
        # Load audio
        # --------------------------------------------------

        try:

            audio, sample_rate, duration = load_audio(
                output_file
            )

            if duration < 1:

                raise HTTPException(
                    status_code=400,
                    detail=(
                        "Audio is too short. "
                        "Please upload at least 1 second of audio."
                    )
                )

        except HTTPException:
            raise

        except Exception as e:

            print("Audio preprocessing error:", e)

            raise HTTPException(
                status_code=400,
                detail="Audio preprocessing failed."
            )

        # --------------------------------------------------
        # Run detector
        # --------------------------------------------------

        try:

            result = await asyncio.to_thread(detect_voice, audio)

        except Exception as e:

            print("Voice detection error:", e)

            raise HTTPException(
                status_code=500,
                detail="Voice detection failed."
            )

        transcript_info = {"text": "", "language": None, "available": False}
        if result.get("prediction") != "NO SPEECH":
            try:
                speech_pcm = result.get("speech_audio", audio)
                transcript_info = await asyncio.to_thread(
                    transcribe_audio, speech_pcm, sample_rate, language
                )
            except Exception as exc:
                print("Transcription error:", exc)

        # --------------------------------------------------
        # Return
        # --------------------------------------------------

        return {
            "filename": file.filename,
            "duration": round(duration, 2),
            "sample_rate": sample_rate,
            "samples": len(audio),

            "prediction": result["prediction"],
            "confidence": result["confidence"],

            # AURALIS V3 detector metrics
            "authenticity_score": result.get("authenticity_score", 0),
            "trust_score": result.get("authenticity_score", 0),
            "real_probability": result.get("real_probability", 0),
            "fake_probability": result.get("fake_probability", 0),
            "speech_score": result.get("speech_score", 0),
            "audio_quality": result.get("audio_quality", {}),
            "detection_status": result.get(
                "detection_status",
                result.get("status", "UNKNOWN")
            ),

            "transcript": transcript_info.get("text", ""),
            "transcript_language": transcript_info.get("language"),

            "acoustic_features": result.get(
                "acoustic_features",
                {}
            ),

            "status": "complete",
            "demo": False,

            "message": "Audio processed successfully!"
        }

    finally:

        if os.path.exists(input_file):
            os.remove(input_file)

        if os.path.exists(output_file):
            os.remove(output_file)


# ==================================================
# AURALIS — UPLOAD ANALYSIS
# ==================================================

@app.post("/api/analyze")
async def analyze_audio(
    file: UploadFile = File(...),
    language: str = Form("auto"),
):

    result = await detect_voice_api(file, language=language)

    confidence = normalize_confidence(
        result.get("confidence", 0)
    )

    # --------------------------------------------------
    # Risk scoring + alerting
    # --------------------------------------------------
    # result["confidence"] is still the raw 0-100 value at this point,
    # which is what compute_risk() expects.
    risk = compute_risk(
        result["prediction"],
        result.get("confidence", 0)
    )
    dispatch_alert(risk)

    return {
        "prediction": result["prediction"],

        # Frontend confidence is normalized to 0-1
        "confidence": confidence,

        # AURALIS V3 detector metrics
        "authenticity_score": result.get("authenticity_score", 0),
        "trust_score": result.get("trust_score", result.get("authenticity_score", 0)),
        "real_probability": result.get("real_probability", 0),
        "fake_probability": result.get("fake_probability", 0),
        "speech_score": result.get("speech_score", 0),
        "audio_quality": result.get("audio_quality", {}),
        "detection_status": result.get(
            "detection_status",
            result.get("status", "UNKNOWN")
        ),
        "transcript": result.get("transcript", ""),
        "transcript_language": result.get("transcript_language"),

        "duration": result.get("duration", 0),
        "sample_rate": result.get("sample_rate", 16000),
        "samples": result.get("samples", 0),

        "acoustic_features": result.get(
            "acoustic_features",
            {}
        ),

        "alert": risk,
        "spectrogram": None,
        "status": "complete",
        "demo": False
    }


# ==================================================
# AURALIS — LIVE MICROPHONE ANALYSIS
# ==================================================
# ==================================================
# AURALIS — LATEST LIVE RESULT
# ==================================================

@app.get("/api/live-result")
def get_live_result():

    return {
        "result": LIVE_RESULT,
        "status": "ready" if LIVE_RESULT is not None else "waiting"
    }
    
@app.post("/api/analyze-live")
async def analyze_live_audio(
    file: UploadFile = File(...),
    language: str = Form("auto"),
):

    """
    AURALIS microphone sends WebM/MediaRecorder data.

    WebM cannot be read directly by soundfile,
    so FFmpeg converts it to 16 kHz mono WAV first.
    """

    # --------------------------------------------------
    # Check FFmpeg
    # --------------------------------------------------

    if FFMPEG_PATH is None:

        raise HTTPException(
            status_code=500,
            detail="FFmpeg was not found on the server"
        )

    # --------------------------------------------------
    # Read microphone data
    # --------------------------------------------------

    audio_data = await file.read()

    if len(audio_data) == 0:

        raise HTTPException(
            status_code=400,
            detail="Audio chunk is empty"
        )

    # --------------------------------------------------
    # Temporary live files
    # --------------------------------------------------

    request_id = uuid.uuid4().hex
    tmp_dir = tempfile.gettempdir()
    input_file = os.path.join(tmp_dir, f"temp_live_input_{request_id}.webm")
    output_file = os.path.join(tmp_dir, f"temp_live_output_{request_id}.wav")

    try:

        # --------------------------------------------------
        # Save WebM microphone chunk
        # --------------------------------------------------

        with open(input_file, "wb") as f:
            f.write(audio_data)

        # --------------------------------------------------
        # WebM → 16 kHz Mono WAV
        # --------------------------------------------------

        try:

            subprocess.run(
                [
                    FFMPEG_PATH,
                    "-y",
                    "-i",
                    input_file,
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    "-c:a",
                    "pcm_f32le",
                    output_file
                ],
                check=True,
                capture_output=True,
                text=True
            )

        except subprocess.CalledProcessError as e:

            print("Live FFmpeg error:")
            print(e.stderr)

            raise HTTPException(
                status_code=400,
                detail="Microphone audio could not be decoded."
            )

        # --------------------------------------------------
        # Load converted WAV
        # --------------------------------------------------

        try:

            audio, sample_rate, duration = load_audio(
                output_file
            )

        except Exception as e:

            print("Live audio loading error:", e)

            raise HTTPException(
                status_code=400,
                detail="Live audio preprocessing failed."
            )

        # --------------------------------------------------
        # DEBUG: save a copy of the exact converted audio that
        # gets fed to the model. This is NOT deleted in the
        # `finally` block below, so you can listen to it
        # afterwards and confirm whether it's a clean recording
        # or something garbled/corrupted.
        # --------------------------------------------------

        if os.getenv("DEBUG_LIVE_AUDIO", "false").lower() == "true":
            try:
                os.makedirs("debug_live_audio", exist_ok=True)
                debug_path = os.path.join(
                    "debug_live_audio",
                    f"live_{request_id}.wav"
                )
                shutil.copyfile(output_file, debug_path)
                print(f"[DEBUG] Saved live audio copy to: {debug_path}")
            except Exception as e:
                print("[DEBUG] Could not save debug audio copy:", e)

        # --------------------------------------------------
        # Minimum audio duration
        # --------------------------------------------------

        if duration < 0.5:

            raise HTTPException(
                status_code=400,
                detail="Audio chunk is too short."
            )

        # --------------------------------------------------
        # Run detector
        # --------------------------------------------------

        try:

            result = await asyncio.to_thread(detect_voice, audio)

        except Exception as e:

            print("Live detector error:", e)

            raise HTTPException(
                status_code=500,
                detail="Voice detection failed."
            )

        transcript_info = {"text": "", "language": None, "available": False}
        if result.get("prediction") != "NO SPEECH":
            try:
                speech_pcm = result.get("speech_audio", audio)
                transcript_info = await asyncio.to_thread(
                    transcribe_audio, speech_pcm, sample_rate, language
                )
            except Exception as exc:
                print("Live transcription error:", exc)

        # --------------------------------------------------
        # Normalize confidence
        # --------------------------------------------------

        confidence = normalize_confidence(
            result.get(
                "confidence",
                0
            )
        )

        # --------------------------------------------------
        # Risk scoring + alerting
        # --------------------------------------------------

        risk = compute_risk(
            result["prediction"],
            result.get("confidence", 0)
        )
        dispatch_alert(risk)

        # --------------------------------------------------
        # Store latest telecom/live result
        # --------------------------------------------------

        global LIVE_RESULT

        LIVE_RESULT = {
            "prediction": result["prediction"],
            "confidence": confidence,

            # AURALIS V3 detector metrics
            "authenticity_score": result.get("authenticity_score", 0),
            "trust_score": result.get("authenticity_score", 0),
            "real_probability": result.get("real_probability", 0),
            "fake_probability": result.get("fake_probability", 0),
            "speech_score": result.get("speech_score", 0),
            "audio_quality": result.get("audio_quality", {}),
            "detection_status": result.get(
                "detection_status",
                result.get("status", "UNKNOWN")
            ),
            "transcript": transcript_info.get("text", ""),
            "transcript_language": transcript_info.get("language"),

            "duration": round(duration, 2),
            "sample_rate": sample_rate,
            "samples": len(audio),

            "acoustic_features": result.get(
                "acoustic_features",
                {}
            ),

            "alert": risk,
            "status": "complete",
            "demo": False,
            "source": "telecom"
        }

        # --------------------------------------------------
        # Send result to AURALIS
        # --------------------------------------------------

        return {
            "prediction": result["prediction"],
            "confidence": confidence,

            # AURALIS V3 detector metrics
            "authenticity_score": result.get("authenticity_score", 0),
            "trust_score": result.get("authenticity_score", 0),
            "real_probability": result.get("real_probability", 0),
            "fake_probability": result.get("fake_probability", 0),
            "speech_score": result.get("speech_score", 0),
            "audio_quality": result.get("audio_quality", {}),
            "detection_status": result.get(
                "detection_status",
                result.get("status", "UNKNOWN")
            ),
            "transcript": transcript_info.get("text", ""),
            "transcript_language": transcript_info.get("language"),

            "duration": round(duration, 2),
            "sample_rate": sample_rate,
            "samples": len(audio),

            "acoustic_features": result.get(
                "acoustic_features",
                {}
            ),

            "alert": risk,
            "spectrogram": None,
            "status": "complete",
            "demo": False
        }

    finally:

        # --------------------------------------------------
        # Delete temporary files
        # --------------------------------------------------

        if os.path.exists(input_file):
            os.remove(input_file)

        if os.path.exists(output_file):
            os.remove(output_file)


# ==================================================
# WEBSOCKET — LIVE AUDIO DETECTION
# ==================================================

@app.websocket("/ws/detect")
async def live_detect(
    websocket: WebSocket
):

    await websocket.accept()

    print(
        "Live detection client connected"
    )

    try:

        while True:

            # --------------------------------------------------
            # Receive audio chunk
            # --------------------------------------------------

            audio_data = await websocket.receive_bytes()

            if len(audio_data) == 0:

                await websocket.send_json({
                    "error": "Received empty audio chunk"
                })

                continue

            try:

                # --------------------------------------------------
                # Decode audio (WAV via soundfile, or WebM/Opus via FFmpeg)
                # --------------------------------------------------

                try:
                    audio, sample_rate = sf.read(
                        io.BytesIO(audio_data),
                        dtype="float32"
                    )
                except Exception:
                    if FFMPEG_PATH is None:
                        raise RuntimeError("FFmpeg not found for non-WAV chunk")
                    ws_id = uuid.uuid4().hex
                    tmp_dir = tempfile.gettempdir()
                    ws_in = os.path.join(tmp_dir, f"ws_in_{ws_id}.webm")
                    ws_out = os.path.join(tmp_dir, f"ws_out_{ws_id}.wav")
                    try:
                        with open(ws_in, "wb") as f:
                            f.write(audio_data)
                        subprocess.run(
                            [
                                FFMPEG_PATH, "-y", "-i", ws_in,
                                "-ar", str(SAMPLE_RATE), "-ac", "1",
                                "-sample_fmt", "s16", ws_out,
                            ],
                            check=True, capture_output=True, text=True
                        )
                        audio, sample_rate = sf.read(ws_out, dtype="float32")
                    finally:
                        if os.path.exists(ws_in):
                            os.remove(ws_in)
                        if os.path.exists(ws_out):
                            os.remove(ws_out)

                # Stereo → mono
                if len(audio.shape) > 1:
                    audio = np.mean(audio, axis=1)

                audio = np.asarray(audio, dtype=np.float32)

                # Resample to 16 kHz if needed
                if sample_rate != SAMPLE_RATE and len(audio) > 0:
                    g = gcd(int(sample_rate), SAMPLE_RATE)
                    audio = resample_poly(
                        audio, SAMPLE_RATE // g, int(sample_rate) // g
                    ).astype(np.float32)
                    sample_rate = SAMPLE_RATE

                # Clip only if > 1.0, then remove background noise
                max_value = float(np.max(np.abs(audio))) if audio.size > 0 else 0.0
                if max_value > 1.0:
                    audio = audio / max_value
                audio = denoise_audio(audio, sr=SAMPLE_RATE)

                # --------------------------------------------------
                # Run detector (non-blocking)
                # --------------------------------------------------

                result = await asyncio.to_thread(detect_voice, audio)

                confidence = normalize_confidence(
                    result.get(
                        "confidence",
                        0
                    )
                )

                # --------------------------------------------------
                # Risk scoring + alerting
                # --------------------------------------------------

                risk = compute_risk(
                    result["prediction"],
                    result.get("confidence", 0)
                )
                dispatch_alert(risk)

                # --------------------------------------------------
                # Send result
                # --------------------------------------------------

                await websocket.send_json({

                    "prediction": result["prediction"],

                    "confidence": confidence,

                    # AURALIS V3 detector metrics
                    "authenticity_score": result.get("authenticity_score", 0),
                    "real_probability": result.get("real_probability", 0),
                    "fake_probability": result.get("fake_probability", 0),
                    "speech_score": result.get("speech_score", 0),
                    "audio_quality": result.get("audio_quality", {}),
                    "detection_status": result.get(
                        "detection_status",
                        result.get("status", "UNKNOWN")
                    ),

                    "sample_rate": sample_rate,

                    "samples": len(audio),

                    "acoustic_features": result.get(
                        "acoustic_features",
                        {}
                    ),

                    "alert": risk,

                    "status": "complete",

                    "demo": False
                })

            except Exception as e:

                print(
                    "Live audio processing error:",
                    e
                )

                await websocket.send_json({
                    "error": "Could not process audio chunk"
                })

    except WebSocketDisconnect:

        print(
            "Live detection client disconnected"
        )
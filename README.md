<div align="center">

<img src="docs/auralis-hero.jpg" alt="AURALIS — Real-Time AI Voice Cloning & Impersonation Detection" width="100%" />

# AURALIS

**AI-Powered Real-Time Detection & Prevention of Voice Cloning & Impersonation Attacks**

Dual-model deepfake audio ensemble (`XLS-R 300M` + `W2V2-AASIST`), live **Hindi / English** transcription (`Google Speech-to-Text` with offline `Whisper` fallback), built-in local **SIP Registrar/Proxy** for **Windows MicroSIP ↔ Mobile Linphone** live calls, Speaker Trust Score (`0–100`), real-time spoof alerts, and local SQLite call history.

</div>

---

## Architecture & Detection Pipeline

<img src="docs/auralis-pipeline.jpg" alt="AURALIS Real-Time Detection Pipeline" width="100%" />

```mermaid
flowchart LR
    A["Audio Input\n(Mic / Upload / Live SIP Call)"] --> B["Preprocess & Denoise\n(16 kHz Mono, 80 Hz HPF,\nSTFT Wiener Gating)"]
    B --> C["Dual Anti-Spoof Ensemble\n(60% XLS-R Deepfake +\n40% W2V2-AASIST ONNX)"]
    B --> D["Transcription\n(Google STT hi-IN/en-IN\n+ Whisper Offline Fallback)"]
    C --> E["EMA Smoothing &\nTrust Score (0–100)"]
    D --> F["Rolling Live Transcript\n(Hindi / English / Auto)"]
    E --> G["Spoof Alert Banner\n& Audio Chime"]
    E --> H["SQLite Call History\n(auralis_local.db)"]
    F --> H
```

---

## Key Features

- **Dual-Model Voice Spoof Detection (`detector.py`)**
  - **60%** `Gustking/wav2vec2-large-xlsr-deepfake-audio-classification` (XLS-R 300M deepfake classifier)
  - **40%** `SpeechAntiSpoofingBenchmarks/W2V2-AASIST` (ONNX graph-attention anti-spoofing model)
  - Strict speech-activity gate (`analyze_audio_quality`) + edge-only silence trimming (`extract_active_speech` for transcription without introducing splice artifacts into anti-spoofing).
  - Outputs **`REAL` / `FAKE` / `NO SPEECH`**, **confidence**, **real/fake probabilities**, and **Speaker Trust Score (`0–100`)**.
- **Noise Suppression (`audio_processor.py`)**
  - DC offset removal, 80 Hz Butterworth high-pass filter, and STFT Wiener spectral gating before inference.
- **Fast, Clear Hindi & English Transcription (`transcriber.py`)**
  - Primary: **Google Speech-to-Text** (`hi-IN` Devanagari Hindi, `en-IN` Indian English, or `auto`) via `SpeechRecognition` (~0.7–1.1s per call chunk).
  - Offline fallback: cached PyTorch `openai/whisper-small` (`openai/whisper-base` fallback), plus optional `faster-whisper` (`AURALIS_USE_FASTER_WHISPER=1`) and Hindi-tuned model override (`AURALIS_HINDI_MODEL`).
- **Live SIP Call Protection (`sip_server.py` + `sip_bridge.py`)**
  - Lightweight built-in UDP SIP Registrar & Proxy on port `:5060` (no Asterisk/Docker required).
  - Connects **Windows MicroSIP (`1001`)** and **Mobile Linphone (`1002`)** over local Wi-Fi.
  - Tails in-progress MicroSIP WAV recordings every ~3.0s of new PCM audio with a 6.5s context window, **EMA probability smoothing (`alpha=0.45`)**, pause protection, and rolling 5-utterance live transcript.
  - RFC 3261 `CANCEL` branch matching, `100 Trying` without premature `To-tag`, symmetric NAT `received`/`rport` Via patching, registration caching (`sip_registrations.json`), **LAN-only IP guard**, and optional **MD5 Digest Auth** (`AURALIS_SIP_AUTH=1`).
  - Automatic recording retention cleanup (`cleanup_old_recordings`, defaults: last `20` files / `7` days).
- **Real-Time Alerts & Call History (`db.py` + React UI)**
  - Pulsing red spoof alert banner + Web Audio chime when trust score stays `< 45%` across 2+ consecutive `FAKE` checks (with `MUTE` and `DISMISS`).
  - Local SQLite database (`auralis_local.db`) for user auth (`users`) and verified call logs (`call_history`).
  - **Lusion-inspired React + Vite frontend** with live spectrogram, Trust Score meter, `HINDI | ENGLISH | AUTO` live call language switcher, scrollable rolling transcript card, and **Recent Verified Calls** history panel.

---

## Project Structure

```text
auralis-app/
├── main.py                  # FastAPI server, auth, analysis, SIP & call history APIs
├── detector.py              # XLS-R 300M + W2V2-AASIST ONNX 60/40 ensemble detector
├── transcriber.py           # Google STT (hi-IN/en-IN) + Whisper offline fallback
├── audio_processor.py       # Audio loading, resampling, HPF & STFT Wiener denoising
├── audio_features.py        # Acoustic feature extraction
├── risk_engine.py           # Risk scoring & alert dispatch
├── db.py                    # Local SQLite database (users & call_history)
├── sip_server.py            # Async UDP SIP Registrar & Proxy (:5060)
├── sip_bridge.py            # Live MicroSIP WAV tailer, EMA smoother & auto-cleanup
├── aasist_model.py          # Reference PyTorch XLS-R + AASIST architecture
├── docs/
│   ├── auralis-hero.jpg
│   └── auralis-pipeline.jpg
└── auralis/auralis/         # React + Vite frontend
    ├── src/App.jsx          # Main app, live call card, spoof banner & call history UI
    ├── src/services/api.js  # Centralized backend API client
    └── src/components/      # Hero, VoiceDetector, LiveSpectrogram, Login, etc.
```

---

## Quick Start

### 1. Prerequisites
- Python **3.10+**
- Node.js **18+** & `npm`
- **FFmpeg** available in `PATH` (or installed via WinGet)

### 2. Backend Setup (FastAPI + SIP Server)

```bash
cd auralis-app
pip install fastapi uvicorn python-multipart pydantic python-dotenv bcrypt pyjwt numpy scipy soundfile torch transformers onnxruntime huggingface_hub SpeechRecognition faster-whisper
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

On startup:
- Initializes local SQLite DB at `auralis_local.db` (ignored by git).
- Starts the UDP SIP Registrar/Proxy on `0.0.0.0:5060`.
- Watches `sip_recordings/` (ignored by git) for live MicroSIP `.wav` recordings.

### 3. Frontend Setup (React + Vite)

Create `auralis/auralis/.env` from `.env.example`:

```env
VITE_API_URL=http://127.0.0.1:8000
```

Then run:

```bash
cd auralis/auralis
npm install
npm run dev
```

Open `http://127.0.0.1:5173`, sign up / log in (stored locally in SQLite), and test microphone recording, file upload, or live SIP calls.

---

## Live Phone Call Setup (MicroSIP + Linphone)

1. Connect your PC and phone to the **same Wi-Fi network**.
2. Check your PC's LAN IP via `GET http://127.0.0.1:8000/api/sip/status`.
3. **Windows MicroSIP (`1001`)**:
   - Server / Proxy / Domain: `<YOUR_PC_LAN_IP>`
   - Username / Login: `1001` (Transport: `UDP`)
   - Enable **Auto Recording** (`WAV`) pointing to `auralis-app/sip_recordings`.
4. **Mobile Linphone (`1002`)**:
   - Domain / Proxy: `<YOUR_PC_LAN_IP>:5060`
   - Username: `1002` (Transport: `UDP`)
5. Dial **`1001`** from Linphone (or **`1002`** from MicroSIP). The **AURALIS LIVE CALL** card appears automatically with live `REAL`/`FAKE` status, Trust Score, and rolling Hindi/English transcript.

---

## Environment Variables (Optional)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `AURALIS_STT_ENGINE` | `google` | `google` (Google STT + Whisper fallback) or `whisper` (offline-only) |
| `AURALIS_SIP_LANGUAGE` | `hi` | Default live call transcript language (`hi`, `en`, `auto`) |
| `AURALIS_USE_FASTER_WHISPER` | `0` | Set `1` to use CTranslate2 `faster-whisper` for offline fallback |
| `AURALIS_FASTER_WHISPER_MODEL` | `small` | `faster-whisper` model size/path |
| `AURALIS_HINDI_MODEL` | *(empty)* | Optional Hindi-tuned Whisper override |
| `AURALIS_MAX_RECORDINGS` | `20` | Max WAV recordings retained in `sip_recordings/` |
| `AURALIS_MAX_RECORDING_AGE_DAYS` | `7` | Max age (days) before auto-cleanup |
| `AURALIS_SIP_LAN_ONLY` | `1` | Drop non-LAN/non-loopback SIP packets |
| `AURALIS_SIP_AUTH` | `0` | Set `1` to enforce MD5 Digest Auth on SIP `REGISTER` |
| `AURALIS_SIP_USERS` | *(empty)* | Comma-separated `user:password` pairs for SIP Digest Auth |

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Backend health, model status, and SIP status |
| `POST` | `/api/analyze` | Analyze an uploaded audio file + transcribe |
| `POST` | `/api/analyze-live` | Analyze live microphone audio blob + transcribe |
| `GET` | `/api/live-result` | Poll latest live SIP/call analysis result |
| `GET` | `/api/sip/status` | SIP server status, active extensions, recording & language |
| `POST` | `/api/sip/language` | Switch live call language (`hi` / `en` / `auto`) |
| `GET` | `/api/calls` | List recent verified SIP calls from SQLite |
| `DELETE` | `/api/calls/{call_id}` | Delete a call record from SQLite |

---

## Privacy & Git Safety

All sensitive and runtime data are excluded via `.gitignore`:
- `sip_recordings/` (`*.wav`, `*.mp3`, `*.ogg`, `*.webm`, `*.opus`)
- `auralis_local.db` (`*.db`, `*.sqlite*`)
- `sip_registrations.json`
- `.env` / `.env.*` (only `.env.example` is committed)
- Model weights (`*.pt`, `*.onnx`, `*.safetensors`, `*.bin`), `node_modules/`, and `dist/`

---

## License

Built for research, education, and real-time voice security demonstrations.

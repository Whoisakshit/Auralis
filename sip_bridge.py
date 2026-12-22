"""
MicroSIP Live Call Recording Watcher
-----------------------------------
Watches MicroSIP's recording directory (`sip_recordings/`) for active
in-progress `.wav` files created by `autoRecording=1`.

Every ~3.5 seconds of new audio, it reads raw PCM directly after the 44-byte
WAV header (which works even while the call is still open and MicroSIP hasn't
finalized the RIFF chunk size yet), denoises it, runs XLS-R + AASIST + Whisper,
and invokes a callback to update `main.LIVE_RESULT`.
"""

import asyncio
import os
import struct
import time
from datetime import datetime, timezone
from math import gcd
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import numpy as np
from scipy.signal import resample_poly

from audio_processor import denoise_audio
from db import upsert_call_history
from detector import SAMPLE_RATE, detect_voice, extract_active_speech
from risk_engine import compute_risk, dispatch_alert
from transcriber import transcribe_audio

RECORDINGS_DIR = Path(__file__).resolve().parent / "sip_recordings"
VALID_LANGUAGES = {"hi", "en", "auto"}
MAX_RECORDING_FILES = int(os.getenv("AURALIS_MAX_RECORDINGS", "20"))
MAX_RECORDING_AGE_DAYS = float(os.getenv("AURALIS_MAX_RECORDING_AGE_DAYS", "7"))


def cleanup_old_recordings(
    recordings_dir: Path = RECORDINGS_DIR,
    max_files: int = MAX_RECORDING_FILES,
    max_age_days: float = MAX_RECORDING_AGE_DAYS,
    active_file: Optional[str] = None,
) -> int:
    """Remove stale WAV recordings beyond retention count or age, keeping active file."""
    if not recordings_dir.exists():
        return 0
    wavs = sorted(
        recordings_dir.glob("*.wav"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    now = time.time()
    max_age_sec = max(0.0, max_age_days * 86400.0)
    removed = 0
    for idx, wav in enumerate(wavs):
        if active_file and wav.name == active_file:
            continue
        age = now - wav.stat().st_mtime
        over_count = max_files > 0 and idx >= max_files
        over_age = max_age_sec > 0 and age > max_age_sec
        if over_count or over_age:
            try:
                wav.unlink()
                removed += 1
            except OSError:
                pass
    if removed:
        print(f"[SIP-BRIDGE] Cleaned up {removed} old recording(s) from {recordings_dir}")
    return removed


def _get_wav_byte_rate(path: Path) -> int:
    try:
        with open(path, "rb") as f:
            head = f.read(256)
        sr, channels, bits, _ = _parse_wav_header(head)
        return max(16000, sr * channels * max(1, bits // 8))
    except Exception:
        return 32000


def _merge_rolling_transcript(history: List[str], new_text: str, max_items: int = 5) -> str:
    clean = " ".join((new_text or "").split()).strip()
    if not clean:
        return " | ".join(history[-max_items:])

    if history:
        last = history[-1]
        # Skip exact repeat or substring already present at the end
        if clean == last or clean in last:
            return " | ".join(history[-max_items:])
        # If the new slice expands on the previous one cleanly, replace tail
        if last in clean and len(clean) >= len(last):
            history[-1] = clean
        else:
            history.append(clean)
    else:
        history.append(clean)

    if len(history) > max_items:
        del history[:-max_items]
    return " | ".join(history)


def _parse_wav_header(header: bytes) -> tuple[int, int, int, int]:
    """
    Parse sample_rate, channels, bits_per_sample, and data_offset from
    the beginning of an in-progress WAV file.
    """
    if len(header) < 44 or header[:4] != b"RIFF":
        return 16000, 1, 16, 44

    channels = struct.unpack_from("<H", header, 22)[0] or 1
    sr = struct.unpack_from("<I", header, 24)[0] or 16000
    bits = struct.unpack_from("<H", header, 34)[0] or 16

    # Locate 'data' subchunk offset dynamically (usually 36 -> data starts at 44)
    idx = header.find(b"data")
    data_offset = (idx + 8) if (0 <= idx <= 200) else 44
    return sr, channels, bits, data_offset


def _read_pcm_tail(path: Path, window_seconds: float = 4.0) -> Optional[tuple[np.ndarray, int, float]]:
    """
    Read the latest `window_seconds` of PCM audio from an active WAV file,
    plus total duration so far.
    """
    try:
        size = path.stat().st_size
        if size <= 64:
            return None

        with open(path, "rb") as f:
            head = f.read(256)
            sr, channels, bits, data_offset = _parse_wav_header(head)
            bytes_per_sample = max(1, bits // 8)
            frame_bytes = bytes_per_sample * channels

            total_pcm_bytes = max(0, size - data_offset)
            total_frames = total_pcm_bytes // frame_bytes
            total_duration = total_frames / max(sr, 1)

            win_frames = int(window_seconds * sr)
            read_frames = min(total_frames, win_frames)
            if read_frames < int(1.0 * sr):
                return None

            start_offset = data_offset + (total_frames - read_frames) * frame_bytes
            f.seek(start_offset)
            raw = f.read(read_frames * frame_bytes)

        if bits == 16:
            pcm = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
        elif bits == 32:
            pcm = np.frombuffer(raw, dtype="<f4").astype(np.float32)
        else:
            pcm = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0

        if channels > 1:
            pcm = pcm.reshape(-1, channels).mean(axis=1)

        if sr != SAMPLE_RATE and pcm.size > 0:
            g = gcd(int(sr), SAMPLE_RATE)
            pcm = resample_poly(pcm, SAMPLE_RATE // g, int(sr) // g).astype(np.float32)

        return pcm, SAMPLE_RATE, total_duration
    except Exception as exc:
        print(f"[SIP-BRIDGE] Could not read {path.name}: {exc}")
        return None


class SipRecordingWatcher:
    def __init__(self, on_result: Callable[[Dict[str, Any]], None]):
        self.on_result = on_result
        self._task: Optional[asyncio.Task] = None
        self._running = False
        self._processed_sizes: Dict[str, int] = {}
        self._call_states: Dict[str, Dict[str, Any]] = {}
        self._last_cleanup_at: float = 0.0
        self.active_file: Optional[str] = None
        self.last_analyzed_at: Optional[float] = None
        default_lang = os.getenv("AURALIS_SIP_LANGUAGE", "hi").strip().lower()
        self.language: str = default_lang if default_lang in VALID_LANGUAGES else "hi"

    def set_language(self, language: str) -> str:
        lang = (language or "hi").strip().lower()
        if lang not in VALID_LANGUAGES:
            lang = "hi"
        self.language = lang
        return self.language

    def start(self):
        RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
        cleanup_old_recordings(RECORDINGS_DIR)
        self._last_cleanup_at = time.time()
        # Seed existing files so old recordings aren't re-analyzed on boot
        for f in RECORDINGS_DIR.glob("*.wav"):
            self._processed_sizes[str(f)] = f.stat().st_size
        self._running = True
        self._task = asyncio.create_task(self._loop())
        print(f"✅ MicroSIP call watcher active: {RECORDINGS_DIR} (lang={self.language})")

    def stop(self):
        self._running = False
        if self._task:
            self._task.cancel()

    def status(self) -> dict:
        return {
            "watching_dir": str(RECORDINGS_DIR),
            "active_recording": self.active_file,
            "last_analyzed_at": self.last_analyzed_at,
            "language": self.language,
        }

    async def _loop(self):
        while self._running:
            try:
                await self._poll_once()
            except asyncio.CancelledError:
                break
            except Exception as exc:
                print(f"[SIP-BRIDGE] Watcher error: {exc}")
            await asyncio.sleep(1.5)

    async def _poll_once(self):
        wavs = sorted(
            RECORDINGS_DIR.glob("*.wav"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        if not wavs:
            self.active_file = None
            return

        latest = wavs[0]
        key = str(latest)
        size = latest.stat().st_size
        prev_size = self._processed_sizes.get(key, 0)

        # Wait for ~3.0 seconds of new PCM audio based on actual WAV byte rate
        byte_rate = _get_wav_byte_rate(latest)
        min_step_bytes = max(48000, int(byte_rate * 3.0))
        if size - prev_size < min_step_bytes:
            if time.time() - latest.stat().st_mtime > 8:
                self.active_file = None
            return

        self.active_file = latest.name
        self._processed_sizes[key] = size

        # Read a 6.5s context tail for stable XLS-R + AASIST anti-spoofing
        parsed = _read_pcm_tail(latest, window_seconds=6.5)
        if not parsed:
            return

        pcm, sr, total_dur = parsed
        clean_pcm = denoise_audio(pcm, sr=sr)

        result = await asyncio.to_thread(detect_voice, clean_pcm)
        state = self._call_states.setdefault(
            key,
            {
                "ema_real_prob": None,
                "ema_trust": None,
                "transcript_history": [],
                "has_speech": False,
                "started_at": datetime.now(timezone.utc).isoformat(),
                "trust_sum": 0.0,
                "min_trust": None,
                "windows_analyzed": 0,
            },
        )

        raw_pred = result.get("prediction", "UNCERTAIN")
        if raw_pred == "NO SPEECH":
            # Do not wipe out an active call's verdict & Hindi transcript during silent pauses
            if state["has_speech"]:
                self.last_analyzed_at = time.time()
                return

            payload = {
                "prediction": "NO SPEECH",
                "confidence": 0.0,
                "authenticity_score": 0.0,
                "trust_score": 0.0,
                "real_probability": 0.0,
                "fake_probability": 0.0,
                "speech_score": result.get("speech_score", 0),
                "audio_quality": result.get("audio_quality", {}),
                "detection_status": "NO_SPEECH",
                "transcript": "",
                "latest_utterance": "",
                "transcript_language": self.language,
                "duration": round(total_dur, 2),
                "sample_rate": sr,
                "samples": len(clean_pcm),
                "acoustic_features": {},
                "alert": compute_risk("NO SPEECH", 0.0),
                "status": "complete",
                "demo": False,
                "source": f"sip:{latest.name}",
            }
            self.last_analyzed_at = time.time()
            self.on_result(payload)
            return

        state["has_speech"] = True
        state["windows_analyzed"] += 1
        cur_real_pct = float(result.get("real_probability", 50.0))
        cur_trust = float(result.get("authenticity_score", cur_real_pct))
        state["trust_sum"] += cur_trust
        state["min_trust"] = cur_trust if state["min_trust"] is None else min(state["min_trust"], cur_trust)
        avg_trust = state["trust_sum"] / max(1, state["windows_analyzed"])

        # Smooth probabilities across call windows (alpha=0.45) to reject transient
        # VoIP jitter/Opus packet dips while catching sustained cloned speech within ~6s.
        alpha = 0.45
        if state["ema_real_prob"] is None:
            smoothed_real = cur_real_pct
            smoothed_trust = cur_trust
        else:
            smoothed_real = alpha * cur_real_pct + (1.0 - alpha) * state["ema_real_prob"]
            smoothed_trust = alpha * cur_trust + (1.0 - alpha) * state["ema_trust"]

        state["ema_real_prob"] = smoothed_real
        state["ema_trust"] = smoothed_trust
        smoothed_fake = float(np.clip(100.0 - smoothed_real, 0.0, 100.0))

        if smoothed_fake >= smoothed_real:
            final_pred = "FAKE"
            final_conf_pct = smoothed_fake
        else:
            final_pred = "REAL"
            final_conf_pct = smoothed_real

        if final_pred == "FAKE":
            det_status = "FAKE"
        elif smoothed_trust >= 80.0:
            det_status = "REAL"
        elif smoothed_trust >= 55.0:
            det_status = "SUSPICIOUS"
        else:
            det_status = "UNCERTAIN"

        # Transcribe only the most recent ~4.2s speech tail in the selected call language
        recent_slice = clean_pcm[-int(4.2 * sr) :] if len(clean_pcm) > int(4.2 * sr) else clean_pcm
        speech_pcm = extract_active_speech(recent_slice, sr=sr)
        transcript_info = await asyncio.to_thread(
            transcribe_audio, speech_pcm, sr, self.language
        )
        latest_utterance = (transcript_info.get("text") or "").strip()
        rolling_transcript = _merge_rolling_transcript(
            state["transcript_history"], latest_utterance
        )

        norm_conf = round(final_conf_pct / 100.0, 4)
        risk = compute_risk(final_pred, final_conf_pct)
        dispatch_alert(risk)

        payload = {
            "prediction": final_pred,
            "confidence": norm_conf,
            "authenticity_score": round(smoothed_trust, 2),
            "trust_score": round(smoothed_trust, 2),
            "real_probability": round(smoothed_real, 2),
            "fake_probability": round(smoothed_fake, 2),
            "speech_score": result.get("speech_score", 0),
            "audio_quality": result.get("audio_quality", {}),
            "detection_status": det_status,
            "transcript": rolling_transcript,
            "latest_utterance": latest_utterance,
            "transcript_language": transcript_info.get("language") or self.language,
            "duration": round(total_dur, 2),
            "sample_rate": sr,
            "samples": len(clean_pcm),
            "acoustic_features": result.get("acoustic_features", {}),
            "alert": risk,
            "status": "complete",
            "demo": False,
            "source": f"sip:{latest.name}",
        }
        self.last_analyzed_at = time.time()
        try:
            upsert_call_history(
                source_file=latest.name,
                started_at=state["started_at"],
                ended_at=datetime.now(timezone.utc).isoformat(),
                duration=total_dur,
                avg_trust_score=avg_trust,
                min_trust_score=state["min_trust"] if state["min_trust"] is not None else smoothed_trust,
                final_prediction=final_pred,
                language=transcript_info.get("language") or self.language,
                transcript=rolling_transcript,
                windows_analyzed=state["windows_analyzed"],
            )
        except Exception as exc:
            print(f"[SIP-BRIDGE] Could not persist call history: {exc}")

        if time.time() - self._last_cleanup_at > 600:
            cleanup_old_recordings(RECORDINGS_DIR, active_file=latest.name)
            self._last_cleanup_at = time.time()

        self.on_result(payload)

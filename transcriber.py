"""
AURALIS Voice-to-Text Transcriber (Hindi + English)
---------------------------------------------------
Uses Google Speech-to-Text (`hi-IN` / `en-IN`) via `SpeechRecognition` for
clear, low-latency (~0.7s) Hindi Devanagari & English transcription, with
automatic offline fallback to local Whisper (`openai/whisper-small` /
`faster-whisper`).

Optional env overrides:
  AURALIS_STT_ENGINE            ("google" default, or "whisper" for offline-only)
  AURALIS_FASTER_WHISPER_MODEL  (default: "small")
  AURALIS_HINDI_MODEL           (optional HF/CTranslate2 Hindi-tuned model)
  AURALIS_USE_FASTER_WHISPER    ("0" default, set "1" to enable faster-whisper)
"""

import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import torch
from dotenv import load_dotenv
from transformers import WhisperForConditionalGeneration, WhisperProcessor

load_dotenv(Path(__file__).resolve().parent / ".env")

STT_ENGINE = os.getenv("AURALIS_STT_ENGINE", "google").strip().lower()
WHISPER_MODEL_NAME = os.getenv("WHISPER_MODEL_NAME", "openai/whisper-small")
FALLBACK_WHISPER_MODEL = "openai/whisper-base"
FASTER_WHISPER_MODEL = os.getenv("AURALIS_FASTER_WHISPER_MODEL", "small")
HINDI_MODEL_OVERRIDE = os.getenv("AURALIS_HINDI_MODEL", "").strip()
USE_FASTER_WHISPER = os.getenv("AURALIS_USE_FASTER_WHISPER", "0").strip() == "1"
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

_faster_model: Any = None
_faster_model_name: Optional[str] = None
_faster_unavailable_reason: Optional[str] = None

_processor: Optional[WhisperProcessor] = None
_whisper_model: Optional[WhisperForConditionalGeneration] = None
_loaded_model_name: Optional[str] = None
_whisper_unavailable_reason: Optional[str] = None


def _get_faster_whisper(lang: str = "auto") -> Tuple[Any, Optional[str]]:
    global _faster_model, _faster_model_name, _faster_unavailable_reason

    if not USE_FASTER_WHISPER:
        return None, None
    target_model = HINDI_MODEL_OVERRIDE if (lang == "hi" and HINDI_MODEL_OVERRIDE) else FASTER_WHISPER_MODEL
    if _faster_model is not None and _faster_model_name == target_model:
        return _faster_model, _faster_model_name
    if _faster_unavailable_reason is not None and _faster_model_name == target_model:
        return None, None

    try:
        from faster_whisper import WhisperModel  # type: ignore

        fw_device = "cuda" if torch.cuda.is_available() else "cpu"
        compute_type = "float16" if fw_device == "cuda" else "int8"
        cpu_threads = max(1, min(8, (os.cpu_count() or 4)))
        local_only = os.getenv("HF_HUB_OFFLINE", "0") == "1"
        try:
            mdl = WhisperModel(
                target_model,
                device=fw_device,
                compute_type=compute_type,
                cpu_threads=cpu_threads,
                local_files_only=True,
            )
        except Exception:
            if local_only:
                raise
            mdl = WhisperModel(
                target_model,
                device=fw_device,
                compute_type=compute_type,
                cpu_threads=cpu_threads,
            )
        _faster_model = mdl
        _faster_model_name = target_model
        _faster_unavailable_reason = None
        print(f"[AURALIS] faster-whisper loaded: {target_model} ({fw_device}/{compute_type}, threads={cpu_threads})")
        return _faster_model, _faster_model_name
    except Exception as exc:
        print(f"[AURALIS] faster-whisper unavailable ({target_model}): {exc}")
        _faster_model_name = target_model
        _faster_unavailable_reason = str(exc)
        return None, None


def _load_whisper_repo(repo_id: str) -> Tuple[WhisperProcessor, WhisperForConditionalGeneration]:
    try:
        proc = WhisperProcessor.from_pretrained(repo_id, local_files_only=True)
        mdl = WhisperForConditionalGeneration.from_pretrained(repo_id, local_files_only=True)
    except Exception:
        if os.getenv("HF_HUB_OFFLINE", "0") == "1":
            raise RuntimeError(f"HF_HUB_OFFLINE=1 and '{repo_id}' not cached")
        proc = WhisperProcessor.from_pretrained(repo_id, token=False)
        mdl = WhisperForConditionalGeneration.from_pretrained(repo_id, token=False)

    if getattr(mdl, "generation_config", None) is not None:
        mdl.generation_config.forced_decoder_ids = None
    return proc, mdl


def _get_whisper() -> Tuple[Optional[WhisperProcessor], Optional[WhisperForConditionalGeneration]]:
    global _processor, _whisper_model, _loaded_model_name, _whisper_unavailable_reason

    if _processor is not None and _whisper_model is not None:
        return _processor, _whisper_model
    if _whisper_unavailable_reason is not None:
        return None, None

    for candidate in (WHISPER_MODEL_NAME, FALLBACK_WHISPER_MODEL):
        try:
            proc, mdl = _load_whisper_repo(candidate)
            mdl = mdl.to(DEVICE).eval()
            _processor = proc
            _whisper_model = mdl
            _loaded_model_name = candidate
            print(f"[AURALIS] Whisper loaded: {candidate}")
            return _processor, _whisper_model
        except Exception as exc:
            print(f"[AURALIS] Could not load Whisper '{candidate}': {exc}")
            _whisper_unavailable_reason = str(exc)

    return None, None


def _clean_transcript_text(text: str, lang: str = "auto") -> str:
    text = re.sub(r"\s+", " ", text or "").strip()
    if not re.search(r"[\w\u0900-\u097F]", text):
        return ""
    # Reject numeric-only hallucinations on silence (e.g. "1.0", "1,5 cm")
    if re.fullmatch(r"[\d.,\s]+(cm|mm|km|%)?", text.lower()):
        return ""
    # Reject obvious non-Hindi/English script hallucinations when Hindi or English is expected
    if lang in ("hi", "en") and not re.search(r"[A-Za-z\u0900-\u097F]", text):
        return ""
    # Collapse 3+ consecutive repeated words (decoder stutter on noisy VoIP frames)
    words = text.split()
    deduped: List[str] = []
    for w in words:
        if len(deduped) >= 2 and deduped[-1] == w and deduped[-2] == w:
            continue
        deduped.append(w)
    return " ".join(deduped).strip()


def _transcribe_google(audio: np.ndarray, sr: int, lang: str) -> Optional[Dict[str, Any]]:
    """
    Use Google Web Speech API (`hi-IN` / `en-IN`) for fast, crisp transcription.
    Returns dict on success (including clean empty text on UnknownValueError so
    Whisper doesn't hallucinate on noise), or None if unavailable/network error.
    """
    if STT_ENGINE == "whisper":
        return None
    try:
        import speech_recognition as sr_lib  # type: ignore
    except Exception:
        return None

    max_amp = float(np.max(np.abs(audio)))
    if max_amp < 1e-5:
        return {"text": "", "language": lang, "model": "google-stt", "available": True}

    norm = (audio / max_amp) * 0.85
    pcm16 = (np.clip(norm, -1.0, 1.0) * 32767.0).astype(np.int16).tobytes()

    # Google Web Speech handles ~15-20s chunks best; split longer uploads cleanly
    chunk_bytes = int(sr * 2 * 18)
    chunks = [pcm16[i : i + chunk_bytes] for i in range(0, len(pcm16), chunk_bytes)]
    chunks = [c for c in chunks if len(c) >= int(sr * 2 * 0.35)]
    if not chunks:
        return {"text": "", "language": lang, "model": "google-stt", "available": True}

    if lang == "hi":
        locales = ["hi-IN"]
    elif lang == "en":
        locales = ["en-IN"]
    else:
        locales = ["hi-IN", "en-IN"]

    recognizer = sr_lib.Recognizer()
    texts: List[str] = []
    used_locale = locales[0]

    for c in chunks:
        aud = sr_lib.AudioData(c, int(sr), 2)
        chunk_text = ""
        for loc in locales:
            try:
                raw_txt = recognizer.recognize_google(aud, language=loc)
                cleaned = _clean_transcript_text(raw_txt, lang=lang)
                if cleaned:
                    chunk_text = cleaned
                    used_locale = loc
                    break
            except sr_lib.UnknownValueError:
                continue
            except Exception as exc:
                print(f"[AURALIS] Google STT unavailable ({loc}): {exc}")
                return None
        if chunk_text:
            texts.append(chunk_text)

    final_text = " ".join(texts).strip()
    print(f"[AURALIS] Google STT ({used_locale}, {len(audio)/sr:.2f}s) -> {final_text!r}")
    return {
        "text": final_text,
        "language": "hi" if used_locale.startswith("hi") else "en",
        "model": f"google-stt:{used_locale}",
        "available": True,
    }


def transcribe_audio(
    audio: np.ndarray,
    sr: int = 16000,
    language: str = "auto",
) -> Dict[str, Any]:
    """
    Transcribe active denoised 16 kHz mono float32 audio into text.
    language: "auto" (Hindi/English), "hi" (Hindi Devanagari), or "en" (English).
    """
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size == 0:
        return {"text": "", "language": None, "available": True}

    lang = (language or "auto").strip().lower()

    # Primary: Google Speech-to-Text (fast & high-accuracy Hindi/English)
    g_res = _transcribe_google(audio, sr=sr, lang=lang)
    if g_res is not None:
        return g_res

    # Fast offline path: faster-whisper (when AURALIS_USE_FASTER_WHISPER=1)
    fw_model, fw_name = _get_faster_whisper(lang=lang)
    if fw_model is not None:
        try:
            max_amp = float(np.max(np.abs(audio)))
            if max_amp < 1e-5:
                return {"text": "", "language": lang, "model": f"faster-whisper:{fw_name}", "available": True}
            norm_audio = ((audio / max_amp) * 0.85).astype(np.float32)
            fw_lang = lang if lang in ("hi", "en") else None
            segments, info = fw_model.transcribe(
                norm_audio,
                language=fw_lang,
                task="transcribe",
                beam_size=int(os.getenv("AURALIS_WHISPER_BEAM", "2")),
                condition_on_previous_text=False,
                no_speech_threshold=None,
                vad_filter=False,
            )
            parts: List[str] = []
            for seg in segments:
                cleaned = _clean_transcript_text(seg.text, lang=lang)
                if cleaned:
                    parts.append(cleaned)
            final_text = " ".join(parts).strip()
            detected_lang = getattr(info, "language", None) or lang
            print(f"[AURALIS] faster-whisper ({detected_lang}, {len(audio)/sr:.2f}s) -> {final_text!r}")
            return {
                "text": final_text,
                "language": lang if lang in ("hi", "en") else detected_lang,
                "model": f"faster-whisper:{fw_name}",
                "available": True,
            }
        except Exception as exc:
            print(f"[AURALIS] faster-whisper inference failed, falling back to transformers: {exc}")

    # Fallback: PyTorch transformers Whisper
    processor, model = _get_whisper()
    if processor is None or model is None:
        return {"text": "", "language": None, "available": False}

    chunk_samples = sr * 28

    chunks: List[np.ndarray] = []
    if len(audio) <= chunk_samples:
        chunks.append(audio)
    else:
        for start in range(0, len(audio), chunk_samples):
            part = audio[start : start + chunk_samples]
            if len(part) >= sr * 0.4:
                chunks.append(part)

    gen_kwargs: Dict[str, Any] = {
        "max_new_tokens": 128,
        "task": "transcribe",
        "num_beams": 3,
        "no_repeat_ngram_size": 3,
        "condition_on_prev_tokens": False,
    }
    if lang == "hi":
        gen_kwargs["language"] = "hi"
    elif lang == "en":
        gen_kwargs["language"] = "en"

    transcripts: List[str] = []
    for chunk in chunks:
        max_amp = float(np.max(np.abs(chunk)))
        if max_amp < 1e-5:
            continue
        norm_chunk = (chunk / max_amp) * 0.85

        inputs = processor(norm_chunk, sampling_rate=sr, return_tensors="pt")
        input_features = inputs.input_features.to(DEVICE)

        with torch.no_grad():
            predicted_ids = model.generate(input_features, **gen_kwargs)

        decoded = processor.batch_decode(
            predicted_ids,
            skip_special_tokens=True,
            clean_up_tokenization_spaces=False,
        )[0]
        cleaned = _clean_transcript_text(decoded, lang=lang)
        if cleaned:
            transcripts.append(cleaned)

    final_text = " ".join(transcripts).strip()
    print(f"[AURALIS] Whisper ({lang}, {len(audio)/sr:.2f}s) -> {final_text!r}")

    return {
        "text": final_text,
        "language": lang,
        "model": _loaded_model_name,
        "available": True,
    }

import numpy as np
import soundfile as sf
from scipy.ndimage import uniform_filter
from scipy.signal import butter, istft, sosfiltfilt, stft


def denoise_audio(audio: np.ndarray, sr: int = 16000) -> np.ndarray:
    """
    Clean background noise before speech gating, spoof detection, and ASR:
      1. Remove DC offset and apply an 80 Hz 4th-order high-pass filter
         to strip fan/AC hum and mic handling rumble.
      2. Estimate stationary noise floor from the quietest 20% of STFT
         frames and apply smoothed Wiener spectral suppression with a
         gentle floor (beta=0.22) so quiet voices are preserved, not crushed.
    """
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size < 512:
        return audio

    # 1. DC removal + 80 Hz zero-phase high-pass filter
    audio = audio - float(np.mean(audio))
    if sr > 200:
        sos = butter(4, 80.0 / (0.5 * sr), btype="highpass", output="sos")
        try:
            audio = sosfiltfilt(sos, audio).astype(np.float32)
        except Exception:
            pass

    # 2. Adaptive STFT Wiener-style noise reduction
    nperseg = 512
    noverlap = 256
    _, _, Zxx = stft(audio, fs=sr, window="hann", nperseg=nperseg, noverlap=noverlap)
    mag = np.abs(Zxx)
    power = mag ** 2

    frame_energies = np.mean(power, axis=0)
    if frame_energies.size < 5:
        return audio

    n_noise_frames = max(2, int(np.ceil(0.20 * frame_energies.size)))
    noise_indices = np.argsort(frame_energies)[:n_noise_frames]
    noise_psd = np.median(power[:, noise_indices], axis=1, keepdims=True)

    alpha = 1.05
    beta = 0.22
    snr = power / np.maximum(noise_psd, 1e-12)
    gain = np.maximum(beta, (snr - alpha) / np.maximum(snr, 1e-12))
    gain = uniform_filter(gain, size=(3, 3))

    cleaned_Zxx = Zxx * gain
    _, cleaned = istft(
        cleaned_Zxx, fs=sr, window="hann", nperseg=nperseg, noverlap=noverlap
    )
    cleaned = np.asarray(cleaned[: len(audio)], dtype=np.float32)
    return np.nan_to_num(cleaned, nan=0.0, posinf=0.0, neginf=0.0)


def load_audio(file_path, apply_denoise: bool = True):
    """
    Load a WAV audio file as 16 kHz-ready mono float32, remove background
    noise, and preserve dynamic structure for speech-activity gating.
    """
    audio, sample_rate = sf.read(file_path, dtype="float32")
    audio = np.asarray(audio, dtype="float32")

    if audio.ndim > 1:
        audio = np.mean(audio, axis=1)

    raw_peak = float(np.max(np.abs(audio))) if audio.size > 0 else 0.0
    raw_rms = float(np.sqrt(np.mean(np.square(audio)))) if audio.size > 0 else 0.0

    if raw_peak > 1.0:
        audio = audio / raw_peak

    if apply_denoise and audio.size >= 512:
        audio = denoise_audio(audio, sr=sample_rate)

    clean_rms = float(np.sqrt(np.mean(np.square(audio)))) if audio.size > 0 else 0.0
    print(
        f"[AURALIS] Audio loaded: sr={sample_rate}Hz len={len(audio)/sample_rate:.2f}s | "
        f"raw_rms={raw_rms:.6f} raw_peak={raw_peak:.6f} -> clean_rms={clean_rms:.6f}"
    )

    duration = len(audio) / sample_rate
    return audio, sample_rate, duration

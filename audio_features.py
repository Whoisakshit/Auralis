import numpy as np
import librosa


def extract_audio_features(audio, sr=16000):
    audio = np.asarray(audio, dtype=np.float32)

    # Normalize
    if np.max(np.abs(audio)) > 0:
        audio = audio / np.max(np.abs(audio))

    # -----------------------------
    # 1. SPECTRAL FEATURES
    # -----------------------------

    mfcc = librosa.feature.mfcc(
        y=audio,
        sr=sr,
        n_mfcc=13
    )

    spectral_centroid = librosa.feature.spectral_centroid(
        y=audio,
        sr=sr
    )

    spectral_bandwidth = librosa.feature.spectral_bandwidth(
        y=audio,
        sr=sr
    )

    spectral_rolloff = librosa.feature.spectral_rolloff(
        y=audio,
        sr=sr
    )

    zero_crossing = librosa.feature.zero_crossing_rate(audio)

    # -----------------------------
    # 2. PROSODY / PITCH
    # -----------------------------

    f0, voiced_flag, voiced_prob = librosa.pyin(
        audio,
        fmin=librosa.note_to_hz("C2"),
        fmax=librosa.note_to_hz("C7"),
        sr=sr
    )

    valid_f0 = f0[~np.isnan(f0)]

    if len(valid_f0) > 0:
        pitch_mean = float(np.mean(valid_f0))
        pitch_std = float(np.std(valid_f0))
        pitch_range = float(np.max(valid_f0) - np.min(valid_f0))
    else:
        pitch_mean = 0.0
        pitch_std = 0.0
        pitch_range = 0.0

    # -----------------------------
    # 3. ENERGY
    # -----------------------------

    rms = librosa.feature.rms(y=audio)

    energy_mean = float(np.mean(rms))
    energy_std = float(np.std(rms))

    # -----------------------------
    # 4. PAUSE / SILENCE RATIO
    # -----------------------------

    intervals = librosa.effects.split(
        audio,
        top_db=30
    )

    voiced_samples = sum(
        end - start for start, end in intervals
    )

    pause_ratio = 1.0 - (
        voiced_samples / max(len(audio), 1)
    )

    # -----------------------------
    # FINAL FEATURE VECTOR
    # -----------------------------

    features = {
        "mfcc_mean": float(np.mean(mfcc)),
        "mfcc_std": float(np.std(mfcc)),

        "spectral_centroid": float(np.mean(spectral_centroid)),
        "spectral_bandwidth": float(np.mean(spectral_bandwidth)),
        "spectral_rolloff": float(np.mean(spectral_rolloff)),

        "zero_crossing_rate": float(np.mean(zero_crossing)),

        "pitch_mean": pitch_mean,
        "pitch_std": pitch_std,
        "pitch_range": pitch_range,

        "energy_mean": energy_mean,
        "energy_std": energy_std,

        "pause_ratio": float(pause_ratio)
    }

    return features
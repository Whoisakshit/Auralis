from pathlib import Path
import soundfile as sf

from src.whisper_transcriber import WhisperTranscriber


# Test audio directory
AUDIO_DIR = Path("data/test_audio")


# Initialize Whisper
# Medium model gives better multilingual transcription than base/small.
# Language is NOT specified.
# Whisper automatically detects the language.
whisper = WhisperTranscriber(
    model_size="medium",
    device="cpu",
    compute_type="int8"
)


# Process every WAV file
for audio_file in sorted(AUDIO_DIR.glob("*.wav")):

    print("\n==============================")
    print(f"Processing: {audio_file.name}")
    print("==============================")

    # Load audio
    audio, sample_rate = sf.read(
        audio_file,
        dtype="float32"
    )

    print("Sample rate:", sample_rate)
    print("Audio shape:", audio.shape)

    # Transcribe
    result = whisper.transcribe(audio)

    # Display results
    print("Language:", result["language"])
    print(
        "Language probability:",
        result["language_probability"]
    )
    print(
        "Language uncertain:",
        result["language_uncertain"]
    )
    print("Text:", result["text"])
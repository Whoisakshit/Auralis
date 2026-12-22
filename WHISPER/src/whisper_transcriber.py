from faster_whisper import WhisperModel


class WhisperTranscriber:

    def __init__(
        self,
        model_size="medium",
        device="cpu",
        compute_type="int8"
    ):

        print(f"Loading Whisper model: {model_size}")

        self.model = WhisperModel(
            model_size,
            device=device,
            compute_type=compute_type
        )

        print("Whisper loaded successfully.")

    def transcribe(self, audio):

        # Whisper automatically detects the language.
        # Do NOT specify language="bn", "hi", etc.
        segments, info = self.model.transcribe(
            audio,
            beam_size=5,
            vad_filter=True,
            condition_on_previous_text=False,
            temperature=0.0
        )

        text = []

        for segment in segments:
            text.append(segment.text.strip())

        language_probability = info.language_probability

        return {
            "text": " ".join(text),
            "language": info.language,
            "language_probability": language_probability,
            "language_uncertain": language_probability < 0.5
        }
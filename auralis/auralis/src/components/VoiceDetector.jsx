import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Mic, UploadCloud, Sparkles } from "lucide-react";
import MicrophoneRecorder from "./MicrophoneRecorder.jsx";
import AudioUploader from "./AudioUploader.jsx";
import AudioWaveform from "./AudioWaveform.jsx";
import LiveSpectrogram from "./LiveSpectrogram.jsx";
import AnalysisLoader from "./AnalysisLoader.jsx";
import DetectionResult from "./DetectionResult.jsx";
import AICore from "./AICore.jsx";
import { useMicrophone } from "../hooks/useMicrophone.js";
import { useAudioAnalyzer } from "../hooks/useAudioAnalyzer.js";
import { analyzeAudio, analyzeMicrophoneAudio } from "../services/api.js";
import { getAudioDuration, isSupportedAudioFile } from "../utils/audio.js";

export default function VoiceDetector() {
  const [mode, setMode] = useState("mic"); // "mic" | "upload"
  const [language, setLanguage] = useState("auto"); // "auto" | "hi" | "en"
  const [phase, setPhase] = useState("idle");
  const [uploadedFile, setUploadedFile] = useState(null);
  const [uploadedDuration, setUploadedDuration] = useState(0);
  const [uploadError, setUploadError] = useState(null);
  const [result, setResult] = useState(null);
  const [analysisError, setAnalysisError] = useState(null);
  const [level, setLevel] = useState(0);
  const [silentWarning, setSilentWarning] = useState(false);

  const mic = useMicrophone();
  const analyzer = useAudioAnalyzer();
  const levelRafRef = useRef(null);

  useEffect(() => {
    if (!mic.isRecording) {
      setLevel(0);
      setSilentWarning(false);
      if (levelRafRef.current) cancelAnimationFrame(levelRafRef.current);
      return;
    }
    const stream = mic.getStream();
    if (!stream) return;
    const analyserNode = analyzer.connectStream(stream);

    const data = new Uint8Array(analyserNode.fftSize);
    let silentFrames = 0;
    function tick() {
      analyserNode.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = data[i] / 128 - 1;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      if (rms < 0.0001) {
        silentFrames++;
        if (silentFrames > 90) setSilentWarning(true);
      } else {
        silentFrames = 0;
        setSilentWarning(false);
      }
      setLevel(Math.min(1, rms * 6));
      levelRafRef.current = requestAnimationFrame(tick);
    }
    levelRafRef.current = requestAnimationFrame(tick);

    return () => {
      if (levelRafRef.current) cancelAnimationFrame(levelRafRef.current);
      analyzer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mic.isRecording]);

  useEffect(() => {
    if (mic.audioBlob) {
      setPhase("mic-ready");
    }
  }, [mic.audioBlob]);

  useEffect(() => {
    return () => {
      mic.cleanup();
      analyzer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleFile(file) {
    setUploadError(null);
    if (!isSupportedAudioFile(file)) {
      setUploadError("Unsupported audio format.");
      return;
    }
    const duration = await getAudioDuration(file);
    setUploadedFile(file);
    setUploadedDuration(duration);
  }

  function resetAll() {
    setPhase("idle");
    setResult(null);
    setAnalysisError(null);
    setUploadedFile(null);
    setUploadedDuration(0);
    mic.reset();
  }

  async function runAnalysis() {
    setAnalysisError(null);
    setPhase("analyzing");
    try {
      let response;
      if (mode === "mic" && mic.audioBlob) {
        response = await analyzeMicrophoneAudio(mic.audioBlob, mic.elapsed, language);
      } else if (mode === "upload" && uploadedFile) {
        response = await analyzeAudio(uploadedFile, language);
      } else {
        throw new Error("VOICE INPUT REQUIRED");
      }
      await new Promise((r) => setTimeout(r, 700));

      const rawConfidence = Number(response?.confidence ?? 0);
      const speechScore = Number(response?.speech_score ?? 100);
      const detectionStatus = String(response?.detection_status ?? "").toUpperCase();

      const serverTranscript =
        response?.transcript && /[\w\u0900-\u097F]/.test(response.transcript)
          ? response.transcript.trim()
          : "";

      let displayResult = {
        ...response,
        // Prefer backend Whisper transcript, fall back to live browser transcript
        transcript:
          serverTranscript ||
          (mode === "mic" ? mic.liveTranscript : "") ||
          "",
      };

      if (
        detectionStatus === "NO_SPEECH" ||
        detectionStatus === "INSUFFICIENT_SPEECH" ||
        String(response?.prediction || "").toUpperCase() === "NO SPEECH"
      ) {
        displayResult = {
          ...displayResult,
          prediction: "NO SPEECH",
          display_confidence: 0,
          trust_score: 0,
        };
      } else {
        const confidencePercent =
          rawConfidence <= 1 ? rawConfidence * 100 : rawConfidence;

        displayResult.display_confidence = Number(
          Math.min(99.9, Math.max(0.1, confidencePercent)).toFixed(1)
        );
      }

      setResult(displayResult);
      setPhase("result");
    } catch (err) {
      setAnalysisError(err.message || "ANALYSIS ENGINE OFFLINE");
      setPhase(mode === "mic" ? "mic-ready" : "uploaded");
    }
  }

  const canAnalyze = useMemo(() => {
    if (mode === "mic") return Boolean(mic.audioBlob);
    return Boolean(uploadedFile);
  }, [mode, mic.audioBlob, uploadedFile]);

  const coreState = phase === "analyzing" ? "analyzing" : mic.isRecording ? "recording" : "idle";
  const showWaveform = mic.isRecording;

  return (
    <section id="detect" className="lusion-detector section">
      <div className="detector-split-head">
        <div>
          <span className="eyebrow">
            <span className="dot" /> VOICE INTELLIGENCE STUDIO
          </span>
          <h2 className="detector-title">Real vs. AI-Cloned Detection</h2>
        </div>

        <p className="detector-sub">
          Speak into the microphone or upload an audio file to compute speaker
          trust score, deepfake probability, and voice-to-text transcription.
        </p>
      </div>

      <AnimatePresence mode="wait">
        {phase !== "result" ? (
          <motion.div
            key="input"
            className="detector-panel glass"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.4 }}
          >
            {phase === "analyzing" ? (
              <AnalysisLoader />
            ) : (
              <>
                <div className="detector-controls-row">
                  <div className="detector-tabs" role="tablist" aria-label="Voice input method">
                    <button
                      role="tab"
                      aria-selected={mode === "mic"}
                      className={`detector-tab focus-ring ${mode === "mic" ? "is-active" : ""}`}
                      onClick={() => setMode("mic")}
                    >
                      <Mic size={14} /> MICROPHONE
                    </button>
                    <button
                      role="tab"
                      aria-selected={mode === "upload"}
                      className={`detector-tab focus-ring ${mode === "upload" ? "is-active" : ""}`}
                      onClick={() => setMode("upload")}
                    >
                      <UploadCloud size={14} /> UPLOAD AUDIO
                    </button>
                  </div>

                  <div className="detector-tabs" role="group" aria-label="Transcription language">
                    {[
                      { id: "auto", label: "AUTO (HI + EN)" },
                      { id: "hi", label: "HINDI (हिन्दी)" },
                      { id: "en", label: "ENGLISH" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`detector-tab focus-ring ${language === opt.id ? "is-active" : ""}`}
                        onClick={() => setLanguage(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="detector-body">
                  <div className="detector-core">
                    <AICore state={coreState} level={level} size={200} />
                  </div>

                  <div className="detector-io">
                    {mode === "mic" ? (
                      <MicrophoneRecorder
                        isRecording={mic.isRecording}
                        elapsed={mic.elapsed}
                        error={mic.error}
                        devices={mic.devices}
                        selectedDeviceId={mic.selectedDeviceId}
                        onSelectDevice={mic.setSelectedDeviceId}
                        silentWarning={silentWarning}
                        onStart={() => mic.start(language)}
                        onStop={mic.stop}
                      />
                    ) : (
                      <AudioUploader
                        file={uploadedFile}
                        duration={uploadedDuration}
                        onFile={handleFile}
                        onRemove={() => {
                          setUploadedFile(null);
                          setUploadedDuration(0);
                        }}
                        error={uploadError}
                      />
                    )}

                    {mode === "mic" && mic.liveTranscript && (
                      <div className="live-caption-box">
                        <span className="label-mono">LIVE VOICE-TO-TEXT</span>
                        <p>{mic.liveTranscript}</p>
                      </div>
                    )}

                    {analysisError && (
                      <p className="detector-error">{analysisError}</p>
                    )}

                    <button
                      type="button"
                      className="btn btn-primary detector-analyze"
                      onClick={runAnalysis}
                      disabled={!canAnalyze}
                    >
                      <Sparkles size={15} /> Analyze & Transcribe
                    </button>

                    {!canAnalyze && (
                      <p className="detector-hint label-mono">
                        {mode === "mic" ? "READY TO LISTEN" : "AWAITING AUDIO"}
                      </p>
                    )}
                  </div>
                </div>

                <div className="detector-visuals">
                  {mode === "mic" && showWaveform && (
                    <div className="detector-waveform">
                      <AudioWaveform getAnalyser={analyzer.getAnalyser} active={mic.isRecording} />
                    </div>
                  )}
                  <LiveSpectrogram
                    getAnalyser={analyzer.getAnalyser}
                    active={mic.isRecording}
                  />
                </div>
              </>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="result"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="detector-result-wrap"
          >
            <DetectionResult result={result} demo={result?.demo} />
            <button type="button" className="btn btn-ghost detector-again" onClick={resetAll}>
              Analyze another voice
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <style>{`
        .detector-split-head {
          display: grid;
          grid-template-columns: 1.15fr 0.85fr;
          gap: 28px;
          align-items: end;
          margin-bottom: 36px;
        }
        .detector-title {
          font-size: clamp(28px, 4vw, 48px);
          margin-top: 10px;
          color: var(--color-black);
        }
        .detector-sub {
          font-size: 14.5px;
          color: var(--ink-2);
        }
        .detector-panel {
          padding: clamp(24px, 4vw, 44px);
          background: var(--color-white);
        }
        .detector-controls-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 28px;
        }
        .detector-tabs {
          display: inline-flex;
          gap: 6px;
          padding: 5px;
          border-radius: var(--radius-full);
          background: var(--color-off-white);
        }
        .detector-tab {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 9px 18px;
          border-radius: var(--radius-full);
          background: transparent;
          border: none;
          color: var(--ink-2);
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.08em;
          transition: background 0.2s ease, color 0.2s ease;
        }
        .detector-tab.is-active {
          background: var(--color-black);
          color: var(--color-white);
        }
        .detector-body {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 44px;
          flex-wrap: wrap;
          margin-bottom: 30px;
        }
        .detector-core {
          padding: 18px;
          border-radius: var(--global-border-radius);
          background: var(--color-grey-blue);
        }
        .detector-io {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 16px;
          min-width: 280px;
          max-width: 400px;
          flex: 1;
        }
        .live-caption-box {
          width: 100%;
          padding: 12px 16px;
          border-radius: 14px;
          background: var(--color-off-white);
          border: 1px solid rgba(0, 0, 0, 0.06);
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .live-caption-box p {
          font-size: 13px;
          color: var(--color-black);
        }
        .detector-analyze {
          width: 100%;
          justify-content: center;
        }
        .detector-hint {
          color: var(--ink-2);
        }
        .detector-error {
          color: var(--color-danger);
          font-size: 13px;
          text-align: center;
        }
        .detector-visuals {
          display: flex;
          flex-direction: column;
          gap: 14px;
          padding: 14px;
          border-radius: 16px;
          background: var(--color-grey-blue);
        }
        .detector-waveform {
          height: 86px;
          border-radius: 12px;
          overflow: hidden;
        }
        .waveform-canvas {
          width: 100%;
          height: 100%;
          display: block;
        }
        .detector-result-wrap {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 20px;
        }
        @media (max-width: 820px) {
          .detector-split-head {
            grid-template-columns: 1fr;
          }
          .detector-body {
            flex-direction: column;
          }
        }
      `}</style>
    </section>
  );
}

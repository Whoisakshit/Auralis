import { useCallback, useEffect, useRef, useState } from "react";

// Handles getUserMedia + MediaRecorder lifecycle, device enumeration, and
// clean teardown so switching microphones on Windows works reliably.
export function useMicrophone() {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState(null);
  const [audioBlob, setAudioBlob] = useState(null);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");

  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const inputs = list.filter((d) => d.kind === "audioinput");
      setDevices(inputs);
      setSelectedDeviceId((prev) => {
        if (prev && inputs.some((d) => d.deviceId === prev)) return prev;
        return inputs[0]?.deviceId || "";
      });
    } catch {
      // ignore enumeration errors
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    if (navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
      return () =>
        navigator.mediaDevices.removeEventListener("devicechange", refreshDevices);
    }
  }, [refreshDevices]);

  const cleanupStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const start = useCallback(
    async (_language = "auto", overrideDeviceId = "") => {
      setError(null);
      setAudioBlob(null);
      setLiveTranscript("");

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError("Your browser does not support microphone recording.");
        return;
      }

      const targetId = overrideDeviceId || selectedDeviceId;

      try {
        // Use standard browser audio constraints (do NOT force
        // echoCancellation: false / noiseSuppression: false, which triggers
        // Windows Realtek RAW capture mode and outputs 0.000000 on some laptops).
        const audioConstraints =
          targetId && targetId !== "default"
            ? { deviceId: { ideal: targetId }, autoGainControl: true }
            : true;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
        });
        streamRef.current = stream;

        // Refresh device labels now that permission is granted
        refreshDevices();

        const mimeType = MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
        const recorder = mimeType
          ? new MediaRecorder(stream, {
              mimeType,
              audioBitsPerSecond: 256000,
            })
          : new MediaRecorder(stream);

        chunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, {
            type: mimeType || "audio/webm",
          });
          setAudioBlob(blob);
          cleanupStream();
        };

        recorder.start(250);
        recorderRef.current = recorder;
        setIsRecording(true);
        setElapsed(0);
        timerRef.current = setInterval(() => {
          setElapsed((prev) => prev + 1);
        }, 1000);
      } catch (err) {
        if (err && err.name === "NotAllowedError") {
          setError("Microphone access was denied.");
        } else if (err && err.name === "NotFoundError") {
          setError("No microphone was found on this device.");
        } else {
          setError("Microphone permission or device selection failed.");
        }
      }
    },
    [cleanupStream, refreshDevices, selectedDeviceId]
  );

  const stop = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  }, []);

  const reset = useCallback(() => {
    setAudioBlob(null);
    setElapsed(0);
    setError(null);
    setLiveTranscript("");
  }, []);

  const getStream = useCallback(() => streamRef.current, []);

  return {
    isRecording,
    elapsed,
    error,
    audioBlob,
    liveTranscript,
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    refreshDevices,
    start,
    stop,
    reset,
    getStream,
    cleanup: cleanupStream,
  };
}

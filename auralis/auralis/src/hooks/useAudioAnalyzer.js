import { useCallback, useRef } from "react";

// Wraps the Web Audio API AnalyserNode. Works with either a live
// MediaStream (microphone) or an <audio> element (uploaded file playback).
export function useAudioAnalyzer() {
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const sourceRef = useRef(null);

  const connectStream = useCallback((stream) => {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioContext();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    analyser.minDecibels = -88;
    analyser.maxDecibels = -18;

    const source = ctx.createMediaStreamSource(stream);
    source.connect(analyser);

    audioCtxRef.current = ctx;
    analyserRef.current = analyser;
    sourceRef.current = source;
    return analyser;
  }, []);

  const connectAudioElement = useCallback((audioEl) => {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioContext();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    analyser.minDecibels = -88;
    analyser.maxDecibels = -18;

    const source = ctx.createMediaElementSource(audioEl);
    source.connect(analyser);
    analyser.connect(ctx.destination);

    audioCtxRef.current = ctx;
    analyserRef.current = analyser;
    sourceRef.current = source;
    return analyser;
  }, []);

  const getAnalyser = useCallback(() => analyserRef.current, []);

  const disconnect = useCallback(() => {
    try {
      sourceRef.current && sourceRef.current.disconnect();
      analyserRef.current && analyserRef.current.disconnect();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        audioCtxRef.current.close();
      }
    } catch {
      /* already torn down */
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    sourceRef.current = null;
  }, []);

  return { connectStream, connectAudioElement, getAnalyser, disconnect };
}

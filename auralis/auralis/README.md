# AURALIS — AI Voice Intelligence

A futuristic, aurora-themed frontend for detecting AI voice cloning / impersonation attacks.

## Run it

```bash
npm install
npm run dev
```

Open the printed local URL (usually http://localhost:5173).

## Connect your backend

Copy `.env.example` to `.env` and set `VITE_API_URL` to your backend's base URL:

```
VITE_API_URL=http://localhost:8000
```

The frontend expects:

- `POST /api/analyze` — multipart form, field `audio` — for uploaded files.
- `POST /api/analyze-live` — multipart form, field `audio` — for microphone recordings.

Both should return:

```json
{
  "prediction": "AI-GENERATED",
  "confidence": 0.9472,
  "duration": 8.42,
  "spectrogram": "...",
  "status": "complete"
}
```

`prediction` can be `REAL`, `AI-GENERATED`, or `UNCERTAIN`.

If `VITE_API_URL` is unset, or the backend is unreachable, the app automatically
falls back to **DEMO MODE** with mock analysis results — clearly labelled in the
UI (bottom-right badge, and on each result card) so it's never mistaken for a
real model output. All backend calls live in `src/services/api.js`, so swapping
the response shape or adding the WebSocket streaming endpoint only touches
that one file.

## What's implemented

- Aurora Borealis canvas background with mouse parallax and starfield
- Canvas-drawn "AI Core" that changes behaviour by state (idle / recording / analyzing / real / ai / uncertain)
- Real microphone recording via `getUserMedia` + `MediaRecorder`, with permission/error handling
- Drag-and-drop audio upload with validation (wav/mp3/m4a/ogg)
- Live flowing waveform (not a frequency bar graph) via `AnalyserNode` time-domain data
- Live scrolling spectrogram heat map via `AnalyserNode` frequency data — no raw FFT graph is shown
- Staged "analyzing" loader (indeterminate — no fabricated percentage)
- Dynamic result card with classification, animated confidence ring, and preserved spectrogram
- Scroll-triggered "How AURALIS works" pipeline
- Proper cleanup of `MediaStream`, `AudioContext`, and animation frames on unmount
- `prefers-reduced-motion` support throughout

## Notes on scope

3D is implemented with 2D Canvas (glowing core, orbit rings, particles) rather
than Three.js/React Three Fiber, to keep the bundle small and guarantee it
runs everywhere without a WebGL dependency. If you'd like a true Three.js/R3F
scene for the AI Core, that can be swapped in — `AICore.jsx` is the only file
that would need to change, since everything else just passes it a `state` prop.

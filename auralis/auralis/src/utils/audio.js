// Small, dependency-free audio helpers used across AURALIS.

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "00:00.00";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}`;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SUPPORTED_TYPES = [
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
  "audio/ogg",
  "audio/flac",
  "audio/x-flac",
  "audio/webm",
];

export function isSupportedAudioFile(file) {
  if (!file) return false;
  const byType = SUPPORTED_TYPES.includes(file.type);
  const byExt = /\.(wav|mp3|m4a|ogg|flac|webm)$/i.test(file.name || "");
  return byType || byExt;
}

// Reads duration of an audio File/Blob without playing it.
export function getAudioDuration(fileOrBlob) {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(fileOrBlob);
      const audioEl = new Audio();
      audioEl.preload = "metadata";
      audioEl.src = url;
      audioEl.onloadedmetadata = () => {
        const duration = Number.isFinite(audioEl.duration) ? audioEl.duration : 0;
        URL.revokeObjectURL(url);
        resolve(duration);
      };
      audioEl.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(0);
      };
    } catch {
      resolve(0);
    }
  });
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

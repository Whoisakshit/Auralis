import { useCallback, useRef, useState } from "react";
import { UploadCloud, FileAudio, X } from "lucide-react";
import { formatBytes, formatDuration, isSupportedAudioFile } from "../utils/audio.js";

export default function AudioUploader({ file, duration, onFile, onRemove, error }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = useCallback(
    (fileList) => {
      const f = fileList && fileList[0];
      if (!f) return;
      onFile(f);
    },
    [onFile]
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      setDragging(false);
      handleFiles(e.dataTransfer.files);
    },
    [handleFiles]
  );

  if (file) {
    return (
      <div className="upload-file glass">
        <FileAudio size={20} className="upload-file-icon" />
        <div className="upload-file-meta">
          <span className="upload-file-name">{file.name}</span>
          <span className="label-mono upload-file-sub">
            {formatDuration(duration)} · {formatBytes(file.size)}
          </span>
        </div>
        <button type="button" className="upload-remove focus-ring" onClick={onRemove} aria-label="Remove audio file">
          <X size={16} />
        </button>

        <style>{`
          .upload-file {
            display: flex; align-items: center; gap: 14px;
            padding: 16px 18px;
          }
          .upload-file-icon { color: var(--green-400); flex-shrink: 0; }
          .upload-file-meta { display: flex; flex-direction: column; gap: 3px; overflow: hidden; flex: 1; }
          .upload-file-name {
            font-size: 14px; color: var(--ink-0);
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
          }
          .upload-file-sub { color: var(--ink-3); }
          .upload-remove {
            background: transparent; border: 1px solid rgba(255,255,255,0.12);
            color: var(--ink-2); border-radius: 50%;
            width: 30px; height: 30px; display: flex; align-items: center; justify-content: center;
            transition: border-color 0.2s ease, color 0.2s ease;
          }
          .upload-remove:hover { color: #ff9a9a; border-color: rgba(224,90,90,0.4); }
        `}</style>
      </div>
    );
  }

  return (
    <div
      className={`upload-zone ${dragging ? "is-dragging" : ""} focus-ring`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      onClick={() => inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".wav,.mp3,.m4a,.ogg,.flac,.webm,audio/*"
        hidden
        onChange={(e) => handleFiles(e.target.files)}
      />
      <UploadCloud size={26} className="upload-icon" />
      <span className="upload-title">Drop audio file here</span>
      <span className="upload-sub">or browse from your device</span>
      <span className="label-mono upload-formats">WAV · MP3 · M4A · OGG · FLAC · WEBM</span>
      {error && <span className="upload-error">{error}</span>}

      <style>{`
        .upload-zone {
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          gap: 8px;
          padding: 40px 20px;
          border: 1px dashed rgba(80,255,170,0.28);
          border-radius: var(--radius-lg);
          background: rgba(255,255,255,0.015);
          cursor: pointer;
          transition: border-color 0.2s ease, background 0.2s ease;
          text-align: center;
        }
        .upload-zone:hover, .upload-zone.is-dragging {
          border-color: rgba(80,255,170,0.6);
          background: rgba(75,230,163,0.04);
        }
        .upload-icon { color: var(--green-400); margin-bottom: 4px; }
        .upload-title { font-size: 15px; color: var(--ink-0); }
        .upload-sub { font-size: 13px; color: var(--ink-3); }
        .upload-formats { margin-top: 8px; color: var(--ink-3); }
        .upload-error { margin-top: 8px; font-size: 12.5px; color: #e0a06a; }
      `}</style>
    </div>
  );
}

export { isSupportedAudioFile };

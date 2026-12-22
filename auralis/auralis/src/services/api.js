// ============================================================
// AURALIS — CENTRALIZED BACKEND API
// ============================================================

const API_BASE_URL = import.meta.env.VITE_API_URL || "";
const REQUEST_TIMEOUT_MS = 120000;


// ============================================================
// API ERROR
// ============================================================

class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}


// ============================================================
// REQUEST TIMEOUT
// ============================================================

async function withTimeout(promise, ms) {
  let timeoutId;

  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new ApiError(
          "AURALIS backend request timed out.",
          "TIMEOUT"
        )
      );
    }, ms);
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}


// ============================================================
// PREDICTION NORMALIZATION
// ============================================================

function normalizePrediction(raw) {
  const value = String(raw || "").toUpperCase();

  if (
    value.includes("FAKE") ||
    value.includes("AI") ||
    value.includes("CLONED")
  ) {
    return "AI-GENERATED";
  }

  if (value.includes("REAL")) {
    return "REAL";
  }

  return "UNCERTAIN";
}


// ============================================================
// ALERT NORMALIZATION
// ============================================================

function normalizeAlert(raw) {
  if (!raw) {
    return null;
  }

  return {
    riskLevel:
      raw.risk_level ||
      raw.riskLevel ||
      "LOW",

    shouldAlert:
      Boolean(
        raw.should_alert ??
        raw.shouldAlert ??
        false
      ),

    recommendedAction:
      raw.recommended_action ||
      raw.recommendedAction ||
      "",

    channels:
      Array.isArray(raw.alert_channels)
        ? raw.alert_channels
        : Array.isArray(raw.channels)
        ? raw.channels
        : [],

    riskScore:
      typeof raw.risk_score === "number"
        ? raw.risk_score
        : typeof raw.score === "number"
        ? raw.score
        : null,
  };
}


// ============================================================
// BACKEND RESPONSE → FRONTEND RESPONSE
// ============================================================

function mapAnalysisResponse(json) {
  console.log("======================================");
  console.log("AURALIS BACKEND RESPONSE");
  console.log(json);
  console.log("======================================");

  return {
    prediction: normalizePrediction(
      json.prediction
    ),

    confidence:
      typeof json.confidence === "number"
        ? json.confidence
        : 0,

    // These were previously dropped, which is why Real/Fake
    // probability, Authenticity, and Audio quality always showed
    // "—" in the UI, and Speech score always fell back to its
    // hardcoded 100 default regardless of the actual audio.
    authenticity_score:
      typeof json.authenticity_score === "number"
        ? json.authenticity_score
        : null,

    trust_score:
      typeof json.trust_score === "number"
        ? json.trust_score
        : typeof json.authenticity_score === "number"
        ? json.authenticity_score
        : null,

    transcript: typeof json.transcript === "string" ? json.transcript : "",
    transcript_language: json.transcript_language || null,

    real_probability:
      typeof json.real_probability === "number"
        ? json.real_probability
        : null,

    fake_probability:
      typeof json.fake_probability === "number"
        ? json.fake_probability
        : null,

    speech_score:
      typeof json.speech_score === "number"
        ? json.speech_score
        : null,

    audio_quality:
      json.audio_quality || null,

    detection_status:
      json.detection_status || json.status || "UNKNOWN",

    duration:
      typeof json.duration === "number"
        ? json.duration
        : 0,

    sample_rate:
      typeof json.sample_rate === "number"
        ? json.sample_rate
        : 16000,

    samples:
      typeof json.samples === "number"
        ? json.samples
        : 0,

    acoustic_features:
      json.acoustic_features || {},

    spectrogram:
      json.spectrogram || null,

    alert:
      normalizeAlert(json.alert),

    status:
      json.status || "complete",

    demo: Boolean(json.demo),

    source:
      json.source || "backend",
  };
}


// ============================================================
// POST AUDIO
// ============================================================

async function postAudio(
  path,
  blobOrFile,
  extra = {}
) {
  if (!API_BASE_URL) {
    throw new ApiError(
      "VITE_API_URL is not configured.",
      "NO_BACKEND"
    );
  }

  if (!blobOrFile) {
    throw new ApiError(
      "No audio data was provided.",
      "NO_AUDIO"
    );
  }

  const formData = new FormData();

  // IMPORTANT:
  // FastAPI expects:
  //
  //     file: UploadFile = File(...)
  //
  // Therefore the multipart field MUST be "file".
  formData.append(
    "file",
    blobOrFile,
    blobOrFile.name || "recording.webm"
  );
  if (extra.language) {
    formData.append("language", extra.language);
  }

  console.log("======================================");
  console.log("AURALIS → BACKEND");
  console.log("Endpoint:", path);
  console.log("Audio:", blobOrFile);
  console.log("Duration:", extra.duration);
  console.log("======================================");

  try {
    const response = await withTimeout(
      fetch(
        `${API_BASE_URL}${path}`,
        {
          method: "POST",
          body: formData,
        }
      ),
      REQUEST_TIMEOUT_MS
    );

    console.log(
      "AURALIS backend HTTP status:",
      response.status
    );

    if (!response.ok) {
      let errorMessage =
        `Analysis engine responded with ${response.status}.`;

      try {
        const errorJson =
          await response.json();

        console.error(
          "AURALIS backend error:",
          errorJson
        );

        if (errorJson.detail) {
          errorMessage =
            typeof errorJson.detail === "string"
              ? errorJson.detail
              : JSON.stringify(errorJson.detail);
        }
      } catch {
        // Backend did not return JSON.
      }

      throw new ApiError(
        errorMessage,
        "BAD_STATUS"
      );
    }

    const json =
      await response.json();

    return mapAnalysisResponse(json);

  } catch (err) {

    console.error(
      "======================================"
    );

    console.error(
      "AURALIS BACKEND ERROR"
    );

    console.error(err);

    console.error(
      "======================================"
    );

    // IMPORTANT:
    // DO NOT silently switch to demo mode.
    //
    // During development, a backend error must be visible.
    throw err;
  }
}


// ============================================================
// UPLOAD AUDIO
// ============================================================

export async function analyzeAudio(file, language = "auto") {
  return postAudio(
    "/api/analyze",
    file,
    { language }
  );
}


// ============================================================
// MICROPHONE AUDIO
// ============================================================

export async function analyzeMicrophoneAudio(
  blob,
  duration,
  language = "auto"
) {
  return postAudio(
    "/api/analyze-live",
    blob,
    {
      duration,
      language,
    }
  );
}


// ============================================================
// LATEST TELECOM RESULT
// ============================================================

export async function getLiveResult() {

  if (!API_BASE_URL) {
    throw new ApiError(
      "VITE_API_URL is not configured.",
      "NO_BACKEND"
    );
  }

  const response = await fetch(
    `${API_BASE_URL}/api/live-result?t=${Date.now()}`,
    {
      method: "GET",
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new ApiError(
      `Failed to fetch live result (${response.status}).`,
      "LIVE_RESULT_ERROR"
    );
  }

  const json =
    await response.json();

  console.log(
    "AURALIS LIVE TELECOM RESULT:",
    json
  );

  return json;
}


export async function getSipStatus() {
  if (!API_BASE_URL) return null;
  const response = await fetch(`${API_BASE_URL}/api/sip/status?t=${Date.now()}`, {
    method: "GET",
    cache: "no-store",
  });
  if (!response.ok) return null;
  return response.json();
}


export async function setSipLanguage(language) {
  if (!API_BASE_URL) return null;
  const response = await fetch(`${API_BASE_URL}/api/sip/language`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language }),
  });
  if (!response.ok) return null;
  return response.json();
}


export async function getCallHistory(limit = 20) {
  if (!API_BASE_URL) return [];
  const response = await fetch(`${API_BASE_URL}/api/calls?limit=${limit}&t=${Date.now()}`, {
    method: "GET",
    cache: "no-store",
  });
  if (!response.ok) return [];
  const json = await response.json();
  return Array.isArray(json?.calls) ? json.calls : [];
}


export async function deleteCallHistoryItem(callId) {
  if (!API_BASE_URL) return false;
  const response = await fetch(`${API_BASE_URL}/api/calls/${callId}`, {
    method: "DELETE",
  });
  return response.ok;
}


// ============================================================
// BACKEND STATUS
// ============================================================

export function isBackendConfigured() {
  return Boolean(API_BASE_URL);
}


// ============================================================
// API BASE URL
// ============================================================

export function getApiBaseUrl() {
  return API_BASE_URL;
}


// ============================================================
// EXPORT ERROR CLASS
// ============================================================

export { ApiError };
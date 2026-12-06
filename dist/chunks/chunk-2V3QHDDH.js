// src/features/ai/groqTranscriber.js
var GROQ_TRANSCRIPTION_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
var GROQ_RELAY_PATH = "/api/v1/ai/transcribe";
var GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";
var GROQ_CHUNK_MS = 5e3;
var GROQ_WHISPER_PROMPT = "A church sermon. The preacher calls Bible references like Psalm 114 verse 4, Romans chapter 8 verse 28, Genesis 1 verse 1, John 3 verse 16, and reads verses aloud. Bible books include Genesis, Exodus, Psalms, Proverbs, Isaiah, Jeremiah, Matthew, Mark, Luke, John, Acts, Romans, Corinthians, Galatians, Ephesians, Philippians, Hebrews, Revelation.";
var PROVIDER_KEY = "scrinus.transcription.provider";
var LEGACY_PROVIDER_KEY = "keryx.transcription.provider";
var API_KEY_KEY = "scrinus.groq.apiKey";
var LEGACY_API_KEY_KEY = "keryx.groq.apiKey";
var ASSEMBLYAI_API_KEY_KEY = "scrinus.assemblyai.apiKey";
var LEGACY_ASSEMBLYAI_API_KEY_KEY = "keryx.assemblyai.apiKey";
var KNOWN_PROVIDERS = ["browser", "groq", "assemblyai"];
var TranscriptionSettings = class {
  /** @returns {'browser'|'groq'|'assemblyai'} the selected provider ('browser' is the default) */
  static getProvider() {
    try {
      const stored = localStorage.getItem(PROVIDER_KEY) || localStorage.getItem(LEGACY_PROVIDER_KEY);
      return KNOWN_PROVIDERS.includes(stored) ? stored : "browser";
    } catch (e) {
      return "browser";
    }
  }
  static setProvider(provider) {
    try {
      localStorage.setItem(PROVIDER_KEY, KNOWN_PROVIDERS.includes(provider) ? provider : "browser");
    } catch (e) {
    }
  }
  static getApiKey() {
    try {
      return (localStorage.getItem(API_KEY_KEY) || localStorage.getItem(LEGACY_API_KEY_KEY) || "").trim();
    } catch (e) {
      return "";
    }
  }
  static setApiKey(key) {
    try {
      localStorage.setItem(API_KEY_KEY, (key || "").trim());
    } catch (e) {
    }
  }
  static hasApiKey() {
    return this.getApiKey().length > 10;
  }
  static getAssemblyAiApiKey() {
    try {
      return (localStorage.getItem(ASSEMBLYAI_API_KEY_KEY) || localStorage.getItem(LEGACY_ASSEMBLYAI_API_KEY_KEY) || "").trim();
    } catch (e) {
      return "";
    }
  }
  static setAssemblyAiApiKey(key) {
    try {
      localStorage.setItem(ASSEMBLYAI_API_KEY_KEY, (key || "").trim());
    } catch (e) {
    }
  }
  static hasAssemblyAiApiKey() {
    return this.getAssemblyAiApiKey().length > 10;
  }
};
function filenameForBlob(blob) {
  const type = blob && blob.type || "";
  if (type.includes("mp4")) return "sermon-chunk.mp4";
  if (type.includes("ogg")) return "sermon-chunk.ogg";
  if (type.includes("wav")) return "sermon-chunk.wav";
  if (type.includes("mpeg")) return "sermon-chunk.mp3";
  return "sermon-chunk.webm";
}
var GroqTranscriber = class _GroqTranscriber {
  /**
   * @param {object} options
   * @param {string} options.apiKey operator's Groq API key
   * @param {(text: string) => void} [options.onFinalText] called with each final transcript segment
   * @param {(result: object) => void} [options.onError] called once when the session fails fatally
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {number} [options.chunkMs] rolling chunk length (default 5000)
   */
  constructor(options = {}) {
    this.apiKey = (options.apiKey || "").trim();
    this.onFinalText = options.onFinalText || null;
    this.onError = options.onError || null;
    this.fetchImpl = options.fetchImpl || null;
    this.chunkMs = options.chunkMs || GROQ_CHUNK_MS;
    this.relayBaseUrl = (options.relayBaseUrl || "").replace(/\/+$/, "");
    this.onRelayActive = options.onRelayActive || null;
    this.useRelay = false;
    this._relayNoticeFired = false;
    this.active = false;
    this.failed = false;
    this.stopping = false;
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
    this.chunkTimer = null;
  }
  /** Absolute URL of the Scrinus transcription relay for this session. */
  relayUrl() {
    return `${this.relayBaseUrl}${GROQ_RELAY_PATH}`;
  }
  /**
   * Transcribe one chunk with the session's routing state: direct
   * first, relay on network failure, relay-only once switched.
   */
  async transcribeChunk(blob) {
    const result = await _GroqTranscriber.transcribeBlob(blob, this.apiKey, this.fetchImpl || void 0, {
      relayUrl: this.relayUrl(),
      forceRelay: this.useRelay
    });
    if (result.via === "relay" && result.code !== "NETWORK_ERROR") {
      if (!this.useRelay) {
        this.useRelay = true;
        if (!this._relayNoticeFired) {
          this._relayNoticeFired = true;
          if (this.onRelayActive) {
            try {
              this.onRelayActive(result);
            } catch (e) {
              console.warn("[SCRINUS Groq] Relay notice handler error:", e);
            }
          }
        }
      }
    }
    return result;
  }
  /** Build the multipart form body for one audio chunk. */
  static buildFormData(blob) {
    const form = new FormData();
    form.append("file", blob, filenameForBlob(blob));
    form.append("model", GROQ_WHISPER_MODEL);
    form.append("response_format", "json");
    form.append("temperature", "0");
    form.append("language", "en");
    form.append("prompt", GROQ_WHISPER_PROMPT);
    return form;
  }
  /** Build the exact fetch arguments for one transcription request. */
  static buildRequest(blob, apiKey, urlOverride) {
    return {
      url: urlOverride || GROQ_TRANSCRIPTION_URL,
      options: {
        method: "POST",
        headers: { Authorization: `Bearer ${(apiKey || "").trim()}` },
        body: _GroqTranscriber.buildFormData(blob)
      }
    };
  }
  /**
   * Transcribe one audio chunk.
   *
   * Routing (2026-12-05): the direct cross-origin POST to Groq dies at
   * network level in some browsers/networks (diagnosed live: Groq's root
   * page loads, the transcription POST never lands — a CORS/preflight
   * class of failure). When the direct fetch REJECTS (network-level —
   * an HTTP error from Groq is NOT this and surfaces as-is), the chunk
   * is retried through the Scrinus server relay
   * (`route.relayUrl`, server-to-server, no CORS). The result's `via`
   * field says which path produced it so the session can switch to the
   * relay for the rest of its life.
   *
   * @param {object} [route] { relayUrl?: string, forceRelay?: boolean }
   * @returns {Promise<{ok:true, text:string, via:string} | {ok:false, code:string, message:string, status?:number, via?:string}>}
   * Never throws for expected failures and never fabricates text.
   */
  static async transcribeBlob(blob, apiKey, fetchImpl, route) {
    const key = (apiKey || "").trim();
    if (!key) {
      return {
        ok: false,
        code: "NO_KEY",
        message: "No Groq API key is saved. Add your free Groq API key in Settings \u2192 AI & Intelligence to use Groq transcription."
      };
    }
    if (!blob || !blob.size) {
      return { ok: false, code: "EMPTY_CHUNK", message: "Empty audio chunk." };
    }
    const doFetch = fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    if (!doFetch) {
      return { ok: false, code: "NO_FETCH", message: "No network fetch implementation is available in this browser." };
    }
    const relayUrl = route && route.relayUrl ? route.relayUrl : null;
    const forceRelay = !!(route && route.forceRelay && relayUrl);
    const parseError = async (response, via) => {
      let errData = null;
      try {
        errData = await response.json();
      } catch (e) {
      }
      const groqMessage = errData && errData.error && typeof errData.error === "object" ? errData.error.message : null;
      if (groqMessage) {
        return { ok: false, code: "API_ERROR", status: response.status, via, message: `Groq transcription failed: ${groqMessage}` };
      }
      if (via === "relay") {
        const relayMessage = errData && typeof errData.message === "string" ? errData.message : null;
        return { ok: false, code: "RELAY_ERROR", status: response.status, via, message: relayMessage || `The Scrinus relay answered HTTP ${response.status} without a Groq response.` };
      }
      return { ok: false, code: "API_ERROR", status: response.status, via, message: `Groq transcription failed: HTTP ${response.status}` };
    };
    const attempt = async (url, via) => {
      const request = _GroqTranscriber.buildRequest(blob, key, url);
      let response;
      try {
        response = await doFetch(request.url, request.options);
      } catch (err) {
        return { ok: false, code: "NETWORK_ERROR", via, networkMessage: err && err.message || "network error" };
      }
      if (!response.ok) return parseError(response, via);
      let data = null;
      try {
        data = await response.json();
      } catch (e) {
        return { ok: false, code: "BAD_RESPONSE", via, message: "Groq returned an unreadable response." };
      }
      return { ok: true, text: (data && data.text || "").trim(), via };
    };
    if (forceRelay) {
      const relayed2 = await attempt(relayUrl, "relay");
      if (relayed2.code === "NETWORK_ERROR") {
        return { ok: false, code: "NETWORK_ERROR", via: "relay", message: `Could not reach the transcription service through the Scrinus relay (${relayed2.networkMessage}). Check the internet connection on this machine.` };
      }
      return relayed2;
    }
    const direct = await attempt(GROQ_TRANSCRIPTION_URL, "direct");
    if (direct.code !== "NETWORK_ERROR") return direct;
    if (!relayUrl) {
      return { ok: false, code: "NETWORK_ERROR", via: "direct", message: `Could not reach Groq (${direct.networkMessage}). Check the internet connection on this machine.` };
    }
    const relayed = await attempt(relayUrl, "relay");
    if (relayed.code === "NETWORK_ERROR") {
      return { ok: false, code: "NETWORK_ERROR", via: "relay", message: `Could not reach Groq directly or through the Scrinus relay (${relayed.networkMessage}). Check the internet connection on this machine.` };
    }
    return relayed;
  }
  /**
   * Start rolling-chunk capture on an existing microphone stream.
   * @param {MediaStream} stream
   * @returns {boolean} true if capture started
   */
  start(stream) {
    if (this.active) return true;
    if (typeof MediaRecorder === "undefined") {
      this.fail({
        ok: false,
        code: "UNSUPPORTED",
        message: "This browser does not support MediaRecorder, which Groq transcription needs to capture audio."
      });
      return false;
    }
    if (!stream) {
      this.fail({ ok: false, code: "NO_STREAM", message: "No microphone stream is available for Groq transcription." });
      return false;
    }
    this.stream = stream;
    this.active = true;
    this.failed = false;
    this.stopping = false;
    this.cycleRecorder();
    return true;
  }
  pickMimeType() {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
    for (const candidate of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(candidate)) return candidate;
      } catch (e) {
      }
    }
    return "";
  }
  cycleRecorder() {
    if (!this.active) return;
    const mimeType = this.pickMimeType();
    let recorder;
    try {
      recorder = mimeType ? new MediaRecorder(this.stream, { mimeType }) : new MediaRecorder(this.stream);
    } catch (err) {
      this.fail({ ok: false, code: "RECORDER_ERROR", message: `Could not start audio recording: ${err && err.message || err}` });
      return;
    }
    this.recorder = recorder;
    this.chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) this.chunks.push(event.data);
    };
    recorder.onstop = async () => {
      const wasStopping = this.stopping;
      this.stopping = false;
      const parts = this.chunks;
      this.chunks = [];
      if (this.active && !wasStopping) this.cycleRecorder();
      if (wasStopping || !parts.length) return;
      const blob = new Blob(parts, { type: recorder.mimeType || mimeType || "audio/webm" });
      if (blob.size < 1e3) return;
      const result = await this.transcribeChunk(blob);
      if (result.ok) {
        if (result.text && this.onFinalText) {
          try {
            this.onFinalText(result.text);
          } catch (e) {
            console.warn("[SCRINUS Groq] Transcript handler error:", e);
          }
        }
      } else if (result.code !== "EMPTY_CHUNK") {
        this.fail(result);
      }
    };
    try {
      recorder.start();
    } catch (err) {
      this.fail({ ok: false, code: "RECORDER_ERROR", message: `Could not start audio recording: ${err && err.message || err}` });
      return;
    }
    this.chunkTimer = setTimeout(() => {
      if (this.recorder && this.recorder.state !== "inactive") {
        try {
          this.recorder.stop();
        } catch (e) {
        }
      }
    }, this.chunkMs);
  }
  /** Fatal failure: stop the session and report exactly once. */
  fail(result) {
    if (this.failed) return;
    this.failed = true;
    this.stop();
    if (this.onError) {
      try {
        this.onError(result);
      } catch (e) {
        console.warn("[SCRINUS Groq] Error handler error:", e);
      }
    }
  }
  /** Stop capture. The in-flight partial chunk is discarded, not transcribed. */
  stop() {
    this.active = false;
    if (this.chunkTimer) {
      clearTimeout(this.chunkTimer);
      this.chunkTimer = null;
    }
    if (this.recorder && this.recorder.state !== "inactive") {
      this.stopping = true;
      try {
        this.recorder.stop();
      } catch (e) {
        this.stopping = false;
      }
    }
    this.recorder = null;
    this.stream = null;
  }
};

// src/features/remote/meetingSettings.js
var PUBLIC_URL_KEY = "scrinus.meetings.publicUrl";
var TURN_URL_KEY = "scrinus.turn.url";
var TURN_USERNAME_KEY = "scrinus.turn.username";
var TURN_CREDENTIAL_KEY = "scrinus.turn.credential";
function read(key) {
  try {
    let value = localStorage.getItem(key);
    if ((value === null || value === void 0 || value === "") && key.indexOf("scrinus.") === 0) {
      value = localStorage.getItem("keryx." + key.slice("scrinus.".length));
    }
    return (value || "").trim();
  } catch (e) {
    return "";
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, (value || "").trim());
  } catch (e) {
  }
}
function normaliseBaseUrl(url) {
  return (url || "").trim().replace(/\/+$/, "");
}
var MeetingSettings = class {
  /** @returns {string} the public meetings server base URL ('' = unset) */
  static getPublicUrl() {
    return normaliseBaseUrl(read(PUBLIC_URL_KEY));
  }
  static setPublicUrl(url) {
    write(PUBLIC_URL_KEY, normaliseBaseUrl(url));
  }
  static hasPublicUrl() {
    return this.getPublicUrl().length > 0;
  }
  /** @returns {{url: string, username: string, credential: string}} */
  static getTurn() {
    return {
      url: read(TURN_URL_KEY),
      username: read(TURN_USERNAME_KEY),
      credential: read(TURN_CREDENTIAL_KEY)
    };
  }
  static setTurn({ url, username, credential } = {}) {
    write(TURN_URL_KEY, url);
    write(TURN_USERNAME_KEY, username);
    write(TURN_CREDENTIAL_KEY, credential);
  }
  static hasTurn() {
    return this.getTurn().url.length > 0;
  }
};

export {
  TranscriptionSettings,
  GroqTranscriber,
  MeetingSettings
};

/**
 * SCRINUS Groq Whisper Transcription Provider
 *
 * Operator-selectable alternative to the browser's built-in speech
 * recognition. When the operator selects the "groq" transcription provider
 * in Settings, microphone audio is recorded locally with MediaRecorder and
 * sent in short rolling chunks (~5s) to Groq's Whisper API
 * (whisper-large-v3-turbo) using the operator's OWN Groq API key.
 *
 * Honesty rules for this module:
 * - No key saved -> transcription refuses cleanly (code NO_KEY) and never
 *   calls the network. The speech engine surfaces the notice to the operator.
 * - API / network failure -> a typed error result; the caller decides the
 *   fallback. This module NEVER invents a transcript.
 * - Only final transcript text is emitted (Groq returns complete segments,
 *   there is no interim stream).
 *
 * This module is intentionally dependency-free (no store/eventBus imports)
 * so it can be unit-tested in Node with fetch/MediaRecorder stubbed.
 */

export const GROQ_TRANSCRIPTION_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
export const GROQ_RELAY_PATH = '/api/v1/ai/transcribe';
export const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
export const GROQ_CHUNK_MS = 5000;

// Whisper priming prompt (2026-12-06): primes the decoder with sermon /
// Bible vocabulary and the reference style the scripture parser expects
// ("Psalm 114 verse 4"), so book names and references are spelled as
// references instead of drifting ("some 114"). Kept brief — Whisper's
// prompt window is small; this runs ~55 tokens.
export const GROQ_WHISPER_PROMPT = 'A church sermon. The preacher calls Bible references like Psalm 114 verse 4, Romans chapter 8 verse 28, Genesis 1 verse 1, John 3 verse 16, and reads verses aloud. Bible books include Genesis, Exodus, Psalms, Proverbs, Isaiah, Jeremiah, Matthew, Mark, Luke, John, Acts, Romans, Corinthians, Galatians, Ephesians, Philippians, Hebrews, Revelation.';

const PROVIDER_KEY = 'scrinus.transcription.provider';
const LEGACY_PROVIDER_KEY = 'keryx.transcription.provider';
const API_KEY_KEY = 'scrinus.groq.apiKey';
const LEGACY_API_KEY_KEY = 'keryx.groq.apiKey';
const ASSEMBLYAI_API_KEY_KEY = 'scrinus.assemblyai.apiKey';
const LEGACY_ASSEMBLYAI_API_KEY_KEY = 'keryx.assemblyai.apiKey';

const KNOWN_PROVIDERS = ['browser', 'groq', 'assemblyai'];

/**
 * Transcription provider + provider key settings, persisted in
 * localStorage alongside the other AI settings (mirrors the GeminiClient
 * key pattern: `scrinus.gemini.apiKey` / `scrinus.gemini.model`). Each
 * cloud provider's key lives under its own `scrinus.<provider>.apiKey`
 * key, in this browser only — never on the Scrinus server.
 */
export class TranscriptionSettings {
  /** @returns {'browser'|'groq'|'assemblyai'} the selected provider ('browser' is the default) */
  static getProvider() {
    try {
      const stored = localStorage.getItem(PROVIDER_KEY) || localStorage.getItem(LEGACY_PROVIDER_KEY);
      return KNOWN_PROVIDERS.includes(stored) ? stored : 'browser';
    } catch (e) {
      return 'browser';
    }
  }

  static setProvider(provider) {
    try {
      localStorage.setItem(PROVIDER_KEY, KNOWN_PROVIDERS.includes(provider) ? provider : 'browser');
    } catch (e) { /* storage unavailable: provider stays at the default */ }
  }

  static getApiKey() {
    try {
      return (localStorage.getItem(API_KEY_KEY) || localStorage.getItem(LEGACY_API_KEY_KEY) || '').trim();
    } catch (e) {
      return '';
    }
  }

  static setApiKey(key) {
    try {
      localStorage.setItem(API_KEY_KEY, (key || '').trim());
    } catch (e) { /* storage unavailable */ }
  }

  static hasApiKey() {
    return this.getApiKey().length > 10;
  }

  static getAssemblyAiApiKey() {
    try {
      return (localStorage.getItem(ASSEMBLYAI_API_KEY_KEY) || localStorage.getItem(LEGACY_ASSEMBLYAI_API_KEY_KEY) || '').trim();
    } catch (e) {
      return '';
    }
  }

  static setAssemblyAiApiKey(key) {
    try {
      localStorage.setItem(ASSEMBLYAI_API_KEY_KEY, (key || '').trim());
    } catch (e) { /* storage unavailable */ }
  }

  static hasAssemblyAiApiKey() {
    return this.getAssemblyAiApiKey().length > 10;
  }
}

function filenameForBlob(blob) {
  const type = (blob && blob.type) || '';
  if (type.includes('mp4')) return 'sermon-chunk.mp4';
  if (type.includes('ogg')) return 'sermon-chunk.ogg';
  if (type.includes('wav')) return 'sermon-chunk.wav';
  if (type.includes('mpeg')) return 'sermon-chunk.mp3';
  return 'sermon-chunk.webm';
}

export class GroqTranscriber {
  /**
   * @param {object} options
   * @param {string} options.apiKey operator's Groq API key
   * @param {(text: string) => void} [options.onFinalText] called with each final transcript segment
   * @param {(result: object) => void} [options.onError] called once when the session fails fatally
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {number} [options.chunkMs] rolling chunk length (default 5000)
   */
  constructor(options = {}) {
    this.apiKey = (options.apiKey || '').trim();
    this.onFinalText = options.onFinalText || null;
    this.onError = options.onError || null;
    this.fetchImpl = options.fetchImpl || null;
    this.chunkMs = options.chunkMs || GROQ_CHUNK_MS;
    // Relay routing: base URL of the Scrinus server ('' = same origin),
    // resolved by the caller from the app's existing server-URL
    // configuration. Once a direct call fails at network level and the
    // relay carries a chunk, the session stays on the relay
    // (this.useRelay) and onRelayActive fires exactly once so the UI
    // can say so calmly.
    this.relayBaseUrl = (options.relayBaseUrl || '').replace(/\/+$/, '');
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
    const result = await GroqTranscriber.transcribeBlob(blob, this.apiKey, this.fetchImpl || undefined, {
      relayUrl: this.relayUrl(),
      forceRelay: this.useRelay
    });
    if (result.via === 'relay' && result.code !== 'NETWORK_ERROR') {
      if (!this.useRelay) {
        this.useRelay = true;
        if (!this._relayNoticeFired) {
          this._relayNoticeFired = true;
          if (this.onRelayActive) {
            try { this.onRelayActive(result); } catch (e) { console.warn('[SCRINUS Groq] Relay notice handler error:', e); }
          }
        }
      }
    }
    return result;
  }

  /** Build the multipart form body for one audio chunk. */
  static buildFormData(blob) {
    const form = new FormData();
    form.append('file', blob, filenameForBlob(blob));
    form.append('model', GROQ_WHISPER_MODEL);
    form.append('response_format', 'json');
    // Transcription quality settings (2026-12-06): temperature 0 for
    // deterministic decoding; language pinned to English — the pulpit
    // language of the product's churches — instead of auto-detection
    // spending chunks on music/silence; and the sermon/Bible priming
    // prompt above. The Scrinus relay forwards the form untouched, so
    // these fields ride along on both the direct and relay paths.
    form.append('temperature', '0');
    form.append('language', 'en');
    form.append('prompt', GROQ_WHISPER_PROMPT);
    return form;
  }

  /** Build the exact fetch arguments for one transcription request. */
  static buildRequest(blob, apiKey, urlOverride) {
    return {
      url: urlOverride || GROQ_TRANSCRIPTION_URL,
      options: {
        method: 'POST',
        headers: { Authorization: `Bearer ${(apiKey || '').trim()}` },
        body: GroqTranscriber.buildFormData(blob)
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
   * @returns {Promise<{ok:true, text:string, via:string} | {ok:false, code:string, message:string, diagnostic?:string, status?:number, via?:string}>} — on failure `message` is the stable internal code only; upstream detail lives in `diagnostic` (Admin diagnostics only, E1).
   * Never throws for expected failures and never fabricates text.
   */
  static async transcribeBlob(blob, apiKey, fetchImpl, route) {
    const key = (apiKey || '').trim();
    if (!key) {
      return {
        ok: false,
        code: 'NO_KEY',
        message: 'NO_KEY',
        diagnostic: 'Groq transcription: no API key is saved, so no network call was made.'
      };
    }
    if (!blob || !blob.size) {
      return { ok: false, code: 'EMPTY_CHUNK', message: 'EMPTY_CHUNK', diagnostic: 'Groq transcription: empty audio chunk.' };
    }

    const doFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!doFetch) {
      return { ok: false, code: 'NO_FETCH', message: 'NO_FETCH', diagnostic: 'Groq transcription: no network fetch implementation is available in this browser.' };
    }

    const relayUrl = route && route.relayUrl ? route.relayUrl : null;
    const forceRelay = !!(route && route.forceRelay && relayUrl);

    const parseError = async (response, via) => {
      let errData = null;
      try { errData = await response.json(); } catch (e) { /* not JSON */ }
      const groqMessage = errData && errData.error && typeof errData.error === 'object' ? errData.error.message : null;
      if (groqMessage) {
        // The upstream provider's own error text (e.g. a rejected key)
        // is ADMIN-ONLY detail (E1): it travels in `diagnostic`, never
        // in the user-path `message`, which carries the stable code.
        return { ok: false, code: 'API_ERROR', status: response.status, via, message: 'API_ERROR', diagnostic: `Groq upstream error via ${via} (HTTP ${response.status}): ${groqMessage}` };
      }
      if (via === 'relay') {
        const relayMessage = errData && typeof errData.message === 'string' ? errData.message : null;
        const relayCode = errData && typeof errData.error === 'string' ? errData.error : null;
        // The relay's renamed neutral codes (missing_transcription_key)
        // are recognised here and kept in the diagnostic only.
        return { ok: false, code: 'RELAY_ERROR', status: response.status, via, message: 'RELAY_ERROR', diagnostic: `Scrinus relay error (HTTP ${response.status})${relayCode ? ` [${relayCode}]` : ''}: ${relayMessage || 'relay answered without an upstream response.'}` };
      }
      return { ok: false, code: 'API_ERROR', status: response.status, via, message: 'API_ERROR', diagnostic: `Groq upstream error via ${via}: HTTP ${response.status} with no error message.` };
    };

    const attempt = async (url, via) => {
      const request = GroqTranscriber.buildRequest(blob, key, url);
      let response;
      try {
        response = await doFetch(request.url, request.options);
      } catch (err) {
        return { ok: false, code: 'NETWORK_ERROR', via, networkMessage: (err && err.message) || 'network error' };
      }
      if (!response.ok) return parseError(response, via);
      let data = null;
      try {
        data = await response.json();
      } catch (e) {
        return { ok: false, code: 'BAD_RESPONSE', via, message: 'BAD_RESPONSE', diagnostic: `Groq returned an unreadable response via ${via}.` };
      }
      return { ok: true, text: ((data && data.text) || '').trim(), via };
    };

    if (forceRelay) {
      const relayed = await attempt(relayUrl, 'relay');
      if (relayed.code === 'NETWORK_ERROR') {
        return { ok: false, code: 'NETWORK_ERROR', via: 'relay', message: 'NETWORK_ERROR', diagnostic: `Groq transcription: could not reach the service through the Scrinus relay (${relayed.networkMessage}).` };
      }
      return relayed;
    }

    const direct = await attempt(GROQ_TRANSCRIPTION_URL, 'direct');
    if (direct.code !== 'NETWORK_ERROR') return direct;
    if (!relayUrl) {
      return { ok: false, code: 'NETWORK_ERROR', via: 'direct', message: 'NETWORK_ERROR', diagnostic: `Groq transcription: could not reach Groq directly (${direct.networkMessage}) and no relay URL is configured.` };
    }
    const relayed = await attempt(relayUrl, 'relay');
    if (relayed.code === 'NETWORK_ERROR') {
      return { ok: false, code: 'NETWORK_ERROR', via: 'relay', message: 'NETWORK_ERROR', diagnostic: `Groq transcription: could not reach Groq directly or through the Scrinus relay (${relayed.networkMessage}).` };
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
    if (typeof MediaRecorder === 'undefined') {
      this.fail({
        ok: false,
        code: 'UNSUPPORTED',
        message: 'UNSUPPORTED',
        diagnostic: 'Groq transcription: this browser does not support MediaRecorder, which audio capture needs.'
      });
      return false;
    }
    if (!stream) {
      this.fail({ ok: false, code: 'NO_STREAM', message: 'NO_STREAM', diagnostic: 'Groq transcription: no microphone stream is available.' });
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
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
    for (const candidate of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(candidate)) return candidate;
      } catch (e) { /* try the next candidate */ }
    }
    return '';
  }

  cycleRecorder() {
    if (!this.active) return;
    const mimeType = this.pickMimeType();
    let recorder;
    try {
      recorder = mimeType ? new MediaRecorder(this.stream, { mimeType }) : new MediaRecorder(this.stream);
    } catch (err) {
      this.fail({ ok: false, code: 'RECORDER_ERROR', message: 'RECORDER_ERROR', diagnostic: `Groq transcription: could not start audio recording: ${(err && err.message) || err}` });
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
      // Restart capture FIRST so the next chunk records while this one uploads.
      if (this.active && !wasStopping) this.cycleRecorder();
      if (wasStopping || !parts.length) return;

      const blob = new Blob(parts, { type: recorder.mimeType || mimeType || 'audio/webm' });
      if (blob.size < 1000) return; // header-only / silent sliver: nothing worth sending

      const result = await this.transcribeChunk(blob);
      if (result.ok) {
        if (result.text && this.onFinalText) {
          try { this.onFinalText(result.text); } catch (e) { console.warn('[SCRINUS Groq] Transcript handler error:', e); }
        }
      } else if (result.code !== 'EMPTY_CHUNK') {
        this.fail(result);
      }
    };

    try {
      recorder.start();
    } catch (err) {
      this.fail({ ok: false, code: 'RECORDER_ERROR', message: 'RECORDER_ERROR', diagnostic: `Groq transcription: could not start audio recording: ${(err && err.message) || err}` });
      return;
    }

    this.chunkTimer = setTimeout(() => {
      if (this.recorder && this.recorder.state !== 'inactive') {
        try { this.recorder.stop(); } catch (e) { /* already stopped */ }
      }
    }, this.chunkMs);
  }

  /** Fatal failure: stop the session and report exactly once. */
  fail(result) {
    if (this.failed) return;
    this.failed = true;
    this.stop();
    if (this.onError) {
      try { this.onError(result); } catch (e) { console.warn('[SCRINUS Groq] Error handler error:', e); }
    }
  }

  /** Stop capture. The in-flight partial chunk is discarded, not transcribed. */
  stop() {
    this.active = false;
    if (this.chunkTimer) {
      clearTimeout(this.chunkTimer);
      this.chunkTimer = null;
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.stopping = true;
      try { this.recorder.stop(); } catch (e) { this.stopping = false; }
    }
    this.recorder = null;
    this.stream = null;
  }
}

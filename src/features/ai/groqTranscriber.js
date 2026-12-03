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
export const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
export const GROQ_CHUNK_MS = 5000;

const PROVIDER_KEY = 'scrinus.transcription.provider';
const LEGACY_PROVIDER_KEY = 'keryx.transcription.provider';
const API_KEY_KEY = 'scrinus.groq.apiKey';
const LEGACY_API_KEY_KEY = 'keryx.groq.apiKey';

/**
 * Transcription provider + Groq key settings, persisted in localStorage
 * alongside the other AI settings (mirrors the GeminiClient key pattern:
 * `scrinus.gemini.apiKey` / `scrinus.gemini.model`).
 */
export class TranscriptionSettings {
  /** @returns {'browser'|'groq'} the selected provider ('browser' is the default) */
  static getProvider() {
    try {
      return (localStorage.getItem(PROVIDER_KEY) || localStorage.getItem(LEGACY_PROVIDER_KEY)) === 'groq' ? 'groq' : 'browser';
    } catch (e) {
      return 'browser';
    }
  }

  static setProvider(provider) {
    try {
      localStorage.setItem(PROVIDER_KEY, provider === 'groq' ? 'groq' : 'browser');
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
    this.active = false;
    this.failed = false;
    this.stopping = false;
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
    this.chunkTimer = null;
  }

  /** Build the multipart form body for one audio chunk. */
  static buildFormData(blob) {
    const form = new FormData();
    form.append('file', blob, filenameForBlob(blob));
    form.append('model', GROQ_WHISPER_MODEL);
    form.append('response_format', 'json');
    return form;
  }

  /** Build the exact fetch arguments for one transcription request. */
  static buildRequest(blob, apiKey) {
    return {
      url: GROQ_TRANSCRIPTION_URL,
      options: {
        method: 'POST',
        headers: { Authorization: `Bearer ${(apiKey || '').trim()}` },
        body: GroqTranscriber.buildFormData(blob)
      }
    };
  }

  /**
   * Transcribe one audio chunk.
   * @returns {Promise<{ok:true, text:string} | {ok:false, code:string, message:string, status?:number}>}
   * Never throws for expected failures and never fabricates text.
   */
  static async transcribeBlob(blob, apiKey, fetchImpl) {
    const key = (apiKey || '').trim();
    if (!key) {
      return {
        ok: false,
        code: 'NO_KEY',
        message: 'No Groq API key is saved. Add your free Groq API key in Settings → AI & Intelligence to use Groq transcription.'
      };
    }
    if (!blob || !blob.size) {
      return { ok: false, code: 'EMPTY_CHUNK', message: 'Empty audio chunk.' };
    }

    const doFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!doFetch) {
      return { ok: false, code: 'NO_FETCH', message: 'No network fetch implementation is available in this browser.' };
    }

    const { url, options } = GroqTranscriber.buildRequest(blob, key);
    let response;
    try {
      response = await doFetch(url, options);
    } catch (err) {
      return {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `Could not reach Groq (${(err && err.message) || 'network error'}). Check the internet connection on this machine.`
      };
    }

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errData = await response.json();
        if (errData && errData.error && errData.error.message) detail = errData.error.message;
      } catch (e) { /* keep the HTTP status as the detail */ }
      return {
        ok: false,
        code: 'API_ERROR',
        status: response.status,
        message: `Groq transcription failed: ${detail}`
      };
    }

    let data = null;
    try {
      data = await response.json();
    } catch (e) {
      return { ok: false, code: 'BAD_RESPONSE', message: 'Groq returned an unreadable response.' };
    }
    return { ok: true, text: ((data && data.text) || '').trim() };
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
        message: 'This browser does not support MediaRecorder, which Groq transcription needs to capture audio.'
      });
      return false;
    }
    if (!stream) {
      this.fail({ ok: false, code: 'NO_STREAM', message: 'No microphone stream is available for Groq transcription.' });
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
      this.fail({ ok: false, code: 'RECORDER_ERROR', message: `Could not start audio recording: ${(err && err.message) || err}` });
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

      const result = await GroqTranscriber.transcribeBlob(blob, this.apiKey, this.fetchImpl || undefined);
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
      this.fail({ ok: false, code: 'RECORDER_ERROR', message: `Could not start audio recording: ${(err && err.message) || err}` });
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

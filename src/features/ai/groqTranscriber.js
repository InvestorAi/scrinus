/**
 * SCRINUS Cloud Transcription (chunked) — platform service client.
 *
 * One of the two cloud listening engines. Microphone audio is recorded
 * locally with MediaRecorder and sent in short rolling chunks (~5s) to
 * the Scrinus server's transcription relay, which forwards them to the
 * platform's transcription provider with the PLATFORM's key.
 *
 * Platform keys (owner directive, 2026-12-06): provider keys live ONLY
 * in the Super Admin console, stored server-side. This browser never
 * holds, reads or sends a provider key — the relay call carries the
 * church account SESSION (Bearer token, supplied by the caller via
 * `getAuthToken`), and the server supplies the key upstream. There is
 * no direct-to-provider path from the app anymore.
 *
 * Honesty rules for this module:
 * - No account session -> transcription refuses cleanly (code
 *   NO_SESSION) and never calls the network. The speech engine
 *   surfaces the notice to the operator and falls back.
 * - API / network failure -> a typed error result; the caller decides
 *   the fallback. This module NEVER invents a transcript.
 * - Only final transcript text is emitted (the provider returns
 *   complete segments, there is no interim stream).
 *
 * This module is intentionally dependency-free (no store/eventBus
 * imports) so it can be unit-tested in Node with fetch/MediaRecorder
 * stubbed.
 */

export const TRANSCRIBE_RELAY_PATH = '/api/v1/ai/transcribe';
export const WHISPER_MODEL = 'whisper-large-v3-turbo';
export const TRANSCRIBE_CHUNK_MS = 5000;

// Whisper priming prompt (2026-12-06): primes the decoder with sermon /
// Bible vocabulary and the reference style the scripture parser expects
// ("Psalm 114 verse 4"), so book names and references are spelled as
// references instead of drifting ("some 114"). Kept brief — Whisper's
// prompt window is small; this runs ~55 tokens.
export const WHISPER_PROMPT = 'A church sermon. The preacher calls Bible references like Psalm 114 verse 4, Romans chapter 8 verse 28, Genesis 1 verse 1, John 3 verse 16, and reads verses aloud. Bible books include Genesis, Exodus, Psalms, Proverbs, Isaiah, Jeremiah, Matthew, Mark, Luke, John, Acts, Romans, Corinthians, Galatians, Ephesians, Philippians, Hebrews, Revelation.';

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
   * @param {() => string} [options.getAuthToken] returns the current church account session token ('' when signed out)
   * @param {string} [options.relayBaseUrl] base URL of the Scrinus server ('' = same origin)
   * @param {(text: string) => void} [options.onFinalText] called with each final transcript segment
   * @param {(result: object) => void} [options.onError] called once when the session fails fatally
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {number} [options.chunkMs] rolling chunk length (default 5000)
   */
  constructor(options = {}) {
    this.getAuthToken = typeof options.getAuthToken === 'function' ? options.getAuthToken : () => '';
    this.relayBaseUrl = (options.relayBaseUrl || '').replace(/\/+$/, '');
    this.onFinalText = options.onFinalText || null;
    this.onError = options.onError || null;
    this.fetchImpl = options.fetchImpl || null;
    this.chunkMs = options.chunkMs || TRANSCRIBE_CHUNK_MS;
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
    return `${this.relayBaseUrl}${TRANSCRIBE_RELAY_PATH}`;
  }

  /** Transcribe one chunk through the platform relay. */
  async transcribeChunk(blob) {
    let authToken = '';
    try { authToken = (this.getAuthToken() || '').trim(); } catch (e) { authToken = ''; }
    return GroqTranscriber.transcribeBlob(blob, {
      relayUrl: this.relayUrl(),
      authToken,
      fetchImpl: this.fetchImpl || undefined
    });
  }

  /** Build the multipart form body for one audio chunk. */
  static buildFormData(blob) {
    const form = new FormData();
    form.append('file', blob, filenameForBlob(blob));
    form.append('model', WHISPER_MODEL);
    form.append('response_format', 'json');
    // Transcription quality settings (2026-12-06): temperature 0 for
    // deterministic decoding; language pinned to English — the pulpit
    // language of the product's churches — instead of auto-detection
    // spending chunks on music/silence; and the sermon/Bible priming
    // prompt above. The Scrinus relay forwards the form untouched, so
    // these fields ride along to the provider.
    form.append('temperature', '0');
    form.append('language', 'en');
    form.append('prompt', WHISPER_PROMPT);
    return form;
  }

  /** Build the exact fetch arguments for one relay transcription request. */
  static buildRequest(blob, authToken, relayUrl) {
    return {
      url: relayUrl,
      options: {
        method: 'POST',
        headers: { Authorization: `Bearer ${(authToken || '').trim()}` },
        body: GroqTranscriber.buildFormData(blob)
      }
    };
  }

  /**
   * Transcribe one audio chunk through the Scrinus relay. The only
   * credential on the call is the church account session; the server
   * supplies the platform's provider key upstream.
   *
   * @param {object} route { relayUrl: string, authToken: string, fetchImpl?: Function }
   * @returns {Promise<{ok:true, text:string} | {ok:false, code:string, message:string, diagnostic?:string, status?:number}>} — on failure `message` is the stable internal code only; upstream detail lives in `diagnostic` (internal diagnostics channel).
   * Never throws for expected failures and never fabricates text.
   */
  static async transcribeBlob(blob, route = {}) {
    const authToken = (route.authToken || '').trim();
    if (!authToken) {
      return {
        ok: false,
        code: 'NO_SESSION',
        message: 'NO_SESSION',
        diagnostic: 'Cloud transcription: no church account session is available, so no network call was made.'
      };
    }
    if (!blob || !blob.size) {
      return { ok: false, code: 'EMPTY_CHUNK', message: 'EMPTY_CHUNK', diagnostic: 'Cloud transcription: empty audio chunk.' };
    }
    const doFetch = route.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!doFetch) {
      return { ok: false, code: 'NO_FETCH', message: 'NO_FETCH', diagnostic: 'Cloud transcription: no network fetch implementation is available in this browser.' };
    }
    if (!route.relayUrl) {
      return { ok: false, code: 'NO_RELAY', message: 'NO_RELAY', diagnostic: 'Cloud transcription: no Scrinus server address is configured for the relay.' };
    }

    const request = GroqTranscriber.buildRequest(blob, authToken, route.relayUrl);
    let response;
    try {
      response = await doFetch(request.url, request.options);
    } catch (err) {
      return { ok: false, code: 'NETWORK_ERROR', message: 'NETWORK_ERROR', diagnostic: `Cloud transcription: could not reach the Scrinus server (${(err && err.message) || 'network error'}).` };
    }

    let data = null;
    try { data = await response.json(); } catch (e) { /* not JSON */ }

    if (!response.ok) {
      // The relay answers with its own neutral codes (a string `error`,
      // e.g. missing_transcription_key / authentication_required);
      // provider rejections pass through with the provider's error
      // object. Either way the detail is internal-only: `message`
      // carries the stable code, the rest lives in `diagnostic`.
      const relayCode = data && typeof data.error === 'string' ? data.error : null;
      if (relayCode) {
        return { ok: false, code: 'RELAY_ERROR', status: response.status, message: 'RELAY_ERROR', diagnostic: `Scrinus relay error (HTTP ${response.status}) [${relayCode}]${data && typeof data.message === 'string' ? `: ${data.message}` : ''}` };
      }
      const upstreamMessage = data && data.error && typeof data.error === 'object' ? data.error.message : null;
      return { ok: false, code: 'API_ERROR', status: response.status, message: 'API_ERROR', diagnostic: `Transcription provider error (HTTP ${response.status})${upstreamMessage ? `: ${upstreamMessage}` : ' with no error message.'}` };
    }

    if (!data) {
      return { ok: false, code: 'BAD_RESPONSE', message: 'BAD_RESPONSE', diagnostic: 'Cloud transcription: the relay returned an unreadable response.' };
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
        message: 'UNSUPPORTED',
        diagnostic: 'Cloud transcription: this browser does not support MediaRecorder, which audio capture needs.'
      });
      return false;
    }
    if (!stream) {
      this.fail({ ok: false, code: 'NO_STREAM', message: 'NO_STREAM', diagnostic: 'Cloud transcription: no microphone stream is available.' });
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
      this.fail({ ok: false, code: 'RECORDER_ERROR', message: 'RECORDER_ERROR', diagnostic: `Cloud transcription: could not start audio recording: ${(err && err.message) || err}` });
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
          try { this.onFinalText(result.text); } catch (e) { console.warn('[SCRINUS Transcription] Transcript handler error:', e); }
        }
      } else if (result.code !== 'EMPTY_CHUNK') {
        this.fail(result);
      }
    };

    try {
      recorder.start();
    } catch (err) {
      this.fail({ ok: false, code: 'RECORDER_ERROR', message: 'RECORDER_ERROR', diagnostic: `Cloud transcription: could not start audio recording: ${(err && err.message) || err}` });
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
      try { this.onError(result); } catch (e) { console.warn('[SCRINUS Transcription] Error handler error:', e); }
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

// Backwards-compatible export names for the module's constants (the
// class name is an internal identifier; the listening path no longer
// exposes any provider settings or keys).
export const GROQ_RELAY_PATH = TRANSCRIBE_RELAY_PATH;
export const GROQ_WHISPER_MODEL = WHISPER_MODEL;
export const GROQ_WHISPER_PROMPT = WHISPER_PROMPT;
export const GROQ_CHUNK_MS = TRANSCRIBE_CHUNK_MS;

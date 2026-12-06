/**
 * SCRINUS Streaming Transcription — platform service client.
 *
 * The second cloud listening engine: microphone audio streams live to
 * the platform's streaming transcription provider over a WebSocket,
 * gated by a short-lived token minted by the Scrinus server's relay.
 *
 * Platform keys (owner directive, 2026-12-06): provider keys live ONLY
 * in the Super Admin console, stored server-side. This browser never
 * holds, reads or sends a provider key — the token mint carries the
 * church account SESSION (Bearer token, supplied by the caller via
 * `getAuthToken`), and the server mints the streaming token with the
 * platform's key. No key ever reaches the WebSocket.
 *
 * Transport (streaming v3):
 * 1. POST {relayBaseUrl}/api/v1/ai/assemblyai/token with the church
 *    account session in the Authorization header → { token }.
 * 2. WebSocket wss://streaming.assemblyai.com/v3/ws?token=<token> with
 *    sample_rate=16000, the realtime speech model, and a
 *    keyterms_prompt carrying Bible book names + reference style so
 *    "Psalm" is recognised as "Psalm".
 * 3. Microphone audio is converted to 16 kHz PCM (WebAudio) and streamed
 *    as binary frames. "Turn" events with end_of_turn=true are FINAL
 *    transcripts and enter through onFinalText — the exact same
 *    ingestion path as the chunked engine's finals and browser finals.
 *
 * Honesty rules for this module (mirroring the chunked engine):
 * - No account session -> refuses cleanly (code NO_SESSION), no
 *   network call.
 * - Token / network / stream failure -> a typed error result; the
 *   caller decides the fallback. This module NEVER invents a transcript.
 * - Only final (end-of-turn) transcript text is emitted.
 *
 * Dependency-free (no store/eventBus imports) so it can be unit-tested
 * in Node with fetch/WebSocket/AudioContext stubbed.
 */

export const ASSEMBLYAI_TOKEN_PATH = '/api/v1/ai/assemblyai/token';
export const ASSEMBLYAI_WS_BASE_URL = 'wss://streaming.assemblyai.com/v3/ws';
export const ASSEMBLYAI_STREAMING_MODEL = 'assemblyai-stt-3-7-realtime';
export const ASSEMBLYAI_SAMPLE_RATE = 16000;
// Temporary-token validity requested at mint time (seconds). The token
// only gates the WebSocket handshake; if the socket drops, the session
// re-mints a fresh token before reconnecting (see _handleUnexpectedClose).
export const ASSEMBLYAI_TOKEN_TTL_SECONDS = 3600;

// Bible vocabulary for the streaming provider's keyterms_prompt: book names plus
// reference-style words, so spoken references are spelled as references
// ("Psalm 114 verse 4") instead of drifting into sound-alike words.
export const ASSEMBLYAI_KEYTERMS = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua',
  'Judges', 'Ruth', 'Samuel', 'Kings', 'Chronicles', 'Ezra', 'Nehemiah',
  'Esther', 'Job', 'Psalm', 'Psalms', 'Proverbs', 'Ecclesiastes', 'Isaiah',
  'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos',
  'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai',
  'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts',
  'Romans', 'Corinthians', 'Galatians', 'Ephesians', 'Philippians',
  'Colossians', 'Thessalonians', 'Timothy', 'Titus', 'Philemon', 'Hebrews',
  'James', 'Peter', 'Jude', 'Revelation',
  'verse', 'chapter', 'scripture'
];

export class AssemblyAITranscriber {
  /**
   * @param {object} options
   * @param {() => string} [options.getAuthToken] returns the current church account session token ('' when signed out)
   * @param {string} [options.relayBaseUrl] base URL of the Scrinus server ('' = same origin)
   * @param {(text: string) => void} [options.onFinalText] called with each final transcript segment
   * @param {(result: object) => void} [options.onError] called once when the session fails fatally
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {Function} [options.webSocketImpl] WebSocket constructor (injectable for tests)
   * @param {Function} [options.audioContextImpl] AudioContext constructor (injectable for tests)
   */
  constructor(options = {}) {
    this.getAuthToken = typeof options.getAuthToken === 'function' ? options.getAuthToken : () => '';
    this.relayBaseUrl = (options.relayBaseUrl || '').replace(/\/+$/, '');
    this.onFinalText = options.onFinalText || null;
    this.onError = options.onError || null;
    this.fetchImpl = options.fetchImpl || null;
    this.webSocketImpl = options.webSocketImpl || null;
    this.audioContextImpl = options.audioContextImpl || null;
    this.active = false;
    this.failed = false;
    this.stopping = false;
    this.stream = null;
    this.socket = null;
    this.audioContext = null;
    this.audioSource = null;
    this.audioProcessor = null;
    this._reconnects = 0;
    this._reconnectTimer = null;
    this._openResolve = null;
  }

  /** Absolute URL of the Scrinus token relay for this session. */
  tokenUrl() {
    return `${this.relayBaseUrl}${ASSEMBLYAI_TOKEN_PATH}`;
  }

  /** Build the streaming WebSocket URL for a minted token. */
  static buildSocketUrl(token) {
    const params = new URLSearchParams({
      token,
      sample_rate: String(ASSEMBLYAI_SAMPLE_RATE),
      speech_model: ASSEMBLYAI_STREAMING_MODEL,
      encoding: 'pcm_s16le',
      keyterms_prompt: JSON.stringify(ASSEMBLYAI_KEYTERMS)
    });
    return `${ASSEMBLYAI_WS_BASE_URL}?${params.toString()}`;
  }

  /**
   * Mint a short-lived streaming token through the Scrinus relay. The
   * church account session rides in the Authorization header of THIS
   * request (Bearer); the relay mints with the platform's key and the
   * response carries only the token.
   * @returns {Promise<{ok:true, token:string} | {ok:false, code:string, message:string, diagnostic?:string, status?:number}>} — on failure `message` is the stable internal code only; upstream detail lives in `diagnostic` (internal diagnostics channel).
   */
  async mintToken() {
    let authToken = '';
    try { authToken = (this.getAuthToken() || '').trim(); } catch (e) { authToken = ''; }
    if (!authToken) {
      return {
        ok: false,
        code: 'NO_SESSION',
        message: 'NO_SESSION',
        diagnostic: 'Streaming transcription: no church account session is available, so no network call was made.'
      };
    }
    const doFetch = this.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!doFetch) {
      return { ok: false, code: 'NO_FETCH', message: 'NO_FETCH', diagnostic: 'Streaming transcription: no network fetch implementation is available in this browser.' };
    }
    let response;
    try {
      response = await doFetch(this.tokenUrl(), {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expires_in_seconds: ASSEMBLYAI_TOKEN_TTL_SECONDS })
      });
    } catch (err) {
      return { ok: false, code: 'NETWORK_ERROR', message: 'NETWORK_ERROR', diagnostic: `Streaming token mint: could not reach the Scrinus server (${(err && err.message) || 'network error'}).` };
    }
    let data = null;
    try { data = await response.json(); } catch (e) { /* not JSON */ }
    if (!response.ok) {
      // Upstream / relay detail is internal-only: the relay's neutral
      // code (missing_streaming_key, in data.error) and any upstream
      // message travel in `diagnostic`; `message` is the stable
      // internal code only.
      const upstreamDetail = data && typeof data.error === 'string' ? data.error
        : data && typeof data.message === 'string' ? data.message
        : null;
      const relayMessage = data && typeof data.message === 'string' ? data.message : null;
      return {
        ok: false,
        code: 'TOKEN_ERROR',
        status: response.status,
        message: 'TOKEN_ERROR',
        diagnostic: `Streaming token request failed (HTTP ${response.status})${upstreamDetail ? `: ${upstreamDetail}` : ''}${relayMessage && relayMessage !== upstreamDetail ? ` — ${relayMessage}` : ''}`
      };
    }
    const token = data && typeof data.token === 'string' ? data.token.trim() : '';
    if (!token) {
      return { ok: false, code: 'BAD_RESPONSE', message: 'BAD_RESPONSE', diagnostic: 'Streaming token mint: the Scrinus server answered the token request without a token.' };
    }
    return { ok: true, token };
  }

  _socketCtor() {
    if (this.webSocketImpl) return this.webSocketImpl;
    if (typeof WebSocket !== 'undefined') return WebSocket;
    if (typeof window !== 'undefined' && window.WebSocket) return window.WebSocket;
    return null;
  }

  _audioContextCtor() {
    if (this.audioContextImpl) return this.audioContextImpl;
    if (typeof AudioContext !== 'undefined') return AudioContext;
    if (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
      return window.AudioContext || window.webkitAudioContext;
    }
    return null;
  }

  /**
   * Start streaming on an existing microphone stream.
   * @param {MediaStream} stream
   * @returns {Promise<boolean>} true if the stream is live
   */
  async start(stream) {
    if (this.active) return true;
    if (!stream) {
      this.fail({ ok: false, code: 'NO_STREAM', message: 'NO_STREAM', diagnostic: 'Streaming transcription: no microphone stream is available.' });
      return false;
    }
    if (!this._socketCtor()) {
      this.fail({ ok: false, code: 'UNSUPPORTED', message: 'UNSUPPORTED', diagnostic: 'Streaming transcription: this browser does not support WebSocket, which streaming needs.' });
      return false;
    }
    if (!this._audioContextCtor()) {
      this.fail({ ok: false, code: 'UNSUPPORTED', message: 'UNSUPPORTED', diagnostic: 'Streaming transcription: this browser does not support WebAudio, which streaming needs to prepare the microphone audio.' });
      return false;
    }
    this.stream = stream;
    this.active = true;
    this.failed = false;
    this.stopping = false;
    this._reconnects = 0;
    const opened = await this._connect();
    return opened;
  }

  /** Mint a token and open the streaming socket. Resolves true on open. */
  async _connect() {
    const minted = await this.mintToken();
    if (!this.active) return false; // stopped while minting
    if (!minted.ok) {
      this.fail(minted);
      return false;
    }
    const SocketCtor = this._socketCtor();
    let socket;
    try {
      socket = new SocketCtor(AssemblyAITranscriber.buildSocketUrl(minted.token));
    } catch (err) {
      this.fail({ ok: false, code: 'WS_ERROR', message: 'WS_ERROR', diagnostic: `Streaming transcription stream: could not open the stream: ${(err && err.message) || err}` });
      return false;
    }
    this.socket = socket;
    if ('binaryType' in socket) {
      try { socket.binaryType = 'arraybuffer'; } catch (e) { /* stub sockets may not care */ }
    }

    const opened = new Promise((resolve) => {
      this._openResolve = resolve;
    });

    socket.onopen = () => {
      this._reconnects = 0;
      this._startAudioPump();
      if (this._openResolve) {
        const resolve = this._openResolve;
        this._openResolve = null;
        resolve(true);
      }
    };
    socket.onmessage = (event) => this._handleMessage(event);
    socket.onerror = () => {
      if (!this.active || this.stopping) return;
      // An error before open fails the start; an error mid-stream is
      // followed by onclose, which owns the reconnect/fail decision.
      if (this._openResolve) {
        this.fail({ ok: false, code: 'WS_ERROR', message: 'WS_ERROR', diagnostic: 'Streaming transcription stream: the stream reported an error before it opened.' });
      }
    };
    socket.onclose = () => {
      if (this._openResolve) {
        const resolve = this._openResolve;
        this._openResolve = null;
        resolve(false);
      }
      this._handleUnexpectedClose();
    };

    return opened;
  }

  _handleMessage(event) {
    let data = null;
    try { data = JSON.parse(typeof event.data === 'string' ? event.data : ''); } catch (e) { return; }
    if (!data || typeof data !== 'object') return;

    // Streaming v3: transcripts arrive as Turn events; only a completed
    // turn is a final. (The legacy realtime shape is accepted too, so a
    // FinalTranscript message can never be silently dropped.)
    let finalText = '';
    if (data.type === 'Turn' && data.end_of_turn === true) {
      finalText = (data.transcript || '').trim();
    } else if (data.message_type === 'FinalTranscript') {
      finalText = (data.text || '').trim();
    } else if (data.type === 'Termination') {
      this._handleUnexpectedClose();
      return;
    }
    if (finalText && this.onFinalText) {
      try { this.onFinalText(finalText); } catch (e) { console.warn('[SCRINUS Streaming] Transcript handler error:', e); }
    }
  }

  _handleUnexpectedClose() {
    if (!this.active || this.stopping || this.failed) return;
    this._teardownAudioPump();
    // The minted token may have expired or the network blinked: re-mint
    // and reconnect a few times before declaring the session dead.
    if (this._reconnects >= 3) {
      this.fail({ ok: false, code: 'STREAM_CLOSED', message: 'STREAM_CLOSED', diagnostic: 'Streaming transcription stream: the stream closed and reconnecting failed after 3 attempts.' });
      return;
    }
    this._reconnects += 1;
    if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (!this.active || this.stopping || this.failed) return;
      this._connect().then((opened) => {
        if (!opened && this.active && !this.failed) this._handleUnexpectedClose();
      });
    }, 1000);
  }

  /** Convert the mic stream to 16 kHz PCM frames and stream them. */
  _startAudioPump() {
    this._teardownAudioPump();
    const AudioCtor = this._audioContextCtor();
    if (!AudioCtor || !this.stream || !this.socket) return;
    let ctx;
    try {
      ctx = new AudioCtor();
    } catch (e) {
      return;
    }
    this.audioContext = ctx;
    if (typeof ctx.resume === 'function') {
      try { ctx.resume(); } catch (e) { /* already running */ }
    }
    try {
      const source = ctx.createMediaStreamSource(this.stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (event) => {
        if (!this.socket || this.socket.readyState !== 1) return;
        try {
          const input = event.inputBuffer.getChannelData(0);
          const pcm = AssemblyAITranscriber.floatTo16BitPCM(
            AssemblyAITranscriber.downsampleBuffer(input, ctx.sampleRate || 48000, ASSEMBLYAI_SAMPLE_RATE)
          );
          this.socket.send(pcm.buffer);
        } catch (e) { /* a dropped frame is better than a dead session */ }
      };
      source.connect(processor);
      if (ctx.destination) processor.connect(ctx.destination);
      this.audioSource = source;
      this.audioProcessor = processor;
    } catch (e) {
      console.warn('[SCRINUS Streaming] Audio pump notice:', e);
    }
  }

  _teardownAudioPump() {
    if (this.audioProcessor) {
      try { this.audioProcessor.disconnect(); } catch (e) { /* already gone */ }
      this.audioProcessor.onaudioprocess = null;
      this.audioProcessor = null;
    }
    if (this.audioSource) {
      try { this.audioSource.disconnect(); } catch (e) { /* already gone */ }
      this.audioSource = null;
    }
    if (this.audioContext) {
      try { this.audioContext.close(); } catch (e) { /* already closed */ }
      this.audioContext = null;
    }
  }

  /** Downsample a Float32 channel buffer to the target sample rate. */
  static downsampleBuffer(buffer, inputRate, outputRate) {
    if (!buffer || !buffer.length) return new Float32Array(0);
    if (inputRate === outputRate) return Float32Array.from(buffer);
    if (inputRate < outputRate) return Float32Array.from(buffer);
    const ratio = inputRate / outputRate;
    const outLength = Math.round(buffer.length / ratio);
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(Math.floor((i + 1) * ratio), buffer.length);
      let sum = 0;
      for (let j = start; j < end; j++) sum += buffer[j];
      out[i] = end > start ? sum / (end - start) : buffer[start] || 0;
    }
    return out;
  }

  /** Convert Float32 samples (-1..1) to 16-bit PCM samples. */
  static floatTo16BitPCM(float32) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i] || 0));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }

  /** Fatal failure: stop the session and report exactly once. */
  fail(result) {
    if (this.failed) return;
    this.failed = true;
    this.stop();
    if (this.onError) {
      try { this.onError(result); } catch (e) { console.warn('[SCRINUS Streaming] Error handler error:', e); }
    }
  }

  /** Stop streaming. Sends the provider's terminate message first. */
  stop() {
    this.active = false;
    this.stopping = true;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._openResolve) {
      const resolve = this._openResolve;
      this._openResolve = null;
      resolve(false);
    }
    this._teardownAudioPump();
    if (this.socket) {
      const socket = this.socket;
      this.socket = null;
      try {
        if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'Terminate' }));
      } catch (e) { /* already closing */ }
      try { socket.close(); } catch (e) { /* already closed */ }
    }
    this.stream = null;
  }
}

/**
 * SCRINUS Real-Time Speech Recognition & Dual-Pipe Audio Pipeline
 *
 * Transcription provider is operator-selectable (Settings → AI & Intelligence,
 * persisted via TranscriptionSettings):
 * - 'browser' (default): the browser's built-in Web Speech recognition.
 * - 'groq': GroqTranscriber records the microphone and sends rolling chunks
 *   to Groq Whisper with the operator's own key; its final transcripts enter
 *   through the same handleFinalTranscript pipeline as browser finals.
 * - 'assemblyai': AssemblyAITranscriber streams microphone PCM to
 *   AssemblyAI's realtime endpoint (token minted via the Scrinus relay
 *   with the operator's own key); its end-of-turn finals enter through
 *   the same handleFinalTranscript pipeline too.
 *
 * The audio SOURCE is separately selectable (Settings → Audio,
 * settings.audioSource): the microphone, or — in the Windows desktop
 * app only — this computer's sound (loopback capture via
 * core/desktopBridge.js), which the Groq/AssemblyAI paths consume
 * exactly like the mic stream. One source at a time (PRD v1 §5.2).
 *
 * Ultra-low-latency dual-lane architecture:
 * Lane A (Fast Brain, <=300ms P95): Interim/partial streaming, incremental parsing,
 * deterministic context resolution, micro-notes, and fanout event bus.
 * Lane B (Deep Brain, Asynchronous): Debounced background sermon synthesis & summary.
 */

import { aiStore } from '../../stores/aiStore.js';
import { appStore } from '../../stores/appStore.js';
import { GroqTranscriber, TranscriptionSettings } from './groqTranscriber.js';
import { AssemblyAITranscriber } from './assemblyAiTranscriber.js';
import { DesktopBridge } from '../../core/desktopBridge.js';
import { resolveAccountsBaseUrl } from '../accounts/accountsClient.js';
import { ScriptureDetector } from './scriptureDetector.js';
import { SongDetector } from './songDetector.js';
import { SermonIntelligence } from './sermonIntelligence.js';
import { MicroNoteEngine } from './microNoteEngine.js';
import { latencyTelemetry } from './latencyTelemetry.js';
import { eventBus } from '../../core/eventBus.js';
import { recordDiagnostic } from '../../core/diagnostics.js';

// Whisper filler hallucinations (2026-12-06): on silence, music or
// room echo, the transcription engine classically invents short
// courtesy phrases — the live symptom was a transcript (and therefore
// sermon notes) made of "Senior Pastor: thank you" over and over.
// The guard is deliberately conservative, with exactly this rule:
//   - a segment whose ENTIRE normalised text is one of the known
//     filler phrases below is a "filler segment";
//   - the FIRST filler segment in a row is always delivered untouched
//     (a single genuine "thank you" from the pulpit survives);
//   - a filler segment that arrives while the previous segment was
//     ALSO a filler segment (any of the phrases — the loop alternates
//     them) is suppressed: it never reaches the transcript store, the
//     scripture detector, or the Note Taker;
//   - any real (non-filler) segment resets the run.
const FILLER_PHRASES = new Set([
  'thank you',
  'thank you for watching',
  'thanks for watching',
  'thank you for watching this video',
  'thank you so much for watching',
  'thanks for watching this video',
  'please subscribe',
  'like and subscribe',
  'subscribe'
]);

export function normalizeFillerText(text) {
  return (text || '').toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
}

export class FillerRunGuard {
  constructor() {
    this.inRun = false;
  }

  /** True when `text` is a filler segment continuing a filler run. */
  isFillerRepeat(text) {
    const isFiller = FILLER_PHRASES.has(normalizeFillerText(text));
    if (!isFiller) {
      this.inRun = false;
      return false;
    }
    if (this.inRun) return true;
    this.inRun = true;
    return false;
  }

  reset() {
    this.inRun = false;
  }
}

class SpeechEngine {
  constructor() {
    this.recognition = null;
    this.audioContext = null;
    this.analyser = null;
    this.vuLevel = 0;
    this.deepLaneDebounceTimer = null;
    this.groq = null; // GroqTranscriber session while the Groq provider is live
    this.assemblyai = null; // AssemblyAITranscriber session while AssemblyAI is live
    this.micStream = null; // shared microphone stream (VU analyser + provider capture)
    this.usingGroq = false;
    this.usingAssemblyAi = false;
    this.lastInterimProcessed = '';
    this._prevFinalText = ''; // previous final segment, for the rolling detection window
    this._fillerGuard = new FillerRunGuard(); // Whisper filler-hallucination run guard
    this.initSpeechRecognition();
  }

  /**
   * Acquire the microphone, honouring the input device the operator picked
   * in Settings → Audio (stored in appStore settings). Falls back to the
   * default device if the saved one is gone.
   */
  async _getMicStream() {
    let deviceId = '';
    try { deviceId = appStore.getState().settings?.audioInputDeviceId || ''; } catch (e) {}
    if (deviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } } });
      } catch (e) { /* saved device unavailable — fall through to default */ }
    }
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }

  /** The operator's chosen listening source (Settings → Audio). */
  _selectedAudioSource() {
    try { return appStore.getState().settings?.audioSource || 'microphone'; } catch (e) { return 'microphone'; }
  }

  /**
   * Acquire the input stream for the chosen listening source
   * (PRD v1 §5.2 — one source at a time, by construction):
   * - 'microphone': the mic path above (the picked device, else the
   *   default).
   * - 'system': this computer's sound — the desktop app's loopback
   *   capture of everything the machine plays, fed to the SAME
   *   transcription ingestion as the mic. A sermon video played on
   *   this computer is then heard from its own clean audio instead
   *   of through a microphone across the room. Desktop only: when
   *   the capture is unavailable (web, or the shell refused), the
   *   operator is told plainly and the microphone is used instead —
   *   never a silent substitution.
   * Sets this._activeAudioSource to the source actually acquired.
   */
  async _getInputStream() {
    this._activeAudioSource = 'microphone';
    if (this._selectedAudioSource() !== 'system') {
      return this._getMicStream();
    }
    const stream = await DesktopBridge.getSystemSoundStream();
    if (stream) {
      this._activeAudioSource = 'system';
      return stream;
    }
    aiStore.setSessionNotice({
      kind: 'warning',
      text: DesktopBridge.isDesktop()
        ? 'This computer\u2019s sound could not be captured, so listening is using the microphone instead. Make sure sound is playing on this computer, then stop and restart listening.'
        : 'This computer\u2019s sound can only be captured in the Scrinus Windows app, so listening is using the microphone instead.'
    });
    eventBus.emit('toast:notify', {
      type: 'warning',
      title: 'Computer Sound Unavailable',
      message: DesktopBridge.isDesktop()
        ? 'System sound capture failed, so the microphone is being used instead.'
        : 'System sound needs the Scrinus Windows app; the microphone is being used instead.'
    });
    return this._getMicStream();
  }


  initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      try {
        this.recognition = new SpeechRecognition();
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.maxAlternatives = 1;
        this.recognition.lang = 'en-US';

        this.recognition.onresult = (event) => {
          this._errorStreak = 0;
          const asrEmitTime = performance.now();
          let interimText = '';

          for (let i = event.resultIndex; i < event.results.length; ++i) {
            const res = event.results[i];
            const transcript = res[0].transcript;
            if (res.isFinal) {
              const text = transcript.trim();
              const confidence = res[0].confidence || 0.96;
              if (text) {
                // Lane A: Critical Final Execution
                this.handleFinalTranscript(text, confidence, asrEmitTime);
              }
            } else {
              interimText += transcript;
            }
          }

          if (interimText.trim()) {
            // Lane A: Realtime Interim Streaming (<300ms)
            this.handleInterimTranscript(interimText.trim(), asrEmitTime);
          }
        };

        // Auto-restart recognition continuously when silence/pause occurs
        this.recognition.onend = () => {
          if (aiStore.isListening) {
            try {
              this.recognition.start();
            } catch (e) {}
          }
        };

        this.recognition.onerror = (err) => {
          if (err.error !== 'no-speech') {
            console.warn('[SCRINUS Speech] Web Speech notice:', err.error);
          }
          if (!aiStore.isListening) return;
          if (err.error === 'not-allowed') {
            // Permission denied: the recogniser is dead but the listening
            // flag used to stay on, so the UI claimed capture that could
            // never happen. Turn listening off honestly (audit 2026-12-04)
            // and record WHY in the session state, so the operator sees
            // the reason — not a bare "Start Listening" (2026-12-05).
            aiStore.setSessionNotice({
              kind: 'error',
              text: 'Microphone permission was denied, so listening stopped. Allow microphone access for this site, then start listening again.'
            });
            aiStore.setListening(false);
            return;
          }
          // Persistent errors (audio-capture, network, service-not-allowed)
          // previously retried every 300ms forever. Cap consecutive
          // retries, then stop and say so.
          this._errorStreak = (this._errorStreak || 0) + 1;
          if (this._errorStreak >= 10) {
            this._errorStreak = 0;
            // Record the reason in the session state BEFORE the flag
            // flips: a toast fades, but the state persists, so when the
            // operator reopens the AI Suite they see why the session
            // ended instead of a silent reset to "Start Listening"
            // (owner report, 2026-12-05).
            aiStore.setSessionNotice({
              kind: 'error',
              text: 'The speech service kept failing, so listening was turned off. Check the microphone and connection, then start listening again.'
            });
            aiStore.setListening(false);
            eventBus.emit('toast:notify', {
              type: 'warning',
              title: 'Speech Recognition Stopped',
              message: 'The speech service kept failing, so listening was turned off. Check the microphone and connection, then start listening again.'
            });
            return;
          }
          setTimeout(() => {
            if (aiStore.isListening) {
              try {
                this.recognition.start();
              } catch (e) {}
            }
          }, 300);
        };
      } catch (e) {
        console.warn('[SCRINUS Speech] SpeechRecognition initialization notice:', e);
      }
    }
  }

  /**
   * LANE A: Ultra-low-latency interim token handling.
   * Feeds partial tokens into ScriptureDetector without waiting for sentence completion.
   * @param {string} text
   * @param {number} [asrEmitTimestamp]
   */
  async handleInterimTranscript(text, asrEmitTimestamp = null) {
    if (!text) return;
    aiStore.setInterimTranscript(text);

    // Fast deduplication & incremental length guard
    if (text === this.lastInterimProcessed) return;
    this.lastInterimProcessed = text;

    if (text.length >= 6) {
      try {
        const detected = await ScriptureDetector.analyzeText(text, null, asrEmitTimestamp);
        if (detected && detected.confidence >= 85) {
          aiStore.addDetectedScripture(detected);
        }
      } catch (e) {
        console.warn('[SCRINUS Speech] Interim detector notice:', e);
      }
    }
  }

  /**
   * LANE A: Real-time final transcript handler (<300ms P95 SLA).
   * Fans out concurrently to ScriptureDetector, MicroNoteEngine, Immediate Notes, and Presentation event.
   * Then schedules Lane B in the background.
   * @param {string} text
   * @param {number} confidence
   * @param {number} [asrEmitTimestamp]
   */
  async handleFinalTranscript(text, confidence, asrEmitTimestamp = null) {
    const cleanText = (text || '').trim();
    if (!cleanText) return;

    // Filler-hallucination guard (see FillerRunGuard): a consecutive
    // repeat of a known Whisper filler phrase is dropped HERE, before
    // the transcript store, detection and notes can ever see it. The
    // first filler in a run is delivered like any other segment.
    if (this._fillerGuard.isFillerRepeat(cleanText)) return;

    this.lastInterimProcessed = '';
    aiStore.setInterimTranscript('');

    const timestamp = new Date().toLocaleTimeString();
    const segment = {
      id: 'seg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      text: cleanText,
      timestamp,
      speaker: 'Senior Pastor',
      confidence: confidence || 0.96
    };

    // 1. Immediate UI Transcript Delivery
    aiStore.addTranscriptSegment(segment);

    // 2. LANE A Fan-Out (Concurrent Non-blocking Execution)
    const laneAPromises = [
      // Fanout A: Scripture Detection & Presentation Event.
      // Two-segment rolling window (2026-12-05): Groq finals arrive in
      // ~5s chunks, so a reference called across a chunk boundary
      // ("Open your Bible to Romans" | "chapter eight verse
      // twenty-eight") exists in NEITHER chunk alone. Detection reads
      // this segment, then — when a previous final segment exists —
      // the two joined together. aiStore dedupes by reference string,
      // so a reference found by both reads (or re-found when the next
      // window overlaps it) is merged, never inserted twice.
      (async () => {
        const detected = await ScriptureDetector.analyzeText(cleanText, segment.id, asrEmitTimestamp);
        if (detected) {
          aiStore.addDetectedScripture(detected);
        }
        if (this._prevFinalText) {
          const windowDetected = await ScriptureDetector.analyzeText(
            `${this._prevFinalText} ${cleanText}`, segment.id, asrEmitTimestamp
          );
          if (windowDetected) {
            aiStore.addDetectedScripture(windowDetected);
          }
        }
        this._prevFinalText = cleanText;
      })().catch((e) => console.warn('[SCRINUS Speech] Scripture detector error:', e)),

      // Fanout B: Sub-300ms Micro-Note Extraction
      Promise.resolve().then(() => {
        const microEvent = MicroNoteEngine.extractMicroEvent(cleanText, segment.id);
        if (microEvent) {
          aiStore.addMicroNoteEvent(microEvent);
        }
      }),

      // Fanout C: Immediate Lane A Sermon Notes (<1ms in-memory update)
      Promise.resolve().then(() => {
        const updatedNotes = SermonIntelligence.generateNotes(aiStore.transcriptSegments);
        aiStore.setNotes(updatedNotes);
      }),

      // Fanout D: Song Detector (In-memory scan)
      SongDetector.detectSongFromText(cleanText).then((detectedSong) => {
        if (detectedSong) {
          aiStore.addDetectedSong(detectedSong);
        }
      }).catch(() => {})
    ];

    await Promise.all(laneAPromises);

    // 3. LANE B: Asynchronous Background Intelligence (Never blocks Lane A)
    this.scheduleLaneBProcessing();
  }

  /**
   * LANE B: Debounced asynchronous sermon intelligence pipeline.
   * Executes deep notes generation, rolling sermon summary, and structural analysis.
   */
  scheduleLaneBProcessing() {
    if (this.deepLaneDebounceTimer) {
      clearTimeout(this.deepLaneDebounceTimer);
    }

    this.deepLaneDebounceTimer = setTimeout(() => {
      try {
        const allSegments = aiStore.transcriptSegments;
        if (allSegments.length > 0) {
          const updatedNotes = SermonIntelligence.generateNotes(allSegments);
          aiStore.setNotes(updatedNotes);

          const updatedSummary = SermonIntelligence.generateSummary(allSegments);
          aiStore.setSummary(updatedSummary);
        }
      } catch (e) {
        console.warn('[SCRINUS Speech] Lane B intelligence update error:', e);
      }
    }, 1200); // 1.2s debounce to preserve UI responsiveness
  }

  // Releases any previously acquired mic stream / AudioContext. start()
  // paths call this before acquiring fresh ones, so a restart can never
  // leak the old stream or stack AudioContexts (audit 2026-12-04).
  _releaseMicResources() {
    if (this.micStream) {
      try {
        this.micStream.getTracks().forEach((track) => track.stop());
      } catch (e) {}
      this.micStream = null;
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch (e) {}
      this.audioContext = null;
    }
    this.analyser = null;
  }

  async start() {
    // Re-entrancy guard: overlapping start() calls previously overwrote the
    // mic stream / AudioContext without releasing the previous ones and
    // stacked extra VU loops (audit 2026-12-04).
    if (this._starting) return;
    this._starting = true;
    try {
      await this._start();
    } finally {
      this._starting = false;
    }
  }

  async _start() {
    // Operator-selectable transcription provider (Settings → AI & Intelligence).
    // 'groq' captures via GroqTranscriber, 'assemblyai' via
    // AssemblyAITranscriber; anything else uses the browser path below.
    if (TranscriptionSettings.getProvider() === 'groq') {
      const groqStarted = await this.startGroq();
      if (groqStarted) return;
      // startGroq already explained the problem to the operator; fall through
      // to the browser speech engine so listening still works this session.
    }
    if (TranscriptionSettings.getProvider() === 'assemblyai') {
      const assemblyAiStarted = await this.startAssemblyAi();
      if (assemblyAiStarted) return;
      // startAssemblyAi already explained the problem; fall through to
      // the browser speech engine so listening still works this session.
    }

    let hasNativeRecognition = false;
    if (this.recognition) {
      try {
        this.recognition.start();
        hasNativeRecognition = true;
      } catch (e) {
        hasNativeRecognition = true;
      }
    }

    // Initialize the input audio analyser for live VU visualizer
    let hasMicStream = false;
    try {
      if (navigator.mediaDevices && (navigator.mediaDevices.getUserMedia || navigator.mediaDevices.getDisplayMedia)) {
        this._releaseMicResources();
        const stream = await this._getInputStream();
        this.micStream = stream;
        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const source = this.audioContext.createMediaStreamSource(stream);
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 64;
        source.connect(this.analyser);
        this.startVUPolling();
        hasMicStream = true;
      }
    } catch (e) {
      console.warn('[SCRINUS Speech] Microphone stream permission notice:', e.message);
    }

    if (!hasMicStream) {
      this.vuLevel = 0;
      eventBus.emit('audio:vu', 0);
    }

    // The browser speech engine recognises through the microphone by
    // itself — it cannot consume the system-sound stream (the VU
    // above is following the computer's sound, but the words are not).
    // Say so plainly rather than let the operator believe the video's
    // own audio is being transcribed on this provider.
    if (this._activeAudioSource === 'system') {
      recordDiagnostic('transcription', 'Built-in engine cannot hear system sound', 'Provider=browser (built-in speech engine); the operator selected the system-sound source, which only the cloud transcription providers can consume. Listening fell back to the microphone.');
      aiStore.setSessionNotice({
        kind: 'warning',
        text: 'Listening is using the microphone for this session \u2014 the built-in engine cannot hear this computer\u2019s sound directly. Ask your admin to check the AI settings if you need system-sound transcription.'
      });
    }

    if (!hasNativeRecognition && !this.recognition) {
      eventBus.emit('toast:notify', {
        type: 'warning',
        title: 'Microphone / Web Speech Notice',
        message: 'Web Speech API is supported on Google Chrome, Edge, and Chromium browsers. Ensure microphone permissions are allowed.'
      });
    }
  }

  /**
   * Groq provider path: capture the microphone with MediaRecorder and send
   * rolling ~5s chunks to Groq Whisper. Final transcript text enters the
   * exact same pipeline as browser-engine finals (handleFinalTranscript).
   * @returns {Promise<boolean>} true if Groq capture is running
   */
  async startGroq() {
    const apiKey = TranscriptionSettings.getApiKey();
    if (!apiKey) {
      recordDiagnostic('transcription', 'Cloud transcription selected but no key saved', 'Provider=Groq; code=NO_KEY. Listening fell back to the built-in engine for this session.');
      eventBus.emit('toast:notify', {
        type: 'warning',
        title: 'AI Listening Needs a Key',
        message: 'AI listening needs a key \u2014 ask your admin to add it in the AI settings. Listening with the built-in engine for now.'
      });
      return false;
    }

    if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined' ||
        (this._selectedAudioSource() !== 'system' && !navigator.mediaDevices.getUserMedia)) {
      recordDiagnostic('transcription', 'Cloud transcription unavailable in this browser', 'Provider=Groq; MediaRecorder/mediaDevices unavailable. Listening fell back to the built-in engine for this session.');
      eventBus.emit('toast:notify', {
        type: 'warning',
        title: 'Transcription Unavailable',
        message: 'This browser cannot record audio for transcription. Listening with the built-in engine for now.'
      });
      return false;
    }

    let stream;
    try {
      stream = await this._getInputStream();
    } catch (e) {
      recordDiagnostic('transcription', 'Audio capture failed before cloud transcription started', `Provider=Groq; source=${this._selectedAudioSource()}; ${(e && e.message) || e}`);
      eventBus.emit('toast:notify', {
        type: 'danger',
        title: 'Audio Access Denied',
        message: this._selectedAudioSource() === 'system'
          ? 'Transcription could not capture this computer\u2019s sound or the microphone fallback. Check the sound output and microphone permission, then try again.'
          : 'Transcription needs microphone permission. Allow microphone access and try again.'
      });
      return false;
    }
    this._releaseMicResources();
    this.micStream = stream;

    // Live VU visualizer on the same stream (same as the browser path).
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const source = this.audioContext.createMediaStreamSource(stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 64;
      source.connect(this.analyser);
      this.startVUPolling();
    } catch (e) {
      console.warn('[SCRINUS Speech] VU analyser notice:', e.message);
    }

    this.groq = new GroqTranscriber({
      apiKey,
      // Relay fallback (2026-12-05): if the direct Groq call dies at
      // network level in this browser, chunks reroute through the
      // Scrinus server (same base URL the accounts/meetings use) for
      // the rest of the session. Reaching Groq via the relay is a
      // SUCCESS state — the notice says so calmly, it is not a failure.
      relayBaseUrl: resolveAccountsBaseUrl(),
      onRelayActive: (result) => {
        recordDiagnostic('transcription', 'Transcription path switched for this session', `Provider=Groq; path=relay (this browser could not reach the provider directly, so audio chunks are carried by the Scrinus server); via=${(result && result.via) || 'relay'}; code=${(result && result.code) || ''}`);
        if (!aiStore.isListening) return;
        aiStore.setSessionNotice({
          kind: 'info',
          text: 'Listening is on \u2014 words are being written as they are spoken.'
        });
        eventBus.emit('toast:notify', {
          type: 'info',
          title: 'Listening Is On',
          message: 'Listening is on \u2014 words are being written as they are spoken.'
        });
      },
      onFinalText: (text) => {
        // A chunk uploaded before the operator stopped can resolve after
        // stop(); its text must not land in the transcript (or duplicate
        // the browser-engine fallback) once listening is off.
        if (!aiStore.isListening) return;
        // Same ingestion path as a browser-engine final result.
        this.handleFinalTranscript(text, undefined, performance.now());
      },
      onError: (result) => this.handleGroqError(result)
    });

    const started = this.groq.start(stream);
    this.usingGroq = started;
    if (started) {
      recordDiagnostic('transcription', 'Cloud transcription session started', `Provider=Groq (Whisper); path=direct (relay fallback armed); source=${this._activeAudioSource || 'microphone'}`);
      eventBus.emit('toast:notify', {
        type: 'success',
        title: 'Listening Is On',
        message: this._activeAudioSource === 'system'
          ? 'Listening is on \u2014 this computer\u2019s sound is being written as it is played.'
          : 'Listening is on \u2014 words are being written as they are spoken.'
      });
    }
    return started;
  }

  /**
   * A Groq session failed fatally (bad key, API error, network down).
   * Tell the operator plainly and fall back to the browser speech engine
   * so the service is never left without transcription in silence.
   */
  handleGroqError(result) {
    // Full detail (provider, code, status, path, upstream text) is
    // ADMIN-ONLY (E1): it goes to the diagnostics log, never to the
    // operator notice/toast, which stay neutral.
    recordDiagnostic('transcription', 'Cloud transcription stopped', `Provider=Groq; code=${(result && result.code) || ''}; status=${(result && result.status) || ''}; via=${(result && result.via) || ''}; diagnostic=${(result && (result.diagnostic || result.message)) || 'no detail'}`);
    this.groq = null;
    this.usingGroq = false;

    if (!aiStore.isListening) return; // operator already stopped; nothing to rescue

    if (this.recognition) {
      // Fallback engaged: the session SURVIVES on the built-in engine,
      // but the failure stays visible in the session state (a bad key,
      // e.g. HTTP 401, must never quietly reset the session —
      // 2026-12-05).
      aiStore.setSessionNotice({
        kind: 'warning',
        text: 'Transcription paused \u2014 check your connection, or ask your admin to check the AI settings. Listening switched to the built-in engine for this session.'
      });
      eventBus.emit('toast:notify', {
        type: 'danger',
        title: 'Transcription Paused',
        message: 'Listening switched to the built-in engine for this session.'
      });
      try {
        this.recognition.start();
      } catch (e) { /* recognition may already be running */ }
    } else {
      // No fallback exists: the session is over. Say so in the state
      // and turn the flag off — previously the flag stayed ON with
      // nothing capturing, claiming a live session that did not exist.
      aiStore.setSessionNotice({
        kind: 'error',
        text: 'Transcription paused \u2014 check your connection, or ask your admin to check the AI settings. This browser has no built-in engine to fall back to, so listening stopped.'
      });
      aiStore.setListening(false);
      eventBus.emit('toast:notify', {
        type: 'warning',
        title: 'Transcription Stopped',
        message: 'Transcription stopped and no built-in engine is available in this browser. Listening was turned off.'
      });
    }
  }

  /**
   * AssemblyAI provider path: stream the microphone to AssemblyAI's
   * realtime endpoint. A short-lived streaming token is minted through
   * the Scrinus server relay with the operator's own key (the key stays
   * in this browser and is never stored server-side). End-of-turn final
   * transcripts enter the exact same pipeline as browser-engine finals
   * (handleFinalTranscript).
   * @returns {Promise<boolean>} true if AssemblyAI streaming is running
   */
  async startAssemblyAi() {
    const apiKey = TranscriptionSettings.getAssemblyAiApiKey();
    if (!apiKey) {
      recordDiagnostic('transcription', 'Streaming transcription selected but no key saved', 'Provider=AssemblyAI; code=NO_KEY. Listening fell back to the built-in engine for this session.');
      eventBus.emit('toast:notify', {
        type: 'warning',
        title: 'AI Listening Needs a Key',
        message: 'AI listening needs a key \u2014 ask your admin to add it in the AI settings. Listening with the built-in engine for now.'
      });
      return false;
    }

    if (!navigator.mediaDevices || typeof WebSocket === 'undefined' ||
        (this._selectedAudioSource() !== 'system' && !navigator.mediaDevices.getUserMedia)) {
      recordDiagnostic('transcription', 'Streaming transcription unavailable in this browser', 'Provider=AssemblyAI; WebSocket/mediaDevices unavailable. Listening fell back to the built-in engine for this session.');
      eventBus.emit('toast:notify', {
        type: 'warning',
        title: 'Transcription Unavailable',
        message: 'This browser cannot stream audio for transcription. Listening with the built-in engine for now.'
      });
      return false;
    }

    let stream;
    try {
      stream = await this._getInputStream();
    } catch (e) {
      recordDiagnostic('transcription', 'Audio capture failed before streaming transcription started', `Provider=AssemblyAI; source=${this._selectedAudioSource()}; ${(e && e.message) || e}`);
      eventBus.emit('toast:notify', {
        type: 'danger',
        title: 'Audio Access Denied',
        message: this._selectedAudioSource() === 'system'
          ? 'Transcription could not capture this computer\u2019s sound or the microphone fallback. Check the sound output and microphone permission, then try again.'
          : 'Transcription needs microphone permission. Allow microphone access and try again.'
      });
      return false;
    }
    this._releaseMicResources();
    this.micStream = stream;

    // Live VU visualizer on the same stream (same as the other paths).
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const source = this.audioContext.createMediaStreamSource(stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 64;
      source.connect(this.analyser);
      this.startVUPolling();
    } catch (e) {
      console.warn('[SCRINUS Speech] VU analyser notice:', e.message);
    }

    this.assemblyai = new AssemblyAITranscriber({
      apiKey,
      relayBaseUrl: resolveAccountsBaseUrl(),
      onFinalText: (text) => {
        // A turn completed before the operator stopped can resolve
        // after stop(); it must not land in the transcript once
        // listening is off.
        if (!aiStore.isListening) return;
        // Same ingestion path as a browser-engine final result.
        this.handleFinalTranscript(text, undefined, performance.now());
      },
      onError: (result) => this.handleAssemblyAiError(result)
    });

    const started = await this.assemblyai.start(stream);
    this.usingAssemblyAi = started;
    if (started) {
      recordDiagnostic('transcription', 'Streaming transcription session started', `Provider=AssemblyAI; streaming token minted via the Scrinus relay; source=${this._activeAudioSource || 'microphone'}`);
      aiStore.setSessionNotice({
        kind: 'info',
        text: this._activeAudioSource === 'system'
          ? 'Listening is on \u2014 this computer\u2019s sound is being written as it is played.'
          : 'Listening is on \u2014 words are being written as they are spoken.'
      });
      eventBus.emit('toast:notify', {
        type: 'success',
        title: 'Listening Is On',
        message: 'Listening is on \u2014 words are being written as they are spoken.'
      });
    }
    return started;
  }

  /**
   * An AssemblyAI session failed fatally (bad key, token refused,
   * stream down). Tell the operator plainly and fall back to the
   * browser speech engine — the same contract as a Groq failure.
   */
  handleAssemblyAiError(result) {
    // Full detail is ADMIN-ONLY (E1) — diagnostics log, never the notice.
    recordDiagnostic('transcription', 'Streaming transcription stopped', `Provider=AssemblyAI; code=${(result && result.code) || ''}; status=${(result && result.status) || ''}; diagnostic=${(result && (result.diagnostic || result.message)) || 'no detail'}`);
    this.assemblyai = null;
    this.usingAssemblyAi = false;

    if (!aiStore.isListening) return; // operator already stopped; nothing to rescue

    if (this.recognition) {
      aiStore.setSessionNotice({
        kind: 'warning',
        text: 'Transcription paused \u2014 check your connection, or ask your admin to check the AI settings. Listening switched to the built-in engine for this session.'
      });
      eventBus.emit('toast:notify', {
        type: 'danger',
        title: 'Transcription Paused',
        message: 'Listening switched to the built-in engine for this session.'
      });
      try {
        this.recognition.start();
      } catch (e) { /* recognition may already be running */ }
    } else {
      aiStore.setSessionNotice({
        kind: 'error',
        text: 'Transcription paused \u2014 check your connection, or ask your admin to check the AI settings. This browser has no built-in engine to fall back to, so listening stopped.'
      });
      aiStore.setListening(false);
      eventBus.emit('toast:notify', {
        type: 'warning',
        title: 'Transcription Stopped',
        message: 'Transcription stopped and no built-in engine is available in this browser. Listening was turned off.'
      });
    }
  }

  stop() {
    this._prevFinalText = ''; // a new session must not window-join the old one
    this._fillerGuard.reset(); // nor inherit a filler run from the old one
    if (this.groq) {
      try {
        this.groq.stop();
      } catch (e) {}
      this.groq = null;
    }
    this.usingGroq = false;
    if (this.assemblyai) {
      try {
        this.assemblyai.stop();
      } catch (e) {}
      this.assemblyai = null;
    }
    this.usingAssemblyAi = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch (e) {}
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch (e) {}
      this.audioContext = null;
    }
    if (this.micStream) {
      try {
        this.micStream.getTracks().forEach((track) => track.stop());
      } catch (e) {}
      this.micStream = null;
    }
    if (this.deepLaneDebounceTimer) {
      clearTimeout(this.deepLaneDebounceTimer);
      this.deepLaneDebounceTimer = null;
    }
    this.vuLevel = 0;
    eventBus.emit('audio:vu', 0);
  }

  /**
   * The microphone's current measured level (0–100), read straight from
   * the live analyser. Returns 0 whenever the mic is not being captured —
   * callers (the Studio mixer meters) show exactly this and nothing else:
   * a meter that isn't measuring reads zero, never a pattern.
   */
  getLevel() {
    if (!this.analyser) return 0;
    try {
      const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      return Math.min(100, Math.round((avg / 128) * 100));
    } catch (e) {
      return 0;
    }
  }

  startVUPolling() {
    if (!this.analyser) return;
    // Generation guard: each start supersedes the previous loop, so
    // restarts can't stack multiple VU loops all emitting levels
    // (audit 2026-12-04).
    const generation = (this._vuGeneration = (this._vuGeneration || 0) + 1);
    const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    const update = () => {
      if (generation !== this._vuGeneration) return;
      if (!aiStore.isListening) return;
      this.analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      this.vuLevel = Math.min(100, Math.round((avg / 128) * 100));
      eventBus.emit('audio:vu', this.vuLevel);
      requestAnimationFrame(update);
    };
    update();
  }
}

export const speechEngine = new SpeechEngine();

// The listening flag lives in aiStore and EVERY toggle in the app flips it
// (Dashboard mic button, Studio toggles, AI Center, command palette, mega
// menu) — but only the AI Center used to start/stop the actual engine, so
// other toggles showed "listening" while nothing was captured, and turning
// listening off elsewhere left the microphone running. The engine now
// follows the flag itself (audit 2026-12-04).
//
// SESSION OWNERSHIP (2026-12-05): aiStore owns the session; this listener
// is the ONLY place the engine is started/stopped. Views never call
// speechEngine.start()/stop() directly — the AI Suite modal included:
// it is a viewer/controller of the store's session, so closing it (or
// any view switch) cannot kill capture. The modal's mic button used to
// double-drive the engine (direct start/stop AND the flag); that is
// removed — one flag, one driver.
eventBus.on('ai:listening_changed', (on) => {
  if (on) {
    speechEngine.start().catch((e) => {
      // A failed start must not leave the flag claiming a live session:
      // record the failure in the session state and turn listening off.
      console.warn('[SCRINUS Speech] start failed:', e);
      recordDiagnostic('transcription', 'Listening start failed', (e && e.message) || String(e));
      aiStore.setSessionNotice({
        kind: 'error',
        text: 'Listening could not start. Check the microphone and connection, then try again.'
      });
      aiStore.setListening(false);
    });
  } else {
    speechEngine.stop();
  }
});

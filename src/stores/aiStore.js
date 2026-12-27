/**
 * SCRINUS AI & Speech Intelligence Store
 * Manages streaming transcript segments, scripture detection queue, confidence scoring,
 * micro-note event stream, telemetry state, and Lane A/Lane B event coordination.
 */

import { eventBus } from '../core/eventBus.js';
import { liveStore } from './liveStore.js';
import { AuditLogger } from '../core/auditLogger.js';
import { requirePermission } from '../core/permissions.js';
import { PlanService } from '../core/plans.js';
import { latencyTelemetry } from '../features/ai/latencyTelemetry.js';
import { isProjectableDetection, reverifyDetection } from '../features/ai/scriptureVerification.js';

class AIStore {
  constructor() {
    this.isListening = false;
    this.interimTranscript = '';
    this.autopilotMode = 'Assisted'; // 'Manual' | 'Assisted' | 'Automatic' | 'Emergency'
    this.autoApproveThreshold = 95;
    this.reviewThreshold = 85;

    // Sliding memory windows to prevent unbounded growth during long sermons
    this.maxTranscriptSegments = 200;
    this.maxDetectedScriptures = 50;
    this.maxMicroNotes = 50;

    // Production rule (2026-12-04): the AI store starts EMPTY. Transcript
    // segments, detections, notes and the sermon summary are produced live
    // by the speech pipeline during a real service — never pre-filled.
    this.transcriptSegments = [];
    this.detectedScriptures = [];
    this.microNoteEvents = [];
    this.notes = [];
    this.summary = { title: '', oneLiner: '', detailed: '', keyPoints: [] };
    this.detectedSongs = [];

    // Listening-session lifecycle (2026-12-05): the session is owned
    // HERE, at app level — never by a view or a modal. Views (the AI
    // Suite, Speech AI Cues, the AI Center) only flip the flag and
    // render this state. sessionNotice carries the last session event
    // the operator must see (provider failure, permission denial,
    // engine fallback) so a session that died never presents as a
    // bare "Start Listening" with no explanation.
    this.sessionNotice = null; // { kind: 'error' | 'warning', text: string } | null
    this.sessionStartedAt = null; // epoch ms the live session began

    this.targetLanguage = 'French';
    this.supportedLanguages = [
      'English', 'French', 'Portuguese', 'Spanish', 'Arabic',
      'Yoruba', 'Igbo', 'Hausa', 'Nigerian Pidgin', 'Swahili'
    ];

    this.listeners = new Set();
    this.initPresentationListener();
  }

  initPresentationListener() {
    // Listen for SCRIPTURE_READY event to trigger presentation recommendations
    eventBus.on('scripture:ready', (payload) => {
      if (!payload || !payload.reference) return;
      // Defence in depth (2026-12-06): a scripture payload with no
      // verse text must never reach Preview or Program — a card whose
      // entire content is its own reference is exactly the failure the
      // owner photographed ("PSALMS 114:9" staged with no verse text).
      if (!payload.text || !String(payload.text).trim()) return;

      if (payload.action === 'LIVE') {
        liveStore.goLive({
          type: 'scripture',
          title: `${payload.reference} (${payload.translation || 'WEB'})`,
          reference: payload.reference,
          text: payload.text,
          subtitle: `AI Autopilot Live (${(payload.confidence * 100).toFixed(1)}%)`,
          speakerNotes: `AI Live trigger. Latency: ${payload.latencyMs || 0}ms`
        }, 'AI Autopilot');
      } else if (payload.action === 'PREVIEW') {
        liveStore.setPreview({
          type: 'scripture',
          title: `${payload.reference} (${payload.translation || 'WEB'})`,
          reference: payload.reference,
          text: payload.text,
          subtitle: `AI Recommended (${(payload.confidence * 100).toFixed(1)}%)`,
          speakerNotes: `AI Staged recommendation. Latency: ${payload.latencyMs || 0}ms`
        }, 'AI Recommendation');
      }
    });
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    const state = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (e) {
        console.error('[SCRINUS AIStore] Listener notification error:', e);
      }
    });
    eventBus.emit('ai:changed', state);
  }

  getState() {
    return {
      isListening: this.isListening,
      interimTranscript: this.interimTranscript || '',
      autopilotMode: this.autopilotMode,
      transcriptSegments: this.transcriptSegments,
      detectedScriptures: this.detectedScriptures,
      microNoteEvents: this.microNoteEvents,
      detectedSongs: this.detectedSongs,
      notes: this.notes,
      summary: this.summary,
      sessionNotice: this.sessionNotice,
      sessionStartedAt: this.sessionStartedAt,
      targetLanguage: this.targetLanguage,
      supportedLanguages: this.supportedLanguages,
      telemetry: latencyTelemetry.getStats()
    };
  }

  setListening(val) {
    const newState = !!val;
    if (this.isListening === newState) return;
    // PLAN GATE (2026-12-06): AI listening is a Pro action. Every toggle
    // in the app flips this one flag, so the gate lives here — a church
    // below Pro gets the upgrade notice (toast + a session notice the AI
    // surfaces render) and listening never starts. Turning OFF is never
    // gated. Device-only mode and the platform admin are never gated
    // (see PlanService).
    if (newState && !PlanService.requireFeature('ai_listening', 'start AI listening')) {
      this.sessionNotice = { kind: 'info', text: PlanService.upgradeMessage('ai_listening') };
      this.notify();
      return;
    }
    this.isListening = newState;
    if (this.isListening) {
      // A new session starts clean: stamp it and clear any notice a
      // previous session left behind.
      this.sessionStartedAt = Date.now();
      this.sessionNotice = null;
    } else {
      this.sessionStartedAt = null;
      this.interimTranscript = '';
      // sessionNotice is deliberately NOT cleared here: when the
      // engine itself stops the session (provider error, permission
      // denied) it records the reason first, and the reason must
      // survive the stop so the UI can show it. Explicit operator
      // stops clear it via setSessionNotice(null) in the toggle
      // handlers.
    }

    // Decoupled async audit logging
    setTimeout(() => {
      AuditLogger.log({
        action: this.isListening ? 'AI_LISTENING_STARTED' : 'AI_LISTENING_PAUSED',
        resource: 'Speech-to-Text Pipeline'
      }).catch(() => {});
    }, 0);

    // The speech engine follows this flag (it subscribes to this event):
    // every listening toggle in the app flips the flag, so every toggle now
    // genuinely starts/stops capture (audit 2026-12-04).
    eventBus.emit('ai:listening_changed', newState);
    this.notify();
  }

  /**
   * Record (or clear) the operator-facing session notice: why the
   * session stopped, or that it is running on a fallback engine.
   * The speech engine sets this on its error paths BEFORE flipping
   * the listening flag off, so the state the operator sees always
   * explains itself (2026-12-05).
   */
  setSessionNotice(notice) {
    this.sessionNotice = notice || null;
    this.notify();
  }

  setInterimTranscript(text) {
    this.interimTranscript = text || '';
    eventBus.emit('ai:interim', {
      text: this.interimTranscript,
      speaker: 'Senior Pastor',
      timestamp: new Date().toLocaleTimeString()
    });
  }

  addTranscriptSegment(segment) {
    this.interimTranscript = '';
    // Caption-export timing (2026-12-27): stamp each segment with its
    // offset from the first segment of this transcript, so SRT/VTT
    // exports carry real timing instead of guessed spacing.
    if (!this._transcriptStartMs) this._transcriptStartMs = Date.now();
    if (segment && typeof segment.elapsedMs !== 'number') {
      segment.elapsedMs = Math.max(0, Date.now() - this._transcriptStartMs);
    }
    this.transcriptSegments.push(segment);

    // Sliding window cap to prevent memory bloat over multi-hour sermons
    if (this.transcriptSegments.length > this.maxTranscriptSegments) {
      this.transcriptSegments.shift();
    }

    eventBus.emit('ai:transcript_added', segment);
    this.notify();
  }

  addDetectedScripture(detection) {
    if (!detection || !detection.reference) return;

    // Handle correction / supersede logic
    if (detection.isCorrection && detection.supersededRef) {
      this.detectedScriptures.forEach((item) => {
        if (item.reference.toLowerCase() === detection.supersededRef.toLowerCase()) {
          item.status = 'superseded';
        }
      });
    }

    // Avoid duplicate insertions
    const exists = this.detectedScriptures.find(
      (d) => d.reference.toLowerCase() === detection.reference.toLowerCase() && d.status !== 'superseded'
    );

    if (exists) {
      const wasLive = exists.status === 'live';
      exists.confidence = Math.max(exists.confidence, detection.confidence);
      exists.timestamp = detection.timestamp;
      this.notify();
      // A re-detection that pushes confidence over the auto-approve
      // threshold announces readiness exactly like a first detection —
      // previously it silently updated the number and autopilot never
      // fired for it (audit 2026-12-04).
      if (!wasLive && this.autopilotMode === 'Automatic' && exists.confidence >= this.autoApproveThreshold && reverifyDetection(exists)) {
        eventBus.emit('scripture:ready', {
          event: 'SCRIPTURE_READY',
          reference: exists.reference,
          translation: exists.translation || 'WEB',
          text: exists.text,
          confidence: exists.confidence / 100,
          action: 'LIVE',
          latencyMs: exists.telemetry?.totalProcessingMs || 0
        });
        exists.status = 'live';
        setTimeout(() => {
          AuditLogger.log({
            action: 'AI_SCRIPTURE_SENT_LIVE',
            resource: exists.reference,
            details: `Confidence: ${exists.confidence}%, Mode: ${this.autopilotMode}`
          }).catch(() => {});
        }, 0);
        this.notify();
      }
      return;
    }

    this.detectedScriptures.unshift(detection);
    if (this.detectedScriptures.length > this.maxDetectedScriptures) {
      this.detectedScriptures.pop();
    }

    eventBus.emit('ai:scripture_detected', detection);

    // Scripture law (2026-12-06): only a CONFIRMED detection carrying
    // bundled-Bible text may be announced to the presentation system.
    // An unconfirmed detection (out-of-range verse, unverifiable text)
    // is kept as a note in AI Captures only — it is never staged to
    // Preview or Program, whatever the autopilot mode or confidence.
    // (This gate was missing entirely: a 99% "candidate" for the
    // nonexistent Psalms 114:9 was emitted as PREVIEW and staged.)
    const projectable = isProjectableDetection(detection);

    // Emit formal SCRIPTURE_READY event to presentation system
    const action = !projectable
      ? 'NONE'
      : (this.autopilotMode === 'Automatic' && detection.confidence >= this.autoApproveThreshold)
      ? 'LIVE'
      : (this.autopilotMode === 'Assisted' || this.autopilotMode === 'Automatic')
      ? 'PREVIEW'
      : 'NONE';

    if (action !== 'NONE') {
      eventBus.emit('scripture:ready', {
        event: 'SCRIPTURE_READY',
        reference: detection.reference,
        translation: detection.translation || 'WEB',
        text: detection.text,
        confidence: detection.confidence / 100,
        action,
        latencyMs: detection.telemetry?.totalProcessingMs || 0
      });
    }

    if (action === 'LIVE') {
      detection.status = 'live';
      setTimeout(() => {
        AuditLogger.log({
          action: 'AI_SCRIPTURE_SENT_LIVE',
          resource: detection.reference,
          details: `Confidence: ${detection.confidence}%, Mode: ${this.autopilotMode}`
        }).catch(() => {});
      }, 0);
    } else if (projectable) {
      eventBus.emit('toast:notify', {
        type: 'info',
        title: 'Scripture Detected',
        message: `${detection.reference} (${detection.confidence.toFixed(1)}% confidence)`
      });
    } else {
      eventBus.emit('toast:notify', {
        type: 'info',
        title: 'Scripture Noted',
        message: `${detection.reference} could not be verified in the bundled Bible — kept as a note only.`
      });
    }

    this.notify();
  }

  addMicroNoteEvent(event) {
    if (!event) return;
    this.microNoteEvents.unshift(event);
    if (this.microNoteEvents.length > this.maxMicroNotes) {
      this.microNoteEvents.pop();
    }
    eventBus.emit('ai:micro_note', event);
    this.notify();
  }

  setNotes(newNotes) {
    // An empty array is a legitimate value (clear the notes) — the old
    // length>0 guard made clearing impossible (audit 2026-12-04).
    if (Array.isArray(newNotes)) {
      this.notes = newNotes;
      eventBus.emit('ai:notes_updated', this.notes);
      this.notify();
    }
  }

  setSummary(newSummary) {
    if (newSummary && typeof newSummary === 'object') {
      this.summary = { ...this.summary, ...newSummary };
      eventBus.emit('ai:summary_updated', this.summary);
      this.notify();
    }
  }

  setTargetLanguage(lang) {
    if (lang && this.supportedLanguages.includes(lang)) {
      this.targetLanguage = lang;
      this.notify();
    }
  }

  clearTranscript() {
    this._transcriptStartMs = null;
    this.transcriptSegments = [];
    this.interimTranscript = '';
    this.notify();
  }

  clearDetections() {
    this.detectedScriptures = [];
    this.notify();
  }

  toggleListening() {
    this.setListening(!this.isListening);
    eventBus.emit('toast:notify', {
      type: this.isListening ? 'success' : 'info',
      title: this.isListening ? 'AI Listening Active' : 'AI Listening Paused',
      message: this.isListening ? 'Real-time audio processing active (<=300ms SLA).' : 'AI audio capture paused.'
    });
  }

  setAutoApproveThreshold(value) {
    const v = Number(value);
    if (v >= 50 && v <= 100) {
      this.autoApproveThreshold = v;
      this.notify();
    }
  }

  setAutopilotMode(mode) {
    // RBAC (S4): configuring AI behaviour requires can_manage_ai.
    if (!requirePermission('can_manage_ai', 'change the AI autopilot mode')) return;
    this.autopilotMode = mode;
    if (mode === 'Emergency') {
      liveStore.triggerEmergency();
    }
    setTimeout(() => {
      AuditLogger.log({
        action: 'AUTOPILOT_MODE_CHANGED',
        resource: mode
      }).catch(() => {});
    }, 0);
    this.notify();
  }

  /**
   * Projection gate (2026-12-06): an operator pressing Preview / Go
   * Live on a detection re-verifies it against the bundled Bible at
   * press time. A detection recorded before the Bible data finished
   * loading upgrades in place when it verifies; one that does not
   * verify (e.g. a verse that does not exist) is refused honestly and
   * never reaches the stage.
   * @returns {boolean} true when the item may be projected.
   */
  _ensureProjectable(item) {
    if (reverifyDetection(item)) return true;
    eventBus.emit('toast:notify', {
      type: 'warning',
      title: 'Not Verified',
      message: `${item.reference} is not in the bundled Bible, so it can't be projected.`
    });
    return false;
  }

  previewScripture(detectionId) {
    const item = this.detectedScriptures.find((d) => d.id === detectionId);
    if (!item) return;
    if (!this._ensureProjectable(item)) return;

    liveStore.setPreview({
      type: 'scripture',
      title: `${item.reference} (${item.translation || 'WEB'})`,
      reference: item.reference,
      text: item.text,
      subtitle: `AI Detected (${item.confidence}% · ${item.type || item.method})`,
      speakerNotes: `Detected from speech at ${item.timestamp}. Match strategy: ${item.type || item.method}`
    }, 'AI Detection Queue');
  }

  sendScriptureLive(detectionId, source = 'Operator Approval') {
    const item = this.detectedScriptures.find((d) => d.id === detectionId);
    if (!item) return;
    if (!this._ensureProjectable(item)) return;

    item.status = 'live';

    liveStore.goLive({
      type: 'scripture',
      title: `${item.reference} (${item.translation || 'WEB'})`,
      reference: item.reference,
      text: item.text,
      subtitle: `AI Detected (${item.confidence}% · ${item.type || item.method})`,
      speakerNotes: `Detected from speech at ${item.timestamp}. Approved by ${source}`
    }, 'AI Detection Queue');

    setTimeout(() => {
      AuditLogger.log({
        action: 'AI_SCRIPTURE_SENT_LIVE',
        resource: item.reference,
        details: `Confidence: ${item.confidence}%, Mode: ${this.autopilotMode}`
      }).catch(() => {});
    }, 0);

    this.notify();
  }

  rejectScripture(detectionId) {
    const index = this.detectedScriptures.findIndex((d) => d.id === detectionId);
    if (index >= 0) {
      const [rejected] = this.detectedScriptures.splice(index, 1);
      setTimeout(() => {
        AuditLogger.log({
          action: 'AI_SCRIPTURE_REJECTED',
          resource: rejected.reference
        }).catch(() => {});
      }, 0);
      this.notify();
    }
  }

  addDetectedSong(songMatch) {
    if (!songMatch) return;
    const exists = this.detectedSongs.some((s) => s.title.toLowerCase() === songMatch.song.title.toLowerCase());
    if (!exists) {
      this.detectedSongs.unshift({
        id: 'det_song_' + Date.now(),
        title: songMatch.song.title,
        artist: songMatch.song.artist,
        confidence: songMatch.confidence,
        matchedPhrase: songMatch.matchedPhrase,
        sectionLabel: songMatch.matchedSection?.label || 'Lyrics',
        rawMatch: songMatch
      });
      eventBus.emit('toast:notify', {
        type: 'info',
        title: 'Worship Song Detected',
        message: `Matched "${songMatch.song.title}" (${songMatch.confidence.toFixed(1)}% confidence)`
      });
      this.notify();
    }
  }

  cueDetectedSong(songId) {
    const item = this.detectedSongs.find((s) => s.id === songId);
    if (!item) return;

    liveStore.setPreview({
      type: 'song',
      title: item.title,
      subtitle: `${item.artist || 'Worship'} · ${item.sectionLabel}`,
      content: `[${item.sectionLabel}]\n${item.matchedPhrase}`,
      reference: `${item.title} (${item.sectionLabel})`
    });

    eventBus.emit('toast:notify', {
      type: 'success',
      title: 'Song Staged',
      message: `Cued "${item.title}" into Preview Stage.`
    });
  }

  dismissDetectedSong(songId) {
    this.detectedSongs = this.detectedSongs.filter((s) => s.id !== songId);
    this.notify();
  }
}

export const aiStore = new AIStore();

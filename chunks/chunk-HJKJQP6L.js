import {
  PlanService
} from "./chunk-K3MJTFQL.js";
import {
  AuditLogger,
  liveStore,
  requirePermission
} from "./chunk-BBOL5M4L.js";
import {
  eventBus
} from "./chunk-C2MLPW4X.js";

// src/features/ai/latencyTelemetry.js
var LatencyTelemetry = class {
  constructor(bufferSize = 1e3) {
    this.bufferSize = bufferSize;
    this.history = [];
    this.droppedEventsCount = 0;
    this.queueDepth = 0;
    this.suspended = false;
    this.slaTargetMs = 300;
    this.warningThresholdMs = 200;
    this.stats = {
      p50: 0,
      p90: 0,
      p95: 0,
      p99: 0,
      max: 0,
      min: 0,
      avg: 0,
      current: 0,
      count: 0,
      slaBreached: false,
      bottleneck: "None",
      breakdown: {
        asrArrival: 0,
        parser: 0,
        context: 0,
        lookup: 0,
        confidence: 0,
        event: 0,
        ui: 0
      }
    };
  }
  /**
   * Start a timing session for an incoming streaming token/event.
   * @param {string} sourceEventId
   * @param {number} [asrTimestamp] When ASR emitted the token (if available)
   * @returns {Object} Active tracker instance
   */
  startMeasurement(sourceEventId, asrTimestamp = null) {
    const startMs = performance.now();
    const asrDeliveryMs = asrTimestamp ? Math.max(0, startMs - asrTimestamp) : 0;
    if (this.suspended) {
      return {
        id: sourceEventId || "bench_" + Math.random().toString(36).slice(2, 9),
        startMs,
        asrDeliveryMs,
        splits: {},
        lastSplitMs: startMs,
        split() {
          return 0;
        },
        finish: (metadata = {}) => ({
          id: sourceEventId || "bench",
          totalProcessingMs: 0,
          totalEndToEndMs: 0,
          metadata,
          benchmark: true,
          recorded: false
        })
      };
    }
    const tracker = {
      id: sourceEventId || "evt_" + Math.random().toString(36).slice(2, 9),
      startMs,
      asrDeliveryMs,
      splits: {},
      lastSplitMs: startMs,
      /**
       * Mark completion of a sub-pipeline phase
       * @param {string} phase e.g. 'parser', 'context', 'lookup', 'confidence', 'event', 'ui'
       */
      split(phase) {
        const now = performance.now();
        const duration = Math.max(0.01, now - this.lastSplitMs);
        this.splits[phase] = parseFloat(duration.toFixed(2));
        this.lastSplitMs = now;
        return duration;
      },
      /**
       * Conclude measurement and record to telemetry buffer
       * @param {Object} [metadata] e.g. reference, action, method
       * @returns {Object} Metric record with SLA calculation
       */
      finish: (metadata = {}) => {
        const endMs = performance.now();
        const totalProcessingMs = parseFloat((endMs - startMs).toFixed(2));
        const record = {
          id: tracker.id,
          timestamp: Date.now(),
          asrDeliveryMs: parseFloat(asrDeliveryMs.toFixed(2)),
          parserLatencyMs: tracker.splits.parser || 0,
          contextLatencyMs: tracker.splits.context || 0,
          lookupLatencyMs: tracker.splits.lookup || 0,
          confidenceLatencyMs: tracker.splits.confidence || 0,
          eventLatencyMs: tracker.splits.event || 0,
          uiLatencyMs: tracker.splits.ui || 0,
          totalProcessingMs,
          totalEndToEndMs: parseFloat((asrDeliveryMs + totalProcessingMs).toFixed(2)),
          metadata
        };
        this.recordMetric(record);
        return record;
      }
    };
    return tracker;
  }
  /**
   * Records a completed metric into the rolling buffer and updates stats.
   * @param {Object} record
   */
  recordMetric(record) {
    this.history.push(record);
    if (this.history.length > this.bufferSize) {
      this.history.shift();
    }
    this.recalculateStats();
    eventBus.emit("telemetry:updated", this.stats);
  }
  recordDroppedEvent() {
    this.droppedEventsCount++;
    eventBus.emit("telemetry:dropped", this.droppedEventsCount);
  }
  setQueueDepth(depth) {
    this.queueDepth = depth;
  }
  recalculateStats() {
    if (this.history.length === 0) {
      this.stats = {
        p50: 0,
        p90: 0,
        p95: 0,
        p99: 0,
        max: 0,
        min: 0,
        avg: 0,
        current: 0,
        count: 0,
        slaBreached: false,
        bottleneck: "None",
        queueDepth: 0,
        droppedEvents: 0,
        breakdown: { asrArrival: 0, parser: 0, context: 0, lookup: 0, confidence: 0, event: 0, ui: 0 }
      };
      return;
    }
    const latencies = this.history.map((r) => r.totalProcessingMs).sort((a, b) => a - b);
    const count = latencies.length;
    const getPercentile = (p) => {
      const idx = Math.min(count - 1, Math.floor(p / 100 * count));
      return latencies[idx];
    };
    const sum = latencies.reduce((acc, v) => acc + v, 0);
    const avg = parseFloat((sum / count).toFixed(2));
    const p50 = parseFloat(getPercentile(50).toFixed(2));
    const p90 = parseFloat(getPercentile(90).toFixed(2));
    const p95 = parseFloat(getPercentile(95).toFixed(2));
    const p99 = parseFloat(getPercentile(99).toFixed(2));
    const max = parseFloat(latencies[count - 1].toFixed(2));
    const min = parseFloat(latencies[0].toFixed(2));
    const current = this.history[this.history.length - 1].totalProcessingMs;
    const breakdown = {
      asrArrival: 0,
      parser: 0,
      context: 0,
      lookup: 0,
      confidence: 0,
      event: 0,
      ui: 0
    };
    for (const r of this.history) {
      breakdown.asrArrival += r.asrDeliveryMs;
      breakdown.parser += r.parserLatencyMs;
      breakdown.context += r.contextLatencyMs;
      breakdown.lookup += r.lookupLatencyMs;
      breakdown.confidence += r.confidenceLatencyMs;
      breakdown.event += r.eventLatencyMs;
      breakdown.ui += r.uiLatencyMs;
    }
    Object.keys(breakdown).forEach((k) => {
      breakdown[k] = parseFloat((breakdown[k] / count).toFixed(2));
    });
    const slaBreached = p95 > this.slaTargetMs;
    let bottleneck = "None";
    let maxCompVal = 0;
    for (const [k, v] of Object.entries(breakdown)) {
      if (v > maxCompVal) {
        maxCompVal = v;
        bottleneck = k;
      }
    }
    if (breakdown.asrArrival > 150) {
      bottleneck = "ASR Speech Delivery (Audio Jitter)";
    } else if (bottleneck === "parser") {
      bottleneck = "Token Parser";
    } else if (bottleneck === "lookup") {
      bottleneck = "Bible Index Lookup";
    } else if (bottleneck === "ui") {
      bottleneck = "DOM / UI Rendering";
    } else if (bottleneck === "context") {
      bottleneck = "Context Resolution";
    }
    this.stats = {
      p50,
      p90,
      p95,
      p99,
      max,
      min,
      avg,
      current,
      count,
      slaBreached,
      bottleneck,
      queueDepth: this.queueDepth,
      droppedEvents: this.droppedEventsCount,
      breakdown
    };
    if (slaBreached) {
      eventBus.emit("telemetry:sla_breached", {
        p95,
        target: this.slaTargetMs,
        bottleneck
      });
    }
  }
  getStats() {
    return this.stats;
  }
  getHistory() {
    return this.history;
  }
  reset() {
    this.history = [];
    this.droppedEventsCount = 0;
    this.queueDepth = 0;
    this.recalculateStats();
  }
};
var latencyTelemetry = new LatencyTelemetry();

// src/stores/aiStore.js
var AIStore = class {
  constructor() {
    this.isListening = false;
    this.interimTranscript = "";
    this.autopilotMode = "Assisted";
    this.autoApproveThreshold = 95;
    this.reviewThreshold = 85;
    this.maxTranscriptSegments = 200;
    this.maxDetectedScriptures = 50;
    this.maxMicroNotes = 50;
    this.transcriptSegments = [];
    this.detectedScriptures = [];
    this.microNoteEvents = [];
    this.notes = [];
    this.summary = { title: "", oneLiner: "", detailed: "", keyPoints: [] };
    this.detectedSongs = [];
    this.sessionNotice = null;
    this.sessionStartedAt = null;
    this.targetLanguage = "French";
    this.supportedLanguages = [
      "English",
      "French",
      "Portuguese",
      "Spanish",
      "Arabic",
      "Yoruba",
      "Igbo",
      "Hausa",
      "Nigerian Pidgin",
      "Swahili"
    ];
    this.listeners = /* @__PURE__ */ new Set();
    this.initPresentationListener();
  }
  initPresentationListener() {
    eventBus.on("scripture:ready", (payload) => {
      if (!payload || !payload.reference) return;
      if (payload.action === "LIVE") {
        liveStore.goLive({
          type: "scripture",
          title: `${payload.reference} (${payload.translation || "WEB"})`,
          reference: payload.reference,
          text: payload.text,
          subtitle: `AI Autopilot Live (${(payload.confidence * 100).toFixed(1)}%)`,
          speakerNotes: `AI Live trigger. Latency: ${payload.latencyMs || 0}ms`
        }, "AI Autopilot");
      } else if (payload.action === "PREVIEW") {
        liveStore.setPreview({
          type: "scripture",
          title: `${payload.reference} (${payload.translation || "WEB"})`,
          reference: payload.reference,
          text: payload.text,
          subtitle: `AI Recommended (${(payload.confidence * 100).toFixed(1)}%)`,
          speakerNotes: `AI Staged recommendation. Latency: ${payload.latencyMs || 0}ms`
        }, "AI Recommendation");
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
        console.error("[SCRINUS AIStore] Listener notification error:", e);
      }
    });
    eventBus.emit("ai:changed", state);
  }
  getState() {
    return {
      isListening: this.isListening,
      interimTranscript: this.interimTranscript || "",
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
    if (newState && !PlanService.requireFeature("ai_listening", "start AI listening")) {
      this.sessionNotice = { kind: "info", text: PlanService.upgradeMessage("ai_listening") };
      this.notify();
      return;
    }
    this.isListening = newState;
    if (this.isListening) {
      this.sessionStartedAt = Date.now();
      this.sessionNotice = null;
    } else {
      this.sessionStartedAt = null;
      this.interimTranscript = "";
    }
    setTimeout(() => {
      AuditLogger.log({
        action: this.isListening ? "AI_LISTENING_STARTED" : "AI_LISTENING_PAUSED",
        resource: "Speech-to-Text Pipeline"
      }).catch(() => {
      });
    }, 0);
    eventBus.emit("ai:listening_changed", newState);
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
    this.interimTranscript = text || "";
    eventBus.emit("ai:interim", {
      text: this.interimTranscript,
      speaker: "Senior Pastor",
      timestamp: (/* @__PURE__ */ new Date()).toLocaleTimeString()
    });
  }
  addTranscriptSegment(segment) {
    this.interimTranscript = "";
    this.transcriptSegments.push(segment);
    if (this.transcriptSegments.length > this.maxTranscriptSegments) {
      this.transcriptSegments.shift();
    }
    eventBus.emit("ai:transcript_added", segment);
    this.notify();
  }
  addDetectedScripture(detection) {
    if (!detection || !detection.reference) return;
    if (detection.isCorrection && detection.supersededRef) {
      this.detectedScriptures.forEach((item) => {
        if (item.reference.toLowerCase() === detection.supersededRef.toLowerCase()) {
          item.status = "superseded";
        }
      });
    }
    const exists = this.detectedScriptures.find(
      (d) => d.reference.toLowerCase() === detection.reference.toLowerCase() && d.status !== "superseded"
    );
    if (exists) {
      const wasLive = exists.status === "live";
      exists.confidence = Math.max(exists.confidence, detection.confidence);
      exists.timestamp = detection.timestamp;
      this.notify();
      if (!wasLive && this.autopilotMode === "Automatic" && exists.confidence >= this.autoApproveThreshold) {
        eventBus.emit("scripture:ready", {
          event: "SCRIPTURE_READY",
          reference: exists.reference,
          translation: exists.translation || "WEB",
          text: exists.text,
          confidence: exists.confidence / 100,
          action: "LIVE",
          latencyMs: exists.telemetry?.totalProcessingMs || 0
        });
        exists.status = "live";
        setTimeout(() => {
          AuditLogger.log({
            action: "AI_SCRIPTURE_SENT_LIVE",
            resource: exists.reference,
            details: `Confidence: ${exists.confidence}%, Mode: ${this.autopilotMode}`
          }).catch(() => {
          });
        }, 0);
        this.notify();
      }
      return;
    }
    this.detectedScriptures.unshift(detection);
    if (this.detectedScriptures.length > this.maxDetectedScriptures) {
      this.detectedScriptures.pop();
    }
    eventBus.emit("ai:scripture_detected", detection);
    const action = this.autopilotMode === "Automatic" && detection.confidence >= this.autoApproveThreshold ? "LIVE" : this.autopilotMode === "Assisted" || this.autopilotMode === "Automatic" ? "PREVIEW" : "NONE";
    eventBus.emit("scripture:ready", {
      event: "SCRIPTURE_READY",
      reference: detection.reference,
      translation: detection.translation || "WEB",
      text: detection.text,
      confidence: detection.confidence / 100,
      action,
      latencyMs: detection.telemetry?.totalProcessingMs || 0
    });
    if (action === "LIVE") {
      detection.status = "live";
      setTimeout(() => {
        AuditLogger.log({
          action: "AI_SCRIPTURE_SENT_LIVE",
          resource: detection.reference,
          details: `Confidence: ${detection.confidence}%, Mode: ${this.autopilotMode}`
        }).catch(() => {
        });
      }, 0);
    } else {
      eventBus.emit("toast:notify", {
        type: "info",
        title: "Scripture Detected",
        message: `${detection.reference} (${detection.confidence.toFixed(1)}% confidence)`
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
    eventBus.emit("ai:micro_note", event);
    this.notify();
  }
  setNotes(newNotes) {
    if (Array.isArray(newNotes)) {
      this.notes = newNotes;
      eventBus.emit("ai:notes_updated", this.notes);
      this.notify();
    }
  }
  setSummary(newSummary) {
    if (newSummary && typeof newSummary === "object") {
      this.summary = { ...this.summary, ...newSummary };
      eventBus.emit("ai:summary_updated", this.summary);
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
    this.transcriptSegments = [];
    this.interimTranscript = "";
    this.notify();
  }
  clearDetections() {
    this.detectedScriptures = [];
    this.notify();
  }
  toggleListening() {
    this.setListening(!this.isListening);
    eventBus.emit("toast:notify", {
      type: this.isListening ? "success" : "info",
      title: this.isListening ? "AI Listening Active" : "AI Listening Paused",
      message: this.isListening ? "Real-time audio processing active (<=300ms SLA)." : "AI audio capture paused."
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
    if (!requirePermission("can_manage_ai", "change the AI autopilot mode")) return;
    this.autopilotMode = mode;
    if (mode === "Emergency") {
      liveStore.triggerEmergency();
    }
    setTimeout(() => {
      AuditLogger.log({
        action: "AUTOPILOT_MODE_CHANGED",
        resource: mode
      }).catch(() => {
      });
    }, 0);
    this.notify();
  }
  previewScripture(detectionId) {
    const item = this.detectedScriptures.find((d) => d.id === detectionId);
    if (!item) return;
    liveStore.setPreview({
      type: "scripture",
      title: `${item.reference} (${item.translation || "WEB"})`,
      reference: item.reference,
      text: item.text,
      subtitle: `AI Detected (${item.confidence}% \xB7 ${item.type || item.method})`,
      speakerNotes: `Detected from speech at ${item.timestamp}. Match strategy: ${item.type || item.method}`
    }, "AI Detection Queue");
  }
  sendScriptureLive(detectionId, source = "Operator Approval") {
    const item = this.detectedScriptures.find((d) => d.id === detectionId);
    if (!item) return;
    item.status = "live";
    liveStore.goLive({
      type: "scripture",
      title: `${item.reference} (${item.translation || "WEB"})`,
      reference: item.reference,
      text: item.text,
      subtitle: `AI Detected (${item.confidence}% \xB7 ${item.type || item.method})`,
      speakerNotes: `Detected from speech at ${item.timestamp}. Approved by ${source}`
    }, "AI Detection Queue");
    setTimeout(() => {
      AuditLogger.log({
        action: "AI_SCRIPTURE_SENT_LIVE",
        resource: item.reference,
        details: `Confidence: ${item.confidence}%, Mode: ${this.autopilotMode}`
      }).catch(() => {
      });
    }, 0);
    this.notify();
  }
  rejectScripture(detectionId) {
    const index = this.detectedScriptures.findIndex((d) => d.id === detectionId);
    if (index >= 0) {
      const [rejected] = this.detectedScriptures.splice(index, 1);
      setTimeout(() => {
        AuditLogger.log({
          action: "AI_SCRIPTURE_REJECTED",
          resource: rejected.reference
        }).catch(() => {
        });
      }, 0);
      this.notify();
    }
  }
  addDetectedSong(songMatch) {
    if (!songMatch) return;
    const exists = this.detectedSongs.some((s) => s.title.toLowerCase() === songMatch.song.title.toLowerCase());
    if (!exists) {
      this.detectedSongs.unshift({
        id: "det_song_" + Date.now(),
        title: songMatch.song.title,
        artist: songMatch.song.artist,
        confidence: songMatch.confidence,
        matchedPhrase: songMatch.matchedPhrase,
        sectionLabel: songMatch.matchedSection?.label || "Lyrics",
        rawMatch: songMatch
      });
      eventBus.emit("toast:notify", {
        type: "info",
        title: "Worship Song Detected",
        message: `Matched "${songMatch.song.title}" (${songMatch.confidence.toFixed(1)}% confidence)`
      });
      this.notify();
    }
  }
  cueDetectedSong(songId) {
    const item = this.detectedSongs.find((s) => s.id === songId);
    if (!item) return;
    liveStore.setPreview({
      type: "song",
      title: item.title,
      subtitle: `${item.artist || "Worship"} \xB7 ${item.sectionLabel}`,
      content: `[${item.sectionLabel}]
${item.matchedPhrase}`,
      reference: `${item.title} (${item.sectionLabel})`
    });
    eventBus.emit("toast:notify", {
      type: "success",
      title: "Song Staged",
      message: `Cued "${item.title}" into Preview Stage.`
    });
  }
  dismissDetectedSong(songId) {
    this.detectedSongs = this.detectedSongs.filter((s) => s.id !== songId);
    this.notify();
  }
};
var aiStore = new AIStore();

export {
  latencyTelemetry,
  aiStore
};

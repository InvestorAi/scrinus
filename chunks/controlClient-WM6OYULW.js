import {
  controlKeyHeaders,
  withControlKey
} from "./chunk-U43A6HKA.js";
import {
  resolveAccountsBaseUrl
} from "./chunk-RIXMJLDM.js";
import "./chunk-7FMVIUOA.js";
import {
  aiStore
} from "./chunk-PNVBVL7W.js";
import {
  presentationStore
} from "./chunk-2NRMSRJ2.js";
import {
  bibleStore
} from "./chunk-7LQO5T5Z.js";
import "./chunk-KKBHEQJE.js";
import "./chunk-G6FHKNE6.js";
import {
  liveStore
} from "./chunk-OEZO4POO.js";
import {
  eventBus
} from "./chunk-OQGNCKKR.js";
import {
  db
} from "./chunk-B6N4K7NU.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/remote/controlClient.js
var started = false;
function apiUrl(path) {
  return `${resolveAccountsBaseUrl()}${path}`;
}
function post(path, body) {
  fetch(apiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...controlKeyHeaders() },
    body: JSON.stringify(body || {})
  }).catch(() => {
  });
}
function liveSummary() {
  const s = liveStore.getState();
  return {
    title: s.currentLive?.title || s.currentLive?.reference || null,
    type: s.currentLive?.type || null,
    blackout: s.isBlackout,
    clear: s.isClear,
    frozen: s.isFrozen,
    logo: s.isLogo,
    emergency: s.isEmergency,
    preview: s.currentPreview?.title || s.currentPreview?.reference || null
  };
}
async function resolveVerse(params) {
  if (params.verse && params.verse.text) return params.verse;
  if (params.id) {
    const verses = await db.getAll(TABLE_NAMES.BIBLE_VERSES);
    const hit = verses.find((v) => v.id === params.id);
    if (hit) return { id: hit.id, reference: hit.reference, translation: hit.translation || "WEB", text: hit.text };
    const customs = await db.getAll(TABLE_NAMES.CUSTOM_SCRIPTURES);
    const custom = customs.find((c) => c.id === params.id);
    if (custom) return { id: custom.id, reference: custom.reference, translation: custom.translation, text: custom.text, notes: custom.notes };
    return null;
  }
  if (params.reference) {
    const results = await bibleStore.search(params.reference);
    if (!results.length) return null;
    return results.find((r) => r.reference.toLowerCase() === params.reference.toLowerCase()) || results[0];
  }
  return null;
}
async function execute(action, params) {
  switch (action) {
    case "live.transition":
      liveStore.goLive(null, "Control API");
      return liveSummary();
    case "live.black":
      liveStore.toggleBlackout();
      return liveSummary();
    case "live.clear":
      liveStore.toggleClear();
      return liveSummary();
    case "live.freeze":
      liveStore.toggleFreeze();
      return liveSummary();
    case "live.emergency":
      liveStore.triggerEmergency();
      return liveSummary();
    // Slide stepping for the phone clicker (2026-12-05): these call the
    // app's OWN existing stepping functions — the same ones the Space /
    // Shift+Space keys, the mega menu and the broadcast bar use. At the
    // first/last slide they are honest no-ops (moved: false).
    case "presentation.next": {
      const before = presentationStore.getState().activeSlideIndex;
      presentationStore.nextSlide();
      const after = presentationStore.getState().activeSlideIndex;
      return { ...liveSummary(), slide: after + 1, slides: presentationStore.getState().currentPresentation.slides.length, moved: after !== before };
    }
    case "presentation.previous": {
      const before = presentationStore.getState().activeSlideIndex;
      presentationStore.previousSlide();
      const after = presentationStore.getState().activeSlideIndex;
      return { ...liveSummary(), slide: after + 1, slides: presentationStore.getState().currentPresentation.slides.length, moved: after !== before };
    }
    case "bible.search": {
      const results = await bibleStore.search(params.query || "");
      return results.slice(0, 25);
    }
    case "bible.preview": {
      const verse = await resolveVerse(params);
      if (!verse) throw new Error("verse_not_found");
      bibleStore.previewVerse(verse);
      return { preview: verse.reference };
    }
    case "bible.live": {
      const verse = await resolveVerse(params);
      if (!verse) throw new Error("verse_not_found");
      bibleStore.sendVerseLive(verse);
      return liveSummary();
    }
    case "ai.listening.toggle": {
      const target = typeof params.listening === "boolean" ? params.listening : !aiStore.getState().isListening;
      aiStore.setListening(target);
      return { listening: aiStore.getState().isListening };
    }
    case "ai.detections":
      return aiStore.getState().detectedScriptures.map((d) => ({
        id: d.id,
        reference: d.reference,
        text: d.text,
        confidence: d.confidence,
        status: d.status
      }));
    case "ai.detections.approve":
      aiStore.sendScriptureLive(params.id, "Control API");
      return liveSummary();
    case "ai.transcript": {
      const state = aiStore.getState();
      const segments = state.transcriptSegments.slice(-50);
      return {
        listening: state.isListening,
        segments,
        text: segments.map((s) => s.text || "").join(" ")
      };
    }
    default:
      throw new Error("unknown_action");
  }
}
var lastLiveTitle = null;
var lastEmergency = false;
var lastDetectionCount = 0;
var pushTimer = null;
function pushState() {
  const ai = aiStore.getState();
  post("/api/v1/console/state", {
    live: liveSummary(),
    ai: {
      listening: ai.isListening,
      autopilot_mode: ai.autopilotMode,
      detections_pending: ai.detectedScriptures.filter((d) => d.status !== "live").length
    }
  });
}
function forwardEvents() {
  const s = liveStore.getState();
  const title = s.currentLive?.title || s.currentLive?.reference || null;
  if (title && title !== lastLiveTitle) {
    post("/api/v1/console/event", { name: "presentation.live", payload: { title } });
  }
  if (s.isEmergency && !lastEmergency) {
    post("/api/v1/console/event", { name: "emergency.triggered", payload: {} });
  }
  lastLiveTitle = title;
  lastEmergency = s.isEmergency;
  const detections = aiStore.getState().detectedScriptures;
  if (detections.length > lastDetectionCount) {
    const newest = detections[detections.length - 1];
    post("/api/v1/console/event", {
      name: "scripture.detected",
      payload: { reference: newest.reference, confidence: newest.confidence }
    });
  }
  lastDetectionCount = detections.length;
}
function scheduleSync() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    pushState();
    forwardEvents();
  }, 800);
}
var PROBE_BACKOFF_MS = [3e3, 6e3, 12e3, 24e3, 3e4];
var probeAttempts = 0;
var retryScheduled = false;
var failureNoticeShown = false;
function surfaceProbeFailure(base) {
  if (failureNoticeShown) return;
  failureNoticeShown = true;
  const where = base || "this origin";
  console.warn(`[SCRINUS API] Control API: could not reach the Scrinus server at ${where} after ${PROBE_BACKOFF_MS.length + 1} attempts \u2014 external control is off for this session. The app itself is unaffected.`);
  eventBus.emit("toast:notify", {
    type: "warning",
    title: "Control Connection Unavailable",
    message: "Could not reach the Scrinus server, so external control (Stream Deck, companions) is off for now. The app works normally \u2014 reloading the page tries again."
  });
}
async function initControlClient() {
  if (started) return;
  const base = resolveAccountsBaseUrl();
  try {
    const probe = await fetch(`${base}/api/v1/health`);
    if (!probe.ok) throw new Error(`probe HTTP ${probe.status}`);
    const health = await probe.json();
    if (health.service !== "scrinus" || health.api !== "v1") {
      started = true;
      return;
    }
  } catch (e) {
    if (probeAttempts < PROBE_BACKOFF_MS.length && !retryScheduled) {
      const delay = PROBE_BACKOFF_MS[probeAttempts];
      probeAttempts++;
      retryScheduled = true;
      setTimeout(() => {
        retryScheduled = false;
        initControlClient();
      }, delay);
    } else if (!retryScheduled) {
      started = true;
      surfaceProbeFailure(base);
    }
    return;
  }
  started = true;
  const stream = new EventSource(withControlKey(apiUrl("/api/v1/console/stream")));
  stream.addEventListener("request", async (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch (e) {
      return;
    }
    try {
      const data = await execute(message.action, message.params || {});
      post("/api/v1/console/respond", { id: message.id, ok: true, data });
    } catch (err) {
      post("/api/v1/console/respond", { id: message.id, ok: false, error: err.message || "execution_failed" });
    }
    scheduleSync();
  });
  stream.addEventListener("phone", (event) => {
    try {
      const message = JSON.parse(event.data);
      eventBus.emit("phone:companion", message);
    } catch (e) {
    }
  });
  stream.addEventListener("meeting", (event) => {
    try {
      const message = JSON.parse(event.data);
      eventBus.emit("meeting:companion", message);
    } catch (e) {
    }
  });
  liveStore.subscribe(scheduleSync);
  aiStore.subscribe(scheduleSync);
  pushState();
  forwardEvents();
  post("/api/v1/console/event", { name: "service.started", payload: {} });
  console.log("[SCRINUS API] Control API console connected \u2014 external control is live.");
}
export {
  initControlClient
};

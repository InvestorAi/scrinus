/**
 * SCRINUS Control API — console client (2026-12-03, S3).
 *
 * This module connects the running app to the Scrinus server's /api/v1
 * relay so external tools (Stream Deck, OBS companions, church systems)
 * can drive the REAL live state: transitions, blackout, Bible search,
 * AI detections and transcripts.
 *
 * Server base (2026-12-06 fix): the API base is resolved with the SAME
 * logic the transcription relays use (resolveAccountsBaseUrl: operator
 * override → scrinus.onrender.com on the public site → the configured
 * meetings URL → same origin). The probe previously fetched a RELATIVE
 * /api/v1/health, which on the public site hit the static site's own
 * origin — where no API exists — and 404-retried in a loop (owner's
 * live console log). If the resolved server answers but is not a
 * Scrinus server, this module stays completely inert; if it cannot be
 * reached, the probe retries on a bounded backoff (the server may be
 * asleep) and then stops, surfacing ONE honest notice — never a loop.
 */

import { consoleAuthHeaders, mintStreamToken, withStreamToken } from '../../core/controlKey.js';
import { resolveAccountsBaseUrl } from '../accounts/accountsClient.js';
import { eventBus } from '../../core/eventBus.js';
import { liveStore } from '../../stores/liveStore.js';
import { presentationStore } from '../../stores/presentationStore.js';
import { bibleStore } from '../../stores/bibleStore.js';
import { aiStore } from '../../stores/aiStore.js';
import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';

let started = false;

/** Absolute API URL on the resolved Scrinus server base. */
function apiUrl(path) {
  return `${resolveAccountsBaseUrl()}${path}`;
}

function post(path, body) {
  fetch(apiUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...consoleAuthHeaders() },
    body: JSON.stringify(body || {})
  }).catch(() => {});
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
    if (hit) return { id: hit.id, reference: hit.reference, translation: hit.translation || 'WEB', text: hit.text };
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
    case 'live.transition':
      liveStore.goLive(null, 'Control API');
      return liveSummary();
    case 'live.black':
      liveStore.toggleBlackout();
      return liveSummary();
    case 'live.clear':
      liveStore.toggleClear();
      return liveSummary();
    case 'live.freeze':
      liveStore.toggleFreeze();
      return liveSummary();
    case 'live.emergency':
      liveStore.triggerEmergency();
      return liveSummary();
    // Slide stepping for the phone clicker (2026-12-05): these call the
    // app's OWN existing stepping functions — the same ones the Space /
    // Shift+Space keys, the mega menu and the broadcast bar use. At the
    // first/last slide they are honest no-ops (moved: false).
    case 'presentation.next': {
      const before = presentationStore.getState().activeSlideIndex;
      presentationStore.nextSlide();
      const after = presentationStore.getState().activeSlideIndex;
      return { ...liveSummary(), slide: after + 1, slides: presentationStore.getState().currentPresentation.slides.length, moved: after !== before };
    }
    case 'presentation.previous': {
      const before = presentationStore.getState().activeSlideIndex;
      presentationStore.previousSlide();
      const after = presentationStore.getState().activeSlideIndex;
      return { ...liveSummary(), slide: after + 1, slides: presentationStore.getState().currentPresentation.slides.length, moved: after !== before };
    }
    case 'bible.search': {
      const results = await bibleStore.search(params.query || '');
      return results.slice(0, 25);
    }
    case 'bible.preview': {
      const verse = await resolveVerse(params);
      if (!verse) throw new Error('verse_not_found');
      bibleStore.previewVerse(verse);
      return { preview: verse.reference };
    }
    case 'bible.live': {
      const verse = await resolveVerse(params);
      if (!verse) throw new Error('verse_not_found');
      bibleStore.sendVerseLive(verse);
      return liveSummary();
    }
    case 'ai.listening.toggle': {
      const target = typeof params.listening === 'boolean' ? params.listening : !aiStore.getState().isListening;
      aiStore.setListening(target);
      return { listening: aiStore.getState().isListening };
    }
    case 'ai.detections':
      return aiStore.getState().detectedScriptures.map((d) => ({
        id: d.id,
        reference: d.reference,
        text: d.text,
        confidence: d.confidence,
        status: d.status
      }));
    case 'ai.detections.approve':
      aiStore.sendScriptureLive(params.id, 'Control API');
      return liveSummary();
    case 'ai.transcript': {
      const state = aiStore.getState();
      const segments = state.transcriptSegments.slice(-50);
      return {
        listening: state.isListening,
        segments,
        text: segments.map((s) => s.text || '').join(' ')
      };
    }
    default:
      throw new Error('unknown_action');
  }
}

// --- State + event forwarding -------------------------------------------
let lastLiveTitle = null;
let lastEmergency = false;
let lastDetectionCount = 0;
let pushTimer = null;

function pushState() {
  const ai = aiStore.getState();
  post('/api/v1/console/state', {
    live: liveSummary(),
    ai: {
      listening: ai.isListening,
      autopilot_mode: ai.autopilotMode,
      detections_pending: ai.detectedScriptures.filter((d) => d.status !== 'live').length
    }
  });
}

function forwardEvents() {
  const s = liveStore.getState();
  const title = s.currentLive?.title || s.currentLive?.reference || null;
  if (title && title !== lastLiveTitle) {
    post('/api/v1/console/event', { name: 'presentation.live', payload: { title } });
  }
  if (s.isEmergency && !lastEmergency) {
    post('/api/v1/console/event', { name: 'emergency.triggered', payload: {} });
  }
  lastLiveTitle = title;
  lastEmergency = s.isEmergency;

  const detections = aiStore.getState().detectedScriptures;
  if (detections.length > lastDetectionCount) {
    const newest = detections[detections.length - 1];
    post('/api/v1/console/event', {
      name: 'scripture.detected',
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

// Bounded probe backoff (2026-12-06): the Scrinus server may be
// asleep (free-tier hosting wakes in ~a minute), so a failed probe
// retries on a growing delay — 3s, 6s, 12s, 24s, 30s — and then STOPS.
// When it stops it surfaces exactly ONE notice (toast + one console
// line). The previous shape (relative-URL probe against the site
// origin + flat 15s retries) spammed the console with 404s and never
// reached the real server from the public site at all.
const PROBE_BACKOFF_MS = [3000, 6000, 12000, 24000, 30000];
let probeAttempts = 0;
let retryScheduled = false;
let failureNoticeShown = false;

function surfaceProbeFailure(base) {
  if (failureNoticeShown) return;
  failureNoticeShown = true;
  const where = base || 'this origin';
  console.warn(`[SCRINUS API] Control API: could not reach the Scrinus server at ${where} after ${PROBE_BACKOFF_MS.length + 1} attempts — external control is off for this session. The app itself is unaffected.`);
  eventBus.emit('toast:notify', {
    type: 'warning',
    title: 'Control Connection Unavailable',
    message: 'Could not reach the Scrinus server, so external control (Stream Deck, companions) is off for now. The app works normally — reloading the page tries again.'
  });
}

export async function initControlClient() {
  if (started) return;
  const base = resolveAccountsBaseUrl();
  try {
    const probe = await fetch(`${base}/api/v1/health`);
    if (!probe.ok) throw new Error(`probe HTTP ${probe.status}`);
    const health = await probe.json();
    // Health is intentionally minimal since the E5 fix ({ ok: true });
    // older servers answer with the full { service, api } shape. Either
    // proves a Scrinus server answered.
    if (!(health.ok === true || (health.service === 'scrinus' && health.api === 'v1'))) {
      // Definitively a different server answered: stay inert, silently,
      // and do not retry — this deployment simply has no Control API.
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
      // Backoff exhausted: stop, and say so exactly once.
      started = true;
      surfaceProbeFailure(base);
    }
    return;
  }
  started = true;

  // Console stream (audit S1, 2026-12-06): EventSource cannot set
  // headers, so the stream URL carries a short-lived stream token —
  // never the master control key. The token is minted with the header
  // key, refreshed before it expires (~10 min), and re-minted whenever
  // the stream closes so a dropped/rejected connection recovers.
  let stream = null;
  let streamRefreshTimer = null;
  let streamReconnectTimer = null;

  const attachStreamHandlers = (es) => {
  es.addEventListener('request', async (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch (e) {
      return;
    }
    try {
      const data = await execute(message.action, message.params || {});
      post('/api/v1/console/respond', { id: message.id, ok: true, data });
    } catch (err) {
      post('/api/v1/console/respond', { id: message.id, ok: false, error: err.message || 'execution_failed' });
    }
    scheduleSync();
  });

  // Phone Companion events (pairing claims, incoming phone media) are
  // re-published on the app event bus for the Remote view's panel.
  es.addEventListener('phone', (event) => {
    try {
      const message = JSON.parse(event.data);
      eventBus.emit('phone:companion', message);
    } catch (e) {
      /* malformed phone event — ignore */
    }
  });

  // Meeting events (participants joining/leaving, meeting ended) are
  // re-published the same way for the Remote view's Meetings panel.
  es.addEventListener('meeting', (event) => {
    try {
      const message = JSON.parse(event.data);
      eventBus.emit('meeting:companion', message);
    } catch (e) {
      /* malformed meeting event — ignore */
    }
  });
  };

  const openStream = async () => {
    const minted = await mintStreamToken(base);
    const es = new EventSource(withStreamToken(apiUrl('/api/v1/console/stream'), minted && minted.token));
    stream = es;
    attachStreamHandlers(es);
    es.addEventListener('error', () => {
      // EventSource retries transient drops itself with the same URL;
      // a CLOSED stream (e.g. the stream token expired and the server
      // answered 401) never recovers that way — re-mint and reopen.
      if (es.readyState === EventSource.CLOSED && stream === es && !streamReconnectTimer) {
        streamReconnectTimer = setTimeout(() => {
          streamReconnectTimer = null;
          openStream();
        }, 5000);
      }
    });
    if (minted && minted.expiresInSeconds > 60) {
      // Refresh shortly before expiry so the live console channel never
      // rides an expired token.
      if (streamRefreshTimer) clearTimeout(streamRefreshTimer);
      streamRefreshTimer = setTimeout(() => {
        if (stream === es) {
          try { es.close(); } catch (e) { /* already closed */ }
          openStream();
        }
      }, (minted.expiresInSeconds - 60) * 1000);
    }
  };
  openStream();

  liveStore.subscribe(scheduleSync);
  aiStore.subscribe(scheduleSync);
  pushState();
  forwardEvents();
  post('/api/v1/console/event', { name: 'service.started', payload: {} });
  console.log('[SCRINUS API] Control API console connected — external control is live.');
}

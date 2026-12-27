/**
 * SCRINUS Pre-Flight System Check
 * Operational verification before service starts.
 *
 * Production rule (2026-12-04): every check here measures something real on
 * this workstation — database contents, browser capabilities, permission
 * states, network state. The previous version displayed a fixed list of
 * invented "all OK" statuses (fake dB readings, fake song counts, displays
 * "connected" that the browser cannot possibly detect). Where the browser
 * genuinely cannot verify something (e.g. which HDMI displays are plugged
 * in), the check says so instead of claiming success.
 *
 * Design pass WS2 (2026-12-04) — the "notifications panel is blank" fix.
 * ROOT CAUSE: the old run() performed EVERY check before calling
 * Modal.open — most expensively `await db.getAll(BIBLE_VERSES)`, which
 * materialized all 62,205 bundled verse rows into memory just to count
 * them. Clicking the bell therefore produced no visible UI for seconds
 * (measured ~4s of dead blank in the verification harness on a fast
 * sandbox disk; far longer on a loaded laptop), reading as a permanently
 * blank panel. Fix: the modal opens IMMEDIATELY with a "Running checks…"
 * state and results swap in when ready; counts use db.count()
 * (IndexedDB store.count()); a failed run surfaces an honest error in
 * the panel; concurrent runs are guarded.
 */

import { appStore } from '../stores/appStore.js';
import { liveStore } from '../stores/liveStore.js';
import { db } from '../database/db.js';
import { TABLE_NAMES } from '../database/schema.js';
import { AccountsClient } from '../features/accounts/accountsClient.js';
import { Modal } from '../components/modal.js';
import { eventBus } from '../core/eventBus.js';
import { buildPreflightChecksHtml, buildPreflightLoadingHtml, buildPreflightErrorHtml } from './preflightHtml.js';
import { PermissionsEngine } from '../core/permissions.js';

let preflightRunning = false;

export class PreflightDiagnostics {
  static init() {
    eventBus.on('preflight:open', () => this.run());
  }

  static async run() {
    if (preflightRunning) return;
    preflightRunning = true;
    // Open FIRST, check second: the operator sees the panel respond to
    // the click instantly, whatever the checks cost.
    Modal.open({
      title: 'SCRINUS System Pre-Flight Diagnostics',
      content: buildPreflightLoadingHtml(),
      confirmText: 'Done',
      cancelText: null,
      width: '600px'
    });
    try {
      const checks = await this.computeChecks();
      Modal.updateContent(buildPreflightChecksHtml(checks));
    } catch (e) {
      Modal.updateContent(buildPreflightErrorHtml(e && e.message ? e.message : String(e)));
    } finally {
      preflightRunning = false;
    }
  }

  static async computeChecks() {
    const checks = [];

    // Offline Bible repository — real count from the local database
    // (store.count(): never materialize the 62k-row table to count it)
    try {
      const verseCount = await db.count(TABLE_NAMES.BIBLE_VERSES);
      checks.push({
        name: 'Offline Bible Repository',
        status: verseCount > 0 ? `${verseCount.toLocaleString()} verses indexed locally (offline bank)` : 'No verses found in the local database',
        ok: verseCount > 0
      });
    } catch (e) {
      checks.push({ name: 'Offline Bible Repository', status: 'Local database could not be read', ok: false });
    }

    // Songs & media — real library counts
    try {
      const songCount = await db.count(TABLE_NAMES.SONGS);
      const mediaCount = await db.count(TABLE_NAMES.MEDIA_ASSETS);
      checks.push({
        name: 'Worship Songs & Media Assets',
        status: `${songCount} song(s) and ${mediaCount} media file(s) in your library`,
        ok: true
      });
    } catch (e) {
      checks.push({ name: 'Worship Songs & Media Assets', status: 'Library could not be read', ok: false });
    }

    // Microphone — real capability + permission state
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        checks.push({ name: 'Audio In / Speech Microphone', status: 'This browser does not expose microphone capture', ok: false });
      } else if (navigator.permissions?.query) {
        const perm = await navigator.permissions.query({ name: 'microphone' });
        checks.push({
          name: 'Audio In / Speech Microphone',
          status: perm.state === 'granted' ? 'Microphone permission granted' : perm.state === 'denied' ? 'Microphone permission is BLOCKED in this browser' : 'Available — the browser will ask for permission when listening starts',
          ok: perm.state !== 'denied'
        });
      } else {
        checks.push({ name: 'Audio In / Speech Microphone', status: 'Capture available (permission state not reported by this browser)', ok: true });
      }
    } catch (e) {
      checks.push({ name: 'Audio In / Speech Microphone', status: 'Could not be checked in this browser', ok: false });
    }

    // Transcription readiness — neutral for every role: no provider
    // name, no key status (E2). Listening runs on the platform
    // service when the church is signed in and the platform has a
    // cloud engine switched on; the browser's built-in engine is the
    // local fallback. Ready when either path exists.
    let cloudListening = false;
    let cloudAi = false;
    if (AccountsClient.getSession()?.token) {
      try {
        const status = await AccountsClient.request('/ai/integrations/status');
        cloudListening = !!(status?.configured?.chunked || status?.configured?.streaming);
        cloudAi = !!status?.configured?.generate;
      } catch (e) { /* unreachable: the built-in engine decides below */ }
    }
    const hasBrowserEngine = typeof window !== 'undefined' &&
      !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    const transcriptionReady = cloudListening || hasBrowserEngine;
    checks.push({
      name: 'Transcription',
      status: transcriptionReady ? 'ready' : 'needs attention',
      ok: transcriptionReady
    });
    // Cloud AI readiness — platform state only (sweep, 2026-12-06):
    // the generation service is switched on by the platform owner;
    // no church screen holds or reports a key.
    const canAccessAdmin = PermissionsEngine.hasPermission(appStore.getState().currentUser, 'can_access_admin');
    if (canAccessAdmin) {
      checks.push({
        name: 'Cloud AI (optional)',
        status: cloudAi ? 'Switched on for this platform — cloud summaries available' : 'Not switched on — SCRINUS runs on local intelligence only',
        ok: true
      });
    }

    // Network state — real
    checks.push({
      name: 'Internet Connection',
      status: navigator.onLine ? 'Online (cloud features available)' : 'Offline — SCRINUS continues fully on local data',
      ok: true
    });

    // Camera permission — real permission state, same as microphone.
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        checks.push({ name: 'Camera', status: 'This browser does not expose camera capture', ok: false });
      } else if (navigator.permissions?.query) {
        const perm = await navigator.permissions.query({ name: 'camera' });
        checks.push({
          name: 'Camera',
          status: perm.state === 'granted' ? 'Camera permission granted' : perm.state === 'denied' ? 'Camera permission is BLOCKED in this browser' : 'Available — the browser will ask for permission when a camera starts',
          ok: perm.state !== 'denied'
        });
      } else {
        checks.push({ name: 'Camera', status: 'Capture available (permission state not reported by this browser)', ok: true });
      }
    } catch (e) {
      checks.push({ name: 'Camera', status: 'Could not be checked in this browser', ok: false });
    }

    // Devices present — counts only; labels stay hidden until permission
    // is granted, and the check says exactly that.
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter((d) => d.kind === 'videoinput').length;
        const mics = devices.filter((d) => d.kind === 'audioinput').length;
        const speakers = devices.filter((d) => d.kind === 'audiooutput').length;
        checks.push({
          name: 'Devices Seen by This Browser',
          status: `${cams} camera(s), ${mics} microphone(s), ${speakers} speaker output(s)`,
          ok: cams + mics > 0
        });
      }
    } catch (e) { /* device list unavailable — other checks still stand */ }

    // Connection quality — the browser's own estimate, labelled as an
    // estimate. Streaming needs upload headroom; this never claims a
    // measured speed test.
    try {
      const conn = navigator.connection;
      if (conn && (conn.effectiveType || conn.downlink)) {
        checks.push({
          name: 'Connection Estimate (browser-reported)',
          status: `${conn.effectiveType || 'type unknown'}${conn.downlink ? `, about ${conn.downlink} Mbps down` : ''}${conn.rtt ? `, round-trip about ${conn.rtt} ms` : ''}. Estimate only — test upload before streaming; keep 1.5x headroom over your stream bitrate.`,
          ok: true,
          neutral: true
        });
      } else {
        checks.push({
          name: 'Connection Estimate (browser-reported)',
          status: 'This browser does not report connection quality. Test upload speed before streaming and keep 1.5x headroom over your stream bitrate.',
          ok: true,
          neutral: true
        });
      }
    } catch (e) { /* estimate unavailable */ }

    // Local storage room — real estimate where the browser offers it,
    // so recording/exports do not fail silently on a full disk quota.
    try {
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (est && est.quota) {
          const freeGb = Math.max(0, (est.quota - (est.usage || 0)) / 1073741824);
          checks.push({
            name: 'Local Storage Room',
            status: `About ${freeGb.toFixed(1)} GB free in this browser's storage for recordings and exports`,
            ok: freeGb > 0.2
          });
        }
      }
    } catch (e) { /* storage estimate unavailable */ }

    // Streaming hand-off reminder — neutral, honest: Scrinus prepares
    // destinations/keys, the encoder sends.
    checks.push({
      name: 'Streaming Hand-Off',
      status: 'Scrinus prepares your destinations and keys in Admin. Your streaming software (OBS and similar) sends the picture — you are on air only when it is sending. The hand-off kit on the Livestream page walks through it.',
      ok: true,
      neutral: true
    });

    // Output windows — the browser cannot detect physical displays; say so.
    checks.push({
      name: 'Auditorium / Stage Displays',
      status: 'The browser cannot detect plugged-in displays. Launch the Stage and Main windows from the Outputs view and drag them to your screens.',
      ok: true,
      neutral: true
    });

    // Emergency backup — a real app state
    const live = liveStore.getState();
    checks.push({
      name: 'Emergency Backup Projection',
      status: live.isEmergency ? 'Emergency override is ACTIVE right now' : 'Armed — the Emergency button cuts to the backup slide instantly',
      ok: !live.isEmergency
    });

    // Church profile — real state
    const church = appStore.getState().church;
    checks.push({
      name: 'Church Workspace',
      status: church?.name ? `${church.name} — signed in as ${appStore.getState().currentUser?.name || 'operator'}` : 'No church profile set up yet',
      ok: !!church?.name
    });

    return checks;
  }
}

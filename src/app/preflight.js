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
 */

import { appStore } from '../stores/appStore.js';
import { liveStore } from '../stores/liveStore.js';
import { db } from '../database/db.js';
import { TABLE_NAMES } from '../database/schema.js';
import { TranscriptionSettings } from '../features/ai/groqTranscriber.js';
import { GeminiClient } from '../features/ai/geminiClient.js';
import { Modal } from '../components/modal.js';
import { eventBus } from '../core/eventBus.js';
import { esc } from '../core/html.js';

export class PreflightDiagnostics {
  static init() {
    eventBus.on('preflight:open', () => this.run());
  }

  static async run() {
    const checks = [];

    // Offline Bible repository — real count from the local database
    try {
      const verses = await db.getAll(TABLE_NAMES.BIBLE_VERSES);
      checks.push({
        name: 'Offline Bible Repository',
        status: verses.length > 0 ? `${verses.length.toLocaleString()} verses indexed locally (offline bank)` : 'No verses found in the local database',
        ok: verses.length > 0
      });
    } catch (e) {
      checks.push({ name: 'Offline Bible Repository', status: 'Local database could not be read', ok: false });
    }

    // Songs & media — real library counts
    try {
      const songs = await db.getAll(TABLE_NAMES.SONGS);
      const media = await db.getAll(TABLE_NAMES.MEDIA_ASSETS);
      checks.push({
        name: 'Worship Songs & Media Assets',
        status: `${songs.length} song(s) and ${media.length} media file(s) in your library`,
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

    // AI speech pipeline — real provider configuration
    const provider = TranscriptionSettings.getProvider();
    checks.push({
      name: 'AI Speech & Scripture Detector',
      status: provider === 'groq'
        ? (TranscriptionSettings.hasApiKey() ? 'Groq Whisper selected, key saved' : 'Groq Whisper selected but NO key saved — add it in Super Admin')
        : 'Browser speech recognition selected (Chrome recommended)',
      ok: provider !== 'groq' || TranscriptionSettings.hasApiKey()
    });
    checks.push({
      name: 'Gemini Cloud AI (optional)',
      status: GeminiClient.isAvailable() ? 'API key saved — cloud summaries available' : 'No key saved — SCRINUS runs on local intelligence only',
      ok: true
    });

    // Network state — real
    checks.push({
      name: 'Internet Connection',
      status: navigator.onLine ? 'Online (cloud features available)' : 'Offline — SCRINUS continues fully on local data',
      ok: true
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

    const failures = checks.filter((c) => !c.ok).length;
    const banner = failures === 0
      ? { title: '✓ READY', text: 'Everything SCRINUS can verify on this workstation checks out. Display windows are launched from the Outputs view.' }
      : { title: '⚠ READY WITH NOTES', text: `${failures} item(s) below need attention before the service.` };

    const contentHtml = `
      <div class="preflight-modal-content">
        <div class="preflight-status-banner">
          <div class="preflight-badge"><span>${banner.title}</span></div>
          <p>${banner.text}</p>
        </div>
        <div class="preflight-checklist">
          ${checks
            .map(
              (c) => `
            <div class="preflight-row">
              <span class="preflight-check-icon ${c.ok ? 'ok' : 'warn'}">${c.ok ? '✓' : '⚠'}</span>
              <div class="preflight-check-info">
                <strong>${esc(c.name)}</strong>
                <small>${esc(c.status)}</small>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;

    Modal.open({
      title: 'SCRINUS System Pre-Flight Diagnostics',
      content: contentHtml,
      confirmText: 'Done',
      cancelText: null,
      width: '600px'
    });
  }
}

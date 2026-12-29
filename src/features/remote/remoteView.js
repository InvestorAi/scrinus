/**
 * SCRINUS Mobile & Local Web Remote Controller (PRD §72 & §16)
 * Handheld, high-contrast touch interface for pastors on stage or operators walking the sanctuary.
 * Controls slides, live transitions, blackouts, and countdown timers.
 */

import { liveStore } from '../../stores/liveStore.js';
import { appStore } from '../../stores/appStore.js';
import { timerWidget } from '../tools/timerWidget.js';
import { eventBus } from '../../core/eventBus.js';
import { qrSvg } from '../../core/qrcode.js';
import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { esc } from '../../core/html.js';
import { consoleAuthHeaders } from '../../core/controlKey.js';
import { Modal } from '../../components/modal.js';
import { MeetingSettings } from './meetingSettings.js';
import { OcrEngine } from '../ai/ocrEngine.js';
import { IntakeFiler, suggestIntakeTitle } from './intakeFiler.js';
import { IntakeStore } from './intakeStore.js';
import { PhoneCompanion } from './phoneCompanion.js';
import { resolveAccountsBaseUrl } from '../accounts/accountsClient.js';
import { PlanService } from '../../core/plans.js';

export class RemoteView {

  // EventBus subscription bookkeeping: attachEvents runs on every render,
  // and each run used to stack another set of bus handlers (closures pinning
  // detached DOM) that were never removed. Subscriptions made through
  // _trackedOn are drained at the start of the next attach (audit 2026-12-04).
  static _trackedOn(eventName, fn) {
    if (!this._busUnsubs) this._busUnsubs = [];
    // Was: this._trackedOn(eventName, fn) — infinite self-recursion that
    // threw RangeError on every attach and blanked the whole Remote view
    // (introduced in audit commit 981a313; same defect as the AI Center
    // one fixed 2026-12-04; fixed here 2026-12-04 during the ScrinusMeet
    // rename verification).
    this._busUnsubs.push(eventBus.on(eventName, fn));
  }

  static _resetBusSubs() {
    (this._busUnsubs || []).forEach((u) => { try { u(); } catch (e) {} });
    this._busUnsubs = [];
  }
  static render() {
    const liveState = liveStore.getState();
    const { church } = appStore.getState();

    return `
      <section class="page remote-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">HANDHELD OPERATOR INTERFACE · PRD §72</span>
            <h1>Mobile & Stage Remote Control</h1>
            <p class="subheading">Touch-optimized control room for pastors on stage, wireless presentation remotes, and roaming operators.</p>
          </div>
        </div>

        <div class="remote-layout-grid">
          <!-- Central Handheld Phone Simulator / Controller -->
          <div class="phone-frame-container panel">
            <div class="phone-status-strip">
              <span class="phone-clock">10:30 AM</span>
              <span class="phone-network">● WiFi Connected (Local)</span>
            </div>

            <!-- Active On-Air Monitor in Phone -->
            <div class="phone-live-box">
              <div class="phone-box-header">
                <span class="live-dot-red"><i></i> ON AIR (LIVE)</span>
                <small>${esc(church.name)}</small>
              </div>
              <strong class="phone-live-title" id="remote-live-title">${esc(liveState.live?.title || 'Sanctuary Main Output')}</strong>
              <p class="phone-live-sub" id="remote-live-sub">${esc(liveState.live?.subtitle || 'Live broadcast operational')}</p>
            </div>

            <!-- Staged Next Item in Phone -->
            <div class="phone-preview-box">
              <span class="phone-box-label">NEXT IN PREVIEW</span>
              <strong class="phone-prev-title" id="remote-prev-title">${esc(liveState.preview?.title || 'Next Slide Staged')}</strong>
            </div>

            <!-- Countdown Timer in Phone -->
            <div class="phone-timer-bar">
              <span>SERVICE TIMER:</span>
              <strong id="remote-timer-val">${esc(liveState.activeCountdown?.formatted || '05:00')}</strong>
            </div>

            <!-- Tactile Touch Buttons Grid -->
            <div class="phone-keypad-grid">
              <button class="remote-btn primary-cut-btn" id="remote-btn-cut">
                <span>↵</span>
                <strong>CUT LIVE</strong>
              </button>
              <button class="remote-btn nav-btn" id="remote-btn-undo">
                <span>↩</span>
                <strong>UNDO LIVE CHANGE</strong>
              </button>

              <div class="remote-nav-row">
                <button class="remote-btn nav-btn" id="remote-btn-prev">
                  <span>◄</span>
                  <strong>PREV</strong>
                </button>
                <button class="remote-btn nav-btn primary-next" id="remote-btn-next">
                  <span>►</span>
                  <strong>NEXT</strong>
                </button>
              </div>

              <div class="remote-toggles-row">
                <button class="remote-btn toggle-btn" id="remote-btn-black">
                  <span>⬛</span>
                  <small>Black</small>
                </button>
                <button class="remote-btn toggle-btn" id="remote-btn-clear">
                  <span>◻</span>
                  <small>Clear</small>
                </button>
                <button class="remote-btn toggle-btn" id="remote-btn-timer">
                  <span>⏱</span>
                  <small>5m Timer</small>
                </button>
                <button class="remote-btn toggle-btn danger-touch" id="remote-btn-emergency">
                  <span>⚠️</span>
                  <small>Override</small>
                </button>
              </div>
            </div>
          </div>

          <!-- Pairing & Wireless Info Panel -->
          <div class="remote-info-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">LOCAL ZERO-LATENCY NETWORK</span>
                <h3>Connect Any Phone or Tablet</h3>
              </div>
              <span class="offline-label"><i></i> Local LAN (No Internet Needed)</span>
            </div>

            <div class="qr-connection-mock" id="pc-panel">
              <div class="qr-box" id="pc-qr-box">
                <div class="qr-matrix-sim">
                  <div class="qr-corner top-left"></div>
                  <div class="qr-corner top-right"></div>
                  <div class="qr-corner bottom-left"></div>
                  <span class="qr-brand-mark"><img src="/assets/scrinus-app-icon.png" width="36" height="36" alt="" style="display:block;border-radius:9px" /></span>
                </div>
              </div>
              <div class="qr-instructions">
                <strong>Phone Companion — your phone becomes a camera</strong>
                <p id="pc-status">Generate a pairing code and scan it with any phone on the church Wi-Fi. No app install and no account: the code is created fresh by this installation. The phone can take photos, record video, send any file and stream its camera — everything saves into SCRINUS on this computer, into the Intake below, ready to preview and send live.</p>
                <button class="remote-btn primary-next" id="pc-generate" type="button">Generate Pairing QR ${PlanService.badgeHtml('phone_companion')}</button>
                <p id="pc-code-line" style="display:none;margin-top:10px">Pairing code: <code id="pc-code"></code><br /><small id="pc-pair-url"></small></p>
                <div id="pc-feed-wrap" style="display:none;margin-top:12px">
                  <img id="pc-feed" alt="Phone camera live feed" style="width:100%;border-radius:12px;background:#000" />
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <button class="remote-btn nav-btn" id="pc-feed-live" type="button">Send Feed Live</button>
                    <button class="remote-btn nav-btn" id="pc-frame-live" type="button">Save Current Frame</button>
                  </div>
                </div>
                <div class="pc-intake" style="margin-top:16px;border-top:1px solid var(--border-color,#2a2440);padding-top:12px">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                    <strong>📥 Intake Inbox</strong>
                    <span style="display:flex;gap:6px;flex-wrap:wrap">
                      <button class="remote-btn nav-btn" id="pc-add-file" type="button">Add a photo or file from this computer</button>
                      <input type="file" id="pc-file-input" multiple style="display:none" />
                    </span>
                  </div>
                  <p style="margin-top:6px"><small>Everything a paired phone sends — photos, videos and any other file — lands here, and so do files added from this computer. For a photo of something written (an announcement, a song, lyrics), use <strong>Extract Text</strong>: SCRINUS reads the writing, you check and edit it, then file it to Announcements, Lyrics or Songs.</small></p>
                  <p id="pc-intake-empty" style="margin-top:8px"><small>Nothing received yet. Pair a phone above and send a photo or file — or add one from this computer.</small></p>
                  <div id="pc-media-list" style="margin-top:4px"></div>
                </div>
              </div>
            </div>

            <div class="qr-connection-mock" id="mt-panel" style="margin-top:16px">
              <div class="qr-box" id="mt-qr-box">
                <div class="qr-matrix-sim">
                  <div class="qr-corner top-left"></div>
                  <div class="qr-corner top-right"></div>
                  <div class="qr-corner bottom-left"></div>
                  <span class="qr-brand-mark"><img src="/assets/scrinus-app-icon.png" width="36" height="36" alt="" style="display:block;border-radius:9px" /></span>
                </div>
              </div>
              <div class="qr-instructions">
                <strong>ScrinusMeet — small-group video, on this network or over the internet</strong>
                <p id="mt-status">Sign in to your church account to start a meeting on Scrinus online. People can then join from any phone or laptop with the code or QR — guests need no app install and no account. They appear here as they join.</p>
                ${PlanService.meetingCapMinutes() ? `<p class="plan-meeting-cap-note"><small>Your church is on the Free plan: ScrinusMeet meetings can run up to ${PlanService.meetingCapMinutes()} minutes, and the meeting ends when the limit is reached. Standard, Pro and Founding rooms run up to 2 hours each — open a new room to continue.</small></p>` : ''}
                <div id="mt-location" style="margin:8px 0">
                  <label style="display:flex;gap:8px;align-items:center;margin:4px 0;font-size:14px">
                    <input type="radio" name="mt-loc" id="mt-loc-local" checked />
                    This network (local) — guests on the church Wi-Fi
                  </label>
                  <label style="display:flex;gap:8px;align-items:center;margin:4px 0;font-size:14px">
                    <input type="radio" name="mt-loc" id="mt-loc-internet" />
                    Internet (public server) — guests join from anywhere
                  </label>
                  <p id="mt-loc-hint" style="margin:4px 0"><small></small></p>
                </div>
                <label style="display:flex;gap:8px;align-items:center;margin:8px 0;font-size:14px">
                  <input type="checkbox" id="mt-lobby" />
                  Waiting room — guests wait until you admit them
                </label>
                <button class="remote-btn primary-next" id="mt-create" type="button">Create Meeting</button>
                <button class="remote-btn nav-btn" id="mt-end" type="button" style="display:none">End Meeting</button>
                <p id="mt-code-line" style="display:none;margin-top:10px">Meeting code: <code id="mt-code"></code><br /><small id="mt-join-url"></small><br /><a id="mt-host-join" href="/meet" target="_blank" rel="noopener" style="display:none">Join as host (opens the meeting page with host controls)</a></p>
                <div id="mt-host-controls" style="display:none;margin-top:10px">
                  <div style="display:flex;gap:8px;flex-wrap:wrap">
                    <button class="remote-btn nav-btn" id="mt-lock" type="button">🔓 Lock Meeting</button>
                    <button class="remote-btn nav-btn" id="mt-mute-all" type="button">🔇 Ask All to Mute</button>
                  </div>
                  <p id="mt-recording" style="display:none;margin-top:8px"><small style="color:#ffb4b4">● Someone is recording this meeting (the file is saved on their device).</small></p>
                </div>
                <div id="mt-waiting" style="margin-top:12px"></div>
                <div id="mt-participants" style="margin-top:12px"></div>
                <div id="mt-poll-box" style="display:none;margin-top:14px;border-top:1px solid var(--border-color,#2a2440);padding-top:12px">
                  <strong>Poll</strong>
                  <input type="text" id="mt-poll-question" placeholder="Poll question" maxlength="200" style="width:100%;margin-top:8px" />
                  <textarea id="mt-poll-options" rows="3" placeholder="One option per line (2–5)" style="width:100%;margin-top:8px"></textarea>
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <button class="remote-btn nav-btn" id="mt-poll-create" type="button">Start Poll</button>
                    <button class="remote-btn nav-btn" id="mt-poll-close" type="button" style="display:none">Close Poll</button>
                  </div>
                  <div id="mt-poll-results" style="margin-top:8px"></div>
                </div>
                <div id="mt-chat-box" style="display:none;margin-top:14px;border-top:1px solid var(--border-color,#2a2440);padding-top:12px">
                  <strong>Meeting chat</strong> <small>(live here; people reply from the meeting page)</small>
                  <div id="mt-chat-log" style="max-height:180px;overflow-y:auto;margin-top:8px;font-size:13.5px;line-height:1.55"></div>
                </div>
                <p style="margin-top:10px"><small>ScrinusMeet runs through a SCRINUS server — this computer's, for people on the church network, or your public server (set in Settings → Streaming), for guests joining from anywhere with the link or QR. Small groups (about 2–6 people) work best. A participant's video stays in their own browser; from here you can put their name card on the live output.</small></p>
              </div>
            </div>

            <div class="pairing-security-notes">
              <h4>Security & Operator Guardrails</h4>
              <ul>
                <li><strong>PIN Protection:</strong> Operators enter the church PIN (Default: <code>7777</code>) to unlock live controls.</li>
                <li><strong>Role Permissions:</strong> Pastors receive a simplified "Next/Prev Only" view to prevent accidental blackouts.</li>
                <li><strong>Haptic Feedback:</strong> Supported mobile devices vibrate subtly upon slide changes for confident tactile confirmation.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  static attachEvents(container) {
    this._resetBusSubs();
    // Undo last live change (also bound globally to Ctrl/Cmd+Z in main.js)
    container.querySelector('#remote-btn-undo')?.addEventListener('click', () => {
      if (!liveStore.undo()) {
        eventBus.emit('toast:notify', { type: 'info', title: 'Nothing to Undo', message: 'No earlier live state to go back to.' });
      }
      this.refreshStatus(container);
    });

    // Cut Live — sends the staged preview to the live screen via the
    // store's goLive(). (The old call named a sendPreviewToLive method
    // that never existed, and its success toast fired even when nothing
    // was staged; both fixed 2026-12-04 — goLive emits the real success
    // toast itself, and an empty preview now says so honestly.)
    container.querySelector('#remote-btn-cut')?.addEventListener('click', () => {
      const preview = liveStore.currentPreview;
      if (!preview || preview.type === 'standby') {
        eventBus.emit('toast:notify', { type: 'info', title: 'Nothing Staged', message: 'Stage something in preview first — CUT sends the preview to the live screen.' });
        return;
      }
      liveStore.goLive();
      this.refreshStatus(container);
    });

    // Prev / Next
    container.querySelector('#remote-btn-prev')?.addEventListener('click', () => {
      eventBus.emit('slide:prev');
      this.refreshStatus(container);
    });

    container.querySelector('#remote-btn-next')?.addEventListener('click', () => {
      eventBus.emit('slide:next');
      this.refreshStatus(container);
    });

    // Blackout
    container.querySelector('#remote-btn-black')?.addEventListener('click', () => {
      liveStore.toggleBlackout();
      eventBus.emit('toast:notify', { type: 'info', title: 'Blackout Toggled', message: 'Toggled live blackout.' });
    });

    // Clear
    container.querySelector('#remote-btn-clear')?.addEventListener('click', () => {
      liveStore.toggleClear();
    });

    // 5-min timer
    container.querySelector('#remote-btn-timer')?.addEventListener('click', () => {
      timerWidget.start(300, 'Pre-Service Countdown', 'countdown');
      eventBus.emit('toast:notify', { type: 'info', title: 'Timer Started', message: 'Started 5-minute service countdown.' });
    });

    // Emergency Override
    container.querySelector('#remote-btn-emergency')?.addEventListener('click', () => {
      liveStore.triggerEmergency();
      eventBus.emit('toast:notify', { type: 'danger', title: 'Emergency Override', message: 'Triggered emergency backup display.' });
    });

    // --- Phone Companion (2026-12-03) ---
    // Pairing runs through the local broadcast server (server.js). On any
    // other host the pairing request fails and the panel says so plainly.
    const pcStatus = container.querySelector('#pc-status');
    const pcQrBox = container.querySelector('#pc-qr-box');
    const pcMediaList = container.querySelector('#pc-media-list');
    const shownPhoneMedia = new Set();
    // Shared with the Studio's Phone Camera input: a pairing started in
    // either place is adopted by the other (phoneCompanion.js).
    let pcSession = PhoneCompanion.getSession();

    // --- Intake Inbox (2026-12-04) ---
    // Everything the pairing channel receives — phone photos/videos,
    // any file from the phone's file picker, and desktop uploads riding
    // the same session — is listed here. Filing state (which item went
    // to which collection) is remembered per workspace by IntakeStore.
    const intakeEmptyEl = container.querySelector('#pc-intake-empty');
    const intakeWorkspaceId = () => appStore.getState().church?.id || 'default';
    const formatIntakeSize = (bytes) => {
      if (!bytes && bytes !== 0) return '—';
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    };
    const isIntakeImage = (item) => item.kind === 'photo'
      || (item.kind === 'file' && ((item.mime || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(item.fileName || '')));

    const refreshFiledBadge = (card, itemId) => {
      const badge = card.querySelector('[data-filed-badge]');
      if (!badge) return;
      const filed = IntakeStore.getFiled(intakeWorkspaceId(), itemId);
      if (filed) {
        const label = { songs: 'Songs', lyrics: 'Lyrics', announcements: 'Announcements' }[filed.destination] || filed.destination;
        badge.textContent = `✓ Filed → ${label}`;
        badge.style.display = '';
      } else {
        badge.textContent = '';
        badge.style.display = 'none';
      }
    };

    const closeIntakeModal = () => {
      const backdrop = document.querySelector('.scrinus-modal-backdrop');
      if (backdrop) {
        backdrop.classList.add('closing');
        setTimeout(() => backdrop.remove(), 150);
      }
    };

    // Photo -> text: fetch the stored image, run the OCR engine (Groq
    // vision, else OCR.Space, else an honest no-key notice), then open
    // the editor with the picture, the extracted text and the filing
    // destinations. Manual typing always remains available.
    const openIntakeEditor = async (item, btn) => {
      const originalLabel = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Reading the writing…'; }
      let result = null;
      try {
        const res = await fetch(item.url);
        if (!res.ok) throw new Error('fetch_failed');
        const blob = await res.blob();
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        result = await OcrEngine.extractText({ dataUrl });
      } catch (err) {
        result = { ok: false, code: 'PROVIDER_ERROR', message: 'The picture could not be loaded from the SCRINUS server, so its text could not be read. You can still type the text below.' };
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = originalLabel; }
      }

      const extractedText = result && result.ok ? result.text : '';
      let notice = '';
      if (result && !result.ok && result.code === 'NO_KEY') {
        notice = `<p style="background:rgba(223,101,78,0.1);border:1px solid rgba(223,101,78,0.4);border-radius:8px;padding:10px 12px;line-height:1.5">${esc(result.message)}</p>`;
      } else if (result && !result.ok) {
        notice = `<p style="background:rgba(223,101,78,0.1);border:1px solid rgba(223,101,78,0.4);border-radius:8px;padding:10px 12px;line-height:1.5">${esc(result.message || 'Text extraction failed.')} You can still type or paste the text below.</p>`;
      } else if (result && result.empty) {
        notice = `<p style="background:rgba(255,196,0,0.08);border:1px solid rgba(255,196,0,0.35);border-radius:8px;padding:10px 12px;line-height:1.5">No readable text was found in this picture — nothing has been invented for you. If the writing is there, type it below.</p>`;
      } else if (result && result.ok) {
        notice = `<p style="line-height:1.5"><small>Text read from the picture — check it against the picture and edit anything it got wrong before filing.</small></p>`;
      }

      Modal.open({
        title: 'Text from Photo — Check, Edit, File',
        width: '720px',
        confirmText: null,
        cancelText: 'Close',
        content: `
          <div class="intake-editor">
            <img src="${esc(item.url)}" alt="The uploaded picture" style="width:100%;max-height:260px;object-fit:contain;border-radius:8px;background:#000" />
            <div style="margin-top:10px">${notice}</div>
            <label style="display:block;margin-top:12px">Title
              <input id="intake-title" type="text" maxlength="120" value="${esc(suggestIntakeTitle(extractedText, item.name || 'Untitled'))}" style="width:100%;margin-top:6px" />
            </label>
            <label style="display:block;margin-top:12px">The text
              <textarea id="intake-text" rows="10" placeholder="The words from the picture appear here — or type them yourself." style="width:100%;margin-top:6px;font-family:inherit">${esc(extractedText)}</textarea>
            </label>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
              <button class="primary-button" type="button" data-intake-dest="announcements">Add to Announcements</button>
              <button class="primary-button" type="button" data-intake-dest="lyrics">Add to Lyrics</button>
              <button class="primary-button" type="button" data-intake-dest="songs">Add to Songs</button>
            </div>
            <p style="margin-top:10px"><small>Announcements are filed to the service timeline (Order of Service). Lyrics and Songs are filed to the Songs &amp; Lyrics library — Songs splits the text into verses for presenting; Lyrics keeps it as one block.</small></p>
          </div>`
      });

      document.querySelectorAll('[data-intake-dest]').forEach((destBtn) => {
        destBtn.addEventListener('click', async () => {
          const destination = destBtn.dataset.intakeDest;
          const title = document.getElementById('intake-title')?.value?.trim() || '';
          const text = document.getElementById('intake-text')?.value?.trim() || '';
          if (!text) {
            eventBus.emit('toast:notify', { type: 'warning', title: 'Nothing to File', message: 'The text box is empty — type or paste the words first.' });
            return;
          }
          try {
            let record = null;
            if (destination === 'songs') record = await IntakeFiler.fileAsSong({ title, text });
            else if (destination === 'lyrics') record = await IntakeFiler.fileAsLyrics({ title, text });
            else record = await IntakeFiler.fileAsAnnouncement({ title, text });
            IntakeStore.markFiled(intakeWorkspaceId(), item.id, { destination, title: record.title });
            const card = pcMediaList?.querySelector(`[data-intake-id="${item.id}"]`);
            if (card) refreshFiledBadge(card, item.id);
            closeIntakeModal();
            const where = destination === 'announcements'
              ? 'Find it in Service → Order of Service.'
              : 'Find it in the Songs library.';
            eventBus.emit('toast:notify', { type: 'success', title: `Filed to ${destination === 'songs' ? 'Songs' : destination === 'lyrics' ? 'Lyrics' : 'Announcements'}`, message: `“${record.title}” was saved. ${where}` });
          } catch (err) {
            eventBus.emit('toast:notify', { type: 'danger', title: 'Filing Failed', message: `The text could not be saved: ${err.message}` });
          }
        });
      });
    };

    const addPhoneMediaCard = (item) => {
      if (!pcMediaList || shownPhoneMedia.has(item.id)) return;
      shownPhoneMedia.add(item.id);
      if (intakeEmptyEl) intakeEmptyEl.style.display = 'none';
      const card = document.createElement('div');
      card.className = 'pc-media-card';
      card.dataset.intakeId = item.id;
      card.style.cssText = 'border:1px solid var(--border-color,#2a2440);border-radius:12px;padding:10px;margin-top:8px';
      const kindLabel = item.kind === 'video' ? '🎬 Video' : item.kind === 'file' ? '📎 File' : '📸 Photo';
      const displayName = item.name || (item.kind === 'video' ? 'Phone video' : item.kind === 'file' ? 'File' : 'Phone photo');
      const preview = item.kind === 'photo'
        ? `<img src="${esc(item.url)}" alt="" style="width:100%;border-radius:8px;background:#000" />`
        : item.kind === 'video'
          ? `<video src="${esc(item.url)}" controls style="width:100%;border-radius:8px;background:#000"></video>`
          : isIntakeImage(item)
            ? `<img src="${esc(item.url)}" alt="" style="width:100%;border-radius:8px;background:#000" />`
            : `<div style="border:1px dashed var(--border-color,#453a75);border-radius:8px;padding:18px;text-align:center">📎 ${esc(displayName)}</div>`;
      card.innerHTML = `
        ${preview}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:8px;flex-wrap:wrap">
          <small>${kindLabel} · ${esc(displayName)} · ${esc(formatIntakeSize(item.size))} · ${esc(item.phoneName || 'Phone')} · ${esc(new Date(item.at).toLocaleTimeString())}</small>
          <span style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <span data-filed-badge style="display:none;color:#34d399;font-size:12.5px"></span>
            ${isIntakeImage(item) ? '<button class="remote-btn primary-next" type="button" data-pc-extract>Extract Text</button>' : ''}
            ${item.kind !== 'file' ? '<button class="remote-btn nav-btn" type="button" data-pc-live>Send Live</button><button class="remote-btn nav-btn" type="button" data-pc-save>Save to Library</button>' : ''}
          </span>
        </div>`;
      card.querySelector('[data-pc-live]')?.addEventListener('click', () => {
        liveStore.goLive({
          type: 'media',
          title: item.kind === 'video' ? 'Phone Video' : 'Phone Photo',
          subtitle: `Phone Companion · ${item.phoneName || 'Phone'}`,
          text: item.url,
          bgColor: '#8b5cf6'
        }, 'Phone Companion');
        eventBus.emit('toast:notify', { type: 'success', title: 'Phone Media Live', message: 'Sent the phone capture to the live output.' });
      });
      card.querySelector('[data-pc-save]')?.addEventListener('click', async (e) => {
        await db.set(TABLE_NAMES.MEDIA_ASSETS, {
          id: item.id,
          name: `Phone ${item.kind === 'video' ? 'Video' : 'Photo'} — ${item.phoneName || 'Phone'}`,
          type: item.kind === 'video' ? 'video' : 'image',
          category: 'Phone Companion',
          size: formatIntakeSize(item.size),
          resolution: 'Phone camera',
          color: '#8b5cf6',
          url: item.url
        });
        e.target.textContent = 'Saved ✓';
        e.target.disabled = true;
        eventBus.emit('toast:notify', { type: 'success', title: 'Saved to Library', message: 'The phone capture is now in the Media Library.' });
      });
      card.querySelector('[data-pc-extract]')?.addEventListener('click', (e) => {
        openIntakeEditor(item, e.target);
      });
      refreshFiledBadge(card, item.id);
      pcMediaList.prepend(card);
    };

    const startPcSession = async () => {
      // PLAN GATE (2026-12-06): pairing is a Standard action.
      if (!PlanService.requireFeature('phone_companion', 'pair a phone')) {
        if (pcStatus) pcStatus.textContent = PlanService.upgradeMessage('phone_companion');
        return null;
      }
      if (pcStatus) pcStatus.textContent = 'Generating a fresh pairing code…';
      try {
        const res = await fetch(`${resolveAccountsBaseUrl()}/api/v1/pairing/start`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...consoleAuthHeaders() }, body: '{}' });
        if (!res.ok) throw new Error('server_unavailable');
        pcSession = await res.json();
        PhoneCompanion.setSession(pcSession);
        const pairUrl = `${resolveAccountsBaseUrl() || location.origin}${pcSession.pair_path}`;
        if (pcQrBox) {
          pcQrBox.innerHTML = qrSvg(pairUrl, { moduleSize: 5 });
          pcQrBox.style.background = '#fff';
          pcQrBox.style.borderRadius = '12px';
          pcQrBox.style.padding = '8px';
        }
        const codeEl = container.querySelector('#pc-code');
        const urlEl = container.querySelector('#pc-pair-url');
        if (codeEl) codeEl.textContent = pcSession.code;
        if (urlEl) urlEl.textContent = pairUrl;
        const line = container.querySelector('#pc-code-line');
        if (line) line.style.display = 'block';
        if (pcStatus) pcStatus.textContent = 'Scan the code with the phone camera. The code expires in 10 minutes if unused. Waiting for the phone…';
        // Restore anything this pairing already received (e.g. after a view switch).
        const list = await fetch(`${resolveAccountsBaseUrl()}/api/v1/phone/media-list?code=${pcSession.code}&token=${pcSession.token}`).then((r) => r.json()).catch(() => null);
        if (list && Array.isArray(list.media)) list.media.forEach(addPhoneMediaCard);
        return pcSession;
      } catch (err) {
        pcSession = null;
        if (pcStatus) pcStatus.textContent = 'Could not reach the Scrinus server to start pairing. Pairing runs through the server this console is connected to — check the connection and try again.';
        return null;
      }
    };

    container.querySelector('#pc-generate')?.addEventListener('click', () => { startPcSession(); });

    // Adopt a pairing session started elsewhere (e.g. from the Studio's
    // Phone Camera card): repaint this panel from the shared session so
    // both places show the same code and the same phone.
    if (pcSession) {
      const pairUrl = `${resolveAccountsBaseUrl() || location.origin}${pcSession.pair_path}`;
      if (pcQrBox) {
        pcQrBox.innerHTML = qrSvg(pairUrl, { moduleSize: 5 });
        pcQrBox.style.background = '#fff';
        pcQrBox.style.borderRadius = '12px';
        pcQrBox.style.padding = '8px';
      }
      const codeEl = container.querySelector('#pc-code');
      const urlEl = container.querySelector('#pc-pair-url');
      if (codeEl) codeEl.textContent = pcSession.code;
      if (urlEl) urlEl.textContent = pairUrl;
      const line = container.querySelector('#pc-code-line');
      if (line) line.style.display = 'block';
      const sharedConnected = PhoneCompanion.getConnected();
      if (pcStatus) pcStatus.textContent = sharedConnected
        ? `✓ ${sharedConnected.phoneName} connected. Its photos, videos and live feed will appear here.`
        : 'Pairing already started (here or in the Studio) — scan the code with the phone. Waiting for the phone…';
      if (sharedConnected) {
        const wrap = container.querySelector('#pc-feed-wrap');
        const feed = container.querySelector('#pc-feed');
        if (wrap) wrap.style.display = 'block';
        if (feed) feed.src = `${resolveAccountsBaseUrl()}/api/v1/phone/feed.mjpeg?code=${pcSession.code}&token=${pcSession.token}`;
      }
      fetch(`${resolveAccountsBaseUrl()}/api/v1/phone/media-list?code=${pcSession.code}&token=${pcSession.token}`)
        .then((r) => r.json())
        .then((list) => { if (list && Array.isArray(list.media)) list.media.forEach(addPhoneMediaCard); })
        .catch(() => {});
    }

    // Desktop upload into the same Intake: files chosen on this computer
    // ride the console's own pairing session through the very same
    // server endpoint the phone uses (marked from_console, so the
    // Intake labels them "This computer"). If no pairing session exists
    // yet, one is started first — the same action as Generate Pairing QR.
    const pcFileInput = container.querySelector('#pc-file-input');
    container.querySelector('#pc-add-file')?.addEventListener('click', () => pcFileInput?.click());
    pcFileInput?.addEventListener('change', async () => {
      const files = Array.from(pcFileInput.files || []);
      pcFileInput.value = '';
      if (!files.length) return;
      if (!pcSession) await startPcSession();
      if (!pcSession) {
        eventBus.emit('toast:notify', { type: 'danger', title: 'Upload Unavailable', message: 'Adding files uploads through the Scrinus server this console is connected to — it did not answer, so no pairing session could be started.' });
        return;
      }
      let added = 0;
      for (const file of files) {
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          const kind = file.type.startsWith('image/') ? 'photo' : file.type.startsWith('video/') ? 'video' : 'file';
          const res = await fetch(`${resolveAccountsBaseUrl()}/api/v1/phone/media`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Phone-Token': pcSession.token },
            body: JSON.stringify({ kind, data_url: dataUrl, name: file.name, from_console: true })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.message || 'upload_failed');
          if (data.media) addPhoneMediaCard(data.media);
          added += 1;
        } catch (err) {
          eventBus.emit('toast:notify', { type: 'danger', title: 'Upload Failed', message: `${file.name}: ${err.message}` });
        }
      }
      if (added > 0) {
        eventBus.emit('toast:notify', { type: 'success', title: 'Added to Intake', message: `${added} file${added === 1 ? '' : 's'} added to the Intake Inbox.` });
      }
    });

    this._trackedOn('phone:companion', (message) => {
      if (!message) return;
      if (message.event === 'phone.connected') {
        if (pcStatus) pcStatus.textContent = `✓ ${message.payload.phone_name || 'Phone'} connected. Its photos, videos and live feed will appear here.`;
        if (pcSession && message.payload.code === pcSession.code) {
          const wrap = container.querySelector('#pc-feed-wrap');
          const feed = container.querySelector('#pc-feed');
          if (wrap) wrap.style.display = 'block';
          if (feed) feed.src = `/api/v1/phone/feed.mjpeg?code=${pcSession.code}&token=${pcSession.token}`;
        }
        eventBus.emit('toast:notify', { type: 'success', title: 'Phone Connected', message: `${message.payload.phone_name || 'A phone'} paired with SCRINUS.` });
      }
      if (message.event === 'phone.media') addPhoneMediaCard(message.payload);
    });

    container.querySelector('#pc-feed-live')?.addEventListener('click', () => {
      if (!pcSession) return;
      liveStore.goLive({
        type: 'media',
        title: 'Phone Camera — Live',
        subtitle: 'Phone Companion · Live Feed',
        text: `${resolveAccountsBaseUrl()}/api/v1/phone/feed.mjpeg?code=${pcSession.code}&token=${pcSession.token}`,
        bgColor: '#8b5cf6'
      }, 'Phone Companion');
      eventBus.emit('toast:notify', { type: 'success', title: 'Phone Feed Live', message: 'The phone camera feed is on the live output.' });
    });

    container.querySelector('#pc-frame-live')?.addEventListener('click', async () => {
      if (!pcSession) return;
      try {
        const res = await fetch(`${resolveAccountsBaseUrl()}/api/v1/phone/frame-live`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pcSession.code, token: pcSession.token }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || 'No frame yet');
        addPhoneMediaCard(data.media);
      } catch (err) {
        eventBus.emit('toast:notify', { type: 'info', title: 'No Frame Yet', message: 'Start the live feed on the phone first, then save a frame.' });
      }
    });

    // --- Meetings (2026-12-03; v2 the same day; internet meetings later) ---
    // Rooms are created by a SCRINUS server (server.js). In local mode that
    // is the broadcast server serving this console, and room events arrive
    // over its console channel. In internet mode the room lives on the
    // operator's PUBLIC server (Settings → Streaming → Public Meetings
    // Server URL): every call goes to that base URL and events arrive on
    // the room's host stream, because this console has no console channel
    // there. On a host with no SCRINUS server at all the create request
    // fails and the panel says so plainly, exactly like Phone Companion
    // above. v2: waiting room with admit/deny, lock, mute-all, remove,
    // polls and a live (read-only) chat feed — all enforced by the
    // server; the host token this panel holds IS the host authority.
    const { church: mtChurch } = appStore.getState();
    const mtStatus = container.querySelector('#mt-status');
    const mtQrBox = container.querySelector('#mt-qr-box');
    const mtList = container.querySelector('#mt-participants');
    const mtWaitingBox = container.querySelector('#mt-waiting');
    let mtSession = null;
    let mtLocked = false;
    let mtPoll = null;
    // Free-plan meeting cap timers (2026-12-06): scheduled when a capped
    // meeting is created, cleared whenever the panel resets.
    let mtCapTimers = [];
    const clearMeetingCapTimers = () => {
      mtCapTimers.forEach((t) => clearTimeout(t));
      mtCapTimers = [];
    };
    let mtBase = resolveAccountsBaseUrl(); // the Scrinus server this console is connected to ('' = its own origin); internet mode replaces it with the public meetings URL
    let mtHostStream = null;  // EventSource for internet-mode room events

    const mtApi = (path) => `${mtBase}${path}`;

    const closeMeetingHostStream = () => {
      if (mtHostStream) {
        try { mtHostStream.close(); } catch (e) { /* already closed */ }
        mtHostStream = null;
      }
    };

    const openMeetingHostStream = () => {
      closeMeetingHostStream();
      if (!mtSession || !mtBase) return; // same-origin local mode (empty base) hears events via the console channel
      const stream = new EventSource(mtApi(`/api/v1/meetings/host-stream?code=${encodeURIComponent(mtSession.code)}&host_token=${encodeURIComponent(mtSession.host_token)}`));
      mtHostStream = stream;
      stream.addEventListener('meeting', (event) => {
        try {
          handleMeetingEvent(JSON.parse(event.data));
        } catch (e) {
          /* malformed meeting event — ignore */
        }
      });
      stream.addEventListener('ready', () => refreshMeetingParticipants());
      // No error handler: EventSource retries on its own, and the
      // participants refresh (on events and after every action) keeps the
      // panel honest if the stream drops for good.
    };

    const mtHostPost = async (path, extra = {}) => {
      const res = await fetch(mtApi(path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: mtSession.code, host_token: mtSession.host_token, ...extra })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'request_failed');
      return data;
    };

    // Meeting location choice: internet uses the automatic public
    // meeting house (or an operator override); local stays available.
    const mtLocInternet = container.querySelector('#mt-loc-internet');
    const mtLocHint = container.querySelector('#mt-loc-hint');
    const mtPublicUrl = MeetingSettings.getPublicUrl();
    if (mtLocInternet && !mtPublicUrl) {
      mtLocInternet.disabled = true;
      if (mtLocHint) mtLocHint.innerHTML = '<small>Internet ScrinusMeet is not available from this local host yet. Use local mode for guests on the church Wi-Fi, or open Scrinus online to invite guests from anywhere.</small>';
    } else if (mtLocHint && mtPublicUrl) {
      mtLocHint.innerHTML = `<small>Guests join from <strong>${esc(MeetingSettings.getGuestUrl())}</strong> — the join link and QR open there.</small>`;
    }

    const renderMeetingParticipants = (participants) => {
      if (!mtList) return;
      mtList.innerHTML = '';
      if (!participants.length) {
        const empty = document.createElement('p');
        empty.innerHTML = '<small>No one has joined yet — share the code or QR above.</small>';
        mtList.appendChild(empty);
        return;
      }
      const sorted = [...participants].sort((a, b) => Number(b.hand_raised) - Number(a.hand_raised));
      for (const p of sorted) {
        const row = document.createElement('div');
        row.style.cssText = 'border:1px solid var(--border-color,#2a2440);border-radius:12px;padding:10px;margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap';
        const label = document.createElement('small');
        label.textContent = `${p.hand_raised ? '✋ ' : '👤 '}${p.name}${p.is_host ? ' · host' : ''} · joined ${new Date(p.joined_at).toLocaleTimeString()}`;
        const actions = document.createElement('span');
        actions.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
        const btn = document.createElement('button');
        btn.className = 'remote-btn nav-btn';
        btn.type = 'button';
        btn.textContent = 'Send Name Card Live';
        btn.addEventListener('click', () => {
          liveStore.goLive({
            type: 'service_moment',
            title: p.name,
            subtitle: `Meeting Guest · ${mtSession?.name || 'SCRINUS ScrinusMeet'}`,
            text: p.name,
            bgColor: '#8b5cf6'
          }, 'ScrinusMeet');
          eventBus.emit('toast:notify', { type: 'success', title: 'Name Card Live', message: `${p.name}'s name card is on the live output.` });
        });
        const removeBtn = document.createElement('button');
        removeBtn.className = 'remote-btn nav-btn';
        removeBtn.type = 'button';
        removeBtn.textContent = 'Remove';
        removeBtn.addEventListener('click', async () => {
          try {
            await mtHostPost('/api/v1/meetings/remove', { target_id: p.peer_id });
            eventBus.emit('toast:notify', { type: 'info', title: 'Participant Removed', message: `${p.name} was removed from the meeting.` });
            refreshMeetingParticipants();
          } catch (err) {
            eventBus.emit('toast:notify', { type: 'danger', title: 'Remove Failed', message: err.message });
          }
        });
        actions.appendChild(btn);
        actions.appendChild(removeBtn);
        row.appendChild(label);
        row.appendChild(actions);
        mtList.appendChild(row);
      }
    };

    const renderMeetingWaiting = (waiting) => {
      if (!mtWaitingBox) return;
      mtWaitingBox.innerHTML = '';
      if (!waiting || !waiting.length) return;
      const title = document.createElement('p');
      title.innerHTML = '<small><strong>⏳ Waiting room</strong> — these people are waiting to be admitted:</small>';
      mtWaitingBox.appendChild(title);
      for (const p of waiting) {
        const row = document.createElement('div');
        row.style.cssText = 'border:1px dashed var(--border-color,#453a75);border-radius:12px;padding:10px;margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap';
        const label = document.createElement('small');
        label.textContent = `⏳ ${p.name}`;
        const actions = document.createElement('span');
        actions.style.cssText = 'display:flex;gap:6px';
        const admit = document.createElement('button');
        admit.className = 'remote-btn primary-next';
        admit.type = 'button';
        admit.textContent = 'Admit';
        admit.addEventListener('click', async () => {
          try {
            await mtHostPost('/api/v1/meetings/admit', { target_id: p.peer_id });
            refreshMeetingParticipants();
          } catch (err) {
            eventBus.emit('toast:notify', { type: 'danger', title: 'Admit Failed', message: err.message });
          }
        });
        const deny = document.createElement('button');
        deny.className = 'remote-btn nav-btn';
        deny.type = 'button';
        deny.textContent = 'Deny';
        deny.addEventListener('click', async () => {
          try {
            await mtHostPost('/api/v1/meetings/deny', { target_id: p.peer_id });
            refreshMeetingParticipants();
          } catch (err) {
            eventBus.emit('toast:notify', { type: 'danger', title: 'Deny Failed', message: err.message });
          }
        });
        actions.appendChild(admit);
        actions.appendChild(deny);
        row.appendChild(label);
        row.appendChild(actions);
        mtWaitingBox.appendChild(row);
      }
    };

    const renderMeetingPoll = () => {
      const box = container.querySelector('#mt-poll-results');
      const closeBtn = container.querySelector('#mt-poll-close');
      if (!box) return;
      box.innerHTML = '';
      if (closeBtn) closeBtn.style.display = mtPoll && mtPoll.open ? '' : 'none';
      if (!mtPoll) return;
      const q = document.createElement('p');
      q.innerHTML = `<small><strong>${esc(mtPoll.question)}</strong> · ${mtPoll.total} vote${mtPoll.total === 1 ? '' : 's'}${mtPoll.open ? '' : ' · closed'}</small>`;
      box.appendChild(q);
      mtPoll.options.forEach((option, idx) => {
        const count = mtPoll.counts[idx] || 0;
        const pct = mtPoll.total ? Math.round((count / mtPoll.total) * 100) : 0;
        const line = document.createElement('p');
        line.innerHTML = `<small>${esc(option)} — ${count} (${pct}%)</small>`;
        box.appendChild(line);
      });
    };

    const appendMeetingChat = (message) => {
      const log = container.querySelector('#mt-chat-log');
      if (!log || !message) return;
      const line = document.createElement('div');
      const time = new Date(message.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (message.kind === 'file' && message.file) {
        const fileUrl = message.file.url && message.file.url.startsWith('/') ? mtApi(message.file.url) : message.file.url;
        line.innerHTML = `<strong>${esc(message.name)}</strong> <small>${time}</small> — shared a file: <a href="${esc(fileUrl)}" target="_blank" rel="noopener">${esc(message.file.name)}</a>`;
      } else {
        line.innerHTML = `<strong>${esc(message.name)}</strong> <small>${time}</small> — ${esc(message.text || '')}`;
      }
      log.appendChild(line);
      log.scrollTop = log.scrollHeight;
    };

    const resetMeetingPanel = (statusText) => {
      closeMeetingHostStream();
      clearMeetingCapTimers();
      mtSession = null;
      mtBase = resolveAccountsBaseUrl();
      mtLocked = false;
      mtPoll = null;
      const endBtn = container.querySelector('#mt-end');
      if (endBtn) endBtn.style.display = 'none';
      const line = container.querySelector('#mt-code-line');
      if (line) line.style.display = 'none';
      const controls = container.querySelector('#mt-host-controls');
      if (controls) controls.style.display = 'none';
      const pollBox = container.querySelector('#mt-poll-box');
      if (pollBox) pollBox.style.display = 'none';
      const chatBox = container.querySelector('#mt-chat-box');
      if (chatBox) chatBox.style.display = 'none';
      if (mtList) mtList.innerHTML = '';
      if (mtWaitingBox) mtWaitingBox.innerHTML = '';
      if (mtStatus && statusText) mtStatus.textContent = statusText;
    };

    const refreshMeetingParticipants = async () => {
      if (!mtSession) return;
      try {
        const res = await fetch(mtApi(`/api/v1/meetings/participants?code=${mtSession.code}&host_token=${mtSession.host_token}`));
        if (!res.ok) throw new Error('gone');
        const data = await res.json();
        renderMeetingParticipants(data.participants || []);
        renderMeetingWaiting(data.waiting || []);
        if (data.poll !== undefined) { mtPoll = data.poll; renderMeetingPoll(); }
        if (data.room) {
          mtLocked = !!data.room.locked;
          const lockBtn = container.querySelector('#mt-lock');
          if (lockBtn) lockBtn.textContent = mtLocked ? '🔒 Meeting Locked — Unlock' : '🔓 Lock Meeting';
        }
      } catch (err) {
        resetMeetingPanel('This meeting has ended. Create a new one when you are ready.');
      }
    };

    container.querySelector('#mt-create')?.addEventListener('click', async () => {
      const internet = !!container.querySelector('#mt-loc-internet')?.checked;
      mtBase = internet ? MeetingSettings.getPublicUrl() : resolveAccountsBaseUrl();
      if (internet && !mtBase) {
        if (mtStatus) mtStatus.textContent = 'Internet ScrinusMeet is not available from this local host yet. Use local mode, or open Scrinus online to invite guests from anywhere.';
        return;
      }
      if (mtStatus) mtStatus.textContent = 'Creating the meeting room…';
      try {
        const lobby = !!container.querySelector('#mt-lobby')?.checked;
        // Send the church session only to the Scrinus accounts server
        // itself: starting a meeting there requires sign-in (owner
        // 2026-12-27), and the server applies the plan's meeting
        // length (Free 60 minutes; Standard and above 2 hours). A
        // church-run meeting server never receives the platform
        // session token.
        const sessionToken = PlanService.session()?.token;
        const createHeaders = { 'Content-Type': 'application/json' };
        if (sessionToken && mtBase === (resolveAccountsBaseUrl() || location.origin)) {
          createHeaders.Authorization = `Bearer ${sessionToken}`;
        }
        const res = await fetch(mtApi('/api/v1/meetings/create'), {
          method: 'POST',
          headers: createHeaders,
          body: JSON.stringify({ name: `${mtChurch.name} Meeting`, lobby })
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          const err = new Error(data.message || 'server_unavailable');
          err.code = data.error || '';
          throw err;
        }
        mtSession = await res.json();
        mtLocked = false;
        mtPoll = null;
        renderMeetingPoll();
        // Guest-facing join link + QR: internet rooms open on the
        // Brandavox front door (scrinus.brandavox.com); the Fly meeting
        // server stays behind the scenes. Local rooms keep this
        // console's own address.
        const guestBase = internet ? (MeetingSettings.getGuestUrl() || mtBase) : (mtBase || location.origin);
        const joinUrl = `${guestBase}${mtSession.meeting_path}`;
        if (mtQrBox) {
          mtQrBox.innerHTML = qrSvg(joinUrl, { moduleSize: 5 });
          mtQrBox.style.background = '#fff';
          mtQrBox.style.borderRadius = '12px';
          mtQrBox.style.padding = '8px';
        }
        const codeEl = container.querySelector('#mt-code');
        const urlEl = container.querySelector('#mt-join-url');
        if (codeEl) codeEl.textContent = mtSession.code;
        if (urlEl) urlEl.textContent = joinUrl;
        const hostJoin = container.querySelector('#mt-host-join');
        if (hostJoin) {
          hostJoin.href = `${joinUrl}#h=${mtSession.host_token}`;
          hostJoin.style.display = '';
        }
        const line = container.querySelector('#mt-code-line');
        if (line) line.style.display = 'block';
        const endBtn = container.querySelector('#mt-end');
        if (endBtn) endBtn.style.display = '';
        const controls = container.querySelector('#mt-host-controls');
        if (controls) controls.style.display = 'block';
        const pollBox = container.querySelector('#mt-poll-box');
        if (pollBox) pollBox.style.display = 'block';
        const chatBox = container.querySelector('#mt-chat-box');
        if (chatBox) chatBox.style.display = 'block';
        const chatLog = container.querySelector('#mt-chat-log');
        if (chatLog) chatLog.innerHTML = '';
        const roomMinutes = Math.max(1, Math.round((Number(mtSession.expires_in_seconds) || 7200) / 60));
        if (mtStatus) mtStatus.textContent = mtSession.lobby
          ? `${internet ? 'Internet meeting' : 'Meeting'} is open with a waiting room. People join by scanning the QR code or opening the link; they wait here until you admit them. The room closes ${roomMinutes} minutes after creation, or when the last person leaves, and holds up to 50 people.`
          : `${internet ? 'Internet meeting' : 'Meeting'} is open. People join by scanning the QR code or opening the link${internet ? ' from anywhere, on their own connection' : ''}. The room closes ${roomMinutes} minutes after creation, or when the last person leaves, and holds up to 50 people.`;
        renderMeetingParticipants([]);
        renderMeetingWaiting([]);
        openMeetingHostStream();
        eventBus.emit('toast:notify', { type: 'success', title: 'ScrinusMeet Created', message: `Meeting code ${mtSession.code} is open for people to join.` });
        // FREE PLAN CAP (2026-12-06): a Free church's meeting runs up to
        // the cap in the plan config (60 minutes), then this console ends
        // it and says why. The limit was already stated in the panel and
        // is restated in the status line the moment the meeting opens.
        const capMinutes = PlanService.meetingCapMinutes();
        if (capMinutes) {
          if (mtStatus) mtStatus.textContent += ` Free plan: this meeting can run up to ${capMinutes} minutes.`;
          clearMeetingCapTimers();
          if (capMinutes > 5) {
            mtCapTimers.push(setTimeout(() => {
              eventBus.emit('toast:notify', { type: 'warning', title: 'Meeting Ending Soon', message: `This Free plan meeting ends in 5 minutes (${capMinutes}-minute limit). Standard, Pro and Founding rooms run up to 2 hours each — open a new room to continue.` });
            }, (capMinutes - 5) * 60 * 1000));
          }
          mtCapTimers.push(setTimeout(async () => {
            try { await mtHostPost('/api/v1/meetings/end', {}); } catch (err) { /* the room also expires on its own */ }
            resetMeetingPanel(`The Free plan meeting limit of ${capMinutes} minutes was reached, so the meeting has ended. Standard, Pro and Founding rooms run up to 2 hours each — see Plans & Pricing.`);
            eventBus.emit('toast:notify', { type: 'info', title: 'ScrinusMeet Ended', message: `The Free plan ${capMinutes}-minute meeting limit was reached.` });
          }, capMinutes * 60 * 1000));
        }
      } catch (err) {
        if (mtStatus) mtStatus.textContent = err && err.code === 'sign_in_required'
          ? 'Sign in to your church account to start a meeting. Guests can still join by link or code with no account.'
          : internet
            ? `Could not reach the public meetings server at ${mtBase}. Check your connection and try again.`
            : 'Could not reach the Scrinus server to create the meeting. Meetings run through the server this console is connected to — check the connection and try again.';
        mtBase = resolveAccountsBaseUrl();
      }
    });

    container.querySelector('#mt-end')?.addEventListener('click', async () => {
      if (!mtSession) return;
      try {
        await mtHostPost('/api/v1/meetings/end', {});
      } catch (err) { /* the room also expires on its own; the panel resets either way */ }
      resetMeetingPanel('Meeting ended. Create a new one whenever you are ready.');
      eventBus.emit('toast:notify', { type: 'info', title: 'ScrinusMeet Ended', message: 'The meeting room has been closed.' });
    });

    container.querySelector('#mt-lock')?.addEventListener('click', async (e) => {
      if (!mtSession) return;
      try {
        const data = await mtHostPost('/api/v1/meetings/lock', { locked: !mtLocked });
        mtLocked = data.locked;
        e.target.textContent = mtLocked ? '🔒 Meeting Locked — Unlock' : '🔓 Lock Meeting';
        eventBus.emit('toast:notify', { type: 'info', title: mtLocked ? 'ScrinusMeet Locked' : 'ScrinusMeet Unlocked', message: mtLocked ? 'No new participants can join.' : 'New participants can join again.' });
      } catch (err) {
        eventBus.emit('toast:notify', { type: 'danger', title: 'Lock Failed', message: err.message });
      }
    });

    container.querySelector('#mt-mute-all')?.addEventListener('click', async () => {
      if (!mtSession) return;
      try {
        await mtHostPost('/api/v1/meetings/mute-all', {});
        eventBus.emit('toast:notify', { type: 'info', title: 'Mute Request Sent', message: 'Everyone in the meeting was asked to mute.' });
      } catch (err) {
        eventBus.emit('toast:notify', { type: 'danger', title: 'Mute Request Failed', message: err.message });
      }
    });

    container.querySelector('#mt-poll-create')?.addEventListener('click', async () => {
      if (!mtSession) return;
      const question = container.querySelector('#mt-poll-question')?.value.trim();
      const options = (container.querySelector('#mt-poll-options')?.value || '').split('\n').map((s) => s.trim()).filter(Boolean);
      if (!question || options.length < 2) {
        eventBus.emit('toast:notify', { type: 'info', title: 'Poll Needs More', message: 'Give the poll a question and at least 2 options, one per line.' });
        return;
      }
      try {
        const data = await mtHostPost('/api/v1/meetings/poll/create', { question, options });
        mtPoll = data.poll;
        renderMeetingPoll();
        container.querySelector('#mt-poll-question').value = '';
        container.querySelector('#mt-poll-options').value = '';
        eventBus.emit('toast:notify', { type: 'success', title: 'Poll Started', message: 'Everyone in the meeting can vote now.' });
      } catch (err) {
        eventBus.emit('toast:notify', { type: 'danger', title: 'Poll Failed', message: err.message });
      }
    });

    container.querySelector('#mt-poll-close')?.addEventListener('click', async () => {
      if (!mtSession) return;
      try {
        const data = await mtHostPost('/api/v1/meetings/poll/close', {});
        mtPoll = data.poll;
        renderMeetingPoll();
      } catch (err) {
        eventBus.emit('toast:notify', { type: 'danger', title: 'Close Poll Failed', message: err.message });
      }
    });

    // One handler for room events, fed by the console channel in local
    // mode (controlClient re-publishes as meeting:companion) and by the
    // room's host stream in internet mode — same { event, payload } shape.
    const handleMeetingEvent = (message) => {
      if (!message || !mtSession) return;
      const payload = message.payload || {};
      if (payload.code && payload.code !== mtSession.code) return;
      if (message.event === 'meeting.peer-joined') {
        eventBus.emit('toast:notify', { type: 'success', title: 'ScrinusMeet Guest Joined', message: `${payload.name || 'Someone'} joined the meeting.` });
        if (Array.isArray(payload.participants)) renderMeetingParticipants(payload.participants);
        else refreshMeetingParticipants();
      }
      if (message.event === 'meeting.peer-left') {
        if (Array.isArray(payload.participants)) renderMeetingParticipants(payload.participants);
        else refreshMeetingParticipants();
      }
      if (message.event === 'meeting.waiting-updated') {
        renderMeetingWaiting(payload.waiting || []);
        if ((payload.waiting || []).length) {
          eventBus.emit('toast:notify', { type: 'info', title: 'Waiting Room', message: `${payload.waiting[0].name || 'Someone'} is waiting to join.` });
        }
      }
      if (message.event === 'meeting.chat') {
        appendMeetingChat(payload.message);
      }
      if (message.event === 'meeting.hand') {
        if (Array.isArray(payload.participants)) renderMeetingParticipants(payload.participants);
        if (payload.raised) {
          eventBus.emit('toast:notify', { type: 'info', title: 'Hand Raised', message: `${payload.name || 'Someone'} raised their hand ✋` });
        }
      }
      if (message.event === 'meeting.poll') {
        mtPoll = payload.poll;
        renderMeetingPoll();
      }
      if (message.event === 'meeting.lock') {
        mtLocked = !!payload.locked;
        const lockBtn = container.querySelector('#mt-lock');
        if (lockBtn) lockBtn.textContent = mtLocked ? '🔒 Meeting Locked — Unlock' : '🔓 Lock Meeting';
      }
      if (message.event === 'meeting.recording') {
        const rec = container.querySelector('#mt-recording');
        if (rec) rec.style.display = payload.recording ? 'block' : 'none';
      }
      if (message.event === 'meeting.ended') {
        resetMeetingPanel('This meeting has ended. Create a new one when you are ready.');
      }
    };
    this._trackedOn('meeting:companion', handleMeetingEvent);
  }

  static refreshStatus(container) {
    const liveState = liveStore.getState();
    const liveTitle = container.querySelector('#remote-live-title');
    const liveSub = container.querySelector('#remote-live-sub');
    const prevTitle = container.querySelector('#remote-prev-title');

    if (liveTitle) liveTitle.textContent = liveState.live?.title || 'Sanctuary Main Output';
    if (liveSub) liveSub.textContent = liveState.live?.subtitle || 'Live broadcast operational';
    if (prevTitle) prevTitle.textContent = liveState.preview?.title || 'Next Slide Staged';
  }
}


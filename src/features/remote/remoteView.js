/**
 * KERYX Mobile & Local Web Remote Controller (PRD §72 & §16)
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

export class RemoteView {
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
                <small>${church.name}</small>
              </div>
              <strong class="phone-live-title" id="remote-live-title">${liveState.live?.title || 'Sanctuary Main Output'}</strong>
              <p class="phone-live-sub" id="remote-live-sub">${liveState.live?.subtitle || 'Live broadcast operational'}</p>
            </div>

            <!-- Staged Next Item in Phone -->
            <div class="phone-preview-box">
              <span class="phone-box-label">NEXT IN PREVIEW</span>
              <strong class="phone-prev-title" id="remote-prev-title">${liveState.preview?.title || 'Next Slide Staged'}</strong>
            </div>

            <!-- Countdown Timer in Phone -->
            <div class="phone-timer-bar">
              <span>SERVICE TIMER:</span>
              <strong id="remote-timer-val">${liveState.activeCountdown?.formatted || '05:00'}</strong>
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
                  <span class="qr-brand-mark">K</span>
                </div>
              </div>
              <div class="qr-instructions">
                <strong>Phone Companion — your phone becomes a camera</strong>
                <p id="pc-status">Generate a pairing code and scan it with any phone on the church Wi-Fi. No app install and no account: the code is created fresh by this installation. The phone can take photos, record video and stream its camera — everything saves into KERYX on this computer, ready to preview and send live.</p>
                <button class="remote-btn primary-next" id="pc-generate" type="button">Generate Pairing QR</button>
                <p id="pc-code-line" style="display:none;margin-top:10px">Pairing code: <code id="pc-code"></code><br /><small id="pc-pair-url"></small></p>
                <div id="pc-feed-wrap" style="display:none;margin-top:12px">
                  <img id="pc-feed" alt="Phone camera live feed" style="width:100%;border-radius:12px;background:#000" />
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <button class="remote-btn nav-btn" id="pc-feed-live" type="button">Send Feed Live</button>
                    <button class="remote-btn nav-btn" id="pc-frame-live" type="button">Save Current Frame</button>
                  </div>
                </div>
                <div id="pc-media-list" style="margin-top:12px"></div>
              </div>
            </div>

            <div class="qr-connection-mock" id="mt-panel" style="margin-top:16px">
              <div class="qr-box" id="mt-qr-box">
                <div class="qr-matrix-sim">
                  <div class="qr-corner top-left"></div>
                  <div class="qr-corner top-right"></div>
                  <div class="qr-corner bottom-left"></div>
                  <span class="qr-brand-mark">K</span>
                </div>
              </div>
              <div class="qr-instructions">
                <strong>Meetings — small-group video on your church network</strong>
                <p id="mt-status">Create a meeting and people on the church Wi-Fi can join from any phone or laptop with the code or QR — no app install and no account. They appear here as they join.</p>
                <button class="remote-btn primary-next" id="mt-create" type="button">Create Meeting</button>
                <button class="remote-btn nav-btn" id="mt-end" type="button" style="display:none">End Meeting</button>
                <p id="mt-code-line" style="display:none;margin-top:10px">Meeting code: <code id="mt-code"></code><br /><small id="mt-join-url"></small></p>
                <div id="mt-participants" style="margin-top:12px"></div>
                <p style="margin-top:10px"><small>Meetings run through your local KERYX server on the church network — small groups (about 2–6 people) work best. A participant's video stays in their own browser; from here you can put their name card on the live output.</small></p>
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
    // Undo last live change (also bound globally to Ctrl/Cmd+Z in main.js)
    container.querySelector('#remote-btn-undo')?.addEventListener('click', () => {
      if (!liveStore.undo()) {
        eventBus.emit('toast:notify', { type: 'info', title: 'Nothing to Undo', message: 'No earlier live state to go back to.' });
      }
      this.refreshStatus(container);
    });

    // Cut Live
    container.querySelector('#remote-btn-cut')?.addEventListener('click', () => {
      liveStore.sendPreviewToLive();
      this.refreshStatus(container);
      eventBus.emit('toast:notify', { type: 'success', title: 'Cut Live', message: 'Sent staged preview to live display.' });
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
    let pcSession = null;

    const addPhoneMediaCard = (item) => {
      if (!pcMediaList || shownPhoneMedia.has(item.id)) return;
      shownPhoneMedia.add(item.id);
      const card = document.createElement('div');
      card.className = 'pc-media-card';
      card.style.cssText = 'border:1px solid var(--border-color,#2a2440);border-radius:12px;padding:10px;margin-top:8px';
      const thumb = item.kind === 'photo'
        ? `<img src="${esc(item.url)}" alt="" style="width:100%;border-radius:8px;background:#000" />`
        : `<video src="${esc(item.url)}" controls style="width:100%;border-radius:8px;background:#000"></video>`;
      card.innerHTML = `
        ${thumb}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:8px;flex-wrap:wrap">
          <small>${item.kind === 'video' ? '🎬 Video' : '📸 Photo'} · ${esc(item.phoneName || 'Phone')} · ${esc(new Date(item.at).toLocaleTimeString())}</small>
          <span style="display:flex;gap:6px">
            <button class="remote-btn nav-btn" type="button" data-pc-live>Send Live</button>
            <button class="remote-btn nav-btn" type="button" data-pc-save>Save to Library</button>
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
          size: '—',
          resolution: 'Phone camera',
          color: '#8b5cf6',
          url: item.url
        });
        e.target.textContent = 'Saved ✓';
        e.target.disabled = true;
        eventBus.emit('toast:notify', { type: 'success', title: 'Saved to Library', message: 'The phone capture is now in the Media Library.' });
      });
      pcMediaList.prepend(card);
    };

    container.querySelector('#pc-generate')?.addEventListener('click', async () => {
      if (pcStatus) pcStatus.textContent = 'Generating a fresh pairing code…';
      try {
        const res = await fetch('/api/v1/pairing/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        if (!res.ok) throw new Error('server_unavailable');
        pcSession = await res.json();
        const pairUrl = `${location.origin}${pcSession.pair_path}`;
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
        const list = await fetch(`/api/v1/phone/media-list?code=${pcSession.code}&token=${pcSession.token}`).then((r) => r.json()).catch(() => null);
        if (list && Array.isArray(list.media)) list.media.forEach(addPhoneMediaCard);
      } catch (err) {
        if (pcStatus) pcStatus.textContent = 'Phone Companion needs the KERYX local server. Start KERYX with start-server.bat on the media computer and open it from that address — pairing does not run on the public website demo.';
      }
    });

    eventBus.on('phone:companion', (message) => {
      if (!message) return;
      if (message.event === 'phone.connected') {
        if (pcStatus) pcStatus.textContent = `✓ ${message.payload.phone_name || 'Phone'} connected. Its photos, videos and live feed will appear here.`;
        if (pcSession && message.payload.code === pcSession.code) {
          const wrap = container.querySelector('#pc-feed-wrap');
          const feed = container.querySelector('#pc-feed');
          if (wrap) wrap.style.display = 'block';
          if (feed) feed.src = `/api/v1/phone/feed.mjpeg?code=${pcSession.code}&token=${pcSession.token}`;
        }
        eventBus.emit('toast:notify', { type: 'success', title: 'Phone Connected', message: `${message.payload.phone_name || 'A phone'} paired with KERYX.` });
      }
      if (message.event === 'phone.media') addPhoneMediaCard(message.payload);
    });

    container.querySelector('#pc-feed-live')?.addEventListener('click', () => {
      if (!pcSession) return;
      liveStore.goLive({
        type: 'media',
        title: 'Phone Camera — Live',
        subtitle: 'Phone Companion · Live Feed',
        text: `/api/v1/phone/feed.mjpeg?code=${pcSession.code}&token=${pcSession.token}`,
        bgColor: '#8b5cf6'
      }, 'Phone Companion');
      eventBus.emit('toast:notify', { type: 'success', title: 'Phone Feed Live', message: 'The phone camera feed is on the live output.' });
    });

    container.querySelector('#pc-frame-live')?.addEventListener('click', async () => {
      if (!pcSession) return;
      try {
        const res = await fetch('/api/v1/phone/frame-live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pcSession.code, token: pcSession.token }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || 'No frame yet');
        addPhoneMediaCard(data.media);
      } catch (err) {
        eventBus.emit('toast:notify', { type: 'info', title: 'No Frame Yet', message: 'Start the live feed on the phone first, then save a frame.' });
      }
    });

    // --- Meetings (2026-12-03) ---
    // Rooms are created by the local broadcast server (server.js) and live
    // on the church LAN. On any other host the create request fails and
    // the panel says so plainly, exactly like Phone Companion above.
    const { church: mtChurch } = appStore.getState();
    const mtStatus = container.querySelector('#mt-status');
    const mtQrBox = container.querySelector('#mt-qr-box');
    const mtList = container.querySelector('#mt-participants');
    let mtSession = null;

    const renderMeetingParticipants = (participants) => {
      if (!mtList) return;
      mtList.innerHTML = '';
      if (!participants.length) {
        const empty = document.createElement('p');
        empty.innerHTML = '<small>No one has joined yet — share the code or QR above.</small>';
        mtList.appendChild(empty);
        return;
      }
      for (const p of participants) {
        const row = document.createElement('div');
        row.style.cssText = 'border:1px solid var(--border-color,#2a2440);border-radius:12px;padding:10px;margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap';
        const label = document.createElement('small');
        label.textContent = `👤 ${p.name} · joined ${new Date(p.joined_at).toLocaleTimeString()}`;
        const btn = document.createElement('button');
        btn.className = 'remote-btn nav-btn';
        btn.type = 'button';
        btn.textContent = 'Send Name Card Live';
        btn.addEventListener('click', () => {
          liveStore.goLive({
            type: 'service_moment',
            title: p.name,
            subtitle: `Meeting Guest · ${mtSession?.name || 'KERYX Meeting'}`,
            text: p.name,
            bgColor: '#8b5cf6'
          }, 'Meetings');
          eventBus.emit('toast:notify', { type: 'success', title: 'Name Card Live', message: `${p.name}'s name card is on the live output.` });
        });
        row.appendChild(label);
        row.appendChild(btn);
        mtList.appendChild(row);
      }
    };

    const refreshMeetingParticipants = async () => {
      if (!mtSession) return;
      try {
        const res = await fetch(`/api/v1/meetings/participants?code=${mtSession.code}&host_token=${mtSession.host_token}`);
        if (!res.ok) throw new Error('gone');
        const data = await res.json();
        renderMeetingParticipants(data.participants || []);
      } catch (err) {
        if (mtStatus) mtStatus.textContent = 'This meeting has ended. Create a new one when you are ready.';
        mtSession = null;
        const endBtn = container.querySelector('#mt-end');
        if (endBtn) endBtn.style.display = 'none';
        if (mtList) mtList.innerHTML = '';
      }
    };

    container.querySelector('#mt-create')?.addEventListener('click', async () => {
      if (mtStatus) mtStatus.textContent = 'Creating the meeting room…';
      try {
        const res = await fetch('/api/v1/meetings/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: `${mtChurch.name} Meeting` })
        });
        if (!res.ok) throw new Error('server_unavailable');
        mtSession = await res.json();
        const joinUrl = `${location.origin}${mtSession.meeting_path}`;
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
        const line = container.querySelector('#mt-code-line');
        if (line) line.style.display = 'block';
        const endBtn = container.querySelector('#mt-end');
        if (endBtn) endBtn.style.display = '';
        if (mtStatus) mtStatus.textContent = 'Meeting is open. People join by scanning the QR code or opening the link and typing the code. The room closes 2 hours after creation, or when the last person leaves.';
        renderMeetingParticipants([]);
        eventBus.emit('toast:notify', { type: 'success', title: 'Meeting Created', message: `Meeting code ${mtSession.code} is open for people to join.` });
      } catch (err) {
        if (mtStatus) mtStatus.textContent = 'Meetings need the KERYX local server. Start KERYX with start-server.bat on the media computer and open it from that address — meetings do not run on the public website demo.';
      }
    });

    container.querySelector('#mt-end')?.addEventListener('click', async () => {
      if (!mtSession) return;
      try {
        await fetch('/api/v1/meetings/end', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: mtSession.code, host_token: mtSession.host_token })
        });
      } catch (err) { /* the room also expires on its own; the panel resets either way */ }
      mtSession = null;
      const endBtn = container.querySelector('#mt-end');
      if (endBtn) endBtn.style.display = 'none';
      const line = container.querySelector('#mt-code-line');
      if (line) line.style.display = 'none';
      if (mtList) mtList.innerHTML = '';
      if (mtStatus) mtStatus.textContent = 'Meeting ended. Create a new one whenever you are ready.';
      eventBus.emit('toast:notify', { type: 'info', title: 'Meeting Ended', message: 'The meeting room has been closed.' });
    });

    eventBus.on('meeting:companion', (message) => {
      if (!message || !mtSession) return;
      const payload = message.payload || {};
      if (payload.code && payload.code !== mtSession.code) return;
      if (message.event === 'meeting.peer-joined') {
        eventBus.emit('toast:notify', { type: 'success', title: 'Meeting Guest Joined', message: `${payload.name || 'Someone'} joined the meeting.` });
        if (Array.isArray(payload.participants)) renderMeetingParticipants(payload.participants);
        else refreshMeetingParticipants();
      }
      if (message.event === 'meeting.peer-left') {
        if (Array.isArray(payload.participants)) renderMeetingParticipants(payload.participants);
        else refreshMeetingParticipants();
      }
      if (message.event === 'meeting.ended') {
        mtSession = null;
        if (mtStatus) mtStatus.textContent = 'This meeting has ended. Create a new one when you are ready.';
        if (mtList) mtList.innerHTML = '';
      }
    });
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


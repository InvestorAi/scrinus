/**
 * SCRINUS Livestream Overlay View
 * The transparent overlay feed (lower thirds) for OBS / vMix, plus local
 * screen recording. Camera capture and scene switching live in the
 * streaming software — this page renders the graphics layer only. (It
 * previously dressed a static placeholder up as a switchable camera feed —
 * audit §4.4, 2026-12-04.)
 */

import { liveStore } from '../../stores/liveStore.js';
import { appStore } from '../../stores/appStore.js';
import { eventBus } from '../../core/eventBus.js';
import { ProgramRecorder } from '../../core/programRecorder.js';
import { esc } from '../../core/html.js';

export class StreamView {
  static render() {
    const { church } = appStore.getState();
    const liveState = liveStore.getState();

    return `
      <section class="page stream-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">BROADCAST PRODUCTION STUDIO</span>
            <h1>Livestream Overlays</h1>
            <p class="subheading">Lower-third graphics on a transparent feed for OBS and vMix, plus local recording. Your streaming software captures the camera and switches scenes — SCRINUS supplies this graphics layer.</p>
          </div>
          <div class="heading-actions">
            <button class="primary-button danger-btn" id="stream-btn-rec-toggle">
              <span>●</span> <strong id="stream-rec-label">Start Local Recording</strong>
            </button>
            <span class="rec-audio-note" id="stream-rec-audio-note"></span>
          </div>
        </div>

        <!-- Broadcast Telemetry Strip -->
        <div class="stream-telemetry-bar panel">
          <div class="telemetry-item">
            <span class="tele-label">OVERLAY OUTPUT</span>
            <strong>Browser alpha feed — capture it in OBS / vMix</strong>
          </div>
          <div class="telemetry-item">
            <span class="tele-label">RTMP STREAMING</span>
            <strong>Sent by your encoder, not the browser</strong>
          </div>
          <div class="telemetry-item">
            <span class="tele-label">DESTINATION KEYS</span>
            <strong>Managed in Admin</strong>
          </div>
          <div class="telemetry-item">
            <span class="tele-label">RECORDING TIME</span>
            <strong id="stream-rec-timer">00:00:00</strong>
          </div>
        </div>

        <div class="stream-studio-grid">
          <!-- Left Column: Overlay Output Preview (the real lower third,
               over transparency — checkerboard is the alpha convention) -->
          <div class="stream-scenes-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">OVERLAY OUTPUT</span>
                <h3>Overlay Preview</h3>
              </div>
              <span class="offline-label"><i></i> Alpha Feed</span>
            </div>

            <div class="stream-monitor-preview">
              <div class="stream-screen-feed alpha-checkerboard" id="stream-screen-feed">
                <div class="stream-feed-content">
                  <div class="feed-placeholder">
                    <span>▦</span>
                    <strong>Transparent overlay feed</strong>
                    <small style="display:block; margin-top:4px; font-weight:400;">Your camera picture shows through here in OBS / vMix.<br/>Project a lower third and it appears below, exactly as your audience sees it.</small>
                  </div>
                </div>

                <!-- Lower Third Overlay Rendered Over Feed -->
                <div class="stream-lower-third-overlay ${liveState.activeLowerThird ? 'visible' : ''}" id="stream-live-overlay">
                  <div class="lower-third-bar">
                    <div class="lower-third-accent"></div>
                    <div class="lower-third-text">
                      <strong id="lt-title">${liveState.activeLowerThird ? esc(liveState.activeLowerThird.title) : `Pastor ${esc(church.pastor)}`}</strong>
                      <span id="lt-sub">${liveState.activeLowerThird ? esc(liveState.activeLowerThird.subtitle) : `${esc(church.name)} · Senior Pastor`}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <p style="margin:12px 2px 0 2px; font-size:12px; color:var(--text-secondary); line-height:1.6;">
              There is no scene switcher in this page on purpose: scenes and camera angles are switched in your
              streaming software, where the camera actually lives. For cameras inside SCRINUS itself, use the
              Church Studio's real device cameras.
            </p>
          </div>

          <!-- Right Column: Lower Thirds Overlay Controller -->
          <div class="stream-overlays-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">BROADCAST GRAPHICS</span>
                <h3>Lower-Thirds Matrix</h3>
              </div>
              <button class="secondary-button small" id="stream-btn-clear-lt">Clear Overlays</button>
            </div>

            <div class="lower-third-cards-list">
              <!-- Speaker Lower Third Card -->
              <div class="lt-card panel">
                <div class="lt-card-top">
                  <span class="lt-badge">SPEAKER IDENTIFIER</span>
                  <button class="primary-button small btn-cue-lt" data-title="Pastor ${esc(church.pastor)}" data-sub="${esc(church.name)} · Senior Pastor">Project <span>→</span></button>
                </div>
                <strong>Pastor ${esc(church.pastor)}</strong>
                <small>${esc(church.name)} · Senior Pastor</small>
              </div>

              <!-- Scripture Lower Third Card -->
              <div class="lt-card panel">
                <div class="lt-card-top">
                  <span class="lt-badge">SCRIPTURE OVERLAY</span>
                  <button class="primary-button small btn-cue-lt" data-title="Romans 8:28 (WEB)" data-sub="All things work together for good to those who love God">Project <span>→</span></button>
                </div>
                <strong>Romans 8:28 (WEB)</strong>
                <small>“All things work together for good to those who love God...”</small>
              </div>

              <!-- Offering / Giving Lower Third Card -->
              <div class="lt-card panel">
                <div class="lt-card-top">
                  <span class="lt-badge">GIVING & FELLOWSHIP</span>
                  <button class="primary-button small btn-cue-lt" data-title="Tithes & Ministry Giving" data-sub="Give securely via church app or online at ${esc(church.website || 'your church app')}">Project <span>→</span></button>
                </div>
                <strong>Tithes & Ministry Giving</strong>
                <small>Give securely via mobile app or ${esc(church.website || 'your church app')}</small>
              </div>

              <!-- Social Lower Third Card -->
              <div class="lt-card panel">
                <div class="lt-card-top">
                  <span class="lt-badge">CONNECT & COMMUNITY</span>
                  <button class="primary-button small btn-cue-lt" data-title="Stay Connected With Us" data-sub="Follow @${esc(church.name.replace(/\s+/g, '').toLowerCase())} on all platforms">Project <span>→</span></button>
                </div>
                <strong>Stay Connected With Us</strong>
                <small>Follow ${esc(church.name)} on all platforms</small>
              </div>
            </div>
          </div>
        </div>

        <!-- Streaming hand-off kit (2026-12-27): Scrinus prepares the
             destinations and keys; the church's streaming software
             (OBS and similar) sends the picture. This panel makes that
             hand-off guided instead of guesswork. No keys are ever
             shown or exported here. -->
        <div class="panel" style="margin-top:16px;padding:18px;">
          <span class="eyebrow">STREAMING HAND-OFF KIT</span>
          <h3 style="margin:6px 0;">Send the service with your streaming software</h3>
          <p style="font-size:13px;line-height:1.6;color:var(--text-secondary);margin:0 0 14px;">
            Scrinus does not send the stream itself. Your destinations and stream keys are prepared in
            Admin &rarr; Integrations, and your streaming software (OBS, vMix or similar) sends the picture
            using the key saved there. You are only on air when that software is sending — use the steps below.
          </p>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;">
            <div>
              <label style="font-size:12px;font-weight:700;">1. Set up your destination</label>
              <select id="handoff-destination" style="width:100%;margin:8px 0;padding:9px;border-radius:8px;">
                <option value="youtube">YouTube</option>
                <option value="facebook">Facebook</option>
                <option value="tiktok">TikTok</option>
                <option value="x">X (Twitter)</option>
                <option value="custom">Other / Custom RTMP</option>
              </select>
              <ol id="handoff-steps" style="font-size:12.5px;line-height:1.7;padding-left:18px;margin:0;"></ol>
            </div>
            <div>
              <label style="font-size:12px;font-weight:700;">2. Pick a bitrate your internet can carry</label>
              <select id="handoff-quality" style="width:100%;margin:8px 0;padding:9px;border-radius:8px;">
                <option value="720p30">720p · 30fps (gentle on data)</option>
                <option value="1080p30" selected>1080p · 30fps (recommended)</option>
                <option value="1080p60">1080p · 60fps (fast movement)</option>
                <option value="480p30">480p · 30fps (weak connection)</option>
              </select>
              <p id="handoff-bitrate" style="font-size:12.5px;line-height:1.7;margin:0;"></p>
              <p id="handoff-connection" style="font-size:12px;line-height:1.6;color:var(--text-secondary);margin:6px 0 0;"></p>
            </div>
            <div>
              <label style="font-size:12px;font-weight:700;">3. Pre-stream checklist</label>
              <div id="handoff-checklist" style="font-size:12.5px;line-height:2;margin-top:6px;"></div>
              <button class="secondary-button small" id="handoff-download" type="button" style="margin-top:8px;">Download hand-off pack (.txt)</button>
            </div>
            <div>
              <label style="font-size:12px;font-weight:700;">4. Starting-soon countdown</label>
              <div style="display:flex;gap:8px;margin:8px 0;">
                <input id="handoff-countdown-min" type="number" min="1" max="120" value="10" style="width:80px;padding:9px;border-radius:8px;" aria-label="Countdown minutes" />
                <button class="secondary-button small" id="handoff-countdown-start" type="button">Start countdown</button>
                <button class="secondary-button small" id="handoff-countdown-copy" type="button">Copy announcement</button>
              </div>
              <div id="handoff-countdown-card" style="background:#0E0E10;color:#F2F4F7;border-radius:14px;padding:22px;text-align:center;">
                <div style="font-size:12px;letter-spacing:2px;color:#5EE3FF;">SERVICE STARTING SOON</div>
                <div id="handoff-countdown-time" style="font-size:40px;font-weight:800;margin:6px 0;">10:00</div>
                <div style="font-size:12.5px;opacity:.85;">${esc(church.name)} — please stay with us</div>
              </div>
              <p style="font-size:11.5px;color:var(--text-secondary);line-height:1.6;">Show this card in your streaming software (window capture) while people gather.</p>
            </div>
          </div>
        </div>
      </section>

    `;
  }

  static attachEvents(container) {
    const recBtn = container.querySelector('#stream-btn-rec-toggle');
    const recLabel = container.querySelector('#stream-rec-label');
    const recTimer = container.querySelector('#stream-rec-timer');
    const overlayEl = container.querySelector('#stream-live-overlay');
    const ltTitle = container.querySelector('#lt-title');
    const ltSub = container.querySelector('#lt-sub');

    let isRecording = false;
    let recSeconds = 0;
    let recInterval = null;

    const setRecUi = (on) => {
      isRecording = on;
      if (recLabel) recLabel.textContent = on ? `Stop Recording ● ${ProgramRecorder.modeLabel()}` : 'Start Local Recording';
      recBtn?.classList.toggle('recording-pulsing', on);
      if (on) {
        recSeconds = 0;
        clearInterval(recInterval);
        recInterval = setInterval(() => {
          recSeconds++;
          const h = Math.floor(recSeconds / 3600).toString().padStart(2, '0');
          const m = Math.floor((recSeconds % 3600) / 60).toString().padStart(2, '0');
          const sec = (recSeconds % 60).toString().padStart(2, '0');
          if (recTimer) recTimer.textContent = `${h}:${m}:${sec}`;
        }, 1000);
      } else {
        clearInterval(recInterval);
      }
    };
    if (StreamView._recUnsub) StreamView._recUnsub();
    StreamView._recUnsub = ProgramRecorder.addStateListener((on) => {
      if (on !== isRecording) setRecUi(on);
    });
    // Record audio honesty marker (2026-12-07): the same plain
    // note the Studio shows beside its Record controls.
    const recAudioNote = container.querySelector('#stream-rec-audio-note');
    const paintRecAudioNote = () => {
      if (!recAudioNote) return;
      let text = '';
      let bad = false;
      if (ProgramRecorder.isRecording && ProgramRecorder.mode !== 'screen') {
        const state = ProgramRecorder.audioState;
        if (!ProgramRecorder.audioIncluded && state === 'unavailable') { text = 'NO AUDIO'; bad = true; }
        else if (ProgramRecorder.audioIncluded && state === 'silent') text = 'AUDIO SILENT';
        else if (ProgramRecorder.audioIncluded && state === 'dropped') { text = 'AUDIO LOST'; bad = true; }
      }
      recAudioNote.textContent = text;
      recAudioNote.classList.toggle('bad', bad);
    };
    if (StreamView._recAudioUnsub) StreamView._recAudioUnsub();
    StreamView._recAudioUnsub = ProgramRecorder.addAudioListener(() => paintRecAudioNote());

    recBtn?.addEventListener('click', async () => {
      if (isRecording) {
        ProgramRecorder.stop();
        eventBus.emit('toast:notify', { type: 'info', title: 'Recording Stopped', message: 'The recording file is downloading to this device now.' });
        return;
      }
      const mode = await ProgramRecorder.promptMode(recBtn?.getBoundingClientRect());
      if (!mode) return;
      let audioChoice;
      if (mode !== 'screen') {
        audioChoice = await ProgramRecorder.promptAudio(recBtn?.getBoundingClientRect(), ProgramRecorder.defaultAudioChoice());
        if (audioChoice === null) return;
      }
      try {
        await ProgramRecorder.start(mode, audioChoice);
        setRecUi(true);
        paintRecAudioNote();
        if (mode === 'screen') {
          eventBus.emit('toast:notify', { type: 'success', title: 'Recording Started', message: 'Recording your full screen. Stop to save the file to this device.' });
        } else if (ProgramRecorder.audioIncluded) {
          eventBus.emit('toast:notify', { type: 'success', title: 'Recording Started', message: `Recording the Program output, exactly what the congregation sees, with sound from ${ProgramRecorder.audioSourceLabel()}. Stop to save the file to this device.` });
        } else if (audioChoice === 'off') {
          eventBus.emit('toast:notify', { type: 'success', title: 'Recording Started', message: 'Recording the Program output without sound, as you chose. Stop to save the file to this device.' });
        } else {
          eventBus.emit('toast:notify', { type: 'warning', title: 'Recording Started Without Sound', message: `${ProgramRecorder.audioNotice || 'The sound source could not be opened.'} The picture is recording. Stop to save the file to this device.` });
        }
      } catch (err) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'Recording Not Started', message: err.message || 'The capture could not start.' });
      }
    });

    container.querySelectorAll('.btn-cue-lt').forEach((btn) => {
      btn.addEventListener('click', () => {
        const title = btn.dataset.title;
        const sub = btn.dataset.sub;
        if (ltTitle) ltTitle.textContent = title;
        if (ltSub) ltSub.textContent = sub;
        if (overlayEl) overlayEl.classList.add('visible');

        liveStore.setLowerThird({ title, subtitle: sub });
        eventBus.emit('toast:notify', { type: 'success', title: 'Lower Third Active', message: title });
      });
    });

    container.querySelector('#stream-btn-clear-lt')?.addEventListener('click', () => {
      if (overlayEl) overlayEl.classList.remove('visible');
      liveStore.clearLowerThird();
      eventBus.emit('toast:notify', { type: 'info', title: 'Lower Thirds Cleared', message: 'Broadcast overlay removed.' });
    });

    // --- Streaming hand-off kit ---
    const HANDOFF_STEPS = {
      youtube: ['In YouTube Studio, open Go Live and copy your stream key.', 'In Scrinus Admin \u2192 Integrations, save that key on the YouTube destination and enable it.', 'In OBS: Settings \u2192 Stream \u2192 Service: YouTube. Paste the same key there (OBS is what sends).', 'Set the bitrate from step 2 in OBS Settings \u2192 Output.', 'Press Start Streaming in OBS, then check YouTube Studio shows the preview before you go public.'],
      facebook: ['On your Facebook Page, open Live Producer and copy the stream key.', 'In Scrinus Admin \u2192 Integrations, save that key on the Facebook destination and enable it.', 'In OBS: Settings \u2192 Stream \u2192 Service: Facebook Live. Paste the same key there (OBS is what sends).', 'Set the bitrate from step 2 in OBS Settings \u2192 Output.', 'Press Start Streaming in OBS, then press Go Live in Live Producer when the preview looks right.'],
      tiktok: ['In TikTok LIVE Center (if your account has stream-key access), copy the server URL and stream key.', 'In Scrinus Admin \u2192 Integrations, save that key on the TikTok destination and enable it.', 'In OBS: Settings \u2192 Stream \u2192 Service: Custom. Paste the server URL and key (OBS is what sends).', 'Set the bitrate from step 2 in OBS Settings \u2192 Output.', 'Press Start Streaming in OBS and confirm the preview inside TikTok.'],
      x: ['In X Media Studio / Producer, create a broadcast source and copy the stream key.', 'In Scrinus Admin \u2192 Integrations, save that key on the X destination and enable it.', 'In OBS: Settings \u2192 Stream \u2192 Service: Custom with the RTMP URL X gives you. Paste the key (OBS is what sends).', 'Set the bitrate from step 2 in OBS Settings \u2192 Output.', 'Press Start Streaming in OBS, then start the broadcast in X Producer.'],
      custom: ['Get the RTMP server URL and stream key from your platform.', 'In Scrinus Admin \u2192 Integrations, save that key on the Custom destination and enable it.', 'In OBS: Settings \u2192 Stream \u2192 Service: Custom. Paste the server URL and key (OBS is what sends).', 'Set the bitrate from step 2 in OBS Settings \u2192 Output.', 'Press Start Streaming in OBS and check the platform preview before announcing you are live.']
    };
    const HANDOFF_BITRATES = {
      '480p30': { video: 1500, audio: 96 },
      '720p30': { video: 3000, audio: 128 },
      '1080p30': { video: 4500, audio: 160 },
      '1080p60': { video: 6000, audio: 160 }
    };
    const HANDOFF_CHECKS = [
      'Destination enabled in Admin \u2192 Integrations with its key saved',
      'Same key pasted into OBS / streaming software',
      'Camera and microphone checked in the streaming software',
      'Bitrate set from step 2; upload speed at least 1.5x the total',
      'Starting-soon card showing while people gather',
      'Private/unlisted test checked on the platform before going public',
      'Recording started as a backup on this device'
    ];
    const destSel = container.querySelector('#handoff-destination');
    const stepsEl = container.querySelector('#handoff-steps');
    const qualitySel = container.querySelector('#handoff-quality');
    const bitrateEl = container.querySelector('#handoff-bitrate');
    const connEl = container.querySelector('#handoff-connection');
    const paintSteps = () => {
      if (!stepsEl || !destSel) return;
      stepsEl.innerHTML = '';
      (HANDOFF_STEPS[destSel.value] || []).forEach((step) => {
        const li = document.createElement('li');
        li.textContent = step;
        stepsEl.appendChild(li);
      });
    };
    const paintBitrate = () => {
      if (!bitrateEl || !qualitySel) return;
      const b = HANDOFF_BITRATES[qualitySel.value] || HANDOFF_BITRATES['1080p30'];
      const total = b.video + b.audio;
      const upload = (total * 1.5 / 1000).toFixed(1);
      const gbPerHour = (total * 3600 / 8 / 1000000).toFixed(2);
      bitrateEl.textContent = `Video ${b.video.toLocaleString()} kbps + audio ${b.audio} kbps. Keep at least ${upload} Mbps upload free, and budget about ${gbPerHour} GB of data per hour.`;
      if (connEl) {
        const c = navigator.connection;
        connEl.textContent = c && c.downlink
          ? `This browser estimates your connection at about ${c.downlink} Mbps down (${c.effectiveType || 'type unknown'}). That is a browser estimate, not a speed test — upload is what streaming uses, so test upload before Sunday.`
          : 'This browser does not report connection speed. Run an upload speed test before Sunday and keep 1.5x headroom over the total above.';
      }
    };
    destSel?.addEventListener('change', paintSteps);
    qualitySel?.addEventListener('change', paintBitrate);
    paintSteps();
    paintBitrate();

    const checklistEl = container.querySelector('#handoff-checklist');
    let savedChecks = [];
    try { savedChecks = JSON.parse(localStorage.getItem('scrinus.streamChecklist') || '[]'); } catch (e) { savedChecks = []; }
    if (checklistEl) {
      HANDOFF_CHECKS.forEach((label, i) => {
        const row = document.createElement('label');
        row.style.display = 'block';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = !!savedChecks[i];
        box.addEventListener('change', () => {
          savedChecks[i] = box.checked;
          try { localStorage.setItem('scrinus.streamChecklist', JSON.stringify(savedChecks)); } catch (e) { /* session only */ }
        });
        row.appendChild(box);
        row.appendChild(document.createTextNode(' ' + label));
        checklistEl.appendChild(row);
      });
    }
    container.querySelector('#handoff-download')?.addEventListener('click', () => {
      const dest = destSel ? destSel.options[destSel.selectedIndex].text : 'YouTube';
      const lines = [
        'SCRINUS streaming hand-off pack',
        'Scrinus prepares destinations and keys; your streaming software (OBS and similar) sends the picture.',
        'No stream key is included in this file — keys stay in Admin and in your streaming software.',
        '',
        `Destination: ${dest}`,
        ...(HANDOFF_STEPS[destSel?.value] || []).map((step, i) => `${i + 1}. ${step}`),
        '',
        `Bitrate: ${bitrateEl ? bitrateEl.textContent : ''}`,
        '',
        'Pre-stream checklist:',
        ...HANDOFF_CHECKS.map((c, i) => `[${savedChecks[i] ? 'x' : ' '}] ${c}`)
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'scrinus-streaming-handoff.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });

    // Starting-soon countdown (display only; captured by the encoder).
    let countdownTimer = null;
    const countdownTime = container.querySelector('#handoff-countdown-time');
    const countdownMin = container.querySelector('#handoff-countdown-min');
    const paintCountdown = (secs) => {
      if (!countdownTime) return;
      const m = Math.floor(secs / 60).toString().padStart(2, '0');
      const sec = (secs % 60).toString().padStart(2, '0');
      countdownTime.textContent = `${m}:${sec}`;
    };
    countdownMin?.addEventListener('change', () => paintCountdown(Math.max(1, Number(countdownMin.value) || 10) * 60));
    container.querySelector('#handoff-countdown-start')?.addEventListener('click', () => {
      let secs = Math.max(1, Number(countdownMin?.value) || 10) * 60;
      paintCountdown(secs);
      clearInterval(countdownTimer);
      countdownTimer = setInterval(() => {
        secs -= 1;
        if (secs <= 0) { secs = 0; clearInterval(countdownTimer); }
        paintCountdown(secs);
      }, 1000);
    });
    container.querySelector('#handoff-countdown-copy')?.addEventListener('click', async () => {
      const mins = Math.max(1, Number(countdownMin?.value) || 10);
      const text = `Our service starts in ${mins} minute${mins === 1 ? '' : 's'}. Please stay with us — we will be live shortly.`;
      try {
        await navigator.clipboard.writeText(text);
        eventBus.emit('toast:notify', { type: 'success', title: 'Announcement Copied', message: text });
      } catch (e) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'Copy Blocked', message: text });
      }
    });

  }
}


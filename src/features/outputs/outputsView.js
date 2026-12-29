/**
 * SCRINUS Multi-Output Display Engine View
 * Independent routing for Main Auditorium, Stage Confidence Monitor, Lobby, and Livestream.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { liveStore } from '../../stores/liveStore.js';
import { eventBus } from '../../core/eventBus.js';
import { esc } from '../../core/html.js';
import { verseStageHTML, resolveVerseTheme } from '../bible/verseStage.js';
import { PlanService } from '../../core/plans.js';
import { ProgramVideoBridge } from '../../core/programVideoBridge.js';

/**
 * The output documents (Main audience screen, Stage display, recorder
 * capture surface) load their runtime from /assets/output-window.js
 * and their styles from /assets/output-main.css / output-stage.css.
 * They used to carry that code as inline <script>/<style> inside
 * document.write()/srcdoc documents, which inherit this console's
 * Content Security Policy — that forced CSP 'unsafe-inline' for
 * scripts on the whole app. External same-origin files run under
 * script-src 'self' (2026-12-29); the document itself carries only
 * the skeleton below plus a JSON data block with the surface name
 * and the initial LIVE_STATE snapshot.
 */
function outputConfigScript(surface, state) {
  const json = JSON.stringify({ surface, state }).replace(/</g, '\\u003c');
  return `<script type="application/json" id="scrinus-output-config">${json}</script>`;
}

/**
 * The audience output document — the ONE composition the congregation
 * sees (verse stage / title / text, ticker, alerts, blackout). Built
 * here once and used by BOTH the real output window (openMainWindow)
 * and the Program recorder's capture surface, so a recording can
 * never drift from what is actually on air. The document syncs itself
 * through the same 'scrinus_display_bus' LIVE_STATE broadcasts the
 * live store posts on every state change.
 */
export function buildOutputDocumentHTML(state, options = {}) {
    // Clear Screen (liveStore.isClear) blanks the content exactly like
    // blackout does — the output documents previously never read
    // isClear at all, so the Clear action (Studio button, keyboard C,
    // command palette, remote) changed nothing on the real screen
    // (owner fault report, 2026-12-08).
    const screenBlank = state.isBlackout || state.isClear;
    const liveText = screenBlank ? '' : state.currentLive.text || state.currentLive.title || '';

    // Scripture renders the shared verse stage (2026-12-06 design
    // pass): the theme snapshot + layout ride the live payload, so the
    // auditorium window shows exactly the design the operator picked
    // in the console — no separate hardcoded output styling.
    const initialStageHTML = state.currentLive.type === 'scripture'
      ? verseStageHTML({
          reference: state.currentLive.title || '',
          text: liveText,
          version: state.currentLive.version || '',
          theme: resolveVerseTheme(state.currentLive.verseTheme),
          layout: state.currentLive.verseLayout || 'hero',
          refPos: state.currentLive.verseRefPos === 'bottom' ? 'bottom' : 'top'
        })
      : '';
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <title>SCRINUS Live Output (Auditorium Projection)</title>
        <link rel="stylesheet" href="/assets/output-main.css" />
      </head>
      <body class="${state.currentLive.type === 'scripture' ? 'scripture-mode' : ''} ${state.currentLive.type === 'announcement' ? 'announcement-mode' : ''}">
        <div class="slide-box ${screenBlank ? 'blackout' : ''}" id="slide-box">
          <div id="screen-eyebrow">ANNOUNCEMENT</div>
          <h1 id="screen-title">${screenBlank ? '' : esc(state.currentLive.title || '')}</h1>
          <p id="screen-text">${esc(liveText)}</p>
          <div id="screen-stage">${initialStageHTML}</div>
        </div>
        <div id="composition"></div>
        <canvas id="pv-canvas"></canvas>
        <img id="pv-img" alt="" />
        <video id="pv-video" autoplay muted playsinline loop></video>
        <img id="logo-overlay" alt="" />
        <div id="alert-overlay"><span class="alert-badge">PLEASE NOTE</span><span id="alert-text"></span></div>
        <div id="ticker-bar"><div id="ticker-track"></div></div>
        ${outputConfigScript(options.programSurface ? 'recorder' : 'main', state)}
        <script src="/assets/output-window.js"></script>
      </body>
      </html>
    `;
}

export class OutputsView {
  static render() {
    return `
      <section class="page outputs-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">MULTI-SCREEN ENGINE</span>
            <h1>Output Routing & Displays</h1>
            <p class="subheading">Route independent content to Auditorium Projectors, Pastor's Confidence Stage Monitor, Lobby Screens, and Livestream.</p>
          </div>
          <div class="heading-actions">
            <button class="secondary-button" id="out-btn-launch-stage">
              <span>🖥</span> Open Stage Display Window ${PlanService.badgeHtml('stage_display')}
            </button>
            <button class="primary-button" id="out-btn-launch-main">
              <span>📽</span> Open Main Screen Window
            </button>
          </div>
        </div>

        <!-- Displays Routing Table Panel -->
        <div class="outputs-grid panel">
          <div class="panel-header">
            <div>
              <span class="eyebrow">PHYSICAL & VIRTUAL OUTPUTS</span>
              <h3>Active Screen Matrix</h3>
            </div>
          </div>

          <div class="screens-table-wrap">
            <table class="scrinus-table">
              <thead>
                <tr>
                  <th>Display Target</th>
                  <th>Hardware Device</th>
                  <th>Resolution</th>
                  <th>Current Routing Assignment</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody id="outputs-table-body">
                <tr data-target="main">
                  <td><strong>Auditorium Main Screen</strong><small>Center LED Wall / Projector</small></td>
                  <td>Display #1 (HDMI / DP)</td>
                  <td>1920x1080 (16:9)</td>
                  <td>
                    <select class="output-route-select" data-screen="main">
                      <option selected>Live Slide / Scripture / Lyrics</option>
                      <option>Black Screen</option>
                      <option>Church Logo Loop</option>
                    </select>
                  </td>
                  <td><span class="status-pill online">Online</span></td>
                  <td><button class="secondary-button small btn-test-screen" data-target="main">Identify</button></td>
                </tr>
                <tr data-target="stage">
                  <td><strong>Stage Display (Confidence)</strong><small>Downstage Presenter Monitor</small></td>
                  <td>Display #2 (HDMI / SDI)</td>
                  <td>1920x1080 (16:9)</td>
                  <td>
                    <select class="output-route-select" data-screen="stage">
                      <option selected>Speaker Notes</option>
                      <option>Auditorium Mirror</option>
                      <option>Sermon Outline Only</option>
                    </select>
                  </td>
                  <td><span class="status-pill online">Online</span></td>
                  <td><button class="secondary-button small btn-test-screen" data-target="stage">Identify</button></td>
                </tr>
                <tr data-target="lobby">
                  <td><strong>Lobby & Overflow Foyer</strong><small>Welcome Area TV Network</small></td>
                  <td>Display #3 (NDI Network)</td>
                  <td>1920x1080 (16:9)</td>
                  <td>
                    <select class="output-route-select" data-screen="lobby">
                      <option selected>Welcome Announcements & Countdown</option>
                      <option>Auditorium Live Feed</option>
                    </select>
                  </td>
                  <td><span class="status-pill standby">Standby</span></td>
                  <td><button class="secondary-button small btn-test-screen" data-target="lobby">Identify</button></td>
                </tr>
                <tr data-target="stream">
                  <td><strong>Livestream Video Feed</strong><small>OBS Studio / vMix / RTMP Output</small></td>
                  <td>Virtual NDI Alpha Channel</td>
                  <td>1920x1080 (60 FPS)</td>
                  <td>
                    <select class="output-route-select" data-screen="stream">
                      <option selected>Lower Thirds & Scripture Overlays (Transparent)</option>
                      <option>Full Screen Presentation</option>
                    </select>
                  </td>
                  <td><span class="status-pill online">Armed</span></td>
                  <td><button class="secondary-button small btn-test-screen" data-target="stream">Test</button></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Audience Alerts: the ONE control home for on-screen alert
             messages on the congregation output. Presets are templates
             with a blank ({name}) the operator fills — never prefilled
             with invented content. -->
        <div class="panel audience-alerts-panel">
          <div class="panel-header">
            <div>
              <span class="eyebrow">AUDIENCE ALERTS</span>
              <h3>On-Screen Alert Messages ${PlanService.badgeHtml('studio_alerts')}</h3>
            </div>
            <span class="offline-label" id="alert-status"><i></i> No alert on screen</span>
          </div>
          <p style="margin:0 0 12px; color:#94a3b8; font-size:13px; line-height:1.6;">
            An alert appears over the congregation output, above the footer ticker, and clears itself when its time runs out.
            Pick a preset and fill in the blank, or write your own message.
          </p>
          <div class="alerts-form">
            <label>Message preset
              <select id="alert-preset">
                <option value="custom">Custom message…</option>
                <option value="nursery">Nursery call</option>
                <option value="vehicle">Vehicle announcement</option>
                <option value="usher">See an usher</option>
              </select>
            </label>
            <label id="alert-name-wrap" style="display:none;"><span id="alert-name-label">Name</span>
              <input id="alert-name" placeholder="Type it exactly as it should appear" />
            </label>
            <label id="alert-custom-wrap">Your message
              <textarea id="alert-text" rows="2" placeholder="Type the alert exactly as the congregation should read it..."></textarea>
            </label>
            <label>Show for
              <select id="alert-duration">
                <option value="15">15 seconds</option>
                <option value="30" selected>30 seconds</option>
                <option value="60">60 seconds</option>
                <option value="0">Until I dismiss it</option>
              </select>
            </label>
          </div>
          <p id="alert-preview" style="margin:10px 0 0; font-size:13px; color:#e2e8f0;"></p>
          <div style="display:flex; gap:10px; margin-top:12px;">
            <button class="primary-button" id="btn-alert-show">Show Alert on Screen</button>
            <button class="secondary-button" id="btn-alert-dismiss">Dismiss Alert</button>
          </div>
        </div>

        <!-- Live Stage Confidence Monitor Preview Box -->
        <div class="stage-monitor-preview-section">
          <div class="section-header compact">
            <div>
              <span class="eyebrow">CONFIDENCE MONITOR SIMULATOR</span>
              <h3>What the Pastor Sees on Stage</h3>
            </div>
          </div>

          <div class="stage-monitor-sim panel" id="stage-monitor-sim">
            <div class="stage-sim-main">
              <span class="sim-label">PRESENTER NOTES</span>
              <div class="stage-notes-box" id="sim-notes-val">
                ${liveStore.getState().currentLive.type === 'standby' ? '' : esc(liveStore.getState().currentLive.speakerNotes || liveStore.getState().currentLive.text || '')}
              </div>
            </div>
            <!-- The time reaches this screen ONLY as the staged Clock
                 card (owner, 2026-12-08): the simulator mirrors the real
                 Stage Display — the card shows while the operator has it
                 staged from the Studio dock, as content in its own card,
                 never as baked clock/queue chrome. -->
            <div class="sim-stage-clock" id="sim-stage-clock" style="display:${liveStore.getState().stageClockStaged ? 'block' : 'none'};">
              <span id="sim-stage-clock-time">--:--:--</span>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  static attachEvents(container) {
    // --- Audience alerts panel -------------------------------------------
    const ALERT_TEMPLATES = {
      nursery: { label: "Child's name", text: 'Will the parent or guardian of {name} please come to the nursery.' },
      vehicle: { label: 'Vehicle plate number', text: 'Will the owner of the vehicle with plate number {name} please see an usher outside.' },
      usher: { label: "Person's name", text: 'Will {name} please see an usher at the main entrance.' }
    };
    const presetSel = container.querySelector('#alert-preset');
    const nameWrap = container.querySelector('#alert-name-wrap');
    const nameInput = container.querySelector('#alert-name');
    const nameLabel = container.querySelector('#alert-name-label');
    const customWrap = container.querySelector('#alert-custom-wrap');
    const textInput = container.querySelector('#alert-text');
    const durationSel = container.querySelector('#alert-duration');
    const previewEl = container.querySelector('#alert-preview');
    const statusEl = container.querySelector('#alert-status');

    const composeAlert = () => {
      const preset = presetSel?.value || 'custom';
      if (preset === 'custom') return { preset, text: (textInput?.value || '').trim() };
      const tpl = ALERT_TEMPLATES[preset];
      const name = (nameInput?.value || '').trim();
      if (!tpl) return { preset, text: '' };
      if (!name) return { preset, text: '', missing: tpl.label };
      return { preset, text: tpl.text.replace('{name}', name) };
    };
    const refreshAlertForm = () => {
      const preset = presetSel?.value || 'custom';
      const isCustom = preset === 'custom';
      if (nameWrap) nameWrap.style.display = isCustom ? 'none' : '';
      if (customWrap) customWrap.style.display = isCustom ? '' : 'none';
      if (!isCustom && nameLabel && ALERT_TEMPLATES[preset]) nameLabel.textContent = ALERT_TEMPLATES[preset].label;
      const composed = composeAlert();
      if (previewEl) {
        previewEl.textContent = isCustom
          ? ''
          : (composed.text ? `Alert will read: “${composed.text}”` : `Fill in the ${ALERT_TEMPLATES[preset]?.label.toLowerCase() || 'blank'} to complete this preset.`);
      }
    };
    const refreshAlertStatus = () => {
      const active = liveStore.getState().activeAlert;
      if (statusEl) {
        statusEl.innerHTML = active
          ? `<i></i> On screen now: “${esc(active.text)}”${active.expiresAt ? ` · clears ${esc(new Date(active.expiresAt).toLocaleTimeString())}` : ' · until dismissed'}`
          : '<i></i> No alert on screen';
      }
    };
    presetSel?.addEventListener('change', refreshAlertForm);
    nameInput?.addEventListener('input', refreshAlertForm);
    container.querySelector('#btn-alert-show')?.addEventListener('click', () => {
      // PLAN GATE (2026-12-06): on-screen alerts are a Standard action.
      if (!PlanService.requireFeature('studio_alerts', 'show an on-screen alert')) return;
      const composed = composeAlert();
      if (composed.missing) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'Blank Not Filled', message: `Type the ${composed.missing.toLowerCase()} first — presets are never sent with the blank left in.` });
        return;
      }
      if (!composed.text) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'No Message', message: 'Write the alert message first.' });
        return;
      }
      liveStore.setAlert({ text: composed.text, preset: composed.preset }, parseInt(durationSel?.value || '30', 10));
      refreshAlertStatus();
      eventBus.emit('toast:notify', { type: 'success', title: 'Alert On Screen', message: 'The alert is showing on the congregation output.' });
    });
    container.querySelector('#btn-alert-dismiss')?.addEventListener('click', () => {
      liveStore.clearAlert();
      refreshAlertStatus();
    });
    if (OutputsView._alertUnsub) OutputsView._alertUnsub();
    OutputsView._alertUnsub = liveStore.subscribe(refreshAlertStatus);
    refreshAlertForm();
    refreshAlertStatus();

    container.querySelector('#out-btn-launch-stage')?.addEventListener('click', () => {
      this.openStageWindow();
    });

    container.querySelector('#out-btn-launch-main')?.addEventListener('click', () => {
      this.openMainWindow();
    });

    container.querySelectorAll('.btn-test-screen').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sent = liveStore.flashTestPattern('screen');
        eventBus.emit('toast:notify', {
          type: 'info',
          title: 'Screen Test Pattern',
          message: sent
            ? `Test pattern flashed on open output windows (${btn.dataset.target.toUpperCase()} routing is indicative — all open windows receive the display bus).`
            : 'Could not reach the display bus in this browser.'
        });
      });
    });

    // Simulator Clock card ticker: the time exists in the simulator
    // ONLY inside the staged Clock card, mirroring the real Stage
    // Display (owner, 2026-12-08). The card's visibility follows
    // liveStore.stageClockStaged; the 1s ticker feeds its time.
    const simClockCard = container.querySelector('#sim-stage-clock');
    const simClockTime = container.querySelector('#sim-stage-clock-time');
    const refreshSimClock = () => {
      if (simClockCard) simClockCard.style.display = liveStore.getState().stageClockStaged ? '' : 'none';
    };
    const updateTime = () => {
      if (simClockTime) simClockTime.textContent = new Date().toLocaleTimeString();
    };
    if (OutputsView._simClockUnsub) OutputsView._simClockUnsub();
    OutputsView._simClockUnsub = liveStore.subscribe(refreshSimClock);
    refreshSimClock();
    // One clock ticker only: the interval handle was previously dropped,
    // so every visit to Outputs leaked another 1s interval pinning the
    // detached DOM (audit 2026-12-04).
    if (OutputsView._clockInterval) clearInterval(OutputsView._clockInterval);
    OutputsView._clockInterval = setInterval(updateTime, 1000);
    updateTime();
  }

  static openStageWindow() {
    // PLAN GATE (2026-12-06): the stage/confidence display is the
    // church's SECOND screen — a Standard action (Free includes one
    // screen output, the main window). Every caller (Outputs button,
    // Studio bottom bar) funnels through here.
    if (!PlanService.requireFeature('stage_display', 'open the stage display')) return null;
    const stageWindow = window.open('', 'ScrinusStageDisplay', 'width=960,height=540');
    if (!stageWindow) {
      alert('Please allow popups to open the separate Stage Display.');
      return;
    }

    const state = liveStore.getState();
    const notes = state.currentLive.type === 'standby' ? '' : (state.currentLive.speakerNotes || state.currentLive.text || '');

    stageWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>SCRINUS Stage Display (Live Foldback)</title>
        <link rel="stylesheet" href="/assets/output-stage.css" />
      </head>
      <body>
        <div class="stage-main">
          <canvas id="pv-canvas"></canvas>
          <img id="pv-img" alt="" />
          <video id="pv-video" autoplay muted playsinline loop></video>
          <div id="stage-verse"></div>
          <div id="stage-composition"></div>
          <div class="notes" id="notes">${esc(notes)}</div>
          <img id="stage-logo" alt="" />
          <div id="stage-clock"><span id="stage-clock-time">--:--:--</span></div>
        </div>
        ${outputConfigScript('stage', state)}
        <script src="/assets/output-window.js"></script>
      </body>
      </html>
    `);
    stageWindow.document.close();
    ProgramVideoBridge.registerOutputWindow(stageWindow, 'stage');
    return stageWindow;
  }

  static openMainWindow() {
    const mainWindow = window.open('', 'ScrinusMainAuditoriumScreen', 'width=1280,height=720');
    if (!mainWindow) {
      alert('Please allow popups to open the separate Auditorium Screen.');
      return null;
    }

    const state = liveStore.getState();
    mainWindow.document.write(buildOutputDocumentHTML(state));
    mainWindow.document.close();
    ProgramVideoBridge.registerOutputWindow(mainWindow, 'main');
    return mainWindow;
  }
}

/**
 * Orphan re-adoption (owner live test, 2026-12-08): if the app window
 * reloads while an output window stays open, the bridge in the fresh
 * app instance has never registered that window, so it would follow
 * the bus forever without receiving pumped camera frames. The output
 * document's watchdog re-requests its source WITH its role; the
 * bridge then calls this handler, which looks the EXISTING window up
 * by its fixed name and — only when the returned window really holds
 * an output document (pv-canvas marker; the stage also carries its
 * clock card element) — registers it as-is. The document is never rewritten
 * and no new window is ever created for display: a probe that comes
 * back blank was created by the probe itself and is closed again.
 */
ProgramVideoBridge.setOutputAdoptionHandler((role) => {
  const name = role === 'stage' ? 'ScrinusStageDisplay' : 'ScrinusMainAuditoriumScreen';
  let win = null;
  try { win = window.open('', name); } catch (e) { /* popups unavailable */ }
  if (!win) return;
  try {
    const doc = win.document;
    const isOutput = !!(doc && doc.getElementById && doc.getElementById('pv-canvas')
      && (role !== 'stage' || doc.getElementById('stage-clock')));
    if (isOutput) {
      ProgramVideoBridge.registerOutputWindow(win, role);
    } else if (doc && doc.URL === 'about:blank' && !doc.body?.children.length) {
      win.close();
    }
  } catch (e) { /* window gone or foreign — nothing to adopt */ }
});


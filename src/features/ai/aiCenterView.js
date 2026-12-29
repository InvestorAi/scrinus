/**
 * SCRINUS AI Center View
 * Pulpit speech transcription, scripture detection queue, confidence badges,
 * real-time micro-notes, latency telemetry monitor, benchmarks, and exports.
 */

import { aiStore } from '../../stores/aiStore.js';
import { speechEngine } from './speechEngine.js';
import { SermonIntelligence } from './sermonIntelligence.js';
import { appStore } from '../../stores/appStore.js';
import { eventBus } from '../../core/eventBus.js';
import { latencyTelemetry } from './latencyTelemetry.js';
import { PermissionsEngine, requirePermission } from '../../core/permissions.js';
import { PlanService } from '../../core/plans.js';
import { esc } from '../../core/html.js';

export class AICenterView {

  // EventBus subscription bookkeeping: attachEvents runs on every render,
  // and each run used to stack another set of bus handlers (closures pinning
  // detached DOM) that were never removed. Subscriptions made through
  // _trackedOn are drained at the start of the next attach (audit 2026-12-04).
  static _trackedOn(eventName, fn) {
    if (!this._busUnsubs) this._busUnsubs = [];
    // Was: this._trackedOn(eventName, fn) — infinite self-recursion that
    // threw RangeError on every attach and blanked the whole AI Center
    // view (introduced in audit commit 981a313; fixed 2026-12-04).
    this._busUnsubs.push(eventBus.on(eventName, fn));
  }

  static _resetBusSubs() {
    (this._busUnsubs || []).forEach((u) => { try { u(); } catch (e) {} });
    this._busUnsubs = [];
  }
  static render() {
    const {
      isListening,
      autopilotMode,
      transcriptSegments,
      detectedScriptures,
      microNoteEvents = [],
      detectedSongs = [],
      notes,
      summary,
      telemetry
    } = aiStore.getState();

    const { church } = appStore.getState();
    // E3: latency telemetry / SLA detail is Admin-only diagnostics.
    // Non-admin operators keep the live-status summary (the SLA pill in
    // the audio status bar above) but not the Telemetry tab.
    const canAccessAdmin = PermissionsEngine.hasPermission(appStore.getState().currentUser, 'can_access_admin');
    const repurposed = SermonIntelligence.generateRepurposedContent(summary.title, church.pastor);

    return `
      <section class="page ai-center-page">
        <!-- AI Control Header -->
        <div class="page-heading">
          <div>
            <span class="eyebrow">INTELLIGENT MINISTRY COPILOT</span>
            <h1>AI Center & Speech Intelligence</h1>
            <p class="subheading">Continuous pulpit speech recognition, automated scripture detection queue, real-time notes, and sermon repurposing.</p>
          </div>
          <div class="heading-actions">
            <!-- Autopilot Mode Selector -->
            <label class="autopilot-mode-label">Autopilot:
              <select id="ai-select-autopilot">
                <option value="Manual" ${autopilotMode === 'Manual' ? 'selected' : ''}>Manual (Operator controls all)</option>
                <option value="Assisted" ${autopilotMode === 'Assisted' ? 'selected' : ''}>Assisted (AI recommends to queue)</option>
                <option value="Automatic" ${autopilotMode === 'Automatic' ? 'selected' : ''}>Automatic (Auto-approves 95%+)</option>
                <option value="Emergency" ${autopilotMode === 'Emergency' ? 'selected' : ''}>Emergency (AI disabled)</option>
              </select>
            </label>

            <!-- Main Mic Toggle Button -->
            <button class="primary-button ${isListening ? 'listening-active-btn' : ''}" id="ai-btn-listen-toggle">
              <span>${isListening ? '⏸' : '▶'}</span> ${isListening ? 'Pause AI Listening' : 'Start AI Listening'} ${PlanService.badgeHtml('ai_listening')}
            </button>

          </div>
        </div>

        <!-- Live Audio VU & Realtime Telemetry Banner -->
        <div class="ai-audio-status-bar panel">
          <div class="audio-vu-meter-wrap">
            <span class="vu-label">SPEECH INPUT VU:</span>
            <div class="vu-meter-track">
              <div class="vu-meter-fill" id="ai-vu-fill" style="width: ${isListening ? '55%' : '0%'};"></div>
            </div>
            <span class="vu-db-text" id="ai-vu-db">${isListening ? '-16 dB (Active)' : 'Muted'}</span>
          </div>
          <div class="audio-mode-indicator">
            <span class="status-dot"></span>
            <strong>Mode: ${esc(String(autopilotMode || '').toUpperCase())}</strong>

            <!-- Realtime Telemetry HUD Pill -->
            <div class="realtime-sla-pill ${telemetry && telemetry.slaBreached ? 'sla-breached' : 'sla-compliant'}" id="ai-sla-pill">
              <span class="pill-dot">●</span>
              <span class="pill-text">
                P95: <strong>${telemetry ? telemetry.p95 : 0}ms</strong> · P50: <strong>${telemetry ? telemetry.p50 : 0}ms</strong>
                <span class="sla-badge">${telemetry && telemetry.slaBreached ? 'SLA BREACH' : 'SLA &le;300ms'}</span>
              </span>
            </div>
          </div>
        </div>

        <!-- 2-Column AI Operations Grid -->
        <div class="ai-operations-grid">
          <!-- Left Column: Live Speech Transcript Stream -->
          <div class="transcript-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">LIVE PULPIT SPEECH</span>
                <h3>Streaming Transcript</h3>
              </div>
              <span class="offline-label"><i></i> Realtime Lane A (&le;300ms)</span>
            </div>

            <div class="transcript-scroll-box" id="ai-transcript-box">
              ${transcriptSegments.length === 0 ? '<div class="empty-notice transcript-empty-notice">Awaiting speech… the live transcript will stream here as the pulpit speaks.</div>' : ''}
              ${transcriptSegments
                .map(
                  (seg) => `
                <div class="transcript-entry">
                  <span class="transcript-time">[${esc(seg.timestamp)}]</span>
                  <strong class="transcript-speaker">${esc(seg.speaker)}:</strong>
                  <span class="transcript-text">${esc(seg.text)}</span>
                </div>
              `
                )
                .join('')}
              <div class="transcript-entry transcript-interim-entry" id="ai-transcript-interim-row" style="display:none;">
                <span class="transcript-time" id="ai-interim-time">[--:--:--]</span>
                <strong class="transcript-speaker">Live:</strong>
                <span class="transcript-text interim-live-text" id="ai-interim-text"></span>
              </div>
            </div>

            <div class="transcript-panel-footer">
              <input type="text" id="ai-test-speech-input" placeholder="Type or paste pulpit speech to test detector... (press Enter)" />
              <button class="secondary-button small" id="ai-btn-test-speech">Simulate Speech</button>
            </div>
          </div>

          <!-- Right Column: AI SCRIPTURE DETECTION QUEUE -->
          <div class="detection-queue-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">AI DETECTIONS (${detectedScriptures.length})</span>
                <h3>Scripture Confidence Queue</h3>
              </div>
              <span class="auto-approve-badge ${autopilotMode === 'Automatic' ? 'auto-active' : ''}">
                ${autopilotMode === 'Automatic' ? 'Auto-Approval 95%+' : 'Operator Approval Required'}
              </span>
            </div>

            <div class="detection-queue-list" id="ai-detection-list">
              ${detectedScriptures.length === 0 && detectedSongs.length === 0 ? '<div class="empty-notice detection-empty-notice">No detections yet — scriptures the AI hears will appear here for approval.</div>' : ''}
              ${
                detectedSongs.length > 0
                  ? `
                <div class="detected-songs-section">
                  <span class="eyebrow" style="color:var(--green); margin-bottom:8px; display:block;">AI SONG DETECTION (PRD §33)</span>
                  ${detectedSongs
                    .map(
                      (s) => `
                    <div class="detection-card conf-high song-match-card" data-id="${esc(s.id)}">
                      <div class="detection-top">
                        <div class="detection-ref-wrap">
                          <span class="conf-dot" style="background:#34d399; box-shadow:0 0 8px #34d399;">●</span>
                          <strong>🎵 ${esc(s.title)}</strong>
                          <span class="conf-percent">${s.confidence.toFixed(1)}% Match</span>
                        </div>
                        <span class="detection-strategy-badge">Worship Library</span>
                      </div>
                      <small style="color:var(--nav-muted); display:block; margin: 4px 0;">Matched lyric: “${esc(s.matchedPhrase)}” (${esc(s.sectionLabel)})</small>
                      <div class="detection-actions">
                        <button class="primary-button small btn-cue-song" data-id="${esc(s.id)}">Stage Lyrics <span>→</span></button>
                        <button class="icon-button btn-dismiss-song" data-id="${esc(s.id)}" title="Dismiss">✕</button>
                      </div>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              `
                  : ''
              }

              ${detectedScriptures
                .map(
                  (item) => `
                <div class="detection-card ${item.status === 'superseded' ? 'conf-superseded' : item.confidence >= 95 ? 'conf-high' : item.confidence >= 85 ? 'conf-med' : 'conf-low'}" data-id="${esc(item.id)}">
                  <div class="detection-top">
                    <div class="detection-ref-wrap">
                      <span class="conf-dot">●</span>
                      <strong>${esc(item.reference)}</strong>
                      <span class="conf-percent">${item.confidence.toFixed(1)}%</span>
                      ${item.status === 'superseded' ? '<span class="superseded-badge">SUPERSEDED</span>' : ''}
                      ${item.status === 'live' ? '<span class="live-badge">ON AIR</span>' : ''}
                    </div>
                    <span class="detection-strategy-badge">${esc(item.type || item.method)}</span>
                    <span class="detection-time">${esc(item.timestamp)}</span>
                  </div>

                  ${item.status === 'confirmed' && item.text && item.text.trim()
                    ? `<p class="detection-verse-body">“${esc(item.text)}”</p>

                  <div class="detection-actions">
                    <button class="secondary-button small det-btn-preview" data-id="${esc(item.id)}">Preview</button>
                    <button class="primary-button small det-btn-live" data-id="${esc(item.id)}">Go Live <span>→</span></button>
                    <button class="icon-button det-btn-reject" data-id="${esc(item.id)}" title="Reject suggestion">✕</button>
                  </div>`
                    : `<p class="detection-verse-body">Not verified in the bundled Bible — kept as a note only, not projectable.</p>

                  <div class="detection-actions">
                    <span class="live-badge" style="background:#8a6d1f;">NOT VERIFIED</span>
                    <button class="icon-button det-btn-reject" data-id="${esc(item.id)}" title="Reject suggestion">✕</button>
                  </div>`}
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <!-- Lower Section: Real-Time Micro-Notes, Latency Telemetry, Notes, Summaries & Repurposing -->
        <div class="sermon-intelligence-section panel">
          <div class="sermon-tabs-header">
            <div class="intel-tabs" id="intel-tabs">
              <button class="intel-tab active" data-tab="micro-notes">⚡ Real-Time Micro-Notes (<span id="micro-notes-badge-count">${microNoteEvents.length}</span>)</button>
              <button class="intel-tab" data-tab="notes">📝 AI Sermon Notes (<span id="sermon-notes-badge-count">${notes.length}</span>)</button>
              ${canAccessAdmin ? '<button class="intel-tab" data-tab="telemetry">📊 Realtime Telemetry & SLA</button>' : ''}
              <button class="intel-tab" data-tab="summary">Sermon Summary</button>
              <button class="intel-tab" data-tab="repurpose">Content Repurposing</button>
            </div>
            <div class="sermon-export-actions">
              <button class="secondary-button small" id="ai-btn-export-txt">Export TXT</button>
              <button class="secondary-button small" id="ai-btn-export-transcript">Transcript TXT</button>
              <button class="secondary-button small" id="ai-btn-export-srt">Captions SRT</button>
              <button class="secondary-button small" id="ai-btn-export-vtt">Captions VTT</button>
              <button class="secondary-button small" id="ai-btn-export-md">Export Markdown</button>
              <button class="primary-button small" id="ai-btn-print-pdf">Print / PDF <span>⎙</span></button>
            </div>
          </div>

          <!-- Tab 1: Real-Time Micro-Notes (Lane A sub-300ms events) -->
          <div class="intel-tab-content active" id="tab-content-micro-notes">
            <div class="micro-notes-toolbar">
              <span class="micro-notice">Realtime Lane A micro-events extracted locally in &lt;5ms without cloud LLM blocking.</span>
              <span class="micro-count-pill">${microNoteEvents.length} Captured Events</span>
            </div>
            <div class="notes-cards-grid" id="ai-micro-notes-grid">
              ${microNoteEvents.length === 0
                ? '<div class="empty-notice">Awaiting speech... Micro-events (KEY_IDEA, POINT, QUOTE, APPLICATION, PRAYER) will stream here in realtime.</div>'
                : microNoteEvents
                    .map(
                      (e) => `
                <div class="note-card panel micro-event-card ${esc(String(e.type || '').toLowerCase())}">
                  <div class="micro-card-top">
                    <span class="note-category">${esc(e.type)}</span>
                    <span class="micro-state-tag ${esc(String(e.status || '').toLowerCase())}">${esc(e.status)}</span>
                    <span class="micro-timestamp">${esc(e.timestamp)}</span>
                  </div>
                  <p class="note-text">${esc(e.text)}</p>
                </div>
              `
                    )
                    .join('')}
            </div>
          </div>

          <!-- Tab 2: Latency Telemetry & SLA Monitor (Admin only — E3) -->
          ${canAccessAdmin ? `
          <div class="intel-tab-content" id="tab-content-telemetry" style="display:none;">
            <div class="telemetry-dashboard-grid">
              <!-- KPI Row -->
              <div class="telemetry-kpis">
                <div class="telemetry-kpi-card">
                  <span class="kpi-label">P50 LATENCY</span>
                  <strong class="kpi-val" id="tele-p50">${telemetry ? telemetry.p50 : 0}ms</strong>
                  <small class="kpi-sub">Target &le;100ms</small>
                </div>
                <div class="telemetry-kpi-card">
                  <span class="kpi-label">P90 LATENCY</span>
                  <strong class="kpi-val" id="tele-p90">${telemetry ? telemetry.p90 : 0}ms</strong>
                  <small class="kpi-sub">Target &le;200ms</small>
                </div>
                <div class="telemetry-kpi-card highlight">
                  <span class="kpi-label">P95 LATENCY (SLA)</span>
                  <strong class="kpi-val" id="tele-p95">${telemetry ? telemetry.p95 : 0}ms</strong>
                  <small class="kpi-sub ${telemetry && telemetry.slaBreached ? 'sub-breach' : 'sub-ok'}" id="tele-sla-label">
                    ${telemetry && telemetry.slaBreached ? '⚠️ BREACHED (>300ms)' : '✓ COMPLIANT (&le;300ms)'}
                  </small>
                </div>
                <div class="telemetry-kpi-card">
                  <span class="kpi-label">P99 LATENCY</span>
                  <strong class="kpi-val" id="tele-p99">${telemetry ? telemetry.p99 : 0}ms</strong>
                  <small class="kpi-sub">Target &le;500ms</small>
                </div>
                <div class="telemetry-kpi-card">
                  <span class="kpi-label">BOTTLENECK</span>
                  <strong class="kpi-val" id="tele-bottleneck" style="font-size:1.05rem;">${esc(telemetry ? telemetry.bottleneck : 'None')}</strong>
                  <small class="kpi-sub">Component attribution</small>
                </div>
              </div>

              <!-- Component Splits Table & Benchmark Controls -->
              <div class="telemetry-details-split">
                <div class="panel telemetry-subpanel">
                  <h4>Component Latency Breakdown (Averaged Window)</h4>
                  <table class="telemetry-breakdown-table">
                    <thead>
                      <tr><th>Subsystem</th><th>Target</th><th>Measured Average</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>ASR Partial Delivery / Jitter</td><td>0–100ms</td>
                        <td id="split-asr">${telemetry && telemetry.breakdown ? telemetry.breakdown.asrArrival : 0}ms</td>
                        <td><span class="tele-status-tag tag-ok">Normal</span></td>
                      </tr>
                      <tr>
                        <td>Incremental Token Parser</td><td>&lt;10ms</td>
                        <td id="split-parser">${telemetry && telemetry.breakdown ? telemetry.breakdown.parser : 0}ms</td>
                        <td><span class="tele-status-tag tag-ok">Optimized</span></td>
                      </tr>
                      <tr>
                        <td>Deterministic Context Resolution</td><td>&lt;5ms</td>
                        <td id="split-context">${telemetry && telemetry.breakdown ? telemetry.breakdown.context : 0}ms</td>
                        <td><span class="tele-status-tag tag-ok">Sub-ms</span></td>
                      </tr>
                      <tr>
                        <td>Local In-Memory Bible Lookup</td><td>&lt;10ms</td>
                        <td id="split-lookup">${telemetry && telemetry.breakdown ? telemetry.breakdown.lookup : 0}ms</td>
                        <td><span class="tele-status-tag tag-ok">O(1) RAM</span></td>
                      </tr>
                      <tr>
                        <td>Confidence Scoring & Safety</td><td>&lt;5ms</td>
                        <td id="split-confidence">${telemetry && telemetry.breakdown ? telemetry.breakdown.confidence : 0}ms</td>
                        <td><span class="tele-status-tag tag-ok">Instant</span></td>
                      </tr>
                      <tr>
                        <td>Event Bus Fanout (SCRIPTURE_READY)</td><td>&lt;5ms</td>
                        <td id="split-event">${telemetry && telemetry.breakdown ? telemetry.breakdown.event : 0}ms</td>
                        <td><span class="tele-status-tag tag-ok">Synchronous</span></td>
                      </tr>
                    </tbody>
                  </table>
                </div>

              </div>
            </div>
          </div>
          ` : ''}

          <!-- Tab 3: Deep AI Sermon Notes (Lane A + Lane B) -->
          <div class="intel-tab-content" id="tab-content-notes" style="display:none;">
            <div class="micro-notes-toolbar" style="margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span class="status-pip pulse-emerald"></span>
                <span class="micro-notice" style="font-weight: 600; color: #34d399;" id="ai-notes-live-indicator">● AI Note Taker Active — Writing notes live from pulpit speech</span>
              </div>
              <span class="micro-count-pill" id="ai-notes-count-pill">${notes.length} Active Notes</span>
            </div>
            <div class="notes-cards-grid" id="ai-deep-notes-grid">
              ${notes
                .map(
                  (n) => `
                <div class="note-card panel" data-note-id="${esc(n.id)}">
                  <div class="note-card-top" style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
                    <span class="note-category">${esc(String(n.category || '').toUpperCase())}</span>
                    <button class="secondary-button small btn-push-note-lower-third" data-cat="${esc(n.category)}" data-content="${esc(n.content || '')}" style="font-size: 10px; padding: 2px 8px;">▤ Push to Lower-Third</button>
                  </div>
                  <p class="note-text">${esc(n.content)}</p>
                </div>
              `
                )
                .join('')}
            </div>
          </div>

          <!-- Tab 4: Summary (Lane B) -->
          <div class="intel-tab-content" id="tab-content-summary" style="display:none;">
            <div class="summary-box">
              ${summary.title ? `
              <h3>${esc(summary.title)}</h3>
              <p class="summary-oneliner"><strong>One-Liner:</strong> ${esc(summary.oneLiner)}</p>
              <div class="summary-detailed">
                <strong>Detailed Pastoral Synopsis:</strong>
                <p>${esc(summary.detailed)}</p>
              </div>` : '<div class="empty-state-notice">No sermon captured yet in this session. Start AI Listening during the message and the summary will be written here from the live transcript.</div>'}
            </div>
          </div>

          <!-- Tab 5: Content Repurposing (Lane B) -->
          <div class="intel-tab-content" id="tab-content-repurpose" style="display:none;">
            <div class="repurpose-grid">
              <div class="repurpose-card panel">
                <span class="eyebrow">FACEBOOK POST</span>
                <pre class="repurpose-text">${esc(repurposed.facebook)}</pre>
                <button class="secondary-button small btn-copy-repurpose">Copy Post</button>
              </div>
              <div class="repurpose-card panel">
                <span class="eyebrow">INSTAGRAM CAPTION</span>
                <pre class="repurpose-text">${esc(repurposed.instagram)}</pre>
                <button class="secondary-button small btn-copy-repurpose">Copy Caption</button>
              </div>
              <div class="repurpose-card panel">
                <span class="eyebrow">WHATSAPP DEVOTIONAL</span>
                <pre class="repurpose-text">${esc(repurposed.whatsapp)}</pre>
                <button class="secondary-button small btn-copy-repurpose">Copy Message</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  static attachEvents(container) {
    this._resetBusSubs();
    const listenBtn = container.querySelector('#ai-btn-listen-toggle');
    const autopilotSelect = container.querySelector('#ai-select-autopilot');
    const testSpeechInput = container.querySelector('#ai-test-speech-input');
    const testSpeechBtn = container.querySelector('#ai-btn-test-speech');
    const transcriptBox = container.querySelector('#ai-transcript-box');
    const vuFill = container.querySelector('#ai-vu-fill');
    const vuDb = container.querySelector('#ai-vu-db');

    const interimRow = container.querySelector('#ai-transcript-interim-row');
    const interimText = container.querySelector('#ai-interim-text');
    const interimTime = container.querySelector('#ai-interim-time');

    // Telemetry DOM elements
    const slaPill = container.querySelector('#ai-sla-pill');
    const teleP50 = container.querySelector('#tele-p50');
    const teleP90 = container.querySelector('#tele-p90');
    const teleP95 = container.querySelector('#tele-p95');
    const teleP99 = container.querySelector('#tele-p99');
    const teleBottleneck = container.querySelector('#tele-bottleneck');
    const teleSlaLabel = container.querySelector('#tele-sla-label');

    // Scroll transcript to bottom
    if (transcriptBox) transcriptBox.scrollTop = transcriptBox.scrollHeight;

    listenBtn?.addEventListener('click', () => {
      // Flag only (2026-12-05): the app-level engine follows the
      // aiStore flag via the event bus — direct start/stop calls here
      // double-drove the session, the same defect the AI Suite modal
      // had. aiStore owns the session; views flip the flag.
      aiStore.toggleListening();
      if (!aiStore.isListening) aiStore.setSessionNotice(null);
      eventBus.emit('view:refresh');
    });

    autopilotSelect?.addEventListener('change', (e) => {
      aiStore.setAutopilotMode(e.target.value);
    });

    // VU meter listener
    this._trackedOn('audio:vu', (level) => {
      if (vuFill) vuFill.style.width = `${level}%`;
      if (vuDb) vuDb.textContent = level > 0 ? `-${Math.max(6, 40 - Math.round(level * 0.35))} dB` : 'Muted';
    });

    // Interim streaming transcript listener for zero-lag captions
    this._trackedOn('ai:interim', (data) => {
      if (!interimRow || !interimText) return;
      if (data && data.text) {
        interimRow.style.display = 'flex';
        interimText.textContent = data.text;
        if (interimTime) interimTime.textContent = `[${data.timestamp}]`;
        if (transcriptBox) transcriptBox.scrollTop = transcriptBox.scrollHeight;
      } else {
        interimRow.style.display = 'none';
      }
    });

    // Realtime Telemetry listener (Granular DOM update without full page rerender)
    this._trackedOn('telemetry:updated', (stats) => {
      if (!stats) return;

      if (slaPill) {
        slaPill.className = `realtime-sla-pill ${stats.slaBreached ? 'sla-breached' : 'sla-compliant'}`;
        const pillText = slaPill.querySelector('.pill-text');
        if (pillText) {
          pillText.innerHTML = `P95: <strong>${stats.p95}ms</strong> · P50: <strong>${stats.p50}ms</strong> <span class="sla-badge">${stats.slaBreached ? 'SLA BREACH' : 'SLA &le;300ms'}</span>`;
        }
      }

      if (teleP50) teleP50.textContent = `${stats.p50}ms`;
      if (teleP90) teleP90.textContent = `${stats.p90}ms`;
      if (teleP95) teleP95.textContent = `${stats.p95}ms`;
      if (teleP99) teleP99.textContent = `${stats.p99}ms`;
      if (teleBottleneck) teleBottleneck.textContent = stats.bottleneck;
      if (teleSlaLabel) {
        teleSlaLabel.className = `kpi-sub ${stats.slaBreached ? 'sub-breach' : 'sub-ok'}`;
        teleSlaLabel.textContent = stats.slaBreached ? '⚠️ BREACHED (>300ms)' : '✓ COMPLIANT (<=300ms)';
      }

      // Splits
      if (stats.breakdown) {
        const b = stats.breakdown;
        const sAsr = container.querySelector('#split-asr');
        const sParser = container.querySelector('#split-parser');
        const sCtx = container.querySelector('#split-context');
        const sLookup = container.querySelector('#split-lookup');
        const sConf = container.querySelector('#split-confidence');
        const sEvent = container.querySelector('#split-event');

        if (sAsr) sAsr.textContent = `${b.asrArrival}ms`;
        if (sParser) sParser.textContent = `${b.parser}ms`;
        if (sCtx) sCtx.textContent = `${b.context}ms`;
        if (sLookup) sLookup.textContent = `${b.lookup}ms`;
        if (sConf) sConf.textContent = `${b.confidence}ms`;
        if (sEvent) sEvent.textContent = `${b.event}ms`;
      }
    });

    // Realtime Micro-note event listener (Prepends directly to DOM)
    this._trackedOn('ai:micro_note', (event) => {
      const grid = container.querySelector('#ai-micro-notes-grid');
      const tabBadge = container.querySelector('#micro-notes-badge-count');
      if (tabBadge) {
        const cur = parseInt(tabBadge.textContent) || 0;
        tabBadge.textContent = cur + 1;
      }
      if (!grid || !event) return;

      const empty = grid.querySelector('.empty-notice');
      if (empty) empty.remove();

      const card = document.createElement('div');
      card.className = `note-card panel micro-event-card ${String(event.type || '').toLowerCase().replace(/[^a-z0-9-]/g, '')}`;
      card.innerHTML = `
        <div class="micro-card-top">
          <span class="note-category">${esc(event.type)}</span>
          <span class="micro-state-tag ${esc(String(event.status || '').toLowerCase())}">${esc(event.status)}</span>
          <span class="micro-timestamp">${esc(event.timestamp)}</span>
        </div>
        <p class="note-text">${esc(event.text)}</p>
      `;
      grid.prepend(card);
    });

    // Realtime Transcript Entry listener (Appends directly to DOM)
    this._trackedOn('ai:transcript_added', (seg) => {
      if (!transcriptBox || !seg) return;
      transcriptBox.querySelector('.transcript-empty-notice')?.remove();
      const entry = document.createElement('div');
      entry.className = 'transcript-entry';
      entry.innerHTML = `
        <span class="transcript-time">[${esc(seg.timestamp)}]</span>
        <strong class="transcript-speaker">${esc(seg.speaker)}:</strong>
        <span class="transcript-text">${esc(seg.text)}</span>
      `;
      if (interimRow) {
        transcriptBox.insertBefore(entry, interimRow);
      } else {
        transcriptBox.appendChild(entry);
      }
      transcriptBox.scrollTop = transcriptBox.scrollHeight;
    });

    // Realtime Scripture Detection listener (Prepends directly to queue)
    this._trackedOn('ai:scripture_detected', (det) => {
      const list = container.querySelector('#ai-detection-list');
      if (!list || !det) return;
      const existing = list.querySelector(`[data-id="${det.id}"]`);
      if (existing) return;
      list.querySelector('.detection-empty-notice')?.remove();

      const card = document.createElement('div');
      card.className = `detection-card ${det.confidence >= 95 ? 'conf-high' : det.confidence >= 85 ? 'conf-med' : 'conf-low'}`;
      card.dataset.id = det.id;
      card.innerHTML = `
        <div class="detection-top">
          <div class="detection-ref-wrap">
            <span class="conf-dot">●</span>
            <strong>${esc(det.reference)}</strong>
            <span class="conf-percent">${det.confidence.toFixed(1)}%</span>
            ${det.status === 'live' ? '<span class="live-badge">ON AIR</span>' : ''}
          </div>
          <span class="detection-strategy-badge">${esc(det.type || det.method)}</span>
          <span class="detection-time">${esc(det.timestamp)}</span>
        </div>
        ${det.status === 'confirmed' && det.text && det.text.trim()
          ? `<p class="detection-verse-body">“${esc(det.text)}”</p>
        <div class="detection-actions">
          <button class="secondary-button small det-btn-preview" data-id="${esc(det.id)}">Preview</button>
          <button class="primary-button small det-btn-live" data-id="${esc(det.id)}">Go Live <span>→</span></button>
          <button class="icon-button det-btn-reject" data-id="${esc(det.id)}" title="Reject suggestion">✕</button>
        </div>`
          : `<p class="detection-verse-body">Not verified in the bundled Bible — kept as a note only, not projectable.</p>
        <div class="detection-actions">
          <span class="live-badge" style="background:#8a6d1f;">NOT VERIFIED</span>
          <button class="icon-button det-btn-reject" data-id="${esc(det.id)}" title="Reject suggestion">✕</button>
        </div>`}
      `;

      card.querySelector('.det-btn-preview')?.addEventListener('click', () => aiStore.previewScripture(det.id));
      card.querySelector('.det-btn-live')?.addEventListener('click', () => aiStore.sendScriptureLive(det.id));
      card.querySelector('.det-btn-reject')?.addEventListener('click', () => {
        aiStore.rejectScripture(det.id);
        card.remove();
      });

      list.prepend(card);
    });

    // Realtime AI Sermon Notes listener (Updates #ai-deep-notes-grid)
    const bindNoteCardButtons = (parent) => {
      parent.querySelectorAll('.btn-push-note-lower-third').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cat = btn.dataset.cat;
          const content = btn.dataset.content;
          liveStore.setPreview({
            type: 'titles',
            title: cat,
            text: content,
            subtitle: `${appStore.getState().church.pastor || 'Speaker'} · AI Sermon Notes`
          });
          eventBus.emit('toast:notify', {
            type: 'success',
            title: 'Pushed to Stage',
            message: `Cued [${cat}] to preview stage.`
          });
        });
      });
    };

    bindNoteCardButtons(container);

    this._trackedOn('ai:notes_updated', (updatedNotes) => {
      const grid = container.querySelector('#ai-deep-notes-grid');
      const countPill = container.querySelector('#ai-notes-count-pill');
      const tabBadge = container.querySelector('#sermon-notes-badge-count');
      if (!grid || !Array.isArray(updatedNotes)) return;

      if (countPill) countPill.textContent = `${updatedNotes.length} Active Notes`;
      if (tabBadge) tabBadge.textContent = updatedNotes.length;

      const liveInd = container.querySelector('#ai-notes-live-indicator');
      if (liveInd) {
        liveInd.style.color = '#6ee7b7';
        liveInd.textContent = '● AI Note Taker: Note recorded from speech!';
        setTimeout(() => {
          if (liveInd) {
            liveInd.style.color = '#34d399';
            liveInd.textContent = '● AI Note Taker Active — Writing notes live from pulpit speech';
          }
        }, 2000);
      }

      grid.innerHTML = updatedNotes.map(n => `
        <div class="note-card panel note-card-fresh" data-note-id="${esc(n.id)}">
          <div class="note-card-top" style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
            <span class="note-category">${esc(String(n.category || '').toUpperCase())}</span>
            <button class="secondary-button small btn-push-note-lower-third" data-cat="${esc(n.category)}" data-content="${esc(n.content || '')}" style="font-size: 10px; padding: 2px 8px;">▤ Push to Lower-Third</button>
          </div>
          <p class="note-text">${esc(n.content)}</p>
        </div>
      `).join('');

      bindNoteCardButtons(grid);
    });

    // Realtime Summary listener (Updates #tab-content-summary)
    this._trackedOn('ai:summary_updated', (summary) => {
      const sumTab = container.querySelector('#tab-content-summary');
      if (!sumTab || !summary) return;
      const titleEl = sumTab.querySelector('h3');
      const oneLinerEl = sumTab.querySelector('.summary-oneliner');
      const detailedEl = sumTab.querySelector('.summary-detailed p');
      if (titleEl) titleEl.textContent = summary.title || '';
      if (oneLinerEl) oneLinerEl.innerHTML = `<strong>One-Liner:</strong> ${esc(summary.oneLiner || '')}`;
      if (detailedEl) detailedEl.textContent = summary.detailed || '';
    });

    // Simulated speech testing (no full page reload)
    const runTestSpeech = async () => {
      const text = testSpeechInput?.value?.trim();
      if (!text) return;
      testSpeechInput.value = '';
      const t0 = performance.now();
      await speechEngine.handleFinalTranscript(text, 0.98, t0);
    };

    testSpeechBtn?.addEventListener('click', runTestSpeech);
    testSpeechInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') runTestSpeech();
    });

    // Detection queue buttons
    container.querySelectorAll('.det-btn-preview').forEach((btn) => {
      btn.addEventListener('click', () => aiStore.previewScripture(btn.dataset.id));
    });

    container.querySelectorAll('.det-btn-live').forEach((btn) => {
      btn.addEventListener('click', () => aiStore.sendScriptureLive(btn.dataset.id));
    });

    container.querySelectorAll('.det-btn-reject').forEach((btn) => {
      btn.addEventListener('click', () => {
        aiStore.rejectScripture(btn.dataset.id);
        btn.closest('.detection-card')?.remove();
      });
    });

    // Song detection cueing & dismissal
    container.querySelectorAll('.btn-cue-song').forEach((btn) => {
      btn.addEventListener('click', () => {
        aiStore.cueDetectedSong(btn.dataset.id);
      });
    });

    container.querySelectorAll('.btn-dismiss-song').forEach((btn) => {
      btn.addEventListener('click', () => {
        aiStore.dismissDetectedSong(btn.dataset.id);
        btn.closest('.song-match-card')?.remove();
      });
    });

    // Tabs switching
    container.querySelectorAll('.intel-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        container.querySelectorAll('.intel-tab').forEach((t) => t.classList.remove('active'));
        container.querySelectorAll('.intel-tab-content').forEach((c) => (c.style.display = 'none'));

        tab.classList.add('active');
        const target = container.querySelector(`#tab-content-${tab.dataset.tab}`);
        if (target) target.style.display = 'block';
      });
    });

    // Exports
    container.querySelector('#ai-btn-export-txt')?.addEventListener('click', () => {
      if (!requirePermission('can_export_sermons', 'export sermon notes')) return;
      const content = SermonIntelligence.exportAsPlainText();
      SermonIntelligence.downloadFile('sermon-notes-scrinus.txt', content, 'text/plain');
    });

    container.querySelector('#ai-btn-export-md')?.addEventListener('click', () => {
      if (!requirePermission('can_export_sermons', 'export sermon notes')) return;
      const content = SermonIntelligence.exportAsMarkdown();
      SermonIntelligence.downloadFile('sermon-notes-scrinus.md', content, 'text/markdown');
    });

    container.querySelector('#ai-btn-print-pdf')?.addEventListener('click', () => {
      if (!requirePermission('can_export_sermons', 'print the sermon report')) return;
      SermonIntelligence.printReport();
    });

    // Caption / transcript exports (2026-12-27). Timing comes from each
    // segment's elapsedMs stamp; older segments without one are spaced
    // by word count, and the file says so in its first cue only when
    // that fallback was used.
    const captionCues = () => {
      const segments = aiStore.getState().transcriptSegments || [];
      let cursor = 0;
      let estimated = false;
      const cues = segments.filter((seg) => seg && seg.text).map((seg) => {
        const words = String(seg.text).trim().split(/\s+/).filter(Boolean).length;
        const durMs = Math.min(7000, Math.max(2000, words * 400));
        let start;
        if (typeof seg.elapsedMs === 'number') {
          start = Math.max(seg.elapsedMs, cursor);
        } else {
          estimated = true;
          start = cursor;
        }
        const end = start + durMs;
        cursor = end + 120;
        return { start, end, text: String(seg.text).trim() };
      });
      return { cues, estimated };
    };
    const cueTime = (ms, sep) => {
      const total = Math.max(0, Math.round(ms));
      const h = Math.floor(total / 3600000).toString().padStart(2, '0');
      const m = Math.floor((total % 3600000) / 60000).toString().padStart(2, '0');
      const sec = Math.floor((total % 60000) / 1000).toString().padStart(2, '0');
      const milli = (total % 1000).toString().padStart(3, '0');
      return `${h}:${m}:${sec}${sep}${milli}`;
    };
    const exportCaptions = (kind) => {
      if (!requirePermission('can_export_sermons', 'export captions')) return;
      const { cues, estimated } = captionCues();
      if (!cues.length) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'Nothing to Export Yet', message: 'Start AI Listening and let the transcript build first, then export captions.' });
        return;
      }
      const sep = kind === 'srt' ? ',' : '.';
      const body = cues.map((cue, i) => `${kind === 'srt' ? `${i + 1}\n` : ''}${cueTime(cue.start, sep)} --> ${cueTime(cue.end, sep)}\n${cue.text}`).join('\n\n');
      const content = kind === 'vtt' ? `WEBVTT\n\n${body}\n` : `${body}\n`;
      SermonIntelligence.downloadFile(`sermon-captions-scrinus.${kind}`, content, kind === 'vtt' ? 'text/vtt' : 'application/x-subrip');
      if (estimated) {
        eventBus.emit('toast:notify', { type: 'info', title: 'Caption Timing Estimated', message: 'Some older transcript segments had no timing stamp, so their caption times were spaced by word count.' });
      }
    };
    container.querySelector('#ai-btn-export-srt')?.addEventListener('click', () => exportCaptions('srt'));
    container.querySelector('#ai-btn-export-vtt')?.addEventListener('click', () => exportCaptions('vtt'));
    container.querySelector('#ai-btn-export-transcript')?.addEventListener('click', () => {
      if (!requirePermission('can_export_sermons', 'export the transcript')) return;
      const segments = aiStore.getState().transcriptSegments || [];
      if (!segments.length) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'Nothing to Export Yet', message: 'Start AI Listening and let the transcript build first, then export it.' });
        return;
      }
      const churchName = appStore.getState().church?.name || 'SCRINUS';
      const lines = [`${churchName} — sermon transcript`, `Exported ${new Date().toLocaleString()}`, ''];
      segments.forEach((seg) => {
        if (seg && seg.text) lines.push(`[${seg.timestamp || ''}] ${seg.speaker || 'Speaker'}: ${seg.text}`);
      });
      SermonIntelligence.downloadFile('sermon-transcript-scrinus.txt', lines.join('\n'), 'text/plain');
    });


    container.querySelectorAll('.btn-copy-repurpose').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.previousElementSibling.textContent;
        navigator.clipboard.writeText(text);
        eventBus.emit('toast:notify', { type: 'success', title: 'Copied to Clipboard', message: 'Ready to paste into church social channels.' });
      });
    });

  }
}

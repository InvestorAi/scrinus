/**
 * SCRINUS Ministry Analytics View
 * Honest, locally-measured analytics: everything on this page is computed
 * from THIS workstation's real activity (the current AI session and the
 * detector's own latency telemetry).
 *
 * Production rule (2026-12-04): this page previously displayed invented
 * ministry statistics (service counts, citation rankings, a 97.2%
 * "accuracy" figure) as if they were measured. That demo data is gone.
 * When nothing has happened yet, the page says so.
 */

import { appStore } from '../../stores/appStore.js';
import { aiStore } from '../../stores/aiStore.js';
import { latencyTelemetry } from '../ai/latencyTelemetry.js';
import { esc } from '../../core/html.js';
import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { PlanService } from '../../core/plans.js';

export class AnalyticsView {
  static render() {
    const { church } = appStore.getState();
    const ai = aiStore.getState();
    const telemetry = latencyTelemetry.getStats();

    const detections = ai.detectedScriptures || [];
    const segments = ai.transcriptSegments || [];
    const hasActivity = detections.length > 0 || segments.length > 0 || telemetry.count > 0;

    // Real ranking: how often each reference was actually detected.
    const refCounts = new Map();
    for (const d of detections) {
      if (d.reference) refCounts.set(d.reference, (refCounts.get(d.reference) || 0) + 1);
    }
    const topScriptures = [...refCounts.entries()]
      .map(([ref, count]) => ({ ref, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
    const maxCount = topScriptures.length ? topScriptures[0].count : 0;

    const fmtMs = (v) => (v ? `${Math.round(v)} ms` : '—');

    return `
      <section class="page analytics-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">MINISTRY INSIGHTS & TELEMETRY</span>
            <h1>Service & Preaching Analytics</h1>
            <p class="subheading">Measured on this workstation from real use — the current AI session and the scripture detector's own latency telemetry${church?.name ? ` for ${esc(church.name)}` : ''}.</p>
          </div>
        </div>

        ${!hasActivity ? `
        <div class="panel" style="padding: 14px 16px;">
          <div class="empty-state-notice">
            <strong>No activity measured yet.</strong><br/>
            Analytics appear here as your team works: run the AI listener during a service and this page will show the scriptures detected, the transcript captured, and the detector's real measured latency. Nothing here is estimated or pre-filled.
          </div>
        </div>` : `
        <!-- KPI Metric Cards Grid -->
        <div class="analytics-kpi-grid">
          <div class="kpi-card panel">
            <span class="eyebrow">SCRIPTURES DETECTED (SESSION)</span>
            <strong>${detections.length}</strong>
            <small class="kpi-delta">Detected by the AI listener in the current session</small>
          </div>
          <div class="kpi-card panel">
            <span class="eyebrow">TRANSCRIPT SEGMENTS</span>
            <strong>${segments.length}</strong>
            <small class="kpi-delta">Captured in the current session</small>
          </div>
          <div class="kpi-card panel">
            <span class="eyebrow">DETECTIONS MEASURED</span>
            <strong>${telemetry.count}</strong>
            <small class="kpi-delta">Latency samples recorded by the detector</small>
          </div>
          <div class="kpi-card panel">
            <span class="eyebrow">AVG DETECTION LATENCY</span>
            <strong>${fmtMs(telemetry.avg)}</strong>
            <small class="kpi-delta">P95: ${fmtMs(telemetry.p95)} · Max: ${fmtMs(telemetry.max)}</small>
          </div>
        </div>

        <div class="analytics-charts-grid">
          <div class="chart-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">PULPIT ANCHORS</span>
                <h3>Most Detected Scriptures (Session)</h3>
              </div>
              <span class="offline-label"><i></i> Measured Data</span>
            </div>
            <div class="bar-chart-list">
              ${topScriptures.length === 0 ? '<div class="empty-state-notice">No scriptures detected yet in this session.</div>' : topScriptures.map((s) => `
                <div class="bar-chart-row">
                  <div class="bar-label-wrap">
                    <strong>${esc(s.ref)}</strong>
                    <span>${s.count} time${s.count > 1 ? 's' : ''}</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill coral-bar" style="width: ${maxCount ? Math.round((s.count / maxCount) * 100) : 0}%;"></div>
                  </div>
                </div>`).join('')}
            </div>
          </div>

          <div class="panel ai-telemetry-detail">
            <div class="panel-header">
              <span class="eyebrow">AI TELEMETRY</span>
              <h3>Detector Pipeline (Measured)</h3>
            </div>
            <div class="telemetry-stats-rows">
              <div class="stat-row"><span>Average total processing:</span><strong>${fmtMs(telemetry.avg)}</strong></div>
              <div class="stat-row"><span>Median (P50):</span><strong>${fmtMs(telemetry.p50)}</strong></div>
              <div class="stat-row"><span>P95:</span><strong>${fmtMs(telemetry.p95)}</strong></div>
              <div class="stat-row"><span>Slowest detection:</span><strong>${fmtMs(telemetry.max)}</strong></div>
              <div class="stat-row"><span>Samples:</span><strong>${telemetry.count}</strong></div>
            </div>
          </div>
        </div>`}

        <!-- Song usage / CCLI report: one row per song actually taken
             live from the Songs library, logged at the moment it went
             live. Empty until the first song is used — never pre-filled. -->
        <div class="panel" style="margin-top:16px;">
          <div class="panel-header">
            <div>
              <span class="eyebrow">SONG USAGE · CCLI REPORTING</span>
              <h3>Songs Taken Live</h3>
            </div>
            <button class="secondary-button small" id="btn-song-usage-csv">Export CSV ${PlanService.badgeHtml('ccli_export')}</button>
          </div>
          <p style="margin:0 0 12px; color:#94a3b8; font-size:13px; line-height:1.6;">
            Every time a song from your Songs library is taken live, it is logged here with its CCLI number
            (set it on the song in Songs → Edit Details) — the record your church needs for its CCLI report.
          </p>
          <div id="song-usage-wrap">
            <div class="loading-state">Loading song usage…</div>
          </div>
        </div>
      </section>
    `;
  }

  static async attachEvents(container) {
    // Read-only analytics — figures refresh each time the view is opened.
    // The song-usage table loads from the local database (async), then
    // fills its placeholder below.
    const wrap = container.querySelector('#song-usage-wrap');
    if (!wrap) return;
    let rows = [];
    try {
      rows = (await db.getAll(TABLE_NAMES.SONG_USAGE)) || [];
    } catch (e) {
      rows = [];
    }
    rows.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));

    if (!rows.length) {
      wrap.innerHTML = '<div class="empty-state-notice">No song usage logged yet. When a song is taken live from the Songs library, it will appear here with the date, time and its CCLI number.</div>';
    } else {
      const shown = rows.slice(0, 200);
      wrap.innerHTML = `
        <table class="scrinus-table">
          <thead>
            <tr><th>Date &amp; Time</th><th>Song</th><th>CCLI</th><th>Section Taken Live</th><th>Where</th></tr>
          </thead>
          <tbody>
            ${shown.map((r) => `
              <tr>
                <td>${esc(r.at ? new Date(r.at).toLocaleString() : '—')}</td>
                <td><strong>${esc(r.songTitle || '—')}</strong></td>
                <td>${r.ccli ? esc(r.ccli) : '<span style="color:#94a3b8;">not set</span>'}</td>
                <td>${esc(r.section || '—')}</td>
                <td>${esc(r.context || '—')}</td>
              </tr>`).join('')}
          </tbody>
        </table>
        <p style="margin:10px 0 0; color:#94a3b8; font-size:12px;">${rows.length} usage entr${rows.length === 1 ? 'y' : 'ies'} logged${rows.length > shown.length ? ` · showing the latest ${shown.length}` : ''}.</p>
      `;
    }

    container.querySelector('#btn-song-usage-csv')?.addEventListener('click', () => {
      // PLAN GATE (2026-12-06): exporting the CCLI usage report is a
      // Standard action. The report itself stays fully visible on Free —
      // only the export is gated; no data is hidden or locked.
      if (!PlanService.requireFeature('ccli_export', 'export the CCLI usage report')) return;
      const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [
        ['Date', 'Time', 'Song', 'CCLI', 'Section Taken Live', 'Context'].map(cell).join(','),
        ...rows.map((r) => {
          const d = r.at ? new Date(r.at) : null;
          return [
            d ? d.toLocaleDateString() : '',
            d ? d.toLocaleTimeString() : '',
            r.songTitle || '',
            r.ccli || '',
            r.section || '',
            r.context || ''
          ].map(cell).join(',');
        })
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'scrinus-song-usage.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
  }
}

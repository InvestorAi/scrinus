import {
  aiStore,
  latencyTelemetry
} from "./chunk-2YH6ZETW.js";
import {
  esc
} from "./chunk-BNP2EWNS.js";
import "./chunk-FDJGQMVG.js";
import {
  appStore
} from "./chunk-JNK3MC6B.js";
import "./chunk-SLU7FRVX.js";
import "./chunk-TDR2PKSV.js";

// src/features/analytics/analyticsView.js
var AnalyticsView = class {
  static render() {
    const { church } = appStore.getState();
    const ai = aiStore.getState();
    const telemetry = latencyTelemetry.getStats();
    const detections = ai.detectedScriptures || [];
    const segments = ai.transcriptSegments || [];
    const hasActivity = detections.length > 0 || segments.length > 0 || telemetry.count > 0;
    const refCounts = /* @__PURE__ */ new Map();
    for (const d of detections) {
      if (d.reference) refCounts.set(d.reference, (refCounts.get(d.reference) || 0) + 1);
    }
    const topScriptures = [...refCounts.entries()].map(([ref, count]) => ({ ref, count })).sort((a, b) => b.count - a.count).slice(0, 5);
    const maxCount = topScriptures.length ? topScriptures[0].count : 0;
    const fmtMs = (v) => v ? `${Math.round(v)} ms` : "\u2014";
    return `
      <section class="page analytics-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">MINISTRY INSIGHTS & TELEMETRY</span>
            <h1>Service & Preaching Analytics</h1>
            <p class="subheading">Measured on this workstation from real use \u2014 the current AI session and the scripture detector's own latency telemetry${church?.name ? ` for ${esc(church.name)}` : ""}.</p>
          </div>
        </div>

        ${!hasActivity ? `
        <div class="panel" style="padding: 28px;">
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
            <small class="kpi-delta">P95: ${fmtMs(telemetry.p95)} \xB7 Max: ${fmtMs(telemetry.max)}</small>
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
                    <span>${s.count} time${s.count > 1 ? "s" : ""}</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill coral-bar" style="width: ${maxCount ? Math.round(s.count / maxCount * 100) : 0}%;"></div>
                  </div>
                </div>`).join("")}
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
      </section>
    `;
  }
  static attachEvents(container) {
  }
};
export {
  AnalyticsView
};

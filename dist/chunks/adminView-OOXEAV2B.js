import {
  exportDataBackup,
  importDataBackup,
  parseDataBackup
} from "./chunk-CD3DV2QC.js";
import {
  MicroNoteEngine,
  ScriptureDetector,
  localBibleIndex,
  realtimeContextResolver
} from "./chunk-KMAAY3JH.js";
import {
  SermonIntelligence
} from "./chunk-N5GUBTKS.js";
import {
  AccountSync
} from "./chunk-IWLFNJMQ.js";
import {
  latencyTelemetry
} from "./chunk-NYVWDOHA.js";
import "./chunk-TKISHTK7.js";
import "./chunk-Z2HQC5F6.js";
import {
  AccountsClient,
  MeetingSettings,
  PlanService
} from "./chunk-PZPCLEBG.js";
import "./chunk-JDSGMSIZ.js";
import "./chunk-TNK6CJSY.js";
import "./chunk-WIR374XI.js";
import {
  esc
} from "./chunk-BNP2EWNS.js";
import "./chunk-XON4BNHD.js";
import {
  appStore,
  eventBus
} from "./chunk-UYJ7FYTL.js";
import {
  db
} from "./chunk-W4JU6VT4.js";
import {
  DEFAULT_ROLES,
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/ai/benchmarkSuite.js
var BenchmarkSuite = class {
  /**
   * Runs fn with live telemetry suspended, restoring it afterwards even on
   * failure. All public test entry points go through here.
   */
  static async _withCleanTelemetry(fn) {
    latencyTelemetry.suspended = true;
    try {
      return await fn();
    } finally {
      latencyTelemetry.suspended = false;
    }
  }
  static async runTest1_Romans828(iterations = 1e3) {
    return this._withCleanTelemetry(() => this._runTest1_Romans828(iterations));
  }
  static async runTest2_QuotationMatch(iterations = 200) {
    return this._withCleanTelemetry(() => this._runTest2_QuotationMatch(iterations));
  }
  static async runTest3_ContextualResolution(iterations = 200) {
    return this._withCleanTelemetry(() => this._runTest3_ContextualResolution(iterations));
  }
  static async runTest4_PredictiveNextVerse(iterations = 200) {
    return this._withCleanTelemetry(() => this._runTest4_PredictiveNextVerse(iterations));
  }
  static async runTest5_ContinuousSermonLoad(totalSegments = 1e4, scriptureCadence = 100) {
    return this._withCleanTelemetry(() => this._runTest5_ContinuousSermonLoad(totalSegments, scriptureCadence));
  }
  /**
   * Helper to compute percentile stats for any array of numbers
   */
  static computeStats(latencies) {
    if (!latencies || latencies.length === 0) return { p50: 0, p90: 0, p95: 0, p99: 0, max: 0, min: 0, avg: 0 };
    const sorted = [...latencies].sort((a, b) => a - b);
    const count = sorted.length;
    const getP = (p) => sorted[Math.min(count - 1, Math.floor(p / 100 * count))];
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    return {
      count,
      p50: parseFloat(getP(50).toFixed(2)),
      p90: parseFloat(getP(90).toFixed(2)),
      p95: parseFloat(getP(95).toFixed(2)),
      p99: parseFloat(getP(99).toFixed(2)),
      max: parseFloat(sorted[count - 1].toFixed(2)),
      min: parseFloat(sorted[0].toFixed(2)),
      avg: parseFloat((sum / count).toFixed(2))
    };
  }
  /**
   * ACCEPTANCE TEST 1:
   * "Turn with me to Romans chapter eight verse twenty-eight."
   * Run 1,000 times, measuring end-to-end Lane A processing latency.
   * Target: P50 <= 100ms, P95 <= 300ms, P99 <= 500ms
   */
  static async _runTest1_Romans828(iterations = 1e3) {
    const latencies = [];
    let detectedCount = 0;
    let verifiedRef = null;
    realtimeContextResolver.reset();
    localBibleIndex.clearPredictiveCache();
    for (let i = 0; i < iterations; i++) {
      const phrase = "Turn with me to Romans chapter eight verse twenty-eight.";
      const t0 = performance.now();
      const detected = await ScriptureDetector.analyzeText(phrase, `bench_seg_${i}`, t0);
      const noteEvent = MicroNoteEngine.extractMicroEvent(phrase, `bench_seg_${i}`);
      const elapsed = performance.now() - t0;
      latencies.push(elapsed);
      if (detected && detected.reference.toLowerCase() === "romans 8:28") {
        detectedCount++;
        verifiedRef = detected.reference;
      }
    }
    const stats = this.computeStats(latencies);
    const passed = stats.p95 <= 300 && detectedCount === iterations;
    const report = {
      testId: "TEST_1_ROMANS_8_28_BENCHMARK",
      title: "1,000-Run Romans 8:28 End-to-End Processing Benchmark",
      iterations,
      detectedCount,
      accuracy: `${(detectedCount / iterations * 100).toFixed(1)}%`,
      verifiedRef,
      slaTarget: "<= 300ms P95",
      passed,
      stats
    };
    return report;
  }
  /**
   * ACCEPTANCE TEST 2:
   * "The Lord is my shepherd, I shall not want."
   * Identify Psalm 23:1 through local in-memory quotation matching.
   */
  static async _runTest2_QuotationMatch(iterations = 200) {
    const phrase = "The Lord is my shepherd, I shall not want.";
    const latencies = [];
    let matchSuccess = 0;
    let matchedRef = null;
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      const detected = await ScriptureDetector.analyzeText(phrase, `quote_seg_${i}`, t0);
      const elapsed = performance.now() - t0;
      latencies.push(elapsed);
      if (detected && (detected.reference.toLowerCase() === "psalms 23:1" || detected.reference.toLowerCase() === "psalm 23:1")) {
        matchSuccess++;
        matchedRef = detected.reference;
      }
    }
    const stats = this.computeStats(latencies);
    const passed = stats.p95 <= 300 && matchSuccess === iterations;
    const report = {
      testId: "TEST_2_PSALM_23_1_QUOTATION",
      title: "Psalm 23:1 Local In-Memory Quotation Matching",
      iterations,
      matchSuccess,
      accuracy: `${(matchSuccess / iterations * 100).toFixed(1)}%`,
      matchedRef,
      slaTarget: "<= 300ms P95",
      passed,
      stats
    };
    return report;
  }
  /**
   * ACCEPTANCE TEST 3:
   * Context: "Turn to Romans chapter eight."
   * Then: "Read verse twenty-eight."
   * Resolves Romans 8:28 without an LLM.
   */
  static async _runTest3_ContextualResolution(iterations = 200) {
    const latencies = [];
    let successCount = 0;
    for (let i = 0; i < iterations; i++) {
      realtimeContextResolver.reset();
      await ScriptureDetector.analyzeText("Turn to Romans chapter eight.");
      const t0 = performance.now();
      const detected = await ScriptureDetector.analyzeText("Read verse twenty-eight.", `ctx_seg_${i}`, t0);
      const elapsed = performance.now() - t0;
      latencies.push(elapsed);
      if (detected && detected.reference.toLowerCase() === "romans 8:28" && detected.method === "CONTEXTUAL_RELATIVE") {
        successCount++;
      }
    }
    const stats = this.computeStats(latencies);
    const passed = stats.p95 <= 300 && successCount === iterations;
    const report = {
      testId: "TEST_3_CONTEXTUAL_RELATIVE_RESOLUTION",
      title: "Two-Step Contextual Relative Verse Resolution (No LLM)",
      iterations,
      successCount,
      accuracy: `${(successCount / iterations * 100).toFixed(1)}%`,
      slaTarget: "<= 300ms P95",
      passed,
      stats
    };
    return report;
  }
  /**
   * ACCEPTANCE TEST 4:
   * Context: "Romans 8:28..."
   * Then: "Now let's read the next verse."
   * Resolves Romans 8:29 instantly from predictive pre-cache without network call.
   */
  static async _runTest4_PredictiveNextVerse(iterations = 200) {
    const latencies = [];
    let successCount = 0;
    let preStagedCount = 0;
    for (let i = 0; i < iterations; i++) {
      realtimeContextResolver.reset();
      localBibleIndex.clearPredictiveCache();
      await ScriptureDetector.analyzeText("Romans 8:28");
      if (localBibleIndex.predictiveCache.has("romans 8:29")) {
        preStagedCount++;
      }
      const t0 = performance.now();
      const detected = await ScriptureDetector.analyzeText("Now let's read the next verse.", `next_seg_${i}`, t0);
      const elapsed = performance.now() - t0;
      latencies.push(elapsed);
      if (detected && detected.reference.toLowerCase() === "romans 8:29" && detected.method === "RELATIVE_NEXT_VERSE") {
        successCount++;
      }
    }
    const stats = this.computeStats(latencies);
    const passed = stats.p95 <= 10 && successCount === iterations && preStagedCount === iterations;
    const report = {
      testId: "TEST_4_PREDICTIVE_NEXT_VERSE",
      title: "Predictive Next-Verse Pre-Cache Resolution (Zero Network)",
      iterations,
      successCount,
      preStagedCount,
      accuracy: `${(successCount / iterations * 100).toFixed(1)}%`,
      preCacheAccuracy: `${(preStagedCount / iterations * 100).toFixed(1)}%`,
      slaTarget: "<= 10ms (Instant Cache)",
      passed,
      stats
    };
    return report;
  }
  /**
   * ACCEPTANCE TEST 5:
   * Continuous Sermon Load Simulation (fast-forward, NOT a 60-minute soak):
   * Feeds 10,000 transcript segments and 100 scripture detections back-to-back
   * as fast as the machine allows, verifying P95 latency does not degrade
   * between the first and last 1,000 segments. It makes no real-time or
   * memory-leak claim — earlier copy called this a "60-minute" run, which
   * it never was (audit §4.6).
   */
  static async _runTest5_ContinuousSermonLoad(totalSegments = 1e4, scriptureCadence = 100) {
    const corpus = [
      "Beloved church, we are gathered here to understand God\u2019s eternal covenant.",
      "Faith requires us to trust God even when we don\u2019t understand what He is doing.",
      "Turn with me to Romans chapter eight verse twenty-eight.",
      "And we know that all things work together for good for those who love God.",
      "Now look at the next verse.",
      "The Lord is my shepherd, I shall not want.",
      "He makes me lie down in green pastures, he leads me beside still waters.",
      "Remember the Lord your God, for it is He that gives you the ability to produce wealth.",
      "For by wise counsel thou shalt make thy war: and in multitude of counsellors there is safety.",
      "How can you desire breakthrough without battle preparedness?"
    ];
    const latenciesFirst1000 = [];
    const latenciesLast1000 = [];
    let detectedScriptures = 0;
    let microNotesExtracted = 0;
    const tStart = performance.now();
    for (let i = 0; i < totalSegments; i++) {
      const phrase = corpus[i % corpus.length];
      const isScriptureMoment = i % scriptureCadence === 0;
      const t0 = performance.now();
      if (isScriptureMoment) {
        const detected = await ScriptureDetector.analyzeText(phrase, `load_${i}`, t0);
        if (detected) detectedScriptures++;
      }
      const note = MicroNoteEngine.extractMicroEvent(phrase, `load_${i}`);
      if (note) microNotesExtracted++;
      const elapsed = performance.now() - t0;
      if (i < 1e3) {
        latenciesFirst1000.push(elapsed);
      } else if (i >= totalSegments - 1e3) {
        latenciesLast1000.push(elapsed);
      }
    }
    const totalDurationSeconds = parseFloat(((performance.now() - tStart) / 1e3).toFixed(2));
    const statsFirst1000 = this.computeStats(latenciesFirst1000);
    const statsLast1000 = this.computeStats(latenciesLast1000);
    const passed = statsLast1000.p95 <= 300 && statsLast1000.p95 <= statsFirst1000.p95 * 2 + 5;
    const report = {
      testId: "TEST_5_CONTINUOUS_SERMON_LOAD",
      title: `Continuous Sermon Load Simulation (${totalSegments.toLocaleString()} Segments, Fast-Forward)`,
      totalSegments,
      totalDurationSeconds,
      detectedScriptures,
      microNotesExtracted,
      statsFirst1000,
      statsLast1000,
      degradationCheck: `${statsLast1000.p95}ms vs initial ${statsFirst1000.p95}ms`,
      passed
    };
    return report;
  }
  /**
   * Runs the complete test suite and returns consolidated results
   */
  static async runAll() {
    const r1 = await this.runTest1_Romans828(1e3);
    const r2 = await this.runTest2_QuotationMatch(200);
    const r3 = await this.runTest3_ContextualResolution(200);
    const r4 = await this.runTest4_PredictiveNextVerse(200);
    const r5 = await this.runTest5_ContinuousSermonLoad(1e4, 100);
    const allPassed = r1.passed && r2.passed && r3.passed && r4.passed && r5.passed;
    return {
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      allPassed,
      overallSLA: allPassed ? "COMPLIANT (<=300ms P95 Target Met)" : "BREACHED",
      results: [r1, r2, r3, r4, r5]
    };
  }
};
if (typeof window !== "undefined") {
  window.BenchmarkSuite = BenchmarkSuite;
}

// src/features/admin/adminView.js
var STREAM_DESTINATIONS = [
  ["youtube", "YouTube Live"],
  ["facebook", "Facebook Live"],
  ["tiktok", "TikTok Live"],
  ["instagram", "Instagram Live"],
  ["x_twitter", "X / Twitter Live"],
  ["twitch", "Twitch TV"],
  ["church_online", "Church Online / Restream"],
  ["custom_rtmp", "Custom RTMP / SRT Server"]
];
var STREAM_REVEAL_BTN = '<button type="button" class="password-reveal-btn" data-password-reveal aria-label="Show password" aria-pressed="false" title="Show password"><svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-closed" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg></button>';
function membershipRoleLabel(role) {
  switch (role) {
    case "owner":
      return "Admin (Owner)";
    case "admin":
      return "Admin";
    case "operator":
      return "Operator";
    case "viewer":
      return "Viewer";
    default:
      return role || "";
  }
}
var AdminView = class _AdminView {
  static render() {
    const { church, currentUser } = appStore.getState();
    const rolesRows = DEFAULT_ROLES.map((role) => {
      const isWildcard = role.permissions.includes("*");
      const canAdmin = isWildcard || role.permissions.includes("can_access_admin");
      return `
        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
          <td style="padding: 12px 14px;"><strong style="color: #ffffff;">${esc(role.name)}</strong></td>
          <td style="padding: 12px 14px; color: #94a3b8;">${esc(role.description || "")}</td>
          <td style="padding: 12px 14px; color: #94a3b8;">${isWildcard ? "All permissions" : `${role.permissions.length} permissions`}</td>
          <td style="padding: 12px 14px;">${canAdmin ? '<span style="color:#f87171;">\u25CF Admin</span>' : '<span style="color:#34d399;">\u25CF Operator</span>'}</td>
        </tr>`;
    }).join("");
    return `
      <section class="page settings-page admin-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">WORKSPACE ADMINISTRATION</span>
            <h1>\u{1F6E1} Admin</h1>
            <p class="subheading">Meeting network, access, data and benchmarks for ${church?.name ? esc(church.name) : "this workspace"}. Signed in as ${esc(currentUser?.name || "Owner")}. Operators and volunteers never see this area \u2014 day-to-day controls stay in Settings.</p>
          </div>
        </div>

        <div class="settings-layout-grid">
          <div class="settings-category-nav panel">
            <button class="settings-nav-btn sa-nav-btn active" data-tab="network">\u{1F30D} ScrinusMeet Network</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="users">\u{1F465} Users & Roles</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="account">\u2601 Account & Team</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="integrations">\u{1F517} Integrations</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="data">\u{1F4BE} Data Management</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="diagnostics">\u{1FA7A} Benchmarks</button>
          </div>

          <div class="settings-content-area panel">

            <!-- MEETING NETWORK -->
            <div class="settings-pane sa-pane" id="sa-pane-network">
              <span class="eyebrow">INTEGRATIONS \xB7 SCRINUSMEET NETWORK</span>
              <h3>ScrinusMeet over the Internet</h3>
              <p>Guests can join over the internet by default: Scrinus uses its public meeting house automatically, with no setup in this browser. Only change the address below if your church runs its own public Scrinus server.</p>

              <div class="settings-meetings-card" style="background:rgba(56,132,255,0.07); border:1px solid rgba(56,132,255,0.3); border-radius:12px; padding:20px; margin-top:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                  <div>
                    <strong style="font-size:16px; color:#fff;">\u{1F30D} Public ScrinusMeet Server</strong>
                  </div>
                  <span id="sa-meetings-pill" class="status-pill ${MeetingSettings.hasPublicUrl() ? "online" : "standby"}">${MeetingSettings.hasPublicUrl() ? "\u25CF Internet ScrinusMeet On" : "\u25CB Local ScrinusMeet Only"}</span>
                </div>
                <div class="settings-form-grid" style="margin-top:16px;">
                  <label style="grid-column: span 2;">Public ScrinusMeet Server URL
                    <input type="text" id="sa-meetings-public-url" value="${esc(MeetingSettings.getOverrideUrl())}" placeholder="Automatic: ${esc(MeetingSettings.getPublicUrl() || "local only on this network")} \u2014 enter an address only for your own public server" style="margin-top:6px;" />
                  </label>
                </div>
                <div style="margin-top:14px;">
                  <button class="primary-button" id="sa-btn-save-meeting-net" type="button">Save ScrinusMeet Network Settings</button>
                </div>
                <p style="color:#c8d4dc; font-size:13px; line-height:1.55; margin:14px 0 0; padding:12px 14px; background:rgba(0,0,0,0.25); border-radius:8px;">How connecting works: meetings first try a direct connection between participants. On strict networks \u2014 some offices, hotels and mobile carriers \u2014 no direct path exists, and the meeting server relays the video and voice for those guests instead. The relay settings live with the platform and reach every participant and guest automatically \u2014 there is nothing for the church to configure. The public meeting house is automatic on Scrinus online. An address entered above is an optional override for a church-run public server and is saved in this browser only; leave it empty to use the automatic address. Local mode remains available in the ScrinusMeet panel for guests on the church Wi-Fi.</p>
              </div>
            </div>

            <!-- USERS & ROLES -->
            <div class="settings-pane sa-pane" id="sa-pane-users" style="display:none;">
              <span class="eyebrow">ACCESS CONTROL</span>
              <h3>Users &amp; RBAC Roles</h3>
              <p>Roles decide what each operator can do. Only the Owner and Admin roles can open this Admin area. Switch the active operator from the user card at the bottom of the sidebar.</p>
              <div class="users-roles-table-wrap" style="overflow-x: auto; margin-top: 14px;">
                <table class="scrinus-table" style="width: 100%; border-collapse: collapse; font-size: 12.5px;">
                  <thead>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.12); color: #e2e8f0; text-align: left;">
                      <th style="padding: 10px 14px;">Role Name</th>
                      <th style="padding: 10px 14px;">Description</th>
                      <th style="padding: 10px 14px;">Permissions</th>
                      <th style="padding: 10px 14px;">Access Level</th>
                    </tr>
                  </thead>
                  <tbody>${rolesRows}</tbody>
                </table>
              </div>
            </div>

            <!-- ACCOUNT & TEAM (hosted accounts phase) -->
            <div class="settings-pane sa-pane" id="sa-pane-account" style="display:none;">
              <span class="eyebrow">HOSTED ACCOUNT \xB7 TEAM & SYNC</span>
              <h3>Account &amp; Team</h3>
              ${_AdminView.renderAccountPane()}
            </div>

            <!-- INTEGRATIONS \u2014 STREAM KEYS + DEVELOPER API KEYS (the church's own) -->
            <div class="settings-pane sa-pane" id="sa-pane-integrations" style="display:none;">
              <span class="eyebrow">INTEGRATIONS \xB7 STREAM KEYS &amp; DEVELOPER API</span>
              <h3>Stream Keys</h3>
              ${_AdminView.renderStreamKeysPane()}
              ${_AdminView.renderDeveloperKeysPane()}
            </div>

            <!-- DATA MANAGEMENT -->
            <div class="settings-pane sa-pane" id="sa-pane-data" style="display:none;">
              <span class="eyebrow">DATA \xB7 BACKUP &amp; RECOVERY</span>
              <h3>Data Management</h3>
              <p>Export the entire church presentation library, custom scriptures, and settings to an offline backup archive, restore from one, or reset this workstation's local settings.</p>

              <div class="storage-action-cards">
                <div class="storage-card panel">
                  <h4>Full Church Database Backup</h4>
                  <p>Downloads a single JSON archive containing all presentations, songs, custom scriptures, and configuration.</p>
                  <button class="primary-button small" id="sa-btn-export-backup">Export Backup File (.json) <span>\u2193</span></button>
                </div>
                <div class="storage-card panel">
                  <h4>Restore From Backup</h4>
                  <p>Import a previously saved SCRINUS backup file into this workstation's local database.</p>
                  <label class="secondary-button small" style="cursor:pointer; display:inline-block;">
                    Select Backup File (.json)
                    <input type="file" id="sa-file-import-backup" accept=".json" style="display:none;" />
                  </label>
                </div>
                <div class="storage-card panel">
                  <h4>Scrinus Data File (.scrinus)</h4>
                  <p>The portable file for moving this church's work to another Scrinus home \u2014 for example from this browser to the Scrinus Windows app. It carries songs, custom scriptures, announcements, presentation decks and app settings. <strong>Platform service keys are never included</strong> \u2014 they are managed centrally by the platform owner and never live in this workspace.</p>
                  <button class="primary-button small" id="sa-btn-export-scrinus">Export Data File (.scrinus) <span>\u2193</span></button>
                  <label class="secondary-button small" style="cursor:pointer; display:inline-block; margin-left:8px;">
                    Import Data File (.scrinus)
                    <input type="file" id="sa-file-import-scrinus" accept=".scrinus" style="display:none;" />
                  </label>
                </div>
              </div>

              <div class="setting-toggle-row" style="margin-top: 24px;">
                <div>
                  <strong>Local Storage Usage</strong>
                  <small id="sa-storage-usage">Measuring\u2026</small>
                </div>
              </div>

              <div class="setting-toggle-row" style="margin-top: 12px;">
                <div>
                  <strong>Reset Local Settings</strong>
                  <small>Clears this browser's saved settings and workspace state, then reloads. Your media library files stored in the local database are not deleted by this reset \u2014 use a backup export first if in doubt.</small>
                </div>
                <button class="danger-button" id="sa-btn-factory-reset" style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); color: #f87171;">\u26A0\uFE0F Reset Local Settings</button>
              </div>
            </div>

            <!-- DIAGNOSTICS -->
            <div class="settings-pane sa-pane" id="sa-pane-diagnostics" style="display:none;">
              <span class="eyebrow">SYSTEM ENGINE &amp; BENCHMARKS</span>
              <h3>Benchmarks</h3>
              <p>Acceptance checks for this workstation. The suite measures the real scripture-detection pipeline on this machine against the \u2264300ms target.</p>

              <div class="setting-toggle-row" style="margin-top: 8px;">
                <div>
                  <strong>Offline Bible Data</strong>
                  <small id="sa-bible-status">Checking the local Bible database\u2026</small>
                </div>
              </div>

              <h4 style="color:#ffffff; font-size:14px; margin: 22px 0 10px;">300ms SLA Acceptance Benchmark Suite</h4>
              <div style="display:flex; gap:10px; flex-wrap:wrap;">
                <button class="primary-button small" id="sa-btn-bench-all" type="button">\u26A1 Run All 5 Acceptance Tests</button>
                <button class="secondary-button small" id="sa-btn-bench-1" type="button">Test 1: Romans 8:28 (1,000 Runs)</button>
                <button class="secondary-button small" id="sa-btn-bench-2" type="button">Test 2: Psalm 23:1 Quotation</button>
                <button class="secondary-button small" id="sa-btn-bench-3" type="button">Test 3: Relative Verse ("verse 28")</button>
                <button class="secondary-button small" id="sa-btn-bench-4" type="button">Test 4: Next Verse Pre-Cache</button>
                <button class="secondary-button small" id="sa-btn-bench-5" type="button">Test 5: Continuous Load (10,000 Segments)</button>
              </div>
              <div class="benchmark-results-box" id="sa-benchmark-results" style="margin-top:14px; display:none;">
                <div class="benchmark-results-header">
                  <strong>Benchmark Execution Output:</strong>
                  <span id="sa-benchmark-status">Running...</span>
                </div>
                <pre id="sa-benchmark-output"></pre>
              </div>
            </div>

          </div>
        </div>
      </section>
    `;
  }
  /**
   * The Account & Team pane body. With an account session it shows the
   * church account (plan/status from the platform), the signed-in user and
   * the team manager (list is loaded live in attachEvents). In device-only
   * mode it explains the difference and offers the sign-in route — team
   * management is an account feature and is never faked locally.
   */
  static renderAccountPane() {
    const session = AccountsClient.getSession();
    const membership = AccountsClient.activeMembership();
    if (!session?.user || !membership?.account) {
      return `
        <p>This workstation is in <strong>device-only mode</strong>: everything runs and stays on this computer, and there is no team sign-in or cloud sync.</p>
        <p style="color:#94a3b8; font-size:12.5px;">Create a free church account (or sign in to yours) to sync this library to your church's other computers and to invite your media team with their own logins and roles.</p>
        <button class="primary-button small" id="sa-btn-goto-signin" type="button">Sign in / Create account <span>\u2192</span></button>
      `;
    }
    const account = membership.account;
    const canManage = membership.role === "owner" || membership.role === "admin";
    return `
      <div class="setting-toggle-row" style="margin-top: 8px;">
        <div>
          <strong>${esc(account.name)}</strong>
          <small>Signed in as ${esc(session.user.name || "")} (${esc(session.user.email || "")}) \xB7 your role: ${esc(membershipRoleLabel(membership.role))}</small>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <span class="sa-plan-pill ${PlanService.currentPlanId() === "free" ? "free" : "premium"}">${esc(PlanService.currentPlan()?.name?.toUpperCase() || "FREE")}</span>
          ${account.status === "suspended" ? '<span class="sa-plan-pill suspended">SUSPENDED</span>' : ""}
          <button class="secondary-button small" id="sa-btn-view-plans" type="button">Plans &amp; Pricing</button>
          <button class="secondary-button small" id="sa-btn-sign-out" type="button">Sign out</button>
        </div>
      </div>
      ${account.status === "suspended" ? '<p style="color:#f87171; font-size:12.5px;">This account is suspended: cloud sync and team changes are paused. Everything on this device keeps working.</p>' : '<p style="color:#94a3b8; font-size:12.5px;">Songs, service plans, media library, custom scriptures and settings sync to this account whenever this device is online. During a service everything runs locally \u2014 sync never blocks the live output.</p>'}

      <h4 style="color:#ffffff; font-size:14px; margin: 22px 0 6px;">Team members</h4>
      <p style="color:#94a3b8; font-size:12.5px;">Owners and admins manage the team. Operators run services; viewers can look but not change the library. A member who already has a SCRINUS account is added with their existing password.</p>
      <div id="sa-team-list"><p style="color:#94a3b8; font-size:12.5px;">Loading the team\u2026</p></div>

      ${canManage ? `
      <h4 style="color:#ffffff; font-size:14px; margin: 22px 0 6px;">Add a team member</h4>
      <form id="sa-team-add-form" class="settings-form-grid">
        <label>Full name
          <input name="name" required placeholder="Team member's name" />
        </label>
        <label>Email
          <input name="email" type="email" required placeholder="them@yourchurch.org" />
        </label>
        <label>Temporary password (8+ characters)
          <input name="password" type="text" required minlength="8" placeholder="Share this with them privately" />
        </label>
        <label>Role
          <select name="role">
            <option value="operator" selected>Operator \u2014 runs services</option>
            <option value="admin">Admin \u2014 manages team & settings</option>
            <option value="viewer">Viewer \u2014 read-only</option>
          </select>
        </label>
        <div>
          <button class="primary-button small" type="submit">Add member</button>
        </div>
      </form>
      <p style="color:#94a3b8; font-size:12.5px;">Share the temporary password with the member privately (in person or by phone). They sign in with it on the app's sign-in screen. If they forget it, they can use \u201CEmail me a reset link\u201D on the sign-in screen, or you can remove and re-add them here.</p>
      ` : '<p style="color:#94a3b8; font-size:12.5px;">Your role can use the library and run services, but only the church owner or an admin can change the team.</p>'}
    `;
  }
  /**
   * The Integrations pane body: the church's OWN stream destination
   * keys (owner reversal, 2026-12-06 — they moved here from the
   * platform console). Keys are held on the server under this church's
   * account; the form is painted live in attachEvents. Fields are
   * never pre-filled and a saved key is never shown back — the pane
   * reports state only (Saved / Not configured, ingest URL saved or
   * not). In device-only mode there is no account to hold keys under,
   * so the pane offers the sign-in route instead — never a local fake.
   */
  static renderStreamKeysPane() {
    const session = AccountsClient.getSession();
    const membership = AccountsClient.activeMembership();
    if (!session?.user || !membership?.account) {
      return `
        <p>Stream keys belong to your church account and are kept on the server, so the Studio on any of your computers can use them. This workstation is in <strong>device-only mode</strong>, so there is no account to hold them under yet.</p>
        <p style="color:#94a3b8; font-size:12.5px;">Sign in to your church account (or create one) and this tab will manage your YouTube, Facebook and other broadcast destination keys.</p>
        <button class="primary-button small" id="sa-btn-goto-signin-stream" type="button">Sign in / Create account <span>\u2192</span></button>
      `;
    }
    const canManage = membership.role === "owner" || membership.role === "admin";
    if (!canManage) {
      return `
        <p>Your church's broadcast destination keys, held on the server. Your role can see which destinations are ready, but only the church owner or an admin can set or change a key.</p>
        <div id="sa-stream-dests"><p style="color:#94a3b8; font-size:12.5px;">Loading your destinations\u2026</p></div>
      `;
    }
    return `
      <p>Your church's broadcast destination keys, held on the server. Type a key to set or replace it \u2014 fields are never pre-filled and saved keys are never shown to anyone: the Studio sees only which destinations are ready. Clearing a destination removes both its key and its saved ingest URL.</p>
      <form id="sa-stream-form">
        <div id="sa-stream-dests"><p style="color:#94a3b8; font-size:12.5px;">Loading your destinations\u2026</p></div>
        <div style="margin-top:18px;"><button class="primary-button small" type="submit" id="sa-stream-save">Save stream keys</button></div>
        <p id="sa-stream-error" style="color:#f87171; font-size:12.5px; display:none;"></p>
        <p id="sa-stream-saved" style="color:#34d399; font-size:12.5px; display:none;">Saved. The Studio picks up the change when it next opens.</p>
      </form>
    `;
  }
  /**
   * The Developer API keys section of the Integrations pane (2026-12-13):
   * the church's own keys for connecting its website or tools to its
   * Scrinus library. Owner/admins create, see and revoke keys; the
   * secret itself is shown exactly once, when it is created. Plain
   * wording throughout — no platform internals live here.
   */
  static renderDeveloperKeysPane() {
    const session = AccountsClient.getSession();
    const membership = AccountsClient.activeMembership();
    if (!session?.user || !membership?.account) return "";
    const canManage = membership.role === "owner" || membership.role === "admin";
    if (!canManage) {
      return `
        <h3 style="margin-top:34px;">Developer API Keys</h3>
        <p>API keys let your church website or tools read this church's songs, service plan and announcements from Scrinus. Only the church owner or an admin can create or revoke them.</p>
      `;
    }
    return `
      <h3 style="margin-top:34px;">Developer API Keys</h3>
      <p>Connect your church website or tools to this church's Scrinus library \u2014 songs, service plan, announcements, Scrinus Bible lookup and ScrinusMeet rooms. A key only ever reaches <strong>this church's</strong> library. The full guide is on the <a href="https://scrinus.brandavox.com/developers" target="_blank" rel="noopener">developers page</a>.</p>
      <p style="color:#94a3b8; font-size:12.5px;">Free churches can read through the API. Writing (adding songs, announcements and service moments, creating meetings) is included from the Standard plan. Treat a key like a password: anyone holding it can use it until you revoke it here.</p>
      <div id="sa-api-keys-list"><p style="color:#94a3b8; font-size:12.5px;">Loading your keys\u2026</p></div>
      <div id="sa-api-key-created" style="display:none; margin-top:14px; padding:14px; border:1px solid rgba(52,211,153,0.45); border-radius:10px; background:rgba(52,211,153,0.08);">
        <strong style="color:#fff;">Copy this key now \u2014 it is shown only once.</strong>
        <p style="color:#c8d4dc; font-size:12.5px; margin:6px 0 10px;">Scrinus keeps only a scrambled copy, so the key cannot be shown again. If it is lost, revoke it below and create a new one.</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <input type="text" readonly id="sa-api-key-secret" style="flex:1; min-width:260px; font-family:monospace;" />
          <button class="secondary-button small" type="button" id="sa-api-key-copy">Copy key</button>
          <button class="secondary-button small" type="button" id="sa-api-key-dismiss">Done</button>
        </div>
      </div>
      <form id="sa-api-key-form" class="settings-form-grid" style="margin-top:16px;">
        <label>Key name
          <input name="name" required maxlength="60" placeholder="e.g. Church website" />
        </label>
        <label>Access
          <select name="access">
            <option value="read" selected>Read only \u2014 look, never change</option>
            <option value="write">Read and write \u2014 can add and remove library items</option>
          </select>
        </label>
        <div>
          <button class="primary-button small" type="submit" id="sa-api-key-create">Create API key</button>
        </div>
      </form>
      <p id="sa-api-key-error" style="color:#f87171; font-size:12.5px; display:none;"></p>
    `;
  }
  static attachEvents(container) {
    if (!container) return;
    const notify = (type, title, message) => eventBus.emit("toast:notify", { type, title, message });
    container.querySelectorAll(".sa-nav-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        container.querySelectorAll(".sa-nav-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        container.querySelectorAll(".sa-pane").forEach((p) => {
          p.style.display = "none";
        });
        const target = container.querySelector(`#sa-pane-${btn.dataset.tab}`);
        if (target) target.style.display = "block";
      });
    });
    const meetingsPill = container.querySelector("#sa-meetings-pill");
    container.querySelector("#sa-btn-save-meeting-net")?.addEventListener("click", () => {
      MeetingSettings.setPublicUrl(container.querySelector("#sa-meetings-public-url")?.value || "");
      const on = MeetingSettings.hasPublicUrl();
      if (meetingsPill) {
        meetingsPill.className = `status-pill ${on ? "online" : "standby"}`;
        meetingsPill.textContent = on ? "\u25CF Internet ScrinusMeet On" : "\u25CB Local ScrinusMeet Only";
      }
      notify(
        "success",
        "ScrinusMeet Network Settings Saved \u2713",
        on ? "Guests can join ScrinusMeet from anywhere over the internet. Local mode remains available for the church Wi-Fi." : "No public meeting house is available on this local host. ScrinusMeet runs on this network only."
      );
    });
    container.querySelector("#sa-btn-export-backup")?.addEventListener("click", async () => {
      try {
        const backupJson = await db.exportBackup();
        SermonIntelligence.downloadFile(`scrinus-church-backup-${Date.now()}.json`, backupJson, "application/json");
        notify("success", "Backup Exported", "Church database archive saved.");
      } catch (err) {
        notify("error", "Backup Failed", err.message);
      }
    });
    container.querySelector("#sa-file-import-backup")?.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (file) {
        try {
          const text = await file.text();
          await db.importBackup(text);
          notify("success", "Backup Restored", "All church assets and settings restored.");
          setTimeout(() => location.reload(), 1200);
        } catch (err) {
          notify("danger", "Restore Failed", err.message);
        }
      }
    });
    container.querySelector("#sa-btn-export-scrinus")?.addEventListener("click", async () => {
      try {
        const { filename, contents } = await exportDataBackup();
        SermonIntelligence.downloadFile(filename, contents, "application/json");
        notify("success", "Data File Exported", "Songs, custom scriptures, announcements, decks and settings saved. Platform service keys are never included.");
      } catch (err) {
        notify("error", "Export Failed", err.message);
      }
    });
    container.querySelector("#sa-file-import-scrinus")?.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (file) {
        try {
          const text = await file.text();
          const summary = await importDataBackup(parseDataBackup(text));
          const landed = Object.values(summary.tables).reduce((a, b) => a + b, 0);
          notify("success", "Data File Imported", `${landed} items restored${summary.settingsApplied ? " and settings applied" : ""}. Reloading\u2026`);
          setTimeout(() => location.reload(), 1200);
        } catch (err) {
          notify("danger", "Import Failed", err.message);
        }
      }
    });
    (async () => {
      const el = container.querySelector("#sa-storage-usage");
      if (!el) return;
      try {
        if (navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          const usedMb = est.usage ? (est.usage / (1024 * 1024)).toFixed(1) : "0";
          const quotaMb = est.quota ? Math.round(est.quota / (1024 * 1024)).toLocaleString() : "\u2014";
          el.textContent = `This browser reports ${usedMb} MB used of about ${quotaMb} MB available to SCRINUS on this device.`;
        } else {
          el.textContent = "This browser does not report storage usage.";
        }
      } catch (err) {
        el.textContent = "Storage usage could not be measured in this browser.";
      }
    })();
    container.querySelector("#sa-btn-factory-reset")?.addEventListener("click", () => {
      if (confirm("Reset all local settings on this workstation to defaults? Your media library files in the local database are kept.")) {
        const RESET_PREFIXES = ["scrinus.app.state", "keryx.app.state", "scrinus.sessionRecovery", "keryx.sessionRecovery", "scrinus.shell."];
        for (const key of Object.keys(localStorage)) {
          if (RESET_PREFIXES.some((p) => key.startsWith(p))) localStorage.removeItem(key);
        }
        notify("info", "Reset Complete", "Reloading default workspace...");
        setTimeout(() => location.reload(), 1e3);
      }
    });
    (async () => {
      const el = container.querySelector("#sa-bible-status");
      if (!el) return;
      try {
        const verses = await db.getAll(TABLE_NAMES.BIBLE_VERSES);
        const translations = await db.getAll(TABLE_NAMES.BIBLE_TRANSLATIONS);
        el.textContent = `${(verses || []).length.toLocaleString()} verses indexed locally across ${(translations || []).length} bundled translation(s) (the offline well-known-verses bank).`;
      } catch (err) {
        el.textContent = "The local Bible database could not be read.";
      }
    })();
    const benchBox = container.querySelector("#sa-benchmark-results");
    const benchOut = container.querySelector("#sa-benchmark-output");
    const benchStatus = container.querySelector("#sa-benchmark-status");
    const runBench = async (label, fn) => {
      if (benchBox) benchBox.style.display = "block";
      if (benchStatus) benchStatus.textContent = "Running...";
      if (benchOut) benchOut.textContent = `Running ${label}...`;
      try {
        const res = await fn();
        const passed = res.allPassed !== void 0 ? res.allPassed : res.passed;
        if (benchStatus) benchStatus.textContent = passed ? "\u2713 Passed" : "Completed \u2014 see output";
        if (benchOut) {
          const lines = [`${label}`, `Result: ${passed ? "PASSED" : "see details"}`, ""];
          const reports = res.results || [res];
          for (const r of reports) {
            lines.push(`\u2022 ${r.title || r.name || r.test || "Test"} \u2014 ${r.passed === void 0 ? "" : r.passed ? "PASSED" : "FAILED"}`);
            if (r.stats) lines.push(`  avg ${Math.round(r.stats.avg || 0)}ms \xB7 p95 ${Math.round(r.stats.p95 || 0)}ms \xB7 max ${Math.round(r.stats.max || 0)}ms`);
            if (r.message) lines.push(`  ${r.message}`);
          }
          if (res.overallSLA) lines.push("", `Overall SLA: ${res.overallSLA}`);
          benchOut.textContent = lines.join("\n");
        }
      } catch (err) {
        if (benchStatus) benchStatus.textContent = "Failed";
        if (benchOut) benchOut.textContent = `${label} failed: ${err.message}`;
      }
    };
    const teamListEl = container.querySelector("#sa-team-list");
    const membership = AccountsClient.activeMembership();
    const accountId = membership?.account?.id;
    const canManageTeam = membership && (membership.role === "owner" || membership.role === "admin");
    const renderTeam = async () => {
      if (!teamListEl || !accountId) return;
      try {
        const data = await AccountsClient.listTeam(accountId);
        const session = AccountsClient.getSession();
        const rows = (data.members || []).map((m) => {
          const isOwner = m.role === "owner";
          const isSelf = session?.user?.id === m.id;
          const roleCell = canManageTeam && !isOwner ? `<select class="sa-team-role" data-user-id="${esc(m.id)}">
                 ${["admin", "operator", "viewer"].map((r) => `<option value="${r}" ${m.role === r ? "selected" : ""}>${membershipRoleLabel(r)}</option>`).join("")}
               </select>` : esc(membershipRoleLabel(m.role));
          const removeCell = canManageTeam && !isOwner && !isSelf ? `<button class="secondary-button small sa-team-remove" data-user-id="${esc(m.id)}" type="button">Remove</button>` : isOwner ? '<span style="color:#94a3b8;">Admin (Owner)</span>' : "";
          return `<tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
            <td style="padding: 10px 12px;"><strong style="color:#fff;">${esc(m.name)}</strong><br /><small style="color:#94a3b8;">${esc(m.email)}</small></td>
            <td style="padding: 10px 12px;">${roleCell}</td>
            <td style="padding: 10px 12px;">${removeCell}</td>
          </tr>`;
        }).join("");
        teamListEl.innerHTML = `<table class="sa-team-table"><thead><tr><th>Member</th><th>Role</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
        teamListEl.querySelectorAll(".sa-team-role").forEach((sel) => {
          sel.addEventListener("change", async () => {
            try {
              await AccountsClient.setTeamMemberRole(accountId, sel.dataset.userId, sel.value);
              notify("success", "Role updated", "The team member\u2019s role now takes effect at their next sign-in.");
            } catch (err) {
              notify("danger", "Role change failed", err.message);
              renderTeam();
            }
          });
        });
        teamListEl.querySelectorAll(".sa-team-remove").forEach((btn) => {
          btn.addEventListener("click", async () => {
            try {
              await AccountsClient.removeTeamMember(accountId, btn.dataset.userId);
              notify("success", "Member removed", "They can no longer sign in to this church account.");
              renderTeam();
            } catch (err) {
              notify("danger", "Remove failed", err.message);
            }
          });
        });
      } catch (err) {
        teamListEl.innerHTML = `<p style="color:#f87171; font-size:12.5px;">Could not load the team: ${esc(err.message)}${err.code === "network_error" ? " Check your connection and try again." : ""}</p>`;
      }
    };
    if (teamListEl && accountId) renderTeam();
    container.querySelector("#sa-team-add-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      try {
        await AccountsClient.addTeamMember(accountId, {
          name: fd.get("name"),
          email: fd.get("email"),
          password: fd.get("password"),
          role: fd.get("role")
        });
        notify("success", "Team member added", "Share the temporary password with them privately \u2014 they sign in with it.");
        e.currentTarget.reset();
        renderTeam();
      } catch (err) {
        notify("danger", "Could not add member", err.message);
      }
    });
    container.querySelector("#sa-btn-sign-out")?.addEventListener("click", async () => {
      AccountSync.stop();
      await AccountsClient.logout();
      notify("info", "Signed out", "This device is signed out of the church account. Local data on this device is unchanged.");
      eventBus.emit("view:refresh");
    });
    container.querySelector("#sa-btn-view-plans")?.addEventListener("click", () => {
      appStore.setActiveView("Plans");
    });
    container.querySelector("#sa-btn-goto-signin")?.addEventListener("click", () => {
      AccountsClient.setMode("");
      try {
        window.location.hash = "#account";
      } catch (e) {
      }
      eventBus.emit("view:refresh");
    });
    container.querySelector("#sa-btn-goto-signin-stream")?.addEventListener("click", () => {
      AccountsClient.setMode("");
      try {
        window.location.hash = "#account";
      } catch (e) {
      }
      eventBus.emit("view:refresh");
    });
    const streamDestsEl = container.querySelector("#sa-stream-dests");
    if (streamDestsEl && accountId) {
      const streamError = container.querySelector("#sa-stream-error");
      const streamSaved = container.querySelector("#sa-stream-saved");
      const showStreamError = (msg) => {
        if (streamError) {
          streamError.textContent = msg || "";
          streamError.style.display = msg ? "" : "none";
        }
      };
      const bindStreamReveals = () => {
        streamDestsEl.querySelectorAll("[data-password-reveal]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const input = btn.closest(".password-field")?.querySelector("input");
            if (!input) return;
            const showing = input.type === "password";
            input.type = showing ? "text" : "password";
            btn.classList.toggle("is-showing", showing);
            btn.setAttribute("aria-pressed", String(showing));
            btn.setAttribute("aria-label", showing ? "Hide password" : "Show password");
            btn.title = showing ? "Hide password" : "Show password";
            input.focus();
          });
        });
      };
      const paintStreamForm = (state) => {
        streamDestsEl.innerHTML = STREAM_DESTINATIONS.map(([id, label]) => {
          const st = state && state[id] || {};
          const keyPlaceholder = st.configured ? "Key saved \u2014 type a new one to replace it" : "No key saved \u2014 paste a key";
          const rtmpNote = st.rtmpSet ? "Ingest URL saved \u2014 type a new one to replace it" : "No ingest URL saved (the Studio uses its built-in default)";
          return `<div style="border-top:1px solid rgba(255,255,255,0.08); padding-top:6px; margin-top:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin:10px 0 2px;">
              <strong style="color:#fff; font-size:14px;">${label}</strong>
              <span class="status-pill ${st.configured ? "online" : "standby"}">${st.configured ? "\u25CF Configured" : "\u25CB Not configured"}</span>
            </div>
            <div class="settings-form-grid" style="margin-top:8px;">
              <label>Stream key
                <span class="password-field"><input type="password" autocomplete="off" id="sa-stream-key-${id}" placeholder="${keyPlaceholder}" />${STREAM_REVEAL_BTN}</span>
              </label>
              <label>Ingest URL
                <input type="text" autocomplete="off" id="sa-stream-rtmp-${id}" placeholder="${rtmpNote}" />
              </label>
            </div>
            <div style="margin-top:8px;"><button class="danger-button" type="button" data-stream-clear="${id}" style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); color: #f87171;">Clear ${label}</button></div>
          </div>`;
        }).join("");
        bindStreamReveals();
        streamDestsEl.querySelectorAll("button[data-stream-clear]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            await patchStreamKeys({ clear: [btn.dataset.streamClear] }, btn);
          });
        });
      };
      const paintStreamReadOnly = (destinations) => {
        streamDestsEl.innerHTML = STREAM_DESTINATIONS.map(([id, label]) => {
          const st = destinations && destinations[id] || {};
          return `<div class="setting-toggle-row" style="margin-top: 10px;">
            <div>
              <strong>${label}</strong>
              <small>Ingest URL: ${st.rtmp ? esc(st.rtmp) : "Built-in default"}</small>
            </div>
            <span class="status-pill ${st.configured ? "online" : "standby"}">${st.configured ? "\u25CF Configured" : "\u25CB Not configured"}</span>
          </div>`;
        }).join("");
      };
      const patchStreamKeys = async (body, btn) => {
        showStreamError("");
        if (streamSaved) streamSaved.style.display = "none";
        if (btn) btn.disabled = true;
        try {
          const res = await AccountsClient.updateStreamKeys(accountId, body);
          paintStreamForm(res.destinations || {});
          if (streamSaved) streamSaved.style.display = "";
        } catch (err) {
          showStreamError(`That change failed: ${err.message}${err.code === "network_error" ? " Check your connection and try again." : ""}`);
        }
        if (btn) btn.disabled = false;
      };
      if (canManageTeam) {
        AccountsClient.getStreamKeys(accountId).then((res) => paintStreamForm(res.destinations || {})).catch((err) => {
          streamDestsEl.innerHTML = `<p style="color:#f87171; font-size:12.5px;">Could not load your stream keys: ${esc(err.message)}</p>`;
        });
        container.querySelector("#sa-stream-form")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          const destinations = {};
          for (const [id] of STREAM_DESTINATIONS) {
            const key = container.querySelector(`#sa-stream-key-${id}`)?.value.trim() || "";
            const rtmp = container.querySelector(`#sa-stream-rtmp-${id}`)?.value.trim() || "";
            const entry = {};
            if (key) entry.key = key;
            if (rtmp) entry.rtmp = rtmp;
            if (key || rtmp) destinations[id] = entry;
          }
          if (!Object.keys(destinations).length) {
            showStreamError("Type a key or an ingest URL first \u2014 empty fields leave what is saved unchanged.");
            return;
          }
          await patchStreamKeys({ destinations }, container.querySelector("#sa-stream-save"));
        });
      } else {
        AccountsClient.getStreamDestinations(accountId).then((res) => paintStreamReadOnly(res.destinations || {})).catch((err) => {
          streamDestsEl.innerHTML = `<p style="color:#f87171; font-size:12.5px;">Could not load your destinations: ${esc(err.message)}</p>`;
        });
      }
    }
    const apiKeysEl = container.querySelector("#sa-api-keys-list");
    if (apiKeysEl && accountId && canManageTeam) {
      const keyError = container.querySelector("#sa-api-key-error");
      const showKeyError = (msg) => {
        if (keyError) {
          keyError.textContent = msg || "";
          keyError.style.display = msg ? "" : "none";
        }
      };
      const fmtWhen = (value) => {
        if (!value) return "never";
        const d = new Date(value);
        return Number.isNaN(d.getTime()) ? "\u2014" : d.toLocaleString();
      };
      const paintKeys = (keys) => {
        if (!keys.length) {
          apiKeysEl.innerHTML = '<p style="color:#94a3b8; font-size:12.5px;">No API keys yet. Create the first one below when your website or a tool needs to connect.</p>';
          return;
        }
        apiKeysEl.innerHTML = keys.map((k) => `
          <div class="setting-toggle-row" style="margin-top: 10px;">
            <div>
              <strong>${esc(k.name)}</strong>
              <small>${esc(k.keyPrefix)}\u2026 \xB7 ${(k.scopes || []).includes("write") ? "Read and write" : "Read only"} \xB7 created ${esc(fmtWhen(k.createdAt))} \xB7 last used ${esc(fmtWhen(k.lastUsedAt))}${k.revokedAt ? ` \xB7 <span style="color:#f87171;">revoked ${esc(fmtWhen(k.revokedAt))}</span>` : ""}</small>
            </div>
            ${k.revokedAt ? '<span class="status-pill standby">\u25CB Revoked</span>' : `<button class="danger-button" type="button" data-api-key-revoke="${esc(k.id)}" style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); color: #f87171;">Revoke</button>`}
          </div>`).join("");
        apiKeysEl.querySelectorAll("button[data-api-key-revoke]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            if (!confirm("Revoke this key? Anything using it stops working straight away. This cannot be undone \u2014 create a new key if you need one again.")) return;
            btn.disabled = true;
            showKeyError("");
            try {
              await AccountsClient.revokeApiKey(accountId, btn.dataset.apiKeyRevoke);
              await loadKeys();
              notify("success", "API Key Revoked", "That key no longer works anywhere.");
            } catch (err) {
              showKeyError(`That change failed: ${err.message}`);
              btn.disabled = false;
            }
          });
        });
      };
      const loadKeys = async () => {
        const res = await AccountsClient.listApiKeys(accountId);
        paintKeys(res.keys || []);
      };
      loadKeys().catch((err) => {
        apiKeysEl.innerHTML = `<p style="color:#f87171; font-size:12.5px;">Could not load your API keys: ${esc(err.message)}</p>`;
      });
      container.querySelector("#sa-api-key-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        showKeyError("");
        const form = e.target;
        const name = form.querySelector('[name="name"]')?.value.trim() || "";
        const access = form.querySelector('[name="access"]')?.value || "read";
        const btn = container.querySelector("#sa-api-key-create");
        if (btn) btn.disabled = true;
        try {
          const res = await AccountsClient.createApiKey(accountId, {
            name,
            scopes: access === "write" ? ["read", "write"] : ["read"]
          });
          const createdBox = container.querySelector("#sa-api-key-created");
          const secretInput = container.querySelector("#sa-api-key-secret");
          if (createdBox && secretInput && res.secret) {
            secretInput.value = res.secret;
            createdBox.style.display = "";
            secretInput.select();
          }
          form.reset();
          await loadKeys();
        } catch (err) {
          showKeyError(`That key could not be created: ${err.message}${err.code === "network_error" ? " Check your connection and try again." : ""}`);
        }
        if (btn) btn.disabled = false;
      });
      container.querySelector("#sa-api-key-copy")?.addEventListener("click", async () => {
        const secretInput = container.querySelector("#sa-api-key-secret");
        if (!secretInput?.value) return;
        try {
          await navigator.clipboard.writeText(secretInput.value);
          notify("success", "Key Copied", "Paste it somewhere safe \u2014 it will not be shown again.");
        } catch (err) {
          secretInput.select();
          notify("info", "Copy The Key", "The key is selected \u2014 copy it with your keyboard.");
        }
      });
      container.querySelector("#sa-api-key-dismiss")?.addEventListener("click", () => {
        const createdBox = container.querySelector("#sa-api-key-created");
        const secretInput = container.querySelector("#sa-api-key-secret");
        if (secretInput) secretInput.value = "";
        if (createdBox) createdBox.style.display = "none";
      });
    }
    container.querySelector("#sa-btn-bench-all")?.addEventListener("click", () => runBench("Complete 5-Test Acceptance Suite", () => BenchmarkSuite.runAll()));
    container.querySelector("#sa-btn-bench-1")?.addEventListener("click", () => runBench("Test 1: Romans 8:28 (1,000 Iterations)", () => BenchmarkSuite.runTest1_Romans828(1e3)));
    container.querySelector("#sa-btn-bench-2")?.addEventListener("click", () => runBench("Test 2: Psalm 23:1 Local Quotation (200 Iterations)", () => BenchmarkSuite.runTest2_QuotationMatch(200)));
    container.querySelector("#sa-btn-bench-3")?.addEventListener("click", () => runBench("Test 3: Contextual Resolution (200 Iterations)", () => BenchmarkSuite.runTest3_ContextualResolution(200)));
    container.querySelector("#sa-btn-bench-4")?.addEventListener("click", () => runBench("Test 4: Predictive Next-Verse (200 Iterations)", () => BenchmarkSuite.runTest4_PredictiveNextVerse(200)));
    container.querySelector("#sa-btn-bench-5")?.addEventListener("click", () => runBench("Test 5: Continuous Load (10,000 Segments, Fast-Forward)", () => BenchmarkSuite.runTest5_ContinuousSermonLoad(1e4, 100)));
  }
};
export {
  AdminView,
  STREAM_DESTINATIONS,
  membershipRoleLabel
};

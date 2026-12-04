/**
 * SCRINUS Super Admin View — owner-only system administration.
 *
 * Everything infrastructure lives here, moved out of the general Settings
 * in the 2026-12-04 production pass: AI provider API keys (Gemini, Groq,
 * plus the OCR.Space fallback key for Intake photo-to-text) and
 * the transcription provider choice, the meeting network configuration
 * (public meetings server + TURN), stream keys and NDI configuration, the
 * HTTP Control API reference, user roles, data management (backup export /
 * restore / reset) and diagnostics (acceptance benchmarks).
 *
 * Access is enforced by the router (RBAC permission
 * `can_access_super_admin`, held only by the owner / super-admin roles via
 * their wildcard) — non-owners never reach this view.
 *
 * Storage contract: this view reads and writes through the SAME storage
 * abstractions the features themselves use (GeminiClient,
 * TranscriptionSettings, MeetingSettings, db), so every value keeps living
 * under exactly the same keys as before the move
 * (scrinus.gemini.*, scrinus.groq.*, scrinus.transcription.provider,
 * scrinus.meetings.*, scrinus.turn.*). Existing configured installs are
 * untouched. Stream keys / NDI config are kept as one record in the db
 * SETTINGS table (id: stream_config) — before this pass those fields were
 * shown in Settings but never persisted anywhere.
 */

import { appStore } from '../../stores/appStore.js';
import { db } from '../../database/db.js';
import { TABLE_NAMES as TABLES, DEFAULT_ROLES } from '../../database/schema.js';
import { eventBus } from '../../core/eventBus.js';
import { esc } from '../../core/html.js';
import { GeminiClient } from '../ai/geminiClient.js';
import { TranscriptionSettings } from '../ai/groqTranscriber.js';
import { OcrSettings } from '../ai/ocrEngine.js';
import { MeetingSettings } from '../remote/meetingSettings.js';
import { SermonIntelligence } from '../ai/sermonIntelligence.js';
import { BenchmarkSuite } from '../ai/benchmarkSuite.js';

const STREAM_CONFIG_ID = 'stream_config';

export class SuperAdminView {
  static render() {
    const { church, currentUser } = appStore.getState();
    const transcriptionProvider = TranscriptionSettings.getProvider();

    const rolesRows = DEFAULT_ROLES.map((role) => {
      const isWildcard = role.permissions.includes('*');
      const canAdmin = isWildcard || role.permissions.includes('can_access_super_admin');
      return `
        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
          <td style="padding: 12px 14px;"><strong style="color: #ffffff;">${esc(role.name)}</strong></td>
          <td style="padding: 12px 14px; color: #94a3b8;">${esc(role.description || '')}</td>
          <td style="padding: 12px 14px; color: #94a3b8;">${isWildcard ? 'All permissions' : `${role.permissions.length} permissions`}</td>
          <td style="padding: 12px 14px;">${canAdmin ? '<span style="color:#f87171;">● Super Admin</span>' : '<span style="color:#34d399;">● Operator</span>'}</td>
        </tr>`;
    }).join('');

    return `
      <section class="page settings-page super-admin-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">OWNER-ONLY · SYSTEM ADMINISTRATION</span>
            <h1>🛡 Super Admin</h1>
            <p class="subheading">API keys, integrations, meeting network, data and diagnostics for ${church?.name ? esc(church.name) : 'this workspace'}. Signed in as ${esc(currentUser?.name || 'Owner')}. Operators and volunteers never see this area — day-to-day controls stay in Settings.</p>
          </div>
        </div>

        <div class="settings-layout-grid">
          <div class="settings-category-nav panel">
            <button class="settings-nav-btn sa-nav-btn active" data-tab="providers">✳ AI Provider Keys</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="network">🌍 Meeting Network</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="streaming">📡 Stream Keys & NDI</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="controlapi">🔌 HTTP Control API</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="users">👥 Users & Roles</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="data">💾 Data Management</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="diagnostics">🩺 Diagnostics</button>
          </div>

          <div class="settings-content-area panel">

            <!-- AI PROVIDER KEYS -->
            <div class="settings-pane sa-pane active" id="sa-pane-providers">
              <span class="eyebrow">INTEGRATIONS · AI PROVIDERS</span>
              <h3>AI Provider Keys & Transcription</h3>
              <p>Your own provider keys, stored only in this browser on this machine. SCRINUS works fully offline without any of them.</p>

              <div class="settings-gemini-cloud-card" style="background:rgba(223,101,78,0.08); border:1px solid rgba(223,101,78,0.3); border-radius:12px; padding:20px; margin-top:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                  <div>
                    <strong style="font-size:16px; color:#fff; display:flex; align-items:center; gap:8px;"><span>✳</span> Google Gemini Live AI Cloud</strong>
                    <small style="color:#a0b0b8; display:block; margin-top:4px;">Enables live theological summaries, Copilot reasoning, sermon slide generation and real-time translation.</small>
                  </div>
                  <span id="sa-gemini-pill" class="status-pill ${GeminiClient.isAvailable() ? 'online' : 'standby'}">${GeminiClient.isAvailable() ? '● Live Cloud Connected' : '○ Offline Mode (Local)'}</span>
                </div>
                <div class="settings-form-grid" style="margin-top:16px;">
                  <label style="grid-column: span 2;">Google Gemini API Key
                    <div style="display:flex; gap:10px; margin-top:6px;">
                      <input type="password" id="sa-gemini-api-key" value="${esc(GeminiClient.getApiKey())}" placeholder="Enter Gemini API key (AIzaSy...)" style="flex:1;" />
                      <button class="secondary-button" id="sa-btn-toggle-gemini-vis" type="button">Show</button>
                      <button class="primary-button" id="sa-btn-test-gemini" type="button">Test &amp; Save</button>
                    </div>
                    <small style="color:#889598; display:block; margin-top:6px;">Get a free API key at <a href="https://aistudio.google.com/" target="_blank" rel="noopener" style="color:#df654e; text-decoration:underline;">Google AI Studio</a>. Saved in this browser only.</small>
                  </label>
                  <label>Live AI Model
                    <select id="sa-gemini-model">
                      <option value="gemini-2.5-flash" ${GeminiClient.getModel() === 'gemini-2.5-flash' ? 'selected' : ''}>Gemini 2.5 Flash (Ultra Fast &amp; Recommended)</option>
                      <option value="gemini-1.5-flash" ${GeminiClient.getModel() === 'gemini-1.5-flash' ? 'selected' : ''}>Gemini 1.5 Flash</option>
                      <option value="gemini-1.5-pro" ${GeminiClient.getModel() === 'gemini-1.5-pro' ? 'selected' : ''}>Gemini 1.5 Pro (Deep Theological Reasoning)</option>
                    </select>
                  </label>
                  <label style="display:flex; align-items:flex-end;">
                    <button class="secondary-button" id="sa-btn-save-gemini-model" type="button">Save Model Choice</button>
                  </label>
                </div>
              </div>

              <div class="settings-groq-card" style="background:rgba(56,132,255,0.07); border:1px solid rgba(56,132,255,0.3); border-radius:12px; padding:20px; margin-top:24px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                  <div>
                    <strong style="font-size:16px; color:#fff; display:flex; align-items:center; gap:8px;"><span>🎙</span> Speech Transcription Provider</strong>
                    <small style="color:#a0b0b8; display:block; margin-top:4px;">Choose how sermon audio becomes text. Groq Whisper uses your own free Groq key and works in any browser; the browser built-in option uses the Web Speech API.</small>
                  </div>
                  <span id="sa-groq-pill" class="status-pill ${TranscriptionSettings.hasApiKey() ? 'online' : 'standby'}">${TranscriptionSettings.hasApiKey() ? '● Groq Key Saved' : '○ No Groq Key'}</span>
                </div>
                <div class="settings-form-grid" style="margin-top:16px;">
                  <label>Transcription Provider
                    <select id="sa-transcription-provider">
                      <option value="browser" ${transcriptionProvider === 'browser' ? 'selected' : ''}>Browser built-in (Web Speech API)</option>
                      <option value="groq" ${transcriptionProvider === 'groq' ? 'selected' : ''}>Groq Whisper (cloud — your own free Groq key)</option>
                    </select>
                  </label>
                  <label style="grid-column: span 2;">Groq API Key
                    <div style="display:flex; gap:10px; margin-top:6px;">
                      <input type="password" id="sa-groq-api-key" value="${esc(TranscriptionSettings.getApiKey())}" placeholder="Enter Groq API key (gsk_...)" style="flex:1;" />
                      <button class="secondary-button" id="sa-btn-toggle-groq-vis" type="button">Show</button>
                      <button class="primary-button" id="sa-btn-save-groq" type="button">Save Provider &amp; Key</button>
                    </div>
                    <small style="color:#889598; display:block; margin-top:6px;">Get a free API key at <a href="https://console.groq.com/" target="_blank" rel="noopener" style="color:#53a8e8; text-decoration:underline;">Groq Console</a>. Saved in this browser only.</small>
                  </label>
                </div>
                <p style="color:#c8d4dc; font-size:13px; line-height:1.55; margin:14px 0 0; padding:12px 14px; background:rgba(0,0,0,0.25); border-radius:8px;">With Groq selected, sermon audio is sent to Groq for transcription. With Browser selected, Chrome sends audio to Google's speech service.</p>
              </div>

              <div class="settings-ocr-card" style="background:rgba(139,92,246,0.07); border:1px solid rgba(139,92,246,0.3); border-radius:12px; padding:20px; margin-top:24px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                  <div>
                    <strong style="font-size:16px; color:#fff; display:flex; align-items:center; gap:8px;"><span>🔤</span> Photo-to-Text (OCR) — OCR.Space Fallback</strong>
                    <small style="color:#a0b0b8; display:block; margin-top:4px;">The Intake's "Extract Text" reads the writing in a photographed announcement, song or lyric sheet. It uses your Groq key first (Groq vision). Save an OCR.Space key here only if you want OCR.Space as the fallback when no Groq key is set.</small>
                  </div>
                  <span id="sa-ocrspace-pill" class="status-pill ${OcrSettings.hasOcrSpaceKey() ? 'online' : 'standby'}">${OcrSettings.hasOcrSpaceKey() ? '● OCR.Space Key Saved' : '○ No OCR.Space Key'}</span>
                </div>
                <div class="settings-form-grid" style="margin-top:16px;">
                  <label style="grid-column: span 2;">OCR.Space API Key
                    <div style="display:flex; gap:10px; margin-top:6px;">
                      <input type="password" id="sa-ocrspace-api-key" value="${esc(OcrSettings.getOcrSpaceKey())}" placeholder="Enter OCR.Space API key" style="flex:1;" />
                      <button class="secondary-button" id="sa-btn-toggle-ocrspace-vis" type="button">Show</button>
                      <button class="primary-button" id="sa-btn-save-ocrspace" type="button">Save OCR.Space Key</button>
                    </div>
                    <small style="color:#889598; display:block; margin-top:6px;">Get a free API key at <a href="https://ocr.space/ocrapi" target="_blank" rel="noopener" style="color:#53a8e8; text-decoration:underline;">OCR.Space</a>. Saved in this browser only. Extraction sends the picture to the provider and needs internet; filing the text afterwards is fully local.</small>
                  </label>
                </div>
              </div>
            </div>

            <!-- MEETING NETWORK -->
            <div class="settings-pane sa-pane" id="sa-pane-network" style="display:none;">
              <span class="eyebrow">INTEGRATIONS · MEETING NETWORK</span>
              <h3>Meetings over the Internet</h3>
              <p>Meetings normally run on this computer's SCRINUS server, for people on the church network. To let guests join from anywhere, run a SCRINUS server at a public internet address and put its address here.</p>

              <div class="settings-meetings-card" style="background:rgba(56,132,255,0.07); border:1px solid rgba(56,132,255,0.3); border-radius:12px; padding:20px; margin-top:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                  <div>
                    <strong style="font-size:16px; color:#fff;">🌍 Public Meetings Server &amp; TURN</strong>
                  </div>
                  <span id="sa-meetings-pill" class="status-pill ${MeetingSettings.hasPublicUrl() ? 'online' : 'standby'}">${MeetingSettings.hasPublicUrl() ? '● Internet Meetings On' : '○ Local Meetings Only'}</span>
                </div>
                <div class="settings-form-grid" style="margin-top:16px;">
                  <label style="grid-column: span 2;">Public Meetings Server URL
                    <input type="text" id="sa-meetings-public-url" value="${esc(MeetingSettings.getPublicUrl())}" placeholder="e.g. https://meet.yourchurch.org — leave empty to disable internet meetings" style="margin-top:6px;" />
                  </label>
                  <label style="grid-column: span 2;">TURN Server URL (optional)
                    <input type="text" id="sa-turn-url" value="${esc(MeetingSettings.getTurn().url)}" placeholder="e.g. turn:turn.example.com:3478" style="margin-top:6px;" />
                  </label>
                  <label>TURN Username (optional)
                    <input type="text" id="sa-turn-username" value="${esc(MeetingSettings.getTurn().username)}" placeholder="TURN account username" style="margin-top:6px;" />
                  </label>
                  <label>TURN Credential (optional)
                    <div style="display:flex; gap:10px; margin-top:6px;">
                      <input type="password" id="sa-turn-credential" value="${esc(MeetingSettings.getTurn().credential)}" placeholder="TURN account credential" style="flex:1;" />
                      <button class="secondary-button" id="sa-btn-toggle-turn-vis" type="button">Show</button>
                    </div>
                  </label>
                </div>
                <div style="margin-top:14px;">
                  <button class="primary-button" id="sa-btn-save-meeting-net" type="button">Save Meeting Network Settings</button>
                </div>
                <p style="color:#c8d4dc; font-size:13px; line-height:1.55; margin:14px 0 0; padding:12px 14px; background:rgba(0,0,0,0.25); border-radius:8px;">How connecting works: meetings first try a direct connection between participants, using free public STUN servers (built in). On strict networks — some offices, hotels and mobile carriers — no direct path exists; a TURN server relays the video and voice for those guests. TURN is optional, is never provided by SCRINUS, and uses your own TURN account (free tiers exist). Most home networks connect directly without it; some do not — that is the honest limit of a free setup. These details are saved in this browser only.</p>
              </div>
            </div>

            <!-- STREAM KEYS & NDI -->
            <div class="settings-pane sa-pane" id="sa-pane-streaming" style="display:none;">
              <span class="eyebrow">INTEGRATIONS · BROADCAST DESTINATIONS</span>
              <h3>Stream Keys &amp; NDI Configuration</h3>
              <p>Destination credentials for the broadcast outputs. Keys are secrets — they live in this workstation's database and are never shown to operators. (Before this area existed, these fields were displayed in Settings but never actually saved; they are properly persisted now.)</p>

              <div class="settings-form-grid" style="margin-top:16px;">
                <label>YouTube Live Stream Key
                  <input type="password" id="sa-key-yt" value="" placeholder="Paste your YouTube stream key" autocomplete="off" />
                </label>
                <label>Facebook Live Stream Key
                  <input type="password" id="sa-key-fb" value="" placeholder="Paste your Facebook stream key" autocomplete="off" />
                </label>
                <label>NDI Broadcast Output Stream Name
                  <input id="sa-ndi-name" value="" placeholder="e.g. SCRINUS-CHURCH-PGM" />
                </label>
                <label>NDI Output Video Standard
                  <select id="sa-ndi-format">
                    <option value="1080p60">1080p 59.94 / 60 fps (Broadcast Standard)</option>
                    <option value="1080p30">1080p 29.97 / 30 fps</option>
                    <option value="720p60">720p 60 fps</option>
                  </select>
                </label>
              </div>
              <div style="margin-top:14px;">
                <button class="primary-button" id="sa-btn-save-stream-config" type="button">Save Stream Configuration</button>
                <span id="sa-stream-config-status" style="margin-left:10px; font-size:12px; color:#94a3b8;">Loading saved configuration…</span>
              </div>
            </div>

            <!-- HTTP CONTROL API -->
            <div class="settings-pane sa-pane" id="sa-pane-controlapi" style="display:none;">
              <span class="eyebrow">INTEGRATIONS · AUTOMATION</span>
              <h3>HTTP Control API</h3>
              <p>The SCRINUS server on your church network exposes a local HTTP API so other tools (stream decks, automation, companion apps) can drive this console. The server relays each call to the running console and answers with its real live state; when no console is connected, control calls fail honestly with <code>503 console_offline</code>.</p>

              <div style="margin-top:14px; display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
                <button class="primary-button small" id="sa-btn-check-api" type="button">Check API on this server</button>
                <span id="sa-api-health-result" style="font-size:12.5px; color:#94a3b8;">Not checked yet.</span>
              </div>

              <div class="users-roles-table-wrap" style="overflow-x:auto; margin-top:16px;">
                <table class="scrinus-table" style="width:100%; border-collapse:collapse; font-size:12.5px;">
                  <thead>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.12); color:#e2e8f0; text-align:left;">
                      <th style="padding:10px 14px;">Endpoint</th><th style="padding:10px 14px;">What it does</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);"><td style="padding:10px 14px;"><code>GET /api/v1/health</code></td><td style="padding:10px 14px; color:#94a3b8;">Server health and console connection state</td></tr>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);"><td style="padding:10px 14px;"><code>GET /api/v1/live/status</code></td><td style="padding:10px 14px; color:#94a3b8;">Current preview and live on-air payloads</td></tr>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);"><td style="padding:10px 14px;"><code>POST /api/v1/live/transition</code></td><td style="padding:10px 14px; color:#94a3b8;">Transition the staged preview to Live</td></tr>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);"><td style="padding:10px 14px;"><code>POST /api/v1/live/black · /clear · /freeze · /emergency</code></td><td style="padding:10px 14px; color:#94a3b8;">Toggle the output safety controls</td></tr>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);"><td style="padding:10px 14px;"><code>GET /api/v1/bible/search?q=</code></td><td style="padding:10px 14px; color:#94a3b8;">Search the offline Bible repository</td></tr>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);"><td style="padding:10px 14px;"><code>POST /api/v1/bible/preview · /live</code></td><td style="padding:10px 14px; color:#94a3b8;">Stage a scripture to Preview, or send it straight to Live</td></tr>
                    <tr><td style="padding:10px 14px;"><code>GET /api/v1/events</code></td><td style="padding:10px 14px; color:#94a3b8;">Server-sent events stream of console activity</td></tr>
                  </tbody>
                </table>
              </div>
              <p style="color:#94a3b8; font-size:12.5px; margin-top:12px;">The full reference, including phone pairing and the meetings API, is in <code>API.md</code> in the product documentation. The API runs on the SCRINUS server (your church network or local install) — it is not exposed on the public website.</p>
            </div>

            <!-- USERS & ROLES -->
            <div class="settings-pane sa-pane" id="sa-pane-users" style="display:none;">
              <span class="eyebrow">ACCESS CONTROL</span>
              <h3>Users &amp; RBAC Roles</h3>
              <p>Roles decide what each operator can do. Only the Owner and Super Admin roles can open this Super Admin area. Switch the active operator from the user card at the bottom of the sidebar.</p>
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

            <!-- DATA MANAGEMENT -->
            <div class="settings-pane sa-pane" id="sa-pane-data" style="display:none;">
              <span class="eyebrow">DATA · BACKUP &amp; RECOVERY</span>
              <h3>Data Management</h3>
              <p>Export the entire church presentation library, custom scriptures, and settings to an offline backup archive, restore from one, or reset this workstation's local settings.</p>

              <div class="storage-action-cards">
                <div class="storage-card panel">
                  <h4>Full Church Database Backup</h4>
                  <p>Downloads a single JSON archive containing all presentations, songs, custom scriptures, and configuration.</p>
                  <button class="primary-button small" id="sa-btn-export-backup">Export Backup File (.json) <span>↓</span></button>
                </div>
                <div class="storage-card panel">
                  <h4>Restore From Backup</h4>
                  <p>Import a previously saved SCRINUS backup file into this workstation's local database.</p>
                  <label class="secondary-button small" style="cursor:pointer; display:inline-block;">
                    Select Backup File (.json)
                    <input type="file" id="sa-file-import-backup" accept=".json" style="display:none;" />
                  </label>
                </div>
              </div>

              <div class="setting-toggle-row" style="margin-top: 24px;">
                <div>
                  <strong>Local Storage Usage</strong>
                  <small id="sa-storage-usage">Measuring…</small>
                </div>
              </div>

              <div class="setting-toggle-row" style="margin-top: 12px;">
                <div>
                  <strong>Reset Local Settings</strong>
                  <small>Clears this browser's saved settings and workspace state, then reloads. Your media library files stored in the local database are not deleted by this reset — use a backup export first if in doubt.</small>
                </div>
                <button class="danger-button" id="sa-btn-factory-reset" style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); color: #f87171;">⚠️ Reset Local Settings</button>
              </div>
            </div>

            <!-- DIAGNOSTICS -->
            <div class="settings-pane sa-pane" id="sa-pane-diagnostics" style="display:none;">
              <span class="eyebrow">SYSTEM ENGINE &amp; DIAGNOSTICS</span>
              <h3>Diagnostics &amp; Benchmarks</h3>
              <p>Developer-grade checks for this workstation. The acceptance suite measures the real scripture-detection pipeline on this machine against the ≤300ms target.</p>

              <div class="setting-toggle-row" style="margin-top: 8px;">
                <div>
                  <strong>Offline Bible Data</strong>
                  <small id="sa-bible-status">Checking the local Bible database…</small>
                </div>
              </div>

              <h4 style="color:#ffffff; font-size:14px; margin: 22px 0 10px;">300ms SLA Acceptance Benchmark Suite</h4>
              <div style="display:flex; gap:10px; flex-wrap:wrap;">
                <button class="primary-button small" id="sa-btn-bench-all" type="button">⚡ Run All 5 Acceptance Tests</button>
                <button class="secondary-button small" id="sa-btn-bench-1" type="button">Test 1: Romans 8:28 (1,000 Runs)</button>
                <button class="secondary-button small" id="sa-btn-bench-2" type="button">Test 2: Psalm 23:1 Quotation</button>
                <button class="secondary-button small" id="sa-btn-bench-3" type="button">Test 3: Relative Verse ("verse 28")</button>
                <button class="secondary-button small" id="sa-btn-bench-4" type="button">Test 4: Next Verse Pre-Cache</button>
                <button class="secondary-button small" id="sa-btn-bench-5" type="button">Test 5: 60-Min Continuous Load</button>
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

  static attachEvents(container) {
    if (!container) return;
    const notify = (type, title, message) => eventBus.emit('toast:notify', { type, title, message });

    // Tab navigation (same interaction as Settings)
    container.querySelectorAll('.sa-nav-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        container.querySelectorAll('.sa-nav-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        container.querySelectorAll('.sa-pane').forEach((p) => { p.style.display = 'none'; });
        const target = container.querySelector(`#sa-pane-${btn.dataset.tab}`);
        if (target) target.style.display = 'block';
      });
    });

    // ---- Gemini key: visibility, test & save, model save ----
    const geminiInput = container.querySelector('#sa-gemini-api-key');
    const geminiVis = container.querySelector('#sa-btn-toggle-gemini-vis');
    const geminiPill = container.querySelector('#sa-gemini-pill');
    geminiVis?.addEventListener('click', () => {
      geminiInput.type = geminiInput.type === 'password' ? 'text' : 'password';
      geminiVis.textContent = geminiInput.type === 'password' ? 'Show' : 'Hide';
    });
    container.querySelector('#sa-btn-test-gemini')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const key = geminiInput?.value?.trim();
      if (!key) {
        notify('warning', 'API Key Required', 'Please enter a Google Gemini API key to test.');
        return;
      }
      btn.textContent = 'Testing...';
      const result = await GeminiClient.testConnection(key);
      btn.textContent = 'Test & Save';
      if (result.ok) {
        GeminiClient.setApiKey(key);
        if (geminiPill) {
          geminiPill.className = 'status-pill online';
          geminiPill.textContent = '● Live Cloud Connected';
        }
        notify('success', 'Gemini AI Online ✓', result.message);
      } else {
        notify('danger', 'Connection Failed', result.message);
      }
    });
    container.querySelector('#sa-btn-save-gemini-model')?.addEventListener('click', () => {
      const model = container.querySelector('#sa-gemini-model')?.value;
      if (model) GeminiClient.setModel(model);
      const key = geminiInput?.value;
      if (key !== undefined) GeminiClient.setApiKey(key);
      notify('success', 'Gemini Settings Saved ✓', 'Model choice and API key stored in this browser.');
    });

    // ---- Groq key + transcription provider ----
    const groqInput = container.querySelector('#sa-groq-api-key');
    const groqVis = container.querySelector('#sa-btn-toggle-groq-vis');
    const groqPill = container.querySelector('#sa-groq-pill');
    groqVis?.addEventListener('click', () => {
      groqInput.type = groqInput.type === 'password' ? 'text' : 'password';
      groqVis.textContent = groqInput.type === 'password' ? 'Show' : 'Hide';
    });
    container.querySelector('#sa-btn-save-groq')?.addEventListener('click', () => {
      const provider = container.querySelector('#sa-transcription-provider')?.value;
      if (provider) TranscriptionSettings.setProvider(provider);
      const key = groqInput?.value?.trim() || '';
      TranscriptionSettings.setApiKey(key);
      if (groqPill) {
        const saved = TranscriptionSettings.hasApiKey();
        groqPill.className = `status-pill ${saved ? 'online' : 'standby'}`;
        groqPill.textContent = saved ? '● Groq Key Saved' : '○ No Groq Key';
      }
      notify(key ? 'success' : 'info', key ? 'Transcription Settings Saved ✓' : 'Provider Saved — Groq Key Cleared',
        key ? 'Transcription provider and Groq key stored in this browser.' : 'No Groq key is saved. Groq transcription will ask for a key before it can start.');
    });

    // ---- OCR.Space fallback key (photo-to-text in the Intake) ----
    const ocrSpaceInput = container.querySelector('#sa-ocrspace-api-key');
    const ocrSpaceVis = container.querySelector('#sa-btn-toggle-ocrspace-vis');
    const ocrSpacePill = container.querySelector('#sa-ocrspace-pill');
    ocrSpaceVis?.addEventListener('click', () => {
      ocrSpaceInput.type = ocrSpaceInput.type === 'password' ? 'text' : 'password';
      ocrSpaceVis.textContent = ocrSpaceInput.type === 'password' ? 'Show' : 'Hide';
    });
    container.querySelector('#sa-btn-save-ocrspace')?.addEventListener('click', () => {
      const key = ocrSpaceInput?.value?.trim() || '';
      OcrSettings.setOcrSpaceKey(key);
      if (ocrSpacePill) {
        const saved = OcrSettings.hasOcrSpaceKey();
        ocrSpacePill.className = `status-pill ${saved ? 'online' : 'standby'}`;
        ocrSpacePill.textContent = saved ? '● OCR.Space Key Saved' : '○ No OCR.Space Key';
      }
      notify(key ? 'success' : 'info', key ? 'OCR.Space Key Saved ✓' : 'OCR.Space Key Cleared',
        key ? 'The Intake will use OCR.Space for photo-to-text when no Groq key is set.' : 'No OCR.Space key is saved. Photo-to-text will use the Groq key if one is set.');
    });

    // ---- Meeting network ----
    const turnCredInput = container.querySelector('#sa-turn-credential');
    const turnVis = container.querySelector('#sa-btn-toggle-turn-vis');
    const meetingsPill = container.querySelector('#sa-meetings-pill');
    turnVis?.addEventListener('click', () => {
      turnCredInput.type = turnCredInput.type === 'password' ? 'text' : 'password';
      turnVis.textContent = turnCredInput.type === 'password' ? 'Show' : 'Hide';
    });
    container.querySelector('#sa-btn-save-meeting-net')?.addEventListener('click', () => {
      MeetingSettings.setPublicUrl(container.querySelector('#sa-meetings-public-url')?.value || '');
      MeetingSettings.setTurn({
        url: container.querySelector('#sa-turn-url')?.value || '',
        username: container.querySelector('#sa-turn-username')?.value || '',
        credential: turnCredInput?.value || ''
      });
      const on = MeetingSettings.hasPublicUrl();
      if (meetingsPill) {
        meetingsPill.className = `status-pill ${on ? 'online' : 'standby'}`;
        meetingsPill.textContent = on ? '● Internet Meetings On' : '○ Local Meetings Only';
      }
      notify('success', 'Meeting Network Settings Saved ✓',
        on ? 'The Meetings panel can now hold meetings on your public server, so guests can join from anywhere.' : 'Internet meetings are off. Meetings run on this network only.');
    });

    // ---- Stream keys & NDI (persisted as one db SETTINGS record) ----
    const streamStatus = container.querySelector('#sa-stream-config-status');
    (async () => {
      try {
        const cfg = await db.getById(TABLES.SETTINGS, STREAM_CONFIG_ID);
        if (cfg) {
          const yt = container.querySelector('#sa-key-yt');
          const fb = container.querySelector('#sa-key-fb');
          const ndiName = container.querySelector('#sa-ndi-name');
          const ndiFormat = container.querySelector('#sa-ndi-format');
          if (yt && cfg.youtubeKey) yt.value = cfg.youtubeKey;
          if (fb && cfg.facebookKey) fb.value = cfg.facebookKey;
          if (ndiName && cfg.ndiName) ndiName.value = cfg.ndiName;
          if (ndiFormat && cfg.ndiFormat) ndiFormat.value = cfg.ndiFormat;
          if (streamStatus) streamStatus.textContent = 'Saved configuration loaded.';
        } else if (streamStatus) {
          streamStatus.textContent = 'Nothing saved yet.';
        }
      } catch (err) {
        if (streamStatus) streamStatus.textContent = 'Could not read the saved configuration.';
      }
    })();
    container.querySelector('#sa-btn-save-stream-config')?.addEventListener('click', async () => {
      try {
        await db.set(TABLES.SETTINGS, {
          id: STREAM_CONFIG_ID,
          youtubeKey: container.querySelector('#sa-key-yt')?.value || '',
          facebookKey: container.querySelector('#sa-key-fb')?.value || '',
          ndiName: container.querySelector('#sa-ndi-name')?.value || '',
          ndiFormat: container.querySelector('#sa-ndi-format')?.value || '1080p60',
          updatedAt: new Date().toISOString()
        });
        if (streamStatus) streamStatus.textContent = 'Saved.';
        notify('success', 'Stream Configuration Saved ✓', 'Stream keys and NDI configuration stored in this workstation\'s database.');
      } catch (err) {
        notify('error', 'Save Failed', err.message);
      }
    });

    // ---- Control API health check (honest: the API lives on the local server) ----
    container.querySelector('#sa-btn-check-api')?.addEventListener('click', async () => {
      const out = container.querySelector('#sa-api-health-result');
      if (out) out.textContent = 'Checking…';
      try {
        const res = await fetch('/api/v1/health', { signal: AbortSignal.timeout(4000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (out) out.textContent = `Reachable — service: ${data.service || 'scrinus'}, console connected: ${data.console_connected ? 'yes' : 'no'}.`;
      } catch (err) {
        if (out) out.textContent = 'Not reachable from here. The Control API runs on the SCRINUS server on your church network / local install — it is not exposed on the public website.';
      }
    });

    // ---- Data: backup export / import ----
    container.querySelector('#sa-btn-export-backup')?.addEventListener('click', async () => {
      try {
        const backupJson = await db.exportBackup();
        SermonIntelligence.downloadFile(`scrinus-church-backup-${Date.now()}.json`, backupJson, 'application/json');
        notify('success', 'Backup Exported', 'Church database archive saved.');
      } catch (err) {
        notify('error', 'Backup Failed', err.message);
      }
    });
    container.querySelector('#sa-file-import-backup')?.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (file) {
        const text = await file.text();
        try {
          await db.importBackup(text);
          notify('success', 'Backup Restored', 'All church assets and settings restored.');
          setTimeout(() => location.reload(), 1200);
        } catch (err) {
          notify('danger', 'Restore Failed', err.message);
        }
      }
    });

    // ---- Data: real storage usage ----
    (async () => {
      const el = container.querySelector('#sa-storage-usage');
      if (!el) return;
      try {
        if (navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          const usedMb = est.usage ? (est.usage / (1024 * 1024)).toFixed(1) : '0';
          const quotaMb = est.quota ? Math.round(est.quota / (1024 * 1024)).toLocaleString() : '—';
          el.textContent = `This browser reports ${usedMb} MB used of about ${quotaMb} MB available to SCRINUS on this device.`;
        } else {
          el.textContent = 'This browser does not report storage usage.';
        }
      } catch (err) {
        el.textContent = 'Storage usage could not be measured in this browser.';
      }
    })();

    // ---- Data: reset local settings ----
    container.querySelector('#sa-btn-factory-reset')?.addEventListener('click', () => {
      if (confirm('Reset all local settings on this workstation to defaults? Your media library files in the local database are kept.')) {
        localStorage.clear();
        notify('info', 'Reset Complete', 'Reloading default workspace...');
        setTimeout(() => location.reload(), 1000);
      }
    });

    // ---- Diagnostics: Bible data status (real count from the db) ----
    (async () => {
      const el = container.querySelector('#sa-bible-status');
      if (!el) return;
      try {
        const verses = await db.getAll(TABLES.BIBLE_VERSES);
        const translations = await db.getAll(TABLES.BIBLE_TRANSLATIONS);
        el.textContent = `${(verses || []).length.toLocaleString()} verses indexed locally across ${(translations || []).length} bundled translation(s) (the offline well-known-verses bank).`;
      } catch (err) {
        el.textContent = 'The local Bible database could not be read.';
      }
    })();

    // ---- Diagnostics: benchmark suite ----
    const benchBox = container.querySelector('#sa-benchmark-results');
    const benchOut = container.querySelector('#sa-benchmark-output');
    const benchStatus = container.querySelector('#sa-benchmark-status');
    const runBench = async (label, fn) => {
      if (benchBox) benchBox.style.display = 'block';
      if (benchStatus) benchStatus.textContent = 'Running...';
      if (benchOut) benchOut.textContent = `Running ${label}...`;
      try {
        const res = await fn();
        const passed = res.allPassed !== undefined ? res.allPassed : res.passed;
        if (benchStatus) benchStatus.textContent = passed ? '✓ Passed' : 'Completed — see output';
        if (benchOut) {
          const lines = [`${label}`, `Result: ${passed ? 'PASSED' : 'see details'}`, ''];
          const reports = res.results || [res];
          for (const r of reports) {
            lines.push(`• ${r.name || r.test || 'Test'} — ${r.passed === undefined ? '' : r.passed ? 'PASSED' : 'FAILED'}`);
            if (r.stats) lines.push(`  avg ${Math.round(r.stats.avg || 0)}ms · p95 ${Math.round(r.stats.p95 || 0)}ms · max ${Math.round(r.stats.max || 0)}ms`);
            if (r.message) lines.push(`  ${r.message}`);
          }
          if (res.overallSLA) lines.push('', `Overall SLA: ${res.overallSLA}`);
          benchOut.textContent = lines.join('\n');
        }
      } catch (err) {
        if (benchStatus) benchStatus.textContent = 'Failed';
        if (benchOut) benchOut.textContent = `${label} failed: ${err.message}`;
      }
    };
    container.querySelector('#sa-btn-bench-all')?.addEventListener('click', () => runBench('Complete 5-Test Acceptance Suite', () => BenchmarkSuite.runAll()));
    container.querySelector('#sa-btn-bench-1')?.addEventListener('click', () => runBench('Test 1: Romans 8:28 (1,000 Iterations)', () => BenchmarkSuite.runTest1_Romans828(1000)));
    container.querySelector('#sa-btn-bench-2')?.addEventListener('click', () => runBench('Test 2: Psalm 23:1 Local Quotation (200 Iterations)', () => BenchmarkSuite.runTest2_QuotationMatch(200)));
    container.querySelector('#sa-btn-bench-3')?.addEventListener('click', () => runBench('Test 3: Contextual Resolution (200 Iterations)', () => BenchmarkSuite.runTest3_ContextualResolution(200)));
    container.querySelector('#sa-btn-bench-4')?.addEventListener('click', () => runBench('Test 4: Predictive Next-Verse (200 Iterations)', () => BenchmarkSuite.runTest4_PredictiveNextVerse(200)));
    container.querySelector('#sa-btn-bench-5')?.addEventListener('click', () => runBench('Test 5: Continuous Load (5,000 Segments)', () => BenchmarkSuite.runTest5_ContinuousSermonLoad(5000, 50)));
  }
}

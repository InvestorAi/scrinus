/**
 * SCRINUS Admin View — workspace administration for the church account's
 * owner and admins.
 *
 * Everything infrastructure lives here, moved out of the general Settings
 * in the 2026-12-04 production pass: AI provider API keys (Gemini, Groq,
 * plus the OCR.Space fallback key for Intake photo-to-text) and
 * the transcription provider choice, the meeting network configuration
 * (public meetings server + TURN), stream keys and NDI configuration, the
 * HTTP Control API reference, user roles, data management (backup export /
 * restore / reset) and diagnostics (acceptance benchmarks plus the
 * Admin-only technical diagnostics log fed by core/diagnostics.js —
 * the channel where provider names and upstream detail belong, per
 * the 2026-12-06 exposure audit E1/E8).
 *
 * Naming (owner direction, 2026-12-04): this church-level area is "Admin".
 * "Super Admin" names exactly one seat in the whole product — the
 * platform owner (Godswill), whose console lives on the server at /admin,
 * never inside a church workspace.
 *
 * Access is enforced by the router (RBAC permission `can_access_admin`,
 * held only by the owner / admin roles via their wildcard) — operators
 * and viewers never reach this view.
 *
 * Storage contract: this view reads and writes through the SAME storage
 * abstractions the features themselves use (GeminiClient,
 * TranscriptionSettings, MeetingSettings, db), so every value keeps living
 * under exactly the same keys as before the move
 * (scrinus.gemini.*, scrinus.groq.*, scrinus.assemblyai.*,
 * scrinus.transcription.provider, scrinus.meetings.*, scrinus.turn.*).
 * Existing configured installs are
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
import { getControlKey, setControlKey, controlKeyHeaders } from '../../core/controlKey.js';
import { exportDataBackup, parseDataBackup, importDataBackup } from '../../core/dataBackup.js';
import { AccountsClient, resolveAccountsBaseUrl } from '../accounts/accountsClient.js';
import { PlanService } from '../../core/plans.js';
import { AccountSync } from '../accounts/syncEngine.js';
import { SermonIntelligence } from '../ai/sermonIntelligence.js';
import { BenchmarkSuite } from '../ai/benchmarkSuite.js';
import { getDiagnostics, clearDiagnostics } from '../../core/diagnostics.js';

const STREAM_CONFIG_ID = 'stream_config';

/**
 * Membership role (accounts API) → the label the product shows for it.
 * The person who registered the account is its Admin (Owner); "Super
 * Admin" is never a church-level label — it is the platform owner alone.
 */
export function membershipRoleLabel(role) {
  switch (role) {
    case 'owner': return 'Admin (Owner)';
    case 'admin': return 'Admin';
    case 'operator': return 'Operator';
    case 'viewer': return 'Viewer';
    default: return role || '';
  }
}

export class AdminView {
  static render() {
    const { church, currentUser } = appStore.getState();
    const transcriptionProvider = TranscriptionSettings.getProvider();

    const rolesRows = DEFAULT_ROLES.map((role) => {
      const isWildcard = role.permissions.includes('*');
      const canAdmin = isWildcard || role.permissions.includes('can_access_admin');
      return `
        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
          <td style="padding: 12px 14px;"><strong style="color: #ffffff;">${esc(role.name)}</strong></td>
          <td style="padding: 12px 14px; color: #94a3b8;">${esc(role.description || '')}</td>
          <td style="padding: 12px 14px; color: #94a3b8;">${isWildcard ? 'All permissions' : `${role.permissions.length} permissions`}</td>
          <td style="padding: 12px 14px;">${canAdmin ? '<span style="color:#f87171;">● Admin</span>' : '<span style="color:#34d399;">● Operator</span>'}</td>
        </tr>`;
    }).join('');

    return `
      <section class="page settings-page admin-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">WORKSPACE ADMINISTRATION</span>
            <h1>🛡 Admin</h1>
            <p class="subheading">API keys, integrations, meeting network, data and diagnostics for ${church?.name ? esc(church.name) : 'this workspace'}. Signed in as ${esc(currentUser?.name || 'Owner')}. Operators and volunteers never see this area — day-to-day controls stay in Settings.</p>
          </div>
        </div>

        <div class="settings-layout-grid">
          <div class="settings-category-nav panel">
            <button class="settings-nav-btn sa-nav-btn active" data-tab="providers">✳ AI Provider Keys</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="network">🌍 ScrinusMeet Network</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="streaming">📡 Stream Keys & NDI</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="controlapi">🔌 HTTP Control API</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="users">👥 Users & Roles</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="account">☁ Account & Team</button>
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
                      <input type="password" id="sa-gemini-api-key" value="" placeholder="${GeminiClient.getApiKey() ? 'Key saved \u2014 type a new one to replace it' : 'No key saved \u2014 paste a key'}" autocomplete="off" style="flex:1;" />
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
                    <small style="color:#a0b0b8; display:block; margin-top:4px;">Choose how sermon audio becomes text. Groq Whisper uses your own free Groq key and works in any browser; AssemblyAI streams the audio live with your own AssemblyAI key; the browser built-in option uses the Web Speech API.</small>
                  </div>
                  <span style="display:flex; gap:8px; flex-wrap:wrap; justify-content:flex-end;">
                    <span id="sa-groq-pill" class="status-pill ${TranscriptionSettings.hasApiKey() ? 'online' : 'standby'}">${TranscriptionSettings.hasApiKey() ? '● Groq Key Saved' : '○ No Groq Key'}</span>
                    <span id="sa-assemblyai-pill" class="status-pill ${TranscriptionSettings.hasAssemblyAiApiKey() ? 'online' : 'standby'}">${TranscriptionSettings.hasAssemblyAiApiKey() ? '● AssemblyAI Key Saved' : '○ No AssemblyAI Key'}</span>
                  </span>
                </div>
                <div class="settings-form-grid" style="margin-top:16px;">
                  <label>Transcription Provider
                    <select id="sa-transcription-provider">
                      <option value="browser" ${transcriptionProvider === 'browser' ? 'selected' : ''}>Browser built-in (Web Speech API)</option>
                      <option value="groq" ${transcriptionProvider === 'groq' ? 'selected' : ''}>Groq Whisper (cloud — your own free Groq key)</option>
                      <option value="assemblyai" ${transcriptionProvider === 'assemblyai' ? 'selected' : ''}>AssemblyAI (cloud — live streaming, your own AssemblyAI key)</option>
                    </select>
                  </label>
                  <label style="grid-column: span 2;">Groq API Key
                    <div style="display:flex; gap:10px; margin-top:6px;">
                      <input type="password" id="sa-groq-api-key" value="" placeholder="${TranscriptionSettings.hasApiKey() ? 'Key saved \u2014 type a new one to replace it' : 'No key saved \u2014 paste a key'}" autocomplete="off" style="flex:1;" />
                      <button class="secondary-button" id="sa-btn-toggle-groq-vis" type="button">Show</button>
                    </div>
                    <small style="color:#889598; display:block; margin-top:6px;">Get a free API key at <a href="https://console.groq.com/" target="_blank" rel="noopener" style="color:#53a8e8; text-decoration:underline;">Groq Console</a>. Saved in this browser only.</small>
                  </label>
                  <label style="grid-column: span 2;">AssemblyAI API Key
                    <div style="display:flex; gap:10px; margin-top:6px;">
                      <input type="password" id="sa-assemblyai-api-key" value="" placeholder="${TranscriptionSettings.hasAssemblyAiApiKey() ? 'Key saved \u2014 type a new one to replace it' : 'No key saved \u2014 paste a key'}" autocomplete="off" style="flex:1;" />
                      <button class="secondary-button" id="sa-btn-toggle-assemblyai-vis" type="button">Show</button>
                      <button class="primary-button" id="sa-btn-save-groq" type="button">Save Provider &amp; Keys</button>
                    </div>
                    <small style="color:#889598; display:block; margin-top:6px;">Get an API key at <a href="https://www.assemblyai.com/" target="_blank" rel="noopener" style="color:#53a8e8; text-decoration:underline;">AssemblyAI</a>. Saved in this browser only — the Scrinus server only ever forwards it to mint a short-lived streaming token; it is never stored there.</small>
                  </label>
                </div>
                <p style="color:#c8d4dc; font-size:13px; line-height:1.55; margin:14px 0 0; padding:12px 14px; background:rgba(0,0,0,0.25); border-radius:8px;">With Groq selected, sermon audio is sent to Groq for transcription. With AssemblyAI selected, sermon audio streams live to AssemblyAI. With Browser selected, Chrome sends audio to Google's speech service.</p>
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
                      <input type="password" id="sa-ocrspace-api-key" value="" placeholder="${OcrSettings.hasOcrSpaceKey() ? 'Key saved \u2014 type a new one to replace it' : 'No key saved \u2014 paste a key'}" autocomplete="off" style="flex:1;" />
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
              <span class="eyebrow">INTEGRATIONS · SCRINUSMEET NETWORK</span>
              <h3>ScrinusMeet over the Internet</h3>
              <p>ScrinusMeet normally runs on this computer's SCRINUS server, for people on the church network. To let guests join from anywhere, run a SCRINUS server at a public internet address and put its address here.</p>

              <div class="settings-meetings-card" style="background:rgba(56,132,255,0.07); border:1px solid rgba(56,132,255,0.3); border-radius:12px; padding:20px; margin-top:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                  <div>
                    <strong style="font-size:16px; color:#fff;">🌍 Public ScrinusMeet Server &amp; TURN</strong>
                  </div>
                  <span id="sa-meetings-pill" class="status-pill ${MeetingSettings.hasPublicUrl() ? 'online' : 'standby'}">${MeetingSettings.hasPublicUrl() ? '● Internet ScrinusMeet On' : '○ Local ScrinusMeet Only'}</span>
                </div>
                <div class="settings-form-grid" style="margin-top:16px;">
                  <label style="grid-column: span 2;">Public ScrinusMeet Server URL
                    <input type="text" id="sa-meetings-public-url" value="${esc(MeetingSettings.getPublicUrl())}" placeholder="e.g. https://meet.yourchurch.org — leave empty to disable internet meetings" style="margin-top:6px;" />
                  </label>
                  <label style="grid-column: span 2;">TURN Server URL (legacy — no longer used, see below)
                    <input type="text" id="sa-turn-url" value="${esc(MeetingSettings.getTurn().url)}" placeholder="e.g. turn:turn.example.com:3478" style="margin-top:6px;" />
                  </label>
                  <label>TURN Username (legacy)
                    <input type="text" id="sa-turn-username" value="${esc(MeetingSettings.getTurn().username)}" placeholder="TURN account username" style="margin-top:6px;" />
                  </label>
                  <label>TURN Credential (legacy)
                    <div style="display:flex; gap:10px; margin-top:6px;">
                      <input type="password" id="sa-turn-credential" value="" placeholder="${MeetingSettings.getTurn().credential ? 'Key saved \u2014 type a new one to replace it' : 'No key saved \u2014 paste a key'}" autocomplete="off" style="flex:1;" />
                      <button class="secondary-button" id="sa-btn-toggle-turn-vis" type="button">Show</button>
                    </div>
                  </label>
                </div>
                <div style="margin-top:14px;">
                  <button class="primary-button" id="sa-btn-save-meeting-net" type="button">Save ScrinusMeet Network Settings</button>
                </div>
                <p style="color:#c8d4dc; font-size:13px; line-height:1.55; margin:14px 0 0; padding:12px 14px; background:rgba(0,0,0,0.25); border-radius:8px;">How connecting works: meetings first try a direct connection between participants, using free public STUN servers (built in). On strict networks — some offices, hotels and mobile carriers — no direct path exists; a TURN server relays the video and voice for those guests. The meeting page now receives its connection settings from the ScrinusMeet server itself, so they reach every participant and guest: to add a relay, set TURN_URLS, TURN_USERNAME and TURN_CREDENTIAL in the meeting server's environment. The TURN fields above are kept from an older setup and are no longer read by the meeting page. The Public ScrinusMeet Server URL above still applies — it tells this console where the meeting house lives. These details are saved in this browser only.</p>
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

              <div style="margin-top:16px;">
                <label style="display:block; font-size:12.5px; color:#e2e8f0; margin-bottom:6px;">Control API Key (only needed when the server sets one)</label>
                <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
                  <input type="password" id="sa-control-key" value="" placeholder="${getControlKey() ? 'Key saved \u2014 type a new one to replace it' : 'No key saved \u2014 paste a key (matches SCRINUS_CONTROL_KEY on the server)'}" style="flex:1; min-width:240px;" autocomplete="off" />
                  <button class="primary-button small" id="sa-btn-save-control-key" type="button">Save Key</button>
                </div>
                <p style="color:#94a3b8; font-size:12.5px; margin-top:8px;">If the SCRINUS server is reachable beyond your church network, set <code>SCRINUS_CONTROL_KEY</code> in the server's environment and the same value here: the console channel, the control endpoints and pairing start will then refuse anyone without the key. Leave both unset on a trusted church network. Reload the app after saving so the console reconnects with the key.</p>
              </div>

              <div class="users-roles-table-wrap" style="overflow-x:auto; margin-top:16px;">
                <table class="scrinus-table" style="width:100%; border-collapse:collapse; font-size:12.5px;">
                  <thead>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.12); color:#e2e8f0; text-align:left;">
                      <th style="padding:10px 14px;">Endpoint</th><th style="padding:10px 14px;">What it does</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);"><td style="padding:10px 14px;"><code>GET /api/v1/admin/status</code></td><td style="padding:10px 14px; color:#94a3b8;">Server status and console connection state (control key required; the public health check answers only ok)</td></tr>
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
              <span class="eyebrow">HOSTED ACCOUNT · TEAM & SYNC</span>
              <h3>Account &amp; Team</h3>
              ${AdminView.renderAccountPane()}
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
                <div class="storage-card panel">
                  <h4>Scrinus Data File (.scrinus)</h4>
                  <p>The portable file for moving this church's work to another Scrinus home — for example from this browser to the Scrinus Windows app. It carries songs, custom scriptures, announcements, presentation decks and app settings. <strong>Provider keys (Groq / AssemblyAI) are never included</strong> — they are re-entered once on the new home.</p>
                  <button class="primary-button small" id="sa-btn-export-scrinus">Export Data File (.scrinus) <span>↓</span></button>
                  <label class="secondary-button small" style="cursor:pointer; display:inline-block; margin-left:8px;">
                    Import Data File (.scrinus)
                    <input type="file" id="sa-file-import-scrinus" accept=".scrinus" style="display:none;" />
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

              <h4 style="color:#ffffff; font-size:14px; margin: 22px 0 10px;">Technical Diagnostics Log</h4>
              <p style="color:#94a3b8; font-size:12.5px; line-height:1.55;">The full technical detail behind the app's plain operator notices — provider names, paths taken and upstream messages — is recorded here and shown <strong>only in this Admin area</strong>. Newest first; the log keeps the most recent 200 entries on this machine.</p>
              <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:10px;">
                <button class="secondary-button small" id="sa-btn-refresh-diagnostics" type="button">↻ Refresh Log</button>
                <button class="secondary-button small" id="sa-btn-clear-diagnostics" type="button">Clear Log</button>
              </div>
              <div id="sa-diagnostics-log" style="margin-top:12px;"><p style="color:#94a3b8; font-size:12.5px;">Loading…</p></div>

              <h4 style="color:#ffffff; font-size:14px; margin: 22px 0 10px;">300ms SLA Acceptance Benchmark Suite</h4>
              <div style="display:flex; gap:10px; flex-wrap:wrap;">
                <button class="primary-button small" id="sa-btn-bench-all" type="button">⚡ Run All 5 Acceptance Tests</button>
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
        <button class="primary-button small" id="sa-btn-goto-signin" type="button">Sign in / Create account <span>→</span></button>
      `;
    }
    const account = membership.account;
    const canManage = membership.role === 'owner' || membership.role === 'admin';
    return `
      <div class="setting-toggle-row" style="margin-top: 8px;">
        <div>
          <strong>${esc(account.name)}</strong>
          <small>Signed in as ${esc(session.user.name || '')} (${esc(session.user.email || '')}) · your role: ${esc(membershipRoleLabel(membership.role))} · accounts server: ${esc(resolveAccountsBaseUrl() || 'this server')}</small>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <span class="sa-plan-pill ${PlanService.currentPlanId() === 'free' ? 'free' : 'premium'}">${esc(PlanService.currentPlan()?.name?.toUpperCase() || 'FREE')}</span>
          ${account.status === 'suspended' ? '<span class="sa-plan-pill suspended">SUSPENDED</span>' : ''}
          <button class="secondary-button small" id="sa-btn-view-plans" type="button">Plans &amp; Pricing</button>
          <button class="secondary-button small" id="sa-btn-sign-out" type="button">Sign out</button>
        </div>
      </div>
      ${account.status === 'suspended'
        ? '<p style="color:#f87171; font-size:12.5px;">This account is suspended by the platform owner: cloud sync and team changes are paused. Everything on this device keeps working.</p>'
        : '<p style="color:#94a3b8; font-size:12.5px;">Songs, service plans, media library, custom scriptures and settings sync to this account whenever this device is online. During a service everything runs locally — sync never blocks the live output.</p>'}

      <h4 style="color:#ffffff; font-size:14px; margin: 22px 0 6px;">Team members</h4>
      <p style="color:#94a3b8; font-size:12.5px;">Owners and admins manage the team. Operators run services; viewers can look but not change the library. A member who already has a SCRINUS account is added with their existing password.</p>
      <div id="sa-team-list"><p style="color:#94a3b8; font-size:12.5px;">Loading the team…</p></div>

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
            <option value="operator" selected>Operator — runs services</option>
            <option value="admin">Admin — manages team & settings</option>
            <option value="viewer">Viewer — read-only</option>
          </select>
        </label>
        <div>
          <button class="primary-button small" type="submit">Add member</button>
        </div>
      </form>
      <p style="color:#94a3b8; font-size:12.5px;">There is no email invite yet: give the member their password yourself (in person or by phone). They sign in with it on the app's sign-in screen. If they forget it, remove and re-add them here — email password reset arrives when SCRINUS email sending is switched on.</p>
      ` : '<p style="color:#94a3b8; font-size:12.5px;">Your role can use the library and run services, but only the church owner or an admin can change the team.</p>'}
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
        if (btn.dataset.tab === 'diagnostics') renderDiagnosticsLog();
      });
    });

    // ---- Diagnostics log (Admin-only technical detail, E1/E8) ----
    const renderDiagnosticsLog = () => {
      const el = container.querySelector('#sa-diagnostics-log');
      if (!el) return;
      const entries = getDiagnostics();
      if (!entries.length) {
        el.innerHTML = '<p style="color:#94a3b8; font-size:12.5px;">No diagnostics recorded yet on this machine.</p>';
        return;
      }
      const rows = entries.map((entry) => {
        let when = entry.timestamp || '';
        try { when = new Date(entry.timestamp).toLocaleString(); } catch (e) { /* keep raw */ }
        return `
        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05); vertical-align:top;">
          <td style="padding: 8px 10px; color:#94a3b8; white-space:nowrap;">${esc(when)}</td>
          <td style="padding: 8px 10px; color:#e2e8f0; white-space:nowrap;">${esc(entry.area)}</td>
          <td style="padding: 8px 10px; color:#ffffff;">${esc(entry.summary)}</td>
          <td style="padding: 8px 10px; color:#94a3b8; word-break:break-word;">${esc(entry.detail)}</td>
        </tr>`;
      }).join('');
      el.innerHTML = `<div style="overflow-x:auto; max-height:420px; overflow-y:auto;"><table class="scrinus-table" style="width:100%; border-collapse:collapse; font-size:12.5px;"><thead><tr style="border-bottom: 1px solid rgba(255,255,255,0.12); color:#e2e8f0; text-align:left;"><th style="padding:8px 10px;">Time</th><th style="padding:8px 10px;">Area</th><th style="padding:8px 10px;">Summary</th><th style="padding:8px 10px;">Detail</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    };
    renderDiagnosticsLog();
    container.querySelector('#sa-btn-refresh-diagnostics')?.addEventListener('click', () => renderDiagnosticsLog());
    container.querySelector('#sa-btn-clear-diagnostics')?.addEventListener('click', () => {
      clearDiagnostics();
      renderDiagnosticsLog();
      notify('info', 'Diagnostics Cleared', 'The technical diagnostics log on this machine is now empty.');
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
      // S2: the field is never pre-filled. An empty field tests the
      // SAVED key (and a successful save keeps it); only a non-empty
      // value replaces it.
      const key = geminiInput?.value?.trim();
      const savedKey = GeminiClient.getApiKey();
      if (!key && !savedKey) {
        notify('warning', 'API Key Required', 'Please enter a Google Gemini API key to test.');
        return;
      }
      btn.textContent = 'Testing...';
      const result = await GeminiClient.testConnection(key || null);
      btn.textContent = 'Test & Save';
      if (result.ok) {
        if (key) GeminiClient.setApiKey(key);
        if (geminiInput) geminiInput.placeholder = 'Key saved \u2014 type a new one to replace it';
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
      // S2: an empty key field KEEPS the saved key; only a typed value replaces it.
      const key = geminiInput?.value?.trim();
      if (key) GeminiClient.setApiKey(key);
      notify('success', 'Gemini Settings Saved ✓', key ? 'Model choice and API key stored in this browser.' : 'Model choice saved. The saved API key was kept (the key field was left blank).');
    });

    // ---- Transcription provider + provider keys (Groq + AssemblyAI) ----
    const groqInput = container.querySelector('#sa-groq-api-key');
    const groqVis = container.querySelector('#sa-btn-toggle-groq-vis');
    const groqPill = container.querySelector('#sa-groq-pill');
    groqVis?.addEventListener('click', () => {
      groqInput.type = groqInput.type === 'password' ? 'text' : 'password';
      groqVis.textContent = groqInput.type === 'password' ? 'Show' : 'Hide';
    });
    const assemblyAiInput = container.querySelector('#sa-assemblyai-api-key');
    const assemblyAiVis = container.querySelector('#sa-btn-toggle-assemblyai-vis');
    const assemblyAiPill = container.querySelector('#sa-assemblyai-pill');
    assemblyAiVis?.addEventListener('click', () => {
      assemblyAiInput.type = assemblyAiInput.type === 'password' ? 'text' : 'password';
      assemblyAiVis.textContent = assemblyAiInput.type === 'password' ? 'Show' : 'Hide';
    });
    container.querySelector('#sa-btn-save-groq')?.addEventListener('click', () => {
      const provider = container.querySelector('#sa-transcription-provider')?.value;
      if (provider) TranscriptionSettings.setProvider(provider);
      // S2: an empty key field KEEPS the saved key; only a typed value replaces it.
      const key = groqInput?.value?.trim() || '';
      if (key) TranscriptionSettings.setApiKey(key);
      const assemblyAiKey = assemblyAiInput?.value?.trim() || '';
      if (assemblyAiKey) TranscriptionSettings.setAssemblyAiApiKey(assemblyAiKey);
      if (groqPill) {
        const saved = TranscriptionSettings.hasApiKey();
        groqPill.className = `status-pill ${saved ? 'online' : 'standby'}`;
        groqPill.textContent = saved ? '● Groq Key Saved' : '○ No Groq Key';
      }
      if (assemblyAiPill) {
        const saved = TranscriptionSettings.hasAssemblyAiApiKey();
        assemblyAiPill.className = `status-pill ${saved ? 'online' : 'standby'}`;
        assemblyAiPill.textContent = saved ? '● AssemblyAI Key Saved' : '○ No AssemblyAI Key';
      }
      if (groqInput && TranscriptionSettings.hasApiKey()) groqInput.placeholder = 'Key saved \u2014 type a new one to replace it';
      if (assemblyAiInput && TranscriptionSettings.hasAssemblyAiApiKey()) assemblyAiInput.placeholder = 'Key saved \u2014 type a new one to replace it';
      const anyKey = TranscriptionSettings.hasApiKey() || TranscriptionSettings.hasAssemblyAiApiKey();
      notify(anyKey ? 'success' : 'info', anyKey ? 'Transcription Settings Saved ✓' : 'Provider Saved \u2014 No Keys Saved',
        anyKey ? 'Transcription provider saved in this browser. Blank key fields kept the keys already saved.' : 'No provider key is saved. Cloud transcription will ask for a key before it can start.');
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
      // S2: an empty key field KEEPS the saved key; only a typed value replaces it.
      const key = ocrSpaceInput?.value?.trim() || '';
      if (key) OcrSettings.setOcrSpaceKey(key);
      const saved = OcrSettings.hasOcrSpaceKey();
      if (ocrSpacePill) {
        ocrSpacePill.className = `status-pill ${saved ? 'online' : 'standby'}`;
        ocrSpacePill.textContent = saved ? '● OCR.Space Key Saved' : '○ No OCR.Space Key';
      }
      if (ocrSpaceInput && saved) ocrSpaceInput.placeholder = 'Key saved \u2014 type a new one to replace it';
      notify(saved ? 'success' : 'info', key ? 'OCR.Space Key Saved ✓' : (saved ? 'OCR.Space Key Kept' : 'No OCR.Space Key Saved'),
        key ? 'The Intake will use OCR.Space for photo-to-text when no Groq key is set.' : (saved ? 'The key field was left blank, so the saved OCR.Space key was kept.' : 'No OCR.Space key is saved. Photo-to-text will use the Groq key if one is set.'));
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
        // S2: an empty credential field KEEPS the saved credential.
        credential: turnCredInput?.value?.trim() || MeetingSettings.getTurn().credential || ''
      });
      const on = MeetingSettings.hasPublicUrl();
      if (meetingsPill) {
        meetingsPill.className = `status-pill ${on ? 'online' : 'standby'}`;
        meetingsPill.textContent = on ? '● Internet ScrinusMeet On' : '○ Local ScrinusMeet Only';
      }
      notify('success', 'ScrinusMeet Network Settings Saved ✓',
        on ? 'The ScrinusMeet panel can now hold meetings on your public server, so guests can join from anywhere.' : 'Internet ScrinusMeet is off. ScrinusMeet runs on this network only.');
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
          // S2: saved stream keys are never rendered back into the
          // fields — the placeholder alone says a key is saved, and
          // saving a blank field keeps it (see the save handler).
          if (yt && cfg.youtubeKey) yt.placeholder = 'Key saved \u2014 type a new one to replace it';
          if (fb && cfg.facebookKey) fb.placeholder = 'Key saved \u2014 type a new one to replace it';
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
        // S2: a blank stream-key field KEEPS the saved key.
        const existingCfg = await db.getById(TABLES.SETTINGS, STREAM_CONFIG_ID).catch(() => null);
        await db.set(TABLES.SETTINGS, {
          id: STREAM_CONFIG_ID,
          youtubeKey: container.querySelector('#sa-key-yt')?.value?.trim() || existingCfg?.youtubeKey || '',
          facebookKey: container.querySelector('#sa-key-fb')?.value?.trim() || existingCfg?.facebookKey || '',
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

    // ---- Control API health check: probes the RESOLVED Scrinus
    // server (resolveAccountsBaseUrl — the same base the Control API
    // client itself uses since the 2026-12-06 fix). The previous
    // RELATIVE fetch hit the static site's own origin on the public
    // website and reported the API unreachable there even though the
    // console channel connects to the cloud server. ----
    container.querySelector('#sa-btn-check-api')?.addEventListener('click', async () => {
      const out = container.querySelector('#sa-api-health-result');
      if (out) out.textContent = 'Checking…';
      try {
        // E5: the detailed status lives behind /api/v1/admin/status and
        // needs the control key; the public /api/v1/health now answers
        // only { ok: true }.
        const res = await fetch(`${resolveAccountsBaseUrl()}/api/v1/admin/status`, { headers: { ...controlKeyHeaders() }, signal: AbortSignal.timeout(4000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (out) out.textContent = `Reachable — service: ${data.service || 'scrinus'}, console connected: ${data.console_connected ? 'yes' : 'no'}, control key: ${data.control_auth === 'key' ? 'required by this server' : 'not required (LAN mode)'}.`;
      } catch (err) {
        if (out) out.textContent = 'Not reachable from here. The check targets the Scrinus server this console is connected to — if that server is asleep or offline, the Control API cannot be reached until it answers.';
      }
    });

    container.querySelector('#sa-btn-save-control-key')?.addEventListener('click', () => {
      // S2: an empty key field KEEPS the saved key; only a typed value replaces it.
      const value = container.querySelector('#sa-control-key')?.value?.trim() || '';
      if (value) {
        setControlKey(value);
        const input = container.querySelector('#sa-control-key');
        if (input) input.placeholder = 'Key saved \u2014 type a new one to replace it';
        notify('success', 'Control API Key Saved', 'This console will present the key to the server. Reload the app to reconnect the console channel.');
      } else {
        notify('info', getControlKey() ? 'Control API Key Kept' : 'No Control API Key Saved', getControlKey() ? 'The key field was left blank, so the saved key was kept.' : 'No control key is saved. Leave the server key unset too on a trusted church network.');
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
        try {
          const text = await file.text();
          await db.importBackup(text);
          notify('success', 'Backup Restored', 'All church assets and settings restored.');
          setTimeout(() => location.reload(), 1200);
        } catch (err) {
          notify('danger', 'Restore Failed', err.message);
        }
      }
    });

    // ---- Data: portable .scrinus file (PRD v1 §5.5) ----
    container.querySelector('#sa-btn-export-scrinus')?.addEventListener('click', async () => {
      try {
        const { filename, contents } = await exportDataBackup();
        SermonIntelligence.downloadFile(filename, contents, 'application/json');
        notify('success', 'Data File Exported', 'Songs, custom scriptures, announcements, decks and settings saved. Provider keys are never included.');
      } catch (err) {
        notify('error', 'Export Failed', err.message);
      }
    });
    container.querySelector('#sa-file-import-scrinus')?.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (file) {
        try {
          const text = await file.text();
          const summary = await importDataBackup(parseDataBackup(text));
          const landed = Object.values(summary.tables).reduce((a, b) => a + b, 0);
          notify('success', 'Data File Imported', `${landed} items restored${summary.settingsApplied ? ' and settings applied' : ''}. Reloading…`);
          setTimeout(() => location.reload(), 1200);
        } catch (err) {
          notify('danger', 'Import Failed', err.message);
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
        // Scoped reset: localStorage.clear() also wiped the account
        // session (signing the operator out), every saved API key, the
        // Control API key and the intake records — far beyond "settings"
        // (audit 2026-12-04). Only workstation settings keys are removed.
        const RESET_PREFIXES = ['scrinus.app.state', 'keryx.app.state', 'scrinus.sessionRecovery', 'keryx.sessionRecovery', 'scrinus.shell.'];
        for (const key of Object.keys(localStorage)) {
          if (RESET_PREFIXES.some((p) => key.startsWith(p))) localStorage.removeItem(key);
        }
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
            lines.push(`• ${r.title || r.name || r.test || 'Test'} — ${r.passed === undefined ? '' : r.passed ? 'PASSED' : 'FAILED'}`);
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
    // ---- Account & Team (hosted accounts phase) ----
    const teamListEl = container.querySelector('#sa-team-list');
    const membership = AccountsClient.activeMembership();
    const accountId = membership?.account?.id;
    const canManageTeam = membership && (membership.role === 'owner' || membership.role === 'admin');

    const renderTeam = async () => {
      if (!teamListEl || !accountId) return;
      try {
        const data = await AccountsClient.listTeam(accountId);
        const session = AccountsClient.getSession();
        const rows = (data.members || []).map((m) => {
          const isOwner = m.role === 'owner';
          const isSelf = session?.user?.id === m.id;
          const roleCell = canManageTeam && !isOwner
            ? `<select class="sa-team-role" data-user-id="${esc(m.id)}">
                 ${['admin', 'operator', 'viewer'].map((r) => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${membershipRoleLabel(r)}</option>`).join('')}
               </select>`
            : esc(membershipRoleLabel(m.role));
          const removeCell = canManageTeam && !isOwner && !isSelf
            ? `<button class="secondary-button small sa-team-remove" data-user-id="${esc(m.id)}" type="button">Remove</button>`
            : (isOwner ? '<span style="color:#94a3b8;">Admin (Owner)</span>' : '');
          return `<tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
            <td style="padding: 10px 12px;"><strong style="color:#fff;">${esc(m.name)}</strong><br /><small style="color:#94a3b8;">${esc(m.email)}</small></td>
            <td style="padding: 10px 12px;">${roleCell}</td>
            <td style="padding: 10px 12px;">${removeCell}</td>
          </tr>`;
        }).join('');
        teamListEl.innerHTML = `<table class="sa-team-table"><thead><tr><th>Member</th><th>Role</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
        teamListEl.querySelectorAll('.sa-team-role').forEach((sel) => {
          sel.addEventListener('change', async () => {
            try {
              await AccountsClient.setTeamMemberRole(accountId, sel.dataset.userId, sel.value);
              notify('success', 'Role updated', 'The team member\u2019s role now takes effect at their next sign-in.');
            } catch (err) {
              notify('danger', 'Role change failed', err.message);
              renderTeam();
            }
          });
        });
        teamListEl.querySelectorAll('.sa-team-remove').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              await AccountsClient.removeTeamMember(accountId, btn.dataset.userId);
              notify('success', 'Member removed', 'They can no longer sign in to this church account.');
              renderTeam();
            } catch (err) {
              notify('danger', 'Remove failed', err.message);
            }
          });
        });
      } catch (err) {
        teamListEl.innerHTML = `<p style="color:#f87171; font-size:12.5px;">Could not load the team: ${esc(err.message)}${err.code === 'network_error' ? ' You may be offline — team management needs the accounts server.' : ''}</p>`;
      }
    };
    if (teamListEl && accountId) renderTeam();

    container.querySelector('#sa-team-add-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      try {
        await AccountsClient.addTeamMember(accountId, {
          name: fd.get('name'),
          email: fd.get('email'),
          password: fd.get('password'),
          role: fd.get('role')
        });
        notify('success', 'Team member added', 'Share the temporary password with them privately — they sign in with it.');
        e.currentTarget.reset();
        renderTeam();
      } catch (err) {
        notify('danger', 'Could not add member', err.message);
      }
    });

    container.querySelector('#sa-btn-sign-out')?.addEventListener('click', async () => {
      AccountSync.stop();
      await AccountsClient.logout();
      notify('info', 'Signed out', 'This device is signed out of the church account. Local data on this device is unchanged.');
      eventBus.emit('view:refresh');
    });

    container.querySelector('#sa-btn-view-plans')?.addEventListener('click', () => {
      appStore.setActiveView('Plans');
    });

    container.querySelector('#sa-btn-goto-signin')?.addEventListener('click', () => {
      AccountsClient.setMode('');
      try { window.location.hash = '#account'; } catch (e) { /* ignore */ }
      eventBus.emit('view:refresh');
    });

    container.querySelector('#sa-btn-bench-all')?.addEventListener('click', () => runBench('Complete 5-Test Acceptance Suite', () => BenchmarkSuite.runAll()));
    container.querySelector('#sa-btn-bench-1')?.addEventListener('click', () => runBench('Test 1: Romans 8:28 (1,000 Iterations)', () => BenchmarkSuite.runTest1_Romans828(1000)));
    container.querySelector('#sa-btn-bench-2')?.addEventListener('click', () => runBench('Test 2: Psalm 23:1 Local Quotation (200 Iterations)', () => BenchmarkSuite.runTest2_QuotationMatch(200)));
    container.querySelector('#sa-btn-bench-3')?.addEventListener('click', () => runBench('Test 3: Contextual Resolution (200 Iterations)', () => BenchmarkSuite.runTest3_ContextualResolution(200)));
    container.querySelector('#sa-btn-bench-4')?.addEventListener('click', () => runBench('Test 4: Predictive Next-Verse (200 Iterations)', () => BenchmarkSuite.runTest4_PredictiveNextVerse(200)));
    container.querySelector('#sa-btn-bench-5')?.addEventListener('click', () => runBench('Test 5: Continuous Load (10,000 Segments, Fast-Forward)', () => BenchmarkSuite.runTest5_ContinuousSermonLoad(10000, 100)));
  }
}

/**
 * SCRINUS Admin View — workspace administration for the church account's
 * owner and admins.
 *
 * Workspace administration lives here, moved out of the general Settings
 * in the 2026-12-04 production pass: the meeting network configuration
 * (public meetings server address), user roles, the church's own stream
 * destination keys, data management (backup export / restore / reset)
 * and local acceptance benchmarks.
 *
 * Platform migration + sweep (owner directive, 2026-12-06): ALL
 * integration keys and platform configuration moved OUT of the church
 * workspace to the platform owner's Super Admin console on the server —
 * transcription keys first, then the generation and photo-to-text keys,
 * the per-church stream destination keys, the meeting relay settings
 * and the HTTP Control API key. Listening, AI features and photo-to-text
 * still run through the platform service via the server relays, and this
 * view holds no platform keys, no relay or control settings.
 *
 * Stream keys came back (owner reversal, later 2026-12-06): the ONE
 * integration a church manages for itself is its own broadcast
 * destination keys. They live in this view's Integrations tab, behind
 * the church's own owner/admin membership, and are held on the server:
 * fields are never pre-filled, saved keys are never shown back (state
 * only), and the Studio reads configured state + ingest URLs from the
 * same server store. The platform owner has no surface for them.
 *
 * Naming (owner direction, 2026-12-04): this church-level area is "Admin".
 * "Super Admin" names exactly one seat in the whole product — the
 * platform owner (Godswill), whose console lives on the server at /admin,
 * never inside a church workspace.
 *
 * Access is enforced by the router (RBAC permission `can_access_admin`,
 * held only by the owner / admin roles via their wildcard) — operators
 * and viewers never reach this view.
 */

import { appStore } from '../../stores/appStore.js';
import { db } from '../../database/db.js';
import { TABLE_NAMES as TABLES, DEFAULT_ROLES } from '../../database/schema.js';
import { eventBus } from '../../core/eventBus.js';
import { esc } from '../../core/html.js';
import { MeetingSettings } from '../remote/meetingSettings.js';
import { exportDataBackup, parseDataBackup, importDataBackup } from '../../core/dataBackup.js';
import { AccountsClient } from '../accounts/accountsClient.js';
import { PlanService } from '../../core/plans.js';
import { AccountSync } from '../accounts/syncEngine.js';
import { SermonIntelligence } from '../ai/sermonIntelligence.js';
import { BenchmarkSuite } from '../ai/benchmarkSuite.js';

/**
 * Membership role (accounts API) → the label the product shows for it.
 * The person who registered the account is its Admin (Owner); "Super
 * Admin" is never a church-level label — it is the platform owner alone.
 */
/**
 * The broadcast destinations a church can hold a stream key for — the
 * ids mirror the server's whitelist (server/accounts.js
 * STREAM_DESTINATION_IDS); labels match what the Studio calls them.
 */
export const STREAM_DESTINATIONS = [
  ['youtube', 'YouTube Live'], ['facebook', 'Facebook Live'], ['tiktok', 'TikTok Live'],
  ['instagram', 'Instagram Live'], ['x_twitter', 'X / Twitter Live'], ['twitch', 'Twitch TV'],
  ['church_online', 'Church Online / Restream'], ['custom_rtmp', 'Custom RTMP / SRT Server']
];

/** The gate's eye toggle (accountGateView.js): shows only what was just typed. */
const STREAM_REVEAL_BTN = '<button type="button" class="password-reveal-btn" data-password-reveal aria-label="Show password" aria-pressed="false" title="Show password"><svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-closed" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg></button>';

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
            <p class="subheading">Meeting network, access, data and benchmarks for ${church?.name ? esc(church.name) : 'this workspace'}. Signed in as ${esc(currentUser?.name || 'Owner')}. Operators and volunteers never see this area — day-to-day controls stay in Settings.</p>
          </div>
        </div>

        <div class="settings-layout-grid">
          <div class="settings-category-nav panel">
            <button class="settings-nav-btn sa-nav-btn active" data-tab="network">🌍 ScrinusMeet Network</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="users">👥 Users & Roles</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="account">☁ Account & Team</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="integrations">🔗 Integrations</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="data">💾 Data Management</button>
            <button class="settings-nav-btn sa-nav-btn" data-tab="diagnostics">🩺 Benchmarks</button>
          </div>

          <div class="settings-content-area panel">

            <!-- MEETING NETWORK -->
            <div class="settings-pane sa-pane" id="sa-pane-network">
              <span class="eyebrow">INTEGRATIONS · SCRINUSMEET NETWORK</span>
              <h3>ScrinusMeet over the Internet</h3>
              <p>Guests can join over the internet by default: Scrinus uses its public meeting house automatically, with no setup in this browser. Only change the address below if your church runs its own public Scrinus server.</p>

              <div class="settings-meetings-card" style="background:rgba(56,132,255,0.07); border:1px solid rgba(56,132,255,0.3); border-radius:12px; padding:20px; margin-top:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                  <div>
                    <strong style="font-size:16px; color:#fff;">🌍 Public ScrinusMeet Server</strong>
                  </div>
                  <span id="sa-meetings-pill" class="status-pill ${MeetingSettings.hasPublicUrl() ? 'online' : 'standby'}">${MeetingSettings.hasPublicUrl() ? '● Internet ScrinusMeet On' : '○ Local ScrinusMeet Only'}</span>
                </div>
                <div class="settings-form-grid" style="margin-top:16px;">
                  <label style="grid-column: span 2;">Public ScrinusMeet Server URL
                    <input type="text" id="sa-meetings-public-url" value="${esc(MeetingSettings.getOverrideUrl())}" placeholder="Automatic: ${esc(MeetingSettings.getPublicUrl() || 'local only on this network')} — enter an address only for your own public server" style="margin-top:6px;" />
                  </label>
                </div>
                <div style="margin-top:14px;">
                  <button class="primary-button" id="sa-btn-save-meeting-net" type="button">Save ScrinusMeet Network Settings</button>
                </div>
                <p style="color:#c8d4dc; font-size:13px; line-height:1.55; margin:14px 0 0; padding:12px 14px; background:rgba(0,0,0,0.25); border-radius:8px;">How connecting works: meetings first try a direct connection between participants. On strict networks — some offices, hotels and mobile carriers — no direct path exists, and the meeting server relays the video and voice for those guests instead. The relay settings live with the platform and reach every participant and guest automatically — there is nothing for the church to configure. The public meeting house is automatic on Scrinus online. An address entered above is an optional override for a church-run public server and is saved in this browser only; leave it empty to use the automatic address. Local mode remains available in the ScrinusMeet panel for guests on the church Wi-Fi.</p>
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
              <span class="eyebrow">HOSTED ACCOUNT · TEAM & SYNC</span>
              <h3>Account &amp; Team</h3>
              ${AdminView.renderAccountPane()}
            </div>

            <!-- INTEGRATIONS — STREAM KEYS + DEVELOPER API KEYS (the church's own) -->
            <div class="settings-pane sa-pane" id="sa-pane-integrations" style="display:none;">
              <span class="eyebrow">INTEGRATIONS · STREAM KEYS &amp; DEVELOPER API</span>
              <h3>Stream Keys</h3>
              ${AdminView.renderStreamKeysPane()}
              ${AdminView.renderDeveloperKeysPane()}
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
                  <p>The portable file for moving this church's work to another Scrinus home — for example from this browser to the Scrinus Windows app. It carries songs, custom scriptures, announcements, presentation decks and app settings. <strong>Platform service keys are never included</strong> — they are managed centrally by the platform owner and never live in this workspace.</p>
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
              <span class="eyebrow">SYSTEM ENGINE &amp; BENCHMARKS</span>
              <h3>Benchmarks</h3>
              <p>Acceptance checks for this workstation. The suite measures the real scripture-detection pipeline on this machine against the ≤300ms target.</p>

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
          <small>Signed in as ${esc(session.user.name || '')} (${esc(session.user.email || '')}) · your role: ${esc(membershipRoleLabel(membership.role))}</small>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <span class="sa-plan-pill ${PlanService.currentPlanId() === 'free' ? 'free' : 'premium'}">${esc(PlanService.currentPlan()?.name?.toUpperCase() || 'FREE')}</span>
          ${account.status === 'suspended' ? '<span class="sa-plan-pill suspended">SUSPENDED</span>' : ''}
          <button class="secondary-button small" id="sa-btn-view-plans" type="button">Plans &amp; Pricing</button>
          <button class="secondary-button small" id="sa-btn-sign-out" type="button">Sign out</button>
        </div>
      </div>
      ${account.status === 'suspended'
        ? '<p style="color:#f87171; font-size:12.5px;">This account is suspended: cloud sync and team changes are paused. Everything on this device keeps working.</p>'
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
      <p style="color:#94a3b8; font-size:12.5px;">Share the temporary password with the member privately (in person or by phone). They sign in with it on the app's sign-in screen. If they forget it, they can use “Email me a reset link” on the sign-in screen, or you can remove and re-add them here.</p>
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
        <button class="primary-button small" id="sa-btn-goto-signin-stream" type="button">Sign in / Create account <span>→</span></button>
      `;
    }
    const canManage = membership.role === 'owner' || membership.role === 'admin';
    if (!canManage) {
      return `
        <p>Your church's broadcast destination keys, held on the server. Your role can see which destinations are ready, but only the church owner or an admin can set or change a key.</p>
        <div id="sa-stream-dests"><p style="color:#94a3b8; font-size:12.5px;">Loading your destinations…</p></div>
      `;
    }
    return `
      <p>Your church's broadcast destination keys, held on the server. Type a key to set or replace it — fields are never pre-filled and saved keys are never shown to anyone: the Studio sees only which destinations are ready. Clearing a destination removes both its key and its saved ingest URL.</p>
      <form id="sa-stream-form">
        <div id="sa-stream-dests"><p style="color:#94a3b8; font-size:12.5px;">Loading your destinations…</p></div>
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
    if (!session?.user || !membership?.account) return '';
    const canManage = membership.role === 'owner' || membership.role === 'admin';
    if (!canManage) {
      return `
        <h3 style="margin-top:34px;">Developer API Keys</h3>
        <p>API keys let your church website or tools read this church's songs, service plan and announcements from Scrinus. Only the church owner or an admin can create or revoke them.</p>
      `;
    }
    return `
      <h3 style="margin-top:34px;">Developer API Keys</h3>
      <p>Connect your church website or tools to this church's Scrinus library — songs, service plan, announcements, Scrinus Bible lookup and ScrinusMeet rooms. A key only ever reaches <strong>this church's</strong> library. The full guide is on the <a href="https://scrinus.brandavox.com/developers" target="_blank" rel="noopener">developers page</a>.</p>
      <p style="color:#94a3b8; font-size:12.5px;">Free churches can read through the API. Writing (adding songs, announcements and service moments, creating meetings) is included from the Standard plan. Treat a key like a password: anyone holding it can use it until you revoke it here.</p>
      <div id="sa-api-keys-list"><p style="color:#94a3b8; font-size:12.5px;">Loading your keys…</p></div>
      <div id="sa-api-key-created" style="display:none; margin-top:14px; padding:14px; border:1px solid rgba(52,211,153,0.45); border-radius:10px; background:rgba(52,211,153,0.08);">
        <strong style="color:#fff;">Copy this key now — it is shown only once.</strong>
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
            <option value="read" selected>Read only — look, never change</option>
            <option value="write">Read and write — can add and remove library items</option>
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

    // ---- Meeting network: the public meeting-house address only.
    // Relay/connection settings are platform-managed on the server
    // and reach every participant automatically. ----
    const meetingsPill = container.querySelector('#sa-meetings-pill');
    container.querySelector('#sa-btn-save-meeting-net')?.addEventListener('click', () => {
      MeetingSettings.setPublicUrl(container.querySelector('#sa-meetings-public-url')?.value || '');
      const on = MeetingSettings.hasPublicUrl();
      if (meetingsPill) {
        meetingsPill.className = `status-pill ${on ? 'online' : 'standby'}`;
        meetingsPill.textContent = on ? '\u25cf Internet ScrinusMeet On' : '\u25cb Local ScrinusMeet Only';
      }
      notify('success', 'ScrinusMeet Network Settings Saved \u2713',
        on ? 'Guests can join ScrinusMeet from anywhere over the internet. Local mode remains available for the church Wi-Fi.' : 'No public meeting house is available on this local host. ScrinusMeet runs on this network only.');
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
        notify('success', 'Data File Exported', 'Songs, custom scriptures, announcements, decks and settings saved. Platform service keys are never included.');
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
        teamListEl.innerHTML = `<p style="color:#f87171; font-size:12.5px;">Could not load the team: ${esc(err.message)}${err.code === 'network_error' ? ' Check your connection and try again.' : ''}</p>`;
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

    // ---- Integrations: the church's own stream keys (owner reversal,
    // 2026-12-06). Managers (owner/admin) get the form; other roles get
    // the read-only state the Studio sees. Keys are never pre-filled
    // and never shown back — the server returns state only. ----
    container.querySelector('#sa-btn-goto-signin-stream')?.addEventListener('click', () => {
      AccountsClient.setMode('');
      try { window.location.hash = '#account'; } catch (e) { /* ignore */ }
      eventBus.emit('view:refresh');
    });

    const streamDestsEl = container.querySelector('#sa-stream-dests');
    if (streamDestsEl && accountId) {
      const streamError = container.querySelector('#sa-stream-error');
      const streamSaved = container.querySelector('#sa-stream-saved');
      const showStreamError = (msg) => {
        if (streamError) { streamError.textContent = msg || ''; streamError.style.display = msg ? '' : 'none'; }
      };
      const bindStreamReveals = () => {
        streamDestsEl.querySelectorAll('[data-password-reveal]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const input = btn.closest('.password-field')?.querySelector('input');
            if (!input) return;
            const showing = input.type === 'password';
            input.type = showing ? 'text' : 'password';
            btn.classList.toggle('is-showing', showing);
            btn.setAttribute('aria-pressed', String(showing));
            btn.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
            btn.title = showing ? 'Hide password' : 'Show password';
            input.focus();
          });
        });
      };
      const paintStreamForm = (state) => {
        streamDestsEl.innerHTML = STREAM_DESTINATIONS.map(([id, label]) => {
          const st = (state && state[id]) || {};
          const keyPlaceholder = st.configured ? 'Key saved — type a new one to replace it' : 'No key saved — paste a key';
          const rtmpNote = st.rtmpSet ? 'Ingest URL saved — type a new one to replace it' : 'No ingest URL saved (the Studio uses its built-in default)';
          return `<div style="border-top:1px solid rgba(255,255,255,0.08); padding-top:6px; margin-top:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin:10px 0 2px;">
              <strong style="color:#fff; font-size:14px;">${label}</strong>
              <span class="status-pill ${st.configured ? 'online' : 'standby'}">${st.configured ? '● Configured' : '○ Not configured'}</span>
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
        }).join('');
        bindStreamReveals();
        streamDestsEl.querySelectorAll('button[data-stream-clear]').forEach((btn) => {
          btn.addEventListener('click', async () => { await patchStreamKeys({ clear: [btn.dataset.streamClear] }, btn); });
        });
      };
      const paintStreamReadOnly = (destinations) => {
        streamDestsEl.innerHTML = STREAM_DESTINATIONS.map(([id, label]) => {
          const st = (destinations && destinations[id]) || {};
          return `<div class="setting-toggle-row" style="margin-top: 10px;">
            <div>
              <strong>${label}</strong>
              <small>Ingest URL: ${st.rtmp ? esc(st.rtmp) : 'Built-in default'}</small>
            </div>
            <span class="status-pill ${st.configured ? 'online' : 'standby'}">${st.configured ? '● Configured' : '○ Not configured'}</span>
          </div>`;
        }).join('');
      };
      const patchStreamKeys = async (body, btn) => {
        showStreamError('');
        if (streamSaved) streamSaved.style.display = 'none';
        if (btn) btn.disabled = true;
        try {
          const res = await AccountsClient.updateStreamKeys(accountId, body);
          paintStreamForm(res.destinations || {});
          if (streamSaved) streamSaved.style.display = '';
        } catch (err) {
          showStreamError(`That change failed: ${err.message}${err.code === 'network_error' ? ' Check your connection and try again.' : ''}`);
        }
        if (btn) btn.disabled = false;
      };
      if (canManageTeam) {
        AccountsClient.getStreamKeys(accountId)
          .then((res) => paintStreamForm(res.destinations || {}))
          .catch((err) => { streamDestsEl.innerHTML = `<p style="color:#f87171; font-size:12.5px;">Could not load your stream keys: ${esc(err.message)}</p>`; });
        container.querySelector('#sa-stream-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const destinations = {};
          for (const [id] of STREAM_DESTINATIONS) {
            const key = container.querySelector(`#sa-stream-key-${id}`)?.value.trim() || '';
            const rtmp = container.querySelector(`#sa-stream-rtmp-${id}`)?.value.trim() || '';
            const entry = {};
            if (key) entry.key = key;
            if (rtmp) entry.rtmp = rtmp;
            if (key || rtmp) destinations[id] = entry;
          }
          if (!Object.keys(destinations).length) {
            showStreamError('Type a key or an ingest URL first — empty fields leave what is saved unchanged.');
            return;
          }
          await patchStreamKeys({ destinations }, container.querySelector('#sa-stream-save'));
        });
      } else {
        AccountsClient.getStreamDestinations(accountId)
          .then((res) => paintStreamReadOnly(res.destinations || {}))
          .catch((err) => { streamDestsEl.innerHTML = `<p style="color:#f87171; font-size:12.5px;">Could not load your destinations: ${esc(err.message)}</p>`; });
      }
    }

    // ---- Integrations: developer API keys (2026-12-13). The secret is
    // painted once from the create response and cleared on dismiss; the
    // list only ever carries name, prefix, access and last-used. ----
    const apiKeysEl = container.querySelector('#sa-api-keys-list');
    if (apiKeysEl && accountId && canManageTeam) {
      const keyError = container.querySelector('#sa-api-key-error');
      const showKeyError = (msg) => {
        if (keyError) { keyError.textContent = msg || ''; keyError.style.display = msg ? '' : 'none'; }
      };
      const fmtWhen = (value) => {
        if (!value) return 'never';
        const d = new Date(value);
        return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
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
              <small>${esc(k.keyPrefix)}… · ${(k.scopes || []).includes('write') ? 'Read and write' : 'Read only'} · created ${esc(fmtWhen(k.createdAt))} · last used ${esc(fmtWhen(k.lastUsedAt))}${k.revokedAt ? ` · <span style="color:#f87171;">revoked ${esc(fmtWhen(k.revokedAt))}</span>` : ''}</small>
            </div>
            ${k.revokedAt ? '<span class="status-pill standby">○ Revoked</span>' : `<button class="danger-button" type="button" data-api-key-revoke="${esc(k.id)}" style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); color: #f87171;">Revoke</button>`}
          </div>`).join('');
        apiKeysEl.querySelectorAll('button[data-api-key-revoke]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            if (!confirm('Revoke this key? Anything using it stops working straight away. This cannot be undone — create a new key if you need one again.')) return;
            btn.disabled = true;
            showKeyError('');
            try {
              await AccountsClient.revokeApiKey(accountId, btn.dataset.apiKeyRevoke);
              await loadKeys();
              notify('success', 'API Key Revoked', 'That key no longer works anywhere.');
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
      container.querySelector('#sa-api-key-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        showKeyError('');
        const form = e.target;
        const name = form.querySelector('[name="name"]')?.value.trim() || '';
        const access = form.querySelector('[name="access"]')?.value || 'read';
        const btn = container.querySelector('#sa-api-key-create');
        if (btn) btn.disabled = true;
        try {
          const res = await AccountsClient.createApiKey(accountId, {
            name,
            scopes: access === 'write' ? ['read', 'write'] : ['read']
          });
          const createdBox = container.querySelector('#sa-api-key-created');
          const secretInput = container.querySelector('#sa-api-key-secret');
          if (createdBox && secretInput && res.secret) {
            secretInput.value = res.secret;
            createdBox.style.display = '';
            secretInput.select();
          }
          form.reset();
          await loadKeys();
        } catch (err) {
          showKeyError(`That key could not be created: ${err.message}${err.code === 'network_error' ? ' Check your connection and try again.' : ''}`);
        }
        if (btn) btn.disabled = false;
      });
      container.querySelector('#sa-api-key-copy')?.addEventListener('click', async () => {
        const secretInput = container.querySelector('#sa-api-key-secret');
        if (!secretInput?.value) return;
        try {
          await navigator.clipboard.writeText(secretInput.value);
          notify('success', 'Key Copied', 'Paste it somewhere safe — it will not be shown again.');
        } catch (err) {
          secretInput.select();
          notify('info', 'Copy The Key', 'The key is selected — copy it with your keyboard.');
        }
      });
      container.querySelector('#sa-api-key-dismiss')?.addEventListener('click', () => {
        const createdBox = container.querySelector('#sa-api-key-created');
        const secretInput = container.querySelector('#sa-api-key-secret');
        if (secretInput) secretInput.value = '';
        if (createdBox) createdBox.style.display = 'none';
      });
    }

    container.querySelector('#sa-btn-bench-all')?.addEventListener('click', () => runBench('Complete 5-Test Acceptance Suite', () => BenchmarkSuite.runAll()));
    container.querySelector('#sa-btn-bench-1')?.addEventListener('click', () => runBench('Test 1: Romans 8:28 (1,000 Iterations)', () => BenchmarkSuite.runTest1_Romans828(1000)));
    container.querySelector('#sa-btn-bench-2')?.addEventListener('click', () => runBench('Test 2: Psalm 23:1 Local Quotation (200 Iterations)', () => BenchmarkSuite.runTest2_QuotationMatch(200)));
    container.querySelector('#sa-btn-bench-3')?.addEventListener('click', () => runBench('Test 3: Contextual Resolution (200 Iterations)', () => BenchmarkSuite.runTest3_ContextualResolution(200)));
    container.querySelector('#sa-btn-bench-4')?.addEventListener('click', () => runBench('Test 4: Predictive Next-Verse (200 Iterations)', () => BenchmarkSuite.runTest4_PredictiveNextVerse(200)));
    container.querySelector('#sa-btn-bench-5')?.addEventListener('click', () => runBench('Test 5: Continuous Load (10,000 Segments, Fast-Forward)', () => BenchmarkSuite.runTest5_ContinuousSermonLoad(10000, 100)));
  }
}

/**
 * SCRINUS Accounts Client — hosted church accounts in the browser.
 *
 * The accounts API lives on a SCRINUS server (the same deployment that
 * hosts internet meetings). This client resolves that server's base URL,
 * keeps the session in localStorage, and exposes the API the gate screen,
 * the Admin team panel and the sync engine build on.
 *
 * Base URL resolution order:
 *   1. `scrinus.accounts.serverUrl` — an explicit operator override.
 *   2. Inside the installed Windows app (the desktop bridge is
 *      present): the production accounts server — or the base the
 *      shell itself provides, if it ever exposes one. The shell
 *      serves the app from 127.0.0.1, so no origin rule can see the
 *      public deployment; detection is by the BRIDGE, never the
 *      hostname, so a church running the SCRINUS server on
 *      localhost/LAN (no bridge) keeps the same-origin rule below.
 *   3. On the public website (scrinus.brandavox.com, any *.brandavox.com
 *      product host, scrinus.vercel.app / any *.vercel.app preview) the
 *      production accounts server is scrinus.onrender.com. (The
 *      brandavox hosts were missing until 2026-12-13, which broke
 *      sign-in there — security audit M7.)
 *   4. The meetings public URL the operator configured (Admin →
 *      Meeting Network) — a self-hosted SCRINUS server runs both.
 *   5. Same origin (the app served by the SCRINUS server itself, e.g. on
 *      the church LAN or a single-host deployment).
 *
 * Session shape in `scrinus.accounts.session`:
 *   { token, user: {id,email,name,isPlatformAdmin},
 *     memberships: [{role, account:{...}}], activeAccountId }
 * The token is a bearer credential; the server stores only its hash.
 *
 * Mode (`scrinus.accounts.mode`): 'account' once a session exists,
 * 'device' when the operator chose "continue on this device only". The
 * router's account gate keys off these two keys — see accountGateView.js.
 */

import { MeetingSettings } from '../remote/meetingSettings.js';
import { DesktopBridge } from '../../core/desktopBridge.js';

const SESSION_KEY = 'scrinus.accounts.session';
const MODE_KEY = 'scrinus.accounts.mode';
const SERVER_URL_KEY = 'scrinus.accounts.serverUrl';
const PRODUCTION_ACCOUNTS_SERVER = 'https://scrinus-investorai.fly.dev';
const SECONDARY_ACCOUNTS_SERVER = 'https://scrinus.onrender.com';
const FALLBACK_TTL_MS = 60 * 1000;
let fallbackUntil = 0;

/** Membership role (accounts API) → in-app RBAC role id (schema.js). */
export const ACCOUNT_ROLE_TO_APP_ROLE = {
  owner: 'role_owner',
  admin: 'role_admin',
  operator: 'role_presentation_operator',
  viewer: 'role_volunteer'
};

/**
 * S6: host of a custom accounts server, or null. Returns the host only
 * (no scheme, path or credentials) when an explicit stored override
 * (`scrinus.accounts.serverUrl`) is set AND differs from the built-in
 * production default — the sign-in screen shows a persistent banner in
 * that case so nobody is quietly talked into signing in elsewhere.
 */
export function getCustomAccountsServerHost() {
  try {
    const override = (localStorage.getItem(SERVER_URL_KEY) || '').trim().replace(/\/+$/, '');
    if (!override || override === PRODUCTION_ACCOUNTS_SERVER || override === SECONDARY_ACCOUNTS_SERVER) return null;
    try {
      return new URL(override).host || null;
    } catch (e) {
      return override.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split('/')[0] || null;
    }
  } catch (e) {
    return null;
  }
}

function productionBaseUrl() {
  if (Date.now() < fallbackUntil) return SECONDARY_ACCOUNTS_SERVER;
  return PRODUCTION_ACCOUNTS_SERVER;
}

export function resolveAccountsBaseUrl() {
  try {
    const override = (localStorage.getItem(SERVER_URL_KEY) || '').trim().replace(/\/+$/, '');
    if (override) return override;
  } catch (e) { /* storage unavailable */ }
  // Installed Windows app: the shell serves this app from 127.0.0.1,
  // where the hostname rules below can only conclude "same origin" —
  // whose static server has no accounts API, so sign-in wrongly
  // reported itself switched off. The desktop bridge exists ONLY
  // inside the shell, so bridge presence (never the hostname) selects
  // the production accounts server, or the base the shell provides.
  if (DesktopBridge.isDesktop()) {
    return DesktopBridge.getAccountsBaseUrl() || productionBaseUrl();
  }
  try {
    const host = window.location.hostname || '';
    if (host === 'scrinus.vercel.app' || host.endsWith('.vercel.app') ||
        host === 'brandavox.com' || host.endsWith('.brandavox.com')) {
      return productionBaseUrl();
    }
  } catch (e) { /* not in a browser */ }
  const meetingsUrl = MeetingSettings.getPublicUrl();
  if (meetingsUrl) return meetingsUrl;
  return '';
}

function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || !parsed.token) return null;
    // Honour the expiry the server issued: an expired token was previously
    // returned as a live session until some call 401'd, so the app showed
    // the signed-in shell with a dead session behind it (audit 2026-12-04).
    const expiresMs = typeof parsed.expiresAt === 'number' ? parsed.expiresAt : Date.parse(parsed.expiresAt || '');
    if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
      try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

function writeSession(session) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch (e) { /* storage unavailable */ }
}

export class AccountsClient {
  static getSession() {
    return readSession();
  }

  static getMode() {
    try {
      return localStorage.getItem(MODE_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  static setMode(mode) {
    try {
      if (mode) localStorage.setItem(MODE_KEY, mode);
      else localStorage.removeItem(MODE_KEY);
    } catch (e) { /* ignore */ }
  }

  /** True when the router should show the account gate before the app. */
  static needsGate() {
    // A password-reset link (#reset=<token>) always lands on the gate,
    // signed in or device-only or not, so the new-password form shows.
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#reset=')) return true;
    if (typeof window !== 'undefined' && window.location.hash.replace('#', '').trim() === 'account') {
      // Arriving from a "Sign in / Create account" link always shows the
      // gate, even on a device that previously chose device-only mode.
      return !readSession();
    }
    if (this.getMode() === 'device') return false;
    return !readSession();
  }

  static activeMembership() {
    const session = readSession();
    if (!session || !Array.isArray(session.memberships) || !session.memberships.length) return null;
    return (
      session.memberships.find((m) => m.account && m.account.id === session.activeAccountId) ||
      session.memberships[0]
    );
  }

  static async request(path, { method = 'GET', body = null, auth = true } = {}) {
    const session = readSession();
    const headers = { 'Content-Type': 'application/json' };
    if (auth && session?.token) headers.Authorization = `Bearer ${session.token}`;
    const primaryBase = resolveAccountsBaseUrl();
    const init = {
      method,
      headers,
      body: body === null ? undefined : JSON.stringify(body)
    };
    let res;
    let primaryErr = null;
    try {
      res = await fetch(`${primaryBase}/api/v1${path}`, init);
    } catch (e) {
      primaryErr = e;
    }
    const gatewayDown = res && (res.status === 502 || res.status === 503 || res.status === 504);
    if ((primaryErr || gatewayDown) && primaryBase === PRODUCTION_ACCOUNTS_SERVER) {
      try {
        const secondaryRes = await fetch(`${SECONDARY_ACCOUNTS_SERVER}/api/v1${path}`, init);
        if (secondaryRes.status !== 502 && secondaryRes.status !== 503 && secondaryRes.status !== 504) {
          fallbackUntil = Date.now() + FALLBACK_TTL_MS;
          res = secondaryRes;
          primaryErr = null;
        } else if (!res) {
          res = secondaryRes;
        }
      } catch (e) {
        if (!res && !primaryErr) primaryErr = e;
      }
    }
    if (!res) {
      const err = new Error('Could not connect. Check your connection and try again.');
      err.code = 'network_error';
      throw err;
    }
    let data = {};
    try { data = await res.json(); } catch (e) { /* non-JSON body */ }
    if (!res.ok) {
      const err = new Error(data.message || data.error || `Request failed (${res.status})`);
      err.code = data.error || `http_${res.status}`;
      err.status = res.status;
      err.data = data;
      if (res.status === 401 && auth) {
        // The server no longer knows this session (expired / signed out
        // elsewhere): drop it so the gate can offer a fresh sign-in.
        writeSession(null);
      }
      throw err;
    }
    return data;
  }

  /** Probe: is the accounts API configured on the resolved server? */
  static async status() {
    try {
      const data = await this.request('/accounts/status', { auth: false });
      return data;
    } catch (e) {
      return { configured: false, error: e.code || 'unreachable' };
    }
  }

  static async signup({ churchName, name, email, password, phone, pin, securityQuestion, securityAnswer }) {
    const data = await this.request('/accounts/signup', {
      method: 'POST',
      auth: false,
      body: { churchName, name, email, password, phone, pin, securityQuestion, securityAnswer }
    });
    this.adoptSession(data);
    return data;
  }

  static async login({ email, password }) {
    const data = await this.request('/accounts/login', {
      method: 'POST',
      auth: false,
      body: { email, password }
    });
    this.adoptSession(data);
    return data;
  }

  static async loginPhone({ phone, pin }) {
    const data = await this.request('/accounts/login-phone', {
      method: 'POST', auth: false, body: { phone, pin }
    });
    this.adoptSession(data);
    return data;
  }

  /** Confirm the emailed 6-digit code; success earns the session. */
  static async verifyEmailCode(email, code) {
    const data = await this.request('/accounts/verify-email-code', {
      method: 'POST', auth: false, body: { email, code }
    });
    this.adoptSession(data);
    return data;
  }

  /** Resend the confirmation code (server: one a minute, five an hour). */
  static async resendConfirmation(email) {
    return this.request('/accounts/resend-confirmation', {
      method: 'POST', auth: false, body: { email }
    });
  }

  static async recoverQuestion(email) {
    return this.request('/accounts/recover/question', {
      method: 'POST', auth: false, body: { email }
    });
  }

  static async recoverAnswer({ email, answer, password }) {
    return this.request('/accounts/recover/answer', {
      method: 'POST', auth: false, body: { email, answer, password }
    });
  }

  static async requestPasswordReset(email) {
    return this.request('/accounts/password-reset/request', {
      method: 'POST', auth: false, body: { email }
    });
  }

  static async confirmPasswordReset(token, password) {
    return this.request('/accounts/password-reset/confirm', {
      method: 'POST', auth: false, body: { token, password }
    });
  }

  static async changePassword(currentPassword, newPassword) {
    return this.request('/accounts/password/change', {
      method: 'POST', body: { currentPassword, newPassword }
    });
  }

  static adoptSession(data) {
    if (!data?.session?.token) return;
    const memberships = Array.isArray(data.memberships) ? data.memberships : [];
    writeSession({
      token: data.session.token,
      expiresAt: data.session.expiresAt || null,
      user: data.user || null,
      memberships,
      activeAccountId: memberships[0]?.account?.id || null
    });
    this.setMode('account');
  }

  static async refreshMe() {
    const data = await this.request('/accounts/me');
    const session = readSession();
    if (session && data?.user) {
      session.user = data.user;
      session.memberships = Array.isArray(data.memberships) ? data.memberships : [];
      if (!session.memberships.some((m) => m.account?.id === session.activeAccountId)) {
        session.activeAccountId = session.memberships[0]?.account?.id || null;
      }
      writeSession(session);
    }
    return data;
  }

  static async switchAccount(accountId) {
    const data = await this.request('/accounts/switch', { method: 'POST', body: { accountId } });
    const session = readSession();
    if (session) {
      session.activeAccountId = accountId;
      writeSession(session);
    }
    return data;
  }

  static async logout() {
    try {
      await this.request('/accounts/logout', { method: 'POST', body: {} });
    } catch (e) { /* the local session is dropped regardless */ }
    writeSession(null);
    this.setMode('');
  }

  // ---- Team (church owner/admin; enforced again server-side) ----
  static async listTeam(accountId) {
    return this.request(`/accounts/team?accountId=${encodeURIComponent(accountId)}`);
  }

  static async addTeamMember(accountId, member) {
    return this.request('/accounts/team', { method: 'POST', body: { accountId, ...member } });
  }

  static async setTeamMemberRole(accountId, userId, role) {
    return this.request(`/accounts/team/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: { accountId, role }
    });
  }

  static async removeTeamMember(accountId, userId) {
    return this.request(`/accounts/team/${encodeURIComponent(userId)}?accountId=${encodeURIComponent(accountId)}`, {
      method: 'DELETE'
    });
  }

  // ---- Stream keys (church owner/admin; enforced again server-side) ----
  // The church's own broadcast destination keys, held on the server.
  // Reads return configured state only — a saved key value is never
  // sent back to any client, including this one.
  static async getStreamKeys(accountId) {
    return this.request(`/accounts/stream-keys?accountId=${encodeURIComponent(accountId)}`);
  }

  static async updateStreamKeys(accountId, body) {
    return this.request('/accounts/stream-keys', { method: 'PATCH', body: { accountId, ...body } });
  }

  /** The Studio-facing read: configured state + ingest URLs, no keys. */
  static async getStreamDestinations(accountId) {
    return this.request(`/accounts/stream-destinations?accountId=${encodeURIComponent(accountId)}`);
  }

  // ---- Developer API keys (church owner/admin; enforced again server-side) ----
  // The church's own keys for the public developer API. The secret is
  // returned once at creation and never again; lists carry the name,
  // prefix, scopes and last-used time only.
  static async listApiKeys(accountId) {
    return this.request(`/accounts/api-keys?accountId=${encodeURIComponent(accountId)}`);
  }

  static async createApiKey(accountId, { name, scopes }) {
    return this.request('/accounts/api-keys', { method: 'POST', body: { accountId, name, scopes } });
  }

  static async revokeApiKey(accountId, keyId) {
    return this.request(`/accounts/api-keys/${encodeURIComponent(keyId)}?accountId=${encodeURIComponent(accountId)}`, {
      method: 'DELETE'
    });
  }

  // ---- Sync ----
  static async syncPull(accountId, sinceIso) {
    const since = sinceIso ? `&since=${encodeURIComponent(sinceIso)}` : '';
    return this.request(`/accounts/sync?accountId=${encodeURIComponent(accountId)}${since}`);
  }

  static async syncPush(accountId, storeKey, payload, updatedAtIso) {
    return this.request('/accounts/sync', {
      method: 'PUT',
      body: { accountId, storeKey, payload, updatedAt: updatedAtIso }
    });
  }
}

import {
  MeetingSettings
} from "./chunk-7FMVIUOA.js";
import {
  appStore
} from "./chunk-JNK3MC6B.js";
import {
  db
} from "./chunk-ODUKKWOH.js";
import {
  TABLE_NAMES
} from "./chunk-TDR2PKSV.js";

// src/features/accounts/accountsClient.js
var SESSION_KEY = "scrinus.accounts.session";
var MODE_KEY = "scrinus.accounts.mode";
var SERVER_URL_KEY = "scrinus.accounts.serverUrl";
var PRODUCTION_ACCOUNTS_SERVER = "https://scrinus.onrender.com";
var ACCOUNT_ROLE_TO_APP_ROLE = {
  owner: "role_owner",
  admin: "role_admin",
  operator: "role_presentation_operator",
  viewer: "role_volunteer"
};
function resolveAccountsBaseUrl() {
  try {
    const override = (localStorage.getItem(SERVER_URL_KEY) || "").trim().replace(/\/+$/, "");
    if (override) return override;
  } catch (e) {
  }
  try {
    const host = window.location.hostname || "";
    if (host === "scrinus.vercel.app" || host.endsWith(".vercel.app")) {
      return PRODUCTION_ACCOUNTS_SERVER;
    }
  } catch (e) {
  }
  const meetingsUrl = MeetingSettings.getPublicUrl();
  if (meetingsUrl) return meetingsUrl;
  return "";
}
function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || !parsed.token) return null;
    const expiresMs = typeof parsed.expiresAt === "number" ? parsed.expiresAt : Date.parse(parsed.expiresAt || "");
    if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
      try {
        localStorage.removeItem(SESSION_KEY);
      } catch (e) {
      }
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
  } catch (e) {
  }
}
var AccountsClient = class {
  static getSession() {
    return readSession();
  }
  static getMode() {
    try {
      return localStorage.getItem(MODE_KEY) || "";
    } catch (e) {
      return "";
    }
  }
  static setMode(mode) {
    try {
      if (mode) localStorage.setItem(MODE_KEY, mode);
      else localStorage.removeItem(MODE_KEY);
    } catch (e) {
    }
  }
  /** True when the router should show the account gate before the app. */
  static needsGate() {
    if (typeof window !== "undefined" && window.location.hash.replace("#", "").trim() === "account") {
      return !readSession();
    }
    if (this.getMode() === "device") return false;
    return !readSession();
  }
  static activeMembership() {
    const session = readSession();
    if (!session || !Array.isArray(session.memberships) || !session.memberships.length) return null;
    return session.memberships.find((m) => m.account && m.account.id === session.activeAccountId) || session.memberships[0];
  }
  static async request(path, { method = "GET", body = null, auth = true } = {}) {
    const session = readSession();
    const headers = { "Content-Type": "application/json" };
    if (auth && session?.token) headers.Authorization = `Bearer ${session.token}`;
    let res;
    try {
      res = await fetch(`${resolveAccountsBaseUrl()}/api/v1${path}`, {
        method,
        headers,
        body: body === null ? void 0 : JSON.stringify(body)
      });
    } catch (e) {
      const err = new Error("Could not reach the SCRINUS accounts server. Check your connection and try again.");
      err.code = "network_error";
      throw err;
    }
    let data = {};
    try {
      data = await res.json();
    } catch (e) {
    }
    if (!res.ok) {
      const err = new Error(data.message || data.error || `Request failed (${res.status})`);
      err.code = data.error || `http_${res.status}`;
      err.status = res.status;
      if (res.status === 401 && auth) {
        writeSession(null);
      }
      throw err;
    }
    return data;
  }
  /** Probe: is the accounts API configured on the resolved server? */
  static async status() {
    try {
      const data = await this.request("/accounts/status", { auth: false });
      return data;
    } catch (e) {
      return { configured: false, error: e.code || "unreachable" };
    }
  }
  static async signup({ churchName, name, email, password }) {
    const data = await this.request("/accounts/signup", {
      method: "POST",
      auth: false,
      body: { churchName, name, email, password }
    });
    this.adoptSession(data);
    return data;
  }
  static async login({ email, password }) {
    const data = await this.request("/accounts/login", {
      method: "POST",
      auth: false,
      body: { email, password }
    });
    this.adoptSession(data);
    return data;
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
    this.setMode("account");
  }
  static async refreshMe() {
    const data = await this.request("/accounts/me");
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
    const data = await this.request("/accounts/switch", { method: "POST", body: { accountId } });
    const session = readSession();
    if (session) {
      session.activeAccountId = accountId;
      writeSession(session);
    }
    return data;
  }
  static async logout() {
    try {
      await this.request("/accounts/logout", { method: "POST", body: {} });
    } catch (e) {
    }
    writeSession(null);
    this.setMode("");
  }
  // ---- Team (church owner/admin; enforced again server-side) ----
  static async listTeam(accountId) {
    return this.request(`/accounts/team?accountId=${encodeURIComponent(accountId)}`);
  }
  static async addTeamMember(accountId, member) {
    return this.request("/accounts/team", { method: "POST", body: { accountId, ...member } });
  }
  static async setTeamMemberRole(accountId, userId, role) {
    return this.request(`/accounts/team/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: { accountId, role }
    });
  }
  static async removeTeamMember(accountId, userId) {
    return this.request(`/accounts/team/${encodeURIComponent(userId)}?accountId=${encodeURIComponent(accountId)}`, {
      method: "DELETE"
    });
  }
  // ---- Sync ----
  static async syncPull(accountId, sinceIso) {
    const since = sinceIso ? `&since=${encodeURIComponent(sinceIso)}` : "";
    return this.request(`/accounts/sync?accountId=${encodeURIComponent(accountId)}${since}`);
  }
  static async syncPush(accountId, storeKey, payload, updatedAtIso) {
    return this.request("/accounts/sync", {
      method: "PUT",
      body: { accountId, storeKey, payload, updatedAt: updatedAtIso }
    });
  }
};

// src/features/accounts/syncEngine.js
var META_KEY = "scrinus.accounts.syncMeta";
var SYNCED_TABLES = [
  TABLE_NAMES.SONGS,
  TABLE_NAMES.SERVICE_ITEMS,
  TABLE_NAMES.MEDIA_ASSETS,
  TABLE_NAMES.CUSTOM_SCRIPTURES
];
var SETTINGS_STORE = "settings";
var HEAVY_FIELD_LIMIT = 64 * 1024;
var CYCLE_MS = 45 * 1e3;
function hashString(str) {
  let h1 = 3735928559, h2 = 1103547991;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
}
function readMeta() {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) || "{}") || {};
  } catch (e) {
    return {};
  }
}
function writeMeta(meta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch (e) {
  }
}
function stripHeavyFields(row) {
  const out = { ...row };
  const omitted = [];
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === "string" && value.length > HEAVY_FIELD_LIMIT) {
      out[key] = null;
      omitted.push(key);
    }
  }
  if (omitted.length) out.__syncOmitted = omitted;
  return out;
}
async function snapshotStore(storeKey) {
  if (storeKey === SETTINGS_STORE) {
    return { appSettings: { ...appStore.getState().settings } };
  }
  const rows = await db.getAll(storeKey);
  return storeKey === TABLE_NAMES.MEDIA_ASSETS ? rows.map(stripHeavyFields) : rows;
}
function snapshotHash(snapshot) {
  return hashString(JSON.stringify(snapshot));
}
async function applyStore(storeKey, payload) {
  if (storeKey === SETTINGS_STORE) {
    if (payload && typeof payload === "object" && payload.appSettings) {
      appStore.setSettings(payload.appSettings);
    }
    return;
  }
  const incoming = Array.isArray(payload) ? payload : [];
  const existing = await db.getAll(storeKey);
  const existingById = new Map(existing.map((r) => [r.id, r]));
  const incomingIds = /* @__PURE__ */ new Set();
  for (const rawRow of incoming) {
    const row = { ...rawRow };
    incomingIds.add(row.id);
    if (Array.isArray(row.__syncOmitted)) {
      const local = existingById.get(row.id);
      for (const field of row.__syncOmitted) {
        if (local && typeof local[field] === "string" && local[field]) row[field] = local[field];
      }
      delete row.__syncOmitted;
    }
    await db.set(storeKey, row);
  }
  for (const row of existing) {
    if (!incomingIds.has(row.id)) await db.delete(storeKey, row.id);
  }
}
var AccountSync = class {
  static timer = null;
  static running = false;
  static cycling = false;
  /**
   * Point the app shell at the signed-in account: the workspace/church
   * identity and the current user both come from the account, and the
   * membership role maps onto the in-app RBAC roles (owner → Owner,
   * admin → Admin, operator → Presentation Operator, viewer →
   * Volunteer). Returns false when there is no session.
   */
  static applyIdentity() {
    const session = AccountsClient.getSession();
    const membership = AccountsClient.activeMembership();
    if (!session?.user || !membership?.account) return false;
    const { account } = membership;
    appStore.church = {
      ...appStore.church,
      id: account.id,
      name: account.name || appStore.church.name,
      email: account.email || appStore.church.email
    };
    appStore.currentUser = {
      id: session.user.id,
      name: session.user.name || "Account User",
      email: session.user.email || "",
      role: ACCOUNT_ROLE_TO_APP_ROLE[membership.role] || "role_volunteer",
      title: membership.role.charAt(0).toUpperCase() + membership.role.slice(1)
    };
    appStore.notify();
    return true;
  }
  static async start() {
    if (this.running) return;
    if (!AccountsClient.getSession()) return;
    this.running = true;
    try {
      await AccountsClient.refreshMe();
      this.applyIdentity();
    } catch (e) {
      if (!AccountsClient.getSession()) {
        this.running = false;
        return;
      }
    }
    await this.cycle();
    this.timer = setInterval(() => this.cycle(), CYCLE_MS);
    if (!this._onlineHandler) {
      this._onlineHandler = () => this.cycle();
      this._visibilityHandler = () => {
        if (document.visibilityState === "visible") this.cycle();
      };
    }
    window.addEventListener("online", this._onlineHandler);
    document.addEventListener("visibilitychange", this._visibilityHandler);
  }
  static stop() {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this._onlineHandler) window.removeEventListener("online", this._onlineHandler);
    if (this._visibilityHandler) document.removeEventListener("visibilitychange", this._visibilityHandler);
  }
  static async cycle() {
    if (this.cycling || !this.running) return;
    const session = AccountsClient.getSession();
    const membership = AccountsClient.activeMembership();
    if (!session || !membership?.account) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    this.cycling = true;
    const accountId = membership.account.id;
    try {
      await this.pull(accountId);
      if (membership.account.status !== "suspended" && membership.role !== "viewer") {
        await this.push(accountId);
      }
    } catch (e) {
      console.warn("[SCRINUS Sync] cycle deferred:", e.message);
    } finally {
      this.cycling = false;
    }
  }
  static async pull(accountId) {
    const meta = readMeta();
    const accountMeta = meta[accountId] || (meta[accountId] = { lastPull: null, stores: {} });
    const res = await AccountsClient.syncPull(accountId, accountMeta.lastPull);
    for (const store of res.stores || []) {
      const known = accountMeta.stores[store.storeKey];
      if (!known || store.updatedAt > known.updatedAt) {
        await applyStore(store.storeKey, store.payload);
        const applied = await snapshotStore(store.storeKey);
        accountMeta.stores[store.storeKey] = {
          updatedAt: store.updatedAt,
          hash: snapshotHash(applied)
        };
      }
    }
    if (res.serverTime) accountMeta.lastPull = res.serverTime;
    writeMeta(meta);
  }
  static async push(accountId, _depth = 0) {
    const meta = readMeta();
    const accountMeta = meta[accountId] || (meta[accountId] = { lastPull: null, stores: {} });
    for (const storeKey of [...SYNCED_TABLES, SETTINGS_STORE]) {
      const snapshot = await snapshotStore(storeKey);
      const hash = snapshotHash(snapshot);
      const known = accountMeta.stores[storeKey];
      if (known && known.hash === hash) continue;
      const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const res = await AccountsClient.syncPush(accountId, storeKey, snapshot, updatedAt);
      if (res.applied) {
        accountMeta.stores[storeKey] = { updatedAt: res.updatedAt || updatedAt, hash };
        writeMeta(meta);
      } else {
        await this.pull(accountId);
        if (_depth < 2) return this.push(accountId, _depth + 1);
        return;
      }
    }
  }
};

export {
  resolveAccountsBaseUrl,
  AccountsClient,
  AccountSync
};

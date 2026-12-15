import {
  ACCOUNT_ROLE_TO_APP_ROLE,
  AccountsClient
} from "./chunk-GN2YEQ5W.js";
import {
  sanitiseLogoDataUrl
} from "./chunk-XON4BNHD.js";
import {
  appStore
} from "./chunk-UYJ7FYTL.js";
import {
  db
} from "./chunk-W4JU6VT4.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/accounts/syncEngine.js
var META_KEY = "scrinus.accounts.syncMeta";
var SYNCED_TABLES = [
  TABLE_NAMES.SONGS,
  TABLE_NAMES.SERVICE_ITEMS,
  TABLE_NAMES.MEDIA_ASSETS,
  TABLE_NAMES.CUSTOM_SCRIPTURES,
  // Announcements joined the synced library with the developer API
  // (2026-12-13), under the same last-write-wins-per-store rule.
  TABLE_NAMES.ANNOUNCEMENTS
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
    return {
      appSettings: { ...appStore.getState().settings },
      churchBranding: { ...appStore.getState().church.branding || {} },
      churchCardTransforms: { ...appStore.getState().church.cardTransforms || {} }
    };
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
    if (payload && typeof payload === "object" && payload.churchBranding && typeof payload.churchBranding === "object") {
      const incomingBranding = { ...payload.churchBranding };
      if ("logoDataUrl" in incomingBranding) {
        incomingBranding.logoDataUrl = sanitiseLogoDataUrl(incomingBranding.logoDataUrl);
      }
      appStore.church = {
        ...appStore.church,
        branding: { ...appStore.church.branding || {}, ...incomingBranding }
      };
      appStore.notify();
    }
    if (payload && typeof payload === "object" && payload.churchCardTransforms && typeof payload.churchCardTransforms === "object") {
      appStore.church = {
        ...appStore.church,
        cardTransforms: { ...appStore.church.cardTransforms || {}, ...payload.churchCardTransforms }
      };
      appStore.notify();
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
  AccountSync
};

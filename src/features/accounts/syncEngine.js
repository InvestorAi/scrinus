/**
 * SCRINUS Account Sync Engine — keeps a signed-in church's library in step
 * across its computers, without ever making the live service depend on the
 * network.
 *
 * Model (deliberately simple, and the same rule the server enforces):
 * LAST-WRITE-WINS PER STORE. Each synced store — songs, service_items,
 * media_assets, custom_scriptures, plus the operator settings — carries
 * one updatedAt stamp. On sign-in the engine pulls the account's stores;
 * a store is applied locally only when its stamp is newer than the stamp
 * this device last saw for it (a device with no stamp takes the account
 * copy — on a first sign-in the account wins; on a first sign-UP the
 * account is empty, so the device's library simply uploads). While the
 * team works, local edits are detected by hashing each store's contents;
 * a changed store is pushed with a fresh stamp whenever the device is
 * online. Offline — including mid-service — everything runs on local data
 * exactly as before, and sync resumes on reconnect.
 *
 * MEDIA_ASSETS syncs metadata only: rows are stripped of large embedded
 * payloads (data URLs over 64 KB stay on the device that captured them),
 * and when a stripped row is applied, any heavy field already held locally
 * for that row is preserved. The file itself travels by the Phone
 * Companion / Intake paths, not by library sync.
 *
 * Sync bookkeeping lives in `scrinus.accounts.syncMeta`, keyed by account
 * id, so several accounts used on one device never mix stamps.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { appStore } from '../../stores/appStore.js';
import { AccountsClient, ACCOUNT_ROLE_TO_APP_ROLE } from './accountsClient.js';
import { sanitiseLogoDataUrl } from '../../core/svgSanitise.js';

const META_KEY = 'scrinus.accounts.syncMeta';
const SYNCED_TABLES = [
  TABLE_NAMES.SONGS,
  TABLE_NAMES.SERVICE_ITEMS,
  TABLE_NAMES.MEDIA_ASSETS,
  TABLE_NAMES.CUSTOM_SCRIPTURES,
  // Announcements joined the synced library with the developer API
  // (2026-12-13), under the same last-write-wins-per-store rule.
  TABLE_NAMES.ANNOUNCEMENTS
];
const SETTINGS_STORE = 'settings';
const HEAVY_FIELD_LIMIT = 64 * 1024;
const CYCLE_MS = 45 * 1000;

function hashString(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
}

function readMeta() {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) || '{}') || {};
  } catch (e) {
    return {};
  }
}

function writeMeta(meta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch (e) { /* quota — sync stamps just won't persist */ }
}

function stripHeavyFields(row) {
  const out = { ...row };
  const omitted = [];
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === 'string' && value.length > HEAVY_FIELD_LIMIT) {
      out[key] = null;
      omitted.push(key);
    }
  }
  if (omitted.length) out.__syncOmitted = omitted;
  return out;
}

async function snapshotStore(storeKey) {
  if (storeKey === SETTINGS_STORE) {
    // The church branding rides the settings store: it is the
    // church-profile data the account carries (colours, watermark —
    // and the church logo artwork), small JSON that belongs with the
    // operator settings in the account profile. The server treats
    // the payload as opaque, so no server change is needed.
    return {
      appSettings: { ...appStore.getState().settings },
      churchBranding: { ...(appStore.getState().church.branding || {}) },
      churchCardTransforms: { ...(appStore.getState().church.cardTransforms || {}) }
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
    if (payload && typeof payload === 'object' && payload.appSettings) {
      appStore.setSettings(payload.appSettings);
    }
    // Church branding from the account profile. Applied by direct
    // assignment + notify (the applyIdentity pattern) — setChurch
    // would raise a "Church Updated" toast for a background sync.
    // A payload without the field (an older app version pushed it)
    // leaves this device's branding exactly as it is.
    if (payload && typeof payload === 'object' && payload.churchBranding && typeof payload.churchBranding === 'object') {
      const incomingBranding = { ...payload.churchBranding };
      // The logo is the one branding field that can carry active
      // content, and it can arrive from any client — validate and
      // (for SVG) sanitise it before it is applied; anything that
      // fails is dropped to "no logo" rather than stored.
      if ('logoDataUrl' in incomingBranding) {
        incomingBranding.logoDataUrl = sanitiseLogoDataUrl(incomingBranding.logoDataUrl);
      }
      appStore.church = {
        ...appStore.church,
        branding: { ...(appStore.church.branding || {}), ...incomingBranding }
      };
      appStore.notify();
    }
    // Per-card output transforms ride the same store, merged per
    // card so a device that has only some cards set never wipes
    // the transforms another device saved.
    if (payload && typeof payload === 'object' && payload.churchCardTransforms && typeof payload.churchCardTransforms === 'object') {
      appStore.church = {
        ...appStore.church,
        cardTransforms: { ...(appStore.church.cardTransforms || {}), ...payload.churchCardTransforms }
      };
      appStore.notify();
    }
    return;
  }
  const incoming = Array.isArray(payload) ? payload : [];
  const existing = await db.getAll(storeKey);
  const existingById = new Map(existing.map((r) => [r.id, r]));
  const incomingIds = new Set();
  for (const rawRow of incoming) {
    const row = { ...rawRow };
    incomingIds.add(row.id);
    // Preserve heavy fields (e.g. an embedded image) that this device
    // already holds for a row whose cloud copy had them stripped.
    if (Array.isArray(row.__syncOmitted)) {
      const local = existingById.get(row.id);
      for (const field of row.__syncOmitted) {
        if (local && typeof local[field] === 'string' && local[field]) row[field] = local[field];
      }
      delete row.__syncOmitted;
    }
    await db.set(storeKey, row);
  }
  for (const row of existing) {
    if (!incomingIds.has(row.id)) await db.delete(storeKey, row.id);
  }
}

export class AccountSync {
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
      name: session.user.name || 'Account User',
      email: session.user.email || '',
      role: ACCOUNT_ROLE_TO_APP_ROLE[membership.role] || 'role_volunteer',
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
      // 401 already cleared the session in the client; anything else is a
      // connectivity problem — local work continues and the next cycle
      // retries.
      if (!AccountsClient.getSession()) {
        this.running = false;
        return;
      }
    }
    await this.cycle();
    this.timer = setInterval(() => this.cycle(), CYCLE_MS);
    // Named handlers, removed by stop(): anonymous listeners were added on
    // every start() and never removed, so each sign-out/sign-in stacked
    // another pair of sync triggers (audit 2026-12-04).
    if (!this._onlineHandler) {
      this._onlineHandler = () => this.cycle();
      this._visibilityHandler = () => {
        if (document.visibilityState === 'visible') this.cycle();
      };
    }
    window.addEventListener('online', this._onlineHandler);
    document.addEventListener('visibilitychange', this._visibilityHandler);
  }

  static stop() {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this._onlineHandler) window.removeEventListener('online', this._onlineHandler);
    if (this._visibilityHandler) document.removeEventListener('visibilitychange', this._visibilityHandler);
  }

  static async cycle() {
    if (this.cycling || !this.running) return;
    const session = AccountsClient.getSession();
    const membership = AccountsClient.activeMembership();
    if (!session || !membership?.account) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    this.cycling = true;
    const accountId = membership.account.id;
    try {
      await this.pull(accountId);
      if (membership.account.status !== 'suspended' && membership.role !== 'viewer') {
        await this.push(accountId);
      }
    } catch (e) {
      console.warn('[SCRINUS Sync] cycle deferred:', e.message);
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
      const updatedAt = new Date().toISOString();
      const res = await AccountsClient.syncPush(accountId, storeKey, snapshot, updatedAt);
      if (res.applied) {
        accountMeta.stores[storeKey] = { updatedAt: res.updatedAt || updatedAt, hash };
        writeMeta(meta);
      } else {
        // A newer copy exists in the account (another computer saved
        // first): pull it down; last-write-wins settles the store. Then
        // RESTART the push with fresh meta — this loop's meta object is
        // now stale (pull just rewrote it), and continuing would write the
        // stale copy back over pull's, resurrecting old hashes and
        // re-pushing just-pulled stores under fresh timestamps, which
        // could overwrite a third device's newer edit (audit 2026-12-04).
        await this.pull(accountId);
        if (_depth < 2) return this.push(accountId, _depth + 1);
        return;
      }
    }
  }
}

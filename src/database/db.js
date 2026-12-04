/**
 * SCRINUS Database Adapter
 * Offline-first transactional storage layer utilizing IndexedDB with structured localStorage caching.
 */

import { TABLE_NAMES, SCHEMA_VERSION, DEFAULT_ROLES } from './schema.js';
import { SEED_BIBLES, SEED_VERSES } from './seedData.js';

// DB_NAME intentionally keeps its original value: it names the on-device
// IndexedDB database that holds the church's library. Renaming it would
// orphan every existing installation's data. It is an internal identifier
// only and never shown to users. (Product renamed KERYX -> SCRINUS,
// 2026-12-03.)
const DB_NAME = 'keryx_church_os_db';
const FALLBACK_KEY_PREFIX = 'scrinus.store.';
// Pre-rename localStorage mirror prefix. Reads fall back to it and copy the
// value forward, so libraries mirrored before the rename survive.
const LEGACY_FALLBACK_KEY_PREFIX = 'keryx.store.';

function readMirror(tableName) {
  const raw = localStorage.getItem(FALLBACK_KEY_PREFIX + tableName);
  if (raw !== null && raw !== undefined) return raw;
  const legacy = localStorage.getItem(LEGACY_FALLBACK_KEY_PREFIX + tableName);
  if (legacy !== null && legacy !== undefined) {
    try { localStorage.setItem(FALLBACK_KEY_PREFIX + tableName, legacy); } catch (e) { /* best-effort */ }
    return legacy;
  }
  return null;
}

// Pure reference data: read-only everywhere in the app (verified — nothing
// writes to these tables; custom scriptures live in their own table). They
// are therefore never mirrored into localStorage: the canonical copies are
// IndexedDB and the in-memory SEED_* constants, which keeps the localStorage
// cache small and clear of quota pressure. (Audit 2026-12-03, B6.)
const REFERENCE_TABLES = new Set([TABLE_NAMES.BIBLE_TRANSLATIONS, TABLE_NAMES.BIBLE_VERSES]);
const REFERENCE_SEEDS = {
  [TABLE_NAMES.BIBLE_TRANSLATIONS]: SEED_BIBLES,
  [TABLE_NAMES.BIBLE_VERSES]: SEED_VERSES
};

class DatabaseAdapter {
  constructor() {
    this.db = null;
    this.isIndexedDBAvailable = typeof indexedDB !== 'undefined';
    this.initialized = false;
  }

  async init() {
    if (this.initialized) return this;

    if (!this.isIndexedDBAvailable) {
      console.warn('[SCRINUS DB] IndexedDB unavailable, falling back to LocalStorage repository engine.');
      this._seedLocalStorageIfEmpty();
      await this._migrateLegacyRoleNaming();
      this.initialized = true;
      return this;
    }

    try {
      this.db = await new Promise((resolve, reject) => {
        // If the open completes AFTER the timeout already rejected, the
        // connection must be closed again — otherwise it leaks and its
        // versionchange can block other tabs' upgrades (audit 2026-12-04).
        let settled = false;
        const timeout = setTimeout(() => {
          settled = true;
          reject(new Error('IndexedDB open timed out after 1500ms; falling back to LocalStorage'));
        }, 1500);

        const request = indexedDB.open(DB_NAME, SCHEMA_VERSION);

        request.onblocked = () => {
          clearTimeout(timeout);
          console.warn('[SCRINUS DB] IndexedDB open blocked by another connection.');
          if (!settled) { settled = true; reject(new Error('IndexedDB blocked by another open tab')); }
        };

        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          Object.values(TABLE_NAMES).forEach((tableName) => {
            if (!db.objectStoreNames.contains(tableName)) {
              db.createObjectStore(tableName, { keyPath: 'id' });
            }
          });
        };

        request.onsuccess = () => {
          clearTimeout(timeout);
          if (settled) {
            try { request.result.close(); } catch (e) { /* already closed */ }
            return;
          }
          settled = true;
          resolve(request.result);
        };
        request.onerror = () => {
          clearTimeout(timeout);
          if (!settled) { settled = true; reject(request.error); }
        };
      });

      await this._seedIndexedDBIfEmpty();
      await this._migrateLegacyRoleNaming();
      // Drop stale localStorage mirrors of the reference tables from older
      // versions — the data is immutable seed content, safe to regenerate.
      for (const tableName of REFERENCE_TABLES) {
        try {
          localStorage.removeItem(FALLBACK_KEY_PREFIX + tableName);
          localStorage.removeItem(LEGACY_FALLBACK_KEY_PREFIX + tableName);
        } catch (e) {
          /* storage unavailable — nothing to clean */
        }
      }
      this.initialized = true;
      return this;
    } catch (err) {
      console.warn('[SCRINUS DB] Failed to initialize IndexedDB, falling back to LocalStorage:', err);
      this._seedLocalStorageIfEmpty();
      await this._migrateLegacyRoleNaming();
      this.initialized = true;
      return this;
    }
  }

  async _seedIndexedDBIfEmpty() {
    try {
      const verses = await this.getAll(TABLE_NAMES.BIBLE_VERSES);
      if (verses.length === 0) {
        // Reference data only: the bundled public-domain Bibles and the RBAC
        // role definitions. Library tables (songs, services, presentations,
        // media, custom scriptures) start EMPTY on a fresh install — the
        // church adds its own real content. (Production pass, 2026-12-04.)
        console.log('[SCRINUS DB] Initialising reference data (Bibles, roles). Library starts empty.');
        // One transaction PER TABLE: a bad row in one table must never abort
        // the seeding of the others (a single shared transaction previously
        // meant one failing put silently emptied every reference table).
        const seedTable = async (table, rows) => {
          if (!rows || rows.length === 0) return;
          const tx = this.db.transaction(table, 'readwrite');
          const store = tx.objectStore(table);
          for (const row of rows) store.put(row);
          await new Promise((resolve) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => {
              console.warn('[SCRINUS DB] Reference-data seed failed for table:', table, tx.error);
              resolve();
            };
          });
        };
        await seedTable(TABLE_NAMES.BIBLE_TRANSLATIONS, SEED_BIBLES);
        await seedTable(TABLE_NAMES.BIBLE_VERSES, SEED_VERSES);
        await seedTable(TABLE_NAMES.ROLES, DEFAULT_ROLES);
        this._seedLocalStorageIfEmpty();
      }
    } catch (e) {
      console.warn('[SCRINUS DB] Error during reference-data initialisation:', e);
      this._seedLocalStorageIfEmpty();
    }
  }

  _seedLocalStorageIfEmpty() {
    // Fallback-mode initialisation. Only the RBAC roles mirror is written;
    // every library table starts empty (getAll returns [] when no mirror
    // exists). Existing mirrors — including pre-rename legacy ones, which
    // readMirror migrates forward — are never touched, so a real church's
    // library is preserved exactly as it was.
    if (!readMirror(TABLE_NAMES.ROLES)) {
      localStorage.setItem(FALLBACK_KEY_PREFIX + TABLE_NAMES.ROLES, JSON.stringify(DEFAULT_ROLES));
    }
  }

  /**
   * Admin rename migration (owner direction, 2026-12-04): installs created
   * before the rename may hold the legacy `role_super_admin` record in the
   * roles table / localStorage mirror. Roles are reference data (the app
   * never writes custom roles), so when the legacy id is found the stored
   * set is refreshed from the current DEFAULT_ROLES and the legacy record
   * is deleted. Best-effort: the permissions engine resolves roles from
   * the code defaults and translates legacy ids itself, so a failure here
   * can never lock anyone out.
   */
  async _migrateLegacyRoleNaming() {
    try {
      const raw = readMirror(TABLE_NAMES.ROLES);
      if (raw && raw.includes('role_super_admin')) {
        localStorage.setItem(FALLBACK_KEY_PREFIX + TABLE_NAMES.ROLES, JSON.stringify(DEFAULT_ROLES));
      }
    } catch (e) { /* storage unavailable — nothing to migrate */ }
    if (!this.db) return;
    try {
      const roles = await this.getAll(TABLE_NAMES.ROLES);
      if (roles.some((r) => r.id === 'role_super_admin')) {
        const tx = this.db.transaction(TABLE_NAMES.ROLES, 'readwrite');
        const store = tx.objectStore(TABLE_NAMES.ROLES);
        store.delete('role_super_admin');
        for (const role of DEFAULT_ROLES) store.put(role);
        await new Promise((resolve) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }
    } catch (e) {
      console.warn('[SCRINUS DB] Legacy role migration skipped:', e);
    }
  }

  async getAll(tableName) {
    if (!this.db) {
      const raw = readMirror(tableName);
      if (raw) return JSON.parse(raw);
      // Reference data is served from the in-memory seeds in fallback mode.
      if (REFERENCE_TABLES.has(tableName)) return [...REFERENCE_SEEDS[tableName]];
      return [];
    }

    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(tableName, 'readonly');
        const store = tx.objectStore(tableName);
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      } catch (e) {
        // Fallback
        const raw = readMirror(tableName);
        if (raw) resolve(JSON.parse(raw));
        else if (REFERENCE_TABLES.has(tableName)) resolve([...REFERENCE_SEEDS[tableName]]);
        else resolve([]);
      }
    });
  }

  async getById(tableName, id) {
    if (!this.db) {
      const items = await this.getAll(tableName);
      return items.find((item) => item.id === id) || null;
    }

    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(tableName, 'readonly');
        const store = tx.objectStore(tableName);
        const request = store.get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      } catch (e) {
        resolve(null);
      }
    });
  }

  async set(tableName, item) {
    if (!item.id) {
      item.id = 'scrinus_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
    }

    // Always update localStorage as immediate synchronous cache — except
    // reference tables, which are never mirrored. (B6)
    if (!REFERENCE_TABLES.has(tableName)) {
      try {
        const items = await this.getAll(tableName);
        const index = items.findIndex((i) => i.id === item.id);
        if (index >= 0) {
          items[index] = item;
        } else {
          items.push(item);
        }
        localStorage.setItem(FALLBACK_KEY_PREFIX + tableName, JSON.stringify(items));
      } catch (err) {
        console.warn('[SCRINUS DB Cache Warn]', err);
      }
    }

    if (!this.db) return item;

    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(tableName, 'readwrite');
        const store = tx.objectStore(tableName);
        const request = store.put(item);
        request.onsuccess = () => resolve(item);
        request.onerror = () => reject(request.error);
      } catch (e) {
        resolve(item);
      }
    });
  }

  async update(tableName, id, patch) {
    const item = await this.getById(tableName, id);
    if (!item) throw new Error(`Item ${id} not found in ${tableName}`);
    const updated = { ...item, ...patch, updatedAt: new Date().toISOString() };
    return this.set(tableName, updated);
  }

  async delete(tableName, id) {
    if (!REFERENCE_TABLES.has(tableName)) {
      try {
        const items = await this.getAll(tableName);
        const filtered = items.filter((i) => i.id !== id);
        localStorage.setItem(FALLBACK_KEY_PREFIX + tableName, JSON.stringify(filtered));
      } catch (err) {
        console.warn('[SCRINUS DB Delete Cache Warn]', err);
      }
    }

    if (!this.db) return true;

    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(tableName, 'readwrite');
        const store = tx.objectStore(tableName);
        const request = store.delete(id);
        request.onsuccess = () => resolve(true);
        request.onerror = () => reject(request.error);
      } catch (e) {
        resolve(true);
      }
    });
  }

  async query(tableName, predicate) {
    const all = await this.getAll(tableName);
    return all.filter(predicate);
  }

  async exportBackup() {
    const backup = {
      version: SCHEMA_VERSION,
      timestamp: new Date().toISOString(),
      tables: {}
    };

    for (const tableName of Object.values(TABLE_NAMES)) {
      backup.tables[tableName] = await this.getAll(tableName);
    }

    return JSON.stringify(backup, null, 2);
  }

  async importBackup(jsonString) {
    const parsed = JSON.parse(jsonString);
    if (!parsed.tables) throw new Error('Invalid SCRINUS backup file format');

    for (const [tableName, rows] of Object.entries(parsed.tables)) {
      if (Object.values(TABLE_NAMES).includes(tableName)) {
        for (const row of rows) {
          await this.set(tableName, row);
        }
      }
    }
    return true;
  }
}

export const db = new DatabaseAdapter();


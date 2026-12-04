/**
 * SCRINUS Database Adapter
 * Offline-first transactional storage layer utilizing IndexedDB with structured localStorage caching.
 */

import { TABLE_NAMES, SCHEMA_VERSION, DEFAULT_ROLES } from './schema.js';
import { SEED_BIBLES } from './seedData.js';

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
  [TABLE_NAMES.BIBLE_TRANSLATIONS]: SEED_BIBLES
  // bible_verses is intentionally NOT seeded here any more: the full
  // KJV + WEB text is seeded by BibleData.seedDatabase() from the data
  // assets in assets/bible/ (full-Bible project, 2026-12-04).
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
      // A slow open is not a missing IndexedDB: the 1500ms budget can be
      // exceeded on a loaded machine (cold profile, big first-run work in
      // flight), and falling back on a timeout silently flips the app into
      // LocalStorage mode for the whole session — writes then never reach
      // IndexedDB and the Bible's IndexedDB seeding cannot run at all
      // (found by browser verification, 2026-12-04). Retry once with a
      // longer budget before accepting the fallback.
      try {
        this.db = await this._openIndexedDB(1500);
      } catch (firstErr) {
        console.warn('[SCRINUS DB] IndexedDB open did not complete in 1500ms; retrying once with a longer budget:', firstErr);
        this.db = await this._openIndexedDB(6000);
      }

      await this._seedIndexedDBIfEmpty();
      await this._migrateLegacyRoleNaming();
      await this._reconcileMirrorIntoIndexedDB();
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

  _openIndexedDB(timeoutMs) {
    return new Promise((resolve, reject) => {
      // If the open completes AFTER the timeout already rejected, the
      // connection must be closed again — otherwise it leaks and its
      // versionchange can block other tabs' upgrades (audit 2026-12-04).
      let settled = false;
      const timeout = setTimeout(() => {
        settled = true;
        reject(new Error(`IndexedDB open timed out after ${timeoutMs}ms; falling back to LocalStorage`));
      }, timeoutMs);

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
  }

  /**
   * Mode-flip healing. set()/delete() maintain the localStorage mirror in
   * BOTH storage modes, but rows written during a LocalStorage-fallback
   * session (e.g. the IndexedDB open timed out under load) never reach
   * IndexedDB — and getAll() ignores the mirror whenever IndexedDB is
   * open, so those rows silently vanished on the next boot (found by
   * browser verification of the media-import persistence fix, 2026-12-04:
   * imported media disappeared after a reload whenever the previous
   * session had booted in fallback mode). Merge any mirror rows missing
   * from IndexedDB back in at startup. Deletes cannot resurrect: delete()
   * removes the row from the mirror in the same operation, so a row that
   * is absent from the mirror stays deleted.
   */
  async _reconcileMirrorIntoIndexedDB() {
    if (!this.db) return;
    for (const tableName of Object.values(TABLE_NAMES)) {
      if (REFERENCE_TABLES.has(tableName)) continue;
      let mirrorRows = null;
      try {
        const raw = readMirror(tableName);
        mirrorRows = raw ? JSON.parse(raw) : null;
      } catch (e) {
        mirrorRows = null;
      }
      if (!Array.isArray(mirrorRows) || mirrorRows.length === 0) continue;
      try {
        const existing = await this.getAll(tableName);
        const existingIds = new Set(existing.map((r) => r && r.id));
        const missing = mirrorRows.filter((r) => r && r.id && !existingIds.has(r.id));
        for (const row of missing) {
          await new Promise((resolve) => {
            try {
              const tx = this.db.transaction(tableName, 'readwrite');
              const request = tx.objectStore(tableName).put(row);
              request.onsuccess = () => resolve();
              request.onerror = () => resolve();
            } catch (e) {
              resolve();
            }
          });
        }
        if (missing.length > 0) {
          console.info(`[SCRINUS DB] Reconciled ${missing.length} mirrored row(s) into IndexedDB for ${tableName}.`);
        }
      } catch (e) {
        /* best-effort: the mirror still holds the rows for fallback reads */
      }
    }
  }

  async _seedIndexedDBIfEmpty() {
    try {
      const translations = await this.getAll(TABLE_NAMES.BIBLE_TRANSLATIONS);
      if (translations.length === 0) {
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
      if (REFERENCE_TABLES.has(tableName)) return [...(REFERENCE_SEEDS[tableName] || [])];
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

  /**
   * Row count WITHOUT materializing the table (design pass WS2). The
   * pre-flight panel used to getAll() the 62,205-row verse table just to
   * count it, which made the panel appear blank for seconds. Uses the
   * IndexedDB store.count() primitive; falls back to the mirror length.
   */
  async count(tableName) {
    if (!this.db) {
      try {
        const raw = readMirror(tableName);
        if (raw) return JSON.parse(raw).length;
      } catch (e) { /* mirror unreadable — fall through */ }
      if (REFERENCE_TABLES.has(tableName)) return (REFERENCE_SEEDS[tableName] || []).length;
      return 0;
    }
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(tableName, 'readonly');
        const request = tx.objectStore(tableName).count();
        request.onsuccess = () => resolve(request.result || 0);
        request.onerror = () => resolve(0);
      } catch (e) {
        resolve(0);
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


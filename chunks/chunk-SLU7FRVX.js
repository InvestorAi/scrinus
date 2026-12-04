import {
  DEFAULT_ROLES,
  SCHEMA_VERSION,
  TABLE_NAMES
} from "./chunk-TDR2PKSV.js";

// src/database/seedData.js
var SEED_BIBLES = [
  {
    // Every IndexedDB store uses keyPath 'id' — a seed row without one makes
    // put() throw and aborts the whole seed transaction (audit 2026-12-04).
    id: "WEB",
    code: "WEB",
    name: "World English Bible",
    language: "English",
    isDefault: true,
    copyright: "Public Domain"
  },
  {
    id: "KJV",
    code: "KJV",
    name: "King James Version",
    language: "English",
    isDefault: false,
    copyright: "Public Domain"
  }
];
var LEGACY_SEED_VERSE_IDS = [
  "v_john_3_16",
  "v_john_3_17",
  "v_john_1_1",
  "v_john_14_6",
  "v_john_10_10",
  "v_rom_8_28",
  "v_rom_8_31",
  "v_rom_10_17",
  "v_rom_12_1",
  "v_rom_12_2",
  "v_ps_23_1",
  "v_ps_23_2",
  "v_ps_23_3",
  "v_ps_23_4",
  "v_ps_91_1",
  "v_ps_100_1",
  "v_ps_119_105",
  "v_isa_40_31",
  "v_isa_41_10",
  "v_heb_11_1",
  "v_heb_11_6",
  "v_heb_12_2",
  "v_phil_4_13",
  "v_phil_4_6",
  "v_phil_4_7",
  "v_2cor_5_7",
  "v_2cor_12_9",
  "v_prov_3_5",
  "v_prov_3_6",
  "v_gen_1_1",
  "v_gen_1_3",
  "v_matt_6_33",
  "v_matt_28_19"
];

// src/database/db.js
var DB_NAME = "keryx_church_os_db";
var FALLBACK_KEY_PREFIX = "scrinus.store.";
var LEGACY_FALLBACK_KEY_PREFIX = "keryx.store.";
function readMirror(tableName) {
  const raw = localStorage.getItem(FALLBACK_KEY_PREFIX + tableName);
  if (raw !== null && raw !== void 0) return raw;
  const legacy = localStorage.getItem(LEGACY_FALLBACK_KEY_PREFIX + tableName);
  if (legacy !== null && legacy !== void 0) {
    try {
      localStorage.setItem(FALLBACK_KEY_PREFIX + tableName, legacy);
    } catch (e) {
    }
    return legacy;
  }
  return null;
}
var REFERENCE_TABLES = /* @__PURE__ */ new Set([TABLE_NAMES.BIBLE_TRANSLATIONS, TABLE_NAMES.BIBLE_VERSES]);
var REFERENCE_SEEDS = {
  [TABLE_NAMES.BIBLE_TRANSLATIONS]: SEED_BIBLES
  // bible_verses is intentionally NOT seeded here any more: the full
  // KJV + WEB text is seeded by BibleData.seedDatabase() from the data
  // assets in assets/bible/ (full-Bible project, 2026-12-04).
};
var DatabaseAdapter = class {
  constructor() {
    this.db = null;
    this.isIndexedDBAvailable = typeof indexedDB !== "undefined";
    this.initialized = false;
  }
  async init() {
    if (this.initialized) return this;
    if (!this.isIndexedDBAvailable) {
      console.warn("[SCRINUS DB] IndexedDB unavailable, falling back to LocalStorage repository engine.");
      this._seedLocalStorageIfEmpty();
      await this._migrateLegacyRoleNaming();
      this.initialized = true;
      return this;
    }
    try {
      try {
        this.db = await this._openIndexedDB(1500);
      } catch (firstErr) {
        console.warn("[SCRINUS DB] IndexedDB open did not complete in 1500ms; retrying once with a longer budget:", firstErr);
        this.db = await this._openIndexedDB(6e3);
      }
      await this._seedIndexedDBIfEmpty();
      await this._migrateLegacyRoleNaming();
      await this._reconcileMirrorIntoIndexedDB();
      for (const tableName of REFERENCE_TABLES) {
        try {
          localStorage.removeItem(FALLBACK_KEY_PREFIX + tableName);
          localStorage.removeItem(LEGACY_FALLBACK_KEY_PREFIX + tableName);
        } catch (e) {
        }
      }
      this.initialized = true;
      return this;
    } catch (err) {
      console.warn("[SCRINUS DB] Failed to initialize IndexedDB, falling back to LocalStorage:", err);
      this._seedLocalStorageIfEmpty();
      await this._migrateLegacyRoleNaming();
      this.initialized = true;
      return this;
    }
  }
  _openIndexedDB(timeoutMs) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        settled = true;
        reject(new Error(`IndexedDB open timed out after ${timeoutMs}ms; falling back to LocalStorage`));
      }, timeoutMs);
      const request = indexedDB.open(DB_NAME, SCHEMA_VERSION);
      request.onblocked = () => {
        clearTimeout(timeout);
        console.warn("[SCRINUS DB] IndexedDB open blocked by another connection.");
        if (!settled) {
          settled = true;
          reject(new Error("IndexedDB blocked by another open tab"));
        }
      };
      request.onupgradeneeded = (event) => {
        const db2 = event.target.result;
        Object.values(TABLE_NAMES).forEach((tableName) => {
          if (!db2.objectStoreNames.contains(tableName)) {
            db2.createObjectStore(tableName, { keyPath: "id" });
          }
        });
      };
      request.onsuccess = () => {
        clearTimeout(timeout);
        if (settled) {
          try {
            request.result.close();
          } catch (e) {
          }
          return;
        }
        settled = true;
        resolve(request.result);
      };
      request.onerror = () => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(request.error);
        }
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
              const tx = this.db.transaction(tableName, "readwrite");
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
      }
    }
  }
  async _seedIndexedDBIfEmpty() {
    try {
      const translations = await this.getAll(TABLE_NAMES.BIBLE_TRANSLATIONS);
      if (translations.length === 0) {
        console.log("[SCRINUS DB] Initialising reference data (Bibles, roles). Library starts empty.");
        const seedTable = async (table, rows) => {
          if (!rows || rows.length === 0) return;
          const tx = this.db.transaction(table, "readwrite");
          const store = tx.objectStore(table);
          for (const row of rows) store.put(row);
          await new Promise((resolve) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => {
              console.warn("[SCRINUS DB] Reference-data seed failed for table:", table, tx.error);
              resolve();
            };
          });
        };
        await seedTable(TABLE_NAMES.BIBLE_TRANSLATIONS, SEED_BIBLES);
        await seedTable(TABLE_NAMES.ROLES, DEFAULT_ROLES);
        this._seedLocalStorageIfEmpty();
      }
    } catch (e) {
      console.warn("[SCRINUS DB] Error during reference-data initialisation:", e);
      this._seedLocalStorageIfEmpty();
    }
  }
  _seedLocalStorageIfEmpty() {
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
      if (raw && raw.includes("role_super_admin")) {
        localStorage.setItem(FALLBACK_KEY_PREFIX + TABLE_NAMES.ROLES, JSON.stringify(DEFAULT_ROLES));
      }
    } catch (e) {
    }
    if (!this.db) return;
    try {
      const roles = await this.getAll(TABLE_NAMES.ROLES);
      if (roles.some((r) => r.id === "role_super_admin")) {
        const tx = this.db.transaction(TABLE_NAMES.ROLES, "readwrite");
        const store = tx.objectStore(TABLE_NAMES.ROLES);
        store.delete("role_super_admin");
        for (const role of DEFAULT_ROLES) store.put(role);
        await new Promise((resolve) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }
    } catch (e) {
      console.warn("[SCRINUS DB] Legacy role migration skipped:", e);
    }
  }
  async getAll(tableName) {
    if (!this.db) {
      const raw = readMirror(tableName);
      if (raw) return JSON.parse(raw);
      if (REFERENCE_TABLES.has(tableName)) return [...REFERENCE_SEEDS[tableName] || []];
      return [];
    }
    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(tableName, "readonly");
        const store = tx.objectStore(tableName);
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      } catch (e) {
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
      } catch (e) {
      }
      if (REFERENCE_TABLES.has(tableName)) return (REFERENCE_SEEDS[tableName] || []).length;
      return 0;
    }
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(tableName, "readonly");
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
        const tx = this.db.transaction(tableName, "readonly");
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
      item.id = "scrinus_" + Math.random().toString(36).substr(2, 9) + "_" + Date.now();
    }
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
        console.warn("[SCRINUS DB Cache Warn]", err);
      }
    }
    if (!this.db) return item;
    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(tableName, "readwrite");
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
    const updated = { ...item, ...patch, updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
    return this.set(tableName, updated);
  }
  async delete(tableName, id) {
    if (!REFERENCE_TABLES.has(tableName)) {
      try {
        const items = await this.getAll(tableName);
        const filtered = items.filter((i) => i.id !== id);
        localStorage.setItem(FALLBACK_KEY_PREFIX + tableName, JSON.stringify(filtered));
      } catch (err) {
        console.warn("[SCRINUS DB Delete Cache Warn]", err);
      }
    }
    if (!this.db) return true;
    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(tableName, "readwrite");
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
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      tables: {}
    };
    for (const tableName of Object.values(TABLE_NAMES)) {
      backup.tables[tableName] = await this.getAll(tableName);
    }
    return JSON.stringify(backup, null, 2);
  }
  async importBackup(jsonString) {
    const parsed = JSON.parse(jsonString);
    if (!parsed.tables) throw new Error("Invalid SCRINUS backup file format");
    for (const [tableName, rows] of Object.entries(parsed.tables)) {
      if (Object.values(TABLE_NAMES).includes(tableName)) {
        for (const row of rows) {
          await this.set(tableName, row);
        }
      }
    }
    return true;
  }
};
var db = new DatabaseAdapter();

export {
  LEGACY_SEED_VERSE_IDS,
  db
};

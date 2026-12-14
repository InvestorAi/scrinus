import {
  appStore
} from "./chunk-UYJ7FYTL.js";
import {
  db
} from "./chunk-W4JU6VT4.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/core/dataBackup.js
var BACKUP_FORMAT = "scrinus-backup";
var BACKUP_VERSION = 1;
var BACKUP_EXTENSION = ".scrinus";
var BACKUP_TABLES = [
  TABLE_NAMES.SONGS,
  TABLE_NAMES.SONG_SECTIONS,
  TABLE_NAMES.CUSTOM_SCRIPTURES,
  TABLE_NAMES.ANNOUNCEMENTS,
  TABLE_NAMES.PRESENTATIONS,
  TABLE_NAMES.SLIDES
];
var FORBIDDEN_SETTING_KEY = /(api[-_]?key|secret|token|password|credential|stream[-_]?key|^key$)/i;
var MACHINE_SPECIFIC_SETTINGS = /* @__PURE__ */ new Set(["audioInputDeviceId"]);
function sanitiseSettingsSnapshot(input) {
  if (!input || typeof input !== "object") return {};
  const out = {};
  for (const [key, value] of Object.entries(input)) {
    if (FORBIDDEN_SETTING_KEY.test(key)) continue;
    if (MACHINE_SPECIFIC_SETTINGS.has(key)) continue;
    out[key] = sanitiseSettingsValue(value);
  }
  return out;
}
function sanitiseSettingsValue(value) {
  if (Array.isArray(value)) return value.map(sanitiseSettingsValue);
  if (value && typeof value === "object") return sanitiseSettingsSnapshot(value);
  return value;
}
function backupFilename(now = /* @__PURE__ */ new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `scrinus-backup-${stamp}${BACKUP_EXTENSION}`;
}
async function buildDataBackup() {
  const tables = {};
  for (const table of BACKUP_TABLES) {
    tables[table] = await db.getAll(table);
  }
  const backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
    tables,
    settings: sanitiseSettingsSnapshot(appStore.getState().settings || {})
  };
  const json = JSON.stringify(backup);
  const legacyKeyValues = [];
  try {
    for (const name of ["scrinus.groq.apiKey", "keryx.groq.apiKey", "scrinus.assemblyai.apiKey", "keryx.assemblyai.apiKey", "scrinus.gemini.apiKey", "keryx.gemini.apiKey", "scrinus.ocrspace.apiKey", "keryx.ocrspace.apiKey", "scrinus.control.apiKey", "scrinus.turn.credential", "keryx.turn.credential"]) {
      const value = localStorage.getItem(name);
      if (value) legacyKeyValues.push(value);
    }
  } catch (e) {
  }
  for (const keyValue of legacyKeyValues) {
    if (keyValue && keyValue.length > 8 && json.includes(keyValue)) {
      throw new Error("Export stopped: the backup would have contained a provider key. Nothing was written.");
    }
  }
  return backup;
}
async function exportDataBackup() {
  const backup = await buildDataBackup();
  return { filename: backupFilename(), contents: JSON.stringify(backup, null, 2), backup };
}
function parseDataBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new Error("That file is not readable as a Scrinus backup (it is not valid backup data).");
  }
  if (!parsed || parsed.format !== BACKUP_FORMAT || !parsed.tables || typeof parsed.tables !== "object") {
    throw new Error("That file is not a Scrinus data backup (.scrinus). The full database archive (.json) restores from Admin \u2192 Data instead.");
  }
  if (parsed.version !== BACKUP_VERSION) {
    throw new Error(`This backup was made by a different Scrinus backup version (v${parsed.version}); this app reads v${BACKUP_VERSION}.`);
  }
  return parsed;
}
async function importDataBackup(parsed) {
  const summary = { tables: {}, settingsApplied: false };
  for (const table of BACKUP_TABLES) {
    const rows = parsed.tables[table];
    if (!Array.isArray(rows)) continue;
    let count = 0;
    for (const row of rows) {
      if (row && typeof row === "object" && row.id) {
        await db.set(table, row);
        count++;
      }
    }
    summary.tables[table] = count;
  }
  if (parsed.settings && typeof parsed.settings === "object") {
    appStore.setSettings(sanitiseSettingsSnapshot(parsed.settings));
    summary.settingsApplied = true;
  }
  return summary;
}

export {
  exportDataBackup,
  parseDataBackup,
  importDataBackup
};

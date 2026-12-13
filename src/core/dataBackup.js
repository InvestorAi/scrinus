/**
 * SCRINUS Data Backup (.scrinus) — the migration & safety-copy file
 * (PRD v1 §5.5, Scrinus for Windows).
 *
 * One file carries the church's own work from one Scrinus home to
 * another (browser → the Windows app, or any install → any install):
 *
 *   songs (+ their sections), custom scriptures, announcements,
 *   presentation decks (+ their slides), and the app settings.
 *
 * What is NEVER in the file, by construction:
 * - Provider keys. Platform keys live only on the server (Super
 *   Admin console) and never reach this browser at all; older
 *   installs may still hold legacy per-church key values in their own
 *   localStorage entries, which this module never reads for export —
 *   and as a second line of defence the finished file is scanned for
 *   those legacy values before it is handed back; if either value
 *   appeared anywhere in it, the export refuses rather than leak.
 * - The database `settings` table. Admin-saved stream configuration
 *   can hold stream credentials, so that table is deliberately NOT
 *   part of this format. Workstation preferences travel as the
 *   sanitised app-settings snapshot instead, with every key-shaped
 *   field stripped by name as well.
 * - Reference data (the bundled Bible re-seeds itself), accounts and
 *   users (restored by signing in), transcripts and audit history.
 *
 * This is a different format from the Admin full-database archive
 * (.json): that one is a same-machine disaster archive; this one is
 * the portable church-data file, and its import accepts only this
 * format.
 */

import { db } from '../database/db.js';
import { TABLE_NAMES } from '../database/schema.js';
import { appStore } from '../stores/appStore.js';

export const BACKUP_FORMAT = 'scrinus-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_EXTENSION = '.scrinus';

/** Tables that travel in a .scrinus file — the church's own work. */
export const BACKUP_TABLES = [
  TABLE_NAMES.SONGS,
  TABLE_NAMES.SONG_SECTIONS,
  TABLE_NAMES.CUSTOM_SCRIPTURES,
  TABLE_NAMES.ANNOUNCEMENTS,
  TABLE_NAMES.PRESENTATIONS,
  TABLE_NAMES.SLIDES
];

// Field names that must never ride in the settings snapshot: anything
// key-shaped. Matched case-insensitively against every settings key,
// at every depth of the snapshot.
const FORBIDDEN_SETTING_KEY = /(api[-_]?key|secret|token|password|credential|stream[-_]?key|^key$)/i;

// Settings that are machine-specific rather than church data: a
// microphone device id names hardware on the OLD computer, so it is
// dropped from the snapshot (the new machine picks its own).
const MACHINE_SPECIFIC_SETTINGS = new Set(['audioInputDeviceId']);

/** Deep-copy a settings object with every forbidden field removed. */
export function sanitiseSettingsSnapshot(input) {
  if (!input || typeof input !== 'object') return {};
  const out = {};
  for (const [key, value] of Object.entries(input)) {
    if (FORBIDDEN_SETTING_KEY.test(key)) continue;
    if (MACHINE_SPECIFIC_SETTINGS.has(key)) continue;
    out[key] = sanitiseSettingsValue(value);
  }
  return out;
}

// Arrays recurse too (security audit 2026-12-13, L7): key-shaped fields
// inside array rows previously survived the snapshot untouched.
function sanitiseSettingsValue(value) {
  if (Array.isArray(value)) return value.map(sanitiseSettingsValue);
  if (value && typeof value === 'object') return sanitiseSettingsSnapshot(value);
  return value;
}

export function backupFilename(now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `scrinus-backup-${stamp}${BACKUP_EXTENSION}`;
}

/**
 * Build the backup object from the live stores. Throws if the
 * finished file would contain a provider key value (it cannot by
 * construction — the scan is the guarantee, not the mechanism).
 */
export async function buildDataBackup() {
  const tables = {};
  for (const table of BACKUP_TABLES) {
    tables[table] = await db.getAll(table);
  }
  const backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    tables,
    settings: sanitiseSettingsSnapshot(appStore.getState().settings || {})
  };

  const json = JSON.stringify(backup);
  // Legacy per-church key values from installs made before the
  // platform-keys migration (2026-12-06): read the old localStorage
  // entries directly, only so the scan below can guarantee none of
  // those values ever rides in an export.
  const legacyKeyValues = [];
  try {
    for (const name of ['scrinus.groq.apiKey', 'keryx.groq.apiKey', 'scrinus.assemblyai.apiKey', 'keryx.assemblyai.apiKey', 'scrinus.gemini.apiKey', 'keryx.gemini.apiKey', 'scrinus.ocrspace.apiKey', 'keryx.ocrspace.apiKey', 'scrinus.control.apiKey', 'scrinus.turn.credential', 'keryx.turn.credential']) {
      const value = localStorage.getItem(name);
      if (value) legacyKeyValues.push(value);
    }
  } catch (e) { /* storage unavailable: nothing to scan for */ }
  for (const keyValue of legacyKeyValues) {
    if (keyValue && keyValue.length > 8 && json.includes(keyValue)) {
      throw new Error('Export stopped: the backup would have contained a provider key. Nothing was written.');
    }
  }
  return backup;
}

export async function exportDataBackup() {
  const backup = await buildDataBackup();
  return { filename: backupFilename(), contents: JSON.stringify(backup, null, 2), backup };
}

/**
 * Validate + parse a .scrinus file's text. Throws honest errors for
 * anything that is not this format (including the old full-archive
 * .json, which has its own restore path in Admin).
 */
export function parseDataBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new Error('That file is not readable as a Scrinus backup (it is not valid backup data).');
  }
  if (!parsed || parsed.format !== BACKUP_FORMAT || !parsed.tables || typeof parsed.tables !== 'object') {
    throw new Error('That file is not a Scrinus data backup (.scrinus). The full database archive (.json) restores from Admin → Data instead.');
  }
  if (parsed.version !== BACKUP_VERSION) {
    throw new Error(`This backup was made by a different Scrinus backup version (v${parsed.version}); this app reads v${BACKUP_VERSION}.`);
  }
  return parsed;
}

/**
 * Write a parsed backup into the local stores (id-preserving upserts,
 * so importing the same file twice changes nothing the second time)
 * and apply its settings snapshot. Returns a summary of what landed.
 */
export async function importDataBackup(parsed) {
  const summary = { tables: {}, settingsApplied: false };
  for (const table of BACKUP_TABLES) {
    const rows = parsed.tables[table];
    if (!Array.isArray(rows)) continue;
    let count = 0;
    for (const row of rows) {
      if (row && typeof row === 'object' && row.id) {
        await db.set(table, row);
        count++;
      }
    }
    summary.tables[table] = count;
  }
  if (parsed.settings && typeof parsed.settings === 'object') {
    appStore.setSettings(sanitiseSettingsSnapshot(parsed.settings));
    summary.settingsApplied = true;
  }
  return summary;
}

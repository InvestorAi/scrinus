/**
 * SCRINUS Diagnostics Log — Admin-only technical detail channel.
 *
 * Security exposure fix (2026-12-06, findings E1/E8): operator-facing
 * surfaces (session notices, toasts, intake messages, Copilot replies)
 * carry plain, neutral wording only — no provider names, no relay
 * architecture, no raw upstream error text. The full technical detail
 * behind those events (which provider, which path was taken, the
 * upstream status/message) is recorded HERE instead, and rendered only
 * in Admin → Diagnostics, which is already gated behind the
 * `can_access_admin` permission.
 *
 * Storage: a capped ring (newest last, max MAX_ENTRIES) persisted to
 * localStorage so the log survives reloads on the church machine.
 * Dependency-free and defensive: storage failures never break the
 * feature that was trying to record a diagnostic.
 */

export const DIAGNOSTICS_STORAGE_KEY = 'scrinus.diagnostics.log';
export const DIAGNOSTICS_MAX_ENTRIES = 200;

function readEntries() {
  try {
    const raw = localStorage.getItem(DIAGNOSTICS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function writeEntries(entries) {
  try {
    localStorage.setItem(DIAGNOSTICS_STORAGE_KEY, JSON.stringify(entries));
  } catch (e) { /* storage unavailable/full: diagnostics are best-effort */ }
}

/**
 * Record one diagnostic entry.
 * @param {string} area short subsystem label, e.g. 'transcription', 'ocr', 'ai-cloud', 'copilot'
 * @param {string} summary one-line description of what happened
 * @param {*} [detail] full technical detail (provider, path, upstream status/message); stringified if not a string
 */
export function recordDiagnostic(area, summary, detail) {
  const entry = {
    timestamp: new Date().toISOString(),
    area: String(area || 'general'),
    summary: String(summary || ''),
    detail: detail === undefined || detail === null ? '' : (typeof detail === 'string' ? detail : safeStringify(detail))
  };
  const entries = readEntries();
  entries.push(entry);
  writeEntries(entries.slice(-DIAGNOSTICS_MAX_ENTRIES));
  return entry;
}

function safeStringify(value) {
  try {
    return JSON.stringify(value);
  } catch (e) {
    return String(value);
  }
}

/**
 * Read the recorded diagnostics, newest first.
 * @param {number} [limit] maximum entries to return (default: all stored)
 * @returns {Array<{timestamp:string, area:string, summary:string, detail:string}>}
 */
export function getDiagnostics(limit) {
  const entries = readEntries().slice().reverse();
  return typeof limit === 'number' && limit >= 0 ? entries.slice(0, limit) : entries;
}

/** Remove every recorded diagnostic entry. */
export function clearDiagnostics() {
  try {
    localStorage.removeItem(DIAGNOSTICS_STORAGE_KEY);
  } catch (e) { /* storage unavailable */ }
}

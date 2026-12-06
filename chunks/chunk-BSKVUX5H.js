// src/core/diagnostics.js
var DIAGNOSTICS_STORAGE_KEY = "scrinus.diagnostics.log";
var DIAGNOSTICS_MAX_ENTRIES = 200;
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
  } catch (e) {
  }
}
function recordDiagnostic(area, summary, detail) {
  const entry = {
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    area: String(area || "general"),
    summary: String(summary || ""),
    detail: detail === void 0 || detail === null ? "" : typeof detail === "string" ? detail : safeStringify(detail)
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
function getDiagnostics(limit) {
  const entries = readEntries().slice().reverse();
  return typeof limit === "number" && limit >= 0 ? entries.slice(0, limit) : entries;
}
function clearDiagnostics() {
  try {
    localStorage.removeItem(DIAGNOSTICS_STORAGE_KEY);
  } catch (e) {
  }
}

export {
  recordDiagnostic,
  getDiagnostics,
  clearDiagnostics
};

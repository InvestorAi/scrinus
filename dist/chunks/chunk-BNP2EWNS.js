// src/core/html.js
function esc(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function escHighlight(value, query) {
  const src = String(value ?? "");
  const needle = String(query ?? "").trim();
  if (!needle) return esc(src);
  const lower = src.toLowerCase();
  const nLower = needle.toLowerCase();
  let out = "";
  let i = 0;
  for (; ; ) {
    const idx = lower.indexOf(nLower, i);
    if (idx === -1) {
      out += esc(src.slice(i));
      break;
    }
    out += esc(src.slice(i, idx)) + '<span class="bshow-highlight-word">' + esc(src.slice(idx, idx + needle.length)) + "</span>";
    i = idx + needle.length;
  }
  return out;
}

export {
  esc,
  escHighlight
};

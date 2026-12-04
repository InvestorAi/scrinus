/**
 * SCRINUS HTML Safety Helper
 *
 * Escape user-supplied strings before interpolating them into innerHTML.
 * Church content (song titles and lyrics, sermon titles, media file names,
 * custom scriptures) is operator-entered or imported from files — it must
 * always render as text, never as markup. (Audit 2026-12-03, B2.)
 */
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Escape text for innerHTML while wrapping case-insensitive matches of
 * `query` in a highlight span. Matching is done on the RAW text and every
 * emitted segment is escaped, so neither the text nor the query can ever
 * inject markup (and the query is never used as a regular expression).
 * (Audit 2026-12-04: the Bible search renderers previously interpolated
 * both the verse text and a RegExp built from the raw query.)
 */
export function escHighlight(value, query) {
  const src = String(value ?? '');
  const needle = String(query ?? '').trim();
  if (!needle) return esc(src);
  const lower = src.toLowerCase();
  const nLower = needle.toLowerCase();
  let out = '';
  let i = 0;
  for (;;) {
    const idx = lower.indexOf(nLower, i);
    if (idx === -1) {
      out += esc(src.slice(i));
      break;
    }
    out += esc(src.slice(i, idx)) + '<span class="bshow-highlight-word">' + esc(src.slice(idx, idx + needle.length)) + '</span>';
    i = idx + needle.length;
  }
  return out;
}

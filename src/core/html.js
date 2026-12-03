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

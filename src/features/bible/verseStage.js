/**
 * SCRINUS Verse Stage — the ONE design system for presenting a verse.
 *
 * Bible design pass (2026-12-06, owner: "one design pass over the whole
 * Bible experience"). Before this module, a verse was styled in four
 * places that had drifted apart: the Bible view monitor, the Studio
 * BibleShow monitor, the Studio Preview/Program scripture rendering,
 * and the audience output window — which ignored the operator's chosen
 * theme entirely and hardcoded its own gradient pill. Now every
 * surface renders THIS component with THIS theme family:
 *
 * - One theme family: nine deep, calm grounds in the Scrinus identity,
 *   each carrying ink / accent / soft tokens. Same composition, same
 *   typography, different temperature — a family, not one-offs.
 * - One composition: reference set as a letterspaced plate between two
 *   hairline rules, verse text in a serif reading face sized by
 *   container width (cqw), translation named quietly beneath. Two
 *   layouts: 'hero' (full-screen, centred) and 'lower-third'
 *   (bottom-anchored band, left-aligned, accent bar).
 * - Identical at every size: the stage is a container-query component,
 *   so the 320px console monitor and the 1920px auditorium output are
 *   the same design at different scales — not two designs.
 *
 * Custom themes saved by a church carry only a background; the
 * resolver fills the remaining tokens with the house defaults so a
 * custom theme still renders as a designed stage.
 */

import { esc } from '../../core/html.js';

export const VERSE_THEME_DEFAULTS = {
  ink: '#f7f4ea',
  accent: '#d9a441',
  soft: 'rgba(247, 244, 234, 0.68)'
};

/**
 * The theme family. Ids are stable (they are persisted as the
 * operator's active-theme choice and inside saved custom themes), so
 * the redesign keeps every existing id and re-grounds its design.
 */
export const VERSE_THEMES = [
  {
    id: 'ScrinusNavy01', name: 'Scrinus Navy', motif: 'House theme',
    bg: 'radial-gradient(120% 120% at 50% 0%, #14386b 0%, #0a1f3d 48%, #050b1a 100%)',
    ink: '#f7f4ea', accent: '#d9a441', soft: 'rgba(247, 244, 234, 0.68)'
  },
  {
    id: 'FlowerArtMotif05_01', name: 'Midnight Garden', motif: 'Deep violet',
    bg: 'radial-gradient(120% 120% at 50% 0%, #33255e 0%, #1b1440 52%, #0b0716 100%)',
    ink: '#f5f1ea', accent: '#b39ddb', soft: 'rgba(245, 241, 234, 0.66)'
  },
  {
    id: 'CrossSky01_01', name: 'Ember Dusk', motif: 'Warm dusk',
    bg: 'linear-gradient(160deg, #3d1d10 0%, #1c1033 55%, #070510 100%)',
    ink: '#f8f2e7', accent: '#e0a458', soft: 'rgba(248, 242, 231, 0.66)'
  },
  {
    id: 'CrossSky02_01', name: 'Morning Sky', motif: 'Cool blue',
    bg: 'linear-gradient(180deg, #1d4e79 0%, #123a5f 46%, #081c33 100%)',
    ink: '#f4f7f2', accent: '#f2c979', soft: 'rgba(244, 247, 242, 0.68)'
  },
  {
    id: 'CrossSky03_01', name: 'Royal Purple', motif: 'Regal violet',
    bg: 'linear-gradient(150deg, #3b1470 0%, #241047 55%, #0e0724 100%)',
    ink: '#f6f2ea', accent: '#c4a7e8', soft: 'rgba(246, 242, 234, 0.66)'
  },
  {
    id: 'CrossNecklace', name: 'Antique Gold', motif: 'Aged bronze',
    bg: 'linear-gradient(150deg, #4a2c0d 0%, #2a1807 55%, #120a03 100%)',
    ink: '#faf3e3', accent: '#e6c177', soft: 'rgba(250, 243, 227, 0.66)'
  },
  {
    id: 'OceanPraise01', name: 'Deep Ocean', motif: 'Teal depth',
    bg: 'linear-gradient(180deg, #0b4a63 0%, #07304a 50%, #041824 100%)',
    ink: '#f2f6ef', accent: '#7fd1c0', soft: 'rgba(242, 246, 239, 0.66)'
  },
  {
    id: 'GoldenSunrise', name: 'First Light', motif: 'Early amber',
    bg: 'linear-gradient(150deg, #6e3410 0%, #3d1e0c 52%, #170b04 100%)',
    ink: '#faf1e2', accent: '#f0b269', soft: 'rgba(250, 241, 226, 0.66)'
  },
  {
    id: 'PurpleWorship', name: 'Majesty', motif: 'Deep majesty',
    bg: 'linear-gradient(150deg, #4a1578 0%, #2a0a4a 55%, #10041f 100%)',
    ink: '#f6f1ea', accent: '#d0a9e8', soft: 'rgba(246, 241, 234, 0.66)'
  }
];

export function findVerseTheme(id) {
  return VERSE_THEMES.find((t) => t.id === id) || null;
}

/**
 * Fill a (possibly partial) theme — a built-in entry, a church's
 * bg-only custom theme, or a live-payload snapshot — out to the full
 * token set the stage renders with.
 */
export function resolveVerseTheme(theme) {
  const base = theme && typeof theme === 'object'
    ? theme
    : (findVerseTheme(theme) || VERSE_THEMES[0]);
  return {
    id: base.id || 'custom',
    name: base.name || 'Custom Theme',
    bg: base.bg || VERSE_THEMES[0].bg,
    ink: base.ink || VERSE_THEME_DEFAULTS.ink,
    accent: base.accent || VERSE_THEME_DEFAULTS.accent,
    soft: base.soft || VERSE_THEME_DEFAULTS.soft
  };
}

/** The token snapshot that rides a live payload to the output window. */
export function verseThemeSnapshot(theme) {
  const t = resolveVerseTheme(theme);
  return { id: t.id, name: t.name, bg: t.bg, ink: t.ink, accent: t.accent, soft: t.soft };
}

const VERSION_LABELS = {
  WEB: 'World English Bible',
  KJV: 'King James Version'
};

export function versionLabel(version) {
  if (!version) return '';
  return VERSION_LABELS[version] || version;
}

/**
 * BibleView references read "Psalm 114:4 (WEB)" — the stage wants the
 * reference and the translation as separate design elements.
 */
export function splitReference(reference) {
  const raw = String(reference || '').trim();
  const m = raw.match(/^(.*?)\s*\(([A-Za-z]{2,5})\)\s*$/);
  if (m) return { ref: m[1].trim(), version: m[2].toUpperCase() };
  return { ref: raw, version: '' };
}

/** Type scale steps by verse length — short verses read larger. */
export function verseLengthClass(text) {
  const len = String(text || '').length;
  if (len <= 90) return 'vs-len-s';
  if (len <= 190) return 'vs-len-m';
  return 'vs-len-l';
}

/**
 * Render the verse stage. `refId` / `textId` let the console monitors
 * keep the element ids their update paths read and write
 * (bshow-monitor-ref / sb-monitor-text …) inside the designed markup.
 */
export function verseStageHTML({ reference = '', text = '', version = '', theme = null, layout = 'hero', refPos = 'top', refId = '', textId = '' } = {}) {
  const t = resolveVerseTheme(theme);
  const split = splitReference(reference);
  const ver = version || split.version;
  const verLabel = versionLabel(ver);
  const lenClass = verseLengthClass(text);
  const lay = layout === 'lower-third' ? 'lower-third' : 'hero';
  const rp = refPos === 'bottom' ? 'bottom' : 'top';
  return `
    <div class="verse-stage ${lenClass}" data-layout="${lay}" data-refpos="${rp}" style="background:${t.bg};--vs-ink:${t.ink};--vs-accent:${t.accent};--vs-soft:${t.soft};">
      <div class="verse-stage-inner">
        <div class="verse-stage-ref">
          <span class="verse-stage-rule"></span>
          <span class="verse-stage-ref-text"${refId ? ` id="${refId}"` : ''}>${esc(split.ref)}</span>
          <span class="verse-stage-rule"></span>
        </div>
        <p class="verse-stage-text"${textId ? ` id="${textId}"` : ''}>${esc(text)}</p>
        ${verLabel ? `<div class="verse-stage-version">${esc(verLabel)}</div>` : ''}
      </div>
    </div>`;
}

/**
 * The stage stylesheet. The audience output window is a standalone
 * document, so it receives these rules by injection; the app carries
 * the same rules in styles.css (guarded against drift by smoke).
 */
export const VERSE_STAGE_CSS = `
.verse-stage {
  position: relative;
  width: 100%;
  height: 100%;
  container-type: inline-size;
  display: flex;
  color: var(--vs-ink);
  overflow: hidden;
  font-family: Georgia, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', serif;
  box-sizing: border-box;
}
.verse-stage-inner {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 6cqw 9cqw;
  gap: 2.4cqw;
  box-sizing: border-box;
}
.verse-stage-ref {
  display: flex;
  align-items: center;
  gap: 2.4cqw;
  color: var(--vs-accent);
  max-width: 100%;
}
.verse-stage-rule {
  display: block;
  width: 8cqw;
  height: 1px;
  background: var(--vs-accent);
  opacity: 0.55;
  flex-shrink: 1;
}
.verse-stage-ref-text {
  font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif;
  font-size: 16px;
  font-size: 3cqw;
  font-weight: 700;
  letter-spacing: 0.32em;
  text-indent: 0.32em;
  text-transform: uppercase;
  white-space: nowrap;
}
.verse-stage-text {
  margin: 0;
  max-width: 94%;
  font-size: 30px;
  font-size: 5.9cqw;
  line-height: 1.42;
  font-weight: 500;
  text-wrap: balance;
}
.verse-stage.vs-len-m .verse-stage-text { font-size: 24px; font-size: 4.9cqw; }
.verse-stage.vs-len-l .verse-stage-text { font-size: 19px; font-size: 4cqw; line-height: 1.5; }
.verse-stage-version {
  font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif;
  font-size: 10px;
  font-size: 1.85cqw;
  font-weight: 600;
  letter-spacing: 0.3em;
  text-indent: 0.3em;
  text-transform: uppercase;
  color: var(--vs-soft);
}
.verse-stage[data-refpos="bottom"] .verse-stage-ref { order: 2; }
.verse-stage[data-refpos="bottom"] .verse-stage-text { order: 1; }
.verse-stage[data-refpos="bottom"] .verse-stage-version { order: 3; }
.verse-stage[data-layout="lower-third"] .verse-stage-inner {
  justify-content: flex-end;
  align-items: stretch;
  text-align: left;
  padding: 0;
  gap: 0;
}
.verse-stage[data-layout="lower-third"] .verse-stage-ref,
.verse-stage[data-layout="lower-third"] .verse-stage-text,
.verse-stage[data-layout="lower-third"] .verse-stage-version {
  margin-left: 7cqw;
  margin-right: 7cqw;
}
.verse-stage[data-layout="lower-third"] .verse-stage-ref {
  margin-bottom: 1.6cqw;
  padding-top: 3.4cqw;
  border-top: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 -1px 0 0 rgba(0, 0, 0, 0.12);
}
.verse-stage[data-layout="lower-third"] .verse-stage-rule { display: none; }
.verse-stage[data-layout="lower-third"] .verse-stage-ref-text { text-indent: 0; }
.verse-stage[data-layout="lower-third"] .verse-stage-text {
  border-left: 0.55cqw solid var(--vs-accent);
  padding-left: 3.2cqw;
  font-size: 22px;
  font-size: 4.3cqw;
  max-width: 88%;
}
.verse-stage[data-layout="lower-third"].vs-len-m .verse-stage-text { font-size: 19px; font-size: 3.8cqw; }
.verse-stage[data-layout="lower-third"].vs-len-l .verse-stage-text { font-size: 16px; font-size: 3.3cqw; }
.verse-stage[data-layout="lower-third"] .verse-stage-version {
  margin-top: 1.6cqw;
  padding-bottom: 4.6cqw;
  text-indent: 0;
}
.verse-stage[data-layout="lower-third"] .verse-stage-inner {
  background: linear-gradient(180deg, transparent 34%, rgba(0, 0, 0, 0.34) 62%, rgba(0, 0, 0, 0.52) 100%);
}
`;

import {
  esc
} from "./chunk-BNP2EWNS.js";

// src/features/bible/verseStage.js
var VERSE_THEME_DEFAULTS = {
  ink: "#f6f8fb",
  accent: "#7cc4ff",
  soft: "rgba(246, 248, 251, 0.67)"
};
var VERSE_THEMES = [
  {
    id: "ScrinusNavy01",
    name: "Scrinus Navy",
    motif: "House theme",
    bg: "radial-gradient(120% 120% at 50% 0%, #16407c 0%, #0a1f3d 48%, #050b1a 100%)",
    ink: "#f6f8fb",
    accent: "#7cc4ff",
    soft: "rgba(246, 248, 251, 0.67)"
  },
  {
    id: "FlowerArtMotif05_01",
    name: "Midnight Deep",
    motif: "Indigo depth",
    bg: "radial-gradient(120% 120% at 50% 0%, #232a5e 0%, #131a3d 52%, #070a1c 100%)",
    ink: "#f6f8fb",
    accent: "#9db8ff",
    soft: "rgba(246, 248, 251, 0.67)"
  },
  {
    id: "CrossSky01_01",
    name: "Dusk Horizon",
    motif: "Twilight band",
    bg: "linear-gradient(165deg, #1d3a5f 0%, #122544 55%, #060d1d 100%)",
    ink: "#f6f8fb",
    accent: "#8fc9f2",
    soft: "rgba(246, 248, 251, 0.67)"
  },
  {
    id: "CrossSky02_01",
    name: "Morning Sky",
    motif: "Clear morning",
    bg: "linear-gradient(180deg, #2a6db0 0%, #17497c 46%, #0a2444 100%)",
    ink: "#f6f8fb",
    accent: "#bfe0ff",
    soft: "rgba(246, 248, 251, 0.67)"
  },
  {
    id: "CrossSky03_01",
    name: "Royal Sapphire",
    motif: "Deep sapphire",
    bg: "linear-gradient(150deg, #1c2f6e 0%, #14224e 55%, #080f2a 100%)",
    ink: "#f6f8fb",
    accent: "#a9c6ff",
    soft: "rgba(246, 248, 251, 0.67)"
  },
  {
    id: "CrossNecklace",
    name: "Slate Azure",
    motif: "Slate blue",
    bg: "linear-gradient(150deg, #2c4258 0%, #1b2c3e 55%, #0a141f 100%)",
    ink: "#f6f8fb",
    accent: "#9fc6e8",
    soft: "rgba(246, 248, 251, 0.67)"
  },
  {
    id: "OceanPraise01",
    name: "Deep Ocean",
    motif: "Ocean depth",
    bg: "linear-gradient(180deg, #0d4d7a 0%, #093a5f 50%, #051f36 100%)",
    ink: "#f6f8fb",
    accent: "#6fc3ff",
    soft: "rgba(246, 248, 251, 0.67)"
  },
  {
    id: "GoldenSunrise",
    name: "First Light",
    motif: "Dawn glow",
    bg: "radial-gradient(120% 120% at 50% 0%, #33629c 0%, #173a63 52%, #081a30 100%)",
    ink: "#f6f8fb",
    accent: "#d3e9ff",
    soft: "rgba(246, 248, 251, 0.67)"
  },
  {
    id: "PurpleWorship",
    name: "Majesty",
    motif: "Royal navy",
    bg: "radial-gradient(130% 130% at 50% 42%, #1a2c5c 0%, #0d1838 55%, #05081a 100%)",
    ink: "#f6f8fb",
    accent: "#8fb4f5",
    soft: "rgba(246, 248, 251, 0.67)"
  }
];
function findVerseTheme(id) {
  return VERSE_THEMES.find((t) => t.id === id) || null;
}
function resolveVerseTheme(theme) {
  const base = theme && typeof theme === "object" ? theme : findVerseTheme(theme) || VERSE_THEMES[0];
  return {
    id: base.id || "custom",
    name: base.name || "Custom Theme",
    bg: base.bg || VERSE_THEMES[0].bg,
    ink: base.ink || VERSE_THEME_DEFAULTS.ink,
    accent: base.accent || VERSE_THEME_DEFAULTS.accent,
    soft: base.soft || VERSE_THEME_DEFAULTS.soft
  };
}
function verseThemeSnapshot(theme) {
  const t = resolveVerseTheme(theme);
  return { id: t.id, name: t.name, bg: t.bg, ink: t.ink, accent: t.accent, soft: t.soft };
}
var VERSION_LABELS = {
  WEB: "World English Bible",
  KJV: "King James Version"
};
function versionLabel(version) {
  if (!version) return "";
  return VERSION_LABELS[version] || version;
}
function splitReference(reference) {
  const raw = String(reference || "").trim();
  const m = raw.match(/^(.*?)\s*\(([A-Za-z]{2,5})\)\s*$/);
  if (m) return { ref: m[1].trim(), version: m[2].toUpperCase() };
  return { ref: raw, version: "" };
}
function verseLengthClass(text) {
  const len = String(text || "").length;
  if (len <= 90) return "vs-len-s";
  if (len <= 190) return "vs-len-m";
  return "vs-len-l";
}
function verseStageHTML({ reference = "", text = "", version = "", theme = null, layout = "hero", refPos = "top", refId = "", textId = "" } = {}) {
  const t = resolveVerseTheme(theme);
  const split = splitReference(reference);
  const ver = version || split.version;
  const verLabel = versionLabel(ver);
  const lenClass = verseLengthClass(text);
  const lay = layout === "lower-third" ? "lower-third" : "hero";
  const rp = refPos === "bottom" ? "bottom" : "top";
  return `
    <div class="verse-stage ${lenClass}" data-layout="${lay}" data-refpos="${rp}" style="background:${t.bg};--vs-ink:${t.ink};--vs-accent:${t.accent};--vs-soft:${t.soft};">
      <div class="verse-stage-inner">
        <div class="verse-stage-ref">
          <span class="verse-stage-rule"></span>
          <span class="verse-stage-ref-text"${refId ? ` id="${refId}"` : ""}>${esc(split.ref)}</span>
          <span class="verse-stage-rule"></span>
        </div>
        <p class="verse-stage-text"${textId ? ` id="${textId}"` : ""}>${esc(text)}</p>
        ${verLabel ? `<div class="verse-stage-version">${esc(verLabel)}</div>` : ""}
      </div>
    </div>`;
}
var VERSE_STAGE_CSS = `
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

export {
  VERSE_THEMES,
  resolveVerseTheme,
  verseThemeSnapshot,
  verseStageHTML,
  VERSE_STAGE_CSS
};

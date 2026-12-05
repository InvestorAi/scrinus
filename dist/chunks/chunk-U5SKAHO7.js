import {
  db
} from "./chunk-B6N4K7NU.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/remote/intakeFiler.js
function suggestIntakeTitle(text, fallback = "Untitled") {
  const first = String(text || "").split("\n").map((line) => line.trim()).find((line) => line.length > 0);
  if (!first) return fallback;
  return first.length > 80 ? `${first.slice(0, 77)}\u2026` : first;
}
function splitIntakeSections(text) {
  const blocks = String(text || "").split(/\n\s*\n/).map((block) => block.trim()).filter((block) => block.length > 0);
  const usable = blocks.length > 0 ? blocks : [String(text || "").trim()].filter(Boolean);
  return usable.map((lyrics, idx) => ({
    id: `sec_${Date.now()}_${idx + 1}`,
    name: idx === 0 ? "Verse 1" : `Verse ${idx + 1}`,
    type: "verse",
    lyrics
  }));
}
function cleanTitle(title, text, fallback) {
  const t = String(title || "").trim();
  return t || suggestIntakeTitle(text, fallback);
}
var intakeIdCounter = 0;
function intakeId(prefix) {
  intakeIdCounter = (intakeIdCounter + 1) % 1e5;
  return `${prefix}_${Date.now()}_${intakeIdCounter}_${Math.random().toString(36).slice(2, 6)}`;
}
var IntakeFiler = class {
  /** File the text as a new, sectioned song in the Songs library. */
  static async fileAsSong({ title, text }) {
    const finalTitle = cleanTitle(title, text, "Untitled Song");
    const song = {
      id: intakeId("song"),
      title: finalTitle,
      artist: "Church Worship Team",
      key: "C",
      tempo: "70 BPM",
      tags: ["Worship"],
      sections: splitIntakeSections(text)
    };
    await db.set(TABLE_NAMES.SONGS, song);
    return song;
  }
  /** File the text as a lyrics entry (one whole Lyrics block) in the library. */
  static async fileAsLyrics({ title, text }) {
    const finalTitle = cleanTitle(title, text, "Untitled Lyrics");
    const entry = {
      id: intakeId("song"),
      title: finalTitle,
      artist: "Church Worship Team",
      key: "C",
      tempo: "70 BPM",
      tags: ["Lyrics"],
      sections: [{ id: intakeId("sec"), name: "Lyrics", type: "verse", lyrics: String(text || "").trim() }]
    };
    await db.set(TABLE_NAMES.SONGS, entry);
    return entry;
  }
  /** File the text as an announcement moment on the service timeline. */
  static async fileAsAnnouncement({ title, text }) {
    const finalTitle = cleanTitle(title, text, "Announcement");
    const now = /* @__PURE__ */ new Date();
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const item = {
      id: intakeId("item"),
      title: finalTitle,
      time,
      type: "Service moment",
      duration: "5m",
      notes: String(text || "").trim(),
      status: "Ready"
    };
    await db.set(TABLE_NAMES.SERVICE_ITEMS, item);
    return item;
  }
};

export {
  suggestIntakeTitle,
  IntakeFiler
};

import {
  liveStore
} from "./chunk-34PHMFMI.js";
import {
  db
} from "./chunk-W4JU6VT4.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/announcements/announcementService.js
async function loadAnnouncements() {
  const rows = await db.getAll(TABLE_NAMES.ANNOUNCEMENTS);
  return (rows || []).slice().sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
}
function buildTickerText(announcements) {
  return (announcements || []).filter((a) => a && a.inTicker).map((a) => {
    const title = String(a.title || "").trim();
    const body = String(a.body || "").trim();
    return body ? `${title} \u2014 ${body}` : title;
  }).filter(Boolean).join("    \u2726    ");
}
async function syncTickerText() {
  const text = buildTickerText(await loadAnnouncements());
  const current = liveStore.getState().activeTicker;
  if (current) {
    liveStore.setTicker({ speed: current.speed || "normal", text });
  }
  return text;
}
function announcementSlide(announcement) {
  return {
    type: "announcement",
    title: announcement.title || "Announcement",
    text: announcement.body || "",
    subtitle: "Announcement",
    speakerNotes: ""
  };
}

export {
  loadAnnouncements,
  syncTickerText,
  announcementSlide
};

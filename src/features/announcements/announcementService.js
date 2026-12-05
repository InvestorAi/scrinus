/**
 * SCRINUS Announcements service
 * The church's own announcements library: CRUD storage plus the footer
 * ticker text builder. The ticker shows ONLY what the church entered
 * here and flagged for the ticker — this module never invents content
 * and there is no seed/sample data anywhere in the announcements flow.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { liveStore } from '../../stores/liveStore.js';

export async function loadAnnouncements() {
  const rows = await db.getAll(TABLE_NAMES.ANNOUNCEMENTS);
  return (rows || []).slice().sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

export function buildTickerText(announcements) {
  return (announcements || [])
    .filter((a) => a && a.inTicker)
    .map((a) => {
      const title = String(a.title || '').trim();
      const body = String(a.body || '').trim();
      return body ? `${title} — ${body}` : title;
    })
    .filter(Boolean)
    .join('    ✦    ');
}

/**
 * Rebuild the live ticker text from the library. If the ticker is
 * currently on air, its text updates in place (speed preserved). Returns
 * the current ticker text either way so callers can show it honestly.
 */
export async function syncTickerText() {
  const text = buildTickerText(await loadAnnouncements());
  const current = liveStore.getState().activeTicker;
  if (current) {
    liveStore.setTicker({ speed: current.speed || 'normal', text });
  }
  return text;
}

/** Live/preview payload for an announcement slide (congregation output). */
export function announcementSlide(announcement) {
  return {
    type: 'announcement',
    title: announcement.title || 'Announcement',
    text: announcement.body || '',
    subtitle: 'Announcement',
    speakerNotes: ''
  };
}

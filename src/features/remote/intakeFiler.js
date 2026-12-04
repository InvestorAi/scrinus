/**
 * SCRINUS Intake Filer — routes checked text from the Phone Intake into
 * the app's real collections.
 *
 * The destination mapping follows the app's existing data model exactly
 * (the same record shapes the Songs view and the Service planner create
 * by hand, so filed content is indistinguishable from typed content and
 * shows up in its destination immediately):
 *
 * - "Add to Songs"         -> SONGS store: a new song whose sections are
 *                             the text split on blank lines (Verse 1,
 *                             Verse 2, ...), ready to present.
 * - "Add to Lyrics"        -> SONGS store: a new library entry holding
 *                             the text as one Lyrics block (the Songs
 *                             view is the app's song & lyrics library;
 *                             this keeps the words whole instead of
 *                             sectioning them into a presentable song).
 * - "Add to Announcements" -> SERVICE_ITEMS store: a service-timeline
 *                             moment titled as the announcement, with
 *                             the full text in its notes — the timeline
 *                             is where announcements live in a service
 *                             (the Sunday template carries an
 *                             Announcements moment), and previewing /
 *                             sending it live shows title + text.
 *
 * This module imports only the database layer so the filing paths can
 * be exercised end-to-end in the Node smoke harness.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';

/** Suggest a title from the text itself: its first non-empty line. */
export function suggestIntakeTitle(text, fallback = 'Untitled') {
  const first = String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!first) return fallback;
  return first.length > 80 ? `${first.slice(0, 77)}…` : first;
}

/** Split text into presentation sections on blank lines. */
export function splitIntakeSections(text) {
  const blocks = String(text || '')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
  const usable = blocks.length > 0 ? blocks : [String(text || '').trim()].filter(Boolean);
  return usable.map((lyrics, idx) => ({
    id: `sec_${Date.now()}_${idx + 1}`,
    name: idx === 0 ? 'Verse 1' : `Verse ${idx + 1}`,
    type: 'verse',
    lyrics
  }));
}

function cleanTitle(title, text, fallback) {
  const t = String(title || '').trim();
  return t || suggestIntakeTitle(text, fallback);
}


let intakeIdCounter = 0;
/** Unique-enough record id: Date.now() alone collided when two filings
 * landed in the same millisecond, silently overwriting the first
 * (audit 2026-12-04). */
function intakeId(prefix) {
  intakeIdCounter = (intakeIdCounter + 1) % 100000;
  return `${prefix}_${Date.now()}_${intakeIdCounter}_${Math.random().toString(36).slice(2, 6)}`;
}

export class IntakeFiler {
  /** File the text as a new, sectioned song in the Songs library. */
  static async fileAsSong({ title, text }) {
    const finalTitle = cleanTitle(title, text, 'Untitled Song');
    const song = {
      id: intakeId('song'),
      title: finalTitle,
      artist: 'Church Worship Team',
      key: 'C',
      tempo: '70 BPM',
      tags: ['Worship'],
      sections: splitIntakeSections(text)
    };
    await db.set(TABLE_NAMES.SONGS, song);
    return song;
  }

  /** File the text as a lyrics entry (one whole Lyrics block) in the library. */
  static async fileAsLyrics({ title, text }) {
    const finalTitle = cleanTitle(title, text, 'Untitled Lyrics');
    const entry = {
      id: intakeId('song'),
      title: finalTitle,
      artist: 'Church Worship Team',
      key: 'C',
      tempo: '70 BPM',
      tags: ['Lyrics'],
      sections: [{ id: intakeId('sec'), name: 'Lyrics', type: 'verse', lyrics: String(text || '').trim() }]
    };
    await db.set(TABLE_NAMES.SONGS, entry);
    return entry;
  }

  /** File the text as an announcement moment on the service timeline. */
  static async fileAsAnnouncement({ title, text }) {
    const finalTitle = cleanTitle(title, text, 'Announcement');
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const item = {
      id: intakeId('item'),
      title: finalTitle,
      time,
      type: 'Service moment',
      duration: '5m',
      notes: String(text || '').trim(),
      status: 'Ready'
    };
    await db.set(TABLE_NAMES.SERVICE_ITEMS, item);
    return item;
  }
}

/**
 * SCRINUS Church Brain & Sermon Archive Search
 * Searches the church's OWN archived sermons — records stored in the local
 * SERMONS table (title, preacher, date, series, scriptures, topics, summary,
 * notes, transcript excerpt).
 *
 * Production rule (2026-12-04): the archive starts EMPTY and contains only
 * sermons the church itself saved. There are no pre-loaded "historical"
 * sermons and no canned answers — a query with no matches says so plainly.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';

export class ChurchBrain {
  static archive = [];
  static loaded = false;

  /** Load (once) the church's archived sermons from local storage. */
  static async loadArchive() {
    try {
      const rows = await db.getAll(TABLE_NAMES.SERMONS);
      this.archive = Array.isArray(rows) ? rows : [];
    } catch (e) {
      this.archive = [];
    }
    this.loaded = true;
    return this.archive;
  }

  static getArchive() {
    return this.archive;
  }

  /**
   * Keyword search across the archived sermons.
   * @param {string} query
   * @returns {Object} { answer, citations, matchingSermons }
   */
  static query(query) {
    const sermons = this.archive;
    if (!query || !query.trim()) {
      return { answer: null, citations: [], matchingSermons: sermons };
    }

    if (sermons.length === 0) {
      return {
        answer: 'The sermon archive is empty — no sermons have been saved yet, so there is nothing to search. Sermons saved to the archive will be searchable here.',
        citations: [],
        matchingSermons: []
      };
    }

    const q = query.toLowerCase().trim();
    const includes = (value) => typeof value === 'string' && value.toLowerCase().includes(q);

    const matchingSermons = sermons.filter((s) => {
      return (
        includes(s.title) ||
        includes(s.summary) ||
        includes(s.oneLiner) ||
        includes(s.transcriptExcerpt) ||
        (Array.isArray(s.topics) && s.topics.some((t) => includes(t))) ||
        (Array.isArray(s.scriptures) && s.scriptures.some((ref) => includes(ref))) ||
        (Array.isArray(s.notes) && s.notes.some((n) => includes(n.content)))
      );
    });

    if (matchingSermons.length === 0) {
      return {
        answer: `No archived sermons matched "${query}". Try a scripture reference, a topic, or a word from the sermon title.`,
        citations: [],
        matchingSermons: []
      };
    }

    const top = matchingSermons[0];
    return {
      answer: `Found ${matchingSermons.length} archived sermon${matchingSermons.length > 1 ? 's' : ''} matching "${query}". The closest match is "${top.title}"${top.date ? ` (${top.date})` : ''}. ${top.summary || top.oneLiner || ''}`,
      citations: matchingSermons.map((s) => ({
        sermonId: s.id,
        title: s.title,
        date: s.date || '',
        ref: Array.isArray(s.scriptures) ? s.scriptures.join(', ') : ''
      })),
      matchingSermons
    };
  }
}

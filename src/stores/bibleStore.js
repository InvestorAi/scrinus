/**
 * SCRINUS Bible Store
 * Instant Bible search, translation comparison, and local manual scripture queue.
 */

import { db } from '../database/db.js';
import { TABLE_NAMES } from '../database/schema.js';
import { liveStore } from './liveStore.js';
import { eventBus } from '../core/eventBus.js';
import { AuditLogger } from '../core/auditLogger.js';
import { BIBLE_BOOKS } from '../features/bible/scriptureEngine.js';

class BibleStore {
  constructor() {
    this.currentTranslation = 'WEB';
    this.selectedBook = 'Romans';
    this.selectedChapter = 8;
    this.selectedVerse = 28;
    this.searchQuery = '';
    this.searchResults = [];
    // The broadcast queue starts EMPTY. It previously carried five
    // hard-coded demo verses (Romans 8:28, Psalm 23:1, John 3:16,
    // Hebrews 11:1, Philippians 4:13) that reappeared on every load and
    // that the owner did not stage — removed 2026-12-04. The queue is
    // in-memory only (never persisted), so no user content can be lost:
    // anything an operator stages is added by addToQueue at runtime.
    this.localQueue = [];
    this.favorites = ['Romans 8:28', 'Psalm 23:1', 'John 3:16', 'Hebrews 11:1'];
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.listeners.forEach((listener) => listener(this.getState()));
    eventBus.emit('bible:changed', this.getState());
  }

  getState() {
    return {
      currentTranslation: this.currentTranslation,
      selectedBook: this.selectedBook,
      selectedChapter: this.selectedChapter,
      selectedVerse: this.selectedVerse,
      searchQuery: this.searchQuery,
      searchResults: this.searchResults,
      localQueue: this.localQueue,
      favorites: this.favorites
    };
  }

  async search(query) {
    this.searchQuery = query.trim();
    if (!this.searchQuery) {
      this.searchResults = [];
      this.notify();
      return [];
    }

    const lower = this.searchQuery.toLowerCase();
    const allVerses = await db.getAll(TABLE_NAMES.BIBLE_VERSES);
    const custom = await db.getAll(TABLE_NAMES.CUSTOM_SCRIPTURES);

    // Canonical result order (book → chapter → verse), independent of the
    // order rows happen to sit in the store — synced rows arrive in
    // arbitrary order and previously interleaved into the results
    // (audit 2026-12-04).
    const bookOrder = new Map(BIBLE_BOOKS.map((b, i) => [String(b).toLowerCase(), i]));
    allVerses.sort((a, b) => {
      const ba = bookOrder.get(String(a.book || '').toLowerCase());
      const bb = bookOrder.get(String(b.book || '').toLowerCase());
      if (ba !== bb) return (ba ?? 999) - (bb ?? 999);
      if ((a.chapter || 0) !== (b.chapter || 0)) return (a.chapter || 0) - (b.chapter || 0);
      return (a.verse || 0) - (b.verse || 0);
    });

    const matches = [];

    // Search standard verses (fields guarded: a synced/legacy row missing
    // any of them previously crashed the whole search — audit 2026-12-04)
    for (const v of allVerses) {
      if (
        String(v.reference || '').toLowerCase().includes(lower) ||
        String(v.text || '').toLowerCase().includes(lower) ||
        String(v.book || '').toLowerCase().includes(lower)
      ) {
        matches.push({
          id: v.id,
          reference: v.reference,
          translation: v.translation || 'WEB',
          text: v.text,
          isCustom: false
        });
      }
    }

    // Search custom scriptures
    for (const c of custom) {
      if (
        String(c.reference || '').toLowerCase().includes(lower) ||
        String(c.text || '').toLowerCase().includes(lower) ||
        (c.tags && c.tags.some((t) => String(t || '').toLowerCase().includes(lower)))
      ) {
        matches.push({
          id: c.id,
          reference: c.reference,
          translation: c.translation,
          text: c.text,
          notes: c.notes,
          isCustom: true
        });
      }
    }

    this.searchResults = matches;
    this.notify();
    return matches;
  }

  previewVerse(verseItem) {
    liveStore.setPreview({
      type: 'scripture',
      title: `${verseItem.reference} (${verseItem.translation})`,
      reference: verseItem.reference,
      text: verseItem.text,
      subtitle: `${verseItem.translation} · Scripture`,
      speakerNotes: verseItem.notes || `Reference: ${verseItem.reference}`
    }, 'Bible Engine');
  }

  sendVerseLive(verseItem) {
    liveStore.goLive({
      type: 'scripture',
      title: `${verseItem.reference} (${verseItem.translation})`,
      reference: verseItem.reference,
      text: verseItem.text,
      subtitle: `${verseItem.translation} · Scripture`,
      speakerNotes: verseItem.notes || `Reference: ${verseItem.reference}`
    }, 'Bible Engine');
  }

  addToQueue(verseItem) {
    const exists = this.localQueue.find((q) => q.reference === verseItem.reference && q.translation === verseItem.translation);
    if (!exists) {
      this.localQueue.push({
        id: 'q_' + Date.now(),
        reference: verseItem.reference,
        translation: verseItem.translation || 'WEB',
        text: verseItem.text,
        notes: verseItem.notes
      });
      eventBus.emit('toast:notify', {
        type: 'info',
        title: 'Added to Scripture Queue',
        message: `${verseItem.reference} is ready in the local queue.`
      });
      AuditLogger.log({
        action: 'SCRIPTURE_QUEUED',
        resource: verseItem.reference
      });
      this.notify();
    }
  }

  removeFromQueue(index) {
    this.localQueue.splice(index, 1);
    this.notify();
  }

  /**
   * Replace the whole queue with a saved service set's items (fresh queue
   * ids — the set's stored copies stay untouched in the templates table).
   */
  replaceQueue(items) {
    this.localQueue = (items || []).map((item, i) => ({
      id: 'q_' + Date.now() + '_' + i,
      reference: item.reference,
      translation: item.translation || 'WEB',
      text: item.text,
      notes: item.notes
    }));
    this.notify();
  }

  reorderQueue(fromIndex, toIndex) {
    const [moved] = this.localQueue.splice(fromIndex, 1);
    this.localQueue.splice(toIndex, 0, moved);
    this.notify();
  }
}

export const bibleStore = new BibleStore();


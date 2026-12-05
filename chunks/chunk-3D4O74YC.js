import {
  LEGACY_SEED_VERSE_IDS,
  db
} from "./chunk-B6N4K7NU.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/bible/bibleData.js
var BUNDLED_TRANSLATIONS = ["WEB", "KJV"];
var DEFAULT_TRANSLATION = "WEB";
var SEED_MARKER_KEY = "scrinus.bible.fullSeed.v1";
var DATA_VERSION = "full-1";
function isBundledTranslation(t) {
  return BUNDLED_TRANSLATIONS.includes(t);
}
var BibleDataStore = class {
  constructor() {
    this.data = /* @__PURE__ */ new Map();
    this.loadPromise = null;
    this.loaded = false;
    this.seedPromise = null;
    this.listeners = /* @__PURE__ */ new Set();
  }
  /** Subscribe to the one-time "full Bible ready" moment. Returns unsubscribe. */
  onReady(fn) {
    if (this.loaded) {
      try {
        fn();
      } catch (_) {
      }
      return () => {
      };
    }
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  isLoaded() {
    return this.loaded;
  }
  /**
   * Fetch both translation assets (idempotent). Resolves true when the
   * full text is in memory; false when the assets could not be fetched
   * (e.g. opened from a context without the assets) — callers keep
   * showing their honest "not loaded" state in that case.
   */
  ensureLoaded() {
    if (this.loaded) return Promise.resolve(true);
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = (async () => {
      try {
        for (const t of BUNDLED_TRANSLATIONS) {
          const res = await fetch(`/assets/bible/${t.toLowerCase()}.json`, { cache: "force-cache" });
          if (!res.ok) throw new Error(`Bible asset ${t} HTTP ${res.status}`);
          const json = await res.json();
          const books = json.books.map((b) => ({ name: b.b, chapters: b.c }));
          const byName = new Map(books.map((b) => [b.name.toLowerCase(), b]));
          this.data.set(t, { books, byName });
        }
        this.loaded = true;
        for (const fn of [...this.listeners]) {
          try {
            fn();
          } catch (_) {
          }
        }
        this.listeners.clear();
        this.seedDatabase().catch(() => {
        });
        return true;
      } catch (e) {
        console.warn("[BibleData] Full Bible assets unavailable:", e && e.message);
        this.loadPromise = null;
        return false;
      }
    })();
    return this.loadPromise;
  }
  _book(translation, book) {
    const pack = this.data.get(translation);
    if (!pack || !book) return null;
    return pack.byName.get(String(book).toLowerCase()) || null;
  }
  bookNames() {
    const pack = this.data.get(DEFAULT_TRANSLATION);
    return pack ? pack.books.map((b) => b.name) : [];
  }
  /** Exact verse text, or null. No cross-translation substitution, ever. */
  getVerse(book, chapter, verse, translation = DEFAULT_TRANSLATION) {
    if (!isBundledTranslation(translation)) return null;
    const b = this._book(translation, book);
    if (!b) return null;
    const ch = b.chapters[parseInt(chapter, 10) - 1];
    if (!ch) return null;
    const text = ch[parseInt(verse, 10) - 1];
    return typeof text === "string" && text.length > 0 ? text : null;
  }
  /** [{ num, text, red: false }] for a whole chapter, or []. */
  getChapter(book, chapter, translation = DEFAULT_TRANSLATION) {
    if (!isBundledTranslation(translation)) return [];
    const b = this._book(translation, book);
    if (!b) return [];
    const ch = b.chapters[parseInt(chapter, 10) - 1];
    if (!ch) return [];
    return ch.map((text, i) => ({ num: i + 1, text, red: false }));
  }
  /** Real verse count of a chapter (0 when the chapter does not exist). */
  getChapterVerseCount(book, chapter) {
    const b = this._book(DEFAULT_TRANSLATION, book);
    if (!b) return 0;
    const ch = b.chapters[parseInt(chapter, 10) - 1];
    return ch ? ch.length : 0;
  }
  getBookChapterCount(book) {
    const b = this._book(DEFAULT_TRANSLATION, book);
    return b ? b.chapters.length : 0;
  }
  /** Totals for honest "what is bundled" reporting. */
  stats() {
    const out = {};
    for (const t of BUNDLED_TRANSLATIONS) {
      const pack = this.data.get(t);
      if (!pack) continue;
      let chapters = 0;
      let verses = 0;
      for (const b of pack.books) {
        chapters += b.chapters.length;
        for (const c of b.chapters) verses += c.length;
      }
      out[t] = { books: pack.books.length, chapters, verses };
    }
    return out;
  }
  /**
   * Full-text keyword search over the real Bible text.
   * Returns [{ reference, book, chapter, verse, translation, text }].
   */
  search(query, translation = DEFAULT_TRANSLATION, limit = 24) {
    if (!isBundledTranslation(translation) || !query) return [];
    const pack = this.data.get(translation);
    if (!pack) return [];
    const q = String(query).toLowerCase().trim();
    if (q.length < 2) return [];
    const results = [];
    for (const b of pack.books) {
      for (let ci = 0; ci < b.chapters.length; ci++) {
        const chapter = b.chapters[ci];
        for (let vi = 0; vi < chapter.length; vi++) {
          if (chapter[vi].toLowerCase().includes(q)) {
            results.push({
              reference: `${b.name} ${ci + 1}:${vi + 1}`,
              book: b.name,
              chapter: ci + 1,
              verse: vi + 1,
              translation,
              text: chapter[vi]
            });
            if (results.length >= limit) return results;
          }
        }
      }
    }
    return results;
  }
  /**
   * Seed the full text into IndexedDB's bible_verses table (one bulk
   * transaction), replacing the retired 33-record subset seed. Gated by
   * a localStorage marker so it runs once per data version; user content
   * (custom scriptures live in their own table) is never touched.
   */
  seedDatabase() {
    if (this.seedPromise) return this.seedPromise;
    this.seedPromise = (async () => {
      try {
        if (!this.loaded) return false;
        if (typeof localStorage !== "undefined" && localStorage.getItem(SEED_MARKER_KEY) === DATA_VERSION) {
          return true;
        }
        if (db && typeof db.init === "function") {
          try {
            await db.init();
          } catch (_) {
          }
        }
        if (!db || !db.db) {
          this.seedPromise = null;
          return false;
        }
        const startedAt = Date.now();
        await new Promise((resolve, reject) => {
          const tx = db.db.transaction(TABLE_NAMES.BIBLE_VERSES, "readwrite");
          const store = tx.objectStore(TABLE_NAMES.BIBLE_VERSES);
          for (const id of LEGACY_SEED_VERSE_IDS) store.delete(id);
          for (const t of BUNDLED_TRANSLATIONS) {
            const pack = this.data.get(t);
            pack.books.forEach((b, bi) => {
              b.chapters.forEach((chapter, ci) => {
                chapter.forEach((text, vi) => {
                  store.put({
                    id: `bv_${t.toLowerCase()}_${bi + 1}_${ci + 1}_${vi + 1}`,
                    translationId: t.toLowerCase(),
                    book: b.name,
                    chapter: ci + 1,
                    verse: vi + 1,
                    text,
                    isRedLetter: false
                  });
                });
              });
            });
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(SEED_MARKER_KEY, DATA_VERSION);
        }
        console.log(`[BibleData] Full Bible seeded into IndexedDB in ${Date.now() - startedAt}ms.`);
        return true;
      } catch (e) {
        console.warn("[BibleData] IndexedDB seeding failed:", e && e.message);
        this.seedPromise = null;
        return false;
      }
    })();
    return this.seedPromise;
  }
};
var BibleData = new BibleDataStore();

export {
  BUNDLED_TRANSLATIONS,
  DEFAULT_TRANSLATION,
  isBundledTranslation,
  BibleData
};

/**
 * SCRINUS Local In-Memory Bible Multi-Index & Quotation Engine
 * Ultra-low-latency in-memory Bible corpus with O(1) reference hashing,
 * sliding 3-gram quotation inverted index, and predictive neighbor pre-caching.
 * Zero disk I/O, zero network calls, sub-millisecond execution.
 */

import { BOOK_ALIASES, BOOK_CHAPTER_COUNTS } from '../bible/scriptureEngine.js';
import { BibleData } from '../bible/bibleData.js';

// Pre-seeded core biblical canonical corpus for instant local memory resolution
const BASE_CANONICAL_VERSES = [
  {
    book: 'Romans',
    chapter: 8,
    verse: 27,
    reference: 'Romans 8:27',
    translation: 'WEB',
    text: 'He who searches the hearts knows what the mind of the Spirit is, because he makes intercession for the saints according to God.'
  },
  {
    book: 'Romans',
    chapter: 8,
    verse: 28,
    reference: 'Romans 8:28',
    translation: 'WEB',
    text: 'We know that all things work together for good for those who love God, to those who are called according to his purpose.'
  },
  {
    book: 'Romans',
    chapter: 8,
    verse: 29,
    reference: 'Romans 8:29',
    translation: 'WEB',
    text: 'For whom he foreknew, he also predestined to be conformed to the image of his Son, that he might be the firstborn among many brothers.'
  },
  {
    book: 'Romans',
    chapter: 8,
    verse: 30,
    reference: 'Romans 8:30',
    translation: 'WEB',
    text: 'Whom he predestined, those he also called. Whom he called, those he also justified. Whom he justified, those he also glorified.'
  },
  {
    book: 'Romans',
    chapter: 8,
    verse: 31,
    reference: 'Romans 8:31',
    translation: 'WEB',
    text: 'What then shall we say about these things? If God is for us, who can be against us?'
  },
  {
    book: 'Psalms',
    chapter: 23,
    verse: 1,
    reference: 'Psalms 23:1',
    translation: 'WEB',
    text: 'The Lord is my shepherd; I shall lack nothing.'
  },
  {
    book: 'Psalms',
    chapter: 23,
    verse: 2,
    reference: 'Psalms 23:2',
    translation: 'WEB',
    text: 'He makes me lie down in green pastures. He leads me beside still waters.'
  },
  {
    book: 'Psalms',
    chapter: 23,
    verse: 3,
    reference: 'Psalms 23:3',
    translation: 'WEB',
    text: 'He restores my soul. He guides me in the paths of righteousness for his name’s sake.'
  },
  {
    book: 'Psalms',
    chapter: 23,
    verse: 4,
    reference: 'Psalms 23:4',
    translation: 'WEB',
    text: 'Even though I walk through the valley of the shadow of death, I will fear no evil, for you are with me. Your rod and your staff, they comfort me.'
  },
  {
    book: 'Psalms',
    chapter: 23,
    verse: 5,
    reference: 'Psalms 23:5',
    translation: 'WEB',
    text: 'You prepare a table before me in the presence of my enemies. You anoint my head with oil. My cup runs over.'
  },
  {
    book: 'Psalms',
    chapter: 23,
    verse: 6,
    reference: 'Psalms 23:6',
    translation: 'WEB',
    text: 'Surely goodness and loving kindness will follow me all the days of my life, and I will dwell in the Lord’s house forever.'
  },
  {
    book: 'John',
    chapter: 3,
    verse: 16,
    reference: 'John 3:16',
    translation: 'WEB',
    text: 'For God so loved the world, that he gave his one and only Son, that whoever believes in him should not perish, but have eternal life.'
  },
  {
    book: 'John',
    chapter: 3,
    verse: 17,
    reference: 'John 3:17',
    translation: 'WEB',
    text: 'For God didn’t send his Son into the world to judge the world, but that the world should be saved through him.'
  },
  {
    book: 'John',
    chapter: 14,
    verse: 6,
    reference: 'John 14:6',
    translation: 'WEB',
    text: 'Jesus said to him, "I am the way, the truth, and the life. No one comes to the Father, except through me."'
  },
  {
    book: 'Hebrews',
    chapter: 11,
    verse: 1,
    reference: 'Hebrews 11:1',
    translation: 'WEB',
    text: 'Now faith is the assurance of things hoped for, proof of things not seen.'
  },
  {
    book: '2 Corinthians',
    chapter: 5,
    verse: 7,
    reference: '2 Corinthians 5:7',
    translation: 'WEB',
    text: 'For we walk by faith, not by sight.'
  },
  {
    book: 'Philippians',
    chapter: 4,
    verse: 13,
    reference: 'Philippians 4:13',
    translation: 'WEB',
    text: 'I can do all things through Christ, who strengthens me.'
  },
  {
    book: 'Deuteronomy',
    chapter: 8,
    verse: 18,
    reference: 'Deuteronomy 8:18',
    translation: 'KJV',
    text: 'But thou shalt remember the LORD thy God: for it is he that giveth thee power to get wealth, that he may establish his covenant which he sware unto thy fathers, as it is this day.'
  },
  {
    book: 'Judges',
    chapter: 3,
    verse: 1,
    reference: 'Judges 3:1',
    translation: 'KJV',
    text: 'Now these are the nations which the LORD left, to prove Israel by them, even as many of Israel as had not known all the wars of Canaan;'
  },
  {
    book: 'Judges',
    chapter: 3,
    verse: 2,
    reference: 'Judges 3:2',
    translation: 'KJV',
    text: 'Only that the generations of the children of Israel might know, to teach them war, at the least such as before knew nothing thereof.'
  },
  {
    book: 'Proverbs',
    chapter: 24,
    verse: 6,
    reference: 'Proverbs 24:6',
    translation: 'KJV',
    text: 'For by wise counsel thou shalt make thy war: and in multitude of counsellors there is safety.'
  },
  {
    book: '1 Corinthians',
    chapter: 13,
    verse: 4,
    reference: '1 Corinthians 13:4',
    translation: 'WEB',
    text: 'Love is patient and is kind. Love doesn’t envy. Love doesn’t brag, is not proud,'
  },
  {
    book: '1 Corinthians',
    chapter: 13,
    verse: 13,
    reference: '1 Corinthians 13:13',
    translation: 'WEB',
    text: 'But now faith, hope, and love remain—these three. The greatest of these is love.'
  },
  {
    book: 'Matthew',
    chapter: 6,
    verse: 33,
    reference: 'Matthew 6:33',
    translation: 'WEB',
    text: 'But seek first God’s Kingdom, and his righteousness; and all these things will be given to you as well.'
  },
  {
    book: 'Jeremiah',
    chapter: 29,
    verse: 11,
    reference: 'Jeremiah 29:11',
    translation: 'WEB',
    text: 'For I know the thoughts that I think toward you, says Yahweh, thoughts of peace, and not of evil, to give you hope and a future.'
  }
];

export class LocalBibleIndex {
  constructor() {
    // 1. O(1) Canonical reference map: "romans 8:28" -> verse object
    this.refMap = new Map();

    // 2. O(1) Chapter verses map: "romans:8" -> Array of verse objects
    this.chapterMap = new Map();

    // 3. Exact normalized quotation map: "the lord is my shepherd i shall not want" -> verse object
    this.quotationMap = new Map();

    // 4. Inverted 3-gram index for sub-5ms phrase matching
    this.nGramIndex = new Map();

    // 5. Hot predictive pre-cache: reference -> verse object
    this.predictiveCache = new Map();

    // 6. Recent lookup cache (LRU)
    this.recentCache = new Map();
    this.maxRecentCache = 50;

    // 7. Full-Bible quotation structures (2026-12-06): every verse's
    // word lists (WEB + KJV) plus an inverted index over DISTINCTIVE
    // words only, so read-aloud quotation matching covers the whole
    // Bible — under a stricter bar than the curated fast path (see
    // matchFullBibleQuotation). Built by indexFullBible().
    this.fullQuoteVerses = [];
    this.fullQuoteWordIndex = new Map();
    this._fullQuoteBuilt = false;

    this.init();
  }

  static normalizeText(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[^\w\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  static normalizeRefKey(book, chapter, verse) {
    const canonicalBook = BOOK_ALIASES[book.toLowerCase()] || book;
    const b = canonicalBook.toLowerCase().replace(/\s+/g, '');
    return `${b} ${chapter}:${verse}`.toLowerCase();
  }

  init() {
    // 1. Index the curated base corpus WITH quotation indexing — the
    // quotation matcher (exact fragments + 3-grams) is deliberately
    // scoped to these distinctive verses; indexing all 31k verses'
    // fragments would drown it in false positives.
    for (const v of BASE_CANONICAL_VERSES) {
      this.indexVerse(v, true);
    }

    // 2. Index the FULL bundled Bible (reference + chapter maps only)
    // as soon as its data assets have loaded.
    if (BibleData.isLoaded()) {
      this.indexFullBible();
    } else {
      BibleData.onReady(() => this.indexFullBible());
      BibleData.ensureLoaded();
    }
  }

  /**
   * Index every verse of the full bundled Bible for O(1) reference
   * lookup. The primary record text is WEB (the detector's default);
   * both bundled translations ride along on the record so lookupVerse
   * can honour a KJV request with real KJV text. Idempotent.
   */
  indexFullBible() {
    if (this._fullBibleIndexed || !BibleData.isLoaded()) return;
    this._fullBibleIndexed = true;
    for (const bookName of BibleData.bookNames()) {
      const chapterCount = BibleData.getBookChapterCount(bookName);
      for (let ch = 1; ch <= chapterCount; ch++) {
        const webChapter = BibleData.getChapter(bookName, ch, 'WEB');
        const kjvChapter = BibleData.getChapter(bookName, ch, 'KJV');
        for (const v of webChapter) {
          if (!v.text) continue;
          const kjvText = kjvChapter[v.num - 1] ? kjvChapter[v.num - 1].text : '';
          const record = this.indexVerse({
            book: bookName,
            chapter: ch,
            verse: v.num,
            reference: `${bookName} ${ch}:${v.num}`,
            translation: 'WEB',
            text: v.text,
            translations: { WEB: v.text, KJV: kjvText }
          }, false);
          // Feed the full-Bible quotation structures with BOTH
          // translations' word lists — a verse may be read aloud from
          // either wording.
          this.fullQuoteVerses.push({
            record,
            web: LocalBibleIndex.normalizeText(v.text).split(' ').filter(Boolean),
            kjv: LocalBibleIndex.normalizeText(kjvText).split(' ').filter(Boolean)
          });
        }
      }
    }
    this.buildFullQuoteIndex();
  }

  /**
   * Build the distinctive-word inverted index for full-Bible quotation
   * matching. Function words are never keys (they nominate nothing),
   * and any word appearing in more than FULL_QUOTE_MAX_DF verses is
   * too common to nominate candidates. Keys are the vocabulary (~12k
   * words); values are verse positions in fullQuoteVerses.
   */
  buildFullQuoteIndex() {
    if (this._fullQuoteBuilt) return;
    this._fullQuoteBuilt = true;
    const STOP = new Set(('the and of to a an in is it for that he she they we you i his her their our your my him them us was were are be been will shall with by from on at as but not so if then than when who whom which what all into upon out over under before after against among through unto ye thou thee thy thine hath doth saith said says').split(' '));
    const MAX_DF = 300;
    const df = new Map();
    for (const entry of this.fullQuoteVerses) {
      const distinct = new Set([...entry.web, ...entry.kjv]);
      for (const w of distinct) {
        if (STOP.has(w)) continue;
        df.set(w, (df.get(w) || 0) + 1);
      }
    }
    this.fullQuoteVerses.forEach((entry, idx) => {
      const distinct = new Set([...entry.web, ...entry.kjv]);
      for (const w of distinct) {
        if (STOP.has(w)) continue;
        if ((df.get(w) || 0) > MAX_DF) continue;
        if (!this.fullQuoteWordIndex.has(w)) this.fullQuoteWordIndex.set(w, []);
        this.fullQuoteWordIndex.get(w).push(idx);
      }
    });
  }

  indexVerse(verseObj, indexQuotations = true) {
    const book = BOOK_ALIASES[verseObj.book.toLowerCase()] || verseObj.book;
    const chapter = parseInt(verseObj.chapter, 10);
    const verse = parseInt(verseObj.verse, 10);
    const ref = `${book} ${chapter}:${verse}`;

    const record = {
      ...verseObj,
      book,
      chapter,
      verse,
      reference: ref,
      translation: verseObj.translation || 'WEB'
    };

    // Index by primary key and canonical variations
    const key1 = `${book.toLowerCase()} ${chapter}:${verse}`;
    const key2 = `${book.toLowerCase().replace(/\s+/g, '')} ${chapter}:${verse}`;
    this.refMap.set(key1, record);
    this.refMap.set(key2, record);

    // Also support "psalm" for "psalms"
    if (book.toLowerCase() === 'psalms') {
      this.refMap.set(`psalm ${chapter}:${verse}`, record);
    }

    // Chapter map
    const chapKey = `${book.toLowerCase()}:${chapter}`;
    if (!this.chapterMap.has(chapKey)) {
      this.chapterMap.set(chapKey, []);
    }
    const chapList = this.chapterMap.get(chapKey);
    if (!chapList.some((v) => v.verse === verse)) {
      chapList.push(record);
      chapList.sort((a, b) => a.verse - b.verse);
    }

    // Quotation exact map (curated corpus only — see init())
    const normText = indexQuotations ? LocalBibleIndex.normalizeText(record.text) : '';
    if (normText) {
      this.quotationMap.set(normText, record);

      // Also map common biblical quotation fragments (e.g., first 6 words)
      const words = normText.split(' ');
      if (words.length >= 4) {
        const frag4 = words.slice(0, 4).join(' ');
        const frag6 = words.slice(0, 6).join(' ');
        this.quotationMap.set(frag4, record);
        this.quotationMap.set(frag6, record);
      }

      // Populate 3-gram index for fast quotation lookup
      for (let i = 0; i <= words.length - 3; i++) {
        const trigram = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
        if (!this.nGramIndex.has(trigram)) {
          this.nGramIndex.set(trigram, []);
        }
        const matches = this.nGramIndex.get(trigram);
        if (!matches.some((m) => m.reference === record.reference)) {
          matches.push({ reference: record.reference, verse: record });
        }
      }
    }

    return record;
  }

  /**
   * O(1) Instant memory lookup by reference string
   * @param {string} book
   * @param {number} chapter
   * @param {number} verse
   * @param {string} translation
   * @returns {Object|null}
   */
  lookupVerse(book, chapter, verse, translation = 'WEB') {
    if (!book || !chapter || !verse) return null;

    const canonicalBook = BOOK_ALIASES[book.toLowerCase()] || book;
    const key = `${canonicalBook.toLowerCase()} ${chapter}:${verse}`;

    // Honour the requested translation when the record carries it: the
    // parameter was previously ignored entirely (audit 2026-12-04).
    const present = (rec) => {
      if (rec && rec.translations && translation && rec.translations[translation] && rec.translation !== translation) {
        return { ...rec, text: rec.translations[translation], translation };
      }
      return rec;
    };

    // 1. Hot predictive cache check
    if (this.predictiveCache.has(key)) {
      const cached = this.predictiveCache.get(key);
      this.recordHit(key, cached);
      return present(cached);
    }

    // 2. Primary in-memory index
    let hit = this.refMap.get(key);
    if (!hit && canonicalBook.toLowerCase() === 'psalms') {
      hit = this.refMap.get(`psalm ${chapter}:${verse}`);
    }

    if (hit) {
      // Pre-cache neighboring verses (verse - 1 and verse + 1)
      this.preCacheNeighbors(canonicalBook, chapter, verse);
      this.recordHit(key, hit);
      return present(hit);
    }

    // 3. Not in the index: return null. SCRINUS never synthesizes
    // scripture text — a missing verse stays missing, honestly.
    return null;
  }

  /**
   * Pre-stages neighboring verses (verse-1 and verse+1) into the hot predictive cache
   * so requests for "the next verse" or "the previous verse" execute in < 0.5ms.
   */
  preCacheNeighbors(book, chapter, verse) {
    const ch = parseInt(chapter, 10);
    const v = parseInt(verse, 10);
    // Real bound from the bundled text once loaded; the old fixed 35/30
    // heuristic pre-cached verses that do not exist in short chapters.
    const realCount = BibleData.isLoaded() ? BibleData.getChapterVerseCount(book, ch) : 0;
    const maxVerses = realCount > 0 ? realCount : (BOOK_CHAPTER_COUNTS[book] ? 35 : 30);

    // Next verse (v + 1)
    if (v < maxVerses) {
      const nextKey = `${book.toLowerCase()} ${ch}:${v + 1}`;
      if (!this.predictiveCache.has(nextKey)) {
        const nextObj = this.refMap.get(nextKey);
        if (nextObj) this.predictiveCache.set(nextKey, nextObj);
      }
    }

    // Previous verse (v - 1)
    if (v > 1) {
      const prevKey = `${book.toLowerCase()} ${ch}:${v - 1}`;
      if (!this.predictiveCache.has(prevKey)) {
        const prevObj = this.refMap.get(prevKey);
        if (prevObj) this.predictiveCache.set(prevKey, prevObj);
      }
    }
  }

  /**
   * Fast quotation matcher using exact normalized fragments & 3-gram index.
   * Target latency: < 5ms.
   * @param {string} text
   * @returns {{verse: Object, confidence: number, matchedSnippet: string, method: string}|null}
   */
  matchQuotation(text) {
    if (!text || text.length < 8) return null;
    const norm = LocalBibleIndex.normalizeText(text);
    if (!norm) return null;

    // 1. Direct whole-phrase or fragment match
    for (const [quotation, verseObj] of this.quotationMap.entries()) {
      if (norm.includes(quotation) || quotation.includes(norm)) {
        return {
          verse: verseObj,
          confidence: 0.985,
          matchedSnippet: quotation,
          method: 'QUOTATION_EXACT'
        };
      }
    }

    // 2. Sliding 3-gram matching
    const words = norm.split(' ');
    if (words.length >= 3) {
      const matchScores = new Map(); // reference -> count
      let totalTrigrams = 0;

      for (let i = 0; i <= words.length - 3; i++) {
        const trigram = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
        totalTrigrams++;
        const hits = this.nGramIndex.get(trigram);
        if (hits) {
          for (const hit of hits) {
            matchScores.set(hit.reference, (matchScores.get(hit.reference) || 0) + 1);
          }
        }
      }

      let bestRef = null;
      let highestCount = 0;
      for (const [ref, count] of matchScores.entries()) {
        if (count > highestCount) {
          highestCount = count;
          bestRef = ref;
        }
      }

      if (bestRef && highestCount >= 2) {
        const ratio = highestCount / Math.max(1, totalTrigrams);
        const confidence = Math.min(0.99, 0.85 + ratio * 0.15);
        const verse = this.refMap.get(bestRef.toLowerCase());
        if (verse) {
          return {
            verse,
            confidence,
            matchedSnippet: `${highestCount} trigram overlaps`,
            method: 'QUOTATION_NGRAM'
          };
        }
      }
    }

    // 3. Full-Bible quotation matching — the stricter second net.
    return this.matchFullBibleQuotation(norm);
  }

  /**
   * Read-aloud quotation matching over the WHOLE bundled Bible
   * (2026-12-06). The curated stages above only know ~27 verses; a
   * pastor reading any other verse aloud (Psalm 114:4 was the live
   * miss) matched nothing. This stage nominates candidate verses via
   * the segment's distinctive words, then scores word overlap against
   * both bundled translations. The bar is deliberately STRICTER than
   * the curated path: at least 8 overlapping words, covering ≥70% of
   * the verse and ≥45% of the spoken segment, with a single clear
   * winner (the runner-up must trail by 3+ words or fail the bar) —
   * ordinary sermon sentences share too few distinctive words to ever
   * clear it.
   * @param {string} norm Normalized segment text
   * @returns {{verse: Object, confidence: number, matchedSnippet: string, method: string}|null}
   */
  matchFullBibleQuotation(norm) {
    if (!this._fullQuoteBuilt || !norm) return null;
    const words = norm.split(' ').filter(Boolean);
    if (words.length < 6) return null;

    // Nominate candidates through distinctive words (each word once).
    const candidates = new Set();
    const seenWords = new Set();
    for (const w of words) {
      if (seenWords.has(w)) continue;
      seenWords.add(w);
      const postings = this.fullQuoteWordIndex.get(w);
      if (!postings) continue;
      for (const idx of postings) candidates.add(idx);
    }
    if (!candidates.size) return null;

    const segCounts = new Map();
    for (const w of words) segCounts.set(w, (segCounts.get(w) || 0) + 1);
    const overlapWith = (verseWords) => {
      const remaining = new Map(segCounts);
      let n = 0;
      for (const w of verseWords) {
        const c = remaining.get(w) || 0;
        if (c > 0) { n++; remaining.set(w, c - 1); }
      }
      return n;
    };

    let best = null;
    let second = null;
    for (const idx of candidates) {
      const entry = this.fullQuoteVerses[idx];
      for (const verseWords of [entry.web, entry.kjv]) {
        if (!verseWords.length) continue;
        const overlap = overlapWith(verseWords);
        if (overlap === 0) continue;
        const cand = {
          entry,
          overlap,
          cov: overlap / verseWords.length,
          segCov: overlap / words.length
        };
        if (!best || overlap > best.overlap) { second = best; best = cand; }
        else if (!second || overlap > second.overlap) { second = cand; }
      }
    }
    if (!best) return null;

    const MIN_OVERLAP = 8;
    const MIN_COV = 0.7;
    const MIN_SEG_COV = 0.45;
    if (best.overlap < MIN_OVERLAP || best.cov < MIN_COV || best.segCov < MIN_SEG_COV) return null;
    // Single clear winner required: a DIFFERENT verse that also clears
    // the bar must trail by at least 3 overlapping words.
    if (second && second.entry !== best.entry &&
        second.overlap >= MIN_OVERLAP && second.cov >= MIN_COV &&
        best.overlap - second.overlap < 3) {
      return null;
    }

    return {
      verse: best.entry.record,
      confidence: 0.97,
      matchedSnippet: `${best.overlap} word overlap (full-Bible quotation)`,
      method: 'QUOTATION_FULL'
    };
  }

  recordHit(key, item) {
    if (this.recentCache.size >= this.maxRecentCache) {
      const firstKey = this.recentCache.keys().next().value;
      this.recentCache.delete(firstKey);
    }
    this.recentCache.set(key, item);
  }

  clearPredictiveCache() {
    this.predictiveCache.clear();
  }
}

export const localBibleIndex = new LocalBibleIndex();


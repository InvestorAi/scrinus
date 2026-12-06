import {
  SermonIntelligence
} from "./chunk-4NW7CLKC.js";
import {
  aiStore,
  latencyTelemetry
} from "./chunk-3ZCJR45W.js";
import {
  recordDiagnostic
} from "./chunk-Z2HQC5F6.js";
import {
  AccountsClient,
  resolveAccountsBaseUrl
} from "./chunk-W2ZMQFCA.js";
import {
  DesktopBridge
} from "./chunk-7OCIHOHE.js";
import {
  BOOK_ALIASES,
  BOOK_CHAPTER_COUNTS
} from "./chunk-B2PPW4HR.js";
import {
  liveStore
} from "./chunk-U5ROA3TM.js";
import {
  appStore,
  eventBus
} from "./chunk-YVOVRRP2.js";
import {
  BibleData
} from "./chunk-WIR374XI.js";
import {
  db
} from "./chunk-W4JU6VT4.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/ai/localBibleIndex.js
var BASE_CANONICAL_VERSES = [
  {
    book: "Romans",
    chapter: 8,
    verse: 27,
    reference: "Romans 8:27",
    translation: "WEB",
    text: "He who searches the hearts knows what the mind of the Spirit is, because he makes intercession for the saints according to God."
  },
  {
    book: "Romans",
    chapter: 8,
    verse: 28,
    reference: "Romans 8:28",
    translation: "WEB",
    text: "We know that all things work together for good for those who love God, to those who are called according to his purpose."
  },
  {
    book: "Romans",
    chapter: 8,
    verse: 29,
    reference: "Romans 8:29",
    translation: "WEB",
    text: "For whom he foreknew, he also predestined to be conformed to the image of his Son, that he might be the firstborn among many brothers."
  },
  {
    book: "Romans",
    chapter: 8,
    verse: 30,
    reference: "Romans 8:30",
    translation: "WEB",
    text: "Whom he predestined, those he also called. Whom he called, those he also justified. Whom he justified, those he also glorified."
  },
  {
    book: "Romans",
    chapter: 8,
    verse: 31,
    reference: "Romans 8:31",
    translation: "WEB",
    text: "What then shall we say about these things? If God is for us, who can be against us?"
  },
  {
    book: "Psalms",
    chapter: 23,
    verse: 1,
    reference: "Psalms 23:1",
    translation: "WEB",
    text: "The Lord is my shepherd; I shall lack nothing."
  },
  {
    book: "Psalms",
    chapter: 23,
    verse: 2,
    reference: "Psalms 23:2",
    translation: "WEB",
    text: "He makes me lie down in green pastures. He leads me beside still waters."
  },
  {
    book: "Psalms",
    chapter: 23,
    verse: 3,
    reference: "Psalms 23:3",
    translation: "WEB",
    text: "He restores my soul. He guides me in the paths of righteousness for his name\u2019s sake."
  },
  {
    book: "Psalms",
    chapter: 23,
    verse: 4,
    reference: "Psalms 23:4",
    translation: "WEB",
    text: "Even though I walk through the valley of the shadow of death, I will fear no evil, for you are with me. Your rod and your staff, they comfort me."
  },
  {
    book: "Psalms",
    chapter: 23,
    verse: 5,
    reference: "Psalms 23:5",
    translation: "WEB",
    text: "You prepare a table before me in the presence of my enemies. You anoint my head with oil. My cup runs over."
  },
  {
    book: "Psalms",
    chapter: 23,
    verse: 6,
    reference: "Psalms 23:6",
    translation: "WEB",
    text: "Surely goodness and loving kindness will follow me all the days of my life, and I will dwell in the Lord\u2019s house forever."
  },
  {
    book: "John",
    chapter: 3,
    verse: 16,
    reference: "John 3:16",
    translation: "WEB",
    text: "For God so loved the world, that he gave his one and only Son, that whoever believes in him should not perish, but have eternal life."
  },
  {
    book: "John",
    chapter: 3,
    verse: 17,
    reference: "John 3:17",
    translation: "WEB",
    text: "For God didn\u2019t send his Son into the world to judge the world, but that the world should be saved through him."
  },
  {
    book: "John",
    chapter: 14,
    verse: 6,
    reference: "John 14:6",
    translation: "WEB",
    text: 'Jesus said to him, "I am the way, the truth, and the life. No one comes to the Father, except through me."'
  },
  {
    book: "Hebrews",
    chapter: 11,
    verse: 1,
    reference: "Hebrews 11:1",
    translation: "WEB",
    text: "Now faith is the assurance of things hoped for, proof of things not seen."
  },
  {
    book: "2 Corinthians",
    chapter: 5,
    verse: 7,
    reference: "2 Corinthians 5:7",
    translation: "WEB",
    text: "For we walk by faith, not by sight."
  },
  {
    book: "Philippians",
    chapter: 4,
    verse: 13,
    reference: "Philippians 4:13",
    translation: "WEB",
    text: "I can do all things through Christ, who strengthens me."
  },
  {
    book: "Deuteronomy",
    chapter: 8,
    verse: 18,
    reference: "Deuteronomy 8:18",
    translation: "KJV",
    text: "But thou shalt remember the LORD thy God: for it is he that giveth thee power to get wealth, that he may establish his covenant which he sware unto thy fathers, as it is this day."
  },
  {
    book: "Judges",
    chapter: 3,
    verse: 1,
    reference: "Judges 3:1",
    translation: "KJV",
    text: "Now these are the nations which the LORD left, to prove Israel by them, even as many of Israel as had not known all the wars of Canaan;"
  },
  {
    book: "Judges",
    chapter: 3,
    verse: 2,
    reference: "Judges 3:2",
    translation: "KJV",
    text: "Only that the generations of the children of Israel might know, to teach them war, at the least such as before knew nothing thereof."
  },
  {
    book: "Proverbs",
    chapter: 24,
    verse: 6,
    reference: "Proverbs 24:6",
    translation: "KJV",
    text: "For by wise counsel thou shalt make thy war: and in multitude of counsellors there is safety."
  },
  {
    book: "1 Corinthians",
    chapter: 13,
    verse: 4,
    reference: "1 Corinthians 13:4",
    translation: "WEB",
    text: "Love is patient and is kind. Love doesn\u2019t envy. Love doesn\u2019t brag, is not proud,"
  },
  {
    book: "1 Corinthians",
    chapter: 13,
    verse: 13,
    reference: "1 Corinthians 13:13",
    translation: "WEB",
    text: "But now faith, hope, and love remain\u2014these three. The greatest of these is love."
  },
  {
    book: "Matthew",
    chapter: 6,
    verse: 33,
    reference: "Matthew 6:33",
    translation: "WEB",
    text: "But seek first God\u2019s Kingdom, and his righteousness; and all these things will be given to you as well."
  },
  {
    book: "Jeremiah",
    chapter: 29,
    verse: 11,
    reference: "Jeremiah 29:11",
    translation: "WEB",
    text: "For I know the thoughts that I think toward you, says Yahweh, thoughts of peace, and not of evil, to give you hope and a future."
  }
];
var LocalBibleIndex = class _LocalBibleIndex {
  constructor() {
    this.refMap = /* @__PURE__ */ new Map();
    this.chapterMap = /* @__PURE__ */ new Map();
    this.quotationMap = /* @__PURE__ */ new Map();
    this.nGramIndex = /* @__PURE__ */ new Map();
    this.predictiveCache = /* @__PURE__ */ new Map();
    this.recentCache = /* @__PURE__ */ new Map();
    this.maxRecentCache = 50;
    this.fullQuoteVerses = [];
    this.fullQuoteWordIndex = /* @__PURE__ */ new Map();
    this._fullQuoteBuilt = false;
    this.init();
  }
  static normalizeText(str) {
    if (!str) return "";
    return str.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[^\w\s]/g, "").replace(/\s+/g, " ").trim();
  }
  static normalizeRefKey(book, chapter, verse) {
    const canonicalBook = BOOK_ALIASES[book.toLowerCase()] || book;
    const b = canonicalBook.toLowerCase().replace(/\s+/g, "");
    return `${b} ${chapter}:${verse}`.toLowerCase();
  }
  init() {
    for (const v of BASE_CANONICAL_VERSES) {
      this.indexVerse(v, true);
    }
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
        const webChapter = BibleData.getChapter(bookName, ch, "WEB");
        const kjvChapter = BibleData.getChapter(bookName, ch, "KJV");
        for (const v of webChapter) {
          if (!v.text) continue;
          const kjvText = kjvChapter[v.num - 1] ? kjvChapter[v.num - 1].text : "";
          const record = this.indexVerse({
            book: bookName,
            chapter: ch,
            verse: v.num,
            reference: `${bookName} ${ch}:${v.num}`,
            translation: "WEB",
            text: v.text,
            translations: { WEB: v.text, KJV: kjvText }
          }, false);
          this.fullQuoteVerses.push({
            record,
            web: _LocalBibleIndex.normalizeText(v.text).split(" ").filter(Boolean),
            kjv: _LocalBibleIndex.normalizeText(kjvText).split(" ").filter(Boolean)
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
    const STOP = new Set("the and of to a an in is it for that he she they we you i his her their our your my him them us was were are be been will shall with by from on at as but not so if then than when who whom which what all into upon out over under before after against among through unto ye thou thee thy thine hath doth saith said says".split(" "));
    const MAX_DF = 300;
    const df = /* @__PURE__ */ new Map();
    for (const entry of this.fullQuoteVerses) {
      const distinct = /* @__PURE__ */ new Set([...entry.web, ...entry.kjv]);
      for (const w of distinct) {
        if (STOP.has(w)) continue;
        df.set(w, (df.get(w) || 0) + 1);
      }
    }
    this.fullQuoteVerses.forEach((entry, idx) => {
      const distinct = /* @__PURE__ */ new Set([...entry.web, ...entry.kjv]);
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
      translation: verseObj.translation || "WEB"
    };
    const key1 = `${book.toLowerCase()} ${chapter}:${verse}`;
    const key2 = `${book.toLowerCase().replace(/\s+/g, "")} ${chapter}:${verse}`;
    this.refMap.set(key1, record);
    this.refMap.set(key2, record);
    if (book.toLowerCase() === "psalms") {
      this.refMap.set(`psalm ${chapter}:${verse}`, record);
    }
    const chapKey = `${book.toLowerCase()}:${chapter}`;
    if (!this.chapterMap.has(chapKey)) {
      this.chapterMap.set(chapKey, []);
    }
    const chapList = this.chapterMap.get(chapKey);
    if (!chapList.some((v) => v.verse === verse)) {
      chapList.push(record);
      chapList.sort((a, b) => a.verse - b.verse);
    }
    const normText = indexQuotations ? _LocalBibleIndex.normalizeText(record.text) : "";
    if (normText) {
      this.quotationMap.set(normText, record);
      const words = normText.split(" ");
      if (words.length >= 4) {
        const frag4 = words.slice(0, 4).join(" ");
        const frag6 = words.slice(0, 6).join(" ");
        this.quotationMap.set(frag4, record);
        this.quotationMap.set(frag6, record);
      }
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
  lookupVerse(book, chapter, verse, translation = "WEB") {
    if (!book || !chapter || !verse) return null;
    const canonicalBook = BOOK_ALIASES[book.toLowerCase()] || book;
    const key = `${canonicalBook.toLowerCase()} ${chapter}:${verse}`;
    const present = (rec) => {
      if (rec && rec.translations && translation && rec.translations[translation] && rec.translation !== translation) {
        return { ...rec, text: rec.translations[translation], translation };
      }
      return rec;
    };
    if (this.predictiveCache.has(key)) {
      const cached = this.predictiveCache.get(key);
      this.recordHit(key, cached);
      return present(cached);
    }
    let hit = this.refMap.get(key);
    if (!hit && canonicalBook.toLowerCase() === "psalms") {
      hit = this.refMap.get(`psalm ${chapter}:${verse}`);
    }
    if (hit) {
      this.preCacheNeighbors(canonicalBook, chapter, verse);
      this.recordHit(key, hit);
      return present(hit);
    }
    return null;
  }
  /**
   * Pre-stages neighboring verses (verse-1 and verse+1) into the hot predictive cache
   * so requests for "the next verse" or "the previous verse" execute in < 0.5ms.
   */
  preCacheNeighbors(book, chapter, verse) {
    const ch = parseInt(chapter, 10);
    const v = parseInt(verse, 10);
    const realCount = BibleData.isLoaded() ? BibleData.getChapterVerseCount(book, ch) : 0;
    const maxVerses = realCount > 0 ? realCount : BOOK_CHAPTER_COUNTS[book] ? 35 : 30;
    if (v < maxVerses) {
      const nextKey = `${book.toLowerCase()} ${ch}:${v + 1}`;
      if (!this.predictiveCache.has(nextKey)) {
        const nextObj = this.refMap.get(nextKey);
        if (nextObj) this.predictiveCache.set(nextKey, nextObj);
      }
    }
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
    const norm = _LocalBibleIndex.normalizeText(text);
    if (!norm) return null;
    for (const [quotation, verseObj] of this.quotationMap.entries()) {
      if (norm.includes(quotation) || quotation.includes(norm)) {
        return {
          verse: verseObj,
          confidence: 0.985,
          matchedSnippet: quotation,
          method: "QUOTATION_EXACT"
        };
      }
    }
    const words = norm.split(" ");
    if (words.length >= 3) {
      const matchScores = /* @__PURE__ */ new Map();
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
            method: "QUOTATION_NGRAM"
          };
        }
      }
    }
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
    const words = norm.split(" ").filter(Boolean);
    if (words.length < 6) return null;
    const candidates = /* @__PURE__ */ new Set();
    const seenWords = /* @__PURE__ */ new Set();
    for (const w of words) {
      if (seenWords.has(w)) continue;
      seenWords.add(w);
      const postings = this.fullQuoteWordIndex.get(w);
      if (!postings) continue;
      for (const idx of postings) candidates.add(idx);
    }
    if (!candidates.size) return null;
    const segCounts = /* @__PURE__ */ new Map();
    for (const w of words) segCounts.set(w, (segCounts.get(w) || 0) + 1);
    const overlapWith = (verseWords) => {
      const remaining = new Map(segCounts);
      let n = 0;
      for (const w of verseWords) {
        const c = remaining.get(w) || 0;
        if (c > 0) {
          n++;
          remaining.set(w, c - 1);
        }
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
        if (!best || overlap > best.overlap) {
          second = best;
          best = cand;
        } else if (!second || overlap > second.overlap) {
          second = cand;
        }
      }
    }
    if (!best) return null;
    const MIN_OVERLAP = 8;
    const MIN_COV = 0.7;
    const MIN_SEG_COV = 0.45;
    if (best.overlap < MIN_OVERLAP || best.cov < MIN_COV || best.segCov < MIN_SEG_COV) return null;
    if (second && second.entry !== best.entry && second.overlap >= MIN_OVERLAP && second.cov >= MIN_COV && best.overlap - second.overlap < 3) {
      return null;
    }
    return {
      verse: best.entry.record,
      confidence: 0.97,
      matchedSnippet: `${best.overlap} word overlap (full-Bible quotation)`,
      method: "QUOTATION_FULL"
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
};
var localBibleIndex = new LocalBibleIndex();

// src/features/ai/streamingScriptureParser.js
var ASR_HOMOPHONES = {
  "ate": "eight",
  "won": "one",
  "too": "two",
  "to": "two",
  // contextually checked in chapter/verse positions
  "tree": "three",
  "free": "three",
  "for": "four",
  "fore": "four",
  "fife": "five",
  "sex": "six",
  "seben": "seven",
  "nain": "nine",
  "canada": "canaan",
  "salm": "psalm",
  "salms": "psalms",
  "sams": "psalms",
  "rev": "revelation",
  "revelations": "revelation"
};
var SPOKEN_NUMBERS = {
  "zero": 0,
  "one": 1,
  "first": 1,
  "1st": 1,
  "two": 2,
  "second": 2,
  "2nd": 2,
  "three": 3,
  "third": 3,
  "3rd": 3,
  "four": 4,
  "fourth": 4,
  "4th": 4,
  "five": 5,
  "fifth": 5,
  "5th": 5,
  "six": 6,
  "sixth": 6,
  "6th": 6,
  "seven": 7,
  "seventh": 7,
  "7th": 7,
  "eight": 8,
  "eighth": 8,
  "8th": 8,
  "nine": 9,
  "ninth": 9,
  "9th": 9,
  "ten": 10,
  "tenth": 10,
  "eleven": 11,
  "twelfth": 12,
  "twelve": 12,
  "thirteen": 13,
  "thirteenth": 13,
  "fourteen": 14,
  "fourteenth": 14,
  "fifteen": 15,
  "fifteenth": 15,
  "sixteen": 16,
  "sixteenth": 16,
  "seventeen": 17,
  "seventeenth": 17,
  "eighteen": 18,
  "eighteenth": 18,
  "nineteen": 19,
  "nineteenth": 19,
  "twenty": 20,
  "twentieth": 20,
  "thirty": 30,
  "thirtieth": 30,
  "forty": 40,
  "fortieth": 40,
  "fifty": 50,
  "fiftieth": 50,
  "sixty": 60,
  "seventy": 70,
  "eighty": 80,
  "ninety": 90,
  "hundred": 100
};
var StreamingScriptureParser = class _StreamingScriptureParser {
  constructor() {
    this.resetStreamingState();
  }
  resetStreamingState() {
    this.streamingState = {
      bookCandidate: null,
      chapterCandidate: null,
      verseCandidate: null,
      rawTokens: [],
      lastActivityTime: Date.now()
    };
  }
  /**
   * Normalizes incoming ASR text with error correction and number word translation.
   * @param {string} text
   * @returns {string}
   */
  static normalizeASR(text) {
    if (!text) return "";
    let s = text.toLowerCase();
    s = s.replace(/[,;?!'"()[\]]/g, " ");
    s = s.replace(/\bfirst\s+/g, "1 ").replace(/\bsecond\s+/g, "2 ").replace(/\bthird\s+/g, "3 ").replace(/\b1st\s+/g, "1 ").replace(/\b2nd\s+/g, "2 ").replace(/\b3rd\s+/g, "3 ");
    s = s.replace(/(?:the\s+)?([a-z\-]+)\s+psalm\b/gi, (match, ordinal) => {
      const num = _StreamingScriptureParser.parseSpokenNumber(ordinal);
      return num ? `psalm ${num}` : match;
    });
    const tokens = s.split(/\s+/).filter(Boolean);
    const corrected = [];
    for (let i = 0; i < tokens.length; i++) {
      let t = tokens[i];
      const prev = tokens[i - 1] || "";
      const next = tokens[i + 1] || "";
      if (t === "ate") {
        t = "eight";
      } else if (t === "won") {
        t = "one";
      } else if (t === "tree" && (prev === "chapter" || prev === "verse" || /\d+/.test(prev))) {
        t = "three";
      } else if ((t === "to" || t === "too") && (prev === "chapter" || prev === "verse" || prev === "eight" || prev === "twenty")) {
        t = "two";
      } else if (ASR_HOMOPHONES[t] && t !== "to") {
        t = ASR_HOMOPHONES[t];
      }
      corrected.push(t);
    }
    return corrected.join(" ");
  }
  /**
   * Converts compound spoken numbers (e.g. "twenty eight", "twenty-eight", "one hundred nineteen") to integer
   * @param {string} str
   * @returns {number|null}
   */
  static parseSpokenNumber(str) {
    if (!str) return null;
    const clean = str.trim().toLowerCase().replace(/-/g, " ");
    if (/^\d+$/.test(clean)) return parseInt(clean, 10);
    const parts = clean.split(/\s+/).filter((p) => p !== "and");
    let total = 0;
    let current = 0;
    let hasMatch = false;
    for (const p of parts) {
      if (/^\d+$/.test(p)) {
        current += parseInt(p, 10);
        hasMatch = true;
      } else if (SPOKEN_NUMBERS[p] !== void 0) {
        const val = SPOKEN_NUMBERS[p];
        if (val === 100) {
          current = (current === 0 ? 1 : current) * 100;
        } else if (val >= 20 && val <= 90) {
          current += val;
        } else {
          current += val;
        }
        hasMatch = true;
      }
    }
    total += current;
    return hasMatch ? total : null;
  }
  // Single-digit words (units and their ordinals) for digit-sequence parsing
  static DIGIT_WORDS = {
    "zero": 0,
    "one": 1,
    "first": 1,
    "two": 2,
    "second": 2,
    "three": 3,
    "third": 3,
    "four": 4,
    "fourth": 4,
    "five": 5,
    "fifth": 5,
    "six": 6,
    "sixth": 6,
    "seven": 7,
    "seventh": 7,
    "eight": 8,
    "eighth": 8,
    "nine": 9,
    "ninth": 9
  };
  /**
   * Parses a number spoken in VERSE position. Pastors often read a verse
   * number digit by digit ("verse two eight" for 28) — a run of two or
   * more single-digit words is a digit SEQUENCE and must be concatenated,
   * never summed (the additive parser turned "eight two eight" into 18).
   * Anything else (compounds like "twenty eight", plain digits) defers to
   * parseSpokenNumber unchanged.
   * @param {string} str
   * @returns {number|null}
   */
  static parseSpokenVerseNumber(str) {
    if (!str) return null;
    const clean = str.trim().toLowerCase().replace(/-/g, " ");
    if (/^\d+$/.test(clean)) return parseInt(clean, 10);
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      let digits = "";
      let allDigits = true;
      for (const p of parts) {
        if (/^\d$/.test(p)) {
          digits += p;
        } else if (_StreamingScriptureParser.DIGIT_WORDS[p] !== void 0) {
          digits += String(_StreamingScriptureParser.DIGIT_WORDS[p]);
        } else {
          allDigits = false;
          break;
        }
      }
      if (allDigits) return parseInt(digits, 10);
    }
    return _StreamingScriptureParser.parseSpokenNumber(str);
  }
  /**
   * Fast incremental token processor.
   * Parses partial streaming tokens and updates candidates within < 3ms.
   * @param {string} text Current accumulated ASR text
   * @param {Object} [activeContext] Current service/sermon context { currentBook, currentChapter, currentVerse }
   * @returns {Object} Parse result
   */
  parse(text, activeContext = {}) {
    const startTime = performance.now();
    const normalized = _StreamingScriptureParser.normalizeASR(text);
    const tokens = normalized.split(/\s+/).filter(Boolean);
    const relativeResult = this.checkRelativeReference(normalized, activeContext);
    if (relativeResult) {
      relativeResult.latencyMs = parseFloat((performance.now() - startTime).toFixed(2));
      return relativeResult;
    }
    const explicitRegex = /\b([1-3]?\s?[a-z]+)\s+(\d+)[:\s]+(\d+)\b/i;
    const expMatch = normalized.match(explicitRegex);
    if (expMatch) {
      const bookStr = expMatch[1].trim();
      const canonicalBook = BOOK_ALIASES[bookStr] || BOOK_ALIASES[bookStr.replace(/\s+/g, "")];
      if (canonicalBook) {
        const ch = parseInt(expMatch[2], 10);
        const v = parseInt(expMatch[3], 10);
        return {
          valid: true,
          type: "EXPLICIT_REFERENCE",
          book: canonicalBook,
          chapter: ch,
          verse: v,
          reference: `${canonicalBook} ${ch}:${v}`,
          confidence: 0.998,
          isCandidate: false,
          latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
        };
      }
    }
    const naturalRegex = /(?:turn\s+(?:with\s+me\s+)?to|open\s+to|read\s+in|in\s+the\s+book\s+of|look\s+at|book\s+of)?\s*([1-3]?\s?[a-z]+)\s+chapter\s+((?:(?!\bverse\b)[a-z0-9\-]+)(?:\s+(?:(?!\bverse\b)[a-z0-9\-]+)){0,3})(?:\s+(?:and\s+)?verse\s+([a-z0-9\-]+(?:\s+[a-z0-9\-]+){0,3}))?/i;
    const natMatch = normalized.match(naturalRegex);
    if (natMatch && natMatch[1]) {
      const bookStr = natMatch[1].trim();
      const canonicalBook = BOOK_ALIASES[bookStr] || BOOK_ALIASES[bookStr.replace(/\s+/g, "")];
      if (canonicalBook) {
        const chVal = _StreamingScriptureParser.parseSpokenNumber(natMatch[2]);
        if (!chVal) {
          this.streamingState.bookCandidate = canonicalBook;
          return {
            valid: false,
            bookCandidate: canonicalBook,
            latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
          };
        }
        const vVal = natMatch[3] ? _StreamingScriptureParser.parseSpokenVerseNumber(natMatch[3]) : null;
        this.streamingState.bookCandidate = canonicalBook;
        this.streamingState.chapterCandidate = chVal;
        if (vVal) this.streamingState.verseCandidate = vVal;
        return {
          valid: true,
          type: "NATURAL_SPEECH",
          book: canonicalBook,
          chapter: chVal,
          verse: vVal || 1,
          reference: vVal ? `${canonicalBook} ${chVal}:${vVal}` : `${canonicalBook} ${chVal}:1`,
          confidence: vVal ? 0.992 : 0.88,
          isCandidate: !vVal,
          // Candidate if verse not yet spoken
          latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
        };
      }
    }
    const pulpitResult = this.parsePulpitForm(tokens);
    if (pulpitResult) {
      pulpitResult.latencyMs = parseFloat((performance.now() - startTime).toFixed(2));
      return pulpitResult;
    }
    const verseOnlyRegex = /\b(?:read\s+|look\s+at\s+)?verse\s+([a-z0-9\-]+(?:\s+[a-z0-9\-]+)?)\b/i;
    const verseOnlyMatch = normalized.match(verseOnlyRegex);
    if (verseOnlyMatch && (activeContext.currentBook || this.streamingState.bookCandidate)) {
      const vNum = _StreamingScriptureParser.parseSpokenVerseNumber(verseOnlyMatch[1]);
      if (vNum) {
        const book = activeContext.currentBook || this.streamingState.bookCandidate;
        const chapter = activeContext.currentChapter || this.streamingState.chapterCandidate;
        if (!chapter) {
          this.streamingState.verseCandidate = vNum;
          return {
            valid: false,
            bookCandidate: book,
            latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
          };
        }
        return {
          valid: true,
          type: "CONTEXTUAL_RELATIVE",
          book,
          chapter,
          verse: vNum,
          reference: `${book} ${chapter}:${vNum}`,
          confidence: 0.96,
          isCandidate: false,
          latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
        };
      }
    }
    const chapterOnlyRegex = /\bchapter\s+([a-z0-9\-]+)\b/i;
    const chOnlyMatch = normalized.match(chapterOnlyRegex);
    if (chOnlyMatch && (activeContext.currentBook || this.streamingState.bookCandidate)) {
      const chNum = _StreamingScriptureParser.parseSpokenNumber(chOnlyMatch[1]);
      if (chNum) {
        const book = activeContext.currentBook || this.streamingState.bookCandidate;
        this.streamingState.chapterCandidate = chNum;
        return {
          valid: true,
          type: "CHAPTER_CANDIDATE",
          book,
          chapter: chNum,
          verse: 1,
          reference: `${book} ${chNum}:1`,
          confidence: 0.82,
          isCandidate: true,
          latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
        };
      }
    }
    for (let i = tokens.length - 1; i >= Math.max(0, tokens.length - 4); i--) {
      const cand1 = tokens[i];
      const cand2 = i > 0 ? `${tokens[i - 1]} ${tokens[i]}` : null;
      if (cand2 && BOOK_ALIASES[cand2]) {
        this.streamingState.bookCandidate = BOOK_ALIASES[cand2];
        break;
      }
      if (cand1 && BOOK_ALIASES[cand1]) {
        this.streamingState.bookCandidate = BOOK_ALIASES[cand1];
        break;
      }
    }
    return {
      valid: false,
      bookCandidate: this.streamingState.bookCandidate,
      latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
    };
  }
  /**
   * Pulpit spoken forms that carry no "chapter" keyword (2026-12-05):
   *   A) book + chapter + "verse" + verse — "Isaiah 40 verse 31",
   *      "Romans eight verse twenty-eight"
   *   B) book + two numbers, no keywords — "Romans eight twenty-eight",
   *      "Jeremiah twenty-nine eleven", "Romans eight two eight"
   * Book names are validated against BOOK_ALIASES exactly as the regex
   * patterns validate theirs. The false-positive guard is structural:
   * every token between the book and the end of the reference must be a
   * number token, so ordinary sentences ("John brought 8 chairs and 28
   * cups") can never fire — a non-number word breaks the run.
   * @param {string[]} tokens Normalized tokens
   * @returns {Object|null} Parse result or null
   */
  parsePulpitForm(tokens) {
    const isNumTok = (t) => {
      if (!t) return false;
      if (/^\d+$/.test(t)) return true;
      if (SPOKEN_NUMBERS[t] !== void 0) return true;
      if (t.includes("-")) {
        return t.split("-").every((p) => SPOKEN_NUMBERS[p] !== void 0 || /^\d+$/.test(p));
      }
      return false;
    };
    const collectRun = (start) => {
      const run = [];
      let k = start;
      while (k < tokens.length) {
        if (isNumTok(tokens[k])) {
          run.push(tokens[k]);
          k++;
          continue;
        }
        if (tokens[k] === "and" && run.length && k + 1 < tokens.length && isNumTok(tokens[k + 1])) {
          run.push(tokens[k]);
          k++;
          continue;
        }
        break;
      }
      return { run, next: k };
    };
    const splitNumberPhrases = (run) => {
      const value = (t) => {
        if (/^\d+$/.test(t)) return parseInt(t, 10);
        if (t.includes("-")) return _StreamingScriptureParser.parseSpokenNumber(t);
        return SPOKEN_NUMBERS[t];
      };
      const phrases = [];
      let cur = [];
      const lastMeaningful = () => {
        for (let x = cur.length - 1; x >= 0; x--) {
          if (cur[x] !== "and") return cur[x];
        }
        return null;
      };
      for (const tok of run) {
        if (!cur.length) {
          cur.push(tok);
          continue;
        }
        if (tok === "and") {
          cur.push(tok);
          continue;
        }
        const last = lastMeaningful();
        const lv = last !== null ? value(last) : void 0;
        const tv = value(tok);
        const continues = last === "hundred" || tok === "hundred" || lv !== void 0 && lv >= 20 && lv <= 90 && tv !== void 0 && tv >= 1 && tv <= 9;
        if (continues) cur.push(tok);
        else {
          phrases.push(cur);
          cur = [tok];
        }
      }
      if (cur.length) phrases.push(cur);
      return phrases;
    };
    for (let i = 0; i < tokens.length; i++) {
      let book = null;
      let bookLen = 0;
      for (const len of [3, 2, 1]) {
        if (i + len > tokens.length) continue;
        const slice = tokens.slice(i, i + len);
        const cand = slice.join(" ");
        if (BOOK_ALIASES[cand]) {
          book = BOOK_ALIASES[cand];
          bookLen = len;
          break;
        }
        const squashed = slice.join("");
        if (BOOK_ALIASES[squashed]) {
          book = BOOK_ALIASES[squashed];
          bookLen = len;
          break;
        }
      }
      if (!book) continue;
      const j = i + bookLen;
      const { run: chRun, next: k } = collectRun(j);
      if (chRun.length && tokens[k] === "verse") {
        const { run: vRun } = collectRun(k + 1);
        const chVal = _StreamingScriptureParser.parseSpokenNumber(chRun.join(" "));
        const vVal = vRun.length ? _StreamingScriptureParser.parseSpokenVerseNumber(vRun.join(" ")) : null;
        if (chVal && vVal) {
          this.streamingState.bookCandidate = book;
          this.streamingState.chapterCandidate = chVal;
          this.streamingState.verseCandidate = vVal;
          return {
            valid: true,
            type: "SPOKEN_VERSE_FORM",
            book,
            chapter: chVal,
            verse: vVal,
            reference: `${book} ${chVal}:${vVal}`,
            confidence: 0.99,
            isCandidate: false
          };
        }
        continue;
      }
      if (chRun.length >= 2) {
        const units = splitNumberPhrases(chRun);
        if (units.length >= 2 && units[0][units[0].length - 1] !== "and") {
          const chVal = _StreamingScriptureParser.parseSpokenNumber(units[0].join(" "));
          const vVal = _StreamingScriptureParser.parseSpokenVerseNumber(units.slice(1).flat().join(" "));
          if (chVal && vVal) {
            this.streamingState.bookCandidate = book;
            this.streamingState.chapterCandidate = chVal;
            this.streamingState.verseCandidate = vVal;
            return {
              valid: true,
              type: "SPOKEN_COMPACT_FORM",
              book,
              chapter: chVal,
              verse: vVal,
              reference: `${book} ${chVal}:${vVal}`,
              confidence: 0.96,
              isCandidate: false
            };
          }
        }
      }
    }
    return null;
  }
  /**
   * Fast resolution of relative references like "next verse", "previous verse", "that scripture"
   */
  checkRelativeReference(normalized, context) {
    if (!context || !context.currentBook || !context.currentChapter || !context.currentVerse) {
      return null;
    }
    const { currentBook, currentChapter, currentVerse } = context;
    if (/\b(?:the\s+)?next\s+verse\b/i.test(normalized) || /\bverse\s+after\b/i.test(normalized)) {
      const nextV = currentVerse + 1;
      return {
        valid: true,
        type: "RELATIVE_NEXT_VERSE",
        book: currentBook,
        chapter: currentChapter,
        verse: nextV,
        reference: `${currentBook} ${currentChapter}:${nextV}`,
        confidence: 0.99,
        isCandidate: false
      };
    }
    if (/\b(?:the\s+)?previous\s+verse\b/i.test(normalized) || /\bverse\s+before\b/i.test(normalized)) {
      const prevV = Math.max(1, currentVerse - 1);
      return {
        valid: true,
        type: "RELATIVE_PREV_VERSE",
        book: currentBook,
        chapter: currentChapter,
        verse: prevV,
        reference: `${currentBook} ${currentChapter}:${prevV}`,
        confidence: 0.99,
        isCandidate: false
      };
    }
    if (/\b(?:that\s+(?:scripture|passage|verse)|read\s+(?:it\s+)?again)\b/i.test(normalized)) {
      return {
        valid: true,
        type: "RELATIVE_SAME_VERSE",
        book: currentBook,
        chapter: currentChapter,
        verse: currentVerse,
        reference: `${currentBook} ${currentChapter}:${currentVerse}`,
        confidence: 0.99,
        isCandidate: false
      };
    }
    return null;
  }
};
var streamingScriptureParser = new StreamingScriptureParser();

// src/features/ai/realtimeContextResolver.js
var RealtimeContextResolver = class {
  constructor() {
    this.context = {
      currentBook: null,
      currentChapter: null,
      currentVerse: null,
      previousScripture: null,
      recentScriptures: [],
      activeCandidate: null,
      speaker: "Senior Pastor",
      currentSegment: "SERMON",
      correctionHistory: [],
      lastUpdateTimestamp: Date.now()
    };
  }
  getContext() {
    return { ...this.context };
  }
  /**
   * Updates context when a confirmed or preview scripture is activated.
   * @param {Object} scriptureObj { book, chapter, verse, reference }
   */
  updateScriptureContext(scriptureObj) {
    if (!scriptureObj || !scriptureObj.book) return;
    if (this.context.currentBook && this.context.currentChapter && this.context.currentVerse) {
      this.context.previousScripture = `${this.context.currentBook} ${this.context.currentChapter}:${this.context.currentVerse}`;
    }
    this.context.currentBook = scriptureObj.book;
    this.context.currentChapter = parseInt(scriptureObj.chapter, 10);
    this.context.currentVerse = parseInt(scriptureObj.verse, 10);
    const ref = scriptureObj.reference || `${scriptureObj.book} ${scriptureObj.chapter}:${scriptureObj.verse}`;
    if (!this.context.recentScriptures.includes(ref)) {
      this.context.recentScriptures.unshift(ref);
      if (this.context.recentScriptures.length > 8) {
        this.context.recentScriptures.pop();
      }
    }
    this.context.activeCandidate = null;
    this.context.lastUpdateTimestamp = Date.now();
    eventBus.emit("ai:context_updated", this.getContext());
  }
  /**
   * Establishes active book and chapter when spoken without a verse (e.g. "Turn to Romans chapter 8")
   */
  setChapterContext(book, chapter) {
    if (book) this.context.currentBook = book;
    if (chapter) this.context.currentChapter = parseInt(chapter, 10);
    this.context.lastUpdateTimestamp = Date.now();
    eventBus.emit("ai:context_updated", this.getContext());
  }
  /**
   * Evaluates text for pulpit speech corrections:
   * e.g. "Romans 8:18... Sorry, Romans 8:28" or "Not verse 18, verse 28"
   * @param {string} text
   * @param {Object} newDetection
   * @returns {{isCorrection: boolean, supersededRef: string|null}}
   */
  checkCorrection(text, newDetection) {
    if (!text || !newDetection) return { isCorrection: false, supersededRef: null };
    const lower = text.toLowerCase();
    const correctionTriggers = ["sorry", "not verse", "i mean", "rather", "correction", "apologies", "actually"];
    const hasTrigger = correctionTriggers.some((trig) => lower.includes(trig));
    if (hasTrigger && this.context.currentVerse && newDetection.verse && this.context.currentVerse !== newDetection.verse) {
      const supersededRef = `${this.context.currentBook} ${this.context.currentChapter}:${this.context.currentVerse}`;
      const record = {
        superseded: supersededRef,
        activated: newDetection.reference,
        timestamp: Date.now()
      };
      this.context.correctionHistory.push(record);
      eventBus.emit("scripture:superseded", record);
      return {
        isCorrection: true,
        supersededRef
      };
    }
    return { isCorrection: false, supersededRef: null };
  }
  /**
   * Sets hot candidate for predictive pre-caching
   */
  setCandidate(candidate) {
    this.context.activeCandidate = candidate;
  }
  setSpeaker(speaker) {
    this.context.speaker = speaker || "Senior Pastor";
  }
  setSegment(segment) {
    this.context.currentSegment = segment || "SERMON";
  }
  reset() {
    this.context = {
      currentBook: null,
      currentChapter: null,
      currentVerse: null,
      previousScripture: null,
      recentScriptures: [],
      activeCandidate: null,
      speaker: "Senior Pastor",
      currentSegment: "SERMON",
      correctionHistory: [],
      lastUpdateTimestamp: Date.now()
    };
  }
};
var realtimeContextResolver = new RealtimeContextResolver();

// src/features/ai/scriptureDetector.js
var TOPICAL_TRIGGERS = [
  {
    patterns: ["wars of canaan", "war of canaan", "teach them war", "witness the wars", "witness the war", "kept them in canaan", "kept them in canada"],
    ref: "Judges 3:1-2",
    book: "Judges",
    chapter: 3,
    verse: 1,
    confidence: 0.984
  },
  {
    patterns: ["battle strategies", "battle strategy", "make thy war", "multitude of counsellors", "safety in counsellors"],
    ref: "Proverbs 24:6",
    book: "Proverbs",
    chapter: 24,
    verse: 6,
    confidence: 0.978
  },
  {
    patterns: ["want to be rich", "power to get wealth", "ability to produce wealth", "giveth thee power to get wealth", "300 million", "make wealth"],
    ref: "Deuteronomy 8:18",
    book: "Deuteronomy",
    chapter: 8,
    verse: 18,
    confidence: 0.965
  },
  {
    patterns: ["bloody fighter", "weapons of our warfare", "weapons of warfare", "not carnal", "pulling down of strong holds", "pulling down strongholds"],
    ref: "2 Corinthians 10:4",
    book: "2 Corinthians",
    chapter: 10,
    verse: 4,
    confidence: 0.972
  },
  {
    patterns: ["found their land", "sole of your foot", "possess the land", "given unto you"],
    ref: "Joshua 1:3",
    book: "Joshua",
    chapter: 1,
    verse: 3,
    confidence: 0.94
  },
  {
    patterns: ["plans of the diligent", "diligent lead surely", "rushes to poverty"],
    ref: "Proverbs 21:5",
    book: "Proverbs",
    chapter: 21,
    verse: 5,
    confidence: 0.95
  },
  {
    patterns: ["all things work together", "work together for good", "them that love god"],
    ref: "Romans 8:28",
    book: "Romans",
    chapter: 8,
    verse: 28,
    confidence: 0.992
  },
  {
    patterns: ["if god be for us", "if god is for us", "who can be against us"],
    ref: "Romans 8:31",
    book: "Romans",
    chapter: 8,
    verse: 31,
    confidence: 0.985
  },
  {
    // Bare 'shepherd' removed from the patterns: any mention of the Good
    // Shepherd (John 10) or a shepherding sermon used to "confirm" Psalm
    // 23:1 at 98% confidence, eligible for autopilot (audit 2026-12-04).
    patterns: ["lord is my shepherd", "lack nothing", "shall not want"],
    ref: "Psalms 23:1",
    book: "Psalms",
    chapter: 23,
    verse: 1,
    confidence: 0.98
  },
  {
    patterns: ["valley of the shadow of death", "fear no evil", "thy rod and thy staff"],
    ref: "Psalms 23:4",
    book: "Psalms",
    chapter: 23,
    verse: 4,
    confidence: 0.985
  },
  {
    patterns: ["substance of things hoped for", "assurance of things hoped for", "evidence of things not seen", "things not seen"],
    ref: "Hebrews 11:1",
    book: "Hebrews",
    chapter: 11,
    verse: 1,
    confidence: 0.975
  },
  {
    patterns: ["walk by faith", "not by sight"],
    ref: "2 Corinthians 5:7",
    book: "2 Corinthians",
    chapter: 5,
    verse: 7,
    confidence: 0.98
  },
  {
    patterns: ["whole armour of god", "whole armor of god", "wiles of the devil"],
    ref: "Ephesians 6:11",
    book: "Ephesians",
    chapter: 6,
    verse: 11,
    confidence: 0.965
  },
  {
    patterns: ["tithes into the storehouse", "tithe into the storehouse", "windows of heaven"],
    ref: "Malachi 3:10",
    book: "Malachi",
    chapter: 3,
    verse: 10,
    confidence: 0.97
  },
  {
    patterns: ["so loved the world", "only begotten son", "should not perish"],
    ref: "John 3:16",
    book: "John",
    chapter: 3,
    verse: 16,
    confidence: 0.995
  },
  {
    patterns: ["i am the way", "truth and the life"],
    ref: "John 14:6",
    book: "John",
    chapter: 14,
    verse: 6,
    confidence: 0.985
  }
];
var ScriptureDetector = class {
  /**
   * Ultra-low-latency synchronous analysis of streaming speech tokens.
   * Target: < 10ms total processing time.
   * @param {string} text
   * @param {string} [segmentId]
   * @param {number} [asrEmitTimestamp]
   * @returns {Promise<Object|null>}
   */
  static async analyzeText(text, segmentId = null, asrEmitTimestamp = null) {
    if (!text || !text.trim()) return null;
    const cleanText = text.trim();
    const tracker = latencyTelemetry.startMeasurement(segmentId, asrEmitTimestamp);
    const activeContext = realtimeContextResolver.getContext();
    const parseResult = streamingScriptureParser.parse(cleanText, activeContext);
    tracker.split("parser");
    let resolvedBook = null;
    let resolvedChapter = null;
    let resolvedVerse = null;
    let matchMethod = null;
    let confidence = 0;
    let isCandidate = false;
    if (parseResult.valid) {
      resolvedBook = parseResult.book;
      resolvedChapter = parseResult.chapter;
      resolvedVerse = parseResult.verse;
      matchMethod = parseResult.type;
      confidence = parseResult.confidence;
      isCandidate = !!parseResult.isCandidate;
    }
    tracker.split("context");
    if (!resolvedBook && cleanText.length > 10) {
      const quoteMatch = localBibleIndex.matchQuotation(cleanText);
      if (quoteMatch) {
        resolvedBook = quoteMatch.verse.book;
        resolvedChapter = quoteMatch.verse.chapter;
        resolvedVerse = quoteMatch.verse.verse;
        matchMethod = quoteMatch.method;
        confidence = quoteMatch.confidence;
        isCandidate = false;
      }
    }
    if (!resolvedBook) {
      const lower = cleanText.toLowerCase();
      for (const trig of TOPICAL_TRIGGERS) {
        if (trig.patterns.some((p) => lower.includes(p))) {
          resolvedBook = trig.book;
          resolvedChapter = trig.chapter;
          resolvedVerse = trig.verse;
          matchMethod = "TOPICAL_TRIGGER";
          confidence = trig.confidence;
          isCandidate = false;
          break;
        }
      }
    }
    if (!resolvedBook || !resolvedChapter) {
      tracker.split("lookup");
      tracker.split("confidence");
      tracker.split("event");
      tracker.finish({ status: "unresolved" });
      return null;
    }
    const verseObj = localBibleIndex.lookupVerse(resolvedBook, resolvedChapter, resolvedVerse || 1, "WEB");
    tracker.split("lookup");
    const refString = `${resolvedBook} ${resolvedChapter}:${resolvedVerse || 1}`;
    const correctionCheck = realtimeContextResolver.checkCorrection(cleanText, {
      reference: refString,
      verse: resolvedVerse
    });
    let status = isCandidate ? "candidate" : confidence >= 0.95 ? "confirmed" : "candidate";
    if (status === "confirmed" && BibleData.isLoaded()) {
      const exists = BibleData.getVerse(resolvedBook, resolvedChapter, resolvedVerse || 1, "WEB") !== null;
      if (!exists) status = "candidate";
    }
    tracker.split("confidence");
    if (resolvedBook && resolvedChapter) {
      if (status === "confirmed") {
        realtimeContextResolver.updateScriptureContext({
          book: resolvedBook,
          chapter: resolvedChapter,
          verse: resolvedVerse || 1,
          reference: refString
        });
      } else {
        realtimeContextResolver.setChapterContext(resolvedBook, resolvedChapter);
      }
    }
    tracker.split("event");
    const metricRecord = tracker.finish({
      reference: refString,
      method: matchMethod,
      confidence
    });
    return {
      id: "det_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      reference: refString,
      book: resolvedBook,
      chapter: resolvedChapter,
      verse: resolvedVerse || 1,
      translation: verseObj ? verseObj.translation || "WEB" : "WEB",
      text: verseObj ? verseObj.text : "",
      // reference detected; text not in the bundled Bible
      confidence: parseFloat((confidence * 100).toFixed(1)),
      method: matchMethod,
      type: matchMethod.replace(/_/g, " "),
      status,
      timestamp: (/* @__PURE__ */ new Date()).toLocaleTimeString(),
      transcriptSegmentId: segmentId,
      isCorrection: correctionCheck.isCorrection,
      supersededRef: correctionCheck.supersededRef,
      telemetry: metricRecord
    };
  }
};

// src/features/ai/microNoteEngine.js
var MicroNoteEngine = class {
  /**
   * Fast rule-based micro-note extraction
   * @param {string} text Pulpit speech text segment
   * @param {string} sourceSegmentId
   * @returns {Object|null} Micro-note event or null
   */
  static extractMicroEvent(text, sourceSegmentId = null) {
    if (!text || text.trim().length < 8) return null;
    const clean = text.trim();
    const lower = clean.toLowerCase();
    const now = (/* @__PURE__ */ new Date()).toLocaleTimeString();
    const id = "evt_note_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    if (/\b(turn with me|open your bible|in the book of|chapter|verse|scripture says|as it is written|psalm|romans|genesis|matthew|john|corinthians|hebrews|proverbs|isaiah|ephesians|philippians)\b/i.test(lower)) {
      return {
        id,
        type: "SCRIPTURE_ANCHOR",
        category: "Scripture Reference",
        text: clean,
        sourceSegmentId,
        confidence: 0.98,
        status: "CONFIRMED",
        timestamp: now
      };
    }
    if (clean.endsWith("?") || /\b(how can you|why do we|who told you|where is your|what did god|how do you|why is it)\b/i.test(lower)) {
      return {
        id,
        type: "QUESTION",
        category: "Rhetorical Question",
        text: clean,
        sourceSegmentId,
        confidence: 0.95,
        status: "CONFIRMED",
        timestamp: now
      };
    }
    if (/\b(i declare|i prophesy|in the name of jesus|receive it|god is releasing|let there be|father we pray|lord we ask|we give you glory|be healed|no weapon formed|amen)\b/i.test(lower)) {
      const isPrayer = lower.includes("pray") || lower.includes("father") || lower.includes("lord we");
      return {
        id,
        type: isPrayer ? "PRAYER" : "DECLARATION",
        category: isPrayer ? "Corporate Prayer" : "Prophetic Declaration",
        text: clean,
        sourceSegmentId,
        confidence: 0.96,
        status: "CONFIRMED",
        timestamp: now
      };
    }
    if (/\b(you must|write this down|remember this|take note|practice this|this week|go home and|we need to|make sure you|every believer should|stop doing|start doing)\b/i.test(lower)) {
      return {
        id,
        type: "APPLICATION",
        category: "Practical Application",
        text: clean,
        sourceSegmentId,
        confidence: 0.93,
        status: "CONFIRMED",
        timestamp: now
      };
    }
    const pointMatch = lower.match(/\b(point\s+(?:one|two|three|four|five|\d+)|number\s+(?:one|two|three|four|five|\d+)|firstly|secondly|thirdly|the first key|the second principle|lesson number)\b/i);
    if (pointMatch) {
      return {
        id,
        type: "POINT",
        category: "Sermon Outline Point",
        text: clean,
        sourceSegmentId,
        confidence: 0.96,
        status: "CONFIRMED",
        timestamp: now
      };
    }
    if (/\b(faith requires|god is|grace teaches|the truth is|purpose demands|covenant means|crisis reveals|the blood of jesus|salvation is|holiness|spiritual warfare|divine wisdom|battle strateg)\b/i.test(lower)) {
      return {
        id,
        type: "KEY_IDEA",
        category: "Core Insight",
        text: clean,
        sourceSegmentId,
        confidence: 0.92,
        status: "CONFIRMED",
        timestamp: now
      };
    }
    if (clean.length > 20 && clean.length < 130 && /\b(not|never|always|only|cannot|impossible|victory|triumph|breakthrough|power)\b/i.test(lower)) {
      return {
        id,
        type: "QUOTE",
        category: "Pulpit Quote",
        text: clean,
        sourceSegmentId,
        confidence: 0.9,
        status: "CONFIRMED",
        timestamp: now
      };
    }
    if (clean.length >= 18) {
      return {
        id,
        type: "INSIGHT",
        category: "Pulpit Note",
        text: clean,
        sourceSegmentId,
        confidence: 0.88,
        status: "CONFIRMED",
        timestamp: now
      };
    }
    return null;
  }
};

// src/features/ai/groqTranscriber.js
var TRANSCRIBE_RELAY_PATH = "/api/v1/ai/transcribe";
var WHISPER_MODEL = "whisper-large-v3-turbo";
var TRANSCRIBE_CHUNK_MS = 5e3;
var WHISPER_PROMPT = "A church sermon. The preacher calls Bible references like Psalm 114 verse 4, Romans chapter 8 verse 28, Genesis 1 verse 1, John 3 verse 16, and reads verses aloud. Bible books include Genesis, Exodus, Psalms, Proverbs, Isaiah, Jeremiah, Matthew, Mark, Luke, John, Acts, Romans, Corinthians, Galatians, Ephesians, Philippians, Hebrews, Revelation.";
function filenameForBlob(blob) {
  const type = blob && blob.type || "";
  if (type.includes("mp4")) return "sermon-chunk.mp4";
  if (type.includes("ogg")) return "sermon-chunk.ogg";
  if (type.includes("wav")) return "sermon-chunk.wav";
  if (type.includes("mpeg")) return "sermon-chunk.mp3";
  return "sermon-chunk.webm";
}
var GroqTranscriber = class _GroqTranscriber {
  /**
   * @param {object} options
   * @param {() => string} [options.getAuthToken] returns the current church account session token ('' when signed out)
   * @param {string} [options.relayBaseUrl] base URL of the Scrinus server ('' = same origin)
   * @param {(text: string) => void} [options.onFinalText] called with each final transcript segment
   * @param {(result: object) => void} [options.onError] called once when the session fails fatally
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {number} [options.chunkMs] rolling chunk length (default 5000)
   */
  constructor(options = {}) {
    this.getAuthToken = typeof options.getAuthToken === "function" ? options.getAuthToken : () => "";
    this.relayBaseUrl = (options.relayBaseUrl || "").replace(/\/+$/, "");
    this.onFinalText = options.onFinalText || null;
    this.onError = options.onError || null;
    this.fetchImpl = options.fetchImpl || null;
    this.chunkMs = options.chunkMs || TRANSCRIBE_CHUNK_MS;
    this.active = false;
    this.failed = false;
    this.stopping = false;
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
    this.chunkTimer = null;
  }
  /** Absolute URL of the Scrinus transcription relay for this session. */
  relayUrl() {
    return `${this.relayBaseUrl}${TRANSCRIBE_RELAY_PATH}`;
  }
  /** Transcribe one chunk through the platform relay. */
  async transcribeChunk(blob) {
    let authToken = "";
    try {
      authToken = (this.getAuthToken() || "").trim();
    } catch (e) {
      authToken = "";
    }
    return _GroqTranscriber.transcribeBlob(blob, {
      relayUrl: this.relayUrl(),
      authToken,
      fetchImpl: this.fetchImpl || void 0
    });
  }
  /** Build the multipart form body for one audio chunk. */
  static buildFormData(blob) {
    const form = new FormData();
    form.append("file", blob, filenameForBlob(blob));
    form.append("model", WHISPER_MODEL);
    form.append("response_format", "json");
    form.append("temperature", "0");
    form.append("language", "en");
    form.append("prompt", WHISPER_PROMPT);
    return form;
  }
  /** Build the exact fetch arguments for one relay transcription request. */
  static buildRequest(blob, authToken, relayUrl) {
    return {
      url: relayUrl,
      options: {
        method: "POST",
        headers: { Authorization: `Bearer ${(authToken || "").trim()}` },
        body: _GroqTranscriber.buildFormData(blob)
      }
    };
  }
  /**
   * Transcribe one audio chunk through the Scrinus relay. The only
   * credential on the call is the church account session; the server
   * supplies the platform's provider key upstream.
   *
   * @param {object} route { relayUrl: string, authToken: string, fetchImpl?: Function }
   * @returns {Promise<{ok:true, text:string} | {ok:false, code:string, message:string, diagnostic?:string, status?:number}>} — on failure `message` is the stable internal code only; upstream detail lives in `diagnostic` (internal diagnostics channel).
   * Never throws for expected failures and never fabricates text.
   */
  static async transcribeBlob(blob, route = {}) {
    const authToken = (route.authToken || "").trim();
    if (!authToken) {
      return {
        ok: false,
        code: "NO_SESSION",
        message: "NO_SESSION",
        diagnostic: "Cloud transcription: no church account session is available, so no network call was made."
      };
    }
    if (!blob || !blob.size) {
      return { ok: false, code: "EMPTY_CHUNK", message: "EMPTY_CHUNK", diagnostic: "Cloud transcription: empty audio chunk." };
    }
    const doFetch = route.fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    if (!doFetch) {
      return { ok: false, code: "NO_FETCH", message: "NO_FETCH", diagnostic: "Cloud transcription: no network fetch implementation is available in this browser." };
    }
    if (!route.relayUrl) {
      return { ok: false, code: "NO_RELAY", message: "NO_RELAY", diagnostic: "Cloud transcription: no Scrinus server address is configured for the relay." };
    }
    const request = _GroqTranscriber.buildRequest(blob, authToken, route.relayUrl);
    let response;
    try {
      response = await doFetch(request.url, request.options);
    } catch (err) {
      return { ok: false, code: "NETWORK_ERROR", message: "NETWORK_ERROR", diagnostic: `Cloud transcription: could not reach the Scrinus server (${err && err.message || "network error"}).` };
    }
    let data = null;
    try {
      data = await response.json();
    } catch (e) {
    }
    if (!response.ok) {
      const relayCode = data && typeof data.error === "string" ? data.error : null;
      if (relayCode) {
        return { ok: false, code: "RELAY_ERROR", status: response.status, message: "RELAY_ERROR", diagnostic: `Scrinus relay error (HTTP ${response.status}) [${relayCode}]${data && typeof data.message === "string" ? `: ${data.message}` : ""}` };
      }
      const upstreamMessage = data && data.error && typeof data.error === "object" ? data.error.message : null;
      return { ok: false, code: "API_ERROR", status: response.status, message: "API_ERROR", diagnostic: `Transcription provider error (HTTP ${response.status})${upstreamMessage ? `: ${upstreamMessage}` : " with no error message."}` };
    }
    if (!data) {
      return { ok: false, code: "BAD_RESPONSE", message: "BAD_RESPONSE", diagnostic: "Cloud transcription: the relay returned an unreadable response." };
    }
    return { ok: true, text: (data && data.text || "").trim() };
  }
  /**
   * Start rolling-chunk capture on an existing microphone stream.
   * @param {MediaStream} stream
   * @returns {boolean} true if capture started
   */
  start(stream) {
    if (this.active) return true;
    if (typeof MediaRecorder === "undefined") {
      this.fail({
        ok: false,
        code: "UNSUPPORTED",
        message: "UNSUPPORTED",
        diagnostic: "Cloud transcription: this browser does not support MediaRecorder, which audio capture needs."
      });
      return false;
    }
    if (!stream) {
      this.fail({ ok: false, code: "NO_STREAM", message: "NO_STREAM", diagnostic: "Cloud transcription: no microphone stream is available." });
      return false;
    }
    this.stream = stream;
    this.active = true;
    this.failed = false;
    this.stopping = false;
    this.cycleRecorder();
    return true;
  }
  pickMimeType() {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
    for (const candidate of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(candidate)) return candidate;
      } catch (e) {
      }
    }
    return "";
  }
  cycleRecorder() {
    if (!this.active) return;
    const mimeType = this.pickMimeType();
    let recorder;
    try {
      recorder = mimeType ? new MediaRecorder(this.stream, { mimeType }) : new MediaRecorder(this.stream);
    } catch (err) {
      this.fail({ ok: false, code: "RECORDER_ERROR", message: "RECORDER_ERROR", diagnostic: `Cloud transcription: could not start audio recording: ${err && err.message || err}` });
      return;
    }
    this.recorder = recorder;
    this.chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) this.chunks.push(event.data);
    };
    recorder.onstop = async () => {
      const wasStopping = this.stopping;
      this.stopping = false;
      const parts = this.chunks;
      this.chunks = [];
      if (this.active && !wasStopping) this.cycleRecorder();
      if (wasStopping || !parts.length) return;
      const blob = new Blob(parts, { type: recorder.mimeType || mimeType || "audio/webm" });
      if (blob.size < 1e3) return;
      const result = await this.transcribeChunk(blob);
      if (result.ok) {
        if (result.text && this.onFinalText) {
          try {
            this.onFinalText(result.text);
          } catch (e) {
          }
        }
      } else if (result.code !== "EMPTY_CHUNK") {
        this.fail(result);
      }
    };
    try {
      recorder.start();
    } catch (err) {
      this.fail({ ok: false, code: "RECORDER_ERROR", message: "RECORDER_ERROR", diagnostic: `Cloud transcription: could not start audio recording: ${err && err.message || err}` });
      return;
    }
    this.chunkTimer = setTimeout(() => {
      if (this.recorder && this.recorder.state !== "inactive") {
        try {
          this.recorder.stop();
        } catch (e) {
        }
      }
    }, this.chunkMs);
  }
  /** Fatal failure: stop the session and report exactly once. */
  fail(result) {
    if (this.failed) return;
    this.failed = true;
    this.stop();
    if (this.onError) {
      try {
        this.onError(result);
      } catch (e) {
      }
    }
  }
  /** Stop capture. The in-flight partial chunk is discarded, not transcribed. */
  stop() {
    this.active = false;
    if (this.chunkTimer) {
      clearTimeout(this.chunkTimer);
      this.chunkTimer = null;
    }
    if (this.recorder && this.recorder.state !== "inactive") {
      this.stopping = true;
      try {
        this.recorder.stop();
      } catch (e) {
        this.stopping = false;
      }
    }
    this.recorder = null;
    this.stream = null;
  }
};

// src/features/ai/assemblyAiTranscriber.js
var ASSEMBLYAI_TOKEN_PATH = "/api/v1/ai/assemblyai/token";
var ASSEMBLYAI_WS_BASE_URL = "wss://streaming.assemblyai.com/v3/ws";
var ASSEMBLYAI_STREAMING_MODEL = "assemblyai-stt-3-7-realtime";
var ASSEMBLYAI_SAMPLE_RATE = 16e3;
var ASSEMBLYAI_TOKEN_TTL_SECONDS = 3600;
var ASSEMBLYAI_KEYTERMS = [
  "Genesis",
  "Exodus",
  "Leviticus",
  "Numbers",
  "Deuteronomy",
  "Joshua",
  "Judges",
  "Ruth",
  "Samuel",
  "Kings",
  "Chronicles",
  "Ezra",
  "Nehemiah",
  "Esther",
  "Job",
  "Psalm",
  "Psalms",
  "Proverbs",
  "Ecclesiastes",
  "Isaiah",
  "Jeremiah",
  "Lamentations",
  "Ezekiel",
  "Daniel",
  "Hosea",
  "Joel",
  "Amos",
  "Obadiah",
  "Jonah",
  "Micah",
  "Nahum",
  "Habakkuk",
  "Zephaniah",
  "Haggai",
  "Zechariah",
  "Malachi",
  "Matthew",
  "Mark",
  "Luke",
  "John",
  "Acts",
  "Romans",
  "Corinthians",
  "Galatians",
  "Ephesians",
  "Philippians",
  "Colossians",
  "Thessalonians",
  "Timothy",
  "Titus",
  "Philemon",
  "Hebrews",
  "James",
  "Peter",
  "Jude",
  "Revelation",
  "verse",
  "chapter",
  "scripture"
];
var AssemblyAITranscriber = class _AssemblyAITranscriber {
  /**
   * @param {object} options
   * @param {() => string} [options.getAuthToken] returns the current church account session token ('' when signed out)
   * @param {string} [options.relayBaseUrl] base URL of the Scrinus server ('' = same origin)
   * @param {(text: string) => void} [options.onFinalText] called with each final transcript segment
   * @param {(result: object) => void} [options.onError] called once when the session fails fatally
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {Function} [options.webSocketImpl] WebSocket constructor (injectable for tests)
   * @param {Function} [options.audioContextImpl] AudioContext constructor (injectable for tests)
   */
  constructor(options = {}) {
    this.getAuthToken = typeof options.getAuthToken === "function" ? options.getAuthToken : () => "";
    this.relayBaseUrl = (options.relayBaseUrl || "").replace(/\/+$/, "");
    this.onFinalText = options.onFinalText || null;
    this.onError = options.onError || null;
    this.fetchImpl = options.fetchImpl || null;
    this.webSocketImpl = options.webSocketImpl || null;
    this.audioContextImpl = options.audioContextImpl || null;
    this.active = false;
    this.failed = false;
    this.stopping = false;
    this.stream = null;
    this.socket = null;
    this.audioContext = null;
    this.audioSource = null;
    this.audioProcessor = null;
    this._reconnects = 0;
    this._reconnectTimer = null;
    this._openResolve = null;
  }
  /** Absolute URL of the Scrinus token relay for this session. */
  tokenUrl() {
    return `${this.relayBaseUrl}${ASSEMBLYAI_TOKEN_PATH}`;
  }
  /** Build the streaming WebSocket URL for a minted token. */
  static buildSocketUrl(token) {
    const params = new URLSearchParams({
      token,
      sample_rate: String(ASSEMBLYAI_SAMPLE_RATE),
      speech_model: ASSEMBLYAI_STREAMING_MODEL,
      encoding: "pcm_s16le",
      keyterms_prompt: JSON.stringify(ASSEMBLYAI_KEYTERMS)
    });
    return `${ASSEMBLYAI_WS_BASE_URL}?${params.toString()}`;
  }
  /**
   * Mint a short-lived streaming token through the Scrinus relay. The
   * church account session rides in the Authorization header of THIS
   * request (Bearer); the relay mints with the platform's key and the
   * response carries only the token.
   * @returns {Promise<{ok:true, token:string} | {ok:false, code:string, message:string, diagnostic?:string, status?:number}>} — on failure `message` is the stable internal code only; upstream detail lives in `diagnostic` (internal diagnostics channel).
   */
  async mintToken() {
    let authToken = "";
    try {
      authToken = (this.getAuthToken() || "").trim();
    } catch (e) {
      authToken = "";
    }
    if (!authToken) {
      return {
        ok: false,
        code: "NO_SESSION",
        message: "NO_SESSION",
        diagnostic: "Streaming transcription: no church account session is available, so no network call was made."
      };
    }
    const doFetch = this.fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    if (!doFetch) {
      return { ok: false, code: "NO_FETCH", message: "NO_FETCH", diagnostic: "Streaming transcription: no network fetch implementation is available in this browser." };
    }
    let response;
    try {
      response = await doFetch(this.tokenUrl(), {
        method: "POST",
        headers: { Authorization: `Bearer ${authToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ expires_in_seconds: ASSEMBLYAI_TOKEN_TTL_SECONDS })
      });
    } catch (err) {
      return { ok: false, code: "NETWORK_ERROR", message: "NETWORK_ERROR", diagnostic: `Streaming token mint: could not reach the Scrinus server (${err && err.message || "network error"}).` };
    }
    let data = null;
    try {
      data = await response.json();
    } catch (e) {
    }
    if (!response.ok) {
      const upstreamDetail = data && typeof data.error === "string" ? data.error : data && typeof data.message === "string" ? data.message : null;
      const relayMessage = data && typeof data.message === "string" ? data.message : null;
      return {
        ok: false,
        code: "TOKEN_ERROR",
        status: response.status,
        message: "TOKEN_ERROR",
        diagnostic: `Streaming token request failed (HTTP ${response.status})${upstreamDetail ? `: ${upstreamDetail}` : ""}${relayMessage && relayMessage !== upstreamDetail ? ` \u2014 ${relayMessage}` : ""}`
      };
    }
    const token = data && typeof data.token === "string" ? data.token.trim() : "";
    if (!token) {
      return { ok: false, code: "BAD_RESPONSE", message: "BAD_RESPONSE", diagnostic: "Streaming token mint: the Scrinus server answered the token request without a token." };
    }
    return { ok: true, token };
  }
  _socketCtor() {
    if (this.webSocketImpl) return this.webSocketImpl;
    if (typeof WebSocket !== "undefined") return WebSocket;
    if (typeof window !== "undefined" && window.WebSocket) return window.WebSocket;
    return null;
  }
  _audioContextCtor() {
    if (this.audioContextImpl) return this.audioContextImpl;
    if (typeof AudioContext !== "undefined") return AudioContext;
    if (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext)) {
      return window.AudioContext || window.webkitAudioContext;
    }
    return null;
  }
  /**
   * Start streaming on an existing microphone stream.
   * @param {MediaStream} stream
   * @returns {Promise<boolean>} true if the stream is live
   */
  async start(stream) {
    if (this.active) return true;
    if (!stream) {
      this.fail({ ok: false, code: "NO_STREAM", message: "NO_STREAM", diagnostic: "Streaming transcription: no microphone stream is available." });
      return false;
    }
    if (!this._socketCtor()) {
      this.fail({ ok: false, code: "UNSUPPORTED", message: "UNSUPPORTED", diagnostic: "Streaming transcription: this browser does not support WebSocket, which streaming needs." });
      return false;
    }
    if (!this._audioContextCtor()) {
      this.fail({ ok: false, code: "UNSUPPORTED", message: "UNSUPPORTED", diagnostic: "Streaming transcription: this browser does not support WebAudio, which streaming needs to prepare the microphone audio." });
      return false;
    }
    this.stream = stream;
    this.active = true;
    this.failed = false;
    this.stopping = false;
    this._reconnects = 0;
    const opened = await this._connect();
    return opened;
  }
  /** Mint a token and open the streaming socket. Resolves true on open. */
  async _connect() {
    const minted = await this.mintToken();
    if (!this.active) return false;
    if (!minted.ok) {
      this.fail(minted);
      return false;
    }
    const SocketCtor = this._socketCtor();
    let socket;
    try {
      socket = new SocketCtor(_AssemblyAITranscriber.buildSocketUrl(minted.token));
    } catch (err) {
      this.fail({ ok: false, code: "WS_ERROR", message: "WS_ERROR", diagnostic: `Streaming transcription stream: could not open the stream: ${err && err.message || err}` });
      return false;
    }
    this.socket = socket;
    if ("binaryType" in socket) {
      try {
        socket.binaryType = "arraybuffer";
      } catch (e) {
      }
    }
    const opened = new Promise((resolve) => {
      this._openResolve = resolve;
    });
    socket.onopen = () => {
      this._reconnects = 0;
      this._startAudioPump();
      if (this._openResolve) {
        const resolve = this._openResolve;
        this._openResolve = null;
        resolve(true);
      }
    };
    socket.onmessage = (event) => this._handleMessage(event);
    socket.onerror = () => {
      if (!this.active || this.stopping) return;
      if (this._openResolve) {
        this.fail({ ok: false, code: "WS_ERROR", message: "WS_ERROR", diagnostic: "Streaming transcription stream: the stream reported an error before it opened." });
      }
    };
    socket.onclose = () => {
      if (this._openResolve) {
        const resolve = this._openResolve;
        this._openResolve = null;
        resolve(false);
      }
      this._handleUnexpectedClose();
    };
    return opened;
  }
  _handleMessage(event) {
    let data = null;
    try {
      data = JSON.parse(typeof event.data === "string" ? event.data : "");
    } catch (e) {
      return;
    }
    if (!data || typeof data !== "object") return;
    let finalText = "";
    if (data.type === "Turn" && data.end_of_turn === true) {
      finalText = (data.transcript || "").trim();
    } else if (data.message_type === "FinalTranscript") {
      finalText = (data.text || "").trim();
    } else if (data.type === "Termination") {
      this._handleUnexpectedClose();
      return;
    }
    if (finalText && this.onFinalText) {
      try {
        this.onFinalText(finalText);
      } catch (e) {
      }
    }
  }
  _handleUnexpectedClose() {
    if (!this.active || this.stopping || this.failed) return;
    this._teardownAudioPump();
    if (this._reconnects >= 3) {
      this.fail({ ok: false, code: "STREAM_CLOSED", message: "STREAM_CLOSED", diagnostic: "Streaming transcription stream: the stream closed and reconnecting failed after 3 attempts." });
      return;
    }
    this._reconnects += 1;
    if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (!this.active || this.stopping || this.failed) return;
      this._connect().then((opened) => {
        if (!opened && this.active && !this.failed) this._handleUnexpectedClose();
      });
    }, 1e3);
  }
  /** Convert the mic stream to 16 kHz PCM frames and stream them. */
  _startAudioPump() {
    this._teardownAudioPump();
    const AudioCtor = this._audioContextCtor();
    if (!AudioCtor || !this.stream || !this.socket) return;
    let ctx;
    try {
      ctx = new AudioCtor();
    } catch (e) {
      return;
    }
    this.audioContext = ctx;
    if (typeof ctx.resume === "function") {
      try {
        ctx.resume();
      } catch (e) {
      }
    }
    try {
      const source = ctx.createMediaStreamSource(this.stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (event) => {
        if (!this.socket || this.socket.readyState !== 1) return;
        try {
          const input = event.inputBuffer.getChannelData(0);
          const pcm = _AssemblyAITranscriber.floatTo16BitPCM(
            _AssemblyAITranscriber.downsampleBuffer(input, ctx.sampleRate || 48e3, ASSEMBLYAI_SAMPLE_RATE)
          );
          this.socket.send(pcm.buffer);
        } catch (e) {
        }
      };
      source.connect(processor);
      if (ctx.destination) processor.connect(ctx.destination);
      this.audioSource = source;
      this.audioProcessor = processor;
    } catch (e) {
    }
  }
  _teardownAudioPump() {
    if (this.audioProcessor) {
      try {
        this.audioProcessor.disconnect();
      } catch (e) {
      }
      this.audioProcessor.onaudioprocess = null;
      this.audioProcessor = null;
    }
    if (this.audioSource) {
      try {
        this.audioSource.disconnect();
      } catch (e) {
      }
      this.audioSource = null;
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch (e) {
      }
      this.audioContext = null;
    }
  }
  /** Downsample a Float32 channel buffer to the target sample rate. */
  static downsampleBuffer(buffer, inputRate, outputRate) {
    if (!buffer || !buffer.length) return new Float32Array(0);
    if (inputRate === outputRate) return Float32Array.from(buffer);
    if (inputRate < outputRate) return Float32Array.from(buffer);
    const ratio = inputRate / outputRate;
    const outLength = Math.round(buffer.length / ratio);
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(Math.floor((i + 1) * ratio), buffer.length);
      let sum = 0;
      for (let j = start; j < end; j++) sum += buffer[j];
      out[i] = end > start ? sum / (end - start) : buffer[start] || 0;
    }
    return out;
  }
  /** Convert Float32 samples (-1..1) to 16-bit PCM samples. */
  static floatTo16BitPCM(float32) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i] || 0));
      out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    }
    return out;
  }
  /** Fatal failure: stop the session and report exactly once. */
  fail(result) {
    if (this.failed) return;
    this.failed = true;
    this.stop();
    if (this.onError) {
      try {
        this.onError(result);
      } catch (e) {
      }
    }
  }
  /** Stop streaming. Sends the provider's terminate message first. */
  stop() {
    this.active = false;
    this.stopping = true;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._openResolve) {
      const resolve = this._openResolve;
      this._openResolve = null;
      resolve(false);
    }
    this._teardownAudioPump();
    if (this.socket) {
      const socket = this.socket;
      this.socket = null;
      try {
        if (socket.readyState === 1) socket.send(JSON.stringify({ type: "Terminate" }));
      } catch (e) {
      }
      try {
        socket.close();
      } catch (e) {
      }
    }
    this.stream = null;
  }
};

// src/features/ai/songDetector.js
var SongDetector = class {
  /**
   * The library's section model is { name, lyrics: string } (Songs view,
   * intake filer, Studio). An older { label, lines: [] } shape is still
   * tolerated so synced/legacy rows can't crash detection — this detector
   * previously read sec.lines unguarded and threw on every real song.
   */
  static sectionLines(sec) {
    if (!sec) return [];
    if (Array.isArray(sec.lines)) return sec.lines.map((l) => String(l || ""));
    return String(sec.lyrics || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  }
  static sectionLabel(sec) {
    return sec && (sec.name || sec.label) || "Lyrics";
  }
  /**
   * Scans a text snippet against the song library.
   * @param {string} text
   * @returns {Promise<Object|null>} Detected song match or null
   */
  static async detectSongFromText(text) {
    if (!text || text.trim().length < 8) return null;
    const lower = text.toLowerCase();
    const songs = await db.getAll(TABLE_NAMES.SONGS);
    if (!songs || songs.length === 0) return null;
    let bestMatch = null;
    let highestScore = 0;
    for (const song of songs) {
      const title = String(song.title || "");
      if (title && lower.includes(title.toLowerCase())) {
        return {
          song,
          confidence: 99.2,
          matchedPhrase: title,
          matchedSection: (song.sections || [])[0] || null
        };
      }
      if (song.sections && Array.isArray(song.sections)) {
        for (const sec of song.sections) {
          const lines = this.sectionLines(sec).map((l) => l.toLowerCase());
          for (const line of lines) {
            if (line.length >= 10 && (lower.includes(line) || this.calculateSimilarity(lower, line) > 0.75)) {
              const score = lower.includes(line) ? 97.8 : 88.5;
              if (score > highestScore) {
                highestScore = score;
                bestMatch = {
                  song,
                  confidence: score,
                  matchedPhrase: line,
                  matchedSection: sec
                };
              }
            }
          }
        }
      }
    }
    return bestMatch;
  }
  static calculateSimilarity(str1, str2) {
    const s1 = str1.toLowerCase().replace(/[^\w\s]/g, "");
    const s2 = str2.toLowerCase().replace(/[^\w\s]/g, "");
    const words1 = new Set(s1.split(/\s+/));
    const words2 = new Set(s2.split(/\s+/));
    let intersection = 0;
    for (const w of words2) {
      if (words1.has(w)) intersection++;
    }
    return 2 * intersection / (words1.size + words2.size || 1);
  }
  /**
   * Cues the detected song directly into the Preview broadcast stage.
   * @param {Object} songMatch
   */
  static cueSong(songMatch) {
    if (!songMatch || !songMatch.song) return;
    const s = songMatch.song;
    const sec = songMatch.matchedSection || (s.sections || [])[0] || { name: "Lyrics", lyrics: "" };
    const label = this.sectionLabel(sec);
    const lines = this.sectionLines(sec);
    liveStore.setPreview({
      type: "song",
      title: s.title,
      subtitle: `${s.artist || "Worship"} \xB7 ${label}`,
      content: lines.join("\n"),
      reference: `${s.title} (${label})`,
      songId: s.id,
      sectionIndex: 0
    });
    eventBus.emit("toast:notify", {
      type: "success",
      title: "Worship Song Cued",
      message: `Cued "${s.title}" (${label}) in Preview Stage.`
    });
  }
};

// src/features/ai/speechEngine.js
var FILLER_PHRASES = /* @__PURE__ */ new Set([
  "thank you",
  "thank you for watching",
  "thanks for watching",
  "thank you for watching this video",
  "thank you so much for watching",
  "thanks for watching this video",
  "please subscribe",
  "like and subscribe",
  "subscribe"
]);
function normalizeFillerText(text) {
  return (text || "").toLowerCase().replace(/[^\w\s]/g, "").replace(/\s+/g, " ").trim();
}
var FillerRunGuard = class {
  constructor() {
    this.inRun = false;
  }
  /** True when `text` is a filler segment continuing a filler run. */
  isFillerRepeat(text) {
    const isFiller = FILLER_PHRASES.has(normalizeFillerText(text));
    if (!isFiller) {
      this.inRun = false;
      return false;
    }
    if (this.inRun) return true;
    this.inRun = true;
    return false;
  }
  reset() {
    this.inRun = false;
  }
};
var SpeechEngine = class {
  constructor() {
    this.recognition = null;
    this.audioContext = null;
    this.analyser = null;
    this.vuLevel = 0;
    this.deepLaneDebounceTimer = null;
    this.groq = null;
    this.assemblyai = null;
    this.micStream = null;
    this.usingGroq = false;
    this.usingAssemblyAi = false;
    this.lastInterimProcessed = "";
    this._prevFinalText = "";
    this._fillerGuard = new FillerRunGuard();
    this.initSpeechRecognition();
  }
  /**
   * Acquire the microphone, honouring the input device the operator picked
   * in Settings → Audio (stored in appStore settings). Falls back to the
   * default device if the saved one is gone.
   */
  async _getMicStream() {
    let deviceId = "";
    try {
      deviceId = appStore.getState().settings?.audioInputDeviceId || "";
    } catch (e) {
    }
    if (deviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } } });
      } catch (e) {
      }
    }
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
  /** The operator's chosen listening source (Settings → Audio). */
  _selectedAudioSource() {
    try {
      return appStore.getState().settings?.audioSource || "microphone";
    } catch (e) {
      return "microphone";
    }
  }
  /**
   * Acquire the input stream for the chosen listening source
   * (PRD v1 §5.2 — one source at a time, by construction):
   * - 'microphone': the mic path above (the picked device, else the
   *   default).
   * - 'system': this computer's sound — the desktop app's loopback
   *   capture of everything the machine plays, fed to the SAME
   *   transcription ingestion as the mic. A sermon video played on
   *   this computer is then heard from its own clean audio instead
   *   of through a microphone across the room. Desktop only: when
   *   the capture is unavailable (web, or the shell refused), the
   *   operator is told plainly and the microphone is used instead —
   *   never a silent substitution.
   * Sets this._activeAudioSource to the source actually acquired.
   */
  async _getInputStream() {
    this._activeAudioSource = "microphone";
    if (this._selectedAudioSource() !== "system") {
      return this._getMicStream();
    }
    const stream = await DesktopBridge.getSystemSoundStream();
    if (stream) {
      this._activeAudioSource = "system";
      return stream;
    }
    aiStore.setSessionNotice({
      kind: "warning",
      text: DesktopBridge.isDesktop() ? "This computer\u2019s sound could not be captured, so listening is using the microphone instead. Make sure sound is playing on this computer, then stop and restart listening." : "This computer\u2019s sound can only be captured in the Scrinus Windows app, so listening is using the microphone instead."
    });
    eventBus.emit("toast:notify", {
      type: "warning",
      title: "Computer Sound Unavailable",
      message: DesktopBridge.isDesktop() ? "System sound capture failed, so the microphone is being used instead." : "System sound needs the Scrinus Windows app; the microphone is being used instead."
    });
    return this._getMicStream();
  }
  initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      try {
        this.recognition = new SpeechRecognition();
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.maxAlternatives = 1;
        this.recognition.lang = "en-US";
        this.recognition.onresult = (event) => {
          this._errorStreak = 0;
          const asrEmitTime = performance.now();
          let interimText = "";
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            const res = event.results[i];
            const transcript = res[0].transcript;
            if (res.isFinal) {
              const text = transcript.trim();
              const confidence = res[0].confidence || 0.96;
              if (text) {
                this.handleFinalTranscript(text, confidence, asrEmitTime);
              }
            } else {
              interimText += transcript;
            }
          }
          if (interimText.trim()) {
            this.handleInterimTranscript(interimText.trim(), asrEmitTime);
          }
        };
        this.recognition.onend = () => {
          if (aiStore.isListening) {
            try {
              this.recognition.start();
            } catch (e) {
            }
          }
        };
        this.recognition.onerror = (err) => {
          if (err.error !== "no-speech") {
          }
          if (!aiStore.isListening) return;
          if (err.error === "not-allowed") {
            aiStore.setSessionNotice({
              kind: "error",
              text: "Microphone permission was denied, so listening stopped. Allow microphone access for this site, then start listening again."
            });
            aiStore.setListening(false);
            return;
          }
          this._errorStreak = (this._errorStreak || 0) + 1;
          if (this._errorStreak >= 10) {
            this._errorStreak = 0;
            aiStore.setSessionNotice({
              kind: "error",
              text: "The speech service kept failing, so listening was turned off. Check the microphone and connection, then start listening again."
            });
            aiStore.setListening(false);
            eventBus.emit("toast:notify", {
              type: "warning",
              title: "Speech Recognition Stopped",
              message: "The speech service kept failing, so listening was turned off. Check the microphone and connection, then start listening again."
            });
            return;
          }
          setTimeout(() => {
            if (aiStore.isListening) {
              try {
                this.recognition.start();
              } catch (e) {
              }
            }
          }, 300);
        };
      } catch (e) {
      }
    }
  }
  /**
   * LANE A: Ultra-low-latency interim token handling.
   * Feeds partial tokens into ScriptureDetector without waiting for sentence completion.
   * @param {string} text
   * @param {number} [asrEmitTimestamp]
   */
  async handleInterimTranscript(text, asrEmitTimestamp = null) {
    if (!text) return;
    aiStore.setInterimTranscript(text);
    if (text === this.lastInterimProcessed) return;
    this.lastInterimProcessed = text;
    if (text.length >= 6) {
      try {
        const detected = await ScriptureDetector.analyzeText(text, null, asrEmitTimestamp);
        if (detected && detected.confidence >= 85) {
          aiStore.addDetectedScripture(detected);
        }
      } catch (e) {
      }
    }
  }
  /**
   * LANE A: Real-time final transcript handler (<300ms P95 SLA).
   * Fans out concurrently to ScriptureDetector, MicroNoteEngine, Immediate Notes, and Presentation event.
   * Then schedules Lane B in the background.
   * @param {string} text
   * @param {number} confidence
   * @param {number} [asrEmitTimestamp]
   */
  async handleFinalTranscript(text, confidence, asrEmitTimestamp = null) {
    const cleanText = (text || "").trim();
    if (!cleanText) return;
    if (this._fillerGuard.isFillerRepeat(cleanText)) return;
    this.lastInterimProcessed = "";
    aiStore.setInterimTranscript("");
    const timestamp = (/* @__PURE__ */ new Date()).toLocaleTimeString();
    const segment = {
      id: "seg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      text: cleanText,
      timestamp,
      speaker: "Senior Pastor",
      confidence: confidence || 0.96
    };
    aiStore.addTranscriptSegment(segment);
    const laneAPromises = [
      // Fanout A: Scripture Detection & Presentation Event.
      // Two-segment rolling window (2026-12-05): chunked cloud finals arrive in
      // ~5s chunks, so a reference called across a chunk boundary
      // ("Open your Bible to Romans" | "chapter eight verse
      // twenty-eight") exists in NEITHER chunk alone. Detection reads
      // this segment, then — when a previous final segment exists —
      // the two joined together. aiStore dedupes by reference string,
      // so a reference found by both reads (or re-found when the next
      // window overlaps it) is merged, never inserted twice.
      (async () => {
        const detected = await ScriptureDetector.analyzeText(cleanText, segment.id, asrEmitTimestamp);
        if (detected) {
          aiStore.addDetectedScripture(detected);
        }
        if (this._prevFinalText) {
          const windowDetected = await ScriptureDetector.analyzeText(
            `${this._prevFinalText} ${cleanText}`,
            segment.id,
            asrEmitTimestamp
          );
          if (windowDetected) {
            aiStore.addDetectedScripture(windowDetected);
          }
        }
        this._prevFinalText = cleanText;
      })().catch((e) => void 0),
      // Fanout B: Sub-300ms Micro-Note Extraction
      Promise.resolve().then(() => {
        const microEvent = MicroNoteEngine.extractMicroEvent(cleanText, segment.id);
        if (microEvent) {
          aiStore.addMicroNoteEvent(microEvent);
        }
      }),
      // Fanout C: Immediate Lane A Sermon Notes (<1ms in-memory update)
      Promise.resolve().then(() => {
        const updatedNotes = SermonIntelligence.generateNotes(aiStore.transcriptSegments);
        aiStore.setNotes(updatedNotes);
      }),
      // Fanout D: Song Detector (In-memory scan)
      SongDetector.detectSongFromText(cleanText).then((detectedSong) => {
        if (detectedSong) {
          aiStore.addDetectedSong(detectedSong);
        }
      }).catch(() => {
      })
    ];
    await Promise.all(laneAPromises);
    this.scheduleLaneBProcessing();
  }
  /**
   * LANE B: Debounced asynchronous sermon intelligence pipeline.
   * Executes deep notes generation, rolling sermon summary, and structural analysis.
   */
  scheduleLaneBProcessing() {
    if (this.deepLaneDebounceTimer) {
      clearTimeout(this.deepLaneDebounceTimer);
    }
    this.deepLaneDebounceTimer = setTimeout(() => {
      try {
        const allSegments = aiStore.transcriptSegments;
        if (allSegments.length > 0) {
          const updatedNotes = SermonIntelligence.generateNotes(allSegments);
          aiStore.setNotes(updatedNotes);
          const updatedSummary = SermonIntelligence.generateSummary(allSegments);
          aiStore.setSummary(updatedSummary);
        }
      } catch (e) {
      }
    }, 1200);
  }
  // Releases any previously acquired mic stream / AudioContext. start()
  // paths call this before acquiring fresh ones, so a restart can never
  // leak the old stream or stack AudioContexts (audit 2026-12-04).
  _releaseMicResources() {
    if (this.micStream) {
      try {
        this.micStream.getTracks().forEach((track) => track.stop());
      } catch (e) {
      }
      this.micStream = null;
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch (e) {
      }
      this.audioContext = null;
    }
    this.analyser = null;
  }
  async start() {
    if (this._starting) return;
    this._starting = true;
    try {
      await this._start();
    } finally {
      this._starting = false;
    }
  }
  /**
   * Which cloud listening engines the platform has switched on,
   * reported by the Scrinus server ({ chunked, streaming } booleans).
   * Null when unknown — signed out, or the server could not be asked —
   * in which case listening uses the built-in engine. The app never
   * holds a provider key; the server supplies the platform's keys
   * behind its relays.
   */
  async _platformEngines() {
    const session = AccountsClient.getSession();
    if (!session?.token) return null;
    try {
      const data = await AccountsClient.request("/ai/integrations/status");
      return data && data.configured || null;
    } catch (e) {
      return null;
    }
  }
  async _start() {
    const engines = await this._platformEngines();
    this._engineFallbackHandled = false;
    if (engines?.chunked) {
      const chunkedStarted = await this.startGroq();
      if (chunkedStarted || this._engineFallbackHandled) return;
    }
    if (engines?.streaming) {
      const streamingStarted = await this.startAssemblyAi();
      if (streamingStarted || this._engineFallbackHandled) return;
    }
    let hasNativeRecognition = false;
    if (this.recognition) {
      try {
        this.recognition.start();
        hasNativeRecognition = true;
      } catch (e) {
        hasNativeRecognition = true;
      }
    }
    let hasMicStream = false;
    try {
      if (navigator.mediaDevices && (navigator.mediaDevices.getUserMedia || navigator.mediaDevices.getDisplayMedia)) {
        this._releaseMicResources();
        const stream = await this._getInputStream();
        this.micStream = stream;
        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const source = this.audioContext.createMediaStreamSource(stream);
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 64;
        source.connect(this.analyser);
        this.startVUPolling();
        hasMicStream = true;
      }
    } catch (e) {
    }
    if (!hasMicStream) {
      this.vuLevel = 0;
      eventBus.emit("audio:vu", 0);
    }
    if (this._activeAudioSource === "system") {
      recordDiagnostic("transcription", "Built-in engine cannot hear system sound", "Engine=browser (built-in speech engine); the operator selected the system-sound source, which only the cloud transcription engines can consume. Listening fell back to the microphone.");
      aiStore.setSessionNotice({
        kind: "warning",
        text: "Listening is using the microphone for this session \u2014 the built-in engine cannot hear this computer\u2019s sound directly. Ask your admin to check the AI settings if you need system-sound transcription."
      });
    }
    if (!hasNativeRecognition && !this.recognition) {
      eventBus.emit("toast:notify", {
        type: "warning",
        title: "Microphone / Web Speech Notice",
        message: "Web Speech API is supported on Google Chrome, Edge, and Chromium browsers. Ensure microphone permissions are allowed."
      });
    }
  }
  /**
   * Chunked cloud path: capture the microphone with MediaRecorder and
   * send rolling ~5s chunks through the Scrinus relay to the
   * platform's transcription service. Final transcript text enters the
   * exact same pipeline as browser-engine finals
   * (handleFinalTranscript).
   * @returns {Promise<boolean>} true if cloud capture is running
   */
  async startGroq() {
    if (!navigator.mediaDevices || typeof MediaRecorder === "undefined" || this._selectedAudioSource() !== "system" && !navigator.mediaDevices.getUserMedia) {
      recordDiagnostic("transcription", "Cloud transcription unavailable in this browser", "Engine=chunked cloud; MediaRecorder/mediaDevices unavailable. Listening fell back to the built-in engine for this session.");
      eventBus.emit("toast:notify", {
        type: "warning",
        title: "Transcription Unavailable",
        message: "This browser cannot record audio for transcription. Listening with the built-in engine for now."
      });
      return false;
    }
    let stream;
    try {
      stream = await this._getInputStream();
    } catch (e) {
      recordDiagnostic("transcription", "Audio capture failed before cloud transcription started", `Engine=chunked cloud; source=${this._selectedAudioSource()}; ${e && e.message || e}`);
      eventBus.emit("toast:notify", {
        type: "danger",
        title: "Audio Access Denied",
        message: this._selectedAudioSource() === "system" ? "Transcription could not capture this computer\u2019s sound or the microphone fallback. Check the sound output and microphone permission, then try again." : "Transcription needs microphone permission. Allow microphone access and try again."
      });
      return false;
    }
    this._releaseMicResources();
    this.micStream = stream;
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const source = this.audioContext.createMediaStreamSource(stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 64;
      source.connect(this.analyser);
      this.startVUPolling();
    } catch (e) {
    }
    this.groq = new GroqTranscriber({
      // Platform service (2026-12-06): chunks go to the Scrinus server
      // relay carrying the church account session; the server supplies
      // the platform's provider key. The app holds no provider key.
      getAuthToken: () => AccountsClient.getSession()?.token || "",
      relayBaseUrl: resolveAccountsBaseUrl(),
      onFinalText: (text) => {
        if (!aiStore.isListening) return;
        this.handleFinalTranscript(text, void 0, performance.now());
      },
      onError: (result) => this.handleGroqError(result)
    });
    const started = this.groq.start(stream);
    this.usingGroq = started;
    if (started) {
      recordDiagnostic("transcription", "Cloud transcription session started", `Engine=chunked cloud; path=platform relay; source=${this._activeAudioSource || "microphone"}`);
      eventBus.emit("toast:notify", {
        type: "success",
        title: "Listening Is On",
        message: this._activeAudioSource === "system" ? "Listening is on \u2014 this computer\u2019s sound is being written as it is played." : "Listening is on \u2014 words are being written as they are spoken."
      });
    }
    return started;
  }
  /**
   * A chunked cloud session failed fatally (platform key rejected,
   * API error, network down). Tell the operator plainly and fall back
   * to the browser speech engine so the service is never left without
   * transcription in silence.
   */
  handleGroqError(result) {
    this._engineFallbackHandled = true;
    recordDiagnostic("transcription", "Cloud transcription stopped", `Engine=chunked cloud; code=${result && result.code || ""}; status=${result && result.status || ""}; diagnostic=${result && (result.diagnostic || result.message) || "no detail"}`);
    this.groq = null;
    this.usingGroq = false;
    if (!aiStore.isListening) return;
    if (this.recognition) {
      aiStore.setSessionNotice({
        kind: "warning",
        text: "Transcription paused \u2014 check your connection, or ask your admin to check the AI settings. Listening switched to the built-in engine for this session."
      });
      eventBus.emit("toast:notify", {
        type: "danger",
        title: "Transcription Paused",
        message: "Listening switched to the built-in engine for this session."
      });
      try {
        this.recognition.start();
      } catch (e) {
      }
    } else {
      aiStore.setSessionNotice({
        kind: "error",
        text: "Transcription paused \u2014 check your connection, or ask your admin to check the AI settings. This browser has no built-in engine to fall back to, so listening stopped."
      });
      aiStore.setListening(false);
      eventBus.emit("toast:notify", {
        type: "warning",
        title: "Transcription Stopped",
        message: "Transcription stopped and no built-in engine is available in this browser. Listening was turned off."
      });
    }
  }
  /**
   * Streaming cloud path: stream the microphone live to the
   * platform's streaming transcription service. A short-lived
   * streaming token is minted through the Scrinus server relay with
   * the platform's key — the app presents its church account session
   * and never holds a provider key. End-of-turn final transcripts
   * enter the exact same pipeline as browser-engine finals
   * (handleFinalTranscript).
   * @returns {Promise<boolean>} true if streaming is running
   */
  async startAssemblyAi() {
    if (!navigator.mediaDevices || typeof WebSocket === "undefined" || this._selectedAudioSource() !== "system" && !navigator.mediaDevices.getUserMedia) {
      recordDiagnostic("transcription", "Streaming transcription unavailable in this browser", "Engine=streaming cloud; WebSocket/mediaDevices unavailable. Listening fell back to the built-in engine for this session.");
      eventBus.emit("toast:notify", {
        type: "warning",
        title: "Transcription Unavailable",
        message: "This browser cannot stream audio for transcription. Listening with the built-in engine for now."
      });
      return false;
    }
    let stream;
    try {
      stream = await this._getInputStream();
    } catch (e) {
      recordDiagnostic("transcription", "Audio capture failed before streaming transcription started", `Engine=streaming cloud; source=${this._selectedAudioSource()}; ${e && e.message || e}`);
      eventBus.emit("toast:notify", {
        type: "danger",
        title: "Audio Access Denied",
        message: this._selectedAudioSource() === "system" ? "Transcription could not capture this computer\u2019s sound or the microphone fallback. Check the sound output and microphone permission, then try again." : "Transcription needs microphone permission. Allow microphone access and try again."
      });
      return false;
    }
    this._releaseMicResources();
    this.micStream = stream;
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const source = this.audioContext.createMediaStreamSource(stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 64;
      source.connect(this.analyser);
      this.startVUPolling();
    } catch (e) {
    }
    this.assemblyai = new AssemblyAITranscriber({
      getAuthToken: () => AccountsClient.getSession()?.token || "",
      relayBaseUrl: resolveAccountsBaseUrl(),
      onFinalText: (text) => {
        if (!aiStore.isListening) return;
        this.handleFinalTranscript(text, void 0, performance.now());
      },
      onError: (result) => this.handleAssemblyAiError(result)
    });
    const started = await this.assemblyai.start(stream);
    this.usingAssemblyAi = started;
    if (started) {
      recordDiagnostic("transcription", "Streaming transcription session started", `Engine=streaming cloud; streaming token minted via the Scrinus relay; source=${this._activeAudioSource || "microphone"}`);
      aiStore.setSessionNotice({
        kind: "info",
        text: this._activeAudioSource === "system" ? "Listening is on \u2014 this computer\u2019s sound is being written as it is played." : "Listening is on \u2014 words are being written as they are spoken."
      });
      eventBus.emit("toast:notify", {
        type: "success",
        title: "Listening Is On",
        message: "Listening is on \u2014 words are being written as they are spoken."
      });
    }
    return started;
  }
  /**
   * A streaming cloud session failed fatally (token refused, stream
   * down). Tell the operator plainly and fall back to the browser
   * speech engine — the same contract as a chunked cloud failure.
   */
  handleAssemblyAiError(result) {
    this._engineFallbackHandled = true;
    recordDiagnostic("transcription", "Streaming transcription stopped", `Engine=streaming cloud; code=${result && result.code || ""}; status=${result && result.status || ""}; diagnostic=${result && (result.diagnostic || result.message) || "no detail"}`);
    this.assemblyai = null;
    this.usingAssemblyAi = false;
    if (!aiStore.isListening) return;
    if (this.recognition) {
      aiStore.setSessionNotice({
        kind: "warning",
        text: "Transcription paused \u2014 check your connection, or ask your admin to check the AI settings. Listening switched to the built-in engine for this session."
      });
      eventBus.emit("toast:notify", {
        type: "danger",
        title: "Transcription Paused",
        message: "Listening switched to the built-in engine for this session."
      });
      try {
        this.recognition.start();
      } catch (e) {
      }
    } else {
      aiStore.setSessionNotice({
        kind: "error",
        text: "Transcription paused \u2014 check your connection, or ask your admin to check the AI settings. This browser has no built-in engine to fall back to, so listening stopped."
      });
      aiStore.setListening(false);
      eventBus.emit("toast:notify", {
        type: "warning",
        title: "Transcription Stopped",
        message: "Transcription stopped and no built-in engine is available in this browser. Listening was turned off."
      });
    }
  }
  stop() {
    this._prevFinalText = "";
    this._fillerGuard.reset();
    if (this.groq) {
      try {
        this.groq.stop();
      } catch (e) {
      }
      this.groq = null;
    }
    this.usingGroq = false;
    if (this.assemblyai) {
      try {
        this.assemblyai.stop();
      } catch (e) {
      }
      this.assemblyai = null;
    }
    this.usingAssemblyAi = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch (e) {
      }
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch (e) {
      }
      this.audioContext = null;
    }
    if (this.micStream) {
      try {
        this.micStream.getTracks().forEach((track) => track.stop());
      } catch (e) {
      }
      this.micStream = null;
    }
    if (this.deepLaneDebounceTimer) {
      clearTimeout(this.deepLaneDebounceTimer);
      this.deepLaneDebounceTimer = null;
    }
    this.vuLevel = 0;
    eventBus.emit("audio:vu", 0);
  }
  /**
   * The microphone's current measured level (0–100), read straight from
   * the live analyser. Returns 0 whenever the mic is not being captured —
   * callers (the Studio mixer meters) show exactly this and nothing else:
   * a meter that isn't measuring reads zero, never a pattern.
   */
  getLevel() {
    if (!this.analyser) return 0;
    try {
      const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      return Math.min(100, Math.round(avg / 128 * 100));
    } catch (e) {
      return 0;
    }
  }
  startVUPolling() {
    if (!this.analyser) return;
    const generation = this._vuGeneration = (this._vuGeneration || 0) + 1;
    const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    const update = () => {
      if (generation !== this._vuGeneration) return;
      if (!aiStore.isListening) return;
      this.analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      this.vuLevel = Math.min(100, Math.round(avg / 128 * 100));
      eventBus.emit("audio:vu", this.vuLevel);
      requestAnimationFrame(update);
    };
    update();
  }
};
var speechEngine = new SpeechEngine();
eventBus.on("ai:listening_changed", (on) => {
  if (on) {
    speechEngine.start().catch((e) => {
      recordDiagnostic("transcription", "Listening start failed", e && e.message || String(e));
      aiStore.setSessionNotice({
        kind: "error",
        text: "Listening could not start. Check the microphone and connection, then try again."
      });
      aiStore.setListening(false);
    });
  } else {
    speechEngine.stop();
  }
});

export {
  localBibleIndex,
  realtimeContextResolver,
  ScriptureDetector,
  MicroNoteEngine,
  speechEngine
};

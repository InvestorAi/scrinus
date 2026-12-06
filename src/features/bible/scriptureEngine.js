/**
 * SCRINUS Scripture Engine
 * High-performance Bible reference parser and abbreviations lookup.
 * Verse text itself lives in bibleData.js — the FULL bundled KJV + WEB
 * (public domain), loaded from separate data assets. This engine never
 * carries or invents verse text of its own (the old well-known-verse
 * bank, which included copyrighted-translation text and silently
 * substituted translations, was retired with the full-Bible project,
 * 2026-12-04).
 */
import { BibleData, DEFAULT_TRANSLATION } from './bibleData.js';

export const BIBLE_BOOKS = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy',
  'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel', '1 Kings', '2 Kings',
  '1 Chronicles', '2 Chronicles', 'Ezra', 'Nehemiah', 'Esther', 'Job',
  'Psalms', 'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah',
  'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah',
  'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi',
  'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans',
  '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians', 'Philippians',
  'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy', '2 Timothy',
  'Titus', 'Philemon', 'Hebrews', 'James', '1 Peter', '2 Peter',
  '1 John', '2 John', '3 John', 'Jude', 'Revelation'
];

export const BOOK_CHAPTER_COUNTS = {
  'Genesis': 50, 'Exodus': 40, 'Leviticus': 27, 'Numbers': 36, 'Deuteronomy': 34,
  'Joshua': 24, 'Judges': 21, 'Ruth': 4, '1 Samuel': 31, '2 Samuel': 24,
  '1 Kings': 22, '2 Kings': 25, '1 Chronicles': 29, '2 Chronicles': 36,
  'Ezra': 10, 'Nehemiah': 13, 'Esther': 10, 'Job': 42, 'Psalms': 150,
  'Proverbs': 31, 'Ecclesiastes': 12, 'Song of Solomon': 8, 'Isaiah': 66,
  'Jeremiah': 52, 'Lamentations': 5, 'Ezekiel': 48, 'Daniel': 12,
  'Hosea': 14, 'Joel': 3, 'Amos': 9, 'Obadiah': 1, 'Jonah': 4,
  'Micah': 7, 'Nahum': 3, 'Habakkuk': 3, 'Zephaniah': 3, 'Haggai': 2,
  'Zechariah': 14, 'Malachi': 4,
  'Matthew': 28, 'Mark': 16, 'Luke': 24, 'John': 21, 'Acts': 28,
  'Romans': 16, '1 Corinthians': 16, '2 Corinthians': 13, 'Galatians': 6,
  'Ephesians': 6, 'Philippians': 4, 'Colossians': 4, '1 Thessalonians': 5,
  '2 Thessalonians': 3, '1 Timothy': 6, '2 Timothy': 4, 'Titus': 3,
  'Philemon': 1, 'Hebrews': 13, 'James': 5, '1 Peter': 5, '2 Peter': 3,
  '1 John': 5, '2 John': 1, '3 John': 1, 'Jude': 1, 'Revelation': 22
};

export function getBookChapterCount(book) {
  // The table covers all 66 canonical books; an unknown name is not a
  // Bible book, and inventing "20 chapters" for it fabricated chapter
  // pickers for books that don't exist (audit 2026-12-04).
  return BOOK_CHAPTER_COUNTS[book] || null;
}

export const BOOK_ALIASES = {
  // Genesis
  'genesis': 'Genesis', 'gen': 'Genesis', 'ge': 'Genesis', 'gn': 'Genesis',
  // Exodus
  'exodus': 'Exodus', 'exo': 'Exodus', 'ex': 'Exodus', 'exod': 'Exodus',
  // Leviticus
  'leviticus': 'Leviticus', 'lev': 'Leviticus', 'le': 'Leviticus', 'lv': 'Leviticus',
  // Numbers
  'numbers': 'Numbers', 'num': 'Numbers', 'nu': 'Numbers', 'nm': 'Numbers', 'nb': 'Numbers',
  // Deuteronomy
  'deuteronomy': 'Deuteronomy', 'deut': 'Deuteronomy', 'de': 'Deuteronomy', 'dt': 'Deuteronomy',
  // Joshua
  'joshua': 'Joshua', 'josh': 'Joshua', 'jos': 'Joshua', 'jsh': 'Joshua',
  // Judges ('jud' points here — see the Jude note below)
  'judges': 'Judges', 'judg': 'Judges', 'jud': 'Judges', 'jdg': 'Judges', 'jg': 'Judges', 'jdgs': 'Judges',
  // Ruth
  'ruth': 'Ruth', 'rth': 'Ruth', 'ru': 'Ruth',
  // 1 Samuel
  '1 samuel': '1 Samuel', '1samuel': '1 Samuel', '1sam': '1 Samuel', '1sa': '1 Samuel', '1s': '1 Samuel', '1 sam': '1 Samuel', '1 sa': '1 Samuel', 'i samuel': '1 Samuel', 'i sam': '1 Samuel', '1st samuel': '1 Samuel', 'first samuel': '1 Samuel',
  // 2 Samuel
  '2 samuel': '2 Samuel', '2samuel': '2 Samuel', '2sam': '2 Samuel', '2sa': '2 Samuel', '2s': '2 Samuel', '2 sam': '2 Samuel', '2 sa': '2 Samuel', 'ii samuel': '2 Samuel', 'ii sam': '2 Samuel', '2nd samuel': '2 Samuel', 'second samuel': '2 Samuel',
  // 1 Kings
  '1 kings': '1 Kings', '1kings': '1 Kings', '1kgs': '1 Kings', '1ki': '1 Kings', '1k': '1 Kings', '1 kgs': '1 Kings', '1 ki': '1 Kings', 'i kings': '1 Kings', 'i kgs': '1 Kings', '1st kings': '1 Kings',
  // 2 Kings
  '2 kings': '2 Kings', '2kings': '2 Kings', '2kgs': '2 Kings', '2ki': '2 Kings', '2k': '2 Kings', '2 kgs': '2 Kings', '2 ki': '2 Kings', 'ii kings': '2 Kings', 'ii kgs': '2 Kings', '2nd kings': '2 Kings',
  // 1 Chronicles
  '1 chronicles': '1 Chronicles', '1chronicles': '1 Chronicles', '1chr': '1 Chronicles', '1ch': '1 Chronicles', '1 chr': '1 Chronicles', '1 ch': '1 Chronicles', '1 chron': '1 Chronicles', 'i chr': '1 Chronicles', '1st chronicles': '1 Chronicles',
  // 2 Chronicles
  '2 chronicles': '2 Chronicles', '2chronicles': '2 Chronicles', '2chr': '2 Chronicles', '2ch': '2 Chronicles', '2 chr': '2 Chronicles', '2 ch': '2 Chronicles', '2 chron': '2 Chronicles', 'ii chr': '2 Chronicles', '2nd chronicles': '2 Chronicles',
  // Ezra
  'ezra': 'Ezra', 'ezr': 'Ezra', 'ez': 'Ezra',
  // Nehemiah
  'nehemiah': 'Nehemiah', 'neh': 'Nehemiah', 'ne': 'Nehemiah',
  // Esther
  'esther': 'Esther', 'est': 'Esther', 'esth': 'Esther', 'es': 'Esther',
  // Job
  'job': 'Job', 'jb': 'Job',
  // Psalms
  'psalms': 'Psalms', 'psalm': 'Psalms', 'psa': 'Psalms', 'ps': 'Psalms', 'pss': 'Psalms',
  // Proverbs
  'proverbs': 'Proverbs', 'proverb': 'Proverbs', 'prov': 'Proverbs', 'pro': 'Proverbs', 'pr': 'Proverbs', 'prv': 'Proverbs',
  // Ecclesiastes
  'ecclesiastes': 'Ecclesiastes', 'eccles': 'Ecclesiastes', 'ecc': 'Ecclesiastes', 'ec': 'Ecclesiastes',
  // Song of Solomon
  'song of solomon': 'Song of Solomon', 'song of songs': 'Song of Solomon', 'song': 'Song of Solomon', 'sos': 'Song of Solomon', 'canticles': 'Song of Solomon',
  // Isaiah
  'isaiah': 'Isaiah', 'isa': 'Isaiah', 'is': 'Isaiah', 'isiah': 'Isaiah',
  // Jeremiah
  'jeremiah': 'Jeremiah', 'jer': 'Jeremiah', 'je': 'Jeremiah', 'jr': 'Jeremiah', 'jerimiah': 'Jeremiah',
  // Lamentations
  'lamentations': 'Lamentations', 'lam': 'Lamentations', 'la': 'Lamentations',
  // Ezekiel
  'ezekiel': 'Ezekiel', 'ezek': 'Ezekiel', 'eze': 'Ezekiel', 'ezk': 'Ezekiel', 'ezekial': 'Ezekiel',
  // Daniel
  'daniel': 'Daniel', 'dan': 'Daniel', 'da': 'Daniel', 'dn': 'Daniel',
  // Hosea
  'hosea': 'Hosea', 'hos': 'Hosea', 'ho': 'Hosea',
  // Joel
  'joel': 'Joel', 'jl': 'Joel', 'joe': 'Joel',
  // Amos
  'amos': 'Amos', 'am': 'Amos',
  // Obadiah
  'obadiah': 'Obadiah', 'obad': 'Obadiah', 'ob': 'Obadiah',
  // Jonah
  'jonah': 'Jonah', 'jnh': 'Jonah', 'jon': 'Jonah',
  // Micah
  'micah': 'Micah', 'mic': 'Micah', 'mc': 'Micah',
  // Nahum
  'nahum': 'Nahum', 'nah': 'Nahum', 'na': 'Nahum',
  // Habakkuk
  'habakkuk': 'Habakkuk', 'hab': 'Habakkuk', 'hb': 'Habakkuk',
  // Zephaniah
  'zephaniah': 'Zephaniah', 'zeph': 'Zephaniah', 'zep': 'Zephaniah', 'zp': 'Zephaniah',
  // Haggai
  'haggai': 'Haggai', 'hag': 'Haggai', 'hg': 'Haggai',
  // Zechariah
  'zechariah': 'Zechariah', 'zech': 'Zechariah', 'zec': 'Zechariah', 'zc': 'Zechariah', 'zachariah': 'Zechariah',
  // Malachi
  'malachi': 'Malachi', 'mal': 'Malachi', 'ml': 'Malachi', 'malachai': 'Malachi',
  // Matthew
  'matthew': 'Matthew', 'matt': 'Matthew', 'mat': 'Matthew', 'mt': 'Matthew', 'mathew': 'Matthew',
  // Mark
  'mark': 'Mark', 'mrk': 'Mark', 'mar': 'Mark', 'mk': 'Mark', 'mr': 'Mark',
  // Luke
  'luke': 'Luke', 'luk': 'Luke', 'lk': 'Luke', 'lu': 'Luke',
  // John
  'john': 'John', 'joh': 'John', 'jhn': 'John', 'jn': 'John', 'j': 'John',
  // Acts
  'acts': 'Acts', 'act': 'Acts', 'ac': 'Acts',
  // Romans
  'romans': 'Romans', 'roman': 'Romans', 'rom': 'Romans', 'ro': 'Romans', 'rm': 'Romans',
  // 1 Corinthians
  '1 corinthians': '1 Corinthians', '1corinthians': '1 Corinthians', '1cor': '1 Corinthians', '1co': '1 Corinthians', '1c': '1 Corinthians', '1 cor': '1 Corinthians', '1 co': '1 Corinthians', 'i corinthians': '1 Corinthians', 'i cor': '1 Corinthians', '1st corinthians': '1 Corinthians',
  // 2 Corinthians
  '2 corinthians': '2 Corinthians', '2corinthians': '2 Corinthians', '2cor': '2 Corinthians', '2co': '2 Corinthians', '2c': '2 Corinthians', '2 cor': '2 Corinthians', '2 co': '2 Corinthians', 'ii corinthians': '2 Corinthians', 'ii cor': '2 Corinthians', '2nd corinthians': '2 Corinthians',
  // Galatians
  'galatians': 'Galatians', 'gal': 'Galatians', 'ga': 'Galatians',
  // Ephesians
  'ephesians': 'Ephesians', 'eph': 'Ephesians', 'ep': 'Ephesians',
  // Philippians
  'philippians': 'Philippians', 'phil': 'Philippians', 'php': 'Philippians', 'pp': 'Philippians', 'phi': 'Philippians',
  // Colossians
  'colossians': 'Colossians', 'col': 'Colossians', 'co': 'Colossians',
  // 1 Thessalonians
  '1 thessalonians': '1 Thessalonians', '1thessalonians': '1 Thessalonians', '1thess': '1 Thessalonians', '1th': '1 Thessalonians', '1 thess': '1 Thessalonians', '1 th': '1 Thessalonians', 'i thessalonians': '1 Thessalonians',
  // 2 Thessalonians
  '2 thessalonians': '2 Thessalonians', '2thessalonians': '2 Thessalonians', '2thess': '2 Thessalonians', '2th': '2 Thessalonians', '2 thess': '2 Thessalonians', '2 th': '2 Thessalonians', 'ii thessalonians': '2 Thessalonians',
  // 1 Timothy
  '1 timothy': '1 Timothy', '1timothy': '1 Timothy', '1tim': '1 Timothy', '1ti': '1 Timothy', '1t': '1 Timothy', '1 tim': '1 Timothy', '1 ti': '1 Timothy', 'i timothy': '1 Timothy',
  // 2 Timothy
  '2 timothy': '2 Timothy', '2timothy': '2 Timothy', '2tim': '2 Timothy', '2ti': '2 Timothy', '2t': '2 Timothy', '2 tim': '2 Timothy', '2 ti': '2 Timothy', 'ii timothy': '2 Timothy',
  // Titus
  'titus': 'Titus', 'tit': 'Titus', 'ti': 'Titus',
  // Philemon
  'philemon': 'Philemon', 'phlm': 'Philemon', 'phm': 'Philemon',
  // Hebrews
  'hebrews': 'Hebrews', 'heb': 'Hebrews', 'he': 'Hebrews',
  // James
  'james': 'James', 'jas': 'James', 'jam': 'James', 'jm': 'James',
  // 1 Peter
  '1 peter': '1 Peter', '1peter': '1 Peter', '1pet': '1 Peter', '1pe': '1 Peter', '1pt': '1 Peter', '1p': '1 Peter', '1 pet': '1 Peter', '1 pe': '1 Peter', 'i peter': '1 Peter',
  // 2 Peter
  '2 peter': '2 Peter', '2peter': '2 Peter', '2pet': '2 Peter', '2pe': '2 Peter', '2pt': '2 Peter', '2p': '2 Peter', '2 pet': '2 Peter', '2 pe': '2 Peter', 'ii peter': '2 Peter',
  // 1 John
  '1 john': '1 John', '1john': '1 John', '1jn': '1 John', '1jhn': '1 John', '1j': '1 John', '1 jn': '1 John', '1 joh': '1 John', 'i john': '1 John', 'i jn': '1 John',
  // 2 John
  '2 john': '2 John', '2john': '2 John', '2jn': '2 John', '2jhn': '2 John', '2j': '2 John', '2 jn': '2 John', 'ii john': '2 John', 'ii jn': '2 John',
  // 3 John
  '3 john': '3 John', '3john': '3 John', '3jn': '3 John', '3jhn': '3 John', '3j': '3 John', '3 jn': '3 John', 'iii john': '3 John', 'iii jn': '3 John',
  // Jude ('jud' removed: it is the standard abbreviation for Judges in
  // most conventions and silently resolved "Jud 7:1" to a nonexistent
  // Jude 7:1 — audit 2026-12-04)
  'jude': 'Jude', 'jd': 'Jude',
  // Revelation
  'revelation': 'Revelation', 'revelations': 'Revelation', 'rev': 'Revelation', 're': 'Revelation', 'rv': 'Revelation'
};

export class ScriptureEngine {
  /**
   * Parse user natural scripture input supporting abbreviations, long forms,
   * colons, spaces, and "vs" delimiters.
   * Examples:
   *   "jn 3 16" -> { book: "John", chapter: 3, verse: 16 }
   *   "john 3 vs 16" -> { book: "John", chapter: 3, verse: 16 }
   *   "mat 5 1" -> { book: "Matthew", chapter: 5, verse: 1 }
   *   "1co 13 4" -> { book: "1 Corinthians", chapter: 13, verse: 4 }
   *   "psalms 23 vs 1" -> { book: "Psalms", chapter: 23, verse: 1 }
   */
  static parseReference(rawInput) {
    if (!rawInput || typeof rawInput !== 'string') return { valid: false };

    let text = rawInput.trim().toLowerCase();
    if (!text) return { valid: false };

    // Verse ranges in colon form ("John 3:16-18"): capture the end verse
    // BEFORE delimiter normalisation erases it — the range end used to be
    // silently dropped and only the first verse was ever used
    // (audit 2026-12-04).
    let verseEnd = null;
    const rangeMatch = text.match(/\d+\s*:\s*(\d+)\s*[-–]\s*(\d+)\s*$/);
    if (rangeMatch) {
      verseEnd = parseInt(rangeMatch[2], 10) || null;
      text = text.replace(/[-–]\s*\d+\s*$/, '').trim();
    }

    // 1. Separate leading numbers from joined book names (e.g. "1co" -> "1 co", "1jn" -> "1 jn")
    text = text.replace(/^([1-3])([a-z])/i, '$1 $2');

    // 2. Normalize numbered prefixes (1st, 2nd, 3rd, i, ii, iii, first, second, third)
    text = text.replace(/\b1st\b/g, '1').replace(/\b2nd\b/g, '2').replace(/\b3rd\b/g, '3')
               .replace(/\bfirst\b/g, '1').replace(/\bsecond\b/g, '2').replace(/\bthird\b/g, '3')
               .replace(/\bi\b/g, '1').replace(/\bii\b/g, '2').replace(/\biii\b/g, '3');

    // 3. Replace delimiters like "vs", "v", "verse", "verses", colons ":" with spaces
    text = text.replace(/\s*:\s*/g, ' ').replace(/\b(?:vs\.?|v\.?|verses?)\b/gi, ' ');

    // 4. Collapse multiple spaces
    text = text.replace(/\s+/g, ' ').trim();

    const tokens = text.split(' ');
    if (tokens.length === 0) return { valid: false };

    let bookName = null;
    let chapter = 1;
    let verse = 1;
    let numericTokens = 0;

    // Check if tokens start with a number prefix (1, 2, 3)
    if (/^[1-3]$/.test(tokens[0]) && tokens.length >= 3) {
      const candidate = `${tokens[0]} ${tokens[1]}`;
      if (BOOK_ALIASES[candidate]) {
        bookName = BOOK_ALIASES[candidate];
        chapter = parseInt(tokens[2], 10) || 1;
        verse = tokens[3] ? parseInt(tokens[3], 10) || 1 : 1;
        numericTokens = tokens.length - 2;
      }
    }

    // Check for multi-word books like "song of solomon"
    if (!bookName && tokens.length >= 4) {
      const threeWord = `${tokens[0]} ${tokens[1]} ${tokens[2]}`;
      if (BOOK_ALIASES[threeWord]) {
        bookName = BOOK_ALIASES[threeWord];
        chapter = parseInt(tokens[3], 10) || 1;
        verse = tokens[4] ? parseInt(tokens[4], 10) || 1 : 1;
        numericTokens = tokens.length - 3;
      }
    }

    // Standard single-word book matching (e.g. "jn 3 16", "john 3 16", "mat 5 1")
    if (!bookName && tokens.length >= 2) {
      const oneWord = tokens[0];
      if (BOOK_ALIASES[oneWord]) {
        bookName = BOOK_ALIASES[oneWord];
        chapter = parseInt(tokens[1], 10) || 1;
        verse = tokens[2] ? parseInt(tokens[2], 10) || 1 : 1;
        numericTokens = tokens.length - 1;
      }
    }

    // Direct book name only (e.g. "john" -> John 1:1)
    if (!bookName && tokens.length === 1) {
      if (BOOK_ALIASES[tokens[0]]) {
        bookName = BOOK_ALIASES[tokens[0]];
        chapter = 1;
        verse = 1;
        numericTokens = 0;
      }
    }

    if (!bookName) return { valid: false };

    chapter = Math.max(1, chapter);
    verse = Math.max(1, verse);

    // Single-chapter books (Jude, Obadiah, Philemon, 2 John, 3 John): a
    // lone number after the book is the VERSE — "Jude 5" means Jude 1:5.
    // It previously parsed as the nonexistent Jude 5:1 (audit 2026-12-04).
    if (BOOK_CHAPTER_COUNTS[bookName] === 1 && numericTokens === 1 && chapter > 1) {
      verse = chapter;
      chapter = 1;
    }

    // Chapter bounds: a chapter past the book's real count is not a
    // reference ("John 99:1", "Genesis 51:1" previously validated).
    const maxChapter = BOOK_CHAPTER_COUNTS[bookName];
    if (maxChapter && chapter > maxChapter) return { valid: false };
    // Verse bounds from the real bundled text, once it is loaded: a verse
    // past the chapter's actual verse count is not a reference either
    // ("John 3:99"). Before the data loads, chapter bounds still apply.
    if (BibleData.isLoaded()) {
      const verseCount = BibleData.getChapterVerseCount(bookName, chapter);
      if (verseCount > 0 && verse > verseCount) return { valid: false };
      if (verseEnd !== null && verseEnd > verseCount) verseEnd = verseCount;
    }
    if (verseEnd !== null && verseEnd < verse) verseEnd = null;

    return {
      valid: true,
      book: bookName,
      chapter,
      verse,
      verseEnd,
      formatted: `${bookName} ${chapter}:${verse}${verseEnd ? `-${verseEnd}` : ''}`
    };
  }

  /**
   * Get single verse text from the FULL bundled Bible (KJV + WEB).
   * Returns null for anything not in the bundled canon or not in the
   * requested bundled translation — SCRINUS never invents scripture text
   * and never substitutes another translation silently.
   */
  static getVerseText(book, chapter, verse, translation = DEFAULT_TRANSLATION) {
    if (!BibleData.isLoaded()) {
      // Kick off the on-demand load; callers re-render on BibleData.onReady.
      BibleData.ensureLoaded();
      return null;
    }
    return BibleData.getVerse(book, chapter, verse, translation);
  }

  /**
   * Full chapter verses list for the Browser column, from the real text.
   */
  static getChapterVerses(book, chapter, translation = DEFAULT_TRANSLATION) {
    if (!BibleData.isLoaded()) {
      BibleData.ensureLoaded();
      return [];
    }
    return BibleData.getChapter(book, chapter, translation);
  }

  /**
   * Full-text search across the whole bundled Bible in one translation.
   */
  static searchVerses(query, translation = DEFAULT_TRANSLATION) {
    if (!query || typeof query !== 'string') return [];
    if (!BibleData.isLoaded()) {
      BibleData.ensureLoaded();
      return [];
    }
    return BibleData.search(query, translation).map((r) => ({
      ref: r.reference,
      book: r.book,
      chapter: r.chapter,
      verse: r.verse,
      text: r.text
    }));
  }
}

/**
 * SCRINUS Scripture Verification — the single enforcement point for the
 * owner's scripture law (2026-12-06):
 *
 *   A scripture reference may be presented as fact — projected to
 *   Preview/Program, quoted in notes, or written into a summary — ONLY
 *   when the verse exists in the bundled Bible AND its text is the
 *   bundled text, word for word. Anything else degrades honestly: an
 *   unconfirmed note, a chapter mention labelled as a mention, or an
 *   "(unverified)" mark. Never a projectable card, never a quotation.
 *
 * The detector, the AI store, the Studio detection actions and the
 * sermon-notes pipeline all verify through here so the law cannot be
 * bypassed by taking a different door.
 */

import { BibleData } from '../bible/bibleData.js';
import { BOOK_ALIASES } from '../bible/scriptureEngine.js';
import { StreamingScriptureParser } from './streamingScriptureParser.js';

/**
 * Synchronous verification against the bundled Bible (BibleData).
 * Returns { verified: false } whenever the data is not loaded yet —
 * unverifiable is unverified, never assumed.
 */
export function verifyVerseSync(book, chapter, verse, translation = 'WEB') {
  if (!book || !chapter || !verse) return { verified: false, text: null };
  if (!BibleData.isLoaded()) return { verified: false, text: null };
  const text = BibleData.getVerse(book, chapter, verse, translation);
  return text ? { verified: true, text } : { verified: false, text: null };
}

/** A detection may be projected only when confirmed AND carrying text. */
export function isProjectableDetection(det) {
  return !!det && det.status === 'confirmed' && typeof det.text === 'string' && det.text.trim().length > 0;
}

/** "Psalms 114:9" / "1 Corinthians 13:4" -> { book, chapter, verse } | null */
export function parseReferenceString(ref) {
  if (!ref || typeof ref !== 'string') return null;
  const m = ref.trim().match(/^(.+?)\s+(\d+):(\d+)$/);
  if (!m) return null;
  const rawBook = m[1].trim().toLowerCase();
  const book = BOOK_ALIASES[rawBook] || BOOK_ALIASES[rawBook.replace(/\s+/g, '')] || m[1].trim();
  return { book, chapter: parseInt(m[2], 10), verse: parseInt(m[3], 10) };
}

/** Verify a "Book C:V" reference string against the bundled Bible. */
export function verifyReferenceString(ref, translation = 'WEB') {
  const parts = parseReferenceString(ref);
  if (!parts) return { verified: false, text: null, parts: null };
  const v = verifyVerseSync(parts.book, parts.chapter, parts.verse, translation);
  return { ...v, parts };
}

/**
 * Try to make a stored detection projectable by re-verifying it against
 * the bundled Bible NOW (the data may have finished loading after the
 * detection was recorded). Mutates the detection on success.
 * @returns {boolean} true when the detection is projectable afterwards.
 */
export function reverifyDetection(det) {
  if (isProjectableDetection(det)) return true;
  if (!det) return false;
  const parts = det.book ? { book: det.book, chapter: det.chapter, verse: det.verse } : parseReferenceString(det.reference);
  if (!parts) return false;
  const v = verifyVerseSync(parts.book, parts.chapter, parts.verse, det.translation || 'WEB');
  if (!v.verified) return false;
  det.book = parts.book;
  det.chapter = parts.chapter;
  det.verse = parts.verse;
  det.status = 'confirmed';
  det.text = v.text;
  return true;
}

/* ------------------------------------------------------------------ */
/* Notes extraction                                                    */
/* ------------------------------------------------------------------ */

// Book names as they appear in digit-form transcript references
// ("Matthew 5", "Psalm 114:9"). Canonical BibleData names.
const DIGIT_BOOK_PATTERN = 'Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1\\s*Samuel|2\\s*Samuel|1\\s*Kings|2\\s*Kings|1\\s*Chronicles|2\\s*Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1\\s*Corinthians|2\\s*Corinthians|Galatians|Ephesians|Philippians|Colossians|1\\s*Thessalonians|2\\s*Thessalonians|1\\s*Timothy|2\\s*Timothy|Titus|Philemon|Hebrews|James|1\\s*Peter|2\\s*Peter|1\\s*John|2\\s*John|3\\s*John|Jude|Revelation';
const DIGIT_REF_REGEX = new RegExp(`\\b(${DIGIT_BOOK_PATTERN})\\s+(\\d+)(?::(\\d+)|\\s+verse\\s+(\\d+))?\\b`, 'gi');
const CHAPTER_WORD_REGEX = new RegExp(`\\b(${DIGIT_BOOK_PATTERN})\\s+chapter\\s+(\\d+)\\b`, 'gi');

// Cheap pre-filter: only run the spoken-form parser over segments that
// plausibly call a reference (a book hint or a reference keyword).
const BOOK_HINT_REGEX = /\b(verse|chapter|psalms?|matthew|mark|luke|john|acts|romans|genesis|exodus|isaiah|jeremiah|proverbs|hebrews|revelation|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|timotheus|peter|james|daniel|ezekiel|samuel|kings|chronicles|nehemiah|esther|job|ecclesiastes|lamentations|hosea|joel|amos|jonah|micah|habakkuk|zechariah|malachi|deuteronomy|leviticus|numbers|joshua|judges|ruth|ezra|titus|philemon|jude)\b/i;

function canonicalBookName(raw) {
  const squashed = String(raw || '').trim().replace(/\s+/g, ' ');
  if (squashed.toLowerCase() === 'psalm') return 'Psalms';
  return BOOK_ALIASES[squashed.toLowerCase()] || squashed;
}

/**
 * Extract scripture mentions from transcript segments and classify them
 * under the law:
 *  - anchors: verse-level references VERIFIED against the bundled Bible
 *    (reference + bundled text). Only these may be presented as anchors.
 *  - chapterMentions: book+chapter mentions whose chapter exists, with
 *    NO verse claimed — callers must label them as mentions only.
 *  - dropped: references that failed verification (out-of-range verse,
 *    nonexistent chapter). Never presented anywhere.
 */
export function extractScriptureMentions(segments) {
  const anchors = [];
  const anchorKeys = new Set();
  const chapterMentions = [];
  const mentionKeys = new Set();
  const dropped = [];

  const noteDropped = (ref) => { if (ref && !dropped.includes(ref)) dropped.push(ref); };

  const addAnchor = (book, chapter, verse) => {
    const reference = `${book} ${chapter}:${verse}`;
    const v = verifyVerseSync(book, chapter, verse);
    if (!v.verified) { noteDropped(reference); return; }
    if (anchorKeys.has(reference)) return;
    anchorKeys.add(reference);
    anchors.push({ reference, book, chapter, verse, text: v.text });
  };

  const addChapterMention = (book, chapter) => {
    if (!book || !chapter) return;
    const reference = `${book} ${chapter}`;
    if (!BibleData.isLoaded() || BibleData.getChapterVerseCount(book, chapter) <= 0) {
      noteDropped(reference);
      return;
    }
    if (mentionKeys.has(reference)) return;
    if (anchors.some((a) => a.book === book && a.chapter === chapter)) return;
    mentionKeys.add(reference);
    chapterMentions.push({ reference, book, chapter });
  };

  for (const seg of segments || []) {
    const text = typeof seg === 'string' ? seg : (seg && seg.text) || '';
    if (!text) continue;

    // 1. Digit-form references, in the order they were spoken:
    //    "Matthew 5", "Psalm 114:9", "Matthew 5 verse 5", and the
    //    chapter-word form "Matthew chapter 9" (a mention only — the
    //    spoken-form parser's chapter group can over-consume a
    //    following reference in the same breath, so chapter mentions
    //    are read from the words directly, never from that group).
    const hits = [];
    CHAPTER_WORD_REGEX.lastIndex = 0;
    let m;
    while ((m = CHAPTER_WORD_REGEX.exec(text)) !== null) {
      hits.push({ idx: m.index, book: canonicalBookName(m[1]), chapter: parseInt(m[2], 10), verse: null });
    }
    DIGIT_REF_REGEX.lastIndex = 0;
    while ((m = DIGIT_REF_REGEX.exec(text)) !== null) {
      hits.push({
        idx: m.index,
        book: canonicalBookName(m[1]),
        chapter: parseInt(m[2], 10),
        verse: m[3] ? parseInt(m[3], 10) : (m[4] ? parseInt(m[4], 10) : null)
      });
    }
    hits.sort((a, b) => a.idx - b.idx);
    for (const h of hits) {
      if (h.verse) addAnchor(h.book, h.chapter, h.verse);
      else addChapterMention(h.book, h.chapter);
    }

    // 2. Spoken-form references ("Matthew five verse five") — the same
    //    parser the detector uses, so the notes can never extract a
    //    spoken reference the detector would not also confirm.
    if (BOOK_HINT_REGEX.test(text)) {
      try {
        const parsed = new StreamingScriptureParser().parse(text, {});
        if (parsed && parsed.valid && parsed.book) {
          if (parsed.isCandidate) addChapterMention(parsed.book, parsed.chapter);
          else if (parsed.verse) addAnchor(parsed.book, parsed.chapter, parsed.verse);
        }
      } catch (e) { /* a parse failure is a miss, never a fabrication */ }
    }
  }

  // A chapter mention is redundant once a verified anchor from the same
  // chapter exists.
  const filteredMentions = chapterMentions.filter(
    (cm) => !anchors.some((a) => a.book === cm.book && a.chapter === cm.chapter)
  );

  return { anchors, chapterMentions: filteredMentions, dropped };
}

/* ------------------------------------------------------------------ */
/* Generated-summary verification                                      */
/* ------------------------------------------------------------------ */

const SUMMARY_REF_REGEX = new RegExp(`\\b(${DIGIT_BOOK_PATTERN})\\s+(\\d+)(?::(\\d+)|\\s+verse\\s+(\\d+))\\b`, 'gi');
const QUOTE_REGEX = /["“]([^"”]{15,})["”]/g;

function normalizeForCompare(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function quoteMatchesBundledText(quote, bundledText) {
  const q = normalizeForCompare(quote);
  const t = normalizeForCompare(bundledText);
  if (q.length < 15 || !t) return false;
  return t.includes(q) || q.includes(t);
}

/**
 * Post-verify an AI-generated summary object ({ title, oneLiner,
 * detailed, keyPoints[] }): every verse-level reference written in it
 * is checked against the bundled Bible. A reference that does not
 * exist — or whose neighbouring quotation is not the bundled text of
 * that reference, word for word — is marked "(unverified)" in place.
 * Verified references and their true quotations pass through untouched.
 * Returns a new object; the input is not mutated.
 */
export function verifyGeneratedSummary(summary) {
  if (!summary || typeof summary !== 'object') return summary;
  const markField = (value) => {
    if (typeof value !== 'string' || !value) return value;
    const quotes = [...value.matchAll(QUOTE_REGEX)].map((q) => q[1]);
    return value.replace(SUMMARY_REF_REGEX, (match, bookRaw, ch, vColon, vVerse) => {
      const book = canonicalBookName(bookRaw);
      const chapter = parseInt(ch, 10);
      const verse = parseInt(vColon || vVerse, 10);
      const v = verifyVerseSync(book, chapter, verse);
      if (!v.verified) return `${match} (unverified)`;
      if (quotes.length > 0 && !quoteMatchesBundledText(quotes[0], v.text)) {
        return `${match} (unverified)`;
      }
      return match;
    });
  };
  return {
    ...summary,
    title: markField(summary.title),
    oneLiner: markField(summary.oneLiner),
    detailed: markField(summary.detailed),
    keyPoints: Array.isArray(summary.keyPoints) ? summary.keyPoints.map(markField) : summary.keyPoints
  };
}

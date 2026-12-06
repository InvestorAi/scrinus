/**
 * SCRINUS Streaming Incremental Scripture Parser & ASR Error Normalizer
 * Ultra-fast token-level streaming parser with spoken number recognition,
 * homophone phonetic recovery, relative verse detection, and candidate state machine.
 */

import { BOOK_ALIASES, BIBLE_BOOKS } from '../bible/scriptureEngine.js';

// ASR phonetic substitutions and spoken homophone mapping
const ASR_HOMOPHONES = {
  'ate': 'eight',
  'won': 'one',
  'too': 'two',
  'to': 'two', // contextually checked in chapter/verse positions
  'tree': 'three',
  'free': 'three',
  'for': 'four',
  'fore': 'four',
  'fife': 'five',
  'sex': 'six',
  'seben': 'seven',
  'nain': 'nine',
  'canada': 'canaan',
  'salm': 'psalm',
  'salms': 'psalms',
  'sams': 'psalms',
  'rev': 'revelation',
  'revelations': 'revelation'
};

// Spoken numbers and ordinals mapped to integer values
const SPOKEN_NUMBERS = {
  'zero': 0, 'one': 1, 'first': 1, '1st': 1,
  'two': 2, 'second': 2, '2nd': 2,
  'three': 3, 'third': 3, '3rd': 3,
  'four': 4, 'fourth': 4, '4th': 4,
  'five': 5, 'fifth': 5, '5th': 5,
  'six': 6, 'sixth': 6, '6th': 6,
  'seven': 7, 'seventh': 7, '7th': 7,
  'eight': 8, 'eighth': 8, '8th': 8,
  'nine': 9, 'ninth': 9, '9th': 9,
  'ten': 10, 'tenth': 10,
  'eleven': 11, 'twelfth': 12, 'twelve': 12,
  'thirteen': 13, 'thirteenth': 13,
  'fourteen': 14, 'fourteenth': 14,
  'fifteen': 15, 'fifteenth': 15,
  'sixteen': 16, 'sixteenth': 16,
  'seventeen': 17, 'seventeenth': 17,
  'eighteen': 18, 'eighteenth': 18,
  'nineteen': 19, 'nineteenth': 19,
  'twenty': 20, 'twentieth': 20,
  'thirty': 30, 'thirtieth': 30,
  'forty': 40, 'fortieth': 40,
  'fifty': 50, 'fiftieth': 50,
  'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90,
  'hundred': 100
};

export class StreamingScriptureParser {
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
    if (!text) return '';
    let s = text.toLowerCase();

    // 1. Remove punctuation but keep hyphens for compound numbers (twenty-eight) and colons.
    //    '.' MUST be stripped too (2026-12-06): speech engines end finals
    //    with a full stop — "Matthew 5 verse 5." — and the unstripped
    //    token "5." is not a number token, which silently dropped the
    //    most common spoken reference form of all.
    s = s.replace(/[,;?!'"()[\].…]/g, ' ');

    // 2. Normalize prefixes (first corinthians -> 1 corinthians)
    s = s.replace(/\bfirst\s+/g, '1 ')
         .replace(/\bsecond\s+/g, '2 ')
         .replace(/\bthird\s+/g, '3 ')
         .replace(/\b1st\s+/g, '1 ')
         .replace(/\b2nd\s+/g, '2 ')
         .replace(/\b3rd\s+/g, '3 ');

    // 3. Spoken Psalm pattern (e.g. "the twenty-third Psalm" -> "Psalm 23")
    s = s.replace(/(?:the\s+)?([a-z\-]+)\s+psalm\b/gi, (match, ordinal) => {
      const num = StreamingScriptureParser.parseSpokenNumber(ordinal);
      return num ? `psalm ${num}` : match;
    });

    // 4. Token-by-token homophone recovery
    const tokens = s.split(/\s+/).filter(Boolean);
    const corrected = [];

    for (let i = 0; i < tokens.length; i++) {
      let t = tokens[i];
      const prev = tokens[i - 1] || '';
      const next = tokens[i + 1] || '';

      // Contextual homophone replacement
      if (t === 'ate') {
        t = 'eight';
      } else if (t === 'won') {
        t = 'one';
      } else if (t === 'tree' && (prev === 'chapter' || prev === 'verse' || /\d+/.test(prev))) {
        t = 'three';
      } else if ((t === 'to' || t === 'too') && (prev === 'chapter' || prev === 'verse' || prev === 'eight' || prev === 'twenty')) {
        t = 'two';
      } else if (ASR_HOMOPHONES[t] && t !== 'to') {
        t = ASR_HOMOPHONES[t];
      }

      corrected.push(t);
    }

    return corrected.join(' ');
  }

  /**
   * Converts compound spoken numbers (e.g. "twenty eight", "twenty-eight", "one hundred nineteen") to integer
   * @param {string} str
   * @returns {number|null}
   */
  static parseSpokenNumber(str) {
    if (!str) return null;
    const clean = str.trim().toLowerCase().replace(/-/g, ' ');
    if (/^\d+$/.test(clean)) return parseInt(clean, 10);

    // "and" inside a spoken number is a connector, never a break:
    // "one hundred and fourteen" is 114 (2026-12-06 — a broken run here
    // once fed the fabricated "Psalms 1:100" confirmation).
    const parts = clean.split(/\s+/).filter((p) => p !== 'and');
    // Digit-by-digit runs (2026-12-06): preachers call big chapter
    // numbers digit by digit — "one one four" means 114, not 1+1+4.
    // Applies only when EVERY part is a single-digit word/digit.
    if (parts.length >= 2 && parts.every((p) => /^\d$/.test(p) || StreamingScriptureParser.DIGIT_WORDS[p] !== undefined)) {
      return parseInt(parts.map((p) => (/^\d$/.test(p) ? p : String(StreamingScriptureParser.DIGIT_WORDS[p]))).join(''), 10);
    }
    // Unit-hundred shorthand (2026-12-06): "one fourteen" = 114 and
    // "one twenty eight" = 128 — a leading unit before a 10–99
    // remainder, with no 'hundred' spoken. Only when the remainder is
    // genuinely two-digit, so plain additive forms are untouched.
    if (parts.length >= 2 && !parts.includes('hundred')) {
      const firstVal = /^\d+$/.test(parts[0]) ? parseInt(parts[0], 10) : SPOKEN_NUMBERS[parts[0]];
      if (firstVal >= 1 && firstVal <= 9) {
        let rest = 0;
        let restOk = true;
        for (const p of parts.slice(1)) {
          const v = /^\d+$/.test(p) ? parseInt(p, 10) : SPOKEN_NUMBERS[p];
          if (v === undefined) { restOk = false; break; }
          rest += v;
        }
        if (restOk && rest >= 10 && rest <= 99) return firstVal * 100 + rest;
      }
    }
    let total = 0;
    let current = 0;
    let hasMatch = false;

    for (const p of parts) {
      if (/^\d+$/.test(p)) {
        current += parseInt(p, 10);
        hasMatch = true;
      } else if (SPOKEN_NUMBERS[p] !== undefined) {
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
    'zero': 0, 'one': 1, 'first': 1,
    'two': 2, 'second': 2,
    'three': 3, 'third': 3,
    'four': 4, 'fourth': 4,
    'five': 5, 'fifth': 5,
    'six': 6, 'sixth': 6,
    'seven': 7, 'seventh': 7,
    'eight': 8, 'eighth': 8,
    'nine': 9, 'ninth': 9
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
    const clean = str.trim().toLowerCase().replace(/-/g, ' ');
    if (/^\d+$/.test(clean)) return parseInt(clean, 10);

    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      let digits = '';
      let allDigits = true;
      for (const p of parts) {
        if (/^\d$/.test(p)) {
          digits += p;
        } else if (StreamingScriptureParser.DIGIT_WORDS[p] !== undefined) {
          digits += String(StreamingScriptureParser.DIGIT_WORDS[p]);
        } else {
          allDigits = false;
          break;
        }
      }
      if (allDigits) return parseInt(digits, 10);
    }

    return StreamingScriptureParser.parseSpokenNumber(str);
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
    // Streaming-state expiry (2026-12-06): a book/chapter candidate left
    // over from an earlier part of the service must not silently adopt
    // references spoken much later. Candidates idle for over 45 seconds
    // are forgotten; the resolver-level context (set by confirmed
    // detections) is managed by the detector and is not touched here.
    if (Date.now() - (this.streamingState.lastActivityTime || 0) > 45000) {
      this.resetStreamingState();
    }
    this.streamingState.lastActivityTime = Date.now();
    const normalized = StreamingScriptureParser.normalizeASR(text);
    const tokens = normalized.split(/\s+/).filter(Boolean);

    // Stale-context guard (2026-12-06): when THIS segment names a book
    // different from the running context book, the bare "verse N" /
    // "chapter N" steps below must not resolve against the old book —
    // "John 3:16" followed by "Genesis 1 verse 1" used to confirm
    // John 3:1, because the trailing "verse 1" resolved contextually
    // before the new book was ever considered.
    const contextBook = activeContext.currentBook || this.streamingState.bookCandidate;
    const mentionedBook = this.findMentionedBook(tokens);
    const foreignBook = mentionedBook && contextBook && mentionedBook !== contextBook ? mentionedBook : null;
    if (foreignBook) this.streamingState.bookCandidate = foreignBook;
    const contextUsable = !foreignBook;

    // 1. Check for Relative Reference Directives (Fast-Path)
    const relativeResult = this.checkRelativeReference(normalized, activeContext);
    if (relativeResult) {
      relativeResult.latencyMs = parseFloat((performance.now() - startTime).toFixed(2));
      return relativeResult;
    }

    // 2. Explicit colon reference: e.g. "Romans 8:28", "John 3:16", "1 Cor 13:4"
    const explicitRegex = /\b([1-3]?\s?[a-z]+)\s+(\d+)[:\s]+(\d+)\b/i;
    const expMatch = normalized.match(explicitRegex);
    if (expMatch) {
      const bookStr = expMatch[1].trim();
      const canonicalBook = BOOK_ALIASES[bookStr] || BOOK_ALIASES[bookStr.replace(/\s+/g, '')];
      if (canonicalBook) {
        const ch = parseInt(expMatch[2], 10);
        const v = parseInt(expMatch[3], 10);
        return {
          valid: true,
          type: 'EXPLICIT_REFERENCE',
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

    // 3. Natural Spoken Reference: e.g. "Romans chapter eight verse twenty-eight"
    // Handles prefixes like "turn with me to", "turn to", "open to", etc.
    // The chapter/verse groups accept up to FOUR number tokens so
    // hundred-compounds fit: "chapter one hundred and fourteen" must
    // capture all four tokens (the old two-token cap read it as
    // "one hundred" = 100 — 2026-12-06).
    const naturalRegex = /(?:turn\s+(?:with\s+me\s+)?to|open\s+to|read\s+in|in\s+the\s+book\s+of|look\s+at|book\s+of)?\s*([1-3]?\s?[a-z]+)\s+chapter\s+((?:(?!\bverse\b)[a-z0-9\-]+)(?:\s+(?:(?!\bverse\b)[a-z0-9\-]+)){0,3})(?:\s+(?:and\s+)?verse\s+([a-z0-9\-]+(?:\s+[a-z0-9\-]+){0,3}))?/i;
    const natMatch = normalized.match(naturalRegex);
    if (natMatch && natMatch[1]) {
      const bookStr = natMatch[1].trim();
      const canonicalBook = BOOK_ALIASES[bookStr] || BOOK_ALIASES[bookStr.replace(/\s+/g, '')];
      if (canonicalBook) {
        const chVal = StreamingScriptureParser.parseSpokenNumber(natMatch[2]);
        if (!chVal) {
          // The word "chapter" was spoken but its number could not be
          // read. Remember the book and stay a miss — never fabricate
          // chapter 1 (2026-12-05: an unresolved reference must never
          // become a wrong confirmation).
          this.streamingState.bookCandidate = canonicalBook;
          return {
            valid: false,
            bookCandidate: canonicalBook,
            latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
          };
        }
        const vVal = natMatch[3] ? StreamingScriptureParser.parseSpokenVerseNumber(natMatch[3]) : null;

        this.streamingState.bookCandidate = canonicalBook;
        this.streamingState.chapterCandidate = chVal;
        if (vVal) this.streamingState.verseCandidate = vVal;

        return {
          valid: true,
          type: 'NATURAL_SPEECH',
          book: canonicalBook,
          chapter: chVal,
          verse: vVal || 1,
          reference: vVal ? `${canonicalBook} ${chVal}:${vVal}` : `${canonicalBook} ${chVal}:1`,
          confidence: vVal ? 0.992 : 0.88,
          isCandidate: !vVal, // Candidate if verse not yet spoken
          latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
        };
      }
    }

    // 3b. Pulpit spoken forms WITHOUT the word "chapter" (2026-12-05):
    // "Romans 8 verse 28", "Romans eight verse twenty-eight",
    // "Romans eight twenty-eight", "Jeremiah twenty-nine eleven".
    // These are how references are actually called from the pulpit; the
    // natural pattern above hard-requires "chapter" and the explicit
    // pattern forbids anything between the numbers, so both missed them.
    const pulpitResult = this.parsePulpitForm(tokens);
    if (pulpitResult) {
      pulpitResult.latencyMs = parseFloat((performance.now() - startTime).toFixed(2));
      return pulpitResult;
    }

    // 4. Standalone "verse twenty-eight" or "verse 28" (Contextual Resolution)
    const verseOnlyRegex = /\b(?:read\s+|look\s+at\s+)?verse\s+([a-z0-9\-]+(?:\s+[a-z0-9\-]+)?)\b/i;
    const verseOnlyMatch = normalized.match(verseOnlyRegex);
    if (verseOnlyMatch && contextUsable && (activeContext.currentBook || this.streamingState.bookCandidate)) {
      const vNum = StreamingScriptureParser.parseSpokenVerseNumber(verseOnlyMatch[1]);
      if (vNum) {
        const book = activeContext.currentBook || this.streamingState.bookCandidate;
        const chapter = activeContext.currentChapter || this.streamingState.chapterCandidate;
        if (!chapter) {
          // A book is pending but NO chapter is known anywhere. The old
          // code defaulted to chapter 1 and CONFIRMED it (a reference
          // split across chunks — "Open your Bible to Romans" |
          // "chapter eight verse twenty-eight" — came out as
          // Romans 1:28). Keep the verse as a pending candidate and
          // stay a miss: unresolved must never become wrong.
          this.streamingState.verseCandidate = vNum;
          return {
            valid: false,
            bookCandidate: book,
            latencyMs: parseFloat((performance.now() - startTime).toFixed(2))
          };
        }
        return {
          valid: true,
          type: 'CONTEXTUAL_RELATIVE',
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

    // 5. Standalone "chapter eight" or "chapter 8"
    const chapterOnlyRegex = /\bchapter\s+([a-z0-9\-]+)\b/i;
    const chOnlyMatch = normalized.match(chapterOnlyRegex);
    if (chOnlyMatch && contextUsable && (activeContext.currentBook || this.streamingState.bookCandidate)) {
      const chNum = StreamingScriptureParser.parseSpokenNumber(chOnlyMatch[1]);
      if (chNum) {
        const book = activeContext.currentBook || this.streamingState.bookCandidate;
        this.streamingState.chapterCandidate = chNum;
        return {
          valid: true,
          type: 'CHAPTER_CANDIDATE',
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

    // 6. Incremental Book Candidate Tracker (e.g. "turn with me to Romans...")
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
      if (SPOKEN_NUMBERS[t] !== undefined) return true;
      if (t.includes('-')) {
        return t.split('-').every((p) => SPOKEN_NUMBERS[p] !== undefined || /^\d+$/.test(p));
      }
      return false;
    };

    // Collect the run of number tokens starting at `start`. The word
    // "and" BETWEEN two number tokens belongs to the run — it is the
    // connector inside "one hundred and fourteen", not a break
    // (2026-12-06: breaking there split 114 into 1 + 100 and produced
    // the fabricated confirmation "Psalms 1:100").
    const collectRun = (start) => {
      const run = [];
      let k = start;
      while (k < tokens.length) {
        if (isNumTok(tokens[k])) { run.push(tokens[k]); k++; continue; }
        if (tokens[k] === 'and' && run.length && k + 1 < tokens.length && isNumTok(tokens[k + 1])) {
          run.push(tokens[k]); k++; continue;
        }
        break;
      }
      return { run, next: k };
    };

    // Split a run of number tokens into whole-number phrases. A phrase
    // CONTINUES across: a unit before "hundred" ("one hundred"),
    // anything after "hundred" ("hundred and fourteen", "hundred
    // twenty"), a unit after a tens word ("twenty eight"), and the
    // connector "and". It BREAKS everywhere else — that is what keeps
    // "Psalm twenty-three" a single chapter number with no verse,
    // while "eight two eight" stays three separate numbers whose tail
    // the verse parser reads as a digit sequence.
    const splitNumberPhrases = (run) => {
      const value = (t) => {
        if (/^\d+$/.test(t)) return parseInt(t, 10);
        if (t.includes('-')) return StreamingScriptureParser.parseSpokenNumber(t);
        return SPOKEN_NUMBERS[t];
      };
      const phrases = [];
      let cur = [];
      const lastMeaningful = () => {
        for (let x = cur.length - 1; x >= 0; x--) {
          if (cur[x] !== 'and') return cur[x];
        }
        return null;
      };
      for (const tok of run) {
        if (!cur.length) { cur.push(tok); continue; }
        if (tok === 'and') { cur.push(tok); continue; }
        const last = lastMeaningful();
        const lv = last !== null ? value(last) : undefined;
        const tv = value(tok);
        const continues =
          last === 'hundred' ||
          tok === 'hundred' ||
          (lv !== undefined && lv >= 20 && lv <= 90 && tv !== undefined && tv >= 1 && tv <= 9);
        if (continues) cur.push(tok);
        else { phrases.push(cur); cur = [tok]; }
      }
      if (cur.length) phrases.push(cur);
      return phrases;
    };

    for (let i = 0; i < tokens.length; i++) {
      // Longest book candidate first (3, 2, then 1 token).
      let book = null;
      let bookLen = 0;
      for (const len of [3, 2, 1]) {
        if (i + len > tokens.length) continue;
        const slice = tokens.slice(i, i + len);
        const cand = slice.join(' ');
        if (BOOK_ALIASES[cand]) { book = BOOK_ALIASES[cand]; bookLen = len; break; }
        const squashed = slice.join('');
        if (BOOK_ALIASES[squashed]) { book = BOOK_ALIASES[squashed]; bookLen = len; break; }
        // Mishear guard (2026-12-06): engines often render "Psalms" as
        // "songs". Accept it as Psalms ONLY in the pulpit position —
        // a bare number run immediately after it ("songs 114 verse 4").
        // Bare "song" keeps its Song of Solomon meaning, and "songs"
        // in ordinary speech ("songs of praise") never reaches here
        // because no number follows.
        if (len === 1 && slice[0] === 'songs' && isNumTok(tokens[i + 1])) {
          book = 'Psalms'; bookLen = 1; break;
        }
      }
      if (!book) continue;

      const j = i + bookLen;
      const { run: chRun, next: k } = collectRun(j);

      // Form A: chapter run, then the word "verse", then the verse run.
      if (chRun.length && tokens[k] === 'verse') {
        const { run: vRun } = collectRun(k + 1);
        const chVal = StreamingScriptureParser.parseSpokenNumber(chRun.join(' '));
        const vVal = vRun.length ? StreamingScriptureParser.parseSpokenVerseNumber(vRun.join(' ')) : null;
        if (chVal && vVal) {
          this.streamingState.bookCandidate = book;
          this.streamingState.chapterCandidate = chVal;
          this.streamingState.verseCandidate = vVal;
          return {
            valid: true,
            type: 'SPOKEN_VERSE_FORM',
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

      // Form B: two whole numbers back to back, no keywords at all.
      // An "and" that ENDS the first phrase was a separator between two
      // separate numbers ("John 8 and 28 people"), not the connector
      // inside a hundred-compound — never bridge it.
      if (chRun.length >= 2) {
        const units = splitNumberPhrases(chRun);
        if (units.length >= 2 && units[0][units[0].length - 1] !== 'and') {
          const chVal = StreamingScriptureParser.parseSpokenNumber(units[0].join(' '));
          const vVal = StreamingScriptureParser.parseSpokenVerseNumber(units.slice(1).flat().join(' '));
          if (chVal && vVal) {
            this.streamingState.bookCandidate = book;
            this.streamingState.chapterCandidate = chVal;
            this.streamingState.verseCandidate = vVal;
            return {
              valid: true,
              type: 'SPOKEN_COMPACT_FORM',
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
   * First Bible book explicitly named in the token stream (longest
   * match wins at each position), or null. Used by the stale-context
   * guard in parse(): a segment that names a NEW book must never have
   * its bare "verse N" resolved against the previous book.
   */
  findMentionedBook(tokens) {
    for (let i = 0; i < tokens.length; i++) {
      for (const len of [3, 2, 1]) {
        if (i + len > tokens.length) continue;
        const slice = tokens.slice(i, i + len);
        const cand = slice.join(' ');
        if (BOOK_ALIASES[cand]) return BOOK_ALIASES[cand];
        const squashed = slice.join('');
        if (BOOK_ALIASES[squashed]) return BOOK_ALIASES[squashed];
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

    // "the next verse", "next verse", "verse after"
    if (/\b(?:the\s+)?next\s+verse\b/i.test(normalized) || /\bverse\s+after\b/i.test(normalized)) {
      const nextV = currentVerse + 1;
      return {
        valid: true,
        type: 'RELATIVE_NEXT_VERSE',
        book: currentBook,
        chapter: currentChapter,
        verse: nextV,
        reference: `${currentBook} ${currentChapter}:${nextV}`,
        confidence: 0.99,
        isCandidate: false
      };
    }

    // "the previous verse", "previous verse", "verse before"
    if (/\b(?:the\s+)?previous\s+verse\b/i.test(normalized) || /\bverse\s+before\b/i.test(normalized)) {
      const prevV = Math.max(1, currentVerse - 1);
      return {
        valid: true,
        type: 'RELATIVE_PREV_VERSE',
        book: currentBook,
        chapter: currentChapter,
        verse: prevV,
        reference: `${currentBook} ${currentChapter}:${prevV}`,
        confidence: 0.99,
        isCandidate: false
      };
    }

    // "that scripture", "that passage", "read it again"
    if (/\b(?:that\s+(?:scripture|passage|verse)|read\s+(?:it\s+)?again)\b/i.test(normalized)) {
      return {
        valid: true,
        type: 'RELATIVE_SAME_VERSE',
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
}

export const streamingScriptureParser = new StreamingScriptureParser();


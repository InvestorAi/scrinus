import {
  PlanService
} from "./chunk-45RIF644.js";
import {
  BOOK_ALIASES
} from "./chunk-TNK6CJSY.js";
import {
  BibleData
} from "./chunk-WIR374XI.js";
import {
  AuditLogger,
  liveStore,
  requirePermission
} from "./chunk-XON4BNHD.js";
import {
  eventBus
} from "./chunk-UYJ7FYTL.js";

// src/features/ai/latencyTelemetry.js
var LatencyTelemetry = class {
  constructor(bufferSize = 1e3) {
    this.bufferSize = bufferSize;
    this.history = [];
    this.droppedEventsCount = 0;
    this.queueDepth = 0;
    this.suspended = false;
    this.slaTargetMs = 300;
    this.warningThresholdMs = 200;
    this.stats = {
      p50: 0,
      p90: 0,
      p95: 0,
      p99: 0,
      max: 0,
      min: 0,
      avg: 0,
      current: 0,
      count: 0,
      slaBreached: false,
      bottleneck: "None",
      breakdown: {
        asrArrival: 0,
        parser: 0,
        context: 0,
        lookup: 0,
        confidence: 0,
        event: 0,
        ui: 0
      }
    };
  }
  /**
   * Start a timing session for an incoming streaming token/event.
   * @param {string} sourceEventId
   * @param {number} [asrTimestamp] When ASR emitted the token (if available)
   * @returns {Object} Active tracker instance
   */
  startMeasurement(sourceEventId, asrTimestamp = null) {
    const startMs = performance.now();
    const asrDeliveryMs = asrTimestamp ? Math.max(0, startMs - asrTimestamp) : 0;
    if (this.suspended) {
      return {
        id: sourceEventId || "bench_" + Math.random().toString(36).slice(2, 9),
        startMs,
        asrDeliveryMs,
        splits: {},
        lastSplitMs: startMs,
        split() {
          return 0;
        },
        finish: (metadata = {}) => ({
          id: sourceEventId || "bench",
          totalProcessingMs: 0,
          totalEndToEndMs: 0,
          metadata,
          benchmark: true,
          recorded: false
        })
      };
    }
    const tracker = {
      id: sourceEventId || "evt_" + Math.random().toString(36).slice(2, 9),
      startMs,
      asrDeliveryMs,
      splits: {},
      lastSplitMs: startMs,
      /**
       * Mark completion of a sub-pipeline phase
       * @param {string} phase e.g. 'parser', 'context', 'lookup', 'confidence', 'event', 'ui'
       */
      split(phase) {
        const now = performance.now();
        const duration = Math.max(0.01, now - this.lastSplitMs);
        this.splits[phase] = parseFloat(duration.toFixed(2));
        this.lastSplitMs = now;
        return duration;
      },
      /**
       * Conclude measurement and record to telemetry buffer
       * @param {Object} [metadata] e.g. reference, action, method
       * @returns {Object} Metric record with SLA calculation
       */
      finish: (metadata = {}) => {
        const endMs = performance.now();
        const totalProcessingMs = parseFloat((endMs - startMs).toFixed(2));
        const record = {
          id: tracker.id,
          timestamp: Date.now(),
          asrDeliveryMs: parseFloat(asrDeliveryMs.toFixed(2)),
          parserLatencyMs: tracker.splits.parser || 0,
          contextLatencyMs: tracker.splits.context || 0,
          lookupLatencyMs: tracker.splits.lookup || 0,
          confidenceLatencyMs: tracker.splits.confidence || 0,
          eventLatencyMs: tracker.splits.event || 0,
          uiLatencyMs: tracker.splits.ui || 0,
          totalProcessingMs,
          totalEndToEndMs: parseFloat((asrDeliveryMs + totalProcessingMs).toFixed(2)),
          metadata
        };
        this.recordMetric(record);
        return record;
      }
    };
    return tracker;
  }
  /**
   * Records a completed metric into the rolling buffer and updates stats.
   * @param {Object} record
   */
  recordMetric(record) {
    this.history.push(record);
    if (this.history.length > this.bufferSize) {
      this.history.shift();
    }
    this.recalculateStats();
    eventBus.emit("telemetry:updated", this.stats);
  }
  recordDroppedEvent() {
    this.droppedEventsCount++;
    eventBus.emit("telemetry:dropped", this.droppedEventsCount);
  }
  setQueueDepth(depth) {
    this.queueDepth = depth;
  }
  recalculateStats() {
    if (this.history.length === 0) {
      this.stats = {
        p50: 0,
        p90: 0,
        p95: 0,
        p99: 0,
        max: 0,
        min: 0,
        avg: 0,
        current: 0,
        count: 0,
        slaBreached: false,
        bottleneck: "None",
        queueDepth: 0,
        droppedEvents: 0,
        breakdown: { asrArrival: 0, parser: 0, context: 0, lookup: 0, confidence: 0, event: 0, ui: 0 }
      };
      return;
    }
    const latencies = this.history.map((r) => r.totalProcessingMs).sort((a, b) => a - b);
    const count = latencies.length;
    const getPercentile = (p) => {
      const idx = Math.min(count - 1, Math.floor(p / 100 * count));
      return latencies[idx];
    };
    const sum = latencies.reduce((acc, v) => acc + v, 0);
    const avg = parseFloat((sum / count).toFixed(2));
    const p50 = parseFloat(getPercentile(50).toFixed(2));
    const p90 = parseFloat(getPercentile(90).toFixed(2));
    const p95 = parseFloat(getPercentile(95).toFixed(2));
    const p99 = parseFloat(getPercentile(99).toFixed(2));
    const max = parseFloat(latencies[count - 1].toFixed(2));
    const min = parseFloat(latencies[0].toFixed(2));
    const current = this.history[this.history.length - 1].totalProcessingMs;
    const breakdown = {
      asrArrival: 0,
      parser: 0,
      context: 0,
      lookup: 0,
      confidence: 0,
      event: 0,
      ui: 0
    };
    for (const r of this.history) {
      breakdown.asrArrival += r.asrDeliveryMs;
      breakdown.parser += r.parserLatencyMs;
      breakdown.context += r.contextLatencyMs;
      breakdown.lookup += r.lookupLatencyMs;
      breakdown.confidence += r.confidenceLatencyMs;
      breakdown.event += r.eventLatencyMs;
      breakdown.ui += r.uiLatencyMs;
    }
    Object.keys(breakdown).forEach((k) => {
      breakdown[k] = parseFloat((breakdown[k] / count).toFixed(2));
    });
    const slaBreached = p95 > this.slaTargetMs;
    let bottleneck = "None";
    let maxCompVal = 0;
    for (const [k, v] of Object.entries(breakdown)) {
      if (v > maxCompVal) {
        maxCompVal = v;
        bottleneck = k;
      }
    }
    if (breakdown.asrArrival > 150) {
      bottleneck = "ASR Speech Delivery (Audio Jitter)";
    } else if (bottleneck === "parser") {
      bottleneck = "Token Parser";
    } else if (bottleneck === "lookup") {
      bottleneck = "Bible Index Lookup";
    } else if (bottleneck === "ui") {
      bottleneck = "DOM / UI Rendering";
    } else if (bottleneck === "context") {
      bottleneck = "Context Resolution";
    }
    this.stats = {
      p50,
      p90,
      p95,
      p99,
      max,
      min,
      avg,
      current,
      count,
      slaBreached,
      bottleneck,
      queueDepth: this.queueDepth,
      droppedEvents: this.droppedEventsCount,
      breakdown
    };
    if (slaBreached) {
      eventBus.emit("telemetry:sla_breached", {
        p95,
        target: this.slaTargetMs,
        bottleneck
      });
    }
  }
  getStats() {
    return this.stats;
  }
  getHistory() {
    return this.history;
  }
  reset() {
    this.history = [];
    this.droppedEventsCount = 0;
    this.queueDepth = 0;
    this.recalculateStats();
  }
};
var latencyTelemetry = new LatencyTelemetry();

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
    s = s.replace(/[,;?!'"()[\].…]/g, " ");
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
    if (parts.length >= 2 && parts.every((p) => /^\d$/.test(p) || _StreamingScriptureParser.DIGIT_WORDS[p] !== void 0)) {
      return parseInt(parts.map((p) => /^\d$/.test(p) ? p : String(_StreamingScriptureParser.DIGIT_WORDS[p])).join(""), 10);
    }
    if (parts.length >= 2 && !parts.includes("hundred")) {
      const firstVal = /^\d+$/.test(parts[0]) ? parseInt(parts[0], 10) : SPOKEN_NUMBERS[parts[0]];
      if (firstVal >= 1 && firstVal <= 9) {
        let rest = 0;
        let restOk = true;
        for (const p of parts.slice(1)) {
          const v = /^\d+$/.test(p) ? parseInt(p, 10) : SPOKEN_NUMBERS[p];
          if (v === void 0) {
            restOk = false;
            break;
          }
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
    if (Date.now() - (this.streamingState.lastActivityTime || 0) > 45e3) {
      this.resetStreamingState();
    }
    this.streamingState.lastActivityTime = Date.now();
    const normalized = _StreamingScriptureParser.normalizeASR(text);
    const tokens = normalized.split(/\s+/).filter(Boolean);
    const contextBook = activeContext.currentBook || this.streamingState.bookCandidate;
    const mentionedBook = this.findMentionedBook(tokens);
    const foreignBook = mentionedBook && contextBook && mentionedBook !== contextBook ? mentionedBook : null;
    if (foreignBook) this.streamingState.bookCandidate = foreignBook;
    const contextUsable = !foreignBook;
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
    if (verseOnlyMatch && contextUsable && (activeContext.currentBook || this.streamingState.bookCandidate)) {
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
    if (chOnlyMatch && contextUsable && (activeContext.currentBook || this.streamingState.bookCandidate)) {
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
        if (len === 1 && slice[0] === "songs" && isNumTok(tokens[i + 1])) {
          book = "Psalms";
          bookLen = 1;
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
        const cand = slice.join(" ");
        if (BOOK_ALIASES[cand]) return BOOK_ALIASES[cand];
        const squashed = slice.join("");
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

// src/features/ai/scriptureVerification.js
function verifyVerseSync(book, chapter, verse, translation = "WEB") {
  if (!book || !chapter || !verse) return { verified: false, text: null };
  if (!BibleData.isLoaded()) return { verified: false, text: null };
  const text = BibleData.getVerse(book, chapter, verse, translation);
  return text ? { verified: true, text } : { verified: false, text: null };
}
function isProjectableDetection(det) {
  return !!det && det.status === "confirmed" && typeof det.text === "string" && det.text.trim().length > 0;
}
function parseReferenceString(ref) {
  if (!ref || typeof ref !== "string") return null;
  const m = ref.trim().match(/^(.+?)\s+(\d+):(\d+)$/);
  if (!m) return null;
  const rawBook = m[1].trim().toLowerCase();
  const book = BOOK_ALIASES[rawBook] || BOOK_ALIASES[rawBook.replace(/\s+/g, "")] || m[1].trim();
  return { book, chapter: parseInt(m[2], 10), verse: parseInt(m[3], 10) };
}
function verifyReferenceString(ref, translation = "WEB") {
  const parts = parseReferenceString(ref);
  if (!parts) return { verified: false, text: null, parts: null };
  const v = verifyVerseSync(parts.book, parts.chapter, parts.verse, translation);
  return { ...v, parts };
}
function reverifyDetection(det) {
  if (isProjectableDetection(det)) return true;
  if (!det) return false;
  const parts = det.book ? { book: det.book, chapter: det.chapter, verse: det.verse } : parseReferenceString(det.reference);
  if (!parts) return false;
  const v = verifyVerseSync(parts.book, parts.chapter, parts.verse, det.translation || "WEB");
  if (!v.verified) return false;
  det.book = parts.book;
  det.chapter = parts.chapter;
  det.verse = parts.verse;
  det.status = "confirmed";
  det.text = v.text;
  return true;
}
var DIGIT_BOOK_PATTERN = "Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1\\s*Samuel|2\\s*Samuel|1\\s*Kings|2\\s*Kings|1\\s*Chronicles|2\\s*Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1\\s*Corinthians|2\\s*Corinthians|Galatians|Ephesians|Philippians|Colossians|1\\s*Thessalonians|2\\s*Thessalonians|1\\s*Timothy|2\\s*Timothy|Titus|Philemon|Hebrews|James|1\\s*Peter|2\\s*Peter|1\\s*John|2\\s*John|3\\s*John|Jude|Revelation";
var DIGIT_REF_REGEX = new RegExp(`\\b(${DIGIT_BOOK_PATTERN})\\s+(\\d+)(?::(\\d+)|\\s+verse\\s+(\\d+))?\\b`, "gi");
var CHAPTER_WORD_REGEX = new RegExp(`\\b(${DIGIT_BOOK_PATTERN})\\s+chapter\\s+(\\d+)\\b`, "gi");
var BOOK_HINT_REGEX = /\b(verse|chapter|psalms?|matthew|mark|luke|john|acts|romans|genesis|exodus|isaiah|jeremiah|proverbs|hebrews|revelation|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|timotheus|peter|james|daniel|ezekiel|samuel|kings|chronicles|nehemiah|esther|job|ecclesiastes|lamentations|hosea|joel|amos|jonah|micah|habakkuk|zechariah|malachi|deuteronomy|leviticus|numbers|joshua|judges|ruth|ezra|titus|philemon|jude)\b/i;
function canonicalBookName(raw) {
  const squashed = String(raw || "").trim().replace(/\s+/g, " ");
  if (squashed.toLowerCase() === "psalm") return "Psalms";
  return BOOK_ALIASES[squashed.toLowerCase()] || squashed;
}
function extractScriptureMentions(segments) {
  const anchors = [];
  const anchorKeys = /* @__PURE__ */ new Set();
  const chapterMentions = [];
  const mentionKeys = /* @__PURE__ */ new Set();
  const dropped = [];
  const noteDropped = (ref) => {
    if (ref && !dropped.includes(ref)) dropped.push(ref);
  };
  const addAnchor = (book, chapter, verse) => {
    const reference = `${book} ${chapter}:${verse}`;
    const v = verifyVerseSync(book, chapter, verse);
    if (!v.verified) {
      noteDropped(reference);
      return;
    }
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
    const text = typeof seg === "string" ? seg : seg && seg.text || "";
    if (!text) continue;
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
        verse: m[3] ? parseInt(m[3], 10) : m[4] ? parseInt(m[4], 10) : null
      });
    }
    hits.sort((a, b) => a.idx - b.idx);
    for (const h of hits) {
      if (h.verse) addAnchor(h.book, h.chapter, h.verse);
      else addChapterMention(h.book, h.chapter);
    }
    if (BOOK_HINT_REGEX.test(text)) {
      try {
        const parsed = new StreamingScriptureParser().parse(text, {});
        if (parsed && parsed.valid && parsed.book) {
          if (parsed.isCandidate) addChapterMention(parsed.book, parsed.chapter);
          else if (parsed.verse) addAnchor(parsed.book, parsed.chapter, parsed.verse);
        }
      } catch (e) {
      }
    }
  }
  const filteredMentions = chapterMentions.filter(
    (cm) => !anchors.some((a) => a.book === cm.book && a.chapter === cm.chapter)
  );
  return { anchors, chapterMentions: filteredMentions, dropped };
}
var SUMMARY_REF_REGEX = new RegExp(`\\b(${DIGIT_BOOK_PATTERN})\\s+(\\d+)(?::(\\d+)|\\s+verse\\s+(\\d+))\\b`, "gi");
var QUOTE_REGEX = /["“]([^"”]{15,})["”]/g;
function normalizeForCompare(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}
function quoteMatchesBundledText(quote, bundledText) {
  const q = normalizeForCompare(quote);
  const t = normalizeForCompare(bundledText);
  if (q.length < 15 || !t) return false;
  return t.includes(q) || q.includes(t);
}
function verifyGeneratedSummary(summary) {
  if (!summary || typeof summary !== "object") return summary;
  const markField = (value) => {
    if (typeof value !== "string" || !value) return value;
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

// src/stores/aiStore.js
var AIStore = class {
  constructor() {
    this.isListening = false;
    this.interimTranscript = "";
    this.autopilotMode = "Assisted";
    this.autoApproveThreshold = 95;
    this.reviewThreshold = 85;
    this.maxTranscriptSegments = 200;
    this.maxDetectedScriptures = 50;
    this.maxMicroNotes = 50;
    this.transcriptSegments = [];
    this.detectedScriptures = [];
    this.microNoteEvents = [];
    this.notes = [];
    this.summary = { title: "", oneLiner: "", detailed: "", keyPoints: [] };
    this.detectedSongs = [];
    this.sessionNotice = null;
    this.sessionStartedAt = null;
    this.targetLanguage = "French";
    this.supportedLanguages = [
      "English",
      "French",
      "Portuguese",
      "Spanish",
      "Arabic",
      "Yoruba",
      "Igbo",
      "Hausa",
      "Nigerian Pidgin",
      "Swahili"
    ];
    this.listeners = /* @__PURE__ */ new Set();
    this.initPresentationListener();
  }
  initPresentationListener() {
    eventBus.on("scripture:ready", (payload) => {
      if (!payload || !payload.reference) return;
      if (!payload.text || !String(payload.text).trim()) return;
      if (payload.action === "LIVE") {
        liveStore.goLive({
          type: "scripture",
          title: `${payload.reference} (${payload.translation || "WEB"})`,
          reference: payload.reference,
          text: payload.text,
          subtitle: `AI Autopilot Live (${(payload.confidence * 100).toFixed(1)}%)`,
          speakerNotes: `AI Live trigger. Latency: ${payload.latencyMs || 0}ms`
        }, "AI Autopilot");
      } else if (payload.action === "PREVIEW") {
        liveStore.setPreview({
          type: "scripture",
          title: `${payload.reference} (${payload.translation || "WEB"})`,
          reference: payload.reference,
          text: payload.text,
          subtitle: `AI Recommended (${(payload.confidence * 100).toFixed(1)}%)`,
          speakerNotes: `AI Staged recommendation. Latency: ${payload.latencyMs || 0}ms`
        }, "AI Recommendation");
      }
    });
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  notify() {
    const state = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (e) {
      }
    });
    eventBus.emit("ai:changed", state);
  }
  getState() {
    return {
      isListening: this.isListening,
      interimTranscript: this.interimTranscript || "",
      autopilotMode: this.autopilotMode,
      transcriptSegments: this.transcriptSegments,
      detectedScriptures: this.detectedScriptures,
      microNoteEvents: this.microNoteEvents,
      detectedSongs: this.detectedSongs,
      notes: this.notes,
      summary: this.summary,
      sessionNotice: this.sessionNotice,
      sessionStartedAt: this.sessionStartedAt,
      targetLanguage: this.targetLanguage,
      supportedLanguages: this.supportedLanguages,
      telemetry: latencyTelemetry.getStats()
    };
  }
  setListening(val) {
    const newState = !!val;
    if (this.isListening === newState) return;
    if (newState && !PlanService.requireFeature("ai_listening", "start AI listening")) {
      this.sessionNotice = { kind: "info", text: PlanService.upgradeMessage("ai_listening") };
      this.notify();
      return;
    }
    this.isListening = newState;
    if (this.isListening) {
      this.sessionStartedAt = Date.now();
      this.sessionNotice = null;
    } else {
      this.sessionStartedAt = null;
      this.interimTranscript = "";
    }
    setTimeout(() => {
      AuditLogger.log({
        action: this.isListening ? "AI_LISTENING_STARTED" : "AI_LISTENING_PAUSED",
        resource: "Speech-to-Text Pipeline"
      }).catch(() => {
      });
    }, 0);
    eventBus.emit("ai:listening_changed", newState);
    this.notify();
  }
  /**
   * Record (or clear) the operator-facing session notice: why the
   * session stopped, or that it is running on a fallback engine.
   * The speech engine sets this on its error paths BEFORE flipping
   * the listening flag off, so the state the operator sees always
   * explains itself (2026-12-05).
   */
  setSessionNotice(notice) {
    this.sessionNotice = notice || null;
    this.notify();
  }
  setInterimTranscript(text) {
    this.interimTranscript = text || "";
    eventBus.emit("ai:interim", {
      text: this.interimTranscript,
      speaker: "Senior Pastor",
      timestamp: (/* @__PURE__ */ new Date()).toLocaleTimeString()
    });
  }
  addTranscriptSegment(segment) {
    this.interimTranscript = "";
    if (!this._transcriptStartMs) this._transcriptStartMs = Date.now();
    if (segment && typeof segment.elapsedMs !== "number") {
      segment.elapsedMs = Math.max(0, Date.now() - this._transcriptStartMs);
    }
    this.transcriptSegments.push(segment);
    if (this.transcriptSegments.length > this.maxTranscriptSegments) {
      this.transcriptSegments.shift();
    }
    eventBus.emit("ai:transcript_added", segment);
    this.notify();
  }
  addDetectedScripture(detection) {
    if (!detection || !detection.reference) return;
    if (detection.isCorrection && detection.supersededRef) {
      this.detectedScriptures.forEach((item) => {
        if (item.reference.toLowerCase() === detection.supersededRef.toLowerCase()) {
          item.status = "superseded";
        }
      });
    }
    const exists = this.detectedScriptures.find(
      (d) => d.reference.toLowerCase() === detection.reference.toLowerCase() && d.status !== "superseded"
    );
    if (exists) {
      const wasLive = exists.status === "live";
      exists.confidence = Math.max(exists.confidence, detection.confidence);
      exists.timestamp = detection.timestamp;
      this.notify();
      if (!wasLive && this.autopilotMode === "Automatic" && exists.confidence >= this.autoApproveThreshold && reverifyDetection(exists)) {
        eventBus.emit("scripture:ready", {
          event: "SCRIPTURE_READY",
          reference: exists.reference,
          translation: exists.translation || "WEB",
          text: exists.text,
          confidence: exists.confidence / 100,
          action: "LIVE",
          latencyMs: exists.telemetry?.totalProcessingMs || 0
        });
        exists.status = "live";
        setTimeout(() => {
          AuditLogger.log({
            action: "AI_SCRIPTURE_SENT_LIVE",
            resource: exists.reference,
            details: `Confidence: ${exists.confidence}%, Mode: ${this.autopilotMode}`
          }).catch(() => {
          });
        }, 0);
        this.notify();
      }
      return;
    }
    this.detectedScriptures.unshift(detection);
    if (this.detectedScriptures.length > this.maxDetectedScriptures) {
      this.detectedScriptures.pop();
    }
    eventBus.emit("ai:scripture_detected", detection);
    const projectable = isProjectableDetection(detection);
    const action = !projectable ? "NONE" : this.autopilotMode === "Automatic" && detection.confidence >= this.autoApproveThreshold ? "LIVE" : this.autopilotMode === "Assisted" || this.autopilotMode === "Automatic" ? "PREVIEW" : "NONE";
    if (action !== "NONE") {
      eventBus.emit("scripture:ready", {
        event: "SCRIPTURE_READY",
        reference: detection.reference,
        translation: detection.translation || "WEB",
        text: detection.text,
        confidence: detection.confidence / 100,
        action,
        latencyMs: detection.telemetry?.totalProcessingMs || 0
      });
    }
    if (action === "LIVE") {
      detection.status = "live";
      setTimeout(() => {
        AuditLogger.log({
          action: "AI_SCRIPTURE_SENT_LIVE",
          resource: detection.reference,
          details: `Confidence: ${detection.confidence}%, Mode: ${this.autopilotMode}`
        }).catch(() => {
        });
      }, 0);
    } else if (projectable) {
      eventBus.emit("toast:notify", {
        type: "info",
        title: "Scripture Detected",
        message: `${detection.reference} (${detection.confidence.toFixed(1)}% confidence)`
      });
    } else {
      eventBus.emit("toast:notify", {
        type: "info",
        title: "Scripture Noted",
        message: `${detection.reference} could not be verified in the bundled Bible \u2014 kept as a note only.`
      });
    }
    this.notify();
  }
  addMicroNoteEvent(event) {
    if (!event) return;
    this.microNoteEvents.unshift(event);
    if (this.microNoteEvents.length > this.maxMicroNotes) {
      this.microNoteEvents.pop();
    }
    eventBus.emit("ai:micro_note", event);
    this.notify();
  }
  setNotes(newNotes) {
    if (Array.isArray(newNotes)) {
      this.notes = newNotes;
      eventBus.emit("ai:notes_updated", this.notes);
      this.notify();
    }
  }
  setSummary(newSummary) {
    if (newSummary && typeof newSummary === "object") {
      this.summary = { ...this.summary, ...newSummary };
      eventBus.emit("ai:summary_updated", this.summary);
      this.notify();
    }
  }
  setTargetLanguage(lang) {
    if (lang && this.supportedLanguages.includes(lang)) {
      this.targetLanguage = lang;
      this.notify();
    }
  }
  clearTranscript() {
    this._transcriptStartMs = null;
    this.transcriptSegments = [];
    this.interimTranscript = "";
    this.notify();
  }
  clearDetections() {
    this.detectedScriptures = [];
    this.notify();
  }
  toggleListening() {
    this.setListening(!this.isListening);
    eventBus.emit("toast:notify", {
      type: this.isListening ? "success" : "info",
      title: this.isListening ? "AI Listening Active" : "AI Listening Paused",
      message: this.isListening ? "Real-time audio processing active (<=300ms SLA)." : "AI audio capture paused."
    });
  }
  setAutoApproveThreshold(value) {
    const v = Number(value);
    if (v >= 50 && v <= 100) {
      this.autoApproveThreshold = v;
      this.notify();
    }
  }
  setAutopilotMode(mode) {
    if (!requirePermission("can_manage_ai", "change the AI autopilot mode")) return;
    this.autopilotMode = mode;
    if (mode === "Emergency") {
      liveStore.triggerEmergency();
    }
    setTimeout(() => {
      AuditLogger.log({
        action: "AUTOPILOT_MODE_CHANGED",
        resource: mode
      }).catch(() => {
      });
    }, 0);
    this.notify();
  }
  /**
   * Projection gate (2026-12-06): an operator pressing Preview / Go
   * Live on a detection re-verifies it against the bundled Bible at
   * press time. A detection recorded before the Bible data finished
   * loading upgrades in place when it verifies; one that does not
   * verify (e.g. a verse that does not exist) is refused honestly and
   * never reaches the stage.
   * @returns {boolean} true when the item may be projected.
   */
  _ensureProjectable(item) {
    if (reverifyDetection(item)) return true;
    eventBus.emit("toast:notify", {
      type: "warning",
      title: "Not Verified",
      message: `${item.reference} is not in the bundled Bible, so it can't be projected.`
    });
    return false;
  }
  previewScripture(detectionId) {
    const item = this.detectedScriptures.find((d) => d.id === detectionId);
    if (!item) return;
    if (!this._ensureProjectable(item)) return;
    liveStore.setPreview({
      type: "scripture",
      title: `${item.reference} (${item.translation || "WEB"})`,
      reference: item.reference,
      text: item.text,
      subtitle: `AI Detected (${item.confidence}% \xB7 ${item.type || item.method})`,
      speakerNotes: `Detected from speech at ${item.timestamp}. Match strategy: ${item.type || item.method}`
    }, "AI Detection Queue");
  }
  sendScriptureLive(detectionId, source = "Operator Approval") {
    const item = this.detectedScriptures.find((d) => d.id === detectionId);
    if (!item) return;
    if (!this._ensureProjectable(item)) return;
    item.status = "live";
    liveStore.goLive({
      type: "scripture",
      title: `${item.reference} (${item.translation || "WEB"})`,
      reference: item.reference,
      text: item.text,
      subtitle: `AI Detected (${item.confidence}% \xB7 ${item.type || item.method})`,
      speakerNotes: `Detected from speech at ${item.timestamp}. Approved by ${source}`
    }, "AI Detection Queue");
    setTimeout(() => {
      AuditLogger.log({
        action: "AI_SCRIPTURE_SENT_LIVE",
        resource: item.reference,
        details: `Confidence: ${item.confidence}%, Mode: ${this.autopilotMode}`
      }).catch(() => {
      });
    }, 0);
    this.notify();
  }
  rejectScripture(detectionId) {
    const index = this.detectedScriptures.findIndex((d) => d.id === detectionId);
    if (index >= 0) {
      const [rejected] = this.detectedScriptures.splice(index, 1);
      setTimeout(() => {
        AuditLogger.log({
          action: "AI_SCRIPTURE_REJECTED",
          resource: rejected.reference
        }).catch(() => {
        });
      }, 0);
      this.notify();
    }
  }
  addDetectedSong(songMatch) {
    if (!songMatch) return;
    const exists = this.detectedSongs.some((s) => s.title.toLowerCase() === songMatch.song.title.toLowerCase());
    if (!exists) {
      this.detectedSongs.unshift({
        id: "det_song_" + Date.now(),
        title: songMatch.song.title,
        artist: songMatch.song.artist,
        confidence: songMatch.confidence,
        matchedPhrase: songMatch.matchedPhrase,
        sectionLabel: songMatch.matchedSection?.label || "Lyrics",
        rawMatch: songMatch
      });
      eventBus.emit("toast:notify", {
        type: "info",
        title: "Worship Song Detected",
        message: `Matched "${songMatch.song.title}" (${songMatch.confidence.toFixed(1)}% confidence)`
      });
      this.notify();
    }
  }
  cueDetectedSong(songId) {
    const item = this.detectedSongs.find((s) => s.id === songId);
    if (!item) return;
    liveStore.setPreview({
      type: "song",
      title: item.title,
      subtitle: `${item.artist || "Worship"} \xB7 ${item.sectionLabel}`,
      content: `[${item.sectionLabel}]
${item.matchedPhrase}`,
      reference: `${item.title} (${item.sectionLabel})`
    });
    eventBus.emit("toast:notify", {
      type: "success",
      title: "Song Staged",
      message: `Cued "${item.title}" into Preview Stage.`
    });
  }
  dismissDetectedSong(songId) {
    this.detectedSongs = this.detectedSongs.filter((s) => s.id !== songId);
    this.notify();
  }
};
var aiStore = new AIStore();

export {
  latencyTelemetry,
  streamingScriptureParser,
  isProjectableDetection,
  verifyReferenceString,
  reverifyDetection,
  extractScriptureMentions,
  verifyGeneratedSummary,
  aiStore
};

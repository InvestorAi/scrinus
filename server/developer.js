/**
 * SCRINUS Developer API helpers — pure, dependency-free pieces of the
 * public developer API (per-church API keys, 2026-12-13).
 *
 * The route handler lives in server/accounts.js (it owns the database
 * pool, memberships and the synced library stores). This module holds
 * everything that can be decided without the database: plan limits,
 * key shape, the per-key rate limiter, row sanitisers that decide
 * exactly which fields leave the server, and the Scrinus Bible lookup
 * over the bundled public-domain texts (assets/bible/*.json — the same
 * files the app itself reads; no verse text is invented or substituted).
 *
 * Hard rules honoured here:
 * - No provider names, integration internals or diagnostics in any
 *   value this module produces — church-facing plain wording only.
 * - Stream keys and ingest URLs never pass through a sanitiser.
 * - Media rows are metadata only: embedded file payloads (data URLs,
 *   blobs) are stripped by whitelist, never by blacklist.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// Plans, scopes, limits
// ---------------------------------------------------------------------------

// Mirrors PLAN_RANKS in server/accounts.js and src/core/plans.js.
const DEVELOPER_PLAN_RANKS = { free: 0, standard: 1, pro: 2, pro_founding: 2, pro_lifetime: 2, premium: 2 }; // pro_lifetime = legacy entitlement only

// Requests per minute, per API key, by the church's plan. The Free plan
// is read-only through the API; writes and streaming-related reads need
// Standard or above (the same tier that unlocks streaming in the app).
const DEVELOPER_RATE_LIMITS = { free: 60, standard: 300, pro: 600, pro_founding: 600, pro_lifetime: 600, premium: 600 };
const DEVELOPER_WINDOW_MS = 60_000;
const DEVELOPER_WRITE_MIN_RANK = 1; // Standard
const DEVELOPER_MAX_ACTIVE_KEYS = 10;
const DEVELOPER_SCOPES = ['read', 'write'];

function developerPlanRank(plan) {
  return DEVELOPER_PLAN_RANKS[String(plan || 'free').toLowerCase()] ?? 0;
}

function developerRateLimit(plan) {
  return DEVELOPER_RATE_LIMITS[String(plan || 'free').toLowerCase()] ?? DEVELOPER_RATE_LIMITS.free;
}

/** Normalise a requested scope list; write always carries read with it. */
function normaliseDeveloperScopes(input) {
  const asked = Array.isArray(input) ? input.map((s) => String(s || '').trim().toLowerCase()) : [];
  const scopes = DEVELOPER_SCOPES.filter((s) => asked.includes(s));
  if (!scopes.length) return ['read'];
  if (scopes.includes('write') && !scopes.includes('read')) scopes.unshift('read');
  return scopes;
}

// ---------------------------------------------------------------------------
// API key shape
// ---------------------------------------------------------------------------

const DEVELOPER_KEY_PREFIX = 'sk_scrinus_';

/** Mint a fresh key. Only its SHA-256 hash is ever stored. */
function mintDeveloperKey() {
  const secret = DEVELOPER_KEY_PREFIX + crypto.randomBytes(32).toString('base64url');
  return {
    secret,
    // Shown in the church's key list so a key can be recognised later;
    // far too short to be usable as a credential.
    displayPrefix: secret.slice(0, DEVELOPER_KEY_PREFIX.length + 6),
    hash: crypto.createHash('sha256').update(secret).digest('hex')
  };
}

function hashDeveloperKey(secret) {
  return crypto.createHash('sha256').update(String(secret || '')).digest('hex');
}

function looksLikeDeveloperKey(value) {
  return typeof value === 'string'
    && value.startsWith(DEVELOPER_KEY_PREFIX)
    && value.length >= DEVELOPER_KEY_PREFIX.length + 20
    && value.length <= 200;
}

// ---------------------------------------------------------------------------
// Per-key fixed-window rate limiter (in-memory, per server process —
// the same honest scope as the server's other limiters).
// ---------------------------------------------------------------------------

function createDeveloperRateLimiter(windowMs = DEVELOPER_WINDOW_MS) {
  const buckets = new Map(); // keyId -> { count, windowStart }
  return {
    /**
     * Count one request for `keyId` against `limit`.
     * Returns { allowed, limit, remaining, resetAt (epoch ms), retryAfterSeconds }.
     */
    hit(keyId, limit, now = Date.now()) {
      let entry = buckets.get(keyId);
      if (!entry || now - entry.windowStart >= windowMs) {
        entry = { count: 0, windowStart: now };
        buckets.set(keyId, entry);
        if (buckets.size > 5000) {
          for (const [k, v] of buckets) if (now - v.windowStart >= windowMs) buckets.delete(k);
        }
      }
      entry.count += 1;
      const resetAt = entry.windowStart + windowMs;
      const allowed = entry.count <= limit;
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - entry.count),
        resetAt,
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((resetAt - now) / 1000))
      };
    },
    reset() { buckets.clear(); }
  };
}

// ---------------------------------------------------------------------------
// Row sanitisers — whitelist only. The synced library rows are written
// by the app and may carry device-local fields; the API publishes the
// documented fields and nothing else.
// ---------------------------------------------------------------------------

function cleanString(value, max = 500) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function cleanStringList(value, maxItems = 20, maxLen = 60) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxItems).map((v) => cleanString(String(v ?? ''), maxLen)).filter(Boolean);
}

function sanitiseSong(row, { includeSections = false } = {}) {
  if (!row || typeof row !== 'object') return null;
  const out = {
    id: cleanString(String(row.id || ''), 120),
    title: cleanString(row.title, 200),
    artist: cleanString(row.artist, 200),
    key: cleanString(row.key, 20),
    tempo: cleanString(row.tempo, 30),
    ccli: cleanString(row.ccli, 30),
    tags: cleanStringList(row.tags)
  };
  if (includeSections) {
    out.sections = (Array.isArray(row.sections) ? row.sections : []).slice(0, 40).map((s) => ({
      id: cleanString(String(s?.id || ''), 120),
      name: cleanString(s?.name, 80),
      type: cleanString(s?.type, 30),
      lyrics: cleanString(s?.lyrics, 20000)
    }));
  }
  return out.id ? out : null;
}

function sanitiseServiceItem(row) {
  if (!row || typeof row !== 'object') return null;
  const out = {
    id: cleanString(String(row.id || ''), 120),
    title: cleanString(row.title, 200),
    time: cleanString(row.time, 30),
    type: cleanString(row.type, 60),
    duration: cleanString(row.duration, 30),
    notes: cleanString(row.notes, 2000),
    status: cleanString(row.status, 40),
    order: Number.isFinite(Number(row.order)) && row.order !== null && row.order !== undefined ? Number(row.order) : null
  };
  return out.id ? out : null;
}

function sanitiseAnnouncement(row) {
  if (!row || typeof row !== 'object') return null;
  const out = {
    id: cleanString(String(row.id || ''), 120),
    title: cleanString(row.title, 200),
    body: cleanString(row.body, 5000),
    inTicker: row.inTicker === true,
    createdAt: cleanString(row.createdAt, 40) || null,
    updatedAt: cleanString(row.updatedAt, 40) || null
  };
  return out.id ? out : null;
}

function sanitiseCustomScripture(row) {
  if (!row || typeof row !== 'object') return null;
  const out = {
    id: cleanString(String(row.id || ''), 120),
    reference: cleanString(row.reference, 120),
    translation: cleanString(row.translation, 40),
    language: cleanString(row.language, 40),
    text: cleanString(row.text, 10000),
    notes: cleanString(row.notes, 2000),
    tags: cleanStringList(row.tags)
  };
  // Custom scripture rows written by older app versions may carry no id;
  // the reference is their identity in the library.
  if (!out.id) out.id = out.reference;
  return out.reference ? out : null;
}

/** Media metadata only — the file itself stays on the church's device. */
function sanitiseMediaAsset(row) {
  if (!row || typeof row !== 'object') return null;
  const out = {
    id: cleanString(String(row.id || ''), 120),
    name: cleanString(row.name, 300),
    type: cleanString(row.type, 40),
    category: cleanString(row.category, 80),
    size: cleanString(row.size, 40),
    mime: cleanString(row.mime, 80),
    resolution: cleanString(row.resolution, 40),
    duration: cleanString(row.duration, 40)
  };
  return out.id ? out : null;
}

const ROW_SANITISERS = {
  songs: (row) => sanitiseSong(row),
  service_items: sanitiseServiceItem,
  announcements: sanitiseAnnouncement,
  custom_scriptures: sanitiseCustomScripture,
  media_assets: sanitiseMediaAsset
};

/** Sanitise a whole synced store payload (array of rows) for the API. */
function sanitiseStoreRows(storeKey, payload) {
  const sanitise = ROW_SANITISERS[storeKey];
  if (!sanitise || !Array.isArray(payload)) return [];
  return payload.map((row) => sanitise(row)).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Scrinus Bible — lookup + search over the bundled public-domain texts.
// The packs are the app's own assets (assets/bible/kjv.json,
// assets/bible/web.json), loaded lazily once and cached. Only WEB and
// KJV exist; anything else is refused, never substituted.
// ---------------------------------------------------------------------------

const BIBLE_TRANSLATIONS = ['WEB', 'KJV'];
const BIBLE_DEFAULT_TRANSLATION = 'WEB';
const BIBLE_BOOKS = [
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

// Common abbreviations a church system might send, mapped to book names.
// Full names (any case, spaces optional) always work without this table.
const BIBLE_BOOK_ALIASES = {
  gen: 'Genesis', exo: 'Exodus', exod: 'Exodus', lev: 'Leviticus', num: 'Numbers',
  deut: 'Deuteronomy', josh: 'Joshua', judg: 'Judges', psalm: 'Psalms', psa: 'Psalms',
  ps: 'Psalms', prov: 'Proverbs', eccl: 'Ecclesiastes', eccles: 'Ecclesiastes',
  'song of songs': 'Song of Solomon', canticles: 'Song of Solomon', sos: 'Song of Solomon',
  isa: 'Isaiah', jer: 'Jeremiah', lam: 'Lamentations', ezek: 'Ezekiel', dan: 'Daniel',
  hos: 'Hosea', obad: 'Obadiah', jon: 'Jonah', mic: 'Micah', nah: 'Nahum',
  hab: 'Habakkuk', zeph: 'Zephaniah', hag: 'Haggai', zech: 'Zechariah', mal: 'Malachi',
  matt: 'Matthew', mt: 'Matthew', mk: 'Mark', lk: 'Luke', jn: 'John',
  rom: 'Romans', gal: 'Galatians', eph: 'Ephesians', phil: 'Philippians',
  col: 'Colossians', tit: 'Titus', phlm: 'Philemon', heb: 'Hebrews',
  jas: 'James', rev: 'Revelation'
};

function resolveBibleBook(raw) {
  const cleaned = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  if (BIBLE_BOOK_ALIASES[cleaned]) return BIBLE_BOOK_ALIASES[cleaned];
  const squashed = cleaned.replace(/\s+/g, '');
  for (const book of BIBLE_BOOKS) {
    if (book.toLowerCase() === cleaned || book.toLowerCase().replace(/\s+/g, '') === squashed) return book;
  }
  // "1samuel" / "1 sam" style: leading number + first letters of the name.
  const numbered = cleaned.match(/^([123])\s*([a-z]+)$/);
  if (numbered) {
    const [, n, rest] = numbered;
    const hit = BIBLE_BOOKS.find((b) => b.startsWith(n + ' ')
      && b.slice(2).toLowerCase().startsWith(rest.slice(0, 3))
      && rest.length >= 3);
    if (hit) return hit;
  }
  return null;
}

/**
 * Parse "John 3:16", "John 3:16-18", "Psalm 23" (whole chapter) or
 * "1 Samuel 17:45". Returns { book, chapter, verseStart, verseEnd }
 * with verseStart null for a whole chapter, or null when the reference
 * cannot be understood. Existence is checked against the text itself.
 */
function parseBibleReference(raw) {
  const text = String(raw || '').trim().replace(/\s+/g, ' ');
  const match = text.match(/^(.+?)\s+(\d{1,3})(?::(\d{1,3})(?:\s*-\s*(\d{1,3}))?)?$/);
  if (!match) return null;
  const book = resolveBibleBook(match[1]);
  if (!book) return null;
  const chapter = parseInt(match[2], 10);
  const verseStart = match[3] ? parseInt(match[3], 10) : null;
  const verseEnd = match[4] ? parseInt(match[4], 10) : verseStart;
  if (chapter < 1 || (verseStart !== null && verseStart < 1)) return null;
  if (verseEnd !== null && verseEnd < verseStart) return null;
  if (verseEnd !== null && verseEnd - verseStart > 49) return null; // 50 verses max per lookup
  return { book, chapter, verseStart, verseEnd };
}

const biblePacks = new Map(); // translation -> { books: [{ name, chapters }] }
function loadBiblePack(translation) {
  if (biblePacks.has(translation)) return biblePacks.get(translation);
  let pack = null;
  try {
    const file = path.join(__dirname, '..', 'assets', 'bible', translation.toLowerCase() + '.json');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    pack = {
      books: (parsed.books || []).map((b) => ({ name: b.b, chapters: b.c || [] }))
    };
  } catch (e) {
    pack = null; // asset missing on this install — callers answer honestly
  }
  biblePacks.set(translation, pack);
  return pack;
}

function normaliseBibleTranslation(raw) {
  const t = String(raw || BIBLE_DEFAULT_TRANSLATION).trim().toUpperCase();
  return BIBLE_TRANSLATIONS.includes(t) ? t : null;
}

/**
 * Look up a parsed reference. Returns
 * { reference, book, chapter, translation, verses: [{ verse, text }] }
 * or null when the book/chapter/verse is not in the text (a verse that
 * does not exist is never invented), or 'unavailable' when the bundled
 * text asset is missing on this server.
 */
function lookupBible(reference, translation) {
  const pack = loadBiblePack(translation);
  if (!pack) return 'unavailable';
  const book = pack.books.find((b) => b.name === reference.book);
  if (!book) return null;
  const chapterVerses = book.chapters[reference.chapter - 1];
  if (!Array.isArray(chapterVerses) || !chapterVerses.length) return null;
  const start = reference.verseStart === null ? 1 : reference.verseStart;
  const end = reference.verseEnd === null ? chapterVerses.length : reference.verseEnd;
  if (start > chapterVerses.length || end > chapterVerses.length) return null;
  const verses = [];
  for (let v = start; v <= end; v += 1) verses.push({ verse: v, text: chapterVerses[v - 1] });
  const label = reference.verseStart === null
    ? `${reference.book} ${reference.chapter}`
    : (end > start
      ? `${reference.book} ${reference.chapter}:${start}-${end}`
      : `${reference.book} ${reference.chapter}:${start}`);
  return { reference: label, book: reference.book, chapter: reference.chapter, translation, verses };
}

/** Full-text search over one translation; capped, first matches first. */
function searchBible(query, translation, limit = 25) {
  const pack = loadBiblePack(translation);
  if (!pack) return 'unavailable';
  const q = String(query || '').trim().toLowerCase();
  if (q.length < 2) return [];
  const cap = Math.min(Math.max(1, limit || 25), 25);
  const results = [];
  for (const book of pack.books) {
    for (let ci = 0; ci < book.chapters.length; ci += 1) {
      const chapter = book.chapters[ci];
      for (let vi = 0; vi < chapter.length; vi += 1) {
        if (chapter[vi].toLowerCase().includes(q)) {
          results.push({
            reference: `${book.name} ${ci + 1}:${vi + 1}`,
            book: book.name,
            chapter: ci + 1,
            verse: vi + 1,
            translation,
            text: chapter[vi]
          });
          if (results.length >= cap) return results;
        }
      }
    }
  }
  return results;
}

module.exports = {
  DEVELOPER_PLAN_RANKS,
  DEVELOPER_RATE_LIMITS,
  DEVELOPER_WINDOW_MS,
  DEVELOPER_WRITE_MIN_RANK,
  DEVELOPER_MAX_ACTIVE_KEYS,
  DEVELOPER_SCOPES,
  DEVELOPER_KEY_PREFIX,
  developerPlanRank,
  developerRateLimit,
  normaliseDeveloperScopes,
  mintDeveloperKey,
  hashDeveloperKey,
  looksLikeDeveloperKey,
  createDeveloperRateLimiter,
  cleanString,
  cleanStringList,
  sanitiseSong,
  sanitiseServiceItem,
  sanitiseAnnouncement,
  sanitiseCustomScripture,
  sanitiseMediaAsset,
  sanitiseStoreRows,
  BIBLE_TRANSLATIONS,
  BIBLE_DEFAULT_TRANSLATION,
  BIBLE_BOOKS,
  resolveBibleBook,
  parseBibleReference,
  normaliseBibleTranslation,
  lookupBible,
  searchBible
};

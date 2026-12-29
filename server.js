/**
 * SCRINUS Church OS - Production Local Broadcast & Web Server
 * Zero-dependency Node.js HTTP server with ES module support, range streaming, and LAN broadcast.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

// Hosted accounts (churches, team memberships, cloud sync, platform admin).
// Optional infrastructure: fully inert when DATABASE_URL is not set. See
// server/accounts.js for the design notes.
const { initSentry, captureError } = require('./server/sentry');
initSentry();

const { initAccounts, handleAccountsApi, handleDeveloperApi, getSoleAccountIdForUser, accountsStatus, authenticate: authenticateAccountRequest, getCallerMaxPlanRank, getPlatformAiKey, getAiIntegrationStatus, getPlatformAiModel, getPlatformMeetingRelay, getPlatformControlKey } = require('./server/accounts');

const DEFAULT_PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;
const ROOT_DIR = __dirname;

// Public ScrinusMeet address (owner, 2026-12-29): internet guests must
// work with no per-browser setup. Deployments may pin the address with
// SCRINUS_PUBLIC_URL (or SCRINUS_MEET_PUBLIC_URL); otherwise the server
// reports its own public origin from the request. This is a public URL,
// never a secret.
function configuredPublicUrl() {
  const raw = String(process.env.SCRINUS_PUBLIC_URL || process.env.SCRINUS_MEET_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return '';
    return u.origin;
  } catch (e) { return ''; }
}
function requestPublicUrl(req) {
  const configured = configuredPublicUrl();
  if (configured) return configured;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return '';
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() ||
    (/(^|\.)fly\.dev$|(^|\.)brandavox\.com$/.test(host) ? 'https' : 'http');
  return `${proto}://${host}`;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

// ============================================================================
// SCRINUS Control API (v1) — implemented 2026-12-03 (audit finding S3).
//
// The application state lives in the operator's browser, so this server is a
// relay: the running SCRINUS app (the "console") keeps an SSE channel open to
// /api/v1/console/stream; API calls are forwarded down that channel and the
// console answers via /api/v1/console/respond. External tools (Stream Deck,
// OBS companions, church systems) therefore control the REAL live state, and
// every answer they get back is the console's actual response — never a guess
// made by the file server. If no console is connected, calls fail honestly
// with 503 console_offline instead of pretending to succeed.
// ============================================================================
const apiConsoles = new Set();
const apiEventSubscribers = new Set();
const apiStreamIdentity = new Map(); // SSE res (console or subscriber) -> bound identity (P2)
const apiStatusByIdentity = new Map(); // console identity -> last status it posted (P2)
const apiPending = new Map();
let apiLastStatus = null;
let apiRequestSeq = 0;

function apiJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function apiReadBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      data += chunk;
      if (data.length > 1_000_000) {
        settled = true;
        // Do NOT destroy the socket (the old behaviour): the caller
        // needs it alive to answer 413. Drain and discard the rest of
        // the upload instead — the same fix apiReadBodyLarge got in
        // the 2026-12-04 audit. Destroying the socket made oversized
        // bodies (e.g. to /accounts/login) surface as an empty proxy
        // 502 with the server's 413 never sent (pentest P6, 2026-12-06).
        req.removeAllListeners('data');
        req.resume();
        reject(new Error('body_too_large'));
      }
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function apiSse(res, event, payload) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

// --- Content Security Policy (2026-12-29) -----------------------------------
// Inline scripts run only with a per-response nonce stamped onto the
// page's own <script>/<style> elements (stampHtmlNonce below) —
// 'unsafe-inline' is gone from script-src, and script-src-attr 'none'
// refuses inline event handlers. The static public site enforces the
// same policy with build-generated hashes instead of a nonce (see
// scripts/build_standalone.js, which rewrites vercel.json).
// Deliberately still broad, with reasons:
//  - connect-src https:/wss: — a church may point the console at its
//    own meeting house (operator override) and the AI listening
//    stream connects to the transcription provider; both are
//    operator-chosen https/wss endpoints CSP cannot enumerate.
//  - img-src/media-src https: — churches present images and video
//    hosted at URLs they supply.
//  - style-src-attr 'unsafe-inline' — the app renders thousands of
//    style attributes; style injection cannot execute script.
// frame-src is narrowed to self + the tag manager noscript frame:
// no embed feature loads third-party frames.
function cspPolicy(nonce, isHttps) {
  const n = nonce ? ` 'nonce-${nonce}'` : '';
  return (
    `default-src 'self'; script-src 'self'${n} https://www.googletagmanager.com; ` +
    `script-src-elem 'self'${n} https://www.googletagmanager.com; script-src-attr 'none'; ` +
    `style-src 'self'${n} https://fonts.googleapis.com; ` +
    `style-src-elem 'self'${n} https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; ` +
    "font-src 'self' https://fonts.gstatic.com data:; " +
    "img-src 'self' data: blob: https: https://www.googletagmanager.com https://www.google-analytics.com; " +
    "media-src 'self' data: blob: https:; " +
    "connect-src 'self' https: wss: https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com; " +
    "frame-src 'self' https://www.googletagmanager.com; worker-src 'self' blob:; " +
    "manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; " +
    "frame-ancestors 'self'" +
    // Only on HTTPS responses: a LAN install served over plain HTTP
    // must not be told to upgrade its own subresources to HTTPS.
    (isHttps ? '; upgrade-insecure-requests' : '')
  );
}

// Stamp the response nonce onto the page's own script/style elements
// and publish it in a meta tag for the two places that write a child
// document (Super Admin console) — the child inherits this CSP, so
// its elements need the same nonce. Only ever applied to HTML this
// server renders from its own files, never to uploaded content.
function stampHtmlNonce(html, nonce) {
  const stamped = html.replace(
    /<(script|style)(?=[\s>])((?:[^>"']|"[^"]*"|'[^']*')*)>/gi,
    (tag, name, attrs) => (/\snonce\s*=/i.test(attrs) ? tag : `<${name} nonce="${nonce}"${attrs}>`)
  );
  return stamped.replace(/<head(?=[\s>])[^>]*>/i, (head) => `${head}<meta name="csp-nonce" content="${nonce}" />`);
}

// --- Security hardening (audit 2026-12-04) -----------------------------------
// Timing-safe string comparison for every token check (peer tokens, host
// tokens, phone tokens, the control key). Length is checked first because
// timingSafeEqual requires equal-length buffers.
function safeEqual(a, b) {
  const ba = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  return ba.length > 0 && ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Per-IP fixed-window rate limiting for the unauthenticated surfaces
// (pairing, meeting create/join, uploads, control relay). In-memory and
// deliberately generous — legitimate church use never comes close; it
// exists to blunt code guessing and resource exhaustion, nothing more.
const rateBuckets = new Map(); // `${bucket}|${ip}` -> { count, windowStart }
function rateLimited(req, bucket, limit, windowMs = 60_000) {
  // Key on the LAST X-Forwarded-For entry — the hop the hosting proxy
  // appended. The first entry is caller-supplied, so keying on it let
  // a caller mint a fresh rate-limit identity per request by rotating
  // a spoofed header (security test 2026-12-13).
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map((v) => v.trim()).filter(Boolean);
  const ip = fwd[fwd.length - 1] || req.socket?.remoteAddress || 'unknown';
  const key = `${bucket}|${ip}`;
  const now = Date.now();
  let entry = rateBuckets.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    entry = { count: 0, windowStart: now };
    rateBuckets.set(key, entry);
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) if (now - v.windowStart > windowMs) rateBuckets.delete(k);
    }
  }
  entry.count += 1;
  // Standard rate-limit headers on the response (counts only), so
  // clients can back off before refusal; Retry-After when refused.
  try {
    if (req.res && !req.res.headersSent) {
      req.res.setHeader('X-RateLimit-Limit', String(limit));
      req.res.setHeader('X-RateLimit-Remaining', String(Math.max(limit - entry.count, 0)));
      req.res.setHeader('X-RateLimit-Reset', String(Math.ceil((entry.windowStart + windowMs) / 1000)));
      if (entry.count > limit) {
        req.res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000))));
      }
    }
  } catch (e) { /* headers are advisory */ }
  return entry.count > limit;
}

// Same fixed-window limiter keyed on an arbitrary identity (a meeting
// peer, a signed-in user) instead of an IP — per-IP limits alone let one
// admitted peer / one account spend without bound from rotating IPs, and
// punish a whole church behind one NAT for one person's traffic
// (security audit 2026-12-13, M1/L2).
function rateLimitedKey(identity, bucket, limit, windowMs = 60_000) {
  const key = `${bucket}|${identity}`;
  const now = Date.now();
  let entry = rateBuckets.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    entry = { count: 0, windowStart: now };
    rateBuckets.set(key, entry);
    if (rateBuckets.size > 10000) {
      for (const [k, v] of rateBuckets) if (now - v.windowStart > windowMs) rateBuckets.delete(k);
    }
  }
  entry.count += 1;
  return entry.count > limit;
}

// HTTP Control API key (opt-in enforcement). The console channel and the
// control relay were designed for a trusted church LAN, where any device
// on the network may drive the console. When this same server is exposed
// to the internet (the public meetings deployment), a control key can be
// set — SCRINUS_CONTROL_KEY in the server environment, or by the
// platform owner in the Super Admin console (the environment wins when
// both are set): the external control routes then refuse every caller
// that does not present the key. The app console itself never holds the
// key (sweep, 2026-12-06): it authenticates to the console channel and
// pairing start with its church account session instead. Unset = the
// original LAN behaviour; /api/v1/admin/status reports which mode is live.
//
// Transport (audit S1, 2026-12-06): the master key travels ONLY in the
// x-scrinus-control-key header — never in a URL, where it would land in
// server/proxy logs and browser history. The two SSE streams cannot set
// headers (EventSource), so they instead carry a short-lived,
// single-purpose stream token minted by POST /api/v1/control/stream-token
// (header-authenticated). A stream token grants nothing but opening
// those streams, and it expires after ~10 minutes.
const CONTROL_KEY = process.env.SCRINUS_CONTROL_KEY || '';
// Sweep (2026-12-06): the control key is platform configuration. The
// SCRINUS_CONTROL_KEY environment, when set, stays authoritative;
// otherwise the key the platform owner set in the Super Admin console
// (platform settings, cached by the accounts module) applies. Churches
// never hold the key — the app console authenticates to the console
// channel with its church account session (see the gate below).
function effectiveControlKey() {
  return CONTROL_KEY || getPlatformControlKey();
}
function controlKeyOk(req) {
  const key = effectiveControlKey();
  if (!key) return !(process.env.FLY_APP_NAME || process.env.SCRINUS_REQUIRE_CONTROL_KEY === '1');
  const provided = req.headers['x-scrinus-control-key'] || '';
  return safeEqual(provided, key);
}
const STREAM_TOKEN_TTL_MS = 10 * 60 * 1000;
const streamTokens = new Map(); // token -> { expiresAt, identity }
// Pentest P2 (2026-12-06): a stream token is bound to the identity that
// minted it (a church account's user id, the control key, or open mode),
// so the console channel a token opens belongs to that identity alone —
// one church's token can no longer register as another church's console.
function mintStreamToken(identity) {
  const now = Date.now();
  for (const [token, rec] of streamTokens) if (rec.expiresAt <= now) streamTokens.delete(token);
  const token = crypto.randomBytes(32).toString('base64url');
  streamTokens.set(token, { expiresAt: now + STREAM_TOKEN_TTL_MS, identity: identity || 'open' });
  return { token, expiresInSeconds: STREAM_TOKEN_TTL_MS / 1000 };
}
function streamTokenRecord(req, parsedUrl) {
  const provided = (parsedUrl && parsedUrl.searchParams.get('stream_token')) || '';
  if (!provided) return null;
  const rec = streamTokens.get(provided);
  if (!rec) return null;
  if (rec.expiresAt <= Date.now()) { streamTokens.delete(provided); return null; }
  return rec;
}
function streamTokenOk(req, parsedUrl) {
  if (!effectiveControlKey()) return true;
  if (controlKeyOk(req)) return true; // header-capable stream clients may present the key directly
  return !!streamTokenRecord(req, parsedUrl);
}
// SSE routes gated by the control key: they accept a stream token (or the
// header key), never the master key in the query string.
const CONTROL_STREAM_ROUTES = ['/api/v1/console/stream', '/api/v1/events'];
const CONTROL_GATED_PREFIXES = [
  '/api/v1/console/',
  '/api/v1/control/',
  '/api/v1/events',
  '/api/v1/live/',
  '/api/v1/presentation/',
  '/api/v1/bible/',
  '/api/v1/ai/',
  '/api/v1/pairing/start'
];

// Larger body reader for Phone Companion media uploads (photos/videos as
// base64 data URLs). The standard apiReadBody cap (1 MB) stays in force
// for every control-API route.
function apiReadBodyLarge(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let data = '';
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      data += chunk;
      if (data.length > maxBytes) {
        settled = true;
        // Do NOT destroy the socket (the old behaviour): the caller needs
        // it alive to answer 413. Drain and discard the rest of the
        // upload instead (audit 2026-12-04).
        req.removeAllListeners('data');
        req.resume();
        reject(new Error('body_too_large'));
      }
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function apiRelay(action, params, boundIdentity) {
  return new Promise((resolve, reject) => {
    // Pentest P2: a relay request is delivered only to a console bound
    // to the caller's identity (a phone clicker relays to the console
    // that started its pairing; a session caller to its own console).
    // Key/open callers keep the legacy behaviour — the most recently
    // connected console — because external tools drive the real console
    // and hold the platform credential, not a church's.
    const bound = boundIdentity !== undefined ? boundIdentity : null;
    const candidates = identityTier(bound) === 'user'
      ? [...apiConsoles].filter((consoleRes) => apiStreamIdentity.get(consoleRes) === bound)
      : [...apiConsoles];
    if (candidates.length === 0) {
      reject(Object.assign(new Error('console_offline'), { code: 503 }));
      return;
    }
    const id = 'req_' + ++apiRequestSeq + '_' + Date.now();
    const timer = setTimeout(() => {
      apiPending.delete(id);
      reject(Object.assign(new Error('console_timeout'), { code: 504 }));
    }, 6000);
    // Deliver to exactly ONE console — the most recently connected. Every
    // connected console used to receive and EXECUTE the request while only
    // the first response was used, so a toggle action (blackout, clear,
    // freeze) ran once per open console and the states diverged
    // (audit 2026-12-04). The pending entry records WHICH console the
    // request went to: /console/respond accepts an answer only from
    // that same binding (P2).
    const target = candidates.pop();
    apiPending.set(id, { resolve, timer, identity: apiStreamIdentity.get(target) ?? null });
    const message = { id, action, params: params || {} };
    try {
      apiSse(target, 'request', message);
    } catch (e) {
      /* a dead console socket is cleaned up by its close handler */
    }
  });
}

// Raw (Buffer) body reader for the Groq transcription relay: the
// multipart form must pass through byte-for-byte (boundary included),
// so the JSON readers cannot be used. Same drain-don't-destroy
// behaviour as apiReadBodyLarge on overflow.
function apiReadBodyRaw(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        req.removeAllListeners('data');
        req.resume();
        reject(new Error('body_too_large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

// Groq transcription upstream. Overridable by environment so the relay
// can be verified against a stub in tests without touching real Groq.
const GROQ_TRANSCRIPTION_UPSTREAM = process.env.SCRINUS_GROQ_UPSTREAM || 'https://api.groq.com/openai/v1/audio/transcriptions';
const TRANSCRIBE_MAX_BYTES = 10 * 1024 * 1024;

// AssemblyAI streaming-token upstream. Overridable by environment so
// the token relay can be verified against a stub in tests without
// touching real AssemblyAI.
const ASSEMBLYAI_TOKEN_UPSTREAM = process.env.SCRINUS_ASSEMBLYAI_TOKEN_UPSTREAM || 'https://streaming.assemblyai.com/v3/token';

// Generation upstream (sweep, 2026-12-06): the AI suite's text
// generation runs through the platform relay with the platform key —
// the client sends a prompt, never a key and never a provider address.
// Overridable by environment for stub verification, like the others.
const GEMINI_GENERATE_UPSTREAM = process.env.SCRINUS_GEMINI_UPSTREAM || 'https://generativelanguage.googleapis.com/v1beta';

// Vision/OCR upstreams (sweep, 2026-12-06): photo-to-text runs through
// the platform relay too. The vision route uses the platform's
// transcription-provider key with a vision model; the dedicated OCR
// service is the fallback, exactly the order the old client engine used.
const GROQ_VISION_UPSTREAM = process.env.SCRINUS_GROQ_VISION_UPSTREAM || 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';
const OCRSPACE_UPSTREAM = process.env.SCRINUS_OCRSPACE_UPSTREAM || 'https://api.ocr.space/parse/image';
const OCR_MAX_BYTES = 12 * 1024 * 1024;
const OCR_TRANSCRIBE_PROMPT = [
  'Transcribe exactly the text written in this image — printed or handwritten.',
  'Return ONLY the transcribed text, preserving line breaks and paragraph breaks.',
  'Do not add commentary, headings, corrections or explanations.',
  'If the image contains no readable text at all, return an empty response.'
].join(' ');

// AI relay caller authorisation (platform keys, 2026-12-06): the AI
// relays spend the PLATFORM's provider keys, which live only in the
// platform settings store (Super Admin console). Clients therefore no
// longer present a provider key — they present their church account
// session (Bearer token), verified against the accounts store. The
// server's own control key is also accepted when one is set (the
// console-channel credential, same precedent as /api/v1/admin/status).
// When accounts are not configured on this server there is no platform
// key either (keys live in the accounts database), so the caller is
// passed through and the route answers with its honest missing-key
// response instead of an auth error.
async function relayCallerAuthorized(req) {
  if (!accountsStatus().configured) return true;
  try {
    const user = await authenticateAccountRequest(req);
    if (user) return true;
  } catch (e) { /* fall through to the control key */ }
  if (effectiveControlKey() && controlKeyOk(req)) return true;
  return false;
}

/**
 * True when the caller carries a valid church account session (any
 * signed-in user). Used by the console channel: since the sweep
 * (2026-12-06) the app console no longer holds the control key — it
 * presents its account session, and the server stays the enforcement
 * point. External tools keep presenting the control key itself.
 */
async function callerHasAccountSession(req) {
  if (!accountsStatus().configured) return false;
  try {
    const user = await authenticateAccountRequest(req);
    return !!user;
  } catch (e) {
    return false;
  }
}

// Pentest P1 (2026-12-06): the AI relays spend the platform's provider
// keys, and ai_listening / ai_suite are Pro features — but the plan
// gates existed only in the client, so any signed-in church (Free
// included) could call the relays directly. This is the server-side
// gate: a session caller must hold Pro rank across their ACTIVE
// memberships (platform admin counts as Pro, mirroring the client).
// Control-key callers (the platform owner's credential) and servers
// without accounts configured (no plan exists to gate by, and no
// platform key either) pass, exactly as relayCallerAuthorized allows.
const PRO_PLAN_RANK = 2;
async function relayProPlanAllowed(req) {
  if (!accountsStatus().configured) return true;
  let user = null;
  try {
    user = await authenticateAccountRequest(req);
  } catch (e) { /* treated as a non-session caller below */ }
  if (!user) return true; // control-key caller — relayCallerAuthorized already enforced auth
  if (user.is_platform_admin) return true;
  try {
    return (await getCallerMaxPlanRank(user.id)) >= PRO_PLAN_RANK;
  } catch (e) {
    return false; // a plan that cannot be proven does not spend platform keys
  }
}

// Per-user AI relay budget (security audit 2026-12-13, M1): the relays
// spend platform keys, so the bucket that matters is the signed-in user,
// not the IP. Control-key / unconfigured callers fall back to the IP
// bucket the routes already apply.
async function aiCallerRateLimited(req, bucket, limit, windowMs = 60_000) {
  let identity = null;
  if (accountsStatus().configured) {
    try {
      const user = await authenticateAccountRequest(req);
      if (user) identity = 'user:' + user.id;
    } catch (e) { /* IP bucket already applied by the route */ }
  }
  if (!identity) return false;
  return rateLimitedKey(identity, bucket, limit, windowMs);
}

// ---------------------------------------------------------------------------
// Console-channel identity binding (pentest P2, 2026-12-06).
//
// The console channel was single global state: ANY signed-in church
// could register as "the console", receive the relay requests meant for
// another church's console, answer its pending requests, poison the
// shared live status, broadcast events to every subscriber, and mint
// pairing sessions whose phone traffic landed on every console. Every
// console-channel participant now carries an identity —
// 'user:<account user id>' for a church account session, 'key' for the
// platform control key, 'open' when no credential is in force — and
// traffic is delivered only to the binding it belongs to. In open mode
// (no control key, no accounts) every participant is 'open', so the
// LAN behaviour the smoke suite pins stays exactly as it was.
// ---------------------------------------------------------------------------
async function consoleCallerIdentity(req, parsedUrl, pathname) {
  if (accountsStatus().configured) {
    try {
      const user = await authenticateAccountRequest(req);
      if (user) return 'user:' + user.id;
    } catch (e) { /* fall through to the key / token / open modes */ }
  }
  if (!effectiveControlKey()) return 'open';
  if (controlKeyOk(req)) return 'key';
  if (pathname && CONTROL_STREAM_ROUTES.includes(pathname)) {
    const rec = streamTokenRecord(req, parsedUrl);
    if (rec) return rec.identity;
  }
  return null; // the gate has already refused this caller
}
function identityTier(identity) {
  if (!identity) return 'open';
  return identity.startsWith('user:') ? 'user' : identity;
}
/**
 * May a console bound to `consoleIdentity` receive traffic bound to
 * `boundIdentity`? A null binding is unbound (legacy) traffic: it goes
 * to platform/open consoles only, never to another church's console.
 * The control-key console is the platform owner's seat and may receive
 * any church's bound traffic; a church console receives only its own.
 */
function consoleDeliveryOk(consoleIdentity, boundIdentity) {
  if (boundIdentity == null) return identityTier(consoleIdentity) !== 'user';
  if (identityTier(boundIdentity) !== 'user') return true;
  return consoleIdentity === boundIdentity || consoleIdentity === 'key';
}
/** May `responderIdentity` answer a request delivered to `deliveredIdentity`? */
function consoleRespondOk(responderIdentity, deliveredIdentity) {
  if (deliveredIdentity == null) return true;
  return responderIdentity === deliveredIdentity || responderIdentity === 'key';
}

async function apiRelayRoute(res, action, params, boundIdentity) {
  try {
    const reply = await apiRelay(action, params, boundIdentity);
    if (reply && reply.ok) {
      apiJson(res, 200, { ok: true, result: reply.data ?? null });
    } else {
      apiJson(res, 400, { ok: false, error: (reply && reply.error) || 'console_error' });
    }
  } catch (err) {
    apiJson(res, err.code || 500, { ok: false, error: err.message });
  }
}

function apiOpenStream(req, res, registry, helloEvent, identity) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  registry.add(res);
  apiStreamIdentity.set(res, identity || 'open');
  apiSse(res, helloEvent, { service: 'scrinus', api: 'v1' });
  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch (e) {
      /* closed below */
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(heartbeat);
    registry.delete(res);
    apiStreamIdentity.delete(res);
  });
}

// --- Phone Companion (2026-12-03) ------------------------------------------
// A phone pairs with THIS installation by scanning the QR code the console
// shows (Remote → Phone Companion). The code is generated per pairing —
// SCRINUS has no cloud accounts, so there is nothing to "register" with a
// central service; the pairing code + token ARE the credential, valid on
// this local network only. The phone can then send photos and videos
// (saved under phone-media/ and offered to the console's media library),
// send ANY file from its file picker into the console's Intake inbox
// (the console can also add files from the desktop into the same
// intake), and stream its camera as a live feed the operator can
// preview and put on the live output.
const pairingSessions = new Map(); // code -> { token, createdAt, phoneName, claimedAt }
const phoneMediaIndex = [];        // { id, code, kind, fileName, url, at, phoneName }
const latestPhoneFrames = new Map(); // code -> { buffer, at }
const mjpegClients = new Map();      // code -> Set<res>
const PAIRING_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PAIRING_TTL_MS = 10 * 60 * 1000;
const phoneMediaDir = path.join(__dirname, 'phone-media');
try { fs.mkdirSync(phoneMediaDir, { recursive: true }); } catch { /* read-only fs: media save will report honestly */ }
// Phone-media disk budget (security hardening 2026-12-29): uploads were
// bounded per file (40 MB body) and per minute, but nothing bounded the
// TOTAL — a paired phone (or a leaked pairing token) could fill the
// disk of a small hosted instance or the church computer over hours.
// A global budget plus a per-pairing-session budget now refuse new
// uploads once reached. Nothing is ever deleted to make room: existing
// media stays until the owner removes it, and the refusal says so.
// Operators may raise/lower with SCRINUS_PHONE_MEDIA_MAX_MB and
// SCRINUS_PHONE_MEDIA_SESSION_MAX_MB.
function envMegabytes(name, fallbackMb) {
  const mb = Number(process.env[name]);
  return Number.isFinite(mb) && mb > 0 ? Math.floor(mb * 1024 * 1024) : fallbackMb * 1024 * 1024;
}
const PHONE_MEDIA_MAX_BYTES = envMegabytes('SCRINUS_PHONE_MEDIA_MAX_MB', 512);
const PHONE_MEDIA_SESSION_MAX_BYTES = envMegabytes('SCRINUS_PHONE_MEDIA_SESSION_MAX_MB', 128);
const PHONE_MEDIA_MAX_ITEMS = 2000;
let phoneMediaBytesUsed = 0;
try {
  for (const name of fs.readdirSync(phoneMediaDir)) {
    try {
      const stat = fs.statSync(path.join(phoneMediaDir, name));
      if (stat.isFile()) phoneMediaBytesUsed += stat.size;
    } catch { /* unreadable entry: not counted, never touched */ }
  }
} catch { /* directory unavailable: saves will report honestly */ }
const phoneMediaSessionBytes = new Map(); // pairing code -> bytes saved this process
function phoneMediaBudgetRefusal(session, incomingBytes) {
  if (phoneMediaIndex.length >= PHONE_MEDIA_MAX_ITEMS) return 'item_limit';
  if (phoneMediaBytesUsed + incomingBytes > PHONE_MEDIA_MAX_BYTES) return 'storage_full';
  if ((phoneMediaSessionBytes.get(session.code) || 0) + incomingBytes > PHONE_MEDIA_SESSION_MAX_BYTES) return 'session_storage_full';
  return '';
}
function phoneMediaBudgetResponse(res, reason) {
  return apiJson(res, 507, {
    error: reason,
    message: reason === 'session_storage_full'
      ? 'This phone has reached its upload limit for this pairing. Ask the operator to generate a new pairing code, or remove older uploads first.'
      : 'Phone upload storage is full on this server. Nothing was deleted — the operator needs to remove older uploads before new ones can be saved.'
  });
}
function phoneMediaRecordSaved(session, bytes) {
  phoneMediaBytesUsed += bytes;
  phoneMediaSessionBytes.set(session.code, (phoneMediaSessionBytes.get(session.code) || 0) + bytes);
}

function newPairingSession(identity) {
  // Cap live sessions so unauthenticated session minting cannot grow
  // memory without bound; the oldest sessions are evicted first.
  if (pairingSessions.size >= 200) {
    const oldest = [...pairingSessions.values()].sort((a, b) => a.createdAt - b.createdAt);
    for (const s of oldest.slice(0, pairingSessions.size - 199)) pairingSessions.delete(s.code);
  }
  let code = '';
  do {
    code = Array.from(crypto.randomBytes(6)).map((b) => PAIRING_ALPHABET[b % PAIRING_ALPHABET.length]).join('');
  } while (pairingSessions.has(code));
  // Pentest P2: the session is bound to the console identity that
  // started it; its phone events and clicker relays go to that binding.
  const session = { code, token: crypto.randomBytes(16).toString('hex'), createdAt: Date.now(), phoneName: null, claimedAt: null, identity: identity || 'open' };
  pairingSessions.set(code, session);
  return session;
}
// A CLAIMED session also expires — 12 hours after the phone claimed it.
// Claimed sessions previously lived forever, so a pairing code's token
// stayed valid indefinitely (audit 2026-12-04).
const PAIRING_CLAIMED_TTL_MS = 12 * 60 * 60 * 1000;
function pairingSessionExpired(session) {
  if (!session.claimedAt) return Date.now() - session.createdAt > PAIRING_TTL_MS;
  return Date.now() - session.claimedAt > PAIRING_CLAIMED_TTL_MS;
}
function getPairingSession(code) {
  const session = pairingSessions.get(code);
  if (!session) return null;
  if (pairingSessionExpired(session)) {
    pairingSessions.delete(code);
    return null;
  }
  return session;
}
function pairingByToken(token) {
  if (!token) return null;
  for (const session of pairingSessions.values()) {
    if (pairingSessionExpired(session)) {
      pairingSessions.delete(session.code);
      continue;
    }
    if (safeEqual(session.token, token)) return session;
  }
  return null;
}
function notifyPhoneEvent(event, payload, boundIdentity) {
  // Pentest P2: phone traffic belongs to the console identity that
  // started the pairing — other churches' consoles no longer see it.
  for (const consoleRes of apiConsoles) {
    if (!consoleDeliveryOk(apiStreamIdentity.get(consoleRes), boundIdentity !== undefined ? boundIdentity : null)) continue;
    try {
      apiSse(consoleRes, 'phone', { event, payload });
    } catch { /* dead console sockets are cleaned up on close */ }
  }
}
function pushMjpegFrame(code, buffer) {
  const clients = mjpegClients.get(code);
  if (!clients) return;
  for (const res of clients) {
    try {
      res.write(`--scrinusframe\r\nContent-Type: image/jpeg\r\nContent-Length: ${buffer.length}\r\n\r\n`);
      res.write(buffer);
      res.write('\r\n');
    } catch { /* client gone; cleaned up on close */ }
  }
}

// --- Meetings (2026-12-03; v2 the same day; internet meetings later that day)
// Small-group video meetings, Zoom-style: the console creates a room and
// shows a code + QR; participants open /meeting/<CODE> on any device,
// type their name and join with camera and microphone. Media flows
// peer-to-peer (WebRTC mesh) — this server only relays the signaling
// (SDP offers/answers and ICE candidates) over an SSE channel per peer,
// mirroring the Control API relay above. A mesh is honest small-group
// technology: about 2–6 participants work well; it is not a cloud SFU
// and does not pretend to be one. Rooms live in memory only, expire 2
// hours after creation, and disappear once the last participant has
// left (after at least one person joined).
//
// Internet meetings: when this server is deployed at a public address,
// guests anywhere can join from the link/QR on their own connection —
// the meeting page fetches its peer-connection (ICE) configuration from
// this server (public STUN, plus a TURN relay when the operator has
// configured one in this server's environment — see meetingIceConfig),
// and a console on any other origin can host the room over plain HTTPS
// calls plus the host-stream SSE endpoint below (CORS is wide open for
// the API; every route still demands its token).
//
// v2 adds the control plane the big platforms have, all of it enforced
// here on the server: a waiting room (lobby) with host admission, host
// controls (remove / lock / mute-all), in-meeting chat with file sharing
// (history kept per room, capped — a late joiner receives it), polls
// tallied server-side, raise-hand / reactions / screen-share announce /
// recording-state events, and a shared whiteboard whose strokes are
// relayed (and replayed to late joiners). Recording itself is local to
// the recording participant's device (the Zoom free-tier model); the
// server only broadcasts the recording state so everyone can see it.
const meetingRooms = new Map(); // code -> room
const MEETING_TTL_MS = 2 * 60 * 60 * 1000;
// Owner-approved plan lengths and Meet gate (2026-12-27): starting a
// meeting on a server with church accounts configured requires a
// signed-in church account (the platform control key also counts, as
// the owner's credential). Guests still join by link/code with no
// account. A signed-in Free church's room closes after 60 minutes;
// Standard, Pro and Founding rooms run up to 2 hours. A self-hosted
// server with accounts not configured stays in open LAN mode.
const FREE_MEETING_TTL_MS = 60 * 60 * 1000;
// Presence grace: how long a seat survives a dropped signalling stream
// before the peer is removed. 30 seconds proved far too short in the
// owner's first real test (2026-12-04 audit F5): a network blink, a tab
// freeze or a server hiccup permanently ejected people who still
// believed they were in the meeting. Five minutes, plus the /resume
// seat-reclaim below, makes drops recoverable instead of final.
const MEETING_STREAM_GRACE_MS = 5 * 60 * 1000;
// How long a departed participant's seat stays reclaimable via
// /meetings/resume after the grace window expires (or after an explicit
// leave). Removed/denied peers are never tombstoned — see
// removeMeetingPeer.
const MEETING_RESUME_TOMBSTONE_MS = 10 * 60 * 1000;
const MEETING_CHAT_CAP = 100;
const MEETING_QA_CAP = 100; // Q&A queue questions kept per room (2026-12-27)
const MEETING_FILE_MAX_BYTES = 10 * 1024 * 1024;
// Abuse caps (security audit 2026-12-13, H2): meeting creation is open
// (the ScrinusMeet front door), so the room/peer/file totals are bounded
// server-side. A mesh meeting is small-group technology — 50 peers is
// far past usable — and chat files get a per-room plus a global byte
// budget so rooms cannot fill the disk. Rooms nobody
// ever joined expire fast instead of holding a slot for the full TTL.
const MEETING_MAX_ROOMS = 200;
const MEETING_MAX_PEERS_PER_ROOM = 50;
const MEETING_ROOM_FILE_BUDGET_BYTES = 50 * 1024 * 1024;
const MEETING_GLOBAL_FILE_BUDGET_BYTES = 500 * 1024 * 1024;
const MEETING_EMPTY_ROOM_TTL_MS = 15 * 60 * 1000;
let meetingFileBytesTotal = 0;
const MEETING_WHITEBOARD_CAP = 300;
const meetingMediaDir = path.join(__dirname, 'meeting-media');
try { fs.mkdirSync(meetingMediaDir, { recursive: true }); } catch { /* read-only fs: chat file saves will report honestly */ }

// --- Meeting connection configuration (audit 2026-12-04, F1) -------------
// The meeting page used to assemble its own ICE servers in the browser:
// public STUN plus a TURN server read from localStorage — storage that
// belongs to a DIFFERENT origin (the app) than the meeting page (this
// server), so in production the TURN entry could never be read at all,
// and guests never had one. Meetings ran STUN-only and media simply
// never connected on strict networks (CGNAT / symmetric NAT). The ICE
// configuration now comes from THIS server — GET
// /api/v1/meetings/ice-config — which is the one channel that reaches
// hosts, guests and every origin. TURN is platform-driven on the
// server: the TURN_* environment when set (authoritative — the live
// Metered Open Relay deployment), else the platform owner's console
// record in the platform settings store (Super Admin):
//   TURN_URLS       comma-separated turn:/turns: URLs
//   TURN_USERNAME   TURN account username
//   TURN_CREDENTIAL TURN account credential
// Credentials are never committed and never logged. With no relay
// configured either way, the endpoint honestly returns STUN-only with
// turn_configured:false.
const MEETING_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];
function meetingTurnUrls() {
  return String(process.env.TURN_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
}
async function meetingIceConfig(includeTurn = false) {
  const iceServers = MEETING_STUN_SERVERS.map((s) => ({ ...s }));
  // Security audit 2026-12-13 (H1): the TURN credential is a bearer
  // credential for the platform relay. It is served ONLY to a caller who
  // has proven a seat in a live room (admitted peer token) or holds the
  // room's host token — never to an unauthenticated request, which gets
  // STUN only. turn_configured still reports whether a relay exists so
  // the page can word its notes honestly, without the credential.
  if (!includeTurn) {
    let configured = meetingTurnUrls().length > 0;
    if (!configured) {
      const relay = await getPlatformMeetingRelay();
      configured = !!String(relay.turnUrls || '').trim();
    }
    return { ice_servers: iceServers, turn_configured: configured };
  }
  let urls = meetingTurnUrls();
  let username = String(process.env.TURN_USERNAME || '').trim();
  let credential = String(process.env.TURN_CREDENTIAL || '');
  // Sweep (2026-12-06): when the environment carries no relay, the
  // platform owner's console record applies (Super Admin → meeting
  // relay). The environment stays authoritative when set — the live
  // Metered Open Relay deployment is env-configured and unchanged.
  if (!urls.length) {
    const relay = await getPlatformMeetingRelay();
    urls = String(relay.turnUrls || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (urls.length) {
      username = String(relay.turnUsername || '').trim();
      credential = String(relay.turnCredential || '');
    }
  }
  if (urls.length) {
    const turn = { urls };
    if (username) turn.username = username;
    if (credential) turn.credential = credential;
    iceServers.push(turn);
  }
  return { ice_servers: iceServers, turn_configured: urls.length > 0 };
}

// --- Meeting lifecycle logging (audit 2026-12-04, F8) --------------------
// One structured line per lifecycle/connection event, so the next failed
// meeting is diagnosable from the server log instead of from a
// photograph of a participant's screen. Lifecycle and connection state
// only: no media content, no tokens, no credentials.
function meetingLog(event, fields = {}) {
  try {
    console.log(JSON.stringify({ at: new Date().toISOString(), scope: 'meeting', event, ...fields }));
  } catch { /* logging must never break a meeting */ }
}

function newMeetingRoom(name, lobby) {
  let code = '';
  do {
    code = Array.from(crypto.randomBytes(6)).map((b) => PAIRING_ALPHABET[b % PAIRING_ALPHABET.length]).join('');
  } while (meetingRooms.has(code));
  const room = {
    code,
    name: String(name || 'SCRINUS Meeting').slice(0, 80),
    hostToken: crypto.randomBytes(16).toString('hex'),
    createdAt: Date.now(),
    ttlMs: MEETING_TTL_MS, // narrowed to the Free length at create when the creator's plan is Free
    peers: new Map(), // peerId -> peer
    everHadPeers: false,
    lobby: !!lobby,
    locked: false,
    chat: [],         // message objects, oldest dropped past MEETING_CHAT_CAP
    chatFileBytes: 0, // bytes of chat files on disk for this room (H2 budget)
    poll: null,       // { id, question, options, votes: Map(peerId -> optionIndex), open, createdAt }
    qa: [],           // Q&A queue: { id, peerId, name, text, at, answered, upvotes: Set(peerId) }
    recording: null,  // { by, name, at } while someone is recording locally
    whiteboard: [],   // stroke objects, oldest dropped past MEETING_WHITEBOARD_CAP
    hostStreams: new Set(), // SSE responses of remote hosts (see /meetings/host-stream)
    departed: new Map() // peerId -> seat tombstone for /meetings/resume (see removeMeetingPeer)
  };
  meetingRooms.set(code, room);
  meetingLog('room-created', { code, lobby: room.lobby });
  return room;
}
function getMeetingRoom(code) {
  const room = meetingRooms.get(code);
  if (!room) return null;
  if (Date.now() - room.createdAt > (room.ttlMs || MEETING_TTL_MS)) {
    closeMeetingRoom(room);
    return null;
  }
  // H2: a room nobody ever joined is abandoned (or minted to squat a
  // slot) — it expires in minutes, not hours.
  if (!room.everHadPeers && Date.now() - room.createdAt > MEETING_EMPTY_ROOM_TTL_MS) {
    closeMeetingRoom(room);
    return null;
  }
  // Sweep ghost peers: a join whose event stream never opened (the tab
  // closed mid-join) never arms the reconnect grace timer, so the peer
  // would otherwise sit in the room until the room TTL. The meeting page
  // opens its stream immediately after joining, so a peer with no stream
  // and no grace timer after 90 seconds is gone in every real flow
  // (audit 2026-12-04).
  const now = Date.now();
  for (const peer of [...room.peers.values()]) {
    if (!peer.res && !peer.graceTimer && now - (peer.joinedAtMs || 0) > 90000) {
      removeMeetingPeer(room, peer, 'gone');
    }
  }
  if (!meetingRooms.has(code)) return null; // the sweep emptied and destroyed the room
  return room;
}
function meetingPeerSummary(peer) {
  return { peer_id: peer.id, name: peer.name, joined_at: peer.joinedAt, hand_raised: !!peer.handRaised, is_host: !!peer.isHost, is_cohost: !!peer.isCoHost };
}
function meetingPeersList(room) {
  return [...room.peers.values()].map(meetingPeerSummary);
}
function meetingAdmitted(room) {
  return [...room.peers.values()].filter((p) => p.state === 'admitted');
}
function meetingAdmittedList(room) {
  return meetingAdmitted(room).map(meetingPeerSummary);
}
function meetingWaitingList(room) {
  return [...room.peers.values()].filter((p) => p.state === 'waiting').map(meetingPeerSummary);
}

// Developer API view of ScrinusMeet rooms (2026-12-13). A room carries
// the church account that owns it when that is known: rooms created
// through the developer API always do, and rooms created from a
// signed-in console do when the operator belongs to exactly one church
// (see the meetings/create handler). The list therefore shows a church
// only its own rooms. Host tokens are never listed — a room created
// through the API returns its host token once, to its creator, exactly
// like the console flow does.
function developerMeetingSummary(room) {
  return {
    code: room.code,
    name: room.name,
    lobby: !!room.lobby,
    locked: !!room.locked,
    participantCount: meetingAdmitted(room).length,
    waitingCount: meetingWaitingList(room).length,
    createdAt: new Date(room.createdAt).toISOString(),
    expiresAt: new Date(room.createdAt + (room.ttlMs || MEETING_TTL_MS)).toISOString(),
    joinPath: `/meeting/${room.code}`
  };
}
const developerMeetings = {
  listForAccount(accountId) {
    const out = [];
    for (const code of [...meetingRooms.keys()]) {
      const room = getMeetingRoom(code); // expires stale rooms honestly
      if (room && room.accountId === accountId) out.push(developerMeetingSummary(room));
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  createForAccount(accountId, { name, lobby }) {
    if (meetingRooms.size >= MEETING_MAX_ROOMS) return null;
    const room = newMeetingRoom(name, lobby === true);
    room.accountId = accountId;
    room.consoleIdentity = null; // API-created: no console binding to notify
    return { ...developerMeetingSummary(room), hostToken: room.hostToken };
  }
};
function meetingPollSummary(room) {
  const poll = room.poll;
  if (!poll) return null;
  const counts = poll.options.map(() => 0);
  for (const idx of poll.votes.values()) if (counts[idx] !== undefined) counts[idx]++;
  return { id: poll.id, question: poll.question, options: poll.options, counts, total: poll.votes.size, open: poll.open };
}
// Q&A queue summary (2026-12-27): unanswered first, most upvoted first,
// so the host answers what the room most wants answered. Voter ids are
// never exposed — only the count.
function meetingQaSummary(room) {
  return [...(room.qa || [])]
    .sort((a, b) => (a.answered === b.answered
      ? (b.upvotes.size - a.upvotes.size) || a.at.localeCompare(b.at)
      : a.answered ? 1 : -1))
    .map((q) => ({ id: q.id, peer_id: q.peerId, name: q.name, text: q.text, at: q.at, answered: !!q.answered, upvotes: q.upvotes.size }));
}
function meetingRoomInfo(room) {
  return { code: room.code, name: room.name, lobby: room.lobby, locked: room.locked };
}
function notifyMeetingConsoles(event, payload) {
  // Pentest P2: meeting notifications go to the console identity that
  // created the room when the creator presented one (session or key);
  // rooms created without a credential are unbound, and their traffic
  // goes to platform/open consoles only — never to another church's
  // console. Host streams (below) are host-token authenticated and
  // unchanged.
  const boundRoom = payload && payload.code ? meetingRooms.get(payload.code) : null;
  const boundIdentity = boundRoom ? (boundRoom.consoleIdentity ?? null) : null;
  for (const consoleRes of apiConsoles) {
    if (!consoleDeliveryOk(apiStreamIdentity.get(consoleRes), boundIdentity)) continue;
    try {
      apiSse(consoleRes, 'meeting', { event, payload });
    } catch { /* dead console sockets are cleaned up on close */ }
  }
  // A host running a meeting on a REMOTE (public) SCRINUS server is not
  // connected to that server's console channel — their console holds an
  // SSE connection to the room itself instead (/meetings/host-stream).
  // Host streams receive exactly the same { event, payload } envelope.
  const room = payload && payload.code ? meetingRooms.get(payload.code) : null;
  if (room) {
    for (const hostRes of room.hostStreams) {
      try {
        apiSse(hostRes, 'meeting', { event, payload });
      } catch { /* dead host sockets are cleaned up on close */ }
    }
  }
}
function endMeetingHostStreams(room) {
  for (const hostRes of room.hostStreams) {
    try { hostRes.end(); } catch { /* already closed */ }
  }
  room.hostStreams.clear();
}
function sendToPeer(peer, event, payload) {
  if (!peer || !peer.res) return false;
  try {
    apiSse(peer.res, event, payload);
    return true;
  } catch {
    return false;
  }
}
// Sends an event to every admitted peer (optionally skipping one). Waiting
// peers receive nothing but their own admission state — they are not in
// the meeting yet, exactly like Zoom's waiting room.
function broadcastMeetingPeers(room, event, payload, exceptPeerId) {
  for (const peer of meetingAdmitted(room)) {
    if (exceptPeerId && peer.id === exceptPeerId) continue;
    sendToPeer(peer, event, payload);
  }
}
function notifyMeetingWaiting(room) {
  const waiting = meetingWaitingList(room);
  for (const peer of room.peers.values()) {
    if (peer.isHost || peer.isCoHost) sendToPeer(peer, 'waiting', { waiting });
  }
  notifyMeetingConsoles('meeting.waiting-updated', { code: room.code, waiting });
}
function removeMeetingPeer(room, peer, reason = 'left') {
  const wasAdmitted = peer.state === 'admitted';
  if (!room.peers.delete(peer.id)) return;
  // Seat tombstone: a participant who vanished (grace expiry / ghost
  // sweep) or who left may reclaim their seat via /meetings/resume for a
  // few minutes — including the host seat, so a dropped host does not
  // leave a leaderless room. A peer the host REMOVED or DENIED gets no
  // tombstone: their exclusion is a decision, not an accident.
  if (reason === 'gone' || reason === 'left') {
    room.departed.set(peer.id, {
      token: peer.token,
      name: peer.name,
      isHost: !!peer.isHost,
      isCoHost: !!peer.isCoHost,
      state: peer.state,
      handRaised: !!peer.handRaised,
      departedAt: Date.now()
    });
    for (const [id, t] of room.departed) {
      if (Date.now() - t.departedAt > MEETING_RESUME_TOMBSTONE_MS) room.departed.delete(id);
    }
    while (room.departed.size > MEETING_MAX_PEERS_PER_ROOM) {
      room.departed.delete(room.departed.keys().next().value);
    }
  }
  meetingLog('peer-removed', { code: room.code, peer_id: peer.id, reason, was_host: !!peer.isHost });
  if (peer.graceTimer) { clearTimeout(peer.graceTimer); peer.graceTimer = null; }
  if (peer.heartbeat) { clearInterval(peer.heartbeat); peer.heartbeat = null; }
  if (peer.res) { try { peer.res.end(); } catch { /* already closed */ } peer.res = null; }
  if (room.recording && room.recording.by === peer.id) {
    room.recording = null;
    broadcastMeetingPeers(room, 'recording', { recording: false, by_peer_id: peer.id, by_name: peer.name });
  }
  if (wasAdmitted) {
    for (const other of meetingAdmitted(room)) {
      sendToPeer(other, 'peer-left', { peer_id: peer.id, name: peer.name, reason });
    }
    notifyMeetingConsoles('meeting.peer-left', { code: room.code, peer_id: peer.id, name: peer.name, reason, participants: meetingAdmittedList(room) });
  } else {
    notifyMeetingWaiting(room);
  }
  if (room.everHadPeers && room.peers.size === 0) {
    endMeetingHostStreams(room);
    cleanupMeetingFiles(room);
    meetingRooms.delete(room.code);
    meetingLog('room-destroyed', { code: room.code, why: 'empty' });
  }
}
// Chat files are the only meeting data written to disk; they belong to
// the room, so they are deleted when the room is destroyed instead of
// outliving the meeting at a guessable URL (audit 2026-12-04).
function cleanupMeetingFiles(room) {
  meetingFileBytesTotal = Math.max(0, meetingFileBytesTotal - (room.chatFileBytes || 0));
  room.chatFileBytes = 0;
  try {
    for (const name of fs.readdirSync(meetingMediaDir)) {
      if (name.startsWith(room.code + '-')) {
        try { fs.unlinkSync(path.join(meetingMediaDir, name)); } catch { /* already gone */ }
      }
    }
  } catch { /* media dir unavailable — nothing to clean */ }
}
function closeMeetingRoom(room) {
  // Tell connected peers WHY their stream is ending before it closes: an
  // expired room previously just cut the streams, leaving guests on a
  // silently dead connection (audit 2026-12-04).
  for (const peer of room.peers.values()) {
    if (peer.res) sendToPeer(peer, 'meeting-ended', { code: room.code });
  }
  for (const peer of room.peers.values()) {
    if (peer.graceTimer) clearTimeout(peer.graceTimer);
    if (peer.heartbeat) clearInterval(peer.heartbeat);
    if (peer.res) { try { peer.res.end(); } catch { /* already closed */ } }
  }
  room.peers.clear();
  endMeetingHostStreams(room);
  cleanupMeetingFiles(room);
  meetingRooms.delete(room.code);
  meetingLog('room-closed', { code: room.code });
}
function meetingAuthPeer(room, peerId, token) {
  const peer = room.peers.get(peerId);
  if (!peer || !token || !safeEqual(peer.token, token)) return null;
  return peer;
}
// Host authority comes in two forms: the console's host_token (the Remote
// view's Meetings panel), or a participant who joined the meeting page
// WITH that token and is therefore a host peer. Returns { peer } (peer is
// null for the console form) or null when neither checks out.
function meetingAuthHost(room, body) {
  if (body.host_token && safeEqual(body.host_token, room.hostToken)) return { peer: null };
  const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
  if (peer && peer.isHost) return { peer };
  return null;
}
// Co-host (2026-12-27, security-reviewed): a co-host is an admitted
// participant the host promoted IN THIS ROOM. A co-host never receives
// the host_token and can never mint one, promote anyone, remove anyone,
// lock the room, or end the meeting — those stay with meetingAuthHost
// alone. The safe subset a co-host may do is exactly: admit/deny the
// waiting room, ask everyone to mute, create/close a poll, and mark
// Q&A answered. Promotion is host-only, capped, and dies with the seat
// (a removed/denied peer gets no tombstone, so no co-host seat either).
const MEETING_MAX_COHOSTS = 5;
function meetingAuthHostOrCoHost(room, body) {
  const host = meetingAuthHost(room, body);
  if (host) return host;
  const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
  if (peer && peer.isCoHost && peer.state === 'admitted') return { peer };
  return null;
}

async function handleApi(req, res, pathname, parsedUrl) {
  try {
    // Public health (audit E5, 2026-12-06): unauthenticated callers get
    // ONLY the minimal liveness shape — enough for uptime checks and the
    // app's wake-up probe. Operational state (console connection, pending
    // requests, control-auth mode, accounts status) is admin detail and
    // lives behind /api/v1/admin/status below.
    if (req.method === 'GET' && pathname === '/api/v1/health') {
      return apiJson(res, 200, { ok: true });
    }

    // Public meeting-house config: lets any fresh browser/device learn
    // where internet meetings live without manual Admin entry.
    if (req.method === 'GET' && pathname === '/api/v1/meetings/config') {
      // Split addresses: guests open scrinus.brandavox.com; the Fly
      // meeting server stays behind the scenes.
      const serverUrl = String(process.env.SCRINUS_MEET_SERVER_URL || '').trim().replace(/\/+$/, '') || requestPublicUrl(req);
      const guestUrl = configuredPublicUrl() || (serverUrl.includes('fly.dev') ? 'https://scrinus.brandavox.com' : serverUrl);
      return apiJson(res, 200, { ok: true, public_url: guestUrl, guest_url: guestUrl, meeting_server_url: serverUrl, internet_meetings: !!serverUrl });
    }

    // Public developer API (2026-12-13): per-church API keys created in
    // Admin → Integrations. It carries its own key authentication,
    // scopes, plan gates and rate limits (server/accounts.js), so it is
    // routed before the control-key gate below — the control key is the
    // platform owner's credential and is never a developer credential.
    if (pathname.startsWith('/api/v1/developer')) {
      const handled = await handleDeveloperApi(req, res, pathname, parsedUrl, {
        json: apiJson,
        readBody: apiReadBody,
        meetings: developerMeetings
      });
      if (handled) return;
    }

    // Full status (audit E5): requires the control key (header) or a
    // platform-admin session. In open mode (no control key set) it keeps
    // the original trusted-LAN behaviour and answers without a key.
    if (req.method === 'GET' && pathname === '/api/v1/admin/status') {
      let authorized = controlKeyOk(req);
      if (!authorized && typeof authenticateAccountRequest === 'function') {
        try {
          const user = await authenticateAccountRequest(req);
          authorized = !!(user && user.is_platform_admin);
        } catch (e) { authorized = false; }
      }
      if (!authorized) {
        return apiJson(res, 401, { ok: false, error: 'control_key_required', message: 'This server requires its Control API key (or a platform-admin session) for status detail.' });
      }
      return apiJson(res, 200, {
        ok: true,
        service: 'scrinus',
        api: 'v1',
        console_connected: apiConsoles.size > 0,
        pending_requests: apiPending.size,
        control_auth: effectiveControlKey() ? 'key' : 'open',
        accounts: accountsStatus()
      });
    }

    // Stream-token mint (audit S1): header-authenticated exchange of the
    // control key for a short-lived token the SSE streams may carry in
    // their URL instead of the master key. Sweep (2026-12-06): a valid
    // church account session mints too — the app console no longer
    // holds the control key, it signs in.
    if (req.method === 'POST' && pathname === '/api/v1/control/stream-token') {
      if (!controlKeyOk(req) && !(await callerHasAccountSession(req))) {
        return apiJson(res, 401, { ok: false, error: 'control_key_required', message: 'This server requires its Control API key in the x-scrinus-control-key header, or a signed-in church console.' });
      }
      // Pentest P2: the minted token carries the minter's identity, so
      // the stream it opens is bound to that church (or key/open mode).
      const minted = mintStreamToken(await consoleCallerIdentity(req, parsedUrl, pathname));
      return apiJson(res, 200, { ok: true, stream_token: minted.token, expires_in_seconds: minted.expiresInSeconds });
    }

    // Control-key enforcement (audit 2026-12-04): when a control key
    // is in force (server environment or the platform owner's console
    // record — see effectiveControlKey), the control relay and the
    // public event stream require it, and the console channel and
    // pairing start require it OR a church account session. Meetings
    // and phone routes keep their own tokens and are not affected.
    // Exemption: the AI relay routes (POST /api/v1/ai/transcribe,
    // POST /api/v1/ai/assemblyai/token, POST /api/v1/ai/generate,
    // POST /api/v1/ai/ocr, GET /api/v1/ai/integrations/status)
    // authenticate with the caller's church account session —
    // they spend the platform's provider keys, which live only in the
    // platform settings store, so the control key is not the
    // credential for these flows (it is accepted as a fallback when
    // set; see relayCallerAuthorized). Each route enforces its own
    // requirements (session, platform key configured, body shape,
    // size cap, rate limit).
    const controlGated = pathname !== '/api/v1/ai/transcribe' && pathname !== '/api/v1/ai/assemblyai/token' && pathname !== '/api/v1/ai/integrations/status' && pathname !== '/api/v1/ai/generate' && pathname !== '/api/v1/ai/ocr' && CONTROL_GATED_PREFIXES.some((p) => pathname.startsWith(p));
    // SSE streams authenticate with a stream token (or the header key);
    // every other gated route takes the header key ONLY — a ?key= query
    // parameter is never accepted (audit S1).
    let controlAuthorized = CONTROL_STREAM_ROUTES.includes(pathname)
      ? streamTokenOk(req, parsedUrl)
      : controlKeyOk(req);
    // Sweep (2026-12-06): the CONSOLE CHANNEL and pairing start also
    // accept a valid church account session. The app console signs in —
    // it no longer stores or presents the control key, which now lives
    // only with the platform owner (Super Admin) for external tools.
    // The external control routes (live/*, presentation/*, bible/*,
    // events) stay key-only: they are the external tools' surface.
    if (controlGated && !controlAuthorized && (pathname.startsWith('/api/v1/console/') || pathname === '/api/v1/pairing/start')) {
      controlAuthorized = await callerHasAccountSession(req);
    }
    if (controlGated && !controlAuthorized) {
      return apiJson(res, 401, { ok: false, error: 'control_key_required', message: 'This server requires its Control API key for control routes. The Scrinus console itself signs in with its church account — no key is entered in the app.' });
    }
    if (controlGated && rateLimited(req, 'control-relay', 300)) {
      return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many control requests — wait a moment and try again.' });
    }

    // --- Phone Companion ---
    if (req.method === 'POST' && pathname === '/api/v1/pairing/start') {
      if (rateLimited(req, 'pairing-start', 30)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many pairing requests — wait a moment and try again.' });
      const session = newPairingSession(await consoleCallerIdentity(req, parsedUrl, pathname));
      return apiJson(res, 201, {
        code: session.code,
        token: session.token,
        pair_path: `/pair/${session.code}`,
        expires_in_seconds: PAIRING_TTL_MS / 1000
      });
    }
    if (req.method === 'POST' && pathname === '/api/v1/pairing/claim') {
      if (rateLimited(req, 'pairing-claim', 30)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many pairing attempts — wait a moment and try again.' });
      const body = await apiReadBody(req).catch(() => ({}));
      const session = getPairingSession(String(body.code || ''));
      if (!session) return apiJson(res, 404, { error: 'pairing_not_found', message: 'This pairing code is unknown or expired. Generate a new QR code in SCRINUS (Remote → Phone Companion).' });
      // Single-claim (security audit 2026-12-13, L2): a code that has
      // already been claimed cannot be claimed again by a second holder
      // of the code — the console generates a fresh QR to re-pair.
      if (session.claimedAt) return apiJson(res, 409, { error: 'pairing_already_claimed', message: 'This pairing code has already been used. Generate a new QR code in SCRINUS (Remote → Phone Companion).' });
      session.phoneName = String(body.phone_name || 'Phone').slice(0, 60);
      session.claimedAt = Date.now();
      notifyPhoneEvent('phone.connected', { code: session.code, phone_name: session.phoneName }, session.identity);
      return apiJson(res, 200, { ok: true, token: session.token, code: session.code });
    }
    // Phone clicker (2026-12-05): the paired phone drives the console
    // through the SAME relay actions the HTTP Control API already
    // exposes — no new console behaviour is invented here. Next/Previous
    // call the console's existing slide-stepping (presentation.next /
    // presentation.previous → presentationStore, the same entry points
    // as the Space / Shift+Space keys and the broadcast bar); Black,
    // Clear, Freeze and Transition are the pre-existing live.* actions.
    // Auth is the pairing token, like every other phone route.
    if (req.method === 'POST' && pathname === '/api/v1/phone/control') {
      if (rateLimited(req, 'phone-control', 120)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many commands — wait a moment and try again.' });
      const session = pairingByToken(req.headers['x-phone-token']);
      if (!session) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown phone token. Re-pair from the QR code.' });
      const body = await apiReadBody(req).catch(() => ({}));
      const CLICKER_ACTIONS = {
        next: 'presentation.next',
        previous: 'presentation.previous',
        transition: 'live.transition',
        black: 'live.black',
        clear: 'live.clear',
        freeze: 'live.freeze'
      };
      const action = CLICKER_ACTIONS[String(body.action || '')];
      if (!action) return apiJson(res, 400, { error: 'unknown_action', message: 'Expected one of: next, previous, transition, black, clear, freeze.' });
      return apiRelayRoute(res, action, {}, session.identity);
    }
    if (req.method === 'POST' && pathname === '/api/v1/phone/media') {
      if (rateLimited(req, 'phone-media', 60)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many uploads — wait a moment and try again.' });
      const session = pairingByToken(req.headers['x-phone-token']);
      if (!session) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown phone token. Re-pair from the QR code.' });
      const body = await apiReadBodyLarge(req, 40 * 1024 * 1024).catch((err) => { if (err && err.message === 'body_too_large') throw err; return {}; });
      const match = typeof body.data_url === 'string' && body.data_url.match(/^data:([\w/+.-]+);base64,(.+)$/);
      if (!match) return apiJson(res, 400, { error: 'bad_media', message: 'Expected { kind, data_url } with a base64 data URL.' });
      const mime = match[1];
      // kind: 'photo' | 'video' | 'file'. Photos/videos keep their original
      // behaviour; 'file' is the general Phone Companion transfer channel
      // (documents, audio, anything the phone's file picker offers), which
      // lands in the same console Intake as camera media.
      const kind = body.kind === 'video' ? 'video' : body.kind === 'file' ? 'file' : 'photo';
      const rawName = typeof body.name === 'string' ? body.name.split(/[\\/]/).pop().slice(0, 120) : '';
      const nameExt = rawName && rawName.includes('.') ? rawName.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) : '';
      const ext = nameExt || (mime.includes('mp4') ? 'mp4' : mime.includes('webm') ? 'webm' : mime.includes('png') ? 'png' : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('pdf') ? 'pdf' : mime.includes('plain') ? 'txt' : mime.includes('audio') ? 'mp3' : 'bin');
      const id = `ph_${crypto.randomBytes(16).toString('hex')}`; // 128-bit random: upload URLs are unguessable (M8)
      const fileName = `${session.code}-${id}.${ext}`;
      const buffer = Buffer.from(match[2], 'base64');
      const budgetRefusal = phoneMediaBudgetRefusal(session, buffer.length);
      if (budgetRefusal) return phoneMediaBudgetResponse(res, budgetRefusal);
      try {
        fs.writeFileSync(path.join(phoneMediaDir, fileName), buffer);
        phoneMediaRecordSaved(session, buffer.length);
      } catch {
        return apiJson(res, 500, { error: 'save_failed', message: 'The computer could not save this file (disk unavailable).' });
      }
      const item = {
        id,
        code: session.code,
        kind,
        fileName,
        url: `/phone-media/${fileName}`,
        at: new Date().toISOString(),
        // Desktop uploads ride the same pipeline under the console's own
        // pairing session; the source label keeps them distinguishable
        // from a real phone in the Intake.
        phoneName: body.from_console === true ? 'This computer' : session.phoneName,
        name: rawName || '',
        size: buffer.length,
        mime
      };
      phoneMediaIndex.push(item);
      notifyPhoneEvent('phone.media', item, session.identity);
      return apiJson(res, 201, { ok: true, id, url: item.url, media: item });
    }
    if (req.method === 'POST' && pathname === '/api/v1/phone/frame') {
      if (rateLimited(req, 'phone-frame', 600)) return apiJson(res, 429, { error: 'rate_limited' });
      const session = pairingByToken(req.headers['x-phone-token']);
      if (!session) return apiJson(res, 401, { error: 'unauthorized' });
      const body = await apiReadBodyLarge(req, 2 * 1024 * 1024).catch((err) => { if (err && err.message === 'body_too_large') throw err; return {}; });
      const match = typeof body.data_url === 'string' && body.data_url.match(/^data:image\/jpeg;base64,(.+)$/);
      if (!match) return apiJson(res, 400, { error: 'bad_frame' });
      const buffer = Buffer.from(match[1], 'base64');
      latestPhoneFrames.set(session.code, { buffer, at: Date.now() });
      pushMjpegFrame(session.code, buffer);
      return apiJson(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/v1/phone/feed.jpg') {
      const session = getPairingSession(parsedUrl.searchParams.get('code') || '');
      if (!session || !safeEqual(parsedUrl.searchParams.get('token') || '', session.token)) return apiJson(res, 401, { error: 'unauthorized' });
      const frame = latestPhoneFrames.get(session.code);
      if (!frame) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('No frame yet'); }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
      return res.end(frame.buffer);
    }
    if (req.method === 'GET' && pathname === '/api/v1/phone/feed.mjpeg') {
      const session = getPairingSession(parsedUrl.searchParams.get('code') || '');
      if (!session || !safeEqual(parsedUrl.searchParams.get('token') || '', session.token)) return apiJson(res, 401, { error: 'unauthorized' });
      res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=scrinusframe', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      if (!mjpegClients.has(session.code)) mjpegClients.set(session.code, new Set());
      mjpegClients.get(session.code).add(res);
      req.on('close', () => mjpegClients.get(session.code)?.delete(res));
      const frame = latestPhoneFrames.get(session.code);
      if (frame) pushMjpegFrame(session.code, frame.buffer);
      return;
    }
    if (req.method === 'GET' && pathname === '/api/v1/phone/media-list') {
      const session = getPairingSession(parsedUrl.searchParams.get('code') || '');
      if (!session || !safeEqual(parsedUrl.searchParams.get('token') || '', session.token)) return apiJson(res, 401, { error: 'unauthorized' });
      return apiJson(res, 200, { media: phoneMediaIndex.filter((m) => m.code === session.code) });
    }
    if (req.method === 'POST' && pathname === '/api/v1/phone/frame-live') {
      const body = await apiReadBody(req).catch(() => ({}));
      const session = getPairingSession(String(body.code || ''));
      if (!session || !safeEqual(body.token || '', session.token)) return apiJson(res, 401, { error: 'unauthorized' });
      const frame = latestPhoneFrames.get(session.code);
      if (!frame) return apiJson(res, 404, { error: 'no_frame', message: 'No live frame received from the phone yet.' });
      const id = `ph_${crypto.randomBytes(16).toString('hex')}`; // 128-bit random: upload URLs are unguessable (M8)
      const fileName = `${session.code}-${id}.jpg`;
      const frameBudgetRefusal = phoneMediaBudgetRefusal(session, frame.buffer.length);
      if (frameBudgetRefusal) return phoneMediaBudgetResponse(res, frameBudgetRefusal);
      try {
        fs.writeFileSync(path.join(phoneMediaDir, fileName), frame.buffer);
        phoneMediaRecordSaved(session, frame.buffer.length);
      } catch {
        return apiJson(res, 500, { error: 'save_failed' });
      }
      const item = { id, code: session.code, kind: 'photo', fileName, url: `/phone-media/${fileName}`, at: new Date().toISOString(), phoneName: session.phoneName, size: frame.buffer.length };
      phoneMediaIndex.push(item);
      notifyPhoneEvent('phone.media', item, session.identity);
      return apiJson(res, 201, { ok: true, media: item });
    }

    // --- Meetings ---
    // ICE configuration for the meeting page (audit F1): served by this
    // server, on the meeting page's own origin. Security audit
    // 2026-12-13 (H1): STUN is public, but the TURN credential is NOT —
    // it is a bearer credential for the platform relay and was being
    // harvested unauthenticated. TURN entries are included only when
    // the caller proves a seat in a live room: the room code plus an
    // admitted peer's token, or the room's host token, presented in
    // headers (never the query string, so they stay out of logs).
    // Everyone else gets STUN only, which is all a pre-join page needs.
    if (req.method === 'GET' && pathname === '/api/v1/meetings/ice-config') {
      if (rateLimited(req, 'meetings-ice', 600)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many requests — wait a moment.' });
      let includeTurn = false;
      const iceRoom = getMeetingRoom(String(req.headers['x-meeting-code'] || ''));
      if (iceRoom) {
        const hostToken = String(req.headers['x-meeting-host-token'] || '');
        if (hostToken && safeEqual(hostToken, iceRoom.hostToken)) {
          includeTurn = true;
        } else {
          const peer = meetingAuthPeer(iceRoom, String(req.headers['x-meeting-peer-id'] || ''), String(req.headers['x-meeting-token'] || ''));
          includeTurn = !!peer && peer.state === 'admitted';
        }
      }
      return apiJson(res, 200, await meetingIceConfig(includeTurn));
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/create') {
      if (rateLimited(req, 'meetings-create', 10)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many meetings created — wait a moment and try again.' });
      // Owner Meet gate (2026-12-27): on a server with church accounts
      // configured (the public Scrinus server), only a signed-in church
      // account may START a meeting. Guests still join by link/code
      // with no account — the join route below is unchanged. The
      // platform control key counts as the owner's credential. A
      // self-hosted server with accounts not configured stays in open
      // LAN mode, where no sign-in exists to require.
      let creator = null;
      if (accountsStatus().configured) {
        try {
          creator = await authenticateAccountRequest(req);
        } catch (e) {
          return apiJson(res, 503, { error: 'sign_in_unavailable', message: 'Sign-in could not be checked right now. Please try again in a moment.' });
        }
        if (!creator && !(effectiveControlKey() && controlKeyOk(req))) {
          return apiJson(res, 401, { error: 'sign_in_required', message: 'Sign in to your church account to start a meeting. Guests can still join by link or code with no account.' });
        }
      }
      // H2: bound the total live rooms. Sweep expired rooms first so
      // the cap counts real rooms, not corpses awaiting their TTL.
      for (const code of [...meetingRooms.keys()]) getMeetingRoom(code);
      if (meetingRooms.size >= MEETING_MAX_ROOMS) {
        return apiJson(res, 503, { error: 'meetings_full', message: 'The meeting house is full right now — try again in a few minutes.' });
      }
      const body = await apiReadBody(req).catch(() => ({}));
      const room = newMeetingRoom(body.name, body.lobby === true);
      // Pentest P2: bind the room to the creator's console identity
      // (session or control key), so meeting notifications reach that
      // church's console only — see notifyMeetingConsoles.
      room.consoleIdentity = await consoleCallerIdentity(req, parsedUrl, pathname);
      // Developer API (2026-12-13): when the creator signed in and
      // belongs to exactly one church, the room belongs to that church
      // and appears in its developer API meeting list. Ambiguous
      // membership stays unbound, as before.
      if (creator) {
        try {
          room.accountId = await getSoleAccountIdForUser(creator.id);
          // Plan length, enforced server-side (2026-12-27): a signed-in
          // Free church gets the 60-minute room; Standard and above
          // (rank 1+) and the platform admin keep 2 hours.
          if (!creator.is_platform_admin && (await getCallerMaxPlanRank(creator.id)) < 1) {
            room.ttlMs = FREE_MEETING_TTL_MS;
          }
        } catch (e) {
          // The plan could not be proven, so the room keeps the Free
          // length rather than granting 2 hours on a failed check.
          if (!creator.is_platform_admin) room.ttlMs = FREE_MEETING_TTL_MS;
        }
      }
      return apiJson(res, 201, {
        code: room.code,
        host_token: room.hostToken,
        name: room.name,
        lobby: room.lobby,
        meeting_path: `/meeting/${room.code}`,
        expires_in_seconds: (room.ttlMs || MEETING_TTL_MS) / 1000
      });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/join') {
      if (rateLimited(req, 'meetings-join', 120)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many join attempts — wait a moment and try again.' });
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting code is unknown or the meeting has ended. Ask the operator for a fresh code.' });
      // Presenting the room's host_token makes this join a host join: the
      // host is admitted immediately and bypasses lobby and lock.
      const isHost = !!body.host_token && safeEqual(body.host_token, room.hostToken);
      if (room.locked && !isHost) {
        return apiJson(res, 403, { error: 'meeting_locked', message: 'The host has locked this meeting — no new participants can join right now.' });
      }
      if (room.peers.size >= MEETING_MAX_PEERS_PER_ROOM && !isHost) {
        return apiJson(res, 403, { error: 'meeting_full', message: 'This meeting is full.' });
      }
      const admitted = isHost || !room.lobby;
      const peer = {
        id: 'peer_' + crypto.randomBytes(6).toString('hex'),
        name: String(body.peer_name || 'Guest').slice(0, 60),
        token: crypto.randomBytes(16).toString('hex'),
        joinedAt: new Date().toISOString(),
        joinedAtMs: Date.now(),
        res: null,
        heartbeat: null,
        graceTimer: null,
        state: admitted ? 'admitted' : 'waiting',
        isHost,
        isCoHost: false,
        handRaised: false
      };
      const existing = meetingAdmittedList(room);
      room.peers.set(peer.id, peer);
      room.everHadPeers = true;
      meetingLog(admitted ? 'peer-joined' : 'peer-waiting', { code: room.code, peer_id: peer.id, host: isHost });
      if (!admitted) {
        // Waiting room: the peer exists (and may open its stream to hear
        // the verdict) but is invisible to the meeting and cannot signal,
        // chat or receive media until the host admits them.
        notifyMeetingWaiting(room);
        return apiJson(res, 200, { ok: true, peer_id: peer.id, token: peer.token, state: 'waiting', is_host: false, is_cohost: false, room: meetingRoomInfo(room) });
      }
      for (const other of meetingAdmitted(room)) {
        if (other.id !== peer.id) sendToPeer(other, 'peer-joined', { peer_id: peer.id, name: peer.name, is_host: peer.isHost, is_cohost: !!peer.isCoHost });
      }
      notifyMeetingConsoles('meeting.peer-joined', { code: room.code, peer_id: peer.id, name: peer.name, participants: meetingAdmittedList(room) });
      return apiJson(res, 200, {
        ok: true,
        peer_id: peer.id,
        token: peer.token,
        state: 'admitted',
        is_host: isHost,
        is_cohost: false,
        room: meetingRoomInfo(room),
        peers: existing,
        chat: room.chat,
        poll: meetingPollSummary(room),
        qa: meetingQaSummary(room),
        whiteboard: room.whiteboard,
        recording: room.recording
      });
    }
    // Resume (audit F2/F5): a participant whose connection dropped —
    // network blink, tab freeze, server restart of their stream — asks
    // for their place back with the credentials they already hold.
    // Three honest outcomes: (1) their seat is still here (the grace
    // window has not expired) — hand back the room snapshot; (2) the
    // seat expired but its tombstone is still warm — restore the seat
    // under a fresh peer id, WITH its admission state and, for the
    // host, the host seat itself (presenting the room's host_token also
    // reclaims host); (3) nothing matches — 401, and the client tells
    // the user plainly to join again from the link. A peer the host
    // removed or denied has no tombstone and cannot resume.
    if (req.method === 'POST' && pathname === '/api/v1/meetings/resume') {
      if (rateLimited(req, 'meetings-resume', 120)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many resume attempts — wait a moment and try again.' });
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peerId = String(body.peer_id || '');
      const token = String(body.token || '');
      const hostOk = !!body.host_token && safeEqual(body.host_token, room.hostToken);
      const snapshot = (peer) => ({
        ok: true,
        peer_id: peer.id,
        token: peer.token,
        state: peer.state,
        is_host: !!peer.isHost,
        is_cohost: !!peer.isCoHost,
        room: meetingRoomInfo(room),
        peers: meetingAdmittedList(room).filter((p) => p.peer_id !== peer.id),
        chat: room.chat,
        poll: meetingPollSummary(room),
        qa: meetingQaSummary(room),
        whiteboard: room.whiteboard,
        recording: room.recording
      });
      const seated = room.peers.get(peerId);
      if (seated && safeEqual(seated.token, token)) {
        if (seated.graceTimer) { clearTimeout(seated.graceTimer); seated.graceTimer = null; }
        meetingLog('peer-resumed', { code: room.code, peer_id: seated.id, mode: 'seated', host: !!seated.isHost });
        if (seated.state !== 'admitted') {
          return apiJson(res, 200, { ok: true, peer_id: seated.id, token: seated.token, state: 'waiting', is_host: !!seated.isHost, is_cohost: !!seated.isCoHost, room: meetingRoomInfo(room) });
        }
        return apiJson(res, 200, snapshot(seated));
      }
      const tomb = room.departed.get(peerId);
      if (tomb && safeEqual(tomb.token, token) && Date.now() - tomb.departedAt <= MEETING_RESUME_TOMBSTONE_MS) {
        const wasAdmitted = tomb.state === 'admitted';
        // A locked room bars new joins; someone who was already ADMITTED
        // is not new — they may reclaim. A waiting guest may not use a
        // stale seat to slip past a lock the host set after they left.
        if (!wasAdmitted && room.locked && !hostOk && !tomb.isHost) {
          meetingLog('resume-rejected', { code: room.code, peer_id: peerId, why: 'locked' });
          return apiJson(res, 403, { error: 'meeting_locked', message: 'The host has locked this meeting — no new participants can join right now.' });
        }
        room.departed.delete(peerId);
        const peer = {
          id: 'peer_' + crypto.randomBytes(6).toString('hex'),
          name: tomb.name,
          token: crypto.randomBytes(16).toString('hex'),
          joinedAt: new Date().toISOString(),
          joinedAtMs: Date.now(),
          res: null,
          heartbeat: null,
          graceTimer: null,
          state: wasAdmitted ? 'admitted' : 'waiting',
          isHost: tomb.isHost || hostOk,
          isCoHost: !!(tomb.isCoHost && wasAdmitted && !(tomb.isHost || hostOk)),
          handRaised: !!tomb.handRaised
        };
        room.peers.set(peer.id, peer);
        room.everHadPeers = true;
        meetingLog('peer-resumed', { code: room.code, peer_id: peer.id, mode: 'seat-reclaimed', host: peer.isHost });
        if (peer.state !== 'admitted') {
          notifyMeetingWaiting(room);
          return apiJson(res, 200, { ok: true, peer_id: peer.id, token: peer.token, state: 'waiting', is_host: peer.isHost, is_cohost: !!peer.isCoHost, room: meetingRoomInfo(room) });
        }
        for (const other of meetingAdmitted(room)) {
          if (other.id !== peer.id) sendToPeer(other, 'peer-joined', { peer_id: peer.id, name: peer.name, is_host: peer.isHost, is_cohost: !!peer.isCoHost });
        }
        notifyMeetingConsoles('meeting.peer-joined', { code: room.code, peer_id: peer.id, name: peer.name, participants: meetingAdmittedList(room) });
        return apiJson(res, 200, snapshot(peer));
      }
      meetingLog('resume-rejected', { code: room.code, peer_id: peerId, why: 'no-seat' });
      return apiJson(res, 401, { error: 'resume_failed', message: 'Your place in this meeting could not be restored. Join again from the meeting link.' });
    }
    if (req.method === 'GET' && pathname === '/api/v1/meetings/stream') {
      const room = getMeetingRoom(parsedUrl.searchParams.get('code') || '');
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peer = meetingAuthPeer(room, parsedUrl.searchParams.get('peer_id') || '', parsedUrl.searchParams.get('token') || '');
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      // (Re)connected within the grace window: cancel any pending removal.
      if (peer.graceTimer) { clearTimeout(peer.graceTimer); peer.graceTimer = null; meetingLog('stream-reconnected', { code: room.code, peer_id: peer.id }); }
      if (peer.heartbeat) { clearInterval(peer.heartbeat); peer.heartbeat = null; }
      if (peer.res) { try { peer.res.end(); } catch { /* replaced below */ } }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      peer.res = res;
      apiSse(res, 'ready', {
        service: 'scrinus',
        api: 'v1',
        room: meetingRoomInfo(room),
        you: peer.id,
        state: peer.state,
        peers: peer.state === 'admitted' ? meetingAdmittedList(room).filter((p) => p.peer_id !== peer.id) : []
      });
      if (peer.isHost || peer.isCoHost) {
        apiSse(res, 'waiting', { waiting: meetingWaitingList(room) });
      }
      peer.heartbeat = setInterval(() => {
        try {
          res.write(': heartbeat\n\n');
        } catch { /* closed below */ }
      }, 25000);
      req.on('close', () => {
        if (peer.res !== res) return; // a newer stream already replaced this one
        peer.res = null;
        if (peer.heartbeat) { clearInterval(peer.heartbeat); peer.heartbeat = null; }
        // A dropped stream is not instantly a leave — the participant's
        // browser may reconnect (EventSource retries automatically). Give
        // it a grace window; only then is the peer removed and the room
        // told. An explicit /leave never waits.
        meetingLog('stream-dropped', { code: room.code, peer_id: peer.id });
        peer.graceTimer = setTimeout(() => removeMeetingPeer(room, peer, 'gone'), MEETING_STREAM_GRACE_MS);
      });
      return;
    }
    // Host stream: a host who is NOT a participant (typically a console
    // running the meeting on a remote/public server, where it has no
    // console channel) subscribes to the room's events with the host
    // token alone. Every event the consoles receive about this room is
    // mirrored here (see notifyMeetingConsoles) in the same envelope.
    if (req.method === 'GET' && pathname === '/api/v1/meetings/host-stream') {
      const room = getMeetingRoom(parsedUrl.searchParams.get('code') || '');
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      if (!safeEqual(parsedUrl.searchParams.get('host_token') || '', room.hostToken)) {
        return apiJson(res, 401, { error: 'unauthorized', message: 'A valid host token is required for the host stream.' });
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      room.hostStreams.add(res);
      apiSse(res, 'ready', {
        service: 'scrinus',
        api: 'v1',
        room: { ...meetingRoomInfo(room), created_at: new Date(room.createdAt).toISOString() },
        participants: meetingAdmittedList(room),
        waiting: meetingWaitingList(room),
        recording: room.recording,
        poll: meetingPollSummary(room),
        qa: meetingQaSummary(room)
      });
      const heartbeat = setInterval(() => {
        try {
          res.write(': heartbeat\n\n');
        } catch { /* closed below */ }
      }, 25000);
      req.on('close', () => {
        clearInterval(heartbeat);
        room.hostStreams.delete(res);
      });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/signal') {
      // The one un-rate-limited authenticated route: an admitted peer
      // could flood signalling at full speed. The limit is generous —
      // whole rooms share one NAT address and ICE negotiation bursts —
      // it only stops abuse (audit 2026-12-04).
      if (rateLimited(req, 'meetings-signal', 3000)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many signals — wait a moment.' });
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const sender = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!sender) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      if (sender.state !== 'admitted') {
        return apiJson(res, 403, { error: 'peer_waiting', message: 'You are in the waiting room — signaling opens once the host admits you.' });
      }
      const target = room.peers.get(String(body.to || ''));
      if (!target || target.state !== 'admitted') return apiJson(res, 404, { error: 'peer_not_found', message: 'That participant is not in the meeting.' });
      if (!sendToPeer(target, 'signal', { from: sender.id, data: body.data ?? null })) {
        return apiJson(res, 409, { error: 'peer_not_connected', message: 'That participant is reconnecting — try again in a moment.' });
      }
      return apiJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/leave') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token.' });
      removeMeetingPeer(room, peer, 'left');
      return apiJson(res, 200, { ok: true });
    }
    // --- Host controls (console host_token or a host peer's credentials) ---
    if (req.method === 'POST' && pathname === '/api/v1/meetings/admit') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHostOrCoHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host or a co-host can admit or deny participants.' });
      const target = room.peers.get(String(body.target_id || ''));
      if (!target) return apiJson(res, 404, { error: 'peer_not_found', message: 'That person is no longer waiting.' });
      if (target.state === 'admitted') return apiJson(res, 200, { ok: true, already_admitted: true });
      target.state = 'admitted';
      meetingLog('peer-admitted', { code: room.code, peer_id: target.id });
      sendToPeer(target, 'admitted', {
        room: meetingRoomInfo(room),
        peers: meetingAdmittedList(room).filter((p) => p.peer_id !== target.id),
        chat: room.chat,
        poll: meetingPollSummary(room),
        qa: meetingQaSummary(room),
        whiteboard: room.whiteboard,
        recording: room.recording
      });
      for (const other of meetingAdmitted(room)) {
        if (other.id !== target.id) sendToPeer(other, 'peer-joined', { peer_id: target.id, name: target.name, is_host: target.isHost, is_cohost: !!target.isCoHost });
      }
      notifyMeetingConsoles('meeting.peer-joined', { code: room.code, peer_id: target.id, name: target.name, participants: meetingAdmittedList(room) });
      notifyMeetingWaiting(room);
      return apiJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/deny') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHostOrCoHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host or a co-host can admit or deny participants.' });
      const target = room.peers.get(String(body.target_id || ''));
      if (!target) return apiJson(res, 404, { error: 'peer_not_found', message: 'That person is no longer waiting.' });
      if (target.state !== 'waiting') return apiJson(res, 400, { error: 'not_waiting', message: 'That participant is already in the meeting — use remove instead.' });
      sendToPeer(target, 'denied', { message: 'The host did not admit you to this meeting.' });
      removeMeetingPeer(room, target, 'denied');
      return apiJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/remove') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host can remove participants.' });
      const target = room.peers.get(String(body.target_id || ''));
      if (!target) return apiJson(res, 404, { error: 'peer_not_found', message: 'That participant is no longer in the meeting.' });
      // The 'removed' event is written to the peer's stream BEFORE the
      // seat is destroyed, so their page can show why they were dropped;
      // removal deletes the peer, which invalidates their token at once.
      sendToPeer(target, 'removed', { message: 'The host removed you from this meeting.' });
      removeMeetingPeer(room, target, 'removed');
      return apiJson(res, 200, { ok: true });
    }
    // Co-host promote/demote — HOST ONLY (see meetingAuthHostOrCoHost).
    if (req.method === 'POST' && pathname === '/api/v1/meetings/cohost') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host can make or remove a co-host.' });
      if (rateLimitedKey(room.code, 'meetings-cohost', 30)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many co-host changes — wait a moment.' });
      const target = room.peers.get(String(body.target_id || ''));
      if (!target || target.state !== 'admitted') return apiJson(res, 404, { error: 'peer_not_found', message: 'That participant is not in the meeting.' });
      if (target.isHost) return apiJson(res, 400, { error: 'already_host', message: 'The host does not need co-host controls.' });
      const want = body.cohost !== false;
      if (want && !target.isCoHost) {
        const count = [...room.peers.values()].filter((p) => p.isCoHost).length;
        if (count >= MEETING_MAX_COHOSTS) return apiJson(res, 409, { error: 'cohost_limit', message: `This meeting already has ${MEETING_MAX_COHOSTS} co-hosts.` });
      }
      target.isCoHost = want;
      meetingLog(want ? 'cohost-promoted' : 'cohost-demoted', { code: room.code, peer_id: target.id });
      broadcastMeetingPeers(room, 'cohost', { peer_id: target.id, name: target.name, is_cohost: want });
      sendToPeer(target, 'role', { is_host: false, is_cohost: want });
      if (want) sendToPeer(target, 'waiting', { waiting: meetingWaitingList(room) });
      notifyMeetingConsoles('meeting.cohost', { code: room.code, peer_id: target.id, name: target.name, is_cohost: want, participants: meetingAdmittedList(room) });
      return apiJson(res, 200, { ok: true, peer_id: target.id, is_cohost: want });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/lock') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host can lock the meeting.' });
      room.locked = !!body.locked;
      // Admitted peers only, like every other meeting broadcast: waiting
      // peers were the sole exception and learned lock state they have no
      // business knowing yet (audit 2026-12-04).
      for (const peer of meetingAdmitted(room)) sendToPeer(peer, 'lock', { locked: room.locked });
      notifyMeetingConsoles('meeting.lock', { code: room.code, locked: room.locked });
      return apiJson(res, 200, { ok: true, locked: room.locked });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/mute-all') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      const auth = meetingAuthHostOrCoHost(room, body);
      if (!auth) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host or a co-host can ask everyone to mute.' });
      // A request, honestly: in a mesh each client owns its microphone, so
      // the server asks and the meeting page honours it (and says who asked).
      const byName = auth.peer ? auth.peer.name : 'The host'; // co-host asks in their own name
      for (const peer of meetingAdmitted(room)) {
        if (auth.peer && peer.id === auth.peer.id) continue;
        sendToPeer(peer, 'mute-request', { by_name: byName });
      }
      notifyMeetingConsoles('meeting.mute-all', { code: room.code });
      return apiJson(res, 200, { ok: true });
    }
    // --- In-meeting chat (text + files, history kept per room) ---
    if (req.method === 'POST' && pathname === '/api/v1/meetings/chat') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      if (peer.state !== 'admitted') return apiJson(res, 403, { error: 'peer_waiting', message: 'Chat opens once the host admits you.' });
      if (rateLimitedKey(peer.id, 'meetings-chat', 30)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many messages — wait a moment.' });
      const text = String(body.text || '').trim().slice(0, 1000);
      if (!text) return apiJson(res, 400, { error: 'empty_message', message: 'The message is empty.' });
      const message = {
        id: 'msg_' + crypto.randomBytes(6).toString('hex'),
        peer_id: peer.id,
        name: peer.name,
        kind: 'text',
        text,
        at: new Date().toISOString()
      };
      room.chat.push(message);
      if (room.chat.length > MEETING_CHAT_CAP) room.chat.splice(0, room.chat.length - MEETING_CHAT_CAP);
      broadcastMeetingPeers(room, 'chat', { message });
      notifyMeetingConsoles('meeting.chat', { code: room.code, message });
      return apiJson(res, 201, { ok: true, message });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/chat-file') {
      if (rateLimited(req, 'meetings-chat-file', 10)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many file uploads — wait a moment and try again.' });
      const body = await apiReadBodyLarge(req, MEETING_FILE_MAX_BYTES * 1.5 + 1024 * 1024).catch((err) => { if (err && err.message === 'body_too_large') throw err; return {}; });
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      if (peer.state !== 'admitted') return apiJson(res, 403, { error: 'peer_waiting', message: 'Chat opens once the host admits you.' });
      const match = typeof body.data_url === 'string' && body.data_url.match(/^data:([\w/+.-]+);base64,(.+)$/);
      if (!match) return apiJson(res, 400, { error: 'bad_file', message: 'Expected { file_name, data_url } with a base64 data URL.' });
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > MEETING_FILE_MAX_BYTES) {
        return apiJson(res, 413, { error: 'file_too_large', message: `Files in meeting chat are limited to ${Math.round(MEETING_FILE_MAX_BYTES / (1024 * 1024))} MB.` });
      }
      // H2 byte budgets: per-room and global, so chat files cannot
      // fill the disk no matter how many rooms an attacker mints.
      if (rateLimitedKey(peer.id, 'meetings-chat-file-peer', 10)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many file uploads — wait a moment and try again.' });
      if ((room.chatFileBytes || 0) + buffer.length > MEETING_ROOM_FILE_BUDGET_BYTES ||
          meetingFileBytesTotal + buffer.length > MEETING_GLOBAL_FILE_BUDGET_BYTES) {
        return apiJson(res, 413, { error: 'file_budget_exceeded', message: 'This meeting has reached its file-sharing limit.' });
      }
      const safeName = (String(body.file_name || 'file').replace(/[^\w.\- ]+/g, '_').replace(/^\.+/, '').slice(0, 80)) || 'file';
      const extMatch = safeName.match(/\.[A-Za-z0-9]{1,8}$/);
      const id = `mf_${crypto.randomBytes(16).toString('hex')}`; // 128-bit random: upload URLs are unguessable (M8)
      const fileName = `${room.code}-${id}${extMatch ? extMatch[0] : ''}`;
      try {
        fs.writeFileSync(path.join(meetingMediaDir, fileName), buffer);
      } catch {
        return apiJson(res, 500, { error: 'save_failed', message: 'The computer could not save this file (disk unavailable).' });
      }
      room.chatFileBytes = (room.chatFileBytes || 0) + buffer.length;
      meetingFileBytesTotal += buffer.length;
      const message = {
        id,
        peer_id: peer.id,
        name: peer.name,
        kind: 'file',
        file: { name: safeName, url: `/meeting-media/${fileName}`, size: buffer.length, mime: match[1] },
        at: new Date().toISOString()
      };
      room.chat.push(message);
      if (room.chat.length > MEETING_CHAT_CAP) room.chat.splice(0, room.chat.length - MEETING_CHAT_CAP);
      broadcastMeetingPeers(room, 'chat', { message });
      notifyMeetingConsoles('meeting.chat', { code: room.code, message });
      return apiJson(res, 201, { ok: true, message });
    }
    // --- Room events: hand, reactions, share announce, recording state,
    //     whiteboard. One whitelisted relay endpoint; state the server must
    //     remember (hand, recording, strokes) is kept on the room/peer. ---
    if (req.method === 'POST' && pathname === '/api/v1/meetings/event') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      if (peer.state !== 'admitted') return apiJson(res, 403, { error: 'peer_waiting', message: 'You are in the waiting room.' });
      if (rateLimitedKey(peer.id, 'meetings-event', 600)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many meeting events — wait a moment.' });
      const type = String(body.event || '');
      const data = body.data && typeof body.data === 'object' ? body.data : {};
      if (type === 'hand') {
        peer.handRaised = !!data.raised;
        broadcastMeetingPeers(room, 'hand', { peer_id: peer.id, name: peer.name, raised: peer.handRaised }, peer.id);
        notifyMeetingConsoles('meeting.hand', { code: room.code, peer_id: peer.id, name: peer.name, raised: peer.handRaised, participants: meetingAdmittedList(room) });
      } else if (type === 'reaction') {
        const emoji = String(data.emoji || '').slice(0, 8);
        if (!emoji) return apiJson(res, 400, { error: 'bad_reaction', message: 'A reaction needs an emoji.' });
        broadcastMeetingPeers(room, 'reaction', { peer_id: peer.id, name: peer.name, emoji }, peer.id);
      } else if (type === 'share-start' || type === 'share-stop') {
        const payload = { peer_id: peer.id, name: peer.name, stream_id: String(data.stream_id || '').slice(0, 80) };
        broadcastMeetingPeers(room, type, payload, peer.id);
        notifyMeetingConsoles('meeting.share', { code: room.code, ...payload, sharing: type === 'share-start' });
      } else if (type === 'recording') {
        if (data.recording) {
          // Single recording slot: a second peer's start previously
          // overwrote who was recording (and who could stop it) while the
          // first recorder kept capturing. The active recording stands
          // (audit 2026-12-04).
          if (!room.recording) {
            room.recording = { by: peer.id, name: peer.name, at: new Date().toISOString() };
          }
        } else if (room.recording && (room.recording.by === peer.id || peer.isHost)) {
          room.recording = null;
        }
        const payload = { recording: !!room.recording, by_peer_id: room.recording ? room.recording.by : null, by_name: room.recording ? room.recording.name : null };
        broadcastMeetingPeers(room, 'recording', payload);
        notifyMeetingConsoles('meeting.recording', { code: room.code, ...payload });
      } else if (type === 'whiteboard-stroke') {
        const rawPoints = Array.isArray(data.stroke?.points) ? data.stroke.points : [];
        const points = rawPoints.slice(0, 500).map((p) => [
          Math.min(1, Math.max(0, Number(p?.[0]) || 0)),
          Math.min(1, Math.max(0, Number(p?.[1]) || 0))
        ]);
        if (points.length < 2) return apiJson(res, 400, { error: 'bad_stroke', message: 'A stroke needs at least two points.' });
        const stroke = {
          color: String(data.stroke?.color || '#ffffff').slice(0, 16),
          width: Math.min(20, Math.max(1, Number(data.stroke?.width) || 3)),
          points
        };
        room.whiteboard.push(stroke);
        if (room.whiteboard.length > MEETING_WHITEBOARD_CAP) room.whiteboard.splice(0, room.whiteboard.length - MEETING_WHITEBOARD_CAP);
        broadcastMeetingPeers(room, 'whiteboard', { action: 'stroke', stroke, peer_id: peer.id }, peer.id);
      } else if (type === 'whiteboard-clear') {
        room.whiteboard = [];
        broadcastMeetingPeers(room, 'whiteboard', { action: 'clear', peer_id: peer.id }, peer.id);
      } else {
        return apiJson(res, 400, { error: 'unknown_event', message: 'That meeting event is not supported.' });
      }
      return apiJson(res, 200, { ok: true });
    }
    // --- Polls (host creates/closes; the server tallies, one vote each) ---
    if (req.method === 'POST' && pathname === '/api/v1/meetings/poll/create') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHostOrCoHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host or a co-host can create a poll.' });
      const question = String(body.question || '').trim().slice(0, 200);
      const options = (Array.isArray(body.options) ? body.options : [])
        .map((o) => String(o).trim().slice(0, 80))
        .filter(Boolean);
      if (!question || options.length < 2 || options.length > 5) {
        return apiJson(res, 400, { error: 'bad_poll', message: 'A poll needs a question and 2–5 options.' });
      }
      room.poll = {
        id: 'poll_' + crypto.randomBytes(6).toString('hex'),
        question,
        options,
        votes: new Map(),
        open: true,
        createdAt: new Date().toISOString()
      };
      const summary = meetingPollSummary(room);
      broadcastMeetingPeers(room, 'poll', { poll: summary });
      notifyMeetingConsoles('meeting.poll', { code: room.code, poll: summary });
      return apiJson(res, 201, { ok: true, poll: summary });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/poll/vote') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      if (peer.state !== 'admitted') return apiJson(res, 403, { error: 'peer_waiting', message: 'You are in the waiting room.' });
      if (rateLimitedKey(peer.id, 'meetings-poll-vote', 30)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many votes — wait a moment.' });
      const poll = room.poll;
      if (!poll || !poll.open) return apiJson(res, 409, { error: 'poll_closed', message: 'There is no open poll right now.' });
      const idx = Number(body.option);
      if (!Number.isInteger(idx) || idx < 0 || idx >= poll.options.length) {
        return apiJson(res, 400, { error: 'bad_option', message: 'That is not one of the poll options.' });
      }
      if (poll.votes.has(peer.id)) return apiJson(res, 409, { error: 'already_voted', message: 'You have already voted in this poll.' });
      poll.votes.set(peer.id, idx);
      const summary = meetingPollSummary(room);
      broadcastMeetingPeers(room, 'poll', { poll: summary });
      notifyMeetingConsoles('meeting.poll', { code: room.code, poll: summary });
      return apiJson(res, 200, { ok: true, poll: summary });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/poll/close') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHostOrCoHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host or a co-host can close the poll.' });
      if (!room.poll) return apiJson(res, 404, { error: 'no_poll', message: 'There is no poll in this meeting.' });
      room.poll.open = false;
      const summary = meetingPollSummary(room);
      broadcastMeetingPeers(room, 'poll', { poll: summary });
      notifyMeetingConsoles('meeting.poll', { code: room.code, poll: summary });
      return apiJson(res, 200, { ok: true, poll: summary });
    }
    // --- Q&A queue (2026-12-27): admitted participants ask and upvote;
    //     only the host marks a question answered. Same auth and rate
    //     limits as chat/polls; waiting-room guests see nothing. ---
    if (req.method === 'POST' && pathname === '/api/v1/meetings/qa/ask') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      if (peer.state !== 'admitted') return apiJson(res, 403, { error: 'peer_waiting', message: 'Questions open once the host admits you.' });
      if (rateLimitedKey(peer.id, 'meetings-qa-ask', 20)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many questions — wait a moment.' });
      const text = String(body.text || '').trim().slice(0, 500);
      if (!text) return apiJson(res, 400, { error: 'empty_question', message: 'The question is empty.' });
      if (!Array.isArray(room.qa)) room.qa = [];
      room.qa.push({
        id: 'qa_' + crypto.randomBytes(6).toString('hex'),
        peerId: peer.id,
        name: peer.name,
        text,
        at: new Date().toISOString(),
        answered: false,
        upvotes: new Set()
      });
      if (room.qa.length > MEETING_QA_CAP) room.qa.splice(0, room.qa.length - MEETING_QA_CAP);
      const qa = meetingQaSummary(room);
      broadcastMeetingPeers(room, 'qa', { qa });
      notifyMeetingConsoles('meeting.qa', { code: room.code, qa });
      return apiJson(res, 201, { ok: true, qa });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/qa/upvote') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      if (peer.state !== 'admitted') return apiJson(res, 403, { error: 'peer_waiting', message: 'You are in the waiting room.' });
      if (rateLimitedKey(peer.id, 'meetings-qa-upvote', 60)) return apiJson(res, 429, { error: 'rate_limited', message: 'Too many votes — wait a moment.' });
      const question = (room.qa || []).find((q) => q.id === String(body.question_id || ''));
      if (!question) return apiJson(res, 404, { error: 'question_not_found', message: 'That question is no longer in the queue.' });
      if (question.upvotes.has(peer.id)) question.upvotes.delete(peer.id);
      else question.upvotes.add(peer.id);
      const qa = meetingQaSummary(room);
      broadcastMeetingPeers(room, 'qa', { qa });
      notifyMeetingConsoles('meeting.qa', { code: room.code, qa });
      return apiJson(res, 200, { ok: true, qa });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/qa/answer') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHostOrCoHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host or a co-host can mark a question answered.' });
      const question = (room.qa || []).find((q) => q.id === String(body.question_id || ''));
      if (!question) return apiJson(res, 404, { error: 'question_not_found', message: 'That question is no longer in the queue.' });
      question.answered = body.answered !== false;
      const qa = meetingQaSummary(room);
      broadcastMeetingPeers(room, 'qa', { qa });
      notifyMeetingConsoles('meeting.qa', { code: room.code, qa });
      return apiJson(res, 200, { ok: true, qa });
    }
    if (req.method === 'GET' && pathname === '/api/v1/meetings/participants') {
      const room = getMeetingRoom(parsedUrl.searchParams.get('code') || '');
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const hostOk = safeEqual(parsedUrl.searchParams.get('host_token') || '', room.hostToken);
      const peer = meetingAuthPeer(room, parsedUrl.searchParams.get('peer_id') || '', parsedUrl.searchParams.get('token') || '');
      if (!hostOk && !peer) return apiJson(res, 401, { error: 'unauthorized', message: 'A host or participant token is required.' });
      if (!hostOk && peer.state !== 'admitted') {
        // Waiting-room privacy: a waiting peer could previously enumerate
        // everyone admitted and everyone else waiting. They learn only
        // their own state — admission arrives over their event stream
        // (audit 2026-12-04).
        return apiJson(res, 200, {
          room: { ...meetingRoomInfo(room), created_at: new Date(room.createdAt).toISOString() },
          participants: [meetingPeerSummary(peer)],
          waiting: [],
          self: { peer_id: peer.id, state: peer.state },
          recording: null,
          poll: null,
          qa: []
        });
      }
      return apiJson(res, 200, {
        room: { ...meetingRoomInfo(room), created_at: new Date(room.createdAt).toISOString() },
        participants: meetingAdmittedList(room),
        // Waiting-room names go to the host/co-hosts only — an ordinary
        // admitted participant has no need to enumerate the lobby.
        waiting: (hostOk || peer.isHost || peer.isCoHost) ? meetingWaitingList(room) : [],
        recording: room.recording,
        poll: meetingPollSummary(room),
        qa: meetingQaSummary(room)
      });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/end') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (!meetingAuthHost(room, body)) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host can end the meeting.' });
      for (const peer of room.peers.values()) sendToPeer(peer, 'meeting-ended', { code: room.code });
      notifyMeetingConsoles('meeting.ended', { code: room.code });
      closeMeetingRoom(room);
      return apiJson(res, 200, { ok: true });
    }

    // --- Console channel (the running SCRINUS app) ---
    // Pentest P2: every console-channel route resolves the caller's
    // binding first; streams register under it, state is stored per
    // binding, events broadcast only within it, and a response is
    // accepted only from the binding the request was delivered to.
    if (req.method === 'GET' && pathname === '/api/v1/console/stream') {
      return apiOpenStream(req, res, apiConsoles, 'ready', await consoleCallerIdentity(req, parsedUrl, pathname));
    }
    if (req.method === 'POST' && pathname === '/api/v1/console/respond') {
      const body = await apiReadBody(req);
      const pending = body.id ? apiPending.get(body.id) : null;
      if (pending) {
        const responderIdentity = await consoleCallerIdentity(req, parsedUrl, pathname);
        if (!consoleRespondOk(responderIdentity, pending.identity)) {
          return apiJson(res, 403, { received: false, error: 'console_binding_mismatch' });
        }
        clearTimeout(pending.timer);
        apiPending.delete(body.id);
        pending.resolve({ ok: !!body.ok, data: body.data, error: body.error });
      }
      return apiJson(res, 200, { received: true });
    }
    if (req.method === 'POST' && pathname === '/api/v1/console/state') {
      const body = await apiReadBody(req);
      const status = { ...body, received_at: new Date().toISOString() };
      const posterIdentity = await consoleCallerIdentity(req, parsedUrl, pathname);
      if (posterIdentity) apiStatusByIdentity.set(posterIdentity, status);
      apiLastStatus = status;
      return apiJson(res, 200, { stored: true });
    }
    if (req.method === 'POST' && pathname === '/api/v1/console/event') {
      const body = await apiReadBody(req);
      let delivered = 0;
      if (body.name) {
        const posterIdentity = await consoleCallerIdentity(req, parsedUrl, pathname);
        for (const sub of apiEventSubscribers) {
          if (!consoleDeliveryOk(apiStreamIdentity.get(sub), posterIdentity)) continue;
          try {
            apiSse(sub, body.name, body.payload || {});
            delivered += 1;
          } catch (e) {
            /* cleaned up on close */
          }
        }
      }
      return apiJson(res, 200, { broadcast: delivered });
    }

    // --- Public event stream (API.md section 2) ---
    if (req.method === 'GET' && pathname === '/api/v1/events') {
      return apiOpenStream(req, res, apiEventSubscribers, 'ready', await consoleCallerIdentity(req, parsedUrl, pathname));
    }

    // --- Live broadcast control ---
    if (req.method === 'GET' && pathname === '/api/v1/live/status') {
      // Pentest P2: a church session reads only its own console's
      // status; platform/open callers read the most recently connected
      // console's status (falling back to the last status posted by
      // any console), so one church can no longer poison the shared
      // status another church's tools rely on.
      const callerIdentity = await consoleCallerIdentity(req, parsedUrl, pathname);
      let status = null;
      if (identityTier(callerIdentity) === 'user') {
        status = apiStatusByIdentity.get(callerIdentity) || null;
      } else {
        for (const consoleRes of [...apiConsoles].reverse()) {
          const s = apiStatusByIdentity.get(apiStreamIdentity.get(consoleRes));
          if (s) { status = s; break; }
        }
        if (!status) status = apiLastStatus;
      }
      if (!status) {
        return apiJson(res, 503, { ok: false, error: apiConsoles.size ? 'no_status_yet' : 'console_offline' });
      }
      return apiJson(res, 200, { ok: true, live: status.live || null, ai: status.ai || null, received_at: status.received_at });
    }
    const liveActions = {
      '/api/v1/live/transition': 'live.transition',
      '/api/v1/live/black': 'live.black',
      '/api/v1/live/clear': 'live.clear',
      '/api/v1/live/freeze': 'live.freeze',
      '/api/v1/live/emergency': 'live.emergency',
      // Slide stepping (phone clicker parity, 2026-12-05): relays to the
      // console's existing presentationStore stepping.
      '/api/v1/presentation/next': 'presentation.next',
      '/api/v1/presentation/previous': 'presentation.previous'
    };
    if (req.method === 'POST' && liveActions[pathname]) {
      return await apiRelayRoute(res, liveActions[pathname], await apiReadBody(req), await consoleCallerIdentity(req, parsedUrl, pathname));
    }

    // --- Bible & scripture ---
    if (req.method === 'GET' && pathname === '/api/v1/bible/search') {
      const q = parsedUrl.searchParams.get('q');
      if (!q) return apiJson(res, 400, { ok: false, error: 'missing_query_parameter_q' });
      return await apiRelayRoute(res, 'bible.search', { query: q }, await consoleCallerIdentity(req, parsedUrl, pathname));
    }
    if (req.method === 'POST' && pathname === '/api/v1/bible/preview') {
      return await apiRelayRoute(res, 'bible.preview', await apiReadBody(req), await consoleCallerIdentity(req, parsedUrl, pathname));
    }
    if (req.method === 'POST' && pathname === '/api/v1/bible/live') {
      return await apiRelayRoute(res, 'bible.live', await apiReadBody(req), await consoleCallerIdentity(req, parsedUrl, pathname));
    }

    // --- AI & speech intelligence ---
    // Platform-key transcription relay (2026-12-05; platform keys
    // 2026-12-06): the console browser cannot POST directly to the
    // transcription provider from some networks/browsers (the
    // cross-origin request dies at network level), so audio chunks go
    // through this relay, server-to-server. The provider key is the
    // PLATFORM's, held only in the platform settings store (Super
    // Admin console) and supplied by the server — the client presents
    // its church account session instead and never holds a provider
    // key. The platform key is NEVER logged, and neither is the audio.
    // Success bodies pass through; upstream failures are neutralised
    // (security sweep 2026-12-08 — see the handler below).
    if (req.method === 'POST' && pathname === '/api/v1/ai/transcribe') {
      if (rateLimited(req, 'ai-transcribe', 120)) return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many transcription chunks — wait a moment and try again.' });
      if (!(await relayCallerAuthorized(req))) {
        return apiJson(res, 401, { ok: false, error: 'authentication_required', message: 'Sign in to your church account to use AI listening.' });
      }
      if (!(await relayProPlanAllowed(req))) {
        return apiJson(res, 403, { ok: false, error: 'plan_required', message: 'AI listening is part of the Pro plan. Open Plans & Pricing in the app to compare plans.' });
      }
      if (await aiCallerRateLimited(req, 'ai-transcribe-user', 180)) return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many transcription chunks — wait a moment and try again.' });
      const platformKey = await getPlatformAiKey('groq');
      if (!platformKey) {
        return apiJson(res, 400, { ok: false, error: 'missing_transcription_key', message: 'AI listening is not switched on for this platform yet.' });
      }
      const contentType = String(req.headers['content-type'] || '');
      if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
        return apiJson(res, 400, { ok: false, error: 'expected_multipart', message: 'Expected the multipart audio form (file + model + response_format), exactly as sent to the transcription provider.' });
      }
      let rawBody;
      try {
        rawBody = await apiReadBodyRaw(req, TRANSCRIBE_MAX_BYTES);
      } catch (err) {
        if (err && err.message === 'body_too_large') {
          return apiJson(res, 413, { ok: false, error: 'chunk_too_large', message: `Audio chunk exceeds the ${Math.round(TRANSCRIBE_MAX_BYTES / 1024 / 1024)} MB relay limit. Transcription chunks are a few seconds long — check the recording.` });
        }
        throw err;
      }
      // M1: the multipart model field is caller-chosen — only the
      // transcription models the app actually uses may spend the
      // platform key. Anything else is refused before the upstream.
      const modelMatch = rawBody.toString('latin1').match(/name="model"\r\n\r\n([^\r\n]+)/);
      const TRANSCRIBE_MODELS = new Set(['whisper-large-v3-turbo', 'whisper-large-v3', 'distil-whisper-large-v3-en']);
      if (!modelMatch || !TRANSCRIBE_MODELS.has(modelMatch[1].trim())) {
        return apiJson(res, 400, { ok: false, error: 'unsupported_model', message: 'That transcription model is not supported.' });
      }
      if (typeof fetch !== 'function') {
        return apiJson(res, 500, { ok: false, error: 'relay_unavailable', message: 'This server runtime has no fetch implementation for the transcription relay.' });
      }
      let upstream;
      try {
        upstream = await fetch(GROQ_TRANSCRIPTION_UPSTREAM, {
          method: 'POST',
          headers: { Authorization: `Bearer ${platformKey}`, 'Content-Type': contentType },
          body: rawBody
        });
      } catch (err) {
        return apiJson(res, 502, { ok: false, error: 'relay_upstream_unreachable', message: 'The Scrinus server could not reach the transcription service. Try again in a moment.' });
      }
      // Security sweep (2026-12-08): a SUCCESS body passes through (it
      // is the caller's own transcript), but an upstream FAILURE no
      // longer passes through verbatim — the provider's error body
      // names its internals and, on a rejected platform key, the
      // provider's own 401 reached church clients. Same neutral-error
      // discipline the streaming-token relay got in pentest P4: log
      // the status server-side, answer with the relay's own words.
      if (!upstream.ok) {
        console.error('[SCRINUS API] transcription upstream answered', upstream.status);
        return apiJson(res, 502, { ok: false, error: 'transcription_failed', message: 'Transcription could not be completed. Try again in a moment.' });
      }
      const upstreamBody = await upstream.text().catch(() => '');
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
      return res.end(upstreamBody);
    }
    // Streaming-token relay (2026-12-06): the streaming provider's
    // WebSocket must be opened with a short-lived token, and minting
    // one takes the platform's API key — held only in the platform
    // settings store, supplied by this relay. The client presents its
    // church account session; the relay mints with the platform key
    // (raw in the Authorization header, exactly as the provider
    // expects) and returns the minted token verbatim on success —
    // upstream failures answer with a neutral relay body (P4). The
    // key is NEVER logged or stored;
    // no audio passes through this route at all (audio streams
    // browser → provider directly over the token-authed WebSocket).
    if (req.method === 'POST' && pathname === '/api/v1/ai/assemblyai/token') {
      if (rateLimited(req, 'ai-assemblyai-token', 60)) return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many streaming token requests — wait a moment and try again.' });
      if (!(await relayCallerAuthorized(req))) {
        return apiJson(res, 401, { ok: false, error: 'authentication_required', message: 'Sign in to your church account to use AI listening.' });
      }
      if (!(await relayProPlanAllowed(req))) {
        return apiJson(res, 403, { ok: false, error: 'plan_required', message: 'AI listening is part of the Pro plan. Open Plans & Pricing in the app to compare plans.' });
      }
      if (await aiCallerRateLimited(req, 'ai-streaming-token-user', 30)) return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many streaming token requests — wait a moment and try again.' });
      const platformKey = await getPlatformAiKey('assemblyai');
      if (!platformKey) {
        return apiJson(res, 400, { ok: false, error: 'missing_streaming_key', message: 'AI listening is not switched on for this platform yet.' });
      }
      const body = await apiReadBody(req).catch(() => ({}));
      const requestedTtl = Number(body && body.expires_in_seconds);
      // Pentest P4 (2026-12-06): the upstream caps token lifetime at
      // 600 seconds — the old 3600 clamp made the upstream answer 422
      // for long requests, and that provider body passed through
      // verbatim. Clamp to the real cap.
      const expiresInSeconds = Number.isFinite(requestedTtl) ? Math.min(600, Math.max(60, Math.round(requestedTtl))) : 600;
      if (typeof fetch !== 'function') {
        return apiJson(res, 500, { ok: false, error: 'relay_unavailable', message: 'This server runtime has no fetch implementation for the streaming token relay.' });
      }
      // The provider's token mint is a GET with expires_in_seconds as
      // a query parameter (verified live 2026-12-06: POST is 405
      // there; GET without the parameter is a 422 naming it). The
      // platform key rides the Authorization header, raw.
      let upstream;
      try {
        upstream = await fetch(`${ASSEMBLYAI_TOKEN_UPSTREAM}?expires_in_seconds=${expiresInSeconds}`, {
          method: 'GET',
          headers: { Authorization: platformKey }
        });
      } catch (err) {
        return apiJson(res, 502, { ok: false, error: 'relay_upstream_unreachable', message: 'The Scrinus server could not reach the streaming service. Try again in a moment.' });
      }
      // Pentest P4: an upstream failure answers with the relay's own
      // neutral body — the provider's error text (which names its
      // internals) never crosses to the client. Success still passes
      // the minted token through verbatim.
      if (!upstream.ok) {
        console.error('[SCRINUS API] streaming token upstream answered', upstream.status);
        return apiJson(res, 502, { ok: false, error: 'streaming_token_failed', message: 'The streaming service could not issue a token. Try again in a moment.' });
      }
      const upstreamBody = await upstream.text().catch(() => '');
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
      return res.end(upstreamBody);
    }
    // AI integrations status: which cloud listening engines the
    // platform has switched on (booleans only — never key material),
    // so the app can pick its listening path without holding or
    // naming any provider credential. Same caller rule as the relays.
    if (req.method === 'GET' && pathname === '/api/v1/ai/integrations/status') {
      if (!(await relayCallerAuthorized(req))) {
        return apiJson(res, 401, { ok: false, error: 'authentication_required', message: 'Sign in to your church account to use AI listening.' });
      }
      const status = await getAiIntegrationStatus();
      return apiJson(res, 200, { ok: true, configured: { chunked: status.groq, streaming: status.assemblyai, generate: status.gemini, ocr: !!(status.groq || status.ocrspace) } });
    }
    // Generation relay (sweep, 2026-12-06): the AI suite (sermon
    // summaries, Copilot answers, translation) used to call the
    // generation provider straight from the browser with a key the
    // church pasted into its own Admin. The key is the PLATFORM's now:
    // the client presents its church account session and a prompt; the
    // server supplies the key (in the provider's key header — never in
    // a URL) and the platform's chosen model, and passes the provider's
    // answer back verbatim. The key is never logged; prompts are not
    // logged either.
    if (req.method === 'POST' && pathname === '/api/v1/ai/generate') {
      if (rateLimited(req, 'ai-generate', 60)) return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many AI requests — wait a moment and try again.' });
      if (!(await relayCallerAuthorized(req))) {
        return apiJson(res, 401, { ok: false, error: 'authentication_required', message: 'Sign in to your church account to use the AI features.' });
      }
      if (!(await relayProPlanAllowed(req))) {
        return apiJson(res, 403, { ok: false, error: 'plan_required', message: 'The AI suite is part of the Pro plan. Open Plans & Pricing in the app to compare plans.' });
      }
      if (await aiCallerRateLimited(req, 'ai-generate-user', 30)) return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many AI requests — wait a moment and try again.' });
      const platformKey = await getPlatformAiKey('gemini');
      if (!platformKey) {
        return apiJson(res, 400, { ok: false, error: 'missing_generation_key', message: 'The AI features are not switched on for this platform yet.' });
      }
      const body = await apiReadBody(req).catch(() => ({}));
      const prompt = String((body && body.prompt) || '').slice(0, 30000);
      if (!prompt.trim()) {
        return apiJson(res, 400, { ok: false, error: 'missing_prompt', message: 'The AI request carried no prompt.' });
      }
      const payload = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: Number.isFinite(Number(body.temperature)) ? Math.min(2, Math.max(0, Number(body.temperature))) : 0.7,
          maxOutputTokens: Number.isFinite(Number(body.maxTokens)) ? Math.min(4096, Math.max(16, Math.round(Number(body.maxTokens)))) : 2048
        }
      };
      if (body.systemInstruction) {
        payload.systemInstruction = { parts: [{ text: String(body.systemInstruction).slice(0, 20000) }] };
      }
      if (typeof fetch !== 'function') {
        return apiJson(res, 500, { ok: false, error: 'relay_unavailable', message: 'This server runtime has no fetch implementation for the AI relay.' });
      }
      const model = await getPlatformAiModel();
      let upstream;
      try {
        upstream = await fetch(`${GEMINI_GENERATE_UPSTREAM}/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': platformKey },
          body: JSON.stringify(payload)
        });
      } catch (err) {
        return apiJson(res, 502, { ok: false, error: 'relay_upstream_unreachable', message: 'The Scrinus server could not reach the AI service. Try again in a moment.' });
      }
      // Security sweep (2026-12-08): success bodies pass through (the
      // generated answer is the payload), but upstream failures are
      // neutralised like the streaming-token relay (pentest P4) — the
      // provider's error body never crosses to a church client.
      if (!upstream.ok) {
        console.error('[SCRINUS API] generation upstream answered', upstream.status);
        return apiJson(res, 502, { ok: false, error: 'generation_failed', message: 'The AI service could not answer. Try again in a moment.' });
      }
      const upstreamBody = await upstream.text().catch(() => '');
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
      return res.end(upstreamBody);
    }
    // Photo-to-text relay (sweep, 2026-12-06): the Intake's Extract
    // Text used to read a photographed page with keys the church kept
    // in its own browser. Both routes are platform keys now, tried in
    // the same order the client engine used — the vision route on the
    // platform's transcription-provider key first, the dedicated OCR
    // service as fallback. The client sends the picture (a data URL)
    // and its church session; the server answers with the text only.
    // Upstream error text never crosses to the client — failures are
    // the relay's own neutral words.
    if (req.method === 'POST' && pathname === '/api/v1/ai/ocr') {
      if (rateLimited(req, 'ai-ocr', 20)) return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many photo-text requests — wait a moment and try again.' });
      if (!(await relayCallerAuthorized(req))) {
        return apiJson(res, 401, { ok: false, error: 'authentication_required', message: 'Sign in to your church account to use photo-to-text.' });
      }
      if (await aiCallerRateLimited(req, 'ai-ocr-user', 10)) return apiJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many photo-text requests — wait a moment and try again.' });
      if (await aiCallerRateLimited(req, 'ai-ocr-user-day', 50, 24 * 60 * 60 * 1000)) return apiJson(res, 429, { ok: false, error: 'daily_limit', message: 'Photo-to-text has reached today\'s limit for this account. Try again tomorrow.' });
      const groqKey = await getPlatformAiKey('groq');
      const ocrSpaceKey = await getPlatformAiKey('ocrspace');
      if (!groqKey && !ocrSpaceKey) {
        return apiJson(res, 400, { ok: false, error: 'missing_ocr_key', message: 'Photo-to-text is not switched on for this platform yet.' });
      }
      let body;
      try {
        body = await apiReadBodyLarge(req, OCR_MAX_BYTES);
      } catch (err) {
        if (err && err.message === 'body_too_large') {
          return apiJson(res, 413, { ok: false, error: 'image_too_large', message: 'That picture is too large to read — try a smaller photo.' });
        }
        throw err;
      }
      const dataUrl = String((body && body.dataUrl) || '');
      if (!dataUrl.startsWith('data:image/') || dataUrl.length < 32) {
        return apiJson(res, 400, { ok: false, error: 'bad_image', message: 'Photo-to-text needs an image.' });
      }
      if (typeof fetch !== 'function') {
        return apiJson(res, 500, { ok: false, error: 'relay_unavailable', message: 'This server runtime has no fetch implementation for the photo-text relay.' });
      }
      // Vision route (platform transcription-provider key).
      if (groqKey) {
        try {
          const upstream = await fetch(GROQ_VISION_UPSTREAM, {
            method: 'POST',
            headers: { Authorization: `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: GROQ_VISION_MODEL,
              messages: [{ role: 'user', content: [{ type: 'text', text: OCR_TRANSCRIBE_PROMPT }, { type: 'image_url', image_url: { url: dataUrl } }] }],
              temperature: 0,
              max_tokens: 2048
            })
          });
          const json = await upstream.json().catch(() => null);
          if (upstream.ok) {
            const content = json?.choices?.[0]?.message?.content;
            const text = typeof content === 'string' ? content.trim() : '';
            return apiJson(res, 200, { ok: true, text, empty: text.length === 0 });
          }
          console.error('[SCRINUS API] photo-text vision route answered', upstream.status, '— falling back if a fallback key exists.');
        } catch (err) {
          console.error('[SCRINUS API] photo-text vision route unreachable:', err.message);
        }
        if (!ocrSpaceKey) {
          return apiJson(res, 502, { ok: false, error: 'ocr_upstream_unreachable', message: 'Photo text could not be read — check your connection and try again.' });
        }
      }
      // Dedicated OCR service fallback.
      try {
        const form = new URLSearchParams();
        form.set('base64Image', dataUrl);
        form.set('OCREngine', '2');
        form.set('scale', 'true');
        form.set('detectOrientation', 'true');
        const upstream = await fetch(OCRSPACE_UPSTREAM, {
          method: 'POST',
          headers: { apikey: ocrSpaceKey },
          body: form
        });
        const json = await upstream.json().catch(() => null);
        if (!upstream.ok || !json || json.IsErroredOnProcessing) {
          return apiJson(res, 502, { ok: false, error: 'ocr_upstream_unreachable', message: 'Photo text could not be read — check your connection and try again.' });
        }
        const parsed = json.ParsedResults?.[0]?.ParsedText;
        const text = typeof parsed === 'string' ? parsed.replace(/\r\n/g, '\n').trim() : '';
        return apiJson(res, 200, { ok: true, text, empty: text.length === 0 });
      } catch (err) {
        return apiJson(res, 502, { ok: false, error: 'ocr_upstream_unreachable', message: 'Photo text could not be read — check your connection and try again.' });
      }
    }
    if (req.method === 'POST' && pathname === '/api/v1/ai/listening/toggle') {
      return await apiRelayRoute(res, 'ai.listening.toggle', await apiReadBody(req), await consoleCallerIdentity(req, parsedUrl, pathname));
    }
    if (req.method === 'GET' && pathname === '/api/v1/ai/detections') {
      return await apiRelayRoute(res, 'ai.detections', {}, await consoleCallerIdentity(req, parsedUrl, pathname));
    }
    const approveMatch = pathname.match(/^\/api\/v1\/ai\/detections\/([^/]+)\/approve$/);
    if (req.method === 'POST' && approveMatch) {
      return await apiRelayRoute(res, 'ai.detections.approve', { id: decodeURIComponent(approveMatch[1]) }, await consoleCallerIdentity(req, parsedUrl, pathname));
    }
    if (req.method === 'GET' && pathname === '/api/v1/ai/transcript') {
      return await apiRelayRoute(res, 'ai.transcript', {}, await consoleCallerIdentity(req, parsedUrl, pathname));
    }

    // --- Hosted accounts + platform admin (server/accounts.js) ---
    if (pathname.startsWith('/api/v1/accounts') || pathname.startsWith('/api/v1/admin')) {
      const handled = await handleAccountsApi(req, res, pathname, parsedUrl, {
        json: apiJson,
        readBody: apiReadBody,
        readBodyLarge: apiReadBodyLarge
      });
      if (handled) return;
    }

    return apiJson(res, 404, { ok: false, error: 'unknown_api_route' });
  } catch (err) {
    if (err && err.message === 'body_too_large') return apiJson(res, 413, { ok: false, error: 'body_too_large' });
    // Never leak internal error text (driver messages, paths) to callers;
    // the detail belongs in the server log only (audit 2026-12-04).
    console.error('[SCRINUS API] request failed:', err && err.message);
    return apiJson(res, 500, { ok: false, error: 'api_error' });
  }
}

function getNetworkAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses;
}

// CORS origin policy (security audit 2026-12-13, M6; narrowed
// 2026-12-29). Account, admin, AI, control, console, pairing, phone,
// presentation and meeting surfaces are restricted to Scrinus's own
// origins (plus loopback/LAN, where the desktop shell and church
// consoles legitimately run) so an arbitrary website cannot drive them
// with a stolen or pasted token and read the answers. Meeting guests
// arrive on Scrinus's own pages, so they are unaffected.
// Only these stay readable from any origin (2026-12-29 narrowing): the
// developer API, which churches deliberately call from their own
// websites with their own API key, and the minimal health probe.
// Everything else — meeting rooms with their peer/host tokens included,
// and uploaded media — is limited to Scrinus's own origins below, so an
// arbitrary website cannot drive token-bearing routes and read answers.
const CORS_PUBLIC_PREFIXES = ['/api/v1/developer', '/api/v1/health'];
function corsOriginAllowed(origin) {
  let url;
  try { url = new URL(origin); } catch (e) { return false; }
  const host = url.hostname.toLowerCase();
  if (host === 'brandavox.com' || host.endsWith('.brandavox.com')) return true;
  // Exact deployment host only: blanket *.vercel.app let any stranger's
  // Vercel project call sensitive routes. Extra preview origins can be
  // named explicitly in SCRINUS_CORS_ORIGINS (comma-separated origins).
  if (host === 'scrinus.vercel.app') return true;
  const extra = String(process.env.SCRINUS_CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
  if (extra.includes(url.origin)) return true;
  if (host === 'scrinus.onrender.com' || host === 'scrinus-investorai.fly.dev') return true;
  if (host === 'localhost' || host.endsWith('.local')) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === '::1') return true;
  return false;
}
const CORS_ALLOWED_HEADERS = new Set(['content-type', 'authorization', 'x-api-key', 'x-scrinus-control-key', 'x-scrinus-transfer-key', 'x-phone-token', 'x-meeting-code', 'x-meeting-peer-id', 'x-meeting-token', 'x-meeting-host-token']);

function handleRequest(req, res) {
  // Parse the path first: the CORS decision below depends on it.
  // decodeURIComponent throws on malformed escapes — contained here so
  // one unauthenticated request cannot crash the process (2026-12-04).
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (e) {
    res.writeHead(400);
    res.end('Invalid URL');
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Invalid URL encoding');
    return;
  }

  // One public address (owner, 2026-12-15): scrinus.brandavox.com is
  // Scrinus's only public home, so page requests that arrive on the
  // Render hostname move there permanently, path and query intact.
  // This server stays the API/backend host: machine traffic and the
  // pages that only work same-origin with that API are never
  // redirected — /api/* (incl. /api/v1/health), /health, webhooks and
  // socket.io; the Super Admin console (/admin), Phone Companion
  // pairing (/pair/<code>) and ScrinusMeet participant page
  // (/meeting/<code>), which the public site does not serve and which
  // call /api/* relative to this origin; uploaded media that exists
  // only on this server (/phone-media/*, /meeting-media/*); and
  // /.well-known/*. Only GET/HEAD move: POST/PUT/etc. are API calls,
  // never page visits. LAN/localhost installs are untouched because
  // the host check is exact.
  const requestHost = String(req.headers.host || '').toLowerCase().split(':')[0];
  if ((requestHost === 'scrinus.onrender.com' || requestHost === 'scrinus-investorai.fly.dev') && (req.method === 'GET' || req.method === 'HEAD')) {
    const machinePath =
      pathname === '/api' || pathname.startsWith('/api/') ||
      pathname === '/health' || pathname === '/healthz' ||
      pathname.startsWith('/webhook') ||
      pathname === '/socket.io' || pathname.startsWith('/socket.io/') ||
      pathname === '/admin' ||
      pathname.startsWith('/pair/') ||
      pathname.startsWith('/meeting/') ||
      pathname.startsWith('/phone-media/') ||
      pathname.startsWith('/meeting-media/') ||
      pathname.startsWith('/.well-known/');
    if (!machinePath) {
      res.writeHead(308, { Location: `https://scrinus.brandavox.com${parsedUrl.pathname}${parsedUrl.search}` });
      res.end();
      return;
    }
  }

  const origin = String(req.headers.origin || '');
  const corsPublic = CORS_PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (corsPublic) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (origin && corsOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  // A sensitive route with a disallowed (or absent) Origin gets no
  // Access-Control-Allow-Origin at all: browsers refuse to expose the
  // response, and preflight fails. Non-browser callers are unaffected.
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
  const requestedHeaders = String(req.headers['access-control-request-headers'] || '')
    .split(',').map((h) => h.trim().toLowerCase()).filter((h) => CORS_ALLOWED_HEADERS.has(h));
  res.setHeader('Access-Control-Allow-Headers', requestedHeaders.length ? requestedHeaders.join(', ') : 'content-type, authorization');
  // Browser callers of the developer API may read its rate-limit and
  // retry headers cross-origin (they carry counts, never secrets).
  res.setHeader('Access-Control-Expose-Headers', 'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After');
  res.setHeader('Access-Control-Max-Age', '86400');
  // Baseline hardening on every response (audit 2026-12-04): no MIME
  // sniffing, no cross-origin framing of the console/meeting pages, and
  // no referrer leakage of meeting/pairing URLs to third parties.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // CSP enforced with a per-response nonce (2026-12-29, see
  // cspPolicy above): the HTML this request returns is stamped with
  // the same nonce where it is served below.
  const cspNonce = crypto.randomBytes(16).toString('base64');
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isHttps = forwardedProto === 'https' || !!(req.socket && req.socket.encrypted);
  res.setHeader('Content-Security-Policy', cspPolicy(cspNonce, isHttps));
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()');
  // Pentest P5 (2026-12-06): HSTS on HTTPS responses only — the public
  // deployment terminates TLS at its proxy (x-forwarded-proto), while
  // LAN installs serve plain HTTP and must not be pinned to HTTPS.
  // Two years + subdomains, matching the other Brandavox products;
  // no preload token (domain-wide owner decision).
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (pathname === '/' || pathname === '') {
    // The broadcast server is an operations tool: its front door is the
    // application (app.html). The marketing landing page lives at
    // /index.html for the public website and stays reachable here too.
    pathname = '/app.html';
  }

  // Control API (v1) — handled before any file logic.
  if (pathname.startsWith('/api/')) {
    // handleApi is async: an unhandled rejection here would take the
    // process down the same way. Contain it to this request.
    handleApi(req, res, pathname, parsedUrl).catch((err) => {
      captureError(err);
      console.error('[scrinus] handleApi error:', err);
      if (!res.headersSent) {
        try {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'server_error' }));
        } catch (e) { /* socket already gone */ }
      }
    });
    return;
  }

  // Platform Super Admin console: /admin serves the platform owner's page
  // (Godswill only — it signs in with the platform admin account and talks
  // to /api/v1/admin/*). Served like the pair/meeting pages, straight from
  // web/, so it exists on the API server where those routes live.
  if (pathname === '/admin' && req.method === 'GET') {
    // Minimal sign-in shell only (2026-12-29): the full console markup
    // (sections, forms, endpoint map) is fetched from
    // /api/v1/admin/console after a platform-admin sign-in, so
    // unauthenticated visitors learn nothing about its structure.
    fs.readFile(path.join(__dirname, 'web', 'admin-shell.html'), 'utf8', (err, html) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Platform admin console is not available in this installation.');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'Referrer-Policy': 'no-referrer'
      });
      res.end(stampHtmlNonce(html, cspNonce));
    });
    return;
  }

  // Developer documentation: /developers serves the public developer
  // API page (web/developers.html) — the same file the public website
  // publishes, so the docs read identically on both hosts.
  if ((pathname === '/developers' || pathname === '/developers.html') && req.method === 'GET') {
    fs.readFile(path.join(__dirname, 'web', 'developers.html'), 'utf8', (err, html) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Developer documentation is not available in this installation.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
      res.end(stampHtmlNonce(html, cspNonce));
    });
    return;
  }

  // Phone Companion pairing page: /pair/<CODE> serves the phone web app
  // with the pairing code baked in (the phone arrives here by scanning
  // the QR code the console displays).
  const pairMatch = pathname.match(/^\/pair\/([A-Za-z0-9]{4,10})$/);
  if (pairMatch && req.method === 'GET') {
    fs.readFile(path.join(__dirname, 'web', 'phone.html'), 'utf8', (err, html) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Phone Companion page is not available in this installation.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(stampHtmlNonce(html.replaceAll('__PAIR_CODE__', pairMatch[1].toUpperCase()), cspNonce));
    });
    return;
  }

  // ScrinusMeet front door: /meet serves the standalone meeting page —
  // start a meeting or join one by code, without opening the Presenter.
  // Served like the admin/meeting pages, straight from web/. (On the
  // public website the same page is published as /meet.html.)
  if (pathname === '/meet' && req.method === 'GET') {
    fs.readFile(path.join(__dirname, 'web', 'meet.html'), 'utf8', (err, html) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Meet page is not available in this installation.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(stampHtmlNonce(html, cspNonce));
    });
    return;
  }

  // Meetings participant page: /meeting/<CODE> serves the meeting web app
  // with the room code baked in (participants arrive here by scanning the
  // QR code or opening the link the console displays).
  const meetingMatch = pathname.match(/^\/meeting\/([A-Za-z0-9]{4,10})$/);
  if (meetingMatch && req.method === 'GET') {
    fs.readFile(path.join(__dirname, 'web', 'meeting.html'), 'utf8', (err, html) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Meeting page is not available in this installation.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(stampHtmlNonce(html.replaceAll('__MEETING_CODE__', meetingMatch[1].toUpperCase()), cspNonce));
    });
    return;
  }

  // --- Access policy -------------------------------------------------------
  // This server broadcasts the finished app on the church LAN. It must never
  // serve the project's own internals: version-control data, sources, build
  // scripts, server code, docs or config files. (Audit 2026-12-03, S1: the
  // whole project directory — including .git — was previously web-readable.)
  const segments = pathname.split('/').filter(Boolean);
  const baseName = segments.length ? segments[segments.length - 1] : '';
  const DENIED_DIRS = new Set(['src', 'scripts', 'node_modules', 'server', 'desktop', 'web', 'dist', 'load-tests']);
  const DENIED_FILES = new Set([
    'server.js', 'server.ps1', 'start-server.bat',
    'package.json', 'package-lock.json',
    'vercel.json', 'netlify.toml', '.gitignore', 'Dockerfile', 'fly.toml'
  ]);
  const denied = pathname !== '/.well-known/security.txt' && (
    segments.some((s) => s.startsWith('.')) || // .git, .github, .env, any dotfile/dir
    segments.some((s) => DENIED_DIRS.has(s)) ||
    DENIED_FILES.has(baseName) ||
    baseName.endsWith('.md'));
  if (denied) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Access denied');
    return;
  }

  // Prevent directory traversal — separator-aware jail check, so a sibling
  // directory whose name merely starts with this folder's name is not inside.
  const safePath = path.normalize(path.join(ROOT_DIR, pathname));
  if (safePath !== ROOT_DIR && !safePath.startsWith(ROOT_DIR + path.sep)) {
    res.writeHead(403);
    res.end('Access denied');
    return;
  }

  fs.stat(safePath, (err, stats) => {
    let filePath = safePath;
    if (err || !stats.isFile()) {
      // Fallback to index.html for client-side routing — but only for
      // extension-less paths. A missing asset (e.g. .js/.json/.png) is an
      // honest 404, never the app shell in disguise.
      if (path.extname(pathname)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }
      filePath = path.join(ROOT_DIR, 'app.html');
    }

    fs.stat(filePath, (statErr, finalStats) => {
      if (statErr || !finalStats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const fileSize = finalStats.size;

      // Uploaded content (phone companion + meeting chat files) is
      // user-supplied and keeps the uploader's extension, so it is never
      // trusted as active content in this origin: a sandboxed CSP makes
      // the browser treat any HTML/SVG stored there as inert when
      // navigated to, and active types are forced to download instead of
      // rendering (audit 2026-12-04). Inline previews via <img>/<video>
      // subresource loads are unaffected.
      const isUpload = pathname.startsWith('/phone-media/') || pathname.startsWith('/meeting-media/');
      const extraHeaders = {};
      if (isUpload) {
        extraHeaders['Content-Security-Policy'] = 'sandbox';
        extraHeaders['Cache-Control'] = 'no-store';
        if (['.html', '.htm', '.xhtml', '.svg', '.xml', '.js', '.mjs'].includes(ext)) {
          extraHeaders['Content-Disposition'] = 'attachment';
        }
      }

      // HTML pages are stamped with this response's CSP nonce (see
      // stampHtmlNonce). Uploaded HTML is excluded: it keeps the
      // sandbox policy above and is never trusted with a nonce.
      if (ext === '.html' && !isUpload) {
        fs.readFile(filePath, 'utf8', (readErr, html) => {
          if (readErr) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('404 Not Found');
            return;
          }
          const body = stampHtmlNonce(html, cspNonce);
          res.writeHead(200, {
            'Content-Length': Buffer.byteLength(body),
            'Content-Type': contentType,
            'Cache-Control': 'no-cache',
            ...extraHeaders
          });
          if (req.method === 'HEAD') res.end();
          else res.end(body);
        });
        return;
      }

      // Range request handling for video and audio playback
      const range = req.headers.range;
      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        // Suffix ranges ("bytes=-500" = the LAST 500 bytes, sent by some
        // media players) previously produced start=NaN and a bogus 416
        // (audit 2026-12-04).
        let start;
        let end;
        if (!parts[0] && parts[1]) {
          const suffix = parseInt(parts[1], 10);
          if (!Number.isFinite(suffix) || suffix <= 0) {
            res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
            res.end();
            return;
          }
          start = Math.max(0, fileSize - suffix);
          end = fileSize - 1;
        } else {
          start = parseInt(parts[0], 10);
          end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        }
        // Validate the range — a malformed one previously produced negative
        // or NaN chunk sizes and a broken stream.
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= fileSize) {
          res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
          res.end();
          return;
        }
        const clampedEnd = Math.min(end, fileSize - 1);
        const chunksize = clampedEnd - start + 1;
        const fileStream = fs.createReadStream(filePath, { start, end: clampedEnd });
        // A read error after headers are sent (file replaced mid-stream)
        // previously became an unhandled stream error and crashed the
        // process (audit 2026-12-04).
        fileStream.on('error', () => { try { res.destroy(); } catch { /* already gone */ } });

        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${clampedEnd}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': contentType,
          ...extraHeaders
        });
        if (req.method === 'HEAD') {
          fileStream.destroy();
          res.end();
        } else {
          fileStream.pipe(res);
        }
      } else {
        res.writeHead(200, {
          'Content-Length': fileSize,
          'Content-Type': contentType,
          // HTML and the JS entry bundle revalidate on every load: the
          // entry is the version pointer for the whole code-split app, so
          // a cached copy would pin the church to an old release (and old
          // chunk names) after an update. Content-hashed chunks keep the
          // long cache — their names change when their content does.
          'Cache-Control': (ext === '.html' || path.basename(filePath) === 'bundle.js') ? 'no-cache' : 'public, max-age=3600',
          ...extraHeaders
        });

        if (req.method === 'HEAD') {
          res.end();
        } else {
          const fullStream = fs.createReadStream(filePath);
          fullStream.on('error', () => { try { res.destroy(); } catch { /* already gone */ } });
          fullStream.pipe(res);
        }
      }
    });
  });
}

function startServer(port) {
  const server = http.createServer(handleRequest);

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`[SCRINUS Server] Port ${port} is in use, attempting port ${port + 1}...`);
      startServer(port + 1);
    } else {
      console.error('[SCRINUS Server Error]:', err);
    }
  });

  server.listen(port, '0.0.0.0', () => {
    const netAddrs = getNetworkAddresses();
    console.log('================================================================');
    console.log('  SCRINUS — AI Church Presentation & Ministry OS');
    console.log('  Live Production & Broadcast Server Operational');
    console.log('================================================================');
    console.log(`  Local URL:        http://localhost:${port}/`);
    console.log(`  Loopback URL:     http://127.0.0.1:${port}/`);
    netAddrs.forEach((ip) => {
      console.log(`  LAN / Wi-Fi URL:  http://${ip}:${port}/`);
      console.log(`  Mobile Remote:    http://${ip}:${port}/ (Click 'Remote' tab)`);
    });
    console.log('================================================================');
    console.log('  Ready for Sanctuary LED walls, Stage displays, and Remotes.');
    // Meeting relay status, stated once at boot (audit F1): whether a
    // TURN relay is configured in this server's environment. Status
    // only — credentials are never printed.
    console.log(meetingTurnUrls().length
      ? '  ScrinusMeet relay: TURN configured — meetings can relay media on strict networks.'
      : '  ScrinusMeet relay: NOT configured (STUN only) — set TURN_URLS / TURN_USERNAME / TURN_CREDENTIAL to add a relay.');
  });
}

// Accounts initialise in the background: the HTTP server must come up (and
// keep serving meetings/static files) even if the database is slow or down.
initAccounts().catch((err) => {
  console.error('[SCRINUS Accounts] init failed:', err.message);
});

startServer(DEFAULT_PORT);

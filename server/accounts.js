/**
 * SCRINUS Accounts — hosted church accounts, team memberships and cloud sync.
 *
 * Added 2026-12-04 (accounts phase). Everything in this module is OPTIONAL
 * infrastructure: when DATABASE_URL is not set on the server, the accounts
 * API answers every route with 503 { error: 'accounts_not_configured' } and
 * the rest of the server (meetings, phone companion, control API, static
 * hosting) works exactly as before. When DATABASE_URL is set, migrations
 * run idempotently at boot and the routes below go live.
 *
 * Design notes:
 * - The ONLY new server dependency is `pg`, and it is required lazily: a
 *   host that has not installed it yet still boots; the accounts API then
 *   reports 'accounts_dependency_missing' instead of crashing the server.
 * - Passwords use Node's built-in crypto.scrypt (no bcrypt dependency),
 *   stored as `scrypt$N$r$p$<salt b64>$<hash b64>`; verification is
 *   constant-time. Session tokens are 32 random bytes; only their SHA-256
 *   hash is stored, so a database leak does not leak usable tokens.
 * - EVERY account-data query is scoped by a membership row. There is no
 *   code path that reads or writes an account's data without first proving
 *   the caller belongs to that account (requireMembership). The smoke
 *   suite proves cross-account access is refused with 403.
 * - Sync conflict rule: LAST-WRITE-WINS PER STORE. A PUT carries the
 *   client's updatedAt stamp for that store; the server applies it only
 *   when it is >= the stored stamp, and always records its own
 *   server_updated_at. Clients pull rows whose server_updated_at is newer
 *   than their last pull stamp and apply a store only when its updatedAt
 *   is newer than the one they already hold. Simple, deterministic, and
 *   safe for the single-operator-at-a-time reality of a church media desk.
 * - The first platform admin is seeded ONLY from the PLATFORM_ADMIN_EMAIL /
 *   PLATFORM_ADMIN_PASSWORD environment variables, and only when no
 *   platform admin exists yet. The password is never logged. Recovery:
 *   when PLATFORM_ADMIN_FORCE_RESET is also set ("1" / "true"), an existing
 *   platform admin whose email matches PLATFORM_ADMIN_EMAIL instead has
 *   their password reset to PLATFORM_ADMIN_PASSWORD at boot — boot-time
 *   env only; there is deliberately no HTTP reset route.
 */

const crypto = require('crypto');
const { sendMail, mailerConfigured, buildTestEmail } = require('./mailer');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_WINDOW_MS = 5 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 12; // per IP per window, across login+signup

// The stores that sync to the cloud, keyed by the app's db table names.
// MEDIA_ASSETS syncs metadata only (see stripSyncPayload in the client):
// large embedded data URLs stay on the device that captured them.
const SYNC_STORES = new Set([
  'songs',
  'service_items',
  'media_assets',
  'custom_scriptures',
  'settings'
]);

const MEMBER_ROLES = new Set(['owner', 'admin', 'operator', 'viewer']);

let pool = null;
let state = 'disabled'; // 'disabled' | 'starting' | 'ready' | 'error'
let stateError = null;
let adminExists = false;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    const N = 16384, r = 8, p = 1, keylen = 64;
    crypto.scrypt(password, salt, keylen, { N, r, p }, (err, derived) => {
      if (err) return reject(err);
      resolve(`scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${derived.toString('base64')}`);
    });
  });
}

function verifyPassword(password, stored) {
  return new Promise((resolve) => {
    try {
      const parts = String(stored || '').split('$');
      if (parts.length !== 6 || parts[0] !== 'scrypt') return resolve(false);
      const [, N, r, p, saltB64, hashB64] = parts;
      const expected = Buffer.from(hashB64, 'base64');
      crypto.scrypt(password, Buffer.from(saltB64, 'base64'), expected.length,
        { N: Number(N), r: Number(r), p: Number(p) }, (err, derived) => {
          if (err) return resolve(false);
          resolve(crypto.timingSafeEqual(derived, expected));
        });
    } catch (e) {
      resolve(false);
    }
  });
}

function normaliseEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isPlausibleEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

// In-memory auth throttle (per server process — enough to blunt online
// password guessing against a small church SaaS; resets on restart).
const authAttempts = new Map();
function authThrottle(ip) {
  const now = Date.now();
  // Prune dead windows opportunistically: entries were previously kept
  // forever, so the map grew by one entry per distinct IP indefinitely
  // (audit 2026-12-04).
  if (authAttempts.size > 1000) {
    for (const [key, e] of authAttempts) {
      if (now - e.windowStart > AUTH_WINDOW_MS) authAttempts.delete(key);
    }
  }
  const entry = authAttempts.get(ip) || { count: 0, windowStart: now };
  if (now - entry.windowStart > AUTH_WINDOW_MS) {
    entry.count = 0;
    entry.windowStart = now;
  }
  entry.count += 1;
  authAttempts.set(ip, entry);
  return entry.count > AUTH_MAX_ATTEMPTS;
}

function clientIp(req) {
  // Last X-Forwarded-For entry (the proxy-appended hop), never the
  // caller-supplied first entry — see rateLimited in server.js.
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map((v) => v.trim()).filter(Boolean);
  if (fwd.length) return fwd[fwd.length - 1];
  return req.socket?.remoteAddress || 'unknown';
}

// ---------------------------------------------------------------------------
// Migrations + bootstrap
// ---------------------------------------------------------------------------

const MIGRATIONS_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','premium')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  is_platform_admin BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS memberships (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','operator','viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, account_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
CREATE TABLE IF NOT EXISTS account_data (
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  store_key TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  server_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, store_key)
);
-- Pricing plans (2026-12-06): the plan set grew from free|premium to
-- free|standard|pro|pro_lifetime ('premium' rows from before the change
-- stay valid and read as Pro in the app). CREATE TABLE above only runs
-- on a fresh database, so the CHECK is widened idempotently here.
ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_plan_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_plan_check
  CHECK (plan IN ('free','standard','pro','pro_lifetime','premium'));
-- Platform settings: single-row key/value store for platform-level
-- configuration the platform admin sets from the Super Admin console —
-- the bank-transfer payment details shown on the app's Plans & Pricing
-- surface (OPay / Moniepoint / bank) and the AI service integration
-- keys the relays use (values write-only; reads report state only).
-- Values are set by the owner himself; nothing is seeded or hard-coded.
CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Per-church stream destination keys (sweep, 2026-12-06; placement
-- reversed by the owner later the same day): each church's broadcast
-- destination keys live ONLY here, on the server, keyed by the church
-- account. They are managed by the church's OWN owner/admins from the
-- church Admin area — never from the Super Admin console, which holds
-- no per-church key surface at all. No route ever returns a key value
-- to any client: managers read back configured state only, and the
-- church's Studio reads configured state plus ingest URLs.
CREATE TABLE IF NOT EXISTS account_stream_keys (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Account deletion tombstones (Super Admin delete, 2026-12-06): when
-- the platform owner permanently deletes a church account from the
-- Super Admin console, the account and everything under it is removed;
-- this table keeps ONLY the minimal proof that the deletion happened
-- (which account id, its email, when, and which platform admin did
-- it). No church content, member data or payload is retained here.
CREATE TABLE IF NOT EXISTS deleted_accounts (
  account_id UUID PRIMARY KEY,
  email TEXT NOT NULL DEFAULT '',
  deleted_by TEXT NOT NULL DEFAULT '',
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

// The plan ids the platform admin may assign (PATCH /admin/accounts/:id).
// 'premium' is accepted as the legacy alias and stored as 'pro'.
const ASSIGNABLE_PLANS = new Set(['free', 'standard', 'pro', 'pro_lifetime']);
function normaliseAssignedPlan(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'premium') return 'pro';
  return ASSIGNABLE_PLANS.has(value) ? value : null;
}

// Bank-transfer payment details (platform admin configured). The shape
// is fixed; every field is a plain string the owner types himself in
// the Super Admin console. Empty string = not configured.
const PAYMENT_DETAILS_KEY = 'payment_details';
const PAYMENT_METHOD_FIELDS = {
  opay: ['accountNumber', 'accountName'],
  moniepoint: ['accountNumber', 'accountName'],
  bank: ['bankName', 'accountNumber', 'accountName']
};
function emptyPaymentDetails() {
  return {
    opay: { accountNumber: '', accountName: '' },
    moniepoint: { accountNumber: '', accountName: '' },
    bank: { bankName: '', accountNumber: '', accountName: '' }
  };
}
function sanitisePaymentDetails(input) {
  const out = emptyPaymentDetails();
  if (!input || typeof input !== 'object') return out;
  for (const [method, fields] of Object.entries(PAYMENT_METHOD_FIELDS)) {
    const src = input[method] && typeof input[method] === 'object' ? input[method] : {};
    for (const field of fields) {
      out[method][field] = String(src[field] || '').trim().slice(0, 120);
    }
  }
  return out;
}
/** A method is shown to churches only when its number AND name are set. */
function paymentMethodConfigured(details, method) {
  const m = details?.[method];
  if (!m) return false;
  if (method === 'bank' && !String(m.bankName || '').trim()) return false;
  return !!String(m.accountNumber || '').trim() && !!String(m.accountName || '').trim();
}
async function readPaymentDetails() {
  const { rows } = await pool.query('SELECT value FROM platform_settings WHERE key = $1', [PAYMENT_DETAILS_KEY]);
  return sanitisePaymentDetails(rows[0]?.value);
}

// AI service integrations (platform keys, owner directive 2026-12-06):
// ALL integration keys live ONLY here, in the platform settings store,
// set by the platform owner from the Super Admin console. Churches
// never hold a provider key: the app authenticates to the AI relays
// with its church account session and the server supplies the platform
// key upstream. Key VALUES are write-only from the console's point of
// view — no route ever returns them; reads report only whether each
// provider is configured. Keys are never logged.
const AI_INTEGRATIONS_KEY = 'ai_integrations';
const AI_PROVIDERS = ['groq', 'assemblyai', 'gemini', 'ocrspace'];
const AI_PROVIDER_FIELDS = { groq: 'groqApiKey', assemblyai: 'assemblyAiApiKey', gemini: 'geminiApiKey', ocrspace: 'ocrSpaceApiKey' };
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
function emptyAiIntegrations() {
  return { groqApiKey: '', assemblyAiApiKey: '', geminiApiKey: '', ocrSpaceApiKey: '', geminiModel: '' };
}
function sanitiseAiIntegrations(input) {
  const out = emptyAiIntegrations();
  if (!input || typeof input !== 'object') return out;
  for (const field of Object.values(AI_PROVIDER_FIELDS)) {
    out[field] = String(input[field] || '').trim().slice(0, 512);
  }
  // The generation model is platform configuration, not a secret: the
  // platform owner picks it in the Super Admin console; churches never
  // see or choose it. Conservative charset — it lands in an upstream URL.
  const model = String(input.geminiModel || '').trim().slice(0, 80);
  out.geminiModel = /^[a-zA-Z0-9._-]*$/.test(model) ? model : '';
  return out;
}
/** True when the named provider ('groq' | 'assemblyai') has a key stored. */
function aiIntegrationConfigured(integrations, provider) {
  const field = AI_PROVIDER_FIELDS[provider];
  if (!field || !integrations) return false;
  return String(integrations[field] || '').trim().length > 0;
}
async function readAiIntegrations() {
  const { rows } = await pool.query('SELECT value FROM platform_settings WHERE key = $1', [AI_INTEGRATIONS_KEY]);
  return sanitiseAiIntegrations(rows[0]?.value);
}
/**
 * The platform key for one provider, for the server's own relay routes.
 * Returns '' whenever accounts are not ready or no key is configured —
 * callers answer with their honest missing-key response. Never throws,
 * never logs the value.
 */
async function getPlatformAiKey(provider) {
  const field = AI_PROVIDER_FIELDS[provider];
  if (!field || state !== 'ready' || !pool) return '';
  try {
    const integrations = await readAiIntegrations();
    return String(integrations[field] || '').trim();
  } catch (err) {
    console.error('[SCRINUS Accounts] platform AI key read failed:', err.message);
    return '';
  }
}
/** Configured-state map for the AI relays' status route — booleans only. */
async function getAiIntegrationStatus() {
  const status = { groq: false, assemblyai: false, gemini: false, ocrspace: false };
  if (state !== 'ready' || !pool) return status;
  try {
    const integrations = await readAiIntegrations();
    for (const provider of AI_PROVIDERS) status[provider] = aiIntegrationConfigured(integrations, provider);
  } catch (err) {
    console.error('[SCRINUS Accounts] platform AI status read failed:', err.message);
  }
  return status;
}
/** The platform's generation model (console-set; a server default otherwise). */
async function getPlatformAiModel() {
  if (state !== 'ready' || !pool) return DEFAULT_GEMINI_MODEL;
  try {
    const integrations = await readAiIntegrations();
    return integrations.geminiModel || DEFAULT_GEMINI_MODEL;
  } catch (err) {
    return DEFAULT_GEMINI_MODEL;
  }
}

// Meeting relay configuration (sweep, 2026-12-06): the TURN relay the
// meetings ICE config serves is platform configuration. The server's
// TURN_* environment, when set, stays authoritative (the live Metered
// Open Relay deployment is env-configured and must not change); the
// console record below is the fallback the platform owner manages from
// the Super Admin console. Values are write-only from every client's
// point of view — the ICE config endpoint is the one designed channel
// that delivers them to meeting participants (WebRTC needs them
// client-side; that is the protocol, same as the env path today).
const MEETING_RELAY_KEY = 'meeting_relay';
function emptyMeetingRelay() {
  return { turnUrls: '', turnUsername: '', turnCredential: '' };
}
function sanitiseMeetingRelay(input) {
  const out = emptyMeetingRelay();
  if (!input || typeof input !== 'object') return out;
  out.turnUrls = String(input.turnUrls || '').trim().slice(0, 1000);
  out.turnUsername = String(input.turnUsername || '').trim().slice(0, 200);
  out.turnCredential = String(input.turnCredential || '').trim().slice(0, 512);
  return out;
}
async function readMeetingRelay() {
  const { rows } = await pool.query('SELECT value FROM platform_settings WHERE key = $1', [MEETING_RELAY_KEY]);
  return sanitiseMeetingRelay(rows[0]?.value);
}
/** The console-managed relay record, for server.js's ICE config. Never throws. */
async function getPlatformMeetingRelay() {
  if (state !== 'ready' || !pool) return emptyMeetingRelay();
  try {
    return await readMeetingRelay();
  } catch (err) {
    console.error('[SCRINUS Accounts] meeting relay read failed:', err.message);
    return emptyMeetingRelay();
  }
}
function meetingRelayConfigured(relay) {
  return !!String(relay?.turnUrls || '').trim();
}

// Control API access key (sweep, 2026-12-06): the HTTP Control API key
// is platform configuration too. The server's SCRINUS_CONTROL_KEY
// environment, when set, stays authoritative; otherwise the key the
// platform owner sets in the Super Admin console applies. The value is
// cached in memory (loaded at boot, refreshed on every console write)
// so the server's per-request gate stays synchronous. No route returns
// the value; churches never hold it — the app console authenticates to
// the console channel with its church account session instead.
const CONTROL_ACCESS_KEY = 'control_access';
let platformControlKeyCache = '';
function sanitiseControlAccess(input) {
  return { controlKey: String((input && input.controlKey) || '').trim().slice(0, 512) };
}
async function readControlAccess() {
  const { rows } = await pool.query('SELECT value FROM platform_settings WHERE key = $1', [CONTROL_ACCESS_KEY]);
  return sanitiseControlAccess(rows[0]?.value);
}
/** The console-set control key ('' when none). Synchronous — cache only. */
function getPlatformControlKey() {
  return platformControlKeyCache || '';
}
async function refreshPlatformControlKey() {
  if (state !== 'ready' || !pool) { platformControlKeyCache = ''; return; }
  try {
    const access = await readControlAccess();
    platformControlKeyCache = access.controlKey || '';
  } catch (err) {
    console.error('[SCRINUS Accounts] control access read failed:', err.message);
  }
}

// Server-to-server key transfer to Strasend (owner-approved
// 2026-12-08): the owner's Groq and OCR.Space platform keys already
// live here (AI integrations above). Strasend needs the same two keys,
// and the owner refused any reveal/copy surface — so the ONLY way a
// value leaves this store is this dedicated transfer channel: a
// write-only transfer key the platform owner sets in the Super Admin
// console, presented by Strasend's server in a header over TLS, for an
// allowlist of exactly two providers. The release route answers the
// authenticated server caller and nothing else; no console route, log
// line or audit entry ever carries a value — the audit records only
// when a transfer was attempted, which providers moved, and the
// outcome. The transfer key follows the control-key discipline:
// console-stored, cached in memory, never pre-filled, never shown
// back, state reads report configured state only.
const KEY_TRANSFER_KEY = 'key_transfer';
const KEY_TRANSFER_AUDIT_KEY = 'key_transfer_audit';
const KEY_TRANSFER_PROVIDERS = ['groq', 'ocrspace'];
const KEY_TRANSFER_OUTCOMES = ['success', 'partial', 'auth_failed', 'refused'];
let platformTransferKeyCache = '';
function sanitiseKeyTransfer(input) {
  return { transferKey: String((input && input.transferKey) || '').trim().slice(0, 512) };
}
async function readKeyTransfer() {
  const { rows } = await pool.query('SELECT value FROM platform_settings WHERE key = $1', [KEY_TRANSFER_KEY]);
  return sanitiseKeyTransfer(rows[0]?.value);
}
/** The console-set transfer key ('' when none). Synchronous — cache only. */
function getPlatformTransferKey() {
  return platformTransferKeyCache || '';
}
async function refreshPlatformTransferKey() {
  if (state !== 'ready' || !pool) { platformTransferKeyCache = ''; return; }
  try {
    const transfer = await readKeyTransfer();
    platformTransferKeyCache = transfer.transferKey || '';
  } catch (err) {
    console.error('[SCRINUS Accounts] key transfer read failed:', err.message);
  }
}
function sanitiseKeyTransferAudit(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') continue;
    const keys = Array.isArray(entry.keys)
      ? entry.keys.map((k) => String(k || '')).filter((k) => KEY_TRANSFER_PROVIDERS.includes(k)).slice(0, 2)
      : [];
    out.push({
      at: String(entry.at || '').slice(0, 40),
      keys,
      outcome: KEY_TRANSFER_OUTCOMES.includes(entry.outcome) ? entry.outcome : 'refused'
    });
  }
  return out.slice(-50);
}
async function readKeyTransferAudit() {
  const { rows } = await pool.query('SELECT value FROM platform_settings WHERE key = $1', [KEY_TRANSFER_AUDIT_KEY]);
  return sanitiseKeyTransferAudit(rows[0]?.value);
}
/** Append one audit event (timestamp, provider names, outcome — never
 *  a value). Best-effort: an audit write failure never breaks or
 *  blocks a transfer decision the caller already made. */
async function appendKeyTransferAudit(entry) {
  try {
    const audit = await readKeyTransferAudit();
    audit.push({
      at: new Date().toISOString(),
      keys: Array.isArray(entry.keys) ? entry.keys.filter((k) => KEY_TRANSFER_PROVIDERS.includes(k)) : [],
      outcome: KEY_TRANSFER_OUTCOMES.includes(entry.outcome) ? entry.outcome : 'refused'
    });
    await pool.query(
      `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [KEY_TRANSFER_AUDIT_KEY, JSON.stringify(audit.slice(-50))]
    );
  } catch (err) {
    console.error('[SCRINUS Accounts] key transfer audit write failed:', err.message);
  }
}
/** Timing-safe string comparison for the transfer credential. */
function transferKeyEqual(a, b) {
  const ba = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  return ba.length > 0 && ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
// Dedicated throttle for the release route (separate from the auth
// throttle so Strasend's imports never eat the login budget): a
// legitimate importer calls rarely; anything chatty is refused.
const transferAttempts = new Map();
function transferThrottle(ip) {
  const now = Date.now();
  const entry = transferAttempts.get(ip) || { count: 0, windowStart: now };
  if (now - entry.windowStart > AUTH_WINDOW_MS) {
    entry.count = 0;
    entry.windowStart = now;
  }
  entry.count += 1;
  transferAttempts.set(ip, entry);
  return entry.count > 30;
}

// Per-church stream destination keys (sweep, 2026-12-06; placement
// reversed by the owner later the same day). The shape is a fixed
// whitelist of destination ids, each { key, rtmp }: the key is the
// church's secret for that destination; the rtmp is the ingest URL
// (public for the built-in destinations, church-specific for the custom
// one). Keys are write-only from every client: the church's own
// owner/admins set them from the church Admin area and read back
// configured state only; the church's Studio reads back configured
// state plus the ingest URLs — never a key, including its own. The
// platform owner has NO route to these keys: there is deliberately no
// platform override.
const STREAM_DESTINATION_IDS = ['youtube', 'facebook', 'tiktok', 'instagram', 'x_twitter', 'twitch', 'church_online', 'custom_rtmp'];
function emptyStreamDestinations() {
  const out = {};
  for (const id of STREAM_DESTINATION_IDS) out[id] = { key: '', rtmp: '' };
  return out;
}
function sanitiseStreamDestinations(input) {
  const out = emptyStreamDestinations();
  if (!input || typeof input !== 'object') return out;
  for (const id of STREAM_DESTINATION_IDS) {
    const src = input[id] && typeof input[id] === 'object' ? input[id] : {};
    out[id].key = String(src.key || '').trim().slice(0, 512);
    out[id].rtmp = String(src.rtmp || '').trim().slice(0, 300);
  }
  return out;
}
async function readStreamKeys(accountId) {
  const { rows } = await pool.query('SELECT value FROM account_stream_keys WHERE account_id = $1', [accountId]);
  return sanitiseStreamDestinations(rows[0]?.value);
}
async function writeStreamKeys(accountId, destinations) {
  await pool.query(
    `INSERT INTO account_stream_keys (account_id, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (account_id) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [accountId, JSON.stringify(sanitiseStreamDestinations(destinations))]
  );
}
/** Configured-state map (booleans only) for one church's destinations. */
function streamKeysState(destinations) {
  const out = {};
  for (const id of STREAM_DESTINATION_IDS) {
    out[id] = {
      configured: !!String(destinations?.[id]?.key || '').trim(),
      rtmpSet: !!String(destinations?.[id]?.rtmp || '').trim()
    };
  }
  return out;
}
/** The church-facing view: configured state + ingest URLs, never keys. */
function streamDestinationsForChurch(destinations) {
  const out = {};
  for (const id of STREAM_DESTINATION_IDS) {
    out[id] = {
      configured: !!String(destinations?.[id]?.key || '').trim(),
      rtmp: String(destinations?.[id]?.rtmp || '')
    };
  }
  return out;
}

async function refreshAdminExists() {
  const { rows } = await pool.query('SELECT 1 FROM users WHERE is_platform_admin = true LIMIT 1');
  adminExists = rows.length > 0;
}

function isForceResetRequested() {
  const v = String(process.env.PLATFORM_ADMIN_FORCE_RESET || '').trim().toLowerCase();
  return v === '1' || v === 'true';
}

async function bootstrapPlatformAdmin() {
  await refreshAdminExists();
  const email = normaliseEmail(process.env.PLATFORM_ADMIN_EMAIL);
  const password = process.env.PLATFORM_ADMIN_PASSWORD || '';
  // Owner-approved recovery (2026-12-06): with PLATFORM_ADMIN_FORCE_RESET
  // set, an EXISTING platform admin whose email matches the env email has
  // their password reset to the env password at boot — the seeding below
  // otherwise never touches an existing admin, so a lost seeded password
  // would lock the platform owner out permanently. The reset applies only
  // to the row that matches BOTH the email AND is_platform_admin; when no
  // such row exists the normal seeding below runs unchanged. Boot-time env
  // only — no HTTP route. The password and its hash are never logged.
  if (isForceResetRequested() && email && password) {
    if (!isPlausibleEmail(email) || password.length < 10) {
      console.warn('[SCRINUS Accounts] PLATFORM_ADMIN_FORCE_RESET is set but the PLATFORM_ADMIN_* envs are unusable (email format / password < 10 chars); forced reset NOT applied.');
    } else {
      const admin = await pool.query(
        'SELECT id FROM users WHERE email = $1 AND is_platform_admin = true',
        [email]
      );
      if (admin.rows.length) {
        const passwordHash = await hashPassword(password);
        await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, admin.rows[0].id]);
        adminExists = true;
        console.log(`[SCRINUS Accounts] Forced platform-admin password reset applied from environment for ${email}.`);
        return;
      }
      // No matching platform admin — fall through to the normal seeding.
    }
  }
  if (adminExists) return;
  if (!email || !password) return; // bootstrap pending — the owner sets envs
  if (!isPlausibleEmail(email) || password.length < 10) {
    console.warn('[SCRINUS Accounts] PLATFORM_ADMIN_* envs are set but unusable (email format / password < 10 chars); platform admin NOT seeded.');
    return;
  }
  const passwordHash = await hashPassword(password);
  // If a normal user already owns that email, promote them; else create.
  const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length) {
    await pool.query('UPDATE users SET is_platform_admin = true WHERE id = $1', [existing.rows[0].id]);
  } else {
    await pool.query(
      'INSERT INTO users (id, email, password_hash, name, is_platform_admin) VALUES ($1,$2,$3,$4,true)',
      [crypto.randomUUID(), email, passwordHash, 'Platform Admin']
    );
  }
  adminExists = true;
  console.log('[SCRINUS Accounts] Platform admin seeded from environment.');
}

async function initAccounts() {
  if (!process.env.DATABASE_URL) {
    state = 'disabled';
    return;
  }
  let pg;
  try {
    pg = require('pg');
  } catch (e) {
    state = 'error';
    stateError = 'accounts_dependency_missing';
    console.warn('[SCRINUS Accounts] DATABASE_URL is set but the `pg` package is not installed — accounts API disabled. Run `npm install` on the server.');
    return;
  }
  state = 'starting';
  try {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: /neon\.tech|sslmode=require/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : undefined,
      max: 5
    });
    await pool.query(MIGRATIONS_SQL);
    await bootstrapPlatformAdmin();
    state = 'ready';
    await refreshPlatformControlKey();
    await refreshPlatformTransferKey();
    console.log('[SCRINUS Accounts] Accounts API ready (database connected, migrations applied).');
  } catch (err) {
    state = 'error';
    stateError = 'accounts_database_error';
    console.error('[SCRINUS Accounts] Failed to initialise the accounts database:', err.message);
  }
}

function accountsStatus() {
  if (state === 'disabled') return { configured: false, adminBootstrap: 'disabled' };
  if (state === 'error') return { configured: false, adminBootstrap: 'disabled', error: stateError };
  if (state !== 'ready') return { configured: false, adminBootstrap: 'pending', starting: true };
  return { configured: true, adminBootstrap: adminExists ? 'ready' : 'pending' };
}

// ---------------------------------------------------------------------------
// Session + membership guards
// ---------------------------------------------------------------------------

async function authenticate(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const tokenHash = sha256Hex(match[1].trim());
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name, u.is_platform_admin
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash]
  );
  return rows[0] || null;
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  // Sweep expired sessions opportunistically: they were never deleted, so
  // the table (and every token lookup's index) grew forever. Expired rows
  // can never authenticate — authenticate() already filters on expiry
  // (audit 2026-12-04).
  await pool.query('DELETE FROM sessions WHERE expires_at <= now()');
  await pool.query(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)',
    [sha256Hex(token), userId, expiresAt]
  );
  return { token, expiresAt: expiresAt.toISOString() };
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

async function getMembership(userId, accountId) {
  // A malformed id can never be one of the user's accounts — treat it as
  // "no membership" (callers answer 403) instead of letting Postgres
  // reject the UUID cast, which would surface as a 500.
  if (!accountId || !UUID_RE.test(accountId)) return null;
  const { rows } = await pool.query(
    'SELECT role FROM memberships WHERE user_id = $1 AND account_id = $2',
    [userId, accountId]
  );
  return rows[0] || null;
}

async function getAccount(accountId) {
  if (!accountId || !UUID_RE.test(accountId)) return null;
  const { rows } = await pool.query(
    'SELECT id, name, email, plan, status, created_at FROM accounts WHERE id = $1',
    [accountId]
  );
  return rows[0] || null;
}

// Plan ranks, mirroring src/core/plans.js (free 0, standard 1, pro 2;
// 'premium' is the pre-2026-12-06 name of the Pro tier).
const PLAN_RANKS = { free: 0, standard: 1, pro: 2, pro_lifetime: 2, premium: 2 };

/**
 * The caller's effective plan rank: the highest rank across the accounts
 * they belong to that are ACTIVE (a suspended church confers nothing).
 * Used by the server-side plan gate on the AI relays (pentest P1,
 * 2026-12-06): until now the plan gates were client-side only, so any
 * signed-in church — Free included — could spend the platform's AI keys.
 * Platform admins are handled by the caller (they count as Pro).
 */
async function getCallerMaxPlanRank(userId) {
  if (state !== 'ready' || !pool) return 0;
  const { rows } = await pool.query(
    `SELECT a.plan
       FROM memberships m JOIN accounts a ON a.id = m.account_id
      WHERE m.user_id = $1 AND a.status = 'active'`,
    [userId]
  );
  let rank = 0;
  for (const r of rows) rank = Math.max(rank, PLAN_RANKS[r.plan] ?? 0);
  return rank;
}

async function mePayload(user) {
  const { rows } = await pool.query(
    `SELECT a.id, a.name, a.email, a.plan, a.status, a.created_at, m.role
       FROM memberships m JOIN accounts a ON a.id = m.account_id
      WHERE m.user_id = $1 ORDER BY a.created_at ASC`,
    [user.id]
  );
  return {
    ok: true,
    user: { id: user.id, email: user.email, name: user.name, isPlatformAdmin: !!user.is_platform_admin },
    memberships: rows.map((r) => ({
      role: r.role,
      account: { id: r.id, name: r.name, email: r.email, plan: r.plan, status: r.status, createdAt: r.created_at }
    }))
  };
}

// ---------------------------------------------------------------------------
// Route handler. Called from server.js handleApi for any /api/v1/accounts/*,
// /api/v1/admin/* path. `json` and `readBody` are the server's own helpers so
// response formatting and body limits stay identical to the other routes.
// Returns true when the route was handled.
// ---------------------------------------------------------------------------

async function handleAccountsApi(req, res, pathname, parsedUrl, { json, readBody, readBodyLarge }) {
  const isAccounts = pathname.startsWith('/api/v1/accounts');
  const isAdmin = pathname.startsWith('/api/v1/admin');
  if (!isAccounts && !isAdmin) return false;

  // Status is always answerable, configured or not — but unauthenticated
  // callers get only the minimal shape the sign-in flow actually reads
  // (`configured`). The full detail (adminBootstrap / admin existence,
  // starting state) is admin detail, served by /api/v1/admin/status in
  // server.js behind the control key / a platform-admin session
  // (audit E5, 2026-12-06).
  if (req.method === 'GET' && pathname === '/api/v1/accounts/status') {
    json(res, 200, { ok: true, service: 'scrinus', configured: accountsStatus().configured });
    return true;
  }

  // Bank-transfer details for the Plans & Pricing surface: PUBLIC by
  // design (churches must see where to send payment), and answerable
  // even when accounts are not configured — the surface then honestly
  // falls back to "transfer details available on request". Only
  // methods the platform admin has fully configured are exposed.
  if (req.method === 'GET' && pathname === '/api/v1/accounts/payment-details') {
    if (state !== 'ready') {
      json(res, 200, { ok: true, configured: false, methods: [] });
      return true;
    }
    try {
      const details = await readPaymentDetails();
      const methods = Object.keys(PAYMENT_METHOD_FIELDS)
        .filter((method) => paymentMethodConfigured(details, method))
        .map((method) => ({ method, ...details[method] }));
      json(res, 200, { ok: true, configured: methods.length > 0, methods });
    } catch (err) {
      console.error('[SCRINUS Accounts] payment-details read failed:', err.message);
      json(res, 200, { ok: true, configured: false, methods: [] });
    }
    return true;
  }

  if (state !== 'ready') {
    json(res, 503, {
      ok: false,
      error: state === 'error' ? stateError : 'accounts_not_configured',
      message: 'Hosted accounts are not configured on this server yet.'
    });
    return true;
  }

  try {
    // ---- Public auth routes -------------------------------------------------
    if (req.method === 'POST' && pathname === '/api/v1/accounts/signup') {
      if (authThrottle(clientIp(req))) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const body = await readBody(req);
      const churchName = String(body.churchName || '').trim();
      const name = String(body.name || '').trim();
      const email = normaliseEmail(body.email);
      const password = String(body.password || '');
      if (churchName.length < 2 || churchName.length > 120) return json(res, 400, { ok: false, error: 'church_name_required' }), true;
      if (name.length < 2 || name.length > 120) return json(res, 400, { ok: false, error: 'name_required' }), true;
      if (!isPlausibleEmail(email)) return json(res, 400, { ok: false, error: 'invalid_email' }), true;
      if (password.length < 8) return json(res, 400, { ok: false, error: 'password_too_short', message: 'Use at least 8 characters.' }), true;

      const taken = await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
      if (taken.rows.length) return json(res, 409, { ok: false, error: 'email_already_registered' }), true;

      const passwordHash = await hashPassword(password);
      const accountId = crypto.randomUUID();
      const userId = crypto.randomUUID();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          'INSERT INTO accounts (id, name, email) VALUES ($1,$2,$3)',
          [accountId, churchName, email]
        );
        await client.query(
          'INSERT INTO users (id, email, password_hash, name) VALUES ($1,$2,$3,$4)',
          [userId, email, passwordHash, name]
        );
        await client.query(
          "INSERT INTO memberships (user_id, account_id, role) VALUES ($1,$2,'owner')",
          [userId, accountId]
        );
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
      const session = await createSession(userId);
      const user = { id: userId, email, name, is_platform_admin: false };
      return json(res, 201, { ...(await mePayload(user)), session }), true;
    }

    if (req.method === 'POST' && pathname === '/api/v1/accounts/login') {
      if (authThrottle(clientIp(req))) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const body = await readBody(req);
      const email = normaliseEmail(body.email);
      const password = String(body.password || '');
      const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
      const user = rows[0];
      // Always run a verify (against a dummy hash when the email is unknown)
      // so the response time does not reveal which emails exist.
      const ok = await verifyPassword(password, user ? user.password_hash : 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==');
      if (!user || !ok) return json(res, 401, { ok: false, error: 'invalid_credentials' }), true;
      const session = await createSession(user.id);
      return json(res, 200, { ...(await mePayload(user)), session }), true;
    }

    // ---- Server-to-server key transfer release (Strasend) ----------------
    // Authenticated by the dedicated transfer key alone — the calling
    // server holds no platform session. This route is the single
    // designed exit for the allowlisted platform keys; it runs before
    // the session gate below on purpose and refuses everything else.
    if (req.method === 'POST' && pathname === '/api/v1/admin/key-transfer/release') {
      if (transferThrottle(clientIp(req))) {
        return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      }
      const storedTransferKey = getPlatformTransferKey();
      const providedTransferKey = String(req.headers['x-scrinus-transfer-key'] || '');
      if (!storedTransferKey || !transferKeyEqual(providedTransferKey, storedTransferKey)) {
        await appendKeyTransferAudit({ keys: [], outcome: 'auth_failed' });
        return json(res, 401, { ok: false, error: 'transfer_key_required' }), true;
      }
      const body = await readBody(req);
      const requested = Array.isArray(body.keys) ? body.keys.map((k) => String(k || '')) : [];
      if (!requested.length || requested.some((k) => !KEY_TRANSFER_PROVIDERS.includes(k))) {
        await appendKeyTransferAudit({ keys: requested, outcome: 'refused' });
        return json(res, 400, { ok: false, error: 'keys_not_allowlisted' }), true;
      }
      const keys = {};
      const missing = [];
      for (const provider of requested) {
        const value = await getPlatformAiKey(provider);
        if (value) keys[provider] = value;
        else missing.push(provider);
      }
      await appendKeyTransferAudit({
        keys: Object.keys(keys),
        outcome: missing.length ? 'partial' : 'success'
      });
      return json(res, 200, { ok: true, keys, missing }), true;
    }

    // ---- Everything below needs a session ----------------------------------
    const user = await authenticate(req);
    if (!user) return json(res, 401, { ok: false, error: 'authentication_required' }), true;

    if (req.method === 'POST' && pathname === '/api/v1/accounts/logout') {
      const header = req.headers.authorization || '';
      const token = (header.match(/^Bearer\s+(.+)$/i) || [])[1];
      if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [sha256Hex(token.trim())]);
      return json(res, 200, { ok: true }), true;
    }

    if (req.method === 'GET' && pathname === '/api/v1/accounts/me') {
      return json(res, 200, await mePayload(user)), true;
    }

    if (req.method === 'POST' && pathname === '/api/v1/accounts/switch') {
      const body = await readBody(req);
      const membership = await getMembership(user.id, body.accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      const account = await getAccount(body.accountId);
      return json(res, 200, { ok: true, account: { id: account.id, name: account.name, email: account.email, plan: account.plan, status: account.status }, role: membership.role }), true;
    }

    // ---- Team management (church owner/admin only) --------------------------
    if (pathname === '/api/v1/accounts/team') {
      // Read the body at most once (the stream cannot be re-read); GET
      // carries the account id in the query string instead.
      const teamBody = req.method === 'POST' ? await readBody(req) : {};
      const accountId = req.method === 'GET'
        ? parsedUrl.searchParams.get('accountId')
        : teamBody.accountId;
      const membership = await getMembership(user.id, accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      const account = await getAccount(accountId);

      if (req.method === 'GET') {
        const { rows } = await pool.query(
          `SELECT u.id, u.email, u.name, m.role, m.created_at
             FROM memberships m JOIN users u ON u.id = m.user_id
            WHERE m.account_id = $1 ORDER BY m.created_at ASC`,
          [accountId]
        );
        return json(res, 200, { ok: true, account: { id: account.id, name: account.name, plan: account.plan, status: account.status }, members: rows.map((r) => ({ id: r.id, email: r.email, name: r.name, role: r.role, joinedAt: r.created_at })) }), true;
      }

      // Writes require owner/admin and an active account.
      if (!['owner', 'admin'].includes(membership.role)) {
        return json(res, 403, { ok: false, error: 'admin_required', message: 'Only the church owner or an admin can manage the team.' }), true;
      }
      if (account.status !== 'active') return json(res, 403, { ok: false, error: 'account_suspended' }), true;

      if (req.method === 'POST') {
        const body = teamBody;
        const memberEmail = normaliseEmail(body.email);
        const memberName = String(body.name || '').trim();
        const memberPassword = String(body.password || '');
        const memberRole = String(body.role || 'operator');
        if (!isPlausibleEmail(memberEmail)) return json(res, 400, { ok: false, error: 'invalid_email' }), true;
        if (memberName.length < 2 || memberName.length > 120) return json(res, 400, { ok: false, error: 'name_required' }), true;
        if (memberPassword.length < 8) return json(res, 400, { ok: false, error: 'password_too_short' }), true;
        if (!MEMBER_ROLES.has(memberRole) || memberRole === 'owner') {
          return json(res, 400, { ok: false, error: 'invalid_role', message: 'New members can be admin, operator or viewer. The owner role belongs to the account creator.' }), true;
        }
        let member = (await pool.query('SELECT * FROM users WHERE email = $1', [memberEmail])).rows[0];
        if (member) {
          const existing = await getMembership(member.id, accountId);
          if (existing) return json(res, 409, { ok: false, error: 'already_a_member' }), true;
          // An existing SCRINUS user is added with THEIR password — the one
          // supplied here is ignored rather than resetting their account.
          await pool.query('INSERT INTO memberships (user_id, account_id, role) VALUES ($1,$2,$3)', [member.id, accountId, memberRole]);
        } else {
          const passwordHash = await hashPassword(memberPassword);
          member = { id: crypto.randomUUID(), email: memberEmail, name: memberName };
          // One transaction, like signup: the two inserts previously ran
          // separately, so a failed membership insert left an orphan user
          // with a password the admin chose but no workspace access
          // (audit 2026-12-04).
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            await client.query('INSERT INTO users (id, email, password_hash, name) VALUES ($1,$2,$3,$4)', [member.id, memberEmail, passwordHash, memberName]);
            await client.query('INSERT INTO memberships (user_id, account_id, role) VALUES ($1,$2,$3)', [member.id, accountId, memberRole]);
            await client.query('COMMIT');
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          } finally {
            client.release();
          }
        }
        return json(res, 201, { ok: true, member: { id: member.id, email: memberEmail, name: memberName, role: memberRole } }), true;
      }
      return json(res, 405, { ok: false, error: 'method_not_allowed' }), true;
    }

    const teamMemberMatch = pathname.match(/^\/api\/v1\/accounts\/team\/([0-9a-fA-F-]{36})$/);
    if (teamMemberMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
      const body = req.method === 'PATCH' ? await readBody(req) : {};
      const accountId = req.method === 'PATCH' ? body.accountId : parsedUrl.searchParams.get('accountId');
      const membership = await getMembership(user.id, accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      if (!['owner', 'admin'].includes(membership.role)) return json(res, 403, { ok: false, error: 'admin_required' }), true;
      const targetId = teamMemberMatch[1];
      const target = await getMembership(targetId, accountId);
      if (!target) return json(res, 404, { ok: false, error: 'member_not_found' }), true;
      if (target.role === 'owner') return json(res, 403, { ok: false, error: 'owner_immutable', message: 'The account owner cannot be removed or re-roled.' }), true;
      if (req.method === 'DELETE') {
        await pool.query('DELETE FROM memberships WHERE user_id = $1 AND account_id = $2', [targetId, accountId]);
        return json(res, 200, { ok: true }), true;
      }
      const role = String(body.role || '');
      if (!MEMBER_ROLES.has(role) || role === 'owner') return json(res, 400, { ok: false, error: 'invalid_role' }), true;
      await pool.query('UPDATE memberships SET role = $1 WHERE user_id = $2 AND account_id = $3', [role, targetId, accountId]);
      return json(res, 200, { ok: true }), true;
    }

    // ---- Cloud sync ----------------------------------------------------------
    if (req.method === 'GET' && pathname === '/api/v1/accounts/sync') {
      const accountId = parsedUrl.searchParams.get('accountId');
      const membership = await getMembership(user.id, accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      const sinceRaw = parsedUrl.searchParams.get('since');
      const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw) : new Date(0);
      const { rows } = await pool.query(
        `SELECT store_key, payload, updated_at, server_updated_at
           FROM account_data
          WHERE account_id = $1 AND server_updated_at > $2
          ORDER BY server_updated_at ASC`,
        [accountId, since]
      );
      return json(res, 200, {
        ok: true,
        serverTime: new Date().toISOString(),
        stores: rows.map((r) => ({
          storeKey: r.store_key,
          payload: r.payload,
          updatedAt: r.updated_at,
          serverUpdatedAt: r.server_updated_at
        }))
      }), true;
    }

    if (req.method === 'PUT' && pathname === '/api/v1/accounts/sync') {
      const body = await readBodyLarge(req, 10_000_000);
      const accountId = body.accountId;
      const membership = await getMembership(user.id, accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      const account = await getAccount(accountId);
      if (account.status !== 'active') return json(res, 403, { ok: false, error: 'account_suspended' }), true;
      if (membership.role === 'viewer') return json(res, 403, { ok: false, error: 'read_only_role' }), true;
      const storeKey = String(body.storeKey || '');
      if (!SYNC_STORES.has(storeKey)) return json(res, 400, { ok: false, error: 'unknown_store', message: `Store "${storeKey}" does not sync.` }), true;
      const incoming = body.updatedAt && !Number.isNaN(Date.parse(body.updatedAt)) ? new Date(body.updatedAt) : new Date();
      // Last-write-wins per store: apply only when the incoming stamp is at
      // least as new as the stored one; always report the winning state.
      const { rows } = await pool.query(
        `INSERT INTO account_data (account_id, store_key, payload, updated_at, server_updated_at)
         VALUES ($1, $2, $3::jsonb, $4, now())
         ON CONFLICT (account_id, store_key) DO UPDATE
           SET payload = EXCLUDED.payload,
               updated_at = EXCLUDED.updated_at,
               server_updated_at = now()
           WHERE EXCLUDED.updated_at >= account_data.updated_at
         RETURNING payload, updated_at, server_updated_at`,
        [accountId, storeKey, JSON.stringify(body.payload ?? []), incoming]
      );
      if (rows.length) {
        return json(res, 200, { ok: true, applied: true, storeKey, updatedAt: rows[0].updated_at, serverUpdatedAt: rows[0].server_updated_at }), true;
      }
      const current = (await pool.query(
        'SELECT updated_at, server_updated_at FROM account_data WHERE account_id = $1 AND store_key = $2',
        [accountId, storeKey]
      )).rows[0];
      return json(res, 200, { ok: true, applied: false, reason: 'a_newer_copy_exists', storeKey, updatedAt: current?.updated_at, serverUpdatedAt: current?.server_updated_at }), true;
    }

    // ---- Stream destinations (church-facing, sweep 2026-12-06) --------------
    // The signed-in church reads back its OWN destinations as configured
    // state + ingest URLs. Key values never leave the server — not even
    // to the church they belong to: the church's own owner/admins manage
    // the keys (below), and the Studio only needs to know which
    // destinations are ready.
    if (req.method === 'GET' && pathname === '/api/v1/accounts/stream-destinations') {
      const accountId = parsedUrl.searchParams.get('accountId');
      const membership = await getMembership(user.id, accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      const destinations = await readStreamKeys(accountId);
      return json(res, 200, { ok: true, destinations: streamDestinationsForChurch(destinations) }), true;
    }

    // ---- Stream keys (church owner/admin, owner reversal 2026-12-06) --------
    // Stream-key management lives with the church itself: a church's
    // owner/admins manage ONLY their own church's destinations from the
    // church Admin area. Authorisation is the caller's own membership —
    // there is no platform-admin path here (the Super Admin console
    // surface was removed on the owner's word; a platform session that
    // is not a member of the church is refused like any stranger).
    // Reads report configured state only — never a key value, never a
    // saved ingest URL (the manager re-types to change one). On write,
    // a non-empty key replaces that destination's key, an empty one
    // leaves it unchanged, an ingest URL present in the body is the
    // full new value, and `clear: [ids]` removes key + ingest URL.
    if (pathname === '/api/v1/accounts/stream-keys' && (req.method === 'GET' || req.method === 'PATCH')) {
      const streamBody = req.method === 'PATCH' ? await readBody(req) : {};
      const accountId = req.method === 'GET'
        ? parsedUrl.searchParams.get('accountId')
        : streamBody.accountId;
      const membership = await getMembership(user.id, accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      if (!['owner', 'admin'].includes(membership.role)) {
        return json(res, 403, { ok: false, error: 'admin_required', message: 'Only the church owner or an admin can manage stream keys.' }), true;
      }
      if (req.method === 'GET') {
        const destinations = await readStreamKeys(accountId);
        return json(res, 200, { ok: true, accountId, destinations: streamKeysState(destinations) }), true;
      }
      const account = await getAccount(accountId);
      if (account && account.status !== 'active') return json(res, 403, { ok: false, error: 'account_suspended' }), true;
      const next = await readStreamKeys(accountId);
      const incoming = streamBody.destinations && typeof streamBody.destinations === 'object' ? streamBody.destinations : {};
      for (const id of STREAM_DESTINATION_IDS) {
        const src = incoming[id];
        if (!src || typeof src !== 'object') continue;
        // Ingest URLs are plain configuration (full-state write);
        // keys follow the key rule: non-empty replaces, empty keeps.
        if (typeof src.rtmp === 'string') next[id].rtmp = src.rtmp.trim().slice(0, 300);
        if (typeof src.key === 'string' && src.key.trim()) next[id].key = src.key.trim().slice(0, 512);
      }
      const clear = Array.isArray(streamBody.clear) ? streamBody.clear : [];
      for (const id of clear) {
        if (STREAM_DESTINATION_IDS.includes(id)) next[id] = { key: '', rtmp: '' };
      }
      await writeStreamKeys(accountId, next);
      const saved = await readStreamKeys(accountId);
      return json(res, 200, { ok: true, accountId, destinations: streamKeysState(saved) }), true;
    }

    // ---- Platform admin (Godswill only) --------------------------------------
    if (isAdmin) {
      if (!user.is_platform_admin) return json(res, 403, { ok: false, error: 'platform_admin_required' }), true;

      if (req.method === 'GET' && pathname === '/api/v1/admin/stats') {
        const users = await pool.query('SELECT COUNT(*)::int AS n FROM users');
        const accounts = await pool.query('SELECT COUNT(*)::int AS n FROM accounts');
        const premium = await pool.query("SELECT COUNT(*)::int AS n FROM accounts WHERE plan IN ('pro','pro_lifetime','premium')");
        return json(res, 200, { ok: true, users: users.rows[0].n, accounts: accounts.rows[0].n, premiumAccounts: premium.rows[0].n, paidAccounts: premium.rows[0].n }), true;
      }

      // Bank-transfer payment details: the platform admin reads and
      // sets the OPay / Moniepoint / bank details the Plans surface
      // shows churches. His values only — never seeded, never logged.
      if (req.method === 'GET' && pathname === '/api/v1/admin/payment-details') {
        return json(res, 200, { ok: true, details: await readPaymentDetails() }), true;
      }
      if (req.method === 'PATCH' && pathname === '/api/v1/admin/payment-details') {
        const body = await readBody(req);
        const details = sanitisePaymentDetails(body.details);
        await pool.query(
          `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          [PAYMENT_DETAILS_KEY, JSON.stringify(details)]
        );
        return json(res, 200, { ok: true, details }), true;
      }

      // Strasend mailer (2026-12-08): Scrinus's transactional email
      // runs through Strasend (the owner's own platform) behind the
      // STRASEND_API_KEY env. Platform-admin only, like every other
      // integration surface: the status route reports a BOOLEAN only
      // (the key is never returned), and the test route sends one
      // test email to the platform admin's OWN address so the wiring
      // can be proven end-to-end without touching any church flow.
      if (req.method === 'GET' && pathname === '/api/v1/admin/mailer') {
        return json(res, 200, { ok: true, configured: mailerConfigured() }), true;
      }
      if (req.method === 'POST' && pathname === '/api/v1/admin/mailer/test') {
        const result = await sendMail({
          to: user.email,
          ...buildTestEmail(),
        });
        return json(res, 200, { ok: true, ...result }), true;
      }

      // AI service integrations (platform keys): the platform owner
      // sets the transcription providers' keys here and ONLY here.
      // Reads report configured state per provider — the stored values
      // are never returned to any client. On write, a non-empty field
      // replaces that provider's key, an absent/empty field leaves it
      // unchanged, and `clear: ['groq' | 'assemblyai', ...]` removes
      // one. Values are never logged.
      const integrationsState = async () => {
        const integrations = await readAiIntegrations();
        return {
          groq: { configured: aiIntegrationConfigured(integrations, 'groq') },
          assemblyai: { configured: aiIntegrationConfigured(integrations, 'assemblyai') },
          gemini: { configured: aiIntegrationConfigured(integrations, 'gemini') },
          ocrspace: { configured: aiIntegrationConfigured(integrations, 'ocrspace') },
          geminiModel: integrations.geminiModel || DEFAULT_GEMINI_MODEL
        };
      };
      if (req.method === 'GET' && pathname === '/api/v1/admin/integrations') {
        return json(res, 200, { ok: true, integrations: await integrationsState() }), true;
      }
      if (req.method === 'PATCH' && pathname === '/api/v1/admin/integrations') {
        const body = await readBody(req);
        const next = await readAiIntegrations();
        for (const provider of AI_PROVIDERS) {
          const field = AI_PROVIDER_FIELDS[provider];
          const value = typeof body[field] === 'string' ? body[field].trim().slice(0, 512) : '';
          if (value) next[field] = value;
        }
        // The generation model is plain platform configuration (not a
        // secret): a non-empty value replaces it, an empty one resets
        // it to the server default.
        if (typeof body.geminiModel === 'string') {
          const model = body.geminiModel.trim().slice(0, 80);
          next.geminiModel = /^[a-zA-Z0-9._-]*$/.test(model) ? model : '';
        }
        const clear = Array.isArray(body.clear) ? body.clear : [];
        for (const provider of clear) {
          const field = AI_PROVIDER_FIELDS[String(provider || '')];
          if (field) next[field] = '';
        }
        await pool.query(
          `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          [AI_INTEGRATIONS_KEY, JSON.stringify(next)]
        );
        return json(res, 200, { ok: true, integrations: await integrationsState() }), true;
      }

      // Meeting relay (TURN): the console record is the fallback when
      // the server's TURN_* environment is unset; the environment, when
      // set, stays authoritative and the console says so. Reads report
      // state only — the stored credential is never returned here (the
      // meetings ICE config is its one designed delivery channel).
      const meetingRelayState = async () => {
        const relay = await readMeetingRelay();
        const envSet = !!String(process.env.TURN_URLS || '').trim();
        return {
          configured: envSet || meetingRelayConfigured(relay),
          source: envSet ? 'environment' : (meetingRelayConfigured(relay) ? 'console' : 'none'),
          consoleConfigured: meetingRelayConfigured(relay),
          usernameSet: !!String(relay.turnUsername || '').trim(),
          credentialSet: !!String(relay.turnCredential || '').trim(),
          urls: envSet ? '' : (relay.turnUrls || ''),
          username: envSet ? '' : (relay.turnUsername || '')
        };
      };
      if (req.method === 'GET' && pathname === '/api/v1/admin/meeting-relay') {
        return json(res, 200, { ok: true, relay: await meetingRelayState() }), true;
      }
      if (req.method === 'PATCH' && pathname === '/api/v1/admin/meeting-relay') {
        const body = await readBody(req);
        const next = await readMeetingRelay();
        // URLs and username are plain configuration: the body carries
        // their full new state. The credential follows the key rule —
        // a non-empty value replaces it, an empty one keeps it, and
        // clear removes it.
        if (typeof body.turnUrls === 'string') next.turnUrls = body.turnUrls.trim().slice(0, 1000);
        if (typeof body.turnUsername === 'string') next.turnUsername = body.turnUsername.trim().slice(0, 200);
        if (typeof body.turnCredential === 'string' && body.turnCredential.trim()) {
          next.turnCredential = body.turnCredential.trim().slice(0, 512);
        }
        if (body.clear === true) { next.turnUrls = ''; next.turnUsername = ''; next.turnCredential = ''; }
        else if (body.clearCredential === true) { next.turnCredential = ''; }
        await pool.query(
          `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          [MEETING_RELAY_KEY, JSON.stringify(sanitiseMeetingRelay(next))]
        );
        return json(res, 200, { ok: true, relay: await meetingRelayState() }), true;
      }

      // Control API access key: the platform owner sets the key the
      // external control tools must present. The server environment
      // (SCRINUS_CONTROL_KEY), when set, stays authoritative. Reads
      // report state only; the value is never returned or logged.
      const controlAccessState = async () => {
        const envSet = !!String(process.env.SCRINUS_CONTROL_KEY || '').trim();
        const consoleSet = !!getPlatformControlKey();
        return {
          configured: envSet || consoleSet,
          source: envSet ? 'environment' : (consoleSet ? 'console' : 'none'),
          consoleConfigured: consoleSet
        };
      };
      if (req.method === 'GET' && pathname === '/api/v1/admin/control-access') {
        return json(res, 200, { ok: true, access: await controlAccessState() }), true;
      }
      if (req.method === 'PATCH' && pathname === '/api/v1/admin/control-access') {
        const body = await readBody(req);
        let next = await readControlAccess();
        if (typeof body.controlKey === 'string' && body.controlKey.trim()) {
          next = { controlKey: body.controlKey.trim().slice(0, 512) };
        }
        if (body.clear === true) next = { controlKey: '' };
        await pool.query(
          `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          [CONTROL_ACCESS_KEY, JSON.stringify(next)]
        );
        await refreshPlatformControlKey();
        return json(res, 200, { ok: true, access: await controlAccessState() }), true;
      }

      // Key transfer credential (Strasend import): the platform owner
      // sets the one credential Strasend's server must present to
      // receive the Groq + OCR.Space platform keys server-to-server.
      // Reads report state + the transfer audit (timestamps, provider
      // names, outcomes) only; the credential is never returned or
      // logged, and the provider key values never pass through here —
      // they move only on the release route above.
      const keyTransferState = async () => ({
        configured: !!getPlatformTransferKey(),
        audit: await readKeyTransferAudit()
      });
      if (req.method === 'GET' && pathname === '/api/v1/admin/key-transfer-access') {
        return json(res, 200, { ok: true, transfer: await keyTransferState() }), true;
      }
      if (req.method === 'PATCH' && pathname === '/api/v1/admin/key-transfer-access') {
        const body = await readBody(req);
        let next = await readKeyTransfer();
        if (typeof body.transferKey === 'string' && body.transferKey.trim()) {
          next = { transferKey: body.transferKey.trim().slice(0, 512) };
        }
        if (body.clear === true) next = { transferKey: '' };
        await pool.query(
          `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          [KEY_TRANSFER_KEY, JSON.stringify(next)]
        );
        await refreshPlatformTransferKey();
        return json(res, 200, { ok: true, transfer: await keyTransferState() }), true;
      }

      // Per-church stream destination keys are NOT managed here: on
      // the owner's word (2026-12-06) they moved to the church's own
      // Admin area, behind the church's own membership — see
      // /api/v1/accounts/stream-keys. There is deliberately no
      // platform route and no platform override for them.

      if (req.method === 'GET' && pathname === '/api/v1/admin/accounts') {
        const { rows } = await pool.query(
          `SELECT a.id, a.name, a.email, a.plan, a.status, a.created_at,
                  (SELECT COUNT(*)::int FROM memberships m WHERE m.account_id = a.id) AS member_count,
                  (SELECT u.email FROM memberships m JOIN users u ON u.id = m.user_id
                    WHERE m.account_id = a.id AND m.role = 'owner' LIMIT 1) AS owner_email
             FROM accounts a ORDER BY a.created_at DESC`
        );
        return json(res, 200, {
          ok: true,
          accounts: rows.map((r) => ({
            id: r.id, name: r.name, email: r.email, plan: r.plan, status: r.status,
            createdAt: r.created_at, memberCount: r.member_count, ownerEmail: r.owner_email
          }))
        }), true;
      }

      const adminAccountMatch = pathname.match(/^\/api\/v1\/admin\/accounts\/([0-9a-fA-F-]{36})$/);
      if (req.method === 'PATCH' && adminAccountMatch) {
        const body = await readBody(req);
        const account = await getAccount(adminAccountMatch[1]);
        if (!account) return json(res, 404, { ok: false, error: 'account_not_found' }), true;
        const plan = body.plan !== undefined ? normaliseAssignedPlan(body.plan) : normaliseAssignedPlan(account.plan) || 'free';
        const status = body.status !== undefined ? String(body.status) : account.status;
        if (body.plan !== undefined && !plan) return json(res, 400, { ok: false, error: 'invalid_plan' }), true;
        if (!['active', 'suspended'].includes(status)) return json(res, 400, { ok: false, error: 'invalid_status' }), true;
        await pool.query('UPDATE accounts SET plan = $1, status = $2 WHERE id = $3', [plan, status, account.id]);
        return json(res, 200, { ok: true, account: { id: account.id, name: account.name, plan, status } }), true;
      }

      // Permanent account deletion (owner request, 2026-12-06): the
      // Churches table could suspend an account but never remove one,
      // so throwaway test churches accumulated with no way out. This is
      // the platform owner's delete — platform-admin session only (the
      // isAdmin gate above already refused church sessions with 403).
      // Semantics, all inside ONE transaction so nothing half-deletes:
      //   1. a minimal tombstone row (account id + email + deleted-by
      //      + timestamp) is written to deleted_accounts — proof the
      //      deletion happened, with no church content retained;
      //   2. the account row is deleted, which cascades to its
      //      memberships, its synced library data (account_data) and
      //      its per-church stream keys;
      //   3. member users whose ONLY membership was this account are
      //      deleted too, which cascades their sessions/tokens — a
      //      throwaway test church leaves nobody behind. A user who
      //      also belongs to another church keeps their sign-in and
      //      that church is untouched.
      // Safety rails: the caller must send { confirm: true } — a bare
      // DELETE is refused — and an account holding ANY platform-admin
      // member is refused outright (that covers the platform owner's
      // own church: deleting it would lock the platform's only admin
      // seat inside a dead account).
      if (req.method === 'DELETE' && adminAccountMatch) {
        const body = await readBody(req);
        const account = await getAccount(adminAccountMatch[1]);
        if (!account) return json(res, 404, { ok: false, error: 'account_not_found' }), true;
        if (body.confirm !== true) {
          return json(res, 400, { ok: false, error: 'confirmation_required', message: 'Deleting an account is permanent. Send { "confirm": true } to proceed.' }), true;
        }
        const adminMember = await pool.query(
          `SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
            WHERE m.account_id = $1 AND u.is_platform_admin = true LIMIT 1`,
          [account.id]
        );
        if (adminMember.rows.length) {
          return json(res, 403, { ok: false, error: 'platform_admin_account', message: 'This account holds a platform admin sign-in and cannot be deleted.' }), true;
        }
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const members = await client.query('SELECT user_id FROM memberships WHERE account_id = $1', [account.id]);
          await client.query(
            'INSERT INTO deleted_accounts (account_id, email, deleted_by) VALUES ($1,$2,$3)',
            [account.id, account.email || '', user.email]
          );
          await client.query('DELETE FROM accounts WHERE id = $1', [account.id]);
          for (const member of members.rows) {
            // Sessions ride on the user row's cascade; only users
            // orphaned by this deletion (no other church left) go.
            await client.query(
              `DELETE FROM users u
                WHERE u.id = $1
                  AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)`,
              [member.user_id]
            );
          }
          await client.query('COMMIT');
        } catch (e) {
          await client.query('ROLLBACK');
          throw e;
        } finally {
          client.release();
        }
        return json(res, 200, { ok: true, deleted: { id: account.id, email: account.email } }), true;
      }
      return json(res, 404, { ok: false, error: 'unknown_admin_route' }), true;
    }

    return json(res, 404, { ok: false, error: 'unknown_accounts_route' }), true;
  } catch (err) {
    if (err && err.message === 'body_too_large') return json(res, 413, { ok: false, error: 'body_too_large' }), true;
    if (err && err.message === 'invalid_json') return json(res, 400, { ok: false, error: 'invalid_json' }), true;
    // A unique-violation race (two signups / team-adds with the same email
    // passing the existence check together) is a conflict, not a server
    // fault (audit 2026-12-04).
    if (err && err.code === '23505') return json(res, 409, { ok: false, error: 'already_exists' }), true;
    console.error('[SCRINUS Accounts] request failed:', err.message);
    return json(res, 500, { ok: false, error: 'accounts_error' }), true;
  }
}

module.exports = { initAccounts, handleAccountsApi, accountsStatus, authenticate, getCallerMaxPlanRank, SYNC_STORES, normaliseAssignedPlan, sanitisePaymentDetails, paymentMethodConfigured, ASSIGNABLE_PLANS, sanitiseAiIntegrations, aiIntegrationConfigured, getPlatformAiKey, getAiIntegrationStatus, getPlatformAiModel, getPlatformMeetingRelay, getPlatformControlKey, AI_PROVIDERS, STREAM_DESTINATION_IDS };

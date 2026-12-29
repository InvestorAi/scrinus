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
const fs = require('fs');
const path = require('path');
const { sendMail, mailerConfigured, buildTestEmail, scrinusEmailHtml } = require('./mailer');
const {
  DEVELOPER_WRITE_MIN_RANK,
  DEVELOPER_MAX_ACTIVE_KEYS,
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
  sanitiseStoreRows,
  parseBibleReference,
  normaliseBibleTranslation,
  lookupBible,
  searchBible
} = require('./developer');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_WINDOW_MS = 5 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 12; // per IP per window, across login+signup

// The stores that sync to the cloud, keyed by the app's db table names.
// MEDIA_ASSETS syncs metadata only (see stripSyncPayload in the client):
// large embedded data URLs stay on the device that captured them.
// 'announcements' joined with the developer API (2026-12-13): the
// church's announcements library now syncs like the other library
// stores, so an announcement added through the API reaches the app and
// one written in the app is readable through the API. Same
// last-write-wins-per-store rule as every other store.
const SYNC_STORES = new Set([
  'songs',
  'service_items',
  'media_assets',
  'custom_scriptures',
  'announcements',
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

// ---------------------------------------------------------------------------
// Encryption at rest for stored secrets (security audit 2026-12-13, H3).
// Platform AI keys, the control key, the key-transfer credential, the
// meeting-relay credential and every church's stream keys were plaintext
// JSONB: a database or backup leak was a full compromise. Secret fields
// are now AES-256-GCM encrypted with a key that lives ONLY in the server
// environment (SCRINUS_SECRETS_ENCRYPTION_KEY — 32 bytes base64/hex, or
// a passphrase of 16+ characters), stored as `enc:v1:<iv>.<tag>.<ct>`
// (base64url parts). Plaintext values from before the key was set still
// read correctly (decrypt fallback) and are re-encrypted lazily on read
// and by a boot sweep once the key exists, so existing keys keep working
// through the migration. Without the env key nothing changes — set it on
// the server (Render) and restart; keep it safe, because losing it means
// the encrypted secrets cannot be recovered and must be re-entered.
// ---------------------------------------------------------------------------
let secretsKeyCache; // undefined = unresolved, null = not configured
function secretsEncryptionKey() {
  if (secretsKeyCache !== undefined) return secretsKeyCache;
  const raw = String(process.env.SCRINUS_SECRETS_ENCRYPTION_KEY || '').trim();
  if (!raw) { secretsKeyCache = null; return null; }
  let key = null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) key = Buffer.from(raw, 'hex');
  else {
    try {
      const decoded = Buffer.from(raw, 'base64');
      if (decoded.length === 32) key = decoded;
    } catch (e) { /* fall through to passphrase */ }
  }
  if (!key) {
    if (raw.length < 16) {
      console.warn('[SCRINUS Accounts] SCRINUS_SECRETS_ENCRYPTION_KEY is too short (need 32 bytes base64/hex or a 16+ character passphrase) — secret encryption is OFF.');
      secretsKeyCache = null;
      return null;
    }
    key = crypto.createHash('sha256').update(raw).digest();
  }
  secretsKeyCache = key;
  return key;
}
function isEncryptedSecret(value) {
  return typeof value === 'string' && value.startsWith('enc:v1:');
}
function encryptSecret(value) {
  const plain = String(value || '');
  if (!plain || isEncryptedSecret(plain)) return plain;
  const key = secretsEncryptionKey();
  if (!key) return plain; // env key not set yet: unchanged behaviour
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}.${tag.toString('base64url')}.${ct.toString('base64url')}`;
}
function decryptSecret(value) {
  const stored = String(value || '');
  if (!isEncryptedSecret(stored)) return stored; // plaintext fallback (pre-migration rows)
  const key = secretsEncryptionKey();
  if (!key) {
    console.error('[SCRINUS Accounts] An encrypted secret was read but SCRINUS_SECRETS_ENCRYPTION_KEY is not set — returning empty. Set the key the secret was encrypted with.');
    return '';
  }
  try {
    const [ivB64, tagB64, ctB64] = stored.slice('enc:v1:'.length).split('.');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch (err) {
    console.error('[SCRINUS Accounts] Secret decryption failed (wrong encryption key?):', err.message);
    return '';
  }
}
/** Copy of obj with the named fields encrypted for storage. */
function encryptSecretFields(obj, fields) {
  const out = { ...(obj || {}) };
  for (const field of fields) if (typeof out[field] === 'string') out[field] = encryptSecret(out[field]);
  return out;
}
/** Copy of obj with the named fields decrypted after reading. */
function decryptSecretFields(obj, fields) {
  const out = { ...(obj || {}) };
  for (const field of fields) if (typeof out[field] === 'string') out[field] = decryptSecret(out[field]);
  return out;
}
function hasPlaintextSecret(obj, fields) {
  return !!secretsEncryptionKey() && fields.some((f) => typeof obj?.[f] === 'string' && obj[f] && !isEncryptedSecret(obj[f]));
}
/**
 * Lazy migration: a platform_settings row that still holds plaintext
 * secret fields is rewritten encrypted (best-effort, never blocks or
 * breaks the read that noticed it).
 */
function lazilyEncryptSetting(key, value, fields) {
  if (!pool || !hasPlaintextSecret(value, fields)) return;
  pool.query(
    `UPDATE platform_settings SET value = $2::jsonb, updated_at = now() WHERE key = $1`,
    [key, JSON.stringify(encryptSecretFields(value, fields))]
  ).catch((err) => console.error('[SCRINUS Accounts] lazy secret encryption failed:', err.message));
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

// Phone matching is digits-only (+234 902... == 234902...). PINs are
// 4-6 digits; security answers compare trimmed + lowercased, and only
// their scrypt hash is ever stored.
function normalisePhone(raw) { return String(raw || '').replace(/\D/g, ''); }
function normaliseAnswer(raw) { return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' '); }
function isValidPin(pin) { return /^\d{4,6}$/.test(String(pin || '')); }
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

function isPlausibleEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

// In-memory auth throttle (per server process — enough to blunt online
// password guessing against a small church SaaS; resets on restart).
const authAttempts = new Map();
function authThrottle(ip) {
  return authThrottleKey(ip);
}
function authThrottleKey(key, maxAttempts = AUTH_MAX_ATTEMPTS, windowMs = AUTH_WINDOW_MS) {
  const now = Date.now();
  // Prune dead windows opportunistically: entries were previously kept
  // forever, so the map grew by one entry per distinct IP indefinitely
  // (audit 2026-12-04).
  if (authAttempts.size > 1000) {
    for (const [key, e] of authAttempts) {
      if (now - e.windowStart > (e.windowMs || AUTH_WINDOW_MS)) authAttempts.delete(key);
    }
  }
  const entry = authAttempts.get(key) || { count: 0, windowStart: now, windowMs };
  if (now - entry.windowStart > windowMs) {
    entry.count = 0;
    entry.windowStart = now;
    entry.windowMs = windowMs;
  }
  entry.count += 1;
  authAttempts.set(key, entry);
  return entry.count > maxAttempts;
}

// Escalating failure lockout (security hardening 2026-12-29): the flat
// per-IP/per-identity throttle above counts every attempt in a fixed
// window, so a patient guesser against a 4-6 digit PIN or a security
// answer got a fresh allowance every few minutes forever. Consecutive
// FAILURES now lock the identity for a growing period (1m, 5m, 15m,
// then 1h), a success clears the slate, and the level decays after an
// hour without a failure so a locked-out owner is never locked out
// permanently. In-memory per process, like the throttle: a restart
// clears it, which is acceptable for a single small instance and is
// stated honestly rather than pretending to be a distributed lock.
const LOCKOUT_FAILURES_PER_LEVEL = 5;
const LOCKOUT_LADDER_MS = [60, 300, 900, 3600].map((sec) => sec * 1000);
const failureLockouts = new Map(); // key -> { failures, level, lockedUntil, lastFailureAt }
function lockoutRetryAfterSeconds(key) {
  if (!key || key.endsWith(':')) return 0; // no identity supplied: IP throttle still applies
  const entry = failureLockouts.get(key);
  if (!entry) return 0;
  const remaining = entry.lockedUntil - Date.now();
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}
function recordAuthFailure(key) {
  if (!key || key.endsWith(':')) return 0;
  const now = Date.now();
  let entry = failureLockouts.get(key);
  if (!entry) { entry = { failures: 0, level: 0, lockedUntil: 0, lastFailureAt: 0 }; failureLockouts.set(key, entry); }
  if (entry.lastFailureAt && now - entry.lastFailureAt > 60 * 60 * 1000 && entry.lockedUntil <= now) {
    entry.failures = 0; entry.level = 0;
  }
  entry.failures += 1;
  entry.lastFailureAt = now;
  if (entry.failures >= LOCKOUT_FAILURES_PER_LEVEL) {
    entry.lockedUntil = now + LOCKOUT_LADDER_MS[Math.min(entry.level, LOCKOUT_LADDER_MS.length - 1)];
    entry.level += 1;
    entry.failures = 0;
  }
  if (failureLockouts.size > 5000) {
    for (const [k, e] of failureLockouts) {
      if (e.lockedUntil <= now && now - e.lastFailureAt > 60 * 60 * 1000) failureLockouts.delete(k);
    }
  }
  return lockoutRetryAfterSeconds(key);
}
function clearAuthFailures(key) { failureLockouts.delete(key); }
function lockoutResponse(res, json, retryAfterSeconds) {
  try { res.setHeader('Retry-After', String(retryAfterSeconds)); } catch (e) { /* headers already sent */ }
  return json(res, 429, {
    ok: false,
    error: 'too_many_attempts',
    message: 'Too many failed attempts. Wait a while and try again, or use the email reset link.',
    retry_after_seconds: retryAfterSeconds
  }), true;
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
-- Pricing plans (2026-12-06; Founding revised 2026-12-15): the plan set
-- is free|standard|pro|pro_founding, with 'pro_lifetime' and 'premium'
-- kept valid ONLY as legacy rows (Lifetime was removed as an option;
-- churches already on it keep it). CREATE TABLE above only runs on a
-- fresh database, so the CHECK is widened idempotently here.
ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_plan_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_plan_check
  CHECK (plan IN ('free','standard','pro','pro_founding','pro_lifetime','premium'));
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
-- Developer API keys (2026-12-13): one church's own keys for the public
-- developer API (/api/v1/developer/*). A church's owner/admins create,
-- list and revoke them from the church Admin area; the secret is shown
-- exactly once at creation and only its SHA-256 hash is stored, so a
-- database leak does not leak usable keys (same rule as sessions).
-- Every key is bound to ONE church account: the key alone decides
-- whose library a developer call can touch — there is no account
-- parameter to tamper with. Revoked rows stay for the church's own
-- record (name, prefix, last used); they never authenticate again.
CREATE TABLE IF NOT EXISTS api_keys (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  key_prefix TEXT NOT NULL DEFAULT '',
  key_hash TEXT NOT NULL UNIQUE,
  scopes JSONB NOT NULL DEFAULT '["read"]'::jsonb,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS api_keys_account_idx ON api_keys(account_id);
-- Password reset tokens (security audit 2026-12-13, M4): hashed,
-- single-use, expiring. The plain token travels only in the reset email.
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets(user_id);
-- Phone + PIN sign-in and security-question recovery (owner, 2026-12-14).
-- PIN and security answer are stored ONLY as scrypt hashes (same
-- hashPassword as passwords); the question itself is not a secret.
-- Phone is stored digits-only for matching; never returned publicly.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS security_question TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS security_answer_hash TEXT;
CREATE INDEX IF NOT EXISTS users_phone_idx ON users(phone);
-- Registration confirmation code (owner, 2026-12-14). Existing users
-- are grandfathered as confirmed at the moment the column lands
-- (DEFAULT now() fills them), then the default is dropped so every
-- new public signup starts unconfirmed until the emailed 6-digit
-- code is verified. Platform-admin seeding and owner-added team
-- members set the stamp explicitly.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_confirmed_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE users ALTER COLUMN email_confirmed_at DROP DEFAULT;
-- One live code per user: only its SHA-256 hash is stored, it expires
-- after about one hour, and issuing a new code replaces the row, so
-- only the newest code can ever verify.
CREATE TABLE IF NOT EXISTS email_confirmations (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Auth audit: issue / resend / verify outcomes, never the code.
CREATE TABLE IF NOT EXISTS auth_audit (
  id UUID PRIMARY KEY,
  user_id UUID,
  email TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_audit_created_idx ON auth_audit(created_at);
`;

// The plan ids the platform admin may assign (PATCH /admin/accounts/:id).
// 'premium' is accepted as the legacy alias and stored as 'pro'.
// 'pro_lifetime' is deliberately NOT assignable: Lifetime was removed
// as an option on 2026-12-15 (existing rows keep it — see PATCH guard).
const ASSIGNABLE_PLANS = new Set(['free', 'standard', 'pro', 'pro_founding']);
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
  const fields = Object.values(AI_PROVIDER_FIELDS);
  lazilyEncryptSetting(AI_INTEGRATIONS_KEY, rows[0]?.value, fields);
  return sanitiseAiIntegrations(decryptSecretFields(rows[0]?.value, fields));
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
  lazilyEncryptSetting(MEETING_RELAY_KEY, rows[0]?.value, ['turnCredential']);
  return sanitiseMeetingRelay(decryptSecretFields(rows[0]?.value, ['turnCredential']));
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
  lazilyEncryptSetting(CONTROL_ACCESS_KEY, rows[0]?.value, ['controlKey']);
  return sanitiseControlAccess(decryptSecretFields(rows[0]?.value, ['controlKey']));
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
  lazilyEncryptSetting(KEY_TRANSFER_KEY, rows[0]?.value, ['transferKey']);
  return sanitiseKeyTransfer(decryptSecretFields(rows[0]?.value, ['transferKey']));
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
function encryptStreamDestinations(destinations) {
  const clean = sanitiseStreamDestinations(destinations);
  for (const id of STREAM_DESTINATION_IDS) {
    clean[id].key = encryptSecret(clean[id].key);
    clean[id].rtmp = encryptSecret(clean[id].rtmp);
  }
  return clean;
}
async function readStreamKeys(accountId) {
  const { rows } = await pool.query('SELECT value FROM account_stream_keys WHERE account_id = $1', [accountId]);
  const raw = rows[0]?.value;
  // Lazy migration (H3): rewrite plaintext rows encrypted once the env
  // key exists. Decryption happens BEFORE sanitising, whose length
  // caps would otherwise truncate ciphertext.
  if (raw && secretsEncryptionKey()) {
    const plain = STREAM_DESTINATION_IDS.some((id) =>
      (raw[id]?.key && !isEncryptedSecret(raw[id].key)) || (raw[id]?.rtmp && !isEncryptedSecret(raw[id].rtmp)));
    if (plain) {
      const decrypted = {};
      for (const id of STREAM_DESTINATION_IDS) {
        decrypted[id] = { key: decryptSecret(raw[id]?.key || ''), rtmp: decryptSecret(raw[id]?.rtmp || '') };
      }
      pool.query('UPDATE account_stream_keys SET value = $2::jsonb, updated_at = now() WHERE account_id = $1',
        [accountId, JSON.stringify(encryptStreamDestinations(decrypted))])
        .catch((err) => console.error('[SCRINUS Accounts] lazy stream-key encryption failed:', err.message));
    }
  }
  const decrypted = {};
  for (const id of STREAM_DESTINATION_IDS) {
    decrypted[id] = { key: decryptSecret(raw?.[id]?.key || ''), rtmp: decryptSecret(raw?.[id]?.rtmp || '') };
  }
  return sanitiseStreamDestinations(decrypted);
}
async function writeStreamKeys(accountId, destinations) {
  await pool.query(
    `INSERT INTO account_stream_keys (account_id, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (account_id) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [accountId, JSON.stringify(encryptStreamDestinations(destinations))]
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
    await pool.query('UPDATE users SET is_platform_admin = true, email_confirmed_at = COALESCE(email_confirmed_at, now()) WHERE id = $1', [existing.rows[0].id]);
  } else {
    await pool.query(
      'INSERT INTO users (id, email, password_hash, name, is_platform_admin, email_confirmed_at) VALUES ($1,$2,$3,$4,true,now())',
      [crypto.randomUUID(), email, passwordHash, 'Platform Admin']
    );
  }
  adminExists = true;
  console.log('[SCRINUS Accounts] Platform admin seeded from environment.');
}

// Database TLS (security hardening 2026-12-29): the pool previously set
// rejectUnauthorized:false for every TLS database, so the connection was
// encrypted but the server's identity was never checked — a network
// attacker with any certificate could impersonate the database and read
// every church record and session hash in transit. Verification is now
// ON by default whenever TLS is in play (Neon and other hosted Postgres
// present publicly trusted certificates, so this needs no new config).
// Operators with a private CA set DATABASE_SSL_CA to its PEM (literal
// \n escapes are accepted, as dashboards mangle real newlines); the
// explicit opt-out DATABASE_SSL_REJECT_UNAUTHORIZED=false remains for a
// self-signed database the operator controls, and is logged loudly.
function databaseSslConfig(databaseUrl, env = process.env) {
  const raw = String(databaseUrl || '');
  let sslmode = '';
  try { sslmode = String(new URL(raw).searchParams.get('sslmode') || '').toLowerCase(); } catch (e) { /* unparseable: fall through to host heuristics */ }
  if (sslmode === 'disable') return undefined;
  const tlsWanted = /neon\.tech/i.test(raw) || ['require', 'verify-ca', 'verify-full', 'prefer'].includes(sslmode);
  if (!tlsWanted) return undefined;
  const ca = String(env.DATABASE_SSL_CA || '').trim();
  const rejectUnauthorized = String(env.DATABASE_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase() !== 'false';
  const ssl = { rejectUnauthorized };
  if (ca) ssl.ca = ca.replace(/\\n/g, '\n');
  return ssl;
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
    const ssl = databaseSslConfig(process.env.DATABASE_URL);
    if (ssl && ssl.rejectUnauthorized === false) {
      console.warn('[SCRINUS Accounts] WARNING: DATABASE_SSL_REJECT_UNAUTHORIZED=false — database TLS identity is NOT verified. Set DATABASE_SSL_CA for a private CA instead where possible.');
    }
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl,
      max: 5
    });
    await pool.query(MIGRATIONS_SQL);
    await bootstrapPlatformAdmin();
    await migrateSecretsAtRest();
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

/**
 * Boot sweep (H3): once SCRINUS_SECRETS_ENCRYPTION_KEY is set, every
 * stored secret that is still plaintext is encrypted in place —
 * platform settings and every church's stream keys. Idempotent; a
 * no-op without the env key. Counts only in the log, never values.
 */
async function migrateSecretsAtRest() {
  if (!secretsEncryptionKey()) {
    console.log('[SCRINUS Accounts] Secret encryption at rest is OFF — set SCRINUS_SECRETS_ENCRYPTION_KEY on the server to encrypt stored keys (existing keys keep working either way).');
    return;
  }
  try {
    let migrated = 0;
    const settingFields = {
      [AI_INTEGRATIONS_KEY]: Object.values(AI_PROVIDER_FIELDS),
      [MEETING_RELAY_KEY]: ['turnCredential'],
      [CONTROL_ACCESS_KEY]: ['controlKey'],
      [KEY_TRANSFER_KEY]: ['transferKey']
    };
    for (const [key, fields] of Object.entries(settingFields)) {
      const { rows } = await pool.query('SELECT value FROM platform_settings WHERE key = $1', [key]);
      if (rows[0] && hasPlaintextSecret(rows[0].value, fields)) {
        await pool.query('UPDATE platform_settings SET value = $2::jsonb, updated_at = now() WHERE key = $1',
          [key, JSON.stringify(encryptSecretFields(decryptSecretFields(rows[0].value, fields), fields))]);
        migrated += 1;
      }
    }
    const { rows: streamRows } = await pool.query('SELECT account_id, value FROM account_stream_keys');
    for (const row of streamRows) {
      const raw = row.value || {};
      const plain = STREAM_DESTINATION_IDS.some((id) =>
        (raw[id]?.key && !isEncryptedSecret(raw[id].key)) || (raw[id]?.rtmp && !isEncryptedSecret(raw[id].rtmp)));
      if (!plain) continue;
      const decrypted = {};
      for (const id of STREAM_DESTINATION_IDS) {
        decrypted[id] = { key: decryptSecret(raw[id]?.key || ''), rtmp: decryptSecret(raw[id]?.rtmp || '') };
      }
      await pool.query('UPDATE account_stream_keys SET value = $2::jsonb, updated_at = now() WHERE account_id = $1',
        [row.account_id, JSON.stringify(encryptStreamDestinations(decrypted))]);
      migrated += 1;
    }
    console.log(`[SCRINUS Accounts] Secret encryption at rest is ON (AES-256-GCM); ${migrated} stored record(s) migrated from plaintext this boot.`);
  } catch (err) {
    console.error('[SCRINUS Accounts] Secret migration sweep failed (reads still fall back to plaintext):', err.message);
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


// ---------------------------------------------------------------------------
// Registration confirmation code (owner, 2026-12-14): registration
// success goes to the confirm screen and no session exists until the
// emailed 6-digit code is verified. Hashed storage, about-one-hour
// real expiry, newest code only, resend one a minute and five an
// hour, uniform wrong/expired answers, generic resend answer, honest
// accepted-for-delivery wording, audited without the code.
// ---------------------------------------------------------------------------
const CONFIRMATION_TTL_MS = 60 * 60 * 1000;
const CONFIRMATION_MAX_ATTEMPTS = 10;

function hashConfirmationCode(userId, email, code) {
  return sha256Hex(`scrinus-confirm:${userId}:${email}:${String(code).trim()}`);
}

async function auditAuth(userId, email, action, ip, detail = {}) {
  try {
    await pool.query(
      'INSERT INTO auth_audit (id, user_id, email, action, detail, ip) VALUES ($1,$2,$3,$4,$5,$6)',
      [crypto.randomUUID(), userId || null, email || '', action, JSON.stringify(detail), ip || '']
    );
  } catch (err) {
    console.error('[SCRINUS Accounts] auth audit write failed:', err.message);
  }
}

function confirmationPayload(delivery) {
  return {
    method: 'code',
    delivery,
    expires_in_seconds: CONFIRMATION_TTL_MS / 1000,
    resend_after_seconds: 60
  };
}

function confirmationMessage(delivery) {
  if (delivery === 'already_sent_recently') {
    return 'Your email is not confirmed yet. A code was sent a moment ago — enter the newest 6-digit code to open your church workspace.';
  }
  if (delivery === 'not_accepted') {
    return 'Your account is created, but the confirmation email could not be accepted for delivery just now. Use Resend code in a minute.';
  }
  return 'The confirmation email was accepted for delivery. Enter the 6-digit code to confirm your email and open your church workspace. If it is not in your inbox within a few minutes, check spam or promotions.';
}

/** Issue (or replace) the user's code and email it. Returns delivery. */
async function issueConfirmationCode(user, ip, action) {
  const code = String(crypto.randomInt(100000, 1000000));
  await pool.query(
    `INSERT INTO email_confirmations (user_id, code_hash, expires_at, attempts, last_sent_at)
     VALUES ($1,$2, now() + interval '1 hour', 0, now())
     ON CONFLICT (user_id) DO UPDATE
       SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at,
           attempts = 0, last_sent_at = now()`,
    [user.id, hashConfirmationCode(user.id, user.email, code)]
  );
  const result = await sendMail({
    to: user.email,
    subject: 'Your Scrinus confirmation code',
    text: `Hello ${user.name || 'there'},\n\nYour Scrinus confirmation code is ${code}.\n\nEnter it on the confirm screen to open your church workspace. It expires in about one hour, can only be used once, and only the newest code works. If you did not create a Scrinus account, you can ignore this email.\n\nScrinus by Brandavox`,
    html: scrinusEmailHtml({
      title: 'Confirm your email',
      bodyHtml: `<p>Hello ${String(user.name || 'there').replace(/[<>&"]/g, '')}, enter this 6-digit code on the confirm screen to open your church workspace:</p><p style="font-size:34px;font-weight:800;letter-spacing:10px;text-align:center;color:#F2D492;margin:22px 0">${code}</p><p>It expires in about one hour, can only be used once, and only the newest code works. If you did not create a Scrinus account, you can ignore this email.</p>`
    })
  });
  const delivery = result.sent ? 'accepted' : 'not_accepted';
  if (!result.sent) console.error('[SCRINUS Accounts] Confirmation email could not be sent:', result.reason);
  await auditAuth(user.id, user.email, action, ip, { delivery });
  return delivery;
}

/** Issue unless a code went out in the last minute (one a minute). */
async function issueConfirmationCodeThrottled(user, ip, action) {
  // Never let a mail/audit/DB hiccup turn a correct-password sign-in
  // into a 500 (owner finding, 2026-12-15: unconfirmed login returned
  // accounts_error instead of the confirm screen). The caller still
  // answers email_not_confirmed; the confirm screen's Resend is the
  // recovery road, and the failure is logged server-side only.
  try {
    const { rows } = await pool.query(
      'SELECT last_sent_at FROM email_confirmations WHERE user_id = $1', [user.id]
    );
    if (rows.length && Date.now() - new Date(rows[0].last_sent_at).getTime() < 60 * 1000) {
      return 'already_sent_recently';
    }
    return await issueConfirmationCode(user, ip, action);
  } catch (err) {
    console.error('[SCRINUS Accounts] confirmation code issue failed:', err && err.message);
    return 'not_accepted';
  }
}

// NOTE: `json` is the handler's response helper, passed in — it is not
// in module scope here. Omitting it made every correct-password login
// on an unconfirmed account throw ReferenceError -> 500 accounts_error
// (owner finding, 2026-12-15).
function emailNotConfirmed(res, json, user, delivery) {
  return json(res, 403, {
    ok: false,
    error: 'email_not_confirmed',
    email: user.email,
    confirmation: confirmationPayload(delivery),
    message: confirmationMessage(delivery)
  }), true;
}

async function authenticate(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const tokenHash = sha256Hex(match[1].trim());
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name, u.is_platform_admin, u.email_confirmed_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash]
  );
  const user = rows[0] || null;
  // Verify before dashboard: a session belonging to an unconfirmed
  // account authenticates nothing (platform admin excepted).
  if (user && !user.email_confirmed_at && !user.is_platform_admin) return null;
  return user;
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
const PLAN_RANKS = { free: 0, standard: 1, pro: 2, pro_founding: 2, pro_lifetime: 2, premium: 2 }; // pro_lifetime = legacy only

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
    user: { id: user.id, email: user.email, name: user.name, isPlatformAdmin: !!user.is_platform_admin, emailConfirmed: !!user.email_confirmed_at || !!user.is_platform_admin },
    memberships: rows.map((r) => ({
      role: r.role,
      account: { id: r.id, name: r.name, email: r.email, plan: r.plan, status: r.status, createdAt: r.created_at }
    }))
  };
}

// ---------------------------------------------------------------------------
// Developer API (2026-12-13) — the public, per-church API.
//
// A church's owner/admins create API keys in Admin → Integrations; an
// external system (church website, planning tool, notice board) then
// calls /api/v1/developer/* with that key. The key is bound to ONE
// church account and there is deliberately no account parameter on any
// developer route: the key alone decides whose library is touched, so
// one church's key cannot read or write another church's data.
//
// What it serves is what genuinely exists server-side: the church
// profile, the synced library stores (songs, service timeline items,
// announcements, custom scriptures, media metadata), Scrinus Bible
// lookup/search over the bundled texts, the church's ScrinusMeet rooms,
// and stream destination readiness (configured state only — stream
// keys and ingest URLs never leave through this API). Live Studio
// control stays on the existing control API; it is not part of the
// developer surface.
//
// Plan shape (per church, never per seat): Free reads at 60
// requests/minute per key; Standard writes too at 300/minute; Pro and
// Founding write at 600/minute. Streaming-related reads need
// Standard+, matching streaming itself. Errors say so plainly.
// ---------------------------------------------------------------------------

const developerRateLimiter = createDeveloperRateLimiter();
const developerLastUsedWrites = new Map(); // keyId -> last last_used_at write (ms)

const STREAM_DESTINATION_LABELS = {
  youtube: 'YouTube Live', facebook: 'Facebook Live', tiktok: 'TikTok Live',
  instagram: 'Instagram Live', x_twitter: 'X / Twitter Live', twitch: 'Twitch TV',
  church_online: 'Church Online / Restream', custom_rtmp: 'Custom RTMP / SRT Server'
};

// The synced stores the developer API exposes, with their public names.
const DEVELOPER_STORES = {
  songs: 'songs',
  'service-items': 'service_items',
  announcements: 'announcements',
  'custom-scriptures': 'custom_scriptures',
  media: 'media_assets'
};

function developerKeyView(row) {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.key_prefix,
    scopes: normaliseDeveloperScopes(row.scopes),
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || null,
    revokedAt: row.revoked_at || null
  };
}

/**
 * The one account a user belongs to, or null when they belong to none
 * or several. Used to bind a ScrinusMeet room created from a signed-in
 * console to its church (only when that is unambiguous).
 */
async function getSoleAccountIdForUser(userId) {
  if (state !== 'ready' || !pool || !userId) return null;
  try {
    const { rows } = await pool.query(
      'SELECT account_id FROM memberships WHERE user_id = $1 LIMIT 2',
      [userId]
    );
    return rows.length === 1 ? rows[0].account_id : null;
  } catch (e) {
    return null;
  }
}

async function readStorePayload(accountId, storeKey) {
  const { rows } = await pool.query(
    'SELECT payload FROM account_data WHERE account_id = $1 AND store_key = $2',
    [accountId, storeKey]
  );
  return Array.isArray(rows[0]?.payload) ? rows[0].payload : [];
}

/**
 * Replace one synced store's payload from a developer write, under a
 * row lock so two API writes cannot lose each other. The stamps move
 * to now, which is what makes the church's app pull the change on its
 * next sync cycle (last-write-wins per store, the existing rule).
 * `mutate(rows)` returns the new array, or null to abort (the caller
 * has already decided the error response).
 */
async function writeStorePayload(accountId, storeKey, mutate) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT payload FROM account_data WHERE account_id = $1 AND store_key = $2 FOR UPDATE',
      [accountId, storeKey]
    );
    const current = Array.isArray(rows[0]?.payload) ? rows[0].payload : [];
    const next = mutate(current.slice());
    if (next === null) {
      await client.query('ROLLBACK');
      return null;
    }
    await client.query(
      `INSERT INTO account_data (account_id, store_key, payload, updated_at, server_updated_at)
       VALUES ($1, $2, $3::jsonb, now(), now())
       ON CONFLICT (account_id, store_key) DO UPDATE
         SET payload = EXCLUDED.payload, updated_at = now(), server_updated_at = now()`,
      [accountId, storeKey, JSON.stringify(next)]
    );
    await client.query('COMMIT');
    return next;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (e) { /* already closed */ }
    throw err;
  } finally {
    client.release();
  }
}

function developerPagination(parsedUrl) {
  const limitRaw = parseInt(parsedUrl.searchParams.get('limit') || '50', 10);
  const offsetRaw = parseInt(parsedUrl.searchParams.get('offset') || '0', 10);
  return {
    limit: Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 50,
    offset: Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0
  };
}

function newLibraryId(prefix) {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

/** Validate + build a new library row for a developer write. */
function buildDeveloperRow(resource, body) {
  const input = body && typeof body === 'object' ? body : {};
  if (resource === 'songs') {
    const title = cleanString(input.title, 200).trim();
    if (!title) return { error: 'title_required', message: 'Give the song a title.' };
    const sections = (Array.isArray(input.sections) ? input.sections : []).slice(0, 40).map((s, i) => ({
      id: cleanString(String(s?.id || ''), 120) || newLibraryId('sec') + '_' + i,
      name: cleanString(s?.name, 80) || 'Section ' + (i + 1),
      type: cleanString(s?.type, 30) || 'verse',
      lyrics: cleanString(s?.lyrics, 20000)
    }));
    return {
      row: {
        id: newLibraryId('song'),
        title,
        artist: cleanString(input.artist, 200).trim() || 'Church Worship Team',
        key: cleanString(input.key, 20).trim(),
        tempo: cleanString(input.tempo, 30).trim(),
        ccli: cleanString(input.ccli, 30).trim(),
        tags: cleanStringList(input.tags),
        sections
      }
    };
  }
  if (resource === 'service-items') {
    const title = cleanString(input.title, 200).trim();
    if (!title) return { error: 'title_required', message: 'Give the service moment a title.' };
    return {
      row: {
        id: newLibraryId('item'),
        title,
        time: cleanString(input.time, 30).trim(),
        type: cleanString(input.type, 60).trim() || 'Service moment',
        duration: cleanString(input.duration, 30).trim() || '10m',
        notes: cleanString(input.notes, 2000),
        status: cleanString(input.status, 40).trim() || 'Ready'
      }
    };
  }
  if (resource === 'announcements') {
    const title = cleanString(input.title, 200).trim();
    if (!title) return { error: 'title_required', message: 'Give the announcement a title.' };
    const now = new Date().toISOString();
    return {
      row: {
        id: newLibraryId('ann'),
        title,
        body: cleanString(input.body, 5000),
        inTicker: input.inTicker === true,
        createdAt: now,
        updatedAt: now
      }
    };
  }
  if (resource === 'custom-scriptures') {
    const reference = cleanString(input.reference, 120).trim();
    const text = cleanString(input.text, 10000).trim();
    if (!reference || !text) {
      return { error: 'reference_and_text_required', message: 'A custom scripture needs its reference and its text.' };
    }
    return {
      row: {
        id: newLibraryId('cs'),
        reference,
        translation: cleanString(input.translation, 40).trim() || 'Custom',
        language: cleanString(input.language, 40).trim(),
        text,
        notes: cleanString(input.notes, 2000),
        tags: cleanStringList(input.tags),
        copyright: 'Church Custom Entry'
      }
    };
  }
  return { error: 'unknown_resource', message: 'That library cannot be written through the developer API.' };
}

/**
 * Route handler for /api/v1/developer/*. Called from server.js with the
 * server's json/readBody helpers and the ScrinusMeet room callbacks
 * (rooms live in server.js memory; this module never reaches into it).
 * Returns true when the route was handled.
 */
async function handleDeveloperApi(req, res, pathname, parsedUrl, { json, readBody, meetings }) {
  if (!pathname.startsWith('/api/v1/developer')) return false;

  const fail = (status, error, message, extra = {}) => {
    json(res, status, { ok: false, error, message, ...extra });
    return true;
  };

  if (state !== 'ready') {
    return fail(503, 'accounts_not_configured',
      'The developer API needs a church account, and accounts are not configured on this server yet.');
  }

  try {
    // ---- Key authentication -------------------------------------------------
    const bearer = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
    const presented = (bearer ? bearer[1].trim() : '') || String(req.headers['x-api-key'] || '').trim();
    if (!presented) {
      const ipHit = developerRateLimiter.hit('ip:' + clientIp(req), 120);
      if (!ipHit.allowed) {
        res.setHeader('Retry-After', String(ipHit.retryAfterSeconds));
        return fail(429, 'rate_limited', 'Too many requests — wait a moment and try again.');
      }
      return fail(401, 'api_key_required',
        'Send your church API key as "Authorization: Bearer <key>" or in the X-Api-Key header. Keys are created in Admin → Integrations.');
    }
    if (!looksLikeDeveloperKey(presented)) {
      const ipHit = developerRateLimiter.hit('ip:' + clientIp(req), 120);
      if (!ipHit.allowed) {
        res.setHeader('Retry-After', String(ipHit.retryAfterSeconds));
        return fail(429, 'rate_limited', 'Too many requests — wait a moment and try again.');
      }
      return fail(401, 'invalid_api_key', 'That API key is not recognised. Check the key, or create a new one in Admin → Integrations.');
    }
    const { rows: keyRows } = await pool.query(
      `SELECT k.id, k.account_id, k.name, k.key_prefix, k.scopes, k.revoked_at,
              a.name AS account_name, a.plan, a.status, a.created_at AS account_created_at
         FROM api_keys k JOIN accounts a ON a.id = k.account_id
        WHERE k.key_hash = $1`,
      [hashDeveloperKey(presented)]
    );
    const key = keyRows[0];
    if (!key || key.revoked_at) {
      const ipHit = developerRateLimiter.hit('ip:' + clientIp(req), 120);
      if (!ipHit.allowed) {
        res.setHeader('Retry-After', String(ipHit.retryAfterSeconds));
        return fail(429, 'rate_limited', 'Too many requests — wait a moment and try again.');
      }
      return fail(401, 'invalid_api_key', 'That API key is not recognised, or it has been revoked. Create a new one in Admin → Integrations.');
    }
    if (key.status !== 'active') {
      return fail(403, 'account_suspended', 'This church account is suspended, so its API keys are paused.');
    }
    const scopes = normaliseDeveloperScopes(key.scopes);
    const plan = String(key.plan || 'free').toLowerCase();
    const rank = developerPlanRank(plan);

    // ---- Rate limit (per key, by plan) --------------------------------------
    const limit = developerRateLimit(plan);
    const hit = developerRateLimiter.hit('key:' + key.id, limit);
    res.setHeader('X-RateLimit-Limit', String(hit.limit));
    res.setHeader('X-RateLimit-Remaining', String(hit.remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(hit.resetAt / 1000)));
    if (!hit.allowed) {
      res.setHeader('Retry-After', String(hit.retryAfterSeconds));
      return fail(429, 'rate_limited',
        `This key has reached its limit of ${limit} requests a minute. Wait ${hit.retryAfterSeconds} seconds and try again.`,
        { retryAfterSeconds: hit.retryAfterSeconds });
    }

    // Last-used stamp, written at most once a minute per key.
    const nowMs = Date.now();
    if (nowMs - (developerLastUsedWrites.get(key.id) || 0) > 60_000) {
      if (developerLastUsedWrites.size > 5000) developerLastUsedWrites.clear();
      developerLastUsedWrites.set(key.id, nowMs);
      pool.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [key.id]).catch(() => {});
    }

    const isWrite = req.method !== 'GET' && req.method !== 'HEAD';
    if (!scopes.includes('read')) {
      return fail(403, 'insufficient_scope', 'This key has no read access.');
    }
    if (isWrite && !scopes.includes('write')) {
      return fail(403, 'insufficient_scope',
        'This key can only read. Create a key with write access in Admin → Integrations to make changes.');
    }
    if (isWrite && rank < DEVELOPER_WRITE_MIN_RANK) {
      return fail(403, 'plan_upgrade_required',
        'Writing through the developer API is included from the Standard plan. Your church is on the Free plan — reads keep working, and nothing you have stored is locked away.',
        { currentPlan: plan, requiredPlan: 'standard' });
    }

    const route = pathname.replace(/^\/api\/v1\/developer\/?/, '').replace(/\/+$/, '');

    // ---- Church profile + key info ------------------------------------------
    if (req.method === 'GET' && route === 'church') {
      return json(res, 200, {
        ok: true,
        church: {
          id: key.account_id,
          name: key.account_name,
          plan,
          status: key.status,
          createdAt: key.account_created_at
        }
      }), true;
    }
    if (req.method === 'GET' && route === 'key') {
      return json(res, 200, {
        ok: true,
        key: { name: key.name, keyPrefix: key.key_prefix, scopes },
        church: { id: key.account_id, name: key.account_name, plan },
        rateLimit: { requestsPerMinute: limit }
      }), true;
    }

    // ---- Scrinus Bible --------------------------------------------------------
    if (req.method === 'GET' && route === 'bible/lookup') {
      const translation = normaliseBibleTranslation(parsedUrl.searchParams.get('translation'));
      if (!translation) {
        return fail(400, 'unknown_translation', 'Scrinus Bible carries WEB and KJV. Ask for one of those — another translation is never substituted silently.');
      }
      const parsed = parseBibleReference(parsedUrl.searchParams.get('reference') || '');
      if (!parsed) {
        return fail(400, 'invalid_reference', 'Send a reference like "John 3:16", "John 3:16-18" or "Psalms 23".');
      }
      const found = lookupBible(parsed, translation);
      if (found === 'unavailable') {
        return fail(503, 'bible_unavailable', 'The Bible text is not available on this server right now.');
      }
      if (!found) {
        return fail(404, 'verse_not_found', 'That reference is not in the Bible text — check the book, chapter and verse numbers.');
      }
      return json(res, 200, { ok: true, ...found }), true;
    }
    if (req.method === 'GET' && route === 'bible/search') {
      const translation = normaliseBibleTranslation(parsedUrl.searchParams.get('translation'));
      if (!translation) {
        return fail(400, 'unknown_translation', 'Scrinus Bible carries WEB and KJV. Ask for one of those — another translation is never substituted silently.');
      }
      const q = String(parsedUrl.searchParams.get('q') || '').trim();
      if (q.length < 2) return fail(400, 'query_too_short', 'Search for at least two characters.');
      const { limit: pageLimit } = developerPagination(parsedUrl);
      const found = searchBible(q, translation, Math.min(pageLimit, 25));
      if (found === 'unavailable') {
        return fail(503, 'bible_unavailable', 'The Bible text is not available on this server right now.');
      }
      return json(res, 200, { ok: true, query: q, translation, results: found }), true;
    }

    // ---- Stream readiness (Standard+, configured state only) -----------------
    if (req.method === 'GET' && route === 'stream-status') {
      if (rank < DEVELOPER_WRITE_MIN_RANK) {
        return fail(403, 'plan_upgrade_required',
          'Live streaming — and checking stream readiness through the API — is included from the Standard plan. Your church is on the Free plan.',
          { currentPlan: plan, requiredPlan: 'standard' });
      }
      const destinations = await readStreamKeys(key.account_id);
      const stateById = streamKeysState(destinations);
      return json(res, 200, {
        ok: true,
        plan,
        streamingIncluded: true,
        destinations: STREAM_DESTINATION_IDS.map((id) => ({
          id,
          label: STREAM_DESTINATION_LABELS[id] || id,
          configured: !!stateById[id]?.configured
        }))
      }), true;
    }

    // ---- ScrinusMeet rooms -----------------------------------------------------
    if (route === 'meetings' && req.method === 'GET') {
      const rooms = meetings && typeof meetings.listForAccount === 'function'
        ? meetings.listForAccount(key.account_id)
        : [];
      return json(res, 200, { ok: true, meetings: rooms }), true;
    }
    if (route === 'meetings' && req.method === 'POST') {
      if (!meetings || typeof meetings.createForAccount !== 'function') {
        return fail(503, 'meetings_unavailable', 'ScrinusMeet rooms cannot be created from this server right now.');
      }
      const body = await readBody(req);
      const name = cleanString(body?.name, 80).trim() || 'SCRINUS Meeting';
      const room = meetings.createForAccount(key.account_id, { name, lobby: body?.lobby === true });
      if (!room) return fail(503, 'meetings_full', 'The meeting house is full right now — try again in a few minutes.');
      // joinUrl is built only from a recognised Scrinus host, never a
      // caller-spoofed Host header (L4).
      const rawHost = String(req.headers.host || '').toLowerCase();
      const hostOk = /^(scrinus\.brandavox\.com|scrinus\.vercel\.app|scrinus\.onrender\.com|localhost(:\d+)?|127\.\d+\.\d+\.\d+(:\d+)?)$/.test(rawHost);
      const proto = rawHost.startsWith('localhost') || rawHost.startsWith('127.') ? 'http' : 'https';
      const host = hostOk ? rawHost : '';
      return json(res, 201, {
        ok: true,
        meeting: {
          ...room,
          joinUrl: host ? `${proto}://${host}${room.joinPath}` : room.joinPath
        }
      }), true;
    }

    // ---- Library stores ---------------------------------------------------------
    const parts = route.split('/').filter(Boolean);
    const resource = parts[0] || '';
    const storeKey = DEVELOPER_STORES[resource];
    if (storeKey) {
      const itemId = parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : null;

      if (req.method === 'GET' && !itemId) {
        const rows = sanitiseStoreRows(storeKey, await readStorePayload(key.account_id, storeKey));
        let filtered = rows;
        const q = String(parsedUrl.searchParams.get('q') || '').trim().toLowerCase();
        if (q) {
          filtered = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
        }
        if (resource === 'service-items') {
          filtered = filtered.slice().sort((a, b) =>
            ((a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)));
        }
        const { limit: pageLimit, offset } = developerPagination(parsedUrl);
        return json(res, 200, {
          ok: true,
          [resource.replace(/-/g, '_')]: filtered.slice(offset, offset + pageLimit),
          total: filtered.length,
          limit: pageLimit,
          offset
        }), true;
      }

      if (req.method === 'GET' && itemId) {
        const payload = await readStorePayload(key.account_id, storeKey);
        const raw = (Array.isArray(payload) ? payload : []).find(
          (r) => r && String(r.id || r.reference || '') === itemId
        );
        if (!raw) return fail(404, 'not_found', 'Nothing with that id is in this church library.');
        const item = resource === 'songs'
          ? sanitiseSong(raw, { includeSections: true })
          : sanitiseStoreRows(storeKey, [raw])[0];
        if (!item) return fail(404, 'not_found', 'Nothing with that id is in this church library.');
        return json(res, 200, { ok: true, item }), true;
      }

      if (req.method === 'POST' && !itemId) {
        if (resource === 'media') {
          return fail(400, 'media_read_only',
            'Media files live on the church computer that imported them, so the API lists media metadata only. Import media in the app.');
        }
        const body = await readBody(req);
        const built = buildDeveloperRow(resource, body);
        if (built.error) return fail(400, built.error, built.message);
        let appended = null;
        const next = await writeStorePayload(key.account_id, storeKey, (rows) => {
          if (rows.length >= 10000) return null;
          if (resource === 'service-items') {
            const maxOrder = rows.reduce((m, r) => Math.max(m, Number.isFinite(Number(r?.order)) ? Number(r.order) : -1), -1);
            built.row.order = maxOrder + 1;
          }
          rows.push(built.row);
          appended = built.row;
          return rows;
        });
        if (!next) return fail(400, 'library_too_large', 'This library is full for API writes. Tidy it in the app first.');
        const item = resource === 'songs'
          ? sanitiseSong(appended, { includeSections: true })
          : sanitiseStoreRows(storeKey, [appended])[0];
        return json(res, 201, { ok: true, item }), true;
      }

      if (req.method === 'DELETE' && itemId) {
        if (resource === 'media') {
          return fail(400, 'media_read_only',
            'Media files live on the church computer that imported them, so the API lists media metadata only. Remove media in the app.');
        }
        let removed = false;
        await writeStorePayload(key.account_id, storeKey, (rows) => {
          const kept = rows.filter((r) => {
            const match = r && String(r.id || r.reference || '') === itemId;
            if (match) removed = true;
            return !match;
          });
          return removed ? kept : null;
        });
        if (!removed) return fail(404, 'not_found', 'Nothing with that id is in this church library.');
        return json(res, 200, { ok: true, deleted: itemId }), true;
      }

      return fail(405, 'method_not_allowed', 'That method is not supported on this route.');
    }

    return fail(404, 'unknown_developer_route',
      'That developer route does not exist. The full list is on the developers page.');
  } catch (err) {
    if (err && err.message === 'body_too_large') return fail(413, 'body_too_large', 'That request body is too large.');
    if (err && err.message === 'invalid_json') return fail(400, 'invalid_json', 'That request body is not valid JSON.');
    console.error('[SCRINUS Developer API] request failed:', err && err.message);
    return fail(500, 'api_error', 'Something went wrong on our side. Try again in a moment.');
  }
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
      const phone = normalisePhone(body.phone);
      const pin = String(body.pin || '');
      const securityQuestion = String(body.securityQuestion || '').trim().slice(0, 200);
      const securityAnswer = normaliseAnswer(body.securityAnswer);
      if (authThrottleKey('email:' + email)) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      if (phone && (phone.length < 7 || phone.length > 15)) return json(res, 400, { ok: false, error: 'invalid_phone', message: 'Check the phone number, or leave it blank.' }), true;
      if (pin && !isValidPin(pin)) return json(res, 400, { ok: false, error: 'invalid_pin', message: 'PIN must be 4 to 6 digits, or leave it blank.' }), true;
      if (pin && !phone) return json(res, 400, { ok: false, error: 'phone_required_for_pin', message: 'Add your phone number to use a PIN.' }), true;
      if ((securityQuestion && securityAnswer.length < 2) || (!securityQuestion && securityAnswer)) return json(res, 400, { ok: false, error: 'security_question_incomplete', message: 'Give both a security question and its answer, or leave both blank.' }), true;
      if (churchName.length < 2 || churchName.length > 120) return json(res, 400, { ok: false, error: 'church_name_required' }), true;
      if (name.length < 2 || name.length > 120) return json(res, 400, { ok: false, error: 'name_required' }), true;
      if (!isPlausibleEmail(email)) return json(res, 400, { ok: false, error: 'invalid_email' }), true;
      if (password.length < 8) return json(res, 400, { ok: false, error: 'password_too_short', message: 'Use at least 8 characters.' }), true;

      const taken = await pool.query(
        'SELECT id, email, name, email_confirmed_at, is_platform_admin FROM users WHERE email = $1', [email]
      );
      if (taken.rows.length && (taken.rows[0].email_confirmed_at || taken.rows[0].is_platform_admin)) {
        return json(res, 409, { ok: false, error: 'email_already_registered' }), true;
      }
      if (taken.rows.length) {
        // Registered but never confirmed: nothing is overwritten, a
        // fresh code goes to the account's own email (one a minute)
        // and the confirm screen takes over.
        const delivery = await issueConfirmationCodeThrottled(taken.rows[0], clientIp(req), 'email_code_resend_requested');
        return json(res, 201, {
          ok: true,
          user: { email, name: taken.rows[0].name },
          confirmation: confirmationPayload(delivery),
          message: confirmationMessage(delivery),
          session: null
        }), true;
      }

      const passwordHash = await hashPassword(password);
      const pinHash = pin ? await hashPassword(pin) : null;
      const securityAnswerHash = securityAnswer ? await hashPassword(securityAnswer) : null;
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
          'INSERT INTO users (id, email, password_hash, name, phone, pin_hash, security_question, security_answer_hash, email_confirmed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL)',
          [userId, email, passwordHash, name, phone || null, pinHash, securityQuestion || null, securityAnswerHash]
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
      // No session until the emailed code verifies.
      const delivery = await issueConfirmationCode(
        { id: userId, email, name }, clientIp(req), 'email_code_issued'
      );
      return json(res, 201, {
        ok: true,
        user: { email, name },
        confirmation: confirmationPayload(delivery),
        message: confirmationMessage(delivery),
        session: null
      }), true;
    }

    if (req.method === 'POST' && pathname === '/api/v1/accounts/login') {
      if (authThrottle(clientIp(req))) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const body = await readBody(req);
      const email = normaliseEmail(body.email);
      const password = String(body.password || '');
      // Per-email bucket as well as per-IP (L1): distributed guessing
      // against one account is throttled even from rotating IPs.
      if (authThrottleKey('email:' + email)) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const loginLock = lockoutRetryAfterSeconds('email:' + email);
      if (loginLock) return lockoutResponse(res, json, loginLock);
      const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
      const user = rows[0];
      // Always run a verify (against a dummy hash when the email is unknown)
      // so the response time does not reveal which emails exist.
      const ok = await verifyPassword(password, user ? user.password_hash : 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==');
      if (!user || !ok) {
        recordAuthFailure('email:' + email);
        if (user && user.is_platform_admin) {
          await auditAuth(user.id, email, 'platform_admin_login_failed', clientIp(req));
        }
        return json(res, 401, { ok: false, error: 'invalid_credentials' }), true;
      }
      clearAuthFailures('email:' + email);
      if (user.is_platform_admin) {
        await auditAuth(user.id, email, 'platform_admin_login_succeeded', clientIp(req));
      }
      if (!user.email_confirmed_at && !user.is_platform_admin) {
        let delivery = 'not_accepted';
        try {
          delivery = await issueConfirmationCodeThrottled(user, clientIp(req), 'email_code_resend_requested');
        } catch (err) {
          console.error('[SCRINUS Accounts] login confirm-code stage failed:', err && err.stack || err);
        }
        return emailNotConfirmed(res, json, user, delivery);
      }
      try {
        const session = await createSession(user.id);
        return json(res, 200, { ...(await mePayload(user)), session }), true;
      } catch (err) {
        console.error('[SCRINUS Accounts] login session stage failed:', err && err.stack || err);
        return json(res, 500, { ok: false, error: 'accounts_error', message: 'Sign-in hit a problem on our side. Wait a moment and try again.' }), true;
      }
    }

    // ---- Phone + PIN sign-in (owner, 2026-12-14) ---------------------------
    // Real auth: phone (digits-only) + PIN verified against its scrypt
    // hash. Same throttles as email login (per-IP and per-phone), dummy
    // verify for unknown numbers, one generic error either way.
    if (req.method === 'POST' && pathname === '/api/v1/accounts/login-phone') {
      if (authThrottle(clientIp(req))) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const body = await readBody(req);
      const phone = normalisePhone(body.phone);
      const pin = String(body.pin || '');
      if (authThrottleKey('phone:' + phone)) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const pinLock = lockoutRetryAfterSeconds('phone:' + phone);
      if (pinLock) return lockoutResponse(res, json, pinLock);
      const { rows } = phone ? await pool.query('SELECT * FROM users WHERE phone = $1 AND pin_hash IS NOT NULL', [phone]) : { rows: [] };
      let matched = null;
      for (const row of rows) {
        if (await verifyPassword(pin, row.pin_hash)) { matched = row; break; }
      }
      if (!rows.length) await verifyPassword(pin, DUMMY_HASH);
      if (!matched) {
        recordAuthFailure('phone:' + phone);
        return json(res, 401, { ok: false, error: 'invalid_credentials', message: 'That phone number and PIN do not match. Check them and try again.' }), true;
      }
      clearAuthFailures('phone:' + phone);
      if (!matched.email_confirmed_at && !matched.is_platform_admin) {
        const delivery = await issueConfirmationCodeThrottled(matched, clientIp(req), 'email_code_resend_requested');
        return emailNotConfirmed(res, json, matched, delivery);
      }
      const session = await createSession(matched.id);
      return json(res, 200, { ...(await mePayload(matched)), session }), true;
    }

    // ---- Security-question recovery (owner, 2026-12-14) -------------------
    // The question is shown only for accounts that set one; the answer
    // is verified against its scrypt hash, throttled per IP + per email.
    // A correct answer sets a new password and revokes every session.
    // Email reset above remains the primary recovery road.
    if (req.method === 'POST' && pathname === '/api/v1/accounts/recover/question') {
      if (authThrottle(clientIp(req))) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const body = await readBody(req);
      const email = normaliseEmail(body.email);
      if (authThrottleKey('recover:' + email)) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const recoverQuestionLock = lockoutRetryAfterSeconds('recover:' + email);
      if (recoverQuestionLock) return lockoutResponse(res, json, recoverQuestionLock);
      const { rows } = isPlausibleEmail(email)
        ? await pool.query('SELECT security_question FROM users WHERE email = $1', [email])
        : { rows: [] };
      const question = rows.length ? rows[0].security_question : null;
      return json(res, 200, { ok: true, question: question || null }), true;
    }
    if (req.method === 'POST' && pathname === '/api/v1/accounts/recover/answer') {
      if (authThrottle(clientIp(req))) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const body = await readBody(req);
      const email = normaliseEmail(body.email);
      const answer = normaliseAnswer(body.answer);
      const password = String(body.password || '');
      if (authThrottleKey('recover:' + email)) return json(res, 429, { ok: false, error: 'too_many_attempts' }), true;
      const recoverLock = lockoutRetryAfterSeconds('recover:' + email);
      if (recoverLock) return lockoutResponse(res, json, recoverLock);
      if (password.length < 8) return json(res, 400, { ok: false, error: 'password_too_short', message: 'Use at least 8 characters.' }), true;
      const { rows } = isPlausibleEmail(email)
        ? await pool.query('SELECT id, security_answer_hash FROM users WHERE email = $1', [email])
        : { rows: [] };
      const ok = await verifyPassword(answer, rows.length && rows[0].security_answer_hash ? rows[0].security_answer_hash : DUMMY_HASH);
      if (!rows.length || !rows[0].security_answer_hash || !ok) {
        recordAuthFailure('recover:' + email);
        await auditAuth(rows.length ? rows[0].id : null, email, 'security_answer_recovery_failed', clientIp(req));
        return json(res, 401, { ok: false, error: 'invalid_credentials', message: 'That answer does not match our records. Check it and try again, or use the email reset link.' }), true;
      }
      clearAuthFailures('recover:' + email);
      await auditAuth(rows[0].id, email, 'security_answer_recovery_succeeded', clientIp(req));
      await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(password), rows[0].id]);
      await pool.query('DELETE FROM sessions WHERE user_id = $1', [rows[0].id]);
      return json(res, 200, { ok: true, message: 'Your password has been reset. Sign in with your new password.' }), true;
    }

    // ---- Registration confirmation code (owner, 2026-12-14) --------------
    if (req.method === 'POST' && pathname === '/api/v1/accounts/verify-email-code') {
      if (authThrottleKey('verify-code-ip:' + clientIp(req), 20, 15 * 60 * 1000)) {
        return json(res, 429, { ok: false, error: 'too_many_attempts', message: 'Too many code attempts. Please wait a while, then enter the newest code or resend one.' }), true;
      }
      const body = await readBody(req);
      const email = normaliseEmail(body.email);
      const code = String(body.code || '').trim();
      if (authThrottleKey('verify-code:' + email, 10, 15 * 60 * 1000)) {
        return json(res, 429, { ok: false, error: 'too_many_attempts', message: 'Too many code attempts for this account. Please wait a while, then enter the newest code or resend one.' }), true;
      }
      const uniform = {
        ok: false,
        error: 'code_incorrect_or_expired',
        message: 'That code is incorrect or has expired. Codes last about one hour and only the newest code works. Check the newest email, or resend a new code. If you already confirmed, sign in instead.'
      };
      const { rows } = isPlausibleEmail(email) && /^\d{6}$/.test(code)
        ? await pool.query('SELECT * FROM users WHERE email = $1', [email])
        : { rows: [] };
      const user = rows[0] || null;
      let verified = false;
      if (user && !user.email_confirmed_at && !user.is_platform_admin) {
        const conf = (await pool.query(
          'SELECT * FROM email_confirmations WHERE user_id = $1', [user.id]
        )).rows[0];
        if (conf && new Date(conf.expires_at).getTime() > Date.now() && conf.attempts < CONFIRMATION_MAX_ATTEMPTS) {
          // Claim the attempt atomically before checking the code.
          const claimed = await pool.query(
            'UPDATE email_confirmations SET attempts = attempts + 1 WHERE user_id = $1 AND attempts < $2 RETURNING attempts',
            [user.id, CONFIRMATION_MAX_ATTEMPTS]
          );
          if (claimed.rows.length) {
            const expected = Buffer.from(hashConfirmationCode(user.id, email, code), 'utf8');
            const stored = Buffer.from(String(conf.code_hash), 'utf8');
            verified = expected.length === stored.length && crypto.timingSafeEqual(expected, stored);
          }
        }
      }
      if (!verified || !user) {
        await auditAuth(user?.id, email, 'email_code_verify_failed', clientIp(req));
        return json(res, 401, uniform), true;
      }
      await pool.query('UPDATE users SET email_confirmed_at = now() WHERE id = $1', [user.id]);
      await pool.query('DELETE FROM email_confirmations WHERE user_id = $1', [user.id]);
      await auditAuth(user.id, email, 'email_confirmed_code', clientIp(req), { method: 'email_code' });
      const session = await createSession(user.id);
      return json(res, 200, { ...(await mePayload({ ...user, email_confirmed_at: new Date() })), session }), true;
    }
    if (req.method === 'POST' && pathname === '/api/v1/accounts/resend-confirmation') {
      if (authThrottleKey('resend-code-ip:' + clientIp(req), 10, 60 * 60 * 1000)) {
        return json(res, 429, { ok: false, error: 'too_many_attempts', message: 'Too many resend requests. Please wait before asking for another code.', resend_after_seconds: 60 }), true;
      }
      const body = await readBody(req);
      const email = normaliseEmail(body.email);
      if (authThrottleKey('resend-code-cooldown:' + email, 1, 60 * 1000)) {
        return json(res, 429, { ok: false, error: 'too_many_attempts', message: 'A code was sent recently. Please wait for the countdown, and check spam before resending.', resend_after_seconds: 60 }), true;
      }
      if (authThrottleKey('resend-code-hourly:' + email, 5, 60 * 60 * 1000)) {
        return json(res, 429, { ok: false, error: 'too_many_attempts', message: 'The resend limit for this hour is reached. Please use the newest code in your email, or try again later.', resend_after_seconds: 60 }), true;
      }
      if (isPlausibleEmail(email)) {
        const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        const user = rows[0];
        if (user && !user.email_confirmed_at && !user.is_platform_admin) {
          await issueConfirmationCode(user, clientIp(req), 'email_code_resend_requested');
        }
      }
      return json(res, 200, {
        ok: true,
        delivery: 'accepted',
        resend_after_seconds: 60,
        expires_in_seconds: CONFIRMATION_TTL_MS / 1000,
        message: 'If that account is still waiting for confirmation, a new code is on its way. Check your inbox and spam; only the newest code works.'
      }), true;
    }

    // ---- Password reset (security audit 2026-12-13, M4) -------------------
    // Request always answers the same way whether or not the email
    // exists (no enumeration). The token is hashed at rest, single-use,
    // and expires in an hour; confirming revokes every session.
    // Owner finding 2026-12-15: the reset click appeared to do
    // nothing and no email arrived, while the screen still promised
    // one. Two honest fixes: (1) when the mailer is not configured
    // at all, say so plainly to EVERYONE (a system state, not an
    // account state, so nothing is enumerated) instead of promising
    // an email that cannot be sent; (2) every request is audited
    // with its delivery outcome, so a provider refusal is visible
    // in the record instead of vanishing into a console line.
    // Reset also gets its OWN throttle buckets: it previously
    // shared the sign-in IP bucket, so a few failed sign-ins could
    // silently lock the reset door behind a generic 429.
    if (req.method === 'POST' && pathname === '/api/v1/accounts/password-reset/request') {
      if (!mailerConfigured()) {
        return json(res, 503, {
          ok: false,
          error: 'email_unavailable',
          message: 'Password reset email is unavailable right now. If you set a security question on your account, answer it below instead.'
        }), true;
      }
      if (authThrottleKey('reset-ip:' + clientIp(req), 10, 60 * 60 * 1000)) {
        return json(res, 429, { ok: false, error: 'too_many_attempts', message: 'Too many reset requests in a short time. Wait a few minutes and try again.' }), true;
      }
      const body = await readBody(req);
      const email = normaliseEmail(body.email);
      if (authThrottleKey('reset:' + email, 5, 60 * 60 * 1000)) {
        return json(res, 429, { ok: false, error: 'too_many_attempts', message: 'Too many reset requests for that email. Please use the newest reset link in your inbox, or wait and try again.' }), true;
      }
      const generic = { ok: true, message: 'If that email has a Scrinus account, a password reset link is on its way.' };
      if (!isPlausibleEmail(email)) return json(res, 200, generic), true;
      const { rows } = await pool.query('SELECT id, name FROM users WHERE email = $1', [email]);
      if (rows.length) {
        const token = crypto.randomBytes(32).toString('base64url');
        await pool.query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [rows[0].id]);
        await pool.query(
          'INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval \'1 hour\')',
          [sha256Hex(token), rows[0].id]
        );
        const resetUrl = `https://scrinus.brandavox.com/app.html#reset=${encodeURIComponent(token)}`;
        const safeName = String(rows[0].name || 'there').replace(/[<>&"]/g, '');
        const result = await sendMail({
          to: email,
          subject: 'Reset your Scrinus password',
          text: `Hello ${rows[0].name || 'there'},\n\nSomeone asked to reset the password for this Scrinus account. Open this link within one hour to choose a new password:\n\n${resetUrl}\n\nThe link can only be used once, and only the newest reset link works. If this was not you, ignore this email — your password stays as it is.\n\nScrinus by Brandavox`,
          html: scrinusEmailHtml({
            title: 'Reset your password',
            bodyHtml: `<p>Hello ${safeName},</p><p>Someone asked to reset the password for this Scrinus account. Tap the button below within one hour to choose a new password.</p><p style="text-align:center;margin:26px 0"><a href="${resetUrl}" style="display:inline-block;background:linear-gradient(90deg,#38B6FF,#7C5CFF);color:#ffffff;font-weight:800;text-decoration:none;padding:14px 30px;border-radius:14px">Choose a new password</a></p><p>The link can only be used once, and only the newest reset link works. If the button does not open, copy this address into your browser:</p><p style="word-break:break-all;font-size:13px">${resetUrl}</p><p>If this was not you, ignore this email — your password stays as it is.</p>`
          })
        });
        const delivery = result.sent ? 'accepted' : 'not_accepted';
        if (!result.sent) console.error('[SCRINUS Accounts] Password reset email could not be sent:', result.reason, result.status || '');
        await auditAuth(rows[0].id, email, 'password_reset_requested', clientIp(req), {
          delivery,
          ...(result.sent ? {} : { reason: result.reason || 'unknown', ...(result.status ? { status: result.status } : {}) })
        });
      }
      return json(res, 200, generic), true;
    }
    if (req.method === 'POST' && pathname === '/api/v1/accounts/password-reset/confirm') {
      if (authThrottleKey('reset-confirm-ip:' + clientIp(req), 20, 60 * 60 * 1000)) {
        return json(res, 429, { ok: false, error: 'too_many_attempts', message: 'Too many attempts in a short time. Wait a few minutes and try again.' }), true;
      }
      const body = await readBody(req);
      const token = String(body.token || '');
      const password = String(body.password || '');
      if (password.length < 8) return json(res, 400, { ok: false, error: 'password_too_short', message: 'Use at least 8 characters.' }), true;
      const { rows } = await pool.query(
        'SELECT user_id FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()',
        [sha256Hex(token)]
      );
      if (!rows.length) return json(res, 400, { ok: false, error: 'reset_link_invalid', message: 'This reset link is invalid or has expired. Ask for a new one from the sign-in screen.' }), true;
      const passwordHash = await hashPassword(password);
      await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, rows[0].user_id]);
      await pool.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [rows[0].user_id]);
      await pool.query('DELETE FROM sessions WHERE user_id = $1', [rows[0].user_id]);
      const { rows: userRows } = await pool.query('SELECT email FROM users WHERE id = $1', [rows[0].user_id]);
      await auditAuth(rows[0].user_id, userRows[0]?.email || '', 'password_reset_completed', clientIp(req), { method: 'email_link' });
      return json(res, 200, { ok: true, message: 'Your password has been reset. Sign in with your new password.' }), true;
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

    // Password change (M4): proves the current password, then revokes
    // every OTHER session so a stolen token dies with the change.
    if (req.method === 'POST' && pathname === '/api/v1/accounts/password/change') {
      const body = await readBody(req);
      const current = String(body.currentPassword || '');
      const next = String(body.newPassword || '');
      if (next.length < 8) return json(res, 400, { ok: false, error: 'password_too_short', message: 'Use at least 8 characters.' }), true;
      const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
      const ok = rows.length && await verifyPassword(current, rows[0].password_hash);
      if (!ok) return json(res, 401, { ok: false, error: 'invalid_credentials', message: 'Your current password is not correct.' }), true;
      await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(next), user.id]);
      const header = req.headers.authorization || '';
      const token = (header.match(/^Bearer\s+(.+)$/i) || [])[1];
      if (token) {
        await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [user.id, sha256Hex(token.trim())]);
      } else {
        await pool.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
      }
      return json(res, 200, { ok: true, message: 'Your password has been changed. Other devices have been signed out.' }), true;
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
        if (account.status !== 'active') return json(res, 403, { ok: false, error: 'account_suspended' }), true;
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
            await client.query('INSERT INTO users (id, email, password_hash, name, email_confirmed_at) VALUES ($1,$2,$3,$4,now())', [member.id, memberEmail, passwordHash, memberName]);
            await client.query('INSERT INTO memberships (user_id, account_id, role) VALUES ($1,$2,$3)', [member.id, accountId, memberRole]);
            await client.query('COMMIT');
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          } finally {
            client.release();
          }
        }
        // M2 mitigation: the added person is told, by email when the
        // mailer is live, that they were added and by which church —
        // no silent account creation or membership. (A full invite/
        // accept flow remains an owner decision; see audit M2.)
        sendMail({
          to: memberEmail,
          subject: `You have been added to ${account.name} on Scrinus`,
          text: `Hello ${memberName},\n\n${user.email} added you to the church workspace "${account.name}" on Scrinus as ${memberRole}.\n\nSign in at https://scrinus.brandavox.com/app.html with this email address. If you did not expect this, you can ignore this email and ask the church admin to remove you.\n\nScrinus by Brandavox`
        }).catch(() => {});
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
      const syncAccount = await getAccount(accountId);
      if (syncAccount && syncAccount.status !== 'active') return json(res, 403, { ok: false, error: 'account_suspended' }), true;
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
      // M3: validate the payload shape and clamp the client stamp.
      // Library stores are arrays of row objects; the settings store is
      // one object. A far-future updatedAt previously blocked every
      // legitimate later write for that store forever.
      const payload = body.payload ?? [];
      if (storeKey === 'settings') {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return json(res, 400, { ok: false, error: 'invalid_payload', message: 'The settings store must sync as one object.' }), true;
        }
      } else if (!Array.isArray(payload) || payload.length > 50000 ||
                 payload.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
        return json(res, 400, { ok: false, error: 'invalid_payload', message: 'This store must sync as a list of records.' }), true;
      }
      const claimed = body.updatedAt && !Number.isNaN(Date.parse(body.updatedAt)) ? new Date(body.updatedAt) : new Date();
      const maxStamp = Date.now() + 5 * 60 * 1000; // small clock-skew allowance
      const incoming = claimed.getTime() > maxStamp ? new Date() : claimed;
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
              OR account_data.updated_at > now() + interval '5 minutes'
         RETURNING payload, updated_at, server_updated_at`,
        [accountId, storeKey, JSON.stringify(payload), incoming]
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
      const destAccount = await getAccount(accountId);
      if (destAccount && destAccount.status !== 'active') return json(res, 403, { ok: false, error: 'account_suspended' }), true;
      const destinations = await readStreamKeys(accountId);
      const view = streamDestinationsForChurch(destinations);
      // L9: custom ingest URLs can embed a stream key. Viewers never
      // stream, so they get configured state only; operators and above
      // keep the URLs the Studio needs.
      if (membership.role === 'viewer') {
        for (const id of STREAM_DESTINATION_IDS) view[id].rtmp = '';
      }
      return json(res, 200, { ok: true, destinations: view }), true;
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

    // ---- Developer API keys (church owner/admin, 2026-12-13) -----------------
    // A church's own keys for the public developer API, managed from
    // Admin → Integrations beside its stream keys. Authorisation is the
    // caller's own membership — no platform-admin path, the same rule
    // as stream keys. The secret is returned exactly once, at creation;
    // lists carry name, prefix, scopes and last-used only.
    if (pathname === '/api/v1/accounts/api-keys' && (req.method === 'GET' || req.method === 'POST')) {
      const keyBody = req.method === 'POST' ? await readBody(req) : {};
      const accountId = req.method === 'GET'
        ? parsedUrl.searchParams.get('accountId')
        : keyBody.accountId;
      const membership = await getMembership(user.id, accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      if (!['owner', 'admin'].includes(membership.role)) {
        return json(res, 403, { ok: false, error: 'admin_required', message: 'Only the church owner or an admin can manage API keys.' }), true;
      }
      if (req.method === 'GET') {
        const { rows } = await pool.query(
          `SELECT id, name, key_prefix, scopes, created_at, last_used_at, revoked_at
             FROM api_keys WHERE account_id = $1 ORDER BY created_at DESC`,
          [accountId]
        );
        return json(res, 200, { ok: true, accountId, keys: rows.map(developerKeyView) }), true;
      }
      const account = await getAccount(accountId);
      if (account && account.status !== 'active') return json(res, 403, { ok: false, error: 'account_suspended' }), true;
      const name = cleanString(keyBody.name, 60).trim();
      if (name.length < 2) {
        return json(res, 400, { ok: false, error: 'name_required', message: 'Give the key a name so you recognise what uses it, for example "Church website".' }), true;
      }
      const scopes = normaliseDeveloperScopes(keyBody.scopes);
      const minted = mintDeveloperKey();
      const keyId = crypto.randomUUID();
      // Count-and-insert in one transaction under a per-account
      // advisory lock, so parallel creations cannot race past the
      // active-key cap (L4).
      const keyClient = await pool.connect();
      try {
        await keyClient.query('BEGIN');
        await keyClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['api_keys:' + accountId]);
        const active = await keyClient.query(
          'SELECT COUNT(*)::int AS n FROM api_keys WHERE account_id = $1 AND revoked_at IS NULL',
          [accountId]
        );
        if (active.rows[0].n >= DEVELOPER_MAX_ACTIVE_KEYS) {
          await keyClient.query('ROLLBACK');
          return json(res, 400, {
            ok: false,
            error: 'key_limit_reached',
            message: `This church already has ${DEVELOPER_MAX_ACTIVE_KEYS} active keys. Revoke one you no longer use before creating another.`
          }), true;
        }
        await keyClient.query(
          `INSERT INTO api_keys (id, account_id, name, key_prefix, key_hash, scopes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [keyId, accountId, name, minted.displayPrefix, minted.hash, JSON.stringify(scopes), user.id]
        );
        await keyClient.query('COMMIT');
      } catch (e) {
        await keyClient.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        keyClient.release();
      }
      const { rows } = await pool.query(
        `SELECT id, name, key_prefix, scopes, created_at, last_used_at, revoked_at
           FROM api_keys WHERE id = $1`,
        [keyId]
      );
      return json(res, 201, {
        ok: true,
        key: developerKeyView(rows[0]),
        // Shown once. Only the hash is stored, so this cannot be
        // recovered later — a lost key is revoked and replaced.
        secret: minted.secret
      }), true;
    }

    const apiKeyMatch = pathname.match(/^\/api\/v1\/accounts\/api-keys\/([0-9a-fA-F-]{36})$/);
    if (apiKeyMatch && req.method === 'DELETE') {
      const accountId = parsedUrl.searchParams.get('accountId');
      const membership = await getMembership(user.id, accountId);
      if (!membership) return json(res, 403, { ok: false, error: 'not_a_member' }), true;
      if (!['owner', 'admin'].includes(membership.role)) {
        return json(res, 403, { ok: false, error: 'admin_required', message: 'Only the church owner or an admin can manage API keys.' }), true;
      }
      // Scoped by account as well as id: another church's key id is
      // simply not found here, never revoked by a stranger.
      const { rows } = await pool.query(
        `UPDATE api_keys SET revoked_at = now()
          WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL
          RETURNING id, name, key_prefix, scopes, created_at, last_used_at, revoked_at`,
        [apiKeyMatch[1], accountId]
      );
      if (!rows.length) return json(res, 404, { ok: false, error: 'key_not_found', message: 'That key does not exist for this church, or it is already revoked.' }), true;
      return json(res, 200, { ok: true, key: developerKeyView(rows[0]) }), true;
    }

    // ---- Platform admin (Godswill only) --------------------------------------
    if (isAdmin) {
      if (!user.is_platform_admin) {
        await auditAuth(user.id, user.email, 'platform_admin_access_denied', clientIp(req), { method: req.method, path: pathname });
        return json(res, 403, { ok: false, error: 'platform_admin_required' }), true;
      }
      // Super Admin audit (2026-12-29): every state-changing platform
      // action is recorded (method + path only — never bodies, keys or
      // payment values) so the owner can see what the one platform seat
      // did and when. Reads are not audited; the console polls them.
      if (req.method !== 'GET') {
        await auditAuth(user.id, user.email, 'platform_admin_action', clientIp(req), { method: req.method, path: pathname });
      }

      // The full console markup is served only to a signed-in platform
      // admin (2026-12-29): /admin itself now returns a minimal sign-in
      // shell, so an unauthenticated visitor no longer receives the
      // console's structure, section names and endpoint map.
      if (req.method === 'GET' && pathname === '/api/v1/admin/console') {
        try {
          const html = await fs.promises.readFile(path.join(__dirname, '..', 'web', 'admin.html'), 'utf8');
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
            'Referrer-Policy': 'no-referrer'
          });
          res.end(html);
        } catch (err) {
          json(res, 404, { ok: false, error: 'console_not_available' });
        }
        return true;
      }

      // Recent audit trail for the platform seat (login success/failure,
      // denied attempts, state-changing actions, recovery events).
      if (req.method === 'GET' && pathname === '/api/v1/admin/audit-log') {
        const { rows } = await pool.query(
          'SELECT email, action, detail, ip, created_at FROM auth_audit ORDER BY created_at DESC LIMIT 100'
        );
        return json(res, 200, {
          ok: true,
          entries: rows.map((r) => ({ email: r.email, action: r.action, detail: r.detail, ip: r.ip, at: r.created_at }))
        }), true;
      }

      if (req.method === 'GET' && pathname === '/api/v1/admin/stats') {
        const users = await pool.query('SELECT COUNT(*)::int AS n FROM users');
        const accounts = await pool.query('SELECT COUNT(*)::int AS n FROM accounts');
        const premium = await pool.query("SELECT COUNT(*)::int AS n FROM accounts WHERE plan IN ('pro','pro_founding','pro_lifetime','premium')");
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
          [AI_INTEGRATIONS_KEY, JSON.stringify(encryptSecretFields(next, Object.values(AI_PROVIDER_FIELDS)))]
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
          [MEETING_RELAY_KEY, JSON.stringify(encryptSecretFields(sanitiseMeetingRelay(next), ['turnCredential']))]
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
          [CONTROL_ACCESS_KEY, JSON.stringify(encryptSecretFields(next, ['controlKey']))]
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
          [KEY_TRANSFER_KEY, JSON.stringify(encryptSecretFields(next, ['transferKey']))]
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
        // A church already on legacy pro_lifetime keeps it when the
        // admin saves without changing the plan; it can never be newly
        // assigned (normaliseAssignedPlan refuses it for everyone else).
        const plan = body.plan !== undefined
          ? (String(body.plan).trim().toLowerCase() === 'pro_lifetime' && account.plan === 'pro_lifetime'
              ? 'pro_lifetime'
              : normaliseAssignedPlan(body.plan))
          : (account.plan === 'pro_lifetime' ? 'pro_lifetime' : normaliseAssignedPlan(account.plan) || 'free');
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
    console.error('[SCRINUS Accounts] request failed:', err && err.stack || err);
    return json(res, 500, { ok: false, error: 'accounts_error' }), true;
  }
}

module.exports = { databaseSslConfig, initAccounts, handleAccountsApi, handleDeveloperApi, getSoleAccountIdForUser, accountsStatus, authenticate, getCallerMaxPlanRank, SYNC_STORES, normaliseAssignedPlan, sanitisePaymentDetails, paymentMethodConfigured, ASSIGNABLE_PLANS, sanitiseAiIntegrations, aiIntegrationConfigured, getPlatformAiKey, getAiIntegrationStatus, getPlatformAiModel, getPlatformMeetingRelay, getPlatformControlKey, AI_PROVIDERS, STREAM_DESTINATION_IDS };

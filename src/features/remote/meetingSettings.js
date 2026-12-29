/**
 * SCRINUS Meeting Network Settings (internet meetings)
 *
 * Internet meetings must work on a fresh browser/device with no manual
 * setup. Resolution order:
 * 1. An explicit operator override saved in this browser
 *    (`scrinus.meetings.publicUrl`) — for a church-run meeting house.
 * 2. The production Scrinus meeting house when this console is on a
 *    Brandavox/Vercel public host (the website is static; meetings run
 *    on the Fly.io Scrinus server).
 * 3. This app's own origin when it is already served from a public
 *    https host (e.g. scrinus-investorai.fly.dev or a church's public
 *    deployment) — that server is the meeting house.
 * 4. Empty on localhost/LAN/private hosts: local mode only, unless an
 *    operator override above names a public meeting house.
 *
 * The server also publishes the same answer at
 * GET /api/v1/meetings/config (SCRINUS_PUBLIC_URL env wins there), so
 * deployments can pin the public address server-side.
 */

const PUBLIC_URL_KEY = 'scrinus.meetings.publicUrl';
export const PRODUCTION_MEETINGS_SERVER = 'https://scrinus-investorai.fly.dev';
// Guest-facing front door: join links/QR open on Brandavox; Fly is only
// the meeting server behind the scenes (owner, 2026-12-29).
export const PRODUCTION_GUEST_URL = 'https://scrinus.brandavox.com';

function read(key) {
  try {
    let value = localStorage.getItem(key);
    if ((value === null || value === undefined || value === '') && key.indexOf('scrinus.') === 0) {
      value = localStorage.getItem('keryx.' + key.slice('scrinus.'.length));
    }
    return (value || '').trim();
  } catch (e) {
    return '';
  }
}

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase();
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.internal')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
  const m = h.match(/^172\.(\d{1,3})\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  return false;
}

/** Normalises a base URL: trims whitespace and any trailing slashes. */
export function normaliseBaseUrl(url) {
  return (url || '').trim().replace(/\/+$/, '');
}

/** Default public meeting-house URL for this host ('' = local only). */
export function defaultPublicUrl(locationLike) {
  try {
    const loc = locationLike || (typeof window !== 'undefined' ? window.location : null);
    if (!loc) return '';
    const host = String(loc.hostname || '').toLowerCase();
    if (host === 'scrinus.vercel.app' || host.endsWith('.vercel.app') ||
        host === 'brandavox.com' || host.endsWith('.brandavox.com')) {
      return PRODUCTION_MEETINGS_SERVER;
    }
    if (loc.protocol === 'https:' && !isPrivateHost(host)) {
      return normaliseBaseUrl(loc.origin || `https://${host}`);
    }
    return '';
  } catch (e) {
    return '';
  }
}

export class MeetingSettings {
  /** Explicit operator override saved in this browser ('' = none). */
  static getOverrideUrl() {
    return normaliseBaseUrl(read(PUBLIC_URL_KEY));
  }

  /** Effective public meetings server base URL ('' = local only). */
  static getPublicUrl() {
    return this.getOverrideUrl() || defaultPublicUrl();
  }

  /** Guest-facing base for join link/QR. Production rooms open on
   *  scrinus.brandavox.com even though the meeting server is Fly;
   *  a church-run override server keeps its own guest address. */
  static getGuestUrl() {
    const override = this.getOverrideUrl();
    if (override) return override;
    const server = defaultPublicUrl();
    if (!server) return '';
    if (server === PRODUCTION_MEETINGS_SERVER) return PRODUCTION_GUEST_URL;
    return server;
  }

  static setPublicUrl(url) {
    const value = normaliseBaseUrl(url);
    try {
      if (value) localStorage.setItem(PUBLIC_URL_KEY, value);
      else {
        localStorage.removeItem(PUBLIC_URL_KEY);
        localStorage.removeItem('keryx.meetings.publicUrl');
      }
    } catch (e) { /* storage unavailable */ }
  }

  static hasPublicUrl() {
    return this.getPublicUrl().length > 0;
  }
}

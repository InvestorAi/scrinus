/**
 * SCRINUS Meeting Network Settings (internet meetings)
 *
 * One operator setting for running meetings beyond the church LAN,
 * persisted in localStorage alongside the other operator settings:
 *
 * - `scrinus.meetings.publicUrl` — the public base URL of a SCRINUS
 *   server the operator has deployed at an internet address (e.g. a
 *   free-tier host). The Remote view's Meetings panel can create and
 *   host meetings on THAT server: guests anywhere open the join
 *   link/QR on their own connection. Empty = internet meetings
 *   disabled.
 *
 * The TURN relay fields that used to sit beside it are GONE (sweep,
 * 2026-12-06): connection settings are delivered BY THE MEETINGS
 * SERVER to every participant via /api/v1/meetings/ice-config, from
 * the server's environment or the platform owner's Super Admin
 * console — they were never readable from this store by the meeting
 * page anyway (a different origin's storage), and under the owner's
 * platform rule no church screen holds relay credentials. The legacy
 * `scrinus.turn.*` values an old install may still carry are simply
 * never read again.
 */

const PUBLIC_URL_KEY = 'scrinus.meetings.publicUrl';

function read(key) {
  try {
    let value = localStorage.getItem(key);
    if ((value === null || value === undefined || value === '') && key.indexOf('scrinus.') === 0) {
      // Pre-rename installs stored these under the keryx.* prefix; fall back
      // so the operator's public URL survives the rename.
      value = localStorage.getItem('keryx.' + key.slice('scrinus.'.length));
    }
    return (value || '').trim();
  } catch (e) {
    return '';
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, (value || '').trim());
  } catch (e) { /* storage unavailable */ }
}

/** Normalises a base URL: trims whitespace and any trailing slashes. */
export function normaliseBaseUrl(url) {
  return (url || '').trim().replace(/\/+$/, '');
}

export class MeetingSettings {
  /** @returns {string} the public meetings server base URL ('' = unset) */
  static getPublicUrl() {
    return normaliseBaseUrl(read(PUBLIC_URL_KEY));
  }

  static setPublicUrl(url) {
    write(PUBLIC_URL_KEY, normaliseBaseUrl(url));
  }

  static hasPublicUrl() {
    return this.getPublicUrl().length > 0;
  }
}

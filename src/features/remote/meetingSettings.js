/**
 * SCRINUS Meeting Network Settings (internet meetings)
 *
 * Operator settings for running meetings beyond the church LAN, persisted
 * in localStorage alongside the other operator keys (mirrors the
 * TranscriptionSettings pattern in ../ai/groqTranscriber.js):
 *
 * - `scrinus.meetings.publicUrl` — the public base URL of a SCRINUS server
 *   the operator has deployed at an internet address (e.g. a free-tier
 *   host). The Remote view's Meetings panel can create and host meetings
 *   on THAT server: guests anywhere open the join link/QR on their own
 *   connection. Empty = internet meetings disabled.
 * - `scrinus.turn.url` / `scrinus.turn.username` / `scrinus.turn.credential` —
 *   LEGACY (audit fix 2026-12-04): these keys held the operator's own
 *   TURN server, on the theory that the meeting page would read the
 *   same keys from local storage. It never could — the meeting page is
 *   served from the meetings server's origin, not this app's, so the
 *   storage it saw was a different, empty store, and guests never had
 *   the keys at all. Connection settings are now delivered BY THE
 *   MEETINGS SERVER (its TURN_URLS / TURN_USERNAME / TURN_CREDENTIAL
 *   environment) to every participant via /api/v1/meetings/ice-config.
 *   These keys are retained so existing stored values are not lost,
 *   but nothing reads them anymore; the Admin card says so plainly.
 */

const PUBLIC_URL_KEY = 'scrinus.meetings.publicUrl';
const TURN_URL_KEY = 'scrinus.turn.url';
const TURN_USERNAME_KEY = 'scrinus.turn.username';
const TURN_CREDENTIAL_KEY = 'scrinus.turn.credential';

function read(key) {
  try {
    let value = localStorage.getItem(key);
    if ((value === null || value === undefined || value === '') && key.indexOf('scrinus.') === 0) {
      // Pre-rename installs stored these under the keryx.* prefix; fall back
      // so the operator's public URL / TURN settings survive the rename.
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

  /** @returns {{url: string, username: string, credential: string}} */
  static getTurn() {
    return {
      url: read(TURN_URL_KEY),
      username: read(TURN_USERNAME_KEY),
      credential: read(TURN_CREDENTIAL_KEY)
    };
  }

  static setTurn({ url, username, credential } = {}) {
    write(TURN_URL_KEY, url);
    write(TURN_USERNAME_KEY, username);
    write(TURN_CREDENTIAL_KEY, credential);
  }

  static hasTurn() {
    return this.getTurn().url.length > 0;
  }
}

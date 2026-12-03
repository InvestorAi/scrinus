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
 *   the operator's OWN TURN server (a free-tier TURN account is fine).
 *   TURN relays meeting media for strict networks where STUN cannot
 *   find a direct path. The meeting page reads the same keys from local
 *   storage on the device it runs on; SCRINUS itself provides no TURN.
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

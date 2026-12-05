/**
 * SCRINUS Phone Companion — shared pairing session
 * ONE pairing session serves both the Remote view's Phone Companion
 * panel and the Studio's Phone Camera input (2026-12-05). Whichever
 * place starts the pairing, the other adopts the same session — the
 * phone pairs once and both surfaces work. Connection state is tracked
 * from the same 'phone:companion' bus events the console already
 * receives (re-published by the Control API client).
 *
 * Transport honesty: the companion feed is FRAME-BASED. The phone sends
 * a JPEG frame (max 640px wide) roughly every 350ms, so the live feed
 * runs at about 2–3 frames per second — a slideshow-grade motion feed,
 * not smooth video. Nothing in the UI may claim otherwise.
 */

import { eventBus } from '../../core/eventBus.js';
import { controlKeyHeaders } from '../../core/controlKey.js';

let session = null; // { code, token, pair_path, expires_in_seconds }
let connected = null; // { phoneName, code } once a phone has claimed the code
let tracking = false;

function ensureTracking() {
  if (tracking) return;
  tracking = true;
  eventBus.on('phone:companion', (message) => {
    if (!message) return;
    if (message.event === 'phone.connected') {
      connected = {
        phoneName: (message.payload && message.payload.phone_name) || 'Phone',
        code: (message.payload && message.payload.code) || null
      };
      eventBus.emit('phone:session-changed');
    }
  });
}

export const PhoneCompanion = {
  getSession() {
    ensureTracking();
    return session;
  },

  getConnected() {
    ensureTracking();
    return connected;
  },

  setSession(next) {
    ensureTracking();
    session = next;
    if (next) connected = null;
    eventBus.emit('phone:session-changed');
  },

  /**
   * Start a fresh pairing on the local broadcast server. Throws
   * 'server_unavailable' when no SCRINUS server answers (e.g. the
   * public website) — callers must say so plainly.
   */
  async startSession() {
    ensureTracking();
    const res = await fetch('/api/v1/pairing/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...controlKeyHeaders() },
      body: '{}'
    });
    if (!res.ok) throw new Error('server_unavailable');
    session = await res.json();
    connected = null;
    eventBus.emit('phone:session-changed');
    return session;
  },

  pairUrl() {
    return session ? `${location.origin}${session.pair_path}` : '';
  },

  feedUrl() {
    return session ? `/api/v1/phone/feed.mjpeg?code=${session.code}&token=${session.token}` : '';
  }
};

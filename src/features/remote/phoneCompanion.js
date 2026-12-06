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
import { consoleAuthHeaders } from '../../core/controlKey.js';
import { resolveAccountsBaseUrl } from '../accounts/accountsClient.js';
import { PlanService } from '../../core/plans.js';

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
   * Start a fresh pairing on the Scrinus server this console is
   * connected to. The base is resolved with the SAME logic as the
   * transcription relays and the Control API client
   * (resolveAccountsBaseUrl: operator override → scrinus.onrender.com
   * on the public site → meetings URL → same origin). Pairing is
   * server-mediated, so it works from the public website exactly as
   * it does on a local install — the previous RELATIVE fetch hit
   * the static site's own origin on the public site, 404'd, and the
   * UI wrongly concluded pairing "does not run on the public
   * website" (owner's live report, 2026-12-06). Throws
   * 'server_unavailable' only when the resolved server genuinely
   * does not answer — callers must say so plainly.
   */
  async startSession() {
    // PLAN GATE (2026-12-06): phone pairing (companion, clicker and
    // phone camera all ride this one session) is a Standard action.
    // requireFeature has already shown the upgrade toast; the sentinel
    // error lets callers stay silent instead of blaming the server.
    if (!PlanService.requireFeature('phone_companion', 'pair a phone')) {
      throw new Error('plan_upgrade_required');
    }
    ensureTracking();
    const res = await fetch(`${resolveAccountsBaseUrl()}/api/v1/pairing/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...consoleAuthHeaders() },
      body: '{}'
    });
    if (!res.ok) throw new Error('server_unavailable');
    session = await res.json();
    connected = null;
    eventBus.emit('phone:session-changed');
    return session;
  },

  pairUrl() {
    if (!session) return '';
    // The phone opens the pair page ON THE SERVER (that is where
    // /pair/<code> is served), so the URL carries the server base —
    // on the public site that is the cloud server, not the static
    // site's origin.
    return `${resolveAccountsBaseUrl() || location.origin}${session.pair_path}`;
  },

  feedUrl() {
    return session ? `${resolveAccountsBaseUrl()}/api/v1/phone/feed.mjpeg?code=${session.code}&token=${session.token}` : '';
  }
};

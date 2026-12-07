/**
 * SCRINUS Phone Capture Flow — the Studio's live intake of phone
 * captures (owner directive, 2026-12-07).
 *
 * While a phone is paired to the Studio (the shared Phone Companion
 * session), every photo, video or file the phone sends lands in the
 * Studio dock as its OWN input card — no operator step in between —
 * and one fresh empty capture card waits for the next shot, so the
 * person shooting can simply keep shooting. When the pairing ends,
 * the waiting card goes away with it; the captures already in the
 * dock stay.
 *
 * This module is the flow's brain only: it watches the pairing
 * session (events + the server's media list as backfill and as the
 * expiry check), decides what is new, and calls back. The Studio
 * view owns the dock itself (cards in, waiting card in/out). All
 * dependencies are injected, so the harness can drive the exact
 * production logic with a simulated phone.
 *
 * What counts as "connected" is the app's own pairing notion: a
 * phone has claimed the current session (PhoneCompanion). The flow
 * ends when that session is replaced (a new pairing starts), when
 * the server stops honouring it (the media list answers 401 — the
 * session expired), or when stop() is called. Items that arrived
 * before the flow armed are HISTORY: they belong to the Remote
 * view's Intake Inbox and are marked seen at arm time, never
 * dumped into the dock.
 *
 * Duplicate discipline: the realtime event and the poll can both
 * deliver the same item; the seen-set (by server item id) makes
 * every capture land exactly once.
 */

export const PHONE_CAPTURE_POLL_MS = 15000;

export class PhoneCaptureFlow {
  /**
   * @param {object} deps
   * @param {() => ({code: string, token: string} | null)} deps.getSession
   * @param {() => boolean} deps.isConnected — a phone has claimed the session
   * @param {(session) => Promise<{ok: boolean, status: number, items: Array}>} deps.fetchMediaList
   * @param {(handler: (event: string, payload: any) => void) => (() => void)} deps.subscribe
   *        — handler receives 'phone.connected' | 'phone.media' |
   *          'phone:session-changed' with the bus payload.
   * @param {(item) => void} deps.onCapture — a NEW capture arrived
   * @param {(connected: boolean) => void} deps.onConnectionChange
   * @param {number} [deps.pollMs]
   */
  constructor(deps) {
    this._deps = deps;
    this._pollMs = deps.pollMs || PHONE_CAPTURE_POLL_MS;
    this._seen = new Set();
    this._unsubscribe = null;
    this._pollTimer = null;
    this.armed = false;
    this.armedAt = 0;
    this.sessionCode = null;
    this._arming = false;
  }

  start() {
    if (this._unsubscribe) return;
    this._unsubscribe = this._deps.subscribe((event, payload) => this._onEvent(event, payload));
    if (this._deps.isConnected()) this._arm();
  }

  stop() {
    if (this._unsubscribe) {
      try { this._unsubscribe(); } catch (e) { /* already gone */ }
      this._unsubscribe = null;
    }
    this._disarm(false);
  }

  _onEvent(event, payload) {
    if (event === 'phone.connected') {
      this._arm();
    } else if (event === 'phone.media') {
      this._handleMediaItem(payload);
    } else if (event === 'phone:session-changed') {
      if (this._deps.isConnected()) {
        // A phone claimed the (possibly new) session while we were
        // not armed — or re-claimed after a re-pair.
        if (!this.armed) this._arm();
      } else if (this.armed) {
        // The session was replaced/reset and no phone is claimed on
        // the new one: the old phone's connection is over.
        this._disarm(true);
      }
    }
  }

  async _arm() {
    if (this.armed || this._arming) return;
    const session = this._deps.getSession();
    if (!session || !this._deps.isConnected()) return;
    this._arming = true;
    try {
      // Mark everything the server already holds for this session
      // as seen BEFORE declaring the flow live: history stays in
      // the Intake Inbox, only new shots become cards.
      const res = await this._deps.fetchMediaList(session);
      if (!this._deps.isConnected()) return;
      if (res && res.ok && Array.isArray(res.items)) {
        for (const item of res.items) if (item && item.id) this._seen.add(item.id);
      } else if (res && res.status === 401) {
        return; // the session is already dead server-side
      }
      this.sessionCode = session.code;
      this.armedAt = Date.now();
      this.armed = true;
      this._deps.onConnectionChange(true);
      this._startPoll();
    } catch (e) {
      // A failed history fetch must not block the flow: arm with an
      // empty seen-set; the poll's time guard (armedAt) still keeps
      // pre-arm history out of the dock.
      this.sessionCode = session.code;
      this.armedAt = Date.now();
      this.armed = true;
      this._deps.onConnectionChange(true);
      this._startPoll();
    } finally {
      this._arming = false;
    }
  }

  _disarm(notify) {
    const wasArmed = this.armed;
    this.armed = false;
    this.sessionCode = null;
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    if (notify && wasArmed) this._deps.onConnectionChange(false);
  }

  _startPoll() {
    if (this._pollTimer) clearInterval(this._pollTimer);
    this._pollTimer = setInterval(() => this._poll(), this._pollMs);
    if (this._pollTimer && typeof this._pollTimer.unref === 'function') this._pollTimer.unref();
  }

  async _poll() {
    if (!this.armed) return;
    const session = this._deps.getSession();
    if (!session || session.code !== this.sessionCode) {
      this._disarm(true);
      return;
    }
    let res;
    try {
      res = await this._deps.fetchMediaList(session);
    } catch (e) {
      return; // transient network failure: stay armed, try next tick
    }
    if (!this.armed) return;
    if (!res || (!res.ok && res.status === 401)) {
      // The server no longer honours this pairing (expired or
      // replaced): the phone's connection is over.
      this._disarm(true);
      return;
    }
    if (!res.ok || !Array.isArray(res.items)) return;
    const fresh = res.items
      .filter((item) => item && item.id && !this._seen.has(item.id) && item.code === this.sessionCode)
      .filter((item) => {
        const at = Date.parse(item.at || '');
        return !Number.isFinite(at) || at >= this.armedAt - 5000;
      })
      .sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    for (const item of fresh) this._handleMediaItem(item);
  }

  _handleMediaItem(item) {
    if (!this.armed || !item || !item.id) return;
    if (item.code && this.sessionCode && item.code !== this.sessionCode) return;
    if (this._seen.has(item.id)) return;
    this._seen.add(item.id);
    this._deps.onCapture(item);
  }
}

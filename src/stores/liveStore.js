/**
 * SCRINUS Live & Preview Broadcast Store
 * Strict state isolation: Preview never accidentally alters Live output.
 * Expanded with Lower Thirds and Live Service Countdown Timers.
 */

import { eventBus } from '../core/eventBus.js';
import { AuditLogger } from '../core/auditLogger.js';
import { requirePermission } from '../core/permissions.js';
import { ChurchLogo } from '../core/churchLogo.js';

class LiveStore {
  constructor() {
    // Fresh start (2026-12-04 production pass): nothing is staged or live
    // until the operator puts it there. A saved mid-service session still
    // restores over these neutral defaults via _restoreSession() below.
    this.currentPreview = {
      type: 'standby',
      title: 'Nothing staged yet',
      text: '',
      speakerNotes: '',
      subtitle: 'Preview is empty — stage a scripture, song or slide'
    };

    this.currentLive = {
      type: 'standby',
      title: '',
      subtitle: '',
      text: '',
      speakerNotes: '',
      theme: 'dark-broadcast'
    };

    this.queuedItems = [];

    this.isBlackout = false;
    this.isClear = false;
    this.isFrozen = false;
    this.isLogo = false;
    this.isEmergency = false;
    // Stage Display power (owner request, 2026-12-08): when true, the
    // stage/confidence display blanks its content immediately, whatever
    // is staged or live. The audience (main) output is NOT affected —
    // this is the stage screen's own on/off switch, carried on the
    // same LIVE_STATE broadcast.
    this.isStageDisplayOff = false;

    // Stage Display clock (owner ruling, 2026-12-08): the time is NOT
    // baked into the stage screen's chrome — the stage document
    // carries no header, no queue line and no sync line at all. The
    // clock is its own stageable card in the Studio dock: this flag is
    // set while the operator has the Clock card staged, and only then
    // does the time appear on the stage screen, as the clock card's
    // own element. Unstage the card and no time shows. Clear,
    // Blackout and Stage Display Off hide it like any staged content;
    // the staged flag itself survives them.
    this.stageClockStaged = false;

    // V2: Lower Third Overlay & Countdown Timer State
    this.activeLowerThird = null; // { type: 'speaker'|'scripture'|'event', title: string, subtitle: string }
    this.activeCountdown = null; // { remainingSeconds: number, label: string, isRunning: boolean }

    // Footer ticker + audience alert overlays (EasyWorship-parity pass,
    // 2026-12-05). The ticker text is built ONLY from announcements the
    // church entered in the Announcements library (see
    // features/announcements/announcementService.js) — never invented.
    this.activeTicker = null; // { speed: 'slow'|'normal'|'fast', text: string } | null
    this.activeAlert = null; // { text: string, preset: string, expiresAt: number|null } | null
    this._alertTimer = null;

    // Studio output composition (owner spec, 2026-12-09): layout
    // templates + an overlay layered on the live input. zones[0]
    // always mirrors the input that is live (currentLive's source);
    // zones[1..3] hold the extra inputs for TWOS / THREES / MORE.
    // Each zone / the overlay is a composition item (see
    // StudioView.compositionItemFor): the input's render fields, its
    // slide payload (or null for capture/media feeds), whether the
    // Program video bridge paints it, and its per-card transform.
    // 'single' with no overlay is exactly the pre-composition
    // behaviour — every surface falls back to the legacy path.
    this.composition = { layout: 'single', zones: [null, null, null, null], overlay: null };

    this.emergencySlide = {
      type: 'emergency',
      title: 'Service Will Resume Shortly',
      text: 'Please remain seated and join us in prayer.',
      subtitle: 'SCRINUS Emergency Override Active'
    };

    this.listeners = new Set();

    // --- Live undo + crash/session recovery (2026-12-03) ---
    // Built from the competitor pain-point research: the loudest complaint
    // across church presentation software is a crash or reload mid-service
    // losing the live state, and operators ask for undo after a wrong cut.
    // Every live mutation now snapshots the previous state (undo stack),
    // and every state change is persisted so a reload restores the exact
    // live output instead of the demo slide.
    this.history = [];
    this.recoveredSessionAt = null;
    this._lastRecoveryWrite = 0;
    this._restoreSession();
  }

  _snapshot() {
    const snap = {
      currentLive: this.currentLive,
      currentPreview: this.currentPreview,
      isBlackout: this.isBlackout,
      isClear: this.isClear,
      isFrozen: this.isFrozen,
      isLogo: this.isLogo,
      isEmergency: this.isEmergency,
      isStageDisplayOff: this.isStageDisplayOff,
      stageClockStaged: this.stageClockStaged,
      queuedItems: this.queuedItems,
      activeLowerThird: this.activeLowerThird,
      activeCountdown: this.activeCountdown,
      activeTicker: this.activeTicker,
      activeAlert: this.activeAlert,
      composition: this.composition
    };
    try {
      return structuredClone(snap);
    } catch (e) {
      return JSON.parse(JSON.stringify(snap));
    }
  }

  _pushHistory() {
    this.history.unshift(this._snapshot());
    if (this.history.length > 30) this.history.length = 30;
  }

  canUndo() {
    return this.history.length > 0;
  }

  undo() {
    const previous = this.history.shift();
    if (!previous) return false;
    Object.assign(this, previous);
    AuditLogger.log({
      action: 'LIVE_UNDO',
      resource: 'Live Output',
      details: 'Operator undid the last live change.'
    });
    eventBus.emit('toast:notify', {
      type: 'info',
      title: 'Undone',
      message: 'The live output went back to the previous state.'
    });
    this.notify();
    return true;
  }

  _restoreSession() {
    try {
      const raw = localStorage.getItem('scrinus.sessionRecovery.v1') || localStorage.getItem('keryx.sessionRecovery.v1');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || !saved.state || !saved.state.currentLive) return;
      if (Date.now() - saved.savedAt > 12 * 60 * 60 * 1000) return; // stale: a previous day's service
      Object.assign(this, saved.state);
      this.recoveredSessionAt = saved.savedAt;
      // Stage Display power never resurrects across sessions (owner
      // ruling, 2026-12-08): a recovered session starts with the
      // stage display ON — "off" only ever comes from an explicit
      // toggle in THIS session, so an operator opening the app for
      // a service never finds the stage screen silently blanked by
      // a previous session's switch.
      this.isStageDisplayOff = false;
      // Sessions saved before the composition system have no
      // composition field — coerce back to the single-layout
      // default rather than resurrecting a malformed shape.
      if (!this.composition || !Array.isArray(this.composition.zones)) {
        this.composition = { layout: 'single', zones: [null, null, null, null], overlay: null };
      }
      // A restored alert whose time already ran out must not resurrect;
      // a still-valid timed alert re-arms its dismiss timer.
      if (this.activeAlert) {
        if (this.activeAlert.expiresAt && this.activeAlert.expiresAt <= Date.now()) {
          this.activeAlert = null;
        } else if (this.activeAlert.expiresAt) {
          this._armAlertTimer(this.activeAlert.expiresAt - Date.now());
        }
      }
    } catch (e) {
      /* storage unavailable (private mode, Node) — recovery is best-effort */
    }
  }

  _persistSession() {
    const now = Date.now();
    if (now - this._lastRecoveryWrite < 1000) {
      // Throttled — but schedule a trailing write so the FINAL state before
      // a crash/close is what gets recovered, not a state up to a second
      // stale (audit 2026-12-04).
      if (!this._recoveryFlushTimer && typeof setTimeout !== 'undefined') {
        this._recoveryFlushTimer = setTimeout(() => {
          this._recoveryFlushTimer = null;
          this._lastRecoveryWrite = 0;
          this._persistSession();
        }, 1000);
      }
      return;
    }
    this._lastRecoveryWrite = now;
    try {
      localStorage.setItem('scrinus.sessionRecovery.v1', JSON.stringify({ savedAt: now, state: this._snapshot() }));
    } catch (e) {
      /* best-effort */
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this._persistSession();
    const state = this.getState();
    this.listeners.forEach((listener) => listener(state));
    eventBus.emit('live:changed', state);
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        if (!this.displayChannel) this.displayChannel = new BroadcastChannel('scrinus_display_bus');
        this.displayChannel.postMessage({ type: 'LIVE_STATE', payload: state });
      } catch (e) {}
    }
  }

  /**
   * Flash a calibration test pattern on any open output windows for ~1.4s,
   * then restore the real live state. Broadcast over the same display bus
   * the output windows already listen to — if no output window is open,
   * nothing is visible anywhere (the caller says so honestly).
   * kind: 'colorbars' | 'grid' | 'white' | 'black' | 'screen'
   */
  flashTestPattern(kind = 'colorbars') {
    if (typeof BroadcastChannel === 'undefined') return false;
    try {
      if (!this.displayChannel) this.displayChannel = new BroadcastChannel('scrinus_display_bus');
      const labels = {
        colorbars: 'SMPTE COLOR BARS',
        grid: 'GRID ALIGNMENT 16:9',
        white: 'WHITE BALANCE',
        black: '',
        screen: 'TEST PATTERN'
      };
      const patternState = {
        ...this.getState(),
        isBlackout: kind === 'black',
        isClear: false,
        isEmergency: false,
        currentLive: {
          type: 'test-pattern',
          title: labels[kind] !== undefined ? labels[kind] : 'TEST PATTERN',
          text: kind === 'black' ? '' : 'SCRINUS CALIBRATION',
          subtitle: 'Test Pattern',
          speakerNotes: ''
        }
      };
      this.displayChannel.postMessage({ type: 'LIVE_STATE', payload: patternState });
      setTimeout(() => this.notify(), 1400);
      return true;
    } catch (e) {
      return false;
    }
  }

  getState() {
    return {
      currentPreview: this.currentPreview,
      currentLive: this.currentLive,
      queuedItems: this.queuedItems,
      isBlackout: this.isBlackout,
      isClear: this.isClear,
      isFrozen: this.isFrozen,
      isLogo: this.isLogo,
      // The church logo artwork rides the LIVE_STATE payload so the
      // output documents (separate windows that only ever see this
      // state) can draw the ◆ Logo bug in their corner while isLogo
      // is on. The artwork itself is owned by the church profile —
      // ChurchLogo reads it live; nothing is duplicated here.
      churchLogoUrl: ChurchLogo.getUrl(),
      // Full logo placement settings for the output documents
      // (corner / free position, size, edge padding) — same source
      // as churchLogoUrl; the documents position the bug from this.
      churchLogo: ChurchLogo.settings(),
      composition: this.composition,
      isEmergency: this.isEmergency,
      isStageDisplayOff: this.isStageDisplayOff,
      stageClockStaged: this.stageClockStaged,
      activeLowerThird: this.activeLowerThird,
      activeCountdown: this.activeCountdown,
      activeTicker: this.activeTicker,
      activeAlert: this.activeAlert
    };
  }

  setPreview(item, source = 'Operator') {
    this._pushHistory();
    this.currentPreview = item;
    AuditLogger.log({
      action: 'PREVIEW_SET',
      resource: item.title || item.reference || 'Slide',
      details: `Preview updated via ${source}`
    });
    this.notify();
  }

  goLive(item = null, source = 'Operator') {
    // RBAC (S4): putting content on the auditorium screen requires
    // can_control_live. Hiding controls (blackout/clear/freeze/emergency)
    // are deliberately NOT gated — they can only ever hide or hold content,
    // and a safety control that asks permission is not a safety control.
    if (!requirePermission('can_control_live', 'send content to the live screen')) return;
    if (this.isEmergency) {
      console.warn('[SCRINUS Live] Cannot transition live while Emergency mode is active.');
      return;
    }

    const nextLive = item || this.currentPreview;
    if (!nextLive) return;

    this._pushHistory();
    this.currentLive = nextLive;
    this.isBlackout = false;
    this.isClear = false;

    AuditLogger.log({
      action: 'GO_LIVE',
      resource: nextLive.title || nextLive.reference || 'Live Slide',
      details: `Sent live via ${source}`
    });

    eventBus.emit('toast:notify', {
      type: 'success',
      title: 'Output Updated',
      message: `Sent to Live: ${nextLive.title || nextLive.reference || 'Item'}`
    });

    this.notify();
  }

  toggleBlackout() {
    this._pushHistory();
    this.isBlackout = !this.isBlackout;
    AuditLogger.log({
      action: this.isBlackout ? 'BLACKOUT_ENABLED' : 'BLACKOUT_DISABLED',
      resource: 'Live Output'
    });
    this.notify();
  }

  toggleClear() {
    this._pushHistory();
    this.isClear = !this.isClear;
    AuditLogger.log({
      action: this.isClear ? 'CLEAR_ENABLED' : 'CLEAR_DISABLED',
      resource: 'Live Output'
    });
    this.notify();
  }

  toggleFreeze() {
    this._pushHistory();
    this.isFrozen = !this.isFrozen;
    AuditLogger.log({
      action: this.isFrozen ? 'FREEZE_ENABLED' : 'FREEZE_DISABLED',
      resource: 'Live Output'
    });
    this.notify();
  }

  toggleLogo() {
    if (!requirePermission('can_control_live', 'toggle the logo screen')) return;
    this._pushHistory();
    this.isLogo = !this.isLogo;
    AuditLogger.log({
      action: this.isLogo ? 'LOGO_SCREEN_ENABLED' : 'LOGO_SCREEN_DISABLED',
      resource: 'Live Output'
    });
    this.notify();
  }

  // Stage Display power switch. Turning the stage display OFF is a
  // hide control — it must always work, so it is never permission
  // gated. Turning it back ON puts content in front of people again,
  // so it is gated like other live-content actions.
  setStageDisplayOff(off) {
    const next = !!off;
    if (next === this.isStageDisplayOff) return;
    if (!next && !requirePermission('can_control_live', 'turn the stage display on')) return;
    this._pushHistory();
    this.isStageDisplayOff = next;
    AuditLogger.log({
      action: next ? 'STAGE_DISPLAY_OFF' : 'STAGE_DISPLAY_ON',
      resource: 'Stage Display'
    });
    this.notify();
  }

  toggleStageDisplay() {
    this.setStageDisplayOff(!this.isStageDisplayOff);
  }

  // Stage Display Clock card staging. Staging the clock puts the
  // time in front of people on the stage screen, so it is gated like
  // other live-content actions; unstaging it only ever removes
  // content, so it is never gated (same rule as the Stage Display
  // power switch above). Returns whether the staged state now
  // matches the request, so callers can report honestly.
  setStageClockStaged(staged) {
    const next = !!staged;
    if (next === this.stageClockStaged) return true;
    if (next && !requirePermission('can_control_live', 'stage the clock on the stage display')) return false;
    this._pushHistory();
    this.stageClockStaged = next;
    AuditLogger.log({
      action: next ? 'STAGE_CLOCK_STAGED' : 'STAGE_CLOCK_UNSTAGED',
      resource: 'Stage Display'
    });
    this.notify();
    return true;
  }

  toggleStageClock() {
    return this.setStageClockStaged(!this.stageClockStaged);
  }

  triggerEmergency() {
    this._pushHistory();
    this.isEmergency = true;
    this.isBlackout = false;
    this.isClear = false;
    this.isFrozen = false;
    this.currentLive = this.emergencySlide;

    AuditLogger.log({
      action: 'EMERGENCY_TRIGGERED',
      resource: 'Live Output',
      details: 'All AI automation stopped. Manual backup slide engaged.'
    });

    eventBus.emit('toast:notify', {
      type: 'danger',
      title: 'EMERGENCY OVERRIDE ENGAGED',
      message: 'AI automation stopped. Backup slide is live. Manual controls restored.'
    });

    this.notify();
  }

  clearEmergency() {
    this.isEmergency = false;
    AuditLogger.log({
      action: 'EMERGENCY_CLEARED',
      resource: 'Live Output',
      details: 'Emergency mode cleared by operator.'
    });
    this.notify();
  }

  // V2: Lower Third Overlay Controls
  setLowerThird(overlay) {
    if (overlay && !requirePermission('can_control_live', 'show a lower-third overlay')) return;
    this._pushHistory();
    this.activeLowerThird = overlay;
    AuditLogger.log({
      action: overlay ? 'LOWER_THIRD_ENABLED' : 'LOWER_THIRD_DISABLED',
      resource: overlay ? overlay.title : 'Overlay Clear'
    });
    this.notify();
  }

  clearLowerThird() {
    this.activeLowerThird = null;
    this.notify();
  }

  // Footer ticker overlay (audience output). `ticker` is
  // { speed: 'slow'|'normal'|'fast', text: string } or null to hide it.
  // Showing text on the congregation screen is gated like goLive; hiding
  // it never is (a hide control must always work).
  setTicker(ticker) {
    if (ticker && !requirePermission('can_control_live', 'show the footer ticker')) return;
    this._pushHistory();
    this.activeTicker = ticker;
    AuditLogger.log({
      action: ticker ? 'TICKER_ENABLED' : 'TICKER_DISABLED',
      resource: 'Audience Output'
    });
    this.notify();
  }

  // Audience alert overlay. Timed alerts auto-dismiss; expiresAt null
  // means the alert stays until the operator dismisses it.
  _armAlertTimer(ms) {
    if (this._alertTimer) clearTimeout(this._alertTimer);
    this._alertTimer = setTimeout(() => {
      this._alertTimer = null;
      this.clearAlert();
    }, Math.max(0, ms));
  }

  setAlert(alert, durationSeconds = 0) {
    if (!alert || !String(alert.text || '').trim()) return;
    if (!requirePermission('can_control_live', 'show an audience alert')) return;
    this._pushHistory();
    const expiresAt = durationSeconds > 0 ? Date.now() + durationSeconds * 1000 : null;
    this.activeAlert = { text: String(alert.text).trim(), preset: alert.preset || 'custom', expiresAt };
    if (expiresAt) this._armAlertTimer(durationSeconds * 1000);
    else if (this._alertTimer) { clearTimeout(this._alertTimer); this._alertTimer = null; }
    AuditLogger.log({
      action: 'ALERT_SHOWN',
      resource: 'Audience Output',
      details: this.activeAlert.text.slice(0, 80)
    });
    this.notify();
  }

  clearAlert() {
    if (this._alertTimer) { clearTimeout(this._alertTimer); this._alertTimer = null; }
    if (!this.activeAlert) return;
    this.activeAlert = null;
    AuditLogger.log({ action: 'ALERT_DISMISSED', resource: 'Audience Output' });
    this.notify();
  }

  // V2: Countdown Timer Controls
  setCountdown(countdownData) {
    this.activeCountdown = countdownData;
    this.notify();
  }

  clearCountdown() {
    this.activeCountdown = null;
    this.notify();
  }

  // --- Studio output composition (layouts + overlay on live) ------
  // Putting a layout / zone / overlay in front of people is gated
  // like goLive; clearing a zone or the overlay only ever removes
  // content, so it is never gated (same rule as the ticker).

  _compositionShape() {
    const c = this.composition && typeof this.composition === 'object'
      ? this.composition
      : { layout: 'single', zones: [null, null, null, null], overlay: null };
    const zones = Array.isArray(c.zones) ? c.zones.slice(0, 4) : [];
    while (zones.length < 4) zones.push(null);
    return {
      layout: ['single', 'twos', 'threes', 'more'].includes(c.layout) ? c.layout : 'single',
      zones,
      overlay: c.overlay || null
    };
  }

  /** Switch the layout template, keeping the zones already filled. */
  setLayout(layout) {
    if (!['single', 'twos', 'threes', 'more'].includes(layout)) return;
    const current = this._compositionShape();
    if (current.layout === layout) return;
    if (!requirePermission('can_control_live', 'change the output layout')) return;
    this._pushHistory();
    this.composition = { ...current, layout };
    AuditLogger.log({
      action: 'LAYOUT_CHANGED',
      resource: 'Live Output',
      details: `Layout template set to ${layout}.`
    });
    this.notify();
  }

  /** Fill (or clear, with null) one zone. Index 0 is the main zone. */
  setZoneItem(index, item) {
    if (!Number.isInteger(index) || index < 0 || index > 3) return;
    if (item && !requirePermission('can_control_live', 'fill an output zone')) return;
    this._pushHistory();
    const next = this._compositionShape();
    next.zones[index] = item || null;
    this.composition = next;
    AuditLogger.log({
      action: item ? 'LAYOUT_ZONE_SET' : 'LAYOUT_ZONE_CLEARED',
      resource: 'Live Output',
      details: item ? `Zone ${index + 1}: ${item.title || item.type || 'Input'}` : `Zone ${index + 1} cleared.`
    });
    this.notify();
  }

  /** Mirror the input that just went live into zone 0. */
  setMainCompositionItem(item) {
    const next = this._compositionShape();
    next.zones[0] = item || null;
    this.composition = next;
    this.notify();
  }

  /** Layer an input over the live input (or clear it with null). */
  setLiveOverlay(item) {
    if (item && !requirePermission('can_control_live', 'overlay an input on the live screen')) return;
    this._pushHistory();
    const next = this._compositionShape();
    next.overlay = item || null;
    this.composition = next;
    AuditLogger.log({
      action: item ? 'LIVE_OVERLAY_SET' : 'LIVE_OVERLAY_CLEARED',
      resource: 'Live Output',
      details: item ? (item.title || item.type || 'Input') : ''
    });
    this.notify();
  }

  /** Replace the whole composition (transform refresh path). */
  setComposition(composition) {
    if (!composition || typeof composition !== 'object') return;
    this.composition = {
      layout: ['single', 'twos', 'threes', 'more'].includes(composition.layout) ? composition.layout : 'single',
      zones: Array.isArray(composition.zones) ? composition.zones.slice(0, 4) : [null, null, null, null],
      overlay: composition.overlay || null
    };
    while (this.composition.zones.length < 4) this.composition.zones.push(null);
    this.notify();
  }
}

export const liveStore = new LiveStore();

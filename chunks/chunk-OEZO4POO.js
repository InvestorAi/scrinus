import {
  appStore,
  eventBus
} from "./chunk-OQGNCKKR.js";
import {
  db
} from "./chunk-B6N4K7NU.js";
import {
  DEFAULT_ROLES,
  TABLE_NAMES,
  migratePermissionId,
  migrateRoleId
} from "./chunk-KNBZO42H.js";

// src/core/auditLogger.js
var AuditLogger = class _AuditLogger {
  static MAX_ENTRIES = 1e3;
  static PRUNE_EVERY = 50;
  static _sincePrune = 0;
  static async log({ user, action, resource, details = "", prevState = null, newState = null }) {
    const entry = {
      id: "audit_" + Date.now() + "_" + Math.random().toString(36).substr(2, 6),
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      userName: user ? user.name : "System Operator",
      userRole: user ? user.role : "System",
      action,
      resource,
      details,
      prevState,
      newState
    };
    console.log(`[SCRINUS AUDIT] [${entry.timestamp}] ${entry.userName} (${entry.userRole}): ${entry.action} -> ${entry.resource}`);
    try {
      await db.set(TABLE_NAMES.AUDIT_LOGS, entry);
      _AuditLogger._sincePrune = (_AuditLogger._sincePrune || 0) + 1;
      if (_AuditLogger._sincePrune >= _AuditLogger.PRUNE_EVERY) {
        _AuditLogger._sincePrune = 0;
        const all = await db.getAll(TABLE_NAMES.AUDIT_LOGS);
        if (all.length > _AuditLogger.MAX_ENTRIES) {
          const excess = all.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp)).slice(0, all.length - _AuditLogger.MAX_ENTRIES);
          for (const old of excess) {
            try {
              await db.delete(TABLE_NAMES.AUDIT_LOGS, old.id);
            } catch (e) {
            }
          }
        }
      }
    } catch (err) {
      console.warn("[SCRINUS AUDIT] Failed to persist audit log:", err);
    }
    return entry;
  }
  static async getRecent(limit = 50) {
    const logs = await db.getAll(TABLE_NAMES.AUDIT_LOGS);
    return logs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, limit);
  }
};

// src/core/permissions.js
var PermissionsEngine = class {
  static hasPermission(user, permissionId) {
    if (!user) return false;
    const roleId = migrateRoleId(user.role || "role_volunteer");
    const role = DEFAULT_ROLES.find((r) => r.id === roleId);
    if (!role) return false;
    if (role.permissions.includes("*")) return true;
    return role.permissions.includes(migratePermissionId(permissionId));
  }
  static getRoleDefinition(roleId) {
    return DEFAULT_ROLES.find((r) => r.id === migrateRoleId(roleId)) || DEFAULT_ROLES[DEFAULT_ROLES.length - 1];
  }
};
function requirePermission(permissionId, actionLabel) {
  const user = appStore.getState().currentUser;
  if (PermissionsEngine.hasPermission(user, permissionId)) return true;
  const role = PermissionsEngine.getRoleDefinition(user?.role);
  try {
    const logged = AuditLogger.log({
      action: "PERMISSION_DENIED",
      resource: actionLabel,
      details: `${user?.name || "Unknown operator"} (${role.name}) lacks ${permissionId}`
    });
    if (logged && typeof logged.catch === "function") logged.catch(() => {
    });
  } catch (e) {
  }
  eventBus.emit("toast:notify", {
    type: "danger",
    title: "Permission Required",
    message: `The ${role.name} role cannot ${actionLabel}. Switch to a role with access, or ask your media director.`
  });
  return false;
}

// src/stores/liveStore.js
var LiveStore = class {
  constructor() {
    this.currentPreview = {
      type: "standby",
      title: "Nothing staged yet",
      text: "",
      speakerNotes: "",
      subtitle: "Preview is empty \u2014 stage a scripture, song or slide"
    };
    this.currentLive = {
      type: "standby",
      title: "",
      subtitle: "",
      text: "",
      speakerNotes: "",
      theme: "dark-broadcast"
    };
    this.queuedItems = [];
    this.isBlackout = false;
    this.isClear = false;
    this.isFrozen = false;
    this.isLogo = false;
    this.isEmergency = false;
    this.activeLowerThird = null;
    this.activeCountdown = null;
    this.activeTicker = null;
    this.activeAlert = null;
    this._alertTimer = null;
    this.emergencySlide = {
      type: "emergency",
      title: "Service Will Resume Shortly",
      text: "Please remain seated and join us in prayer.",
      subtitle: "SCRINUS Emergency Override Active"
    };
    this.listeners = /* @__PURE__ */ new Set();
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
      queuedItems: this.queuedItems,
      activeLowerThird: this.activeLowerThird,
      activeCountdown: this.activeCountdown,
      activeTicker: this.activeTicker,
      activeAlert: this.activeAlert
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
      action: "LIVE_UNDO",
      resource: "Live Output",
      details: "Operator undid the last live change."
    });
    eventBus.emit("toast:notify", {
      type: "info",
      title: "Undone",
      message: "The live output went back to the previous state."
    });
    this.notify();
    return true;
  }
  _restoreSession() {
    try {
      const raw = localStorage.getItem("scrinus.sessionRecovery.v1") || localStorage.getItem("keryx.sessionRecovery.v1");
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || !saved.state || !saved.state.currentLive) return;
      if (Date.now() - saved.savedAt > 12 * 60 * 60 * 1e3) return;
      Object.assign(this, saved.state);
      this.recoveredSessionAt = saved.savedAt;
      if (this.activeAlert) {
        if (this.activeAlert.expiresAt && this.activeAlert.expiresAt <= Date.now()) {
          this.activeAlert = null;
        } else if (this.activeAlert.expiresAt) {
          this._armAlertTimer(this.activeAlert.expiresAt - Date.now());
        }
      }
    } catch (e) {
    }
  }
  _persistSession() {
    const now = Date.now();
    if (now - this._lastRecoveryWrite < 1e3) {
      if (!this._recoveryFlushTimer && typeof setTimeout !== "undefined") {
        this._recoveryFlushTimer = setTimeout(() => {
          this._recoveryFlushTimer = null;
          this._lastRecoveryWrite = 0;
          this._persistSession();
        }, 1e3);
      }
      return;
    }
    this._lastRecoveryWrite = now;
    try {
      localStorage.setItem("scrinus.sessionRecovery.v1", JSON.stringify({ savedAt: now, state: this._snapshot() }));
    } catch (e) {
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
    eventBus.emit("live:changed", state);
    if (typeof BroadcastChannel !== "undefined") {
      try {
        if (!this.displayChannel) this.displayChannel = new BroadcastChannel("scrinus_display_bus");
        this.displayChannel.postMessage({ type: "LIVE_STATE", payload: state });
      } catch (e) {
      }
    }
  }
  /**
   * Flash a calibration test pattern on any open output windows for ~1.4s,
   * then restore the real live state. Broadcast over the same display bus
   * the output windows already listen to — if no output window is open,
   * nothing is visible anywhere (the caller says so honestly).
   * kind: 'colorbars' | 'grid' | 'white' | 'black' | 'screen'
   */
  flashTestPattern(kind = "colorbars") {
    if (typeof BroadcastChannel === "undefined") return false;
    try {
      if (!this.displayChannel) this.displayChannel = new BroadcastChannel("scrinus_display_bus");
      const labels = {
        colorbars: "SMPTE COLOR BARS",
        grid: "GRID ALIGNMENT 16:9",
        white: "WHITE BALANCE",
        black: "",
        screen: "TEST PATTERN"
      };
      const patternState = {
        ...this.getState(),
        isBlackout: kind === "black",
        isClear: false,
        isEmergency: false,
        currentLive: {
          type: "test-pattern",
          title: labels[kind] !== void 0 ? labels[kind] : "TEST PATTERN",
          text: kind === "black" ? "" : "SCRINUS CALIBRATION",
          subtitle: "Test Pattern",
          speakerNotes: ""
        }
      };
      this.displayChannel.postMessage({ type: "LIVE_STATE", payload: patternState });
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
      isEmergency: this.isEmergency,
      activeLowerThird: this.activeLowerThird,
      activeCountdown: this.activeCountdown,
      activeTicker: this.activeTicker,
      activeAlert: this.activeAlert
    };
  }
  setPreview(item, source = "Operator") {
    this._pushHistory();
    this.currentPreview = item;
    AuditLogger.log({
      action: "PREVIEW_SET",
      resource: item.title || item.reference || "Slide",
      details: `Preview updated via ${source}`
    });
    this.notify();
  }
  goLive(item = null, source = "Operator") {
    if (!requirePermission("can_control_live", "send content to the live screen")) return;
    if (this.isEmergency) {
      console.warn("[SCRINUS Live] Cannot transition live while Emergency mode is active.");
      return;
    }
    const nextLive = item || this.currentPreview;
    if (!nextLive) return;
    this._pushHistory();
    this.currentLive = nextLive;
    this.isBlackout = false;
    this.isClear = false;
    AuditLogger.log({
      action: "GO_LIVE",
      resource: nextLive.title || nextLive.reference || "Live Slide",
      details: `Sent live via ${source}`
    });
    eventBus.emit("toast:notify", {
      type: "success",
      title: "Output Updated",
      message: `Sent to Live: ${nextLive.title || nextLive.reference || "Item"}`
    });
    this.notify();
  }
  toggleBlackout() {
    this._pushHistory();
    this.isBlackout = !this.isBlackout;
    AuditLogger.log({
      action: this.isBlackout ? "BLACKOUT_ENABLED" : "BLACKOUT_DISABLED",
      resource: "Live Output"
    });
    this.notify();
  }
  toggleClear() {
    this._pushHistory();
    this.isClear = !this.isClear;
    AuditLogger.log({
      action: this.isClear ? "CLEAR_ENABLED" : "CLEAR_DISABLED",
      resource: "Live Output"
    });
    this.notify();
  }
  toggleFreeze() {
    this._pushHistory();
    this.isFrozen = !this.isFrozen;
    AuditLogger.log({
      action: this.isFrozen ? "FREEZE_ENABLED" : "FREEZE_DISABLED",
      resource: "Live Output"
    });
    this.notify();
  }
  toggleLogo() {
    if (!requirePermission("can_control_live", "toggle the logo screen")) return;
    this._pushHistory();
    this.isLogo = !this.isLogo;
    AuditLogger.log({
      action: this.isLogo ? "LOGO_SCREEN_ENABLED" : "LOGO_SCREEN_DISABLED",
      resource: "Live Output"
    });
    this.notify();
  }
  triggerEmergency() {
    this._pushHistory();
    this.isEmergency = true;
    this.isBlackout = false;
    this.isClear = false;
    this.isFrozen = false;
    this.currentLive = this.emergencySlide;
    AuditLogger.log({
      action: "EMERGENCY_TRIGGERED",
      resource: "Live Output",
      details: "All AI automation stopped. Manual backup slide engaged."
    });
    eventBus.emit("toast:notify", {
      type: "danger",
      title: "EMERGENCY OVERRIDE ENGAGED",
      message: "AI automation stopped. Backup slide is live. Manual controls restored."
    });
    this.notify();
  }
  clearEmergency() {
    this.isEmergency = false;
    AuditLogger.log({
      action: "EMERGENCY_CLEARED",
      resource: "Live Output",
      details: "Emergency mode cleared by operator."
    });
    this.notify();
  }
  // V2: Lower Third Overlay Controls
  setLowerThird(overlay) {
    if (overlay && !requirePermission("can_control_live", "show a lower-third overlay")) return;
    this._pushHistory();
    this.activeLowerThird = overlay;
    AuditLogger.log({
      action: overlay ? "LOWER_THIRD_ENABLED" : "LOWER_THIRD_DISABLED",
      resource: overlay ? overlay.title : "Overlay Clear"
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
    if (ticker && !requirePermission("can_control_live", "show the footer ticker")) return;
    this._pushHistory();
    this.activeTicker = ticker;
    AuditLogger.log({
      action: ticker ? "TICKER_ENABLED" : "TICKER_DISABLED",
      resource: "Audience Output"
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
    if (!alert || !String(alert.text || "").trim()) return;
    if (!requirePermission("can_control_live", "show an audience alert")) return;
    this._pushHistory();
    const expiresAt = durationSeconds > 0 ? Date.now() + durationSeconds * 1e3 : null;
    this.activeAlert = { text: String(alert.text).trim(), preset: alert.preset || "custom", expiresAt };
    if (expiresAt) this._armAlertTimer(durationSeconds * 1e3);
    else if (this._alertTimer) {
      clearTimeout(this._alertTimer);
      this._alertTimer = null;
    }
    AuditLogger.log({
      action: "ALERT_SHOWN",
      resource: "Audience Output",
      details: this.activeAlert.text.slice(0, 80)
    });
    this.notify();
  }
  clearAlert() {
    if (this._alertTimer) {
      clearTimeout(this._alertTimer);
      this._alertTimer = null;
    }
    if (!this.activeAlert) return;
    this.activeAlert = null;
    AuditLogger.log({ action: "ALERT_DISMISSED", resource: "Audience Output" });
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
};
var liveStore = new LiveStore();

export {
  AuditLogger,
  PermissionsEngine,
  requirePermission,
  liveStore
};

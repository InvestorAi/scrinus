import {
  appRoleLabel,
  migrateRoleId
} from "./chunk-KNBZO42H.js";

// src/core/eventBus.js
var EventBus = class {
  constructor() {
    this.events = /* @__PURE__ */ new Map();
  }
  /**
   * Subscribe to an event
   * @param {string} eventName
   * @param {Function} callback
   * @returns {Function} Unsubscribe function
   */
  on(eventName, callback) {
    if (!this.events.has(eventName)) {
      this.events.set(eventName, /* @__PURE__ */ new Set());
    }
    this.events.get(eventName).add(callback);
    return () => this.off(eventName, callback);
  }
  /**
   * Unsubscribe from an event
   * @param {string} eventName
   * @param {Function} callback
   */
  off(eventName, callback) {
    if (!this.events.has(eventName)) return;
    const callbacks = this.events.get(eventName);
    callbacks.delete(callback);
    if (callbacks.size === 0) {
      this.events.delete(eventName);
    }
  }
  /**
   * Subscribe to an event once
   * @param {string} eventName
   * @param {Function} callback
   */
  once(eventName, callback) {
    const wrapped = (payload) => {
      this.off(eventName, wrapped);
      callback(payload);
    };
    this.on(eventName, wrapped);
  }
  /**
   * Emit an event to all subscribers
   * @param {string} eventName
   * @param {any} payload
   */
  emit(eventName, payload) {
    if (!this.events.has(eventName)) return;
    const callbacks = Array.from(this.events.get(eventName));
    callbacks.forEach((cb) => {
      try {
        cb(payload);
      } catch (err) {
      }
    });
  }
  /**
   * Clear all event subscribers
   */
  clear() {
    this.events.clear();
  }
};
var eventBus = new EventBus();

// src/app/shellPrefs.js
var SIDEBAR_COLLAPSED_KEY = "scrinus.shell.sidebarCollapsed";
var ShellPrefs = {
  isSidebarCollapsed() {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch (err) {
      return false;
    }
  },
  setSidebarCollapsed(collapsed) {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch (err) {
    }
  }
};

// src/stores/appStore.js
var APP_STATE_KEY = "scrinus.app.state.v2";
var LEGACY_SEED_CHURCH_NAME = "Grace City Community Church";
var LEGACY_SEED_CHURCH_EMAIL = "media@gracecity.org";
var initialChurch = {
  id: "church_default",
  name: "",
  email: "",
  phone: "",
  country: "Nigeria",
  city: "",
  address: "",
  website: "",
  pastor: "",
  language: "English",
  timezone: "West Africa Time (WAT)",
  currency: "NGN (\u20A6)",
  bibleTranslation: "World English Bible (WEB)",
  branding: {
    primaryColor: "#2e7cf6",
    secondaryColor: "#0a1f3d",
    accentColor: "#53c8e8",
    font: "Manrope",
    watermark: "",
    // The church's logo artwork (data URL, set in Church → Visual
    // Identity). Drawn as the corner bug on every Program surface
    // while the Studio's ◆ Logo switch is on (core/churchLogo.js).
    // Placement (owner spec, 2026-12-09): any corner or free,
    // with size + edge-padding controls — see core/churchLogo.js.
    logoDataUrl: "",
    logoPos: "top-right",
    logoX: 50,
    logoY: 50,
    logoSize: 100,
    logoPad: 2.5
  },
  // Per-input-card output transforms (zoom / padding / position),
  // keyed by input card id — set from each card's Input Settings
  // (core/cardTransform.js).
  cardTransforms: {},
  campuses: []
};
var initialUser = {
  id: "user_local_owner",
  name: "",
  email: "",
  role: "role_owner",
  title: ""
};
var initialHealth = {
  audio: { label: "Audio In", status: "Standby", ok: true },
  displays: { label: "Displays", status: "Not configured", ok: true },
  bible: { label: "Bible DB", status: "Indexed (Offline)", ok: true },
  media: { label: "Media Library", status: "Ready", ok: true },
  ai: { label: "AI Speech Engine", status: "Standby", ok: true },
  streaming: { label: "Livestream NDI", status: "Not configured", ok: true },
  storage: { label: "Local Storage", status: "Local", ok: true },
  backup: { label: "Backup Engine", status: "Manual export", ok: true }
};
var DEFAULT_SETTINGS = {
  consoleTheme: "slate",
  consoleDensity: "comfortable",
  glowLevel: "standard",
  glassBlur: "full",
  bibleLayout: "hero",
  bibleRefPos: "top-right",
  transitionStyle: "fade",
  transitionSpeed: "500",
  streamRes: "1080p60",
  recFormat: "webm",
  autoRecordOnStream: false,
  audioSource: "microphone",
  audioInputDeviceId: "",
  recordAudioCleanup: true,
  aiAutopilot: "Assisted",
  aiAutoThreshold: 95
};
var AppStore = class {
  constructor() {
    this.church = initialChurch;
    this.currentUser = initialUser;
    this.activeView = "Dashboard";
    this.systemHealth = initialHealth;
    this.offlineMode = true;
    this.settings = { ...DEFAULT_SETTINGS };
    this.listeners = /* @__PURE__ */ new Set();
    this.loadFromStorage();
  }
  loadFromStorage() {
    try {
      const saved = localStorage.getItem(APP_STATE_KEY) || localStorage.getItem("keryx.app.state.v2") || localStorage.getItem("keryx.app.state.v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.church) {
          const isLegacySeed = parsed.church.name === LEGACY_SEED_CHURCH_NAME && parsed.church.email === LEGACY_SEED_CHURCH_EMAIL;
          this.church = isLegacySeed ? { ...initialChurch } : parsed.church;
        }
        if (parsed.currentUser) {
          this.currentUser = parsed.currentUser;
          if (this.currentUser.role) {
            this.currentUser = { ...this.currentUser, role: migrateRoleId(this.currentUser.role) };
          }
        }
        if (parsed.settings) this.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
      }
      let hash = typeof window !== "undefined" && window.location.hash ? window.location.hash.replace(/^#\/?/, "").trim() : "";
      if (hash && hash !== "/") {
        this.setActiveView(hash);
      } else {
        this.activeView = "Dashboard";
      }
    } catch (e) {
      this.activeView = "Dashboard";
    }
  }
  saveToStorage() {
    try {
      localStorage.setItem(
        APP_STATE_KEY,
        JSON.stringify({
          church: this.church,
          currentUser: this.currentUser,
          activeView: this.activeView,
          settings: this.settings
        })
      );
    } catch (e) {
    }
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  notify() {
    this.saveToStorage();
    this.listeners.forEach((listener) => listener(this.getState()));
    eventBus.emit("app:changed", this.getState());
  }
  getState() {
    return {
      church: this.church,
      currentUser: this.currentUser,
      activeView: this.activeView,
      systemHealth: this.systemHealth,
      offlineMode: this.offlineMode,
      settings: this.settings
    };
  }
  setChurch(churchData) {
    this.church = { ...this.church, ...churchData };
    this.notify();
    eventBus.emit("toast:notify", {
      type: "success",
      title: "Church Updated",
      message: `${this.church.name} profile saved.`
    });
  }
  setCurrentUser(user) {
    this.currentUser = user;
    this.notify();
    eventBus.emit("toast:notify", {
      type: "info",
      title: "Operator Switched",
      message: `Logged in as ${user.name} (${appRoleLabel(user.role)})`
    });
  }
  setSettings(patch) {
    this.settings = { ...this.settings, ...patch || {} };
    this.applyConsoleSettings();
    this.notify();
  }
  /**
   * Apply the appearance/transition preferences to the document root.
   * Called on boot and whenever preferences change. Pure DOM attributes and
   * CSS variables — the stylesheet does the rest.
   */
  applyConsoleSettings() {
    if (typeof document === "undefined" || !document.documentElement) return;
    const st = this.settings || DEFAULT_SETTINGS;
    const root = document.documentElement;
    root.setAttribute("data-console-theme", st.consoleTheme || "slate");
    root.setAttribute("data-console-density", st.consoleDensity || "comfortable");
    root.setAttribute("data-glass-blur", st.glassBlur || "full");
    root.setAttribute("data-glow", st.glowLevel || "standard");
    root.style.setProperty("--live-transition-ms", `${Number(st.transitionSpeed) || 500}ms`);
    root.style.setProperty("--live-transition-style", st.transitionStyle === "cut" ? "step-end" : "ease");
  }
  setActiveView(view) {
    if (!view) return;
    const clean = view.toLowerCase().replace(/[-_/]/g, "");
    const map = {
      "dashboard": "Dashboard",
      "studio": "Studio",
      "service": "Service",
      "present": "Present",
      "bible": "Bible",
      "bibleshow": "Bible",
      "versestage": "Bible",
      "scripturestage": "Bible",
      "scrinusbible": "Bible",
      "customscripture": "CustomScripture",
      "scriptures": "CustomScripture",
      "songs": "Songs",
      "media": "Media",
      "sermons": "Sermons",
      "ai": "AI Center",
      "aicenter": "AI Center",
      "stream": "Stream",
      "outputs": "Outputs",
      "remote": "Remote",
      "analytics": "Analytics",
      "church": "Church",
      "settings": "Settings",
      "superadmin": "Admin",
      "admin": "Admin"
    };
    const target = map[clean] || view;
    if (target !== this.activeView) {
      try {
        ShellPrefs.setSidebarCollapsed(true);
      } catch (e) {
      }
    }
    this.activeView = target;
    try {
      if (typeof window !== "undefined" && window.location) {
        if (target === "Dashboard") {
          if (window.location.hash) {
            history.replaceState(null, "", window.location.pathname + window.location.search);
          }
        } else {
          const hashVal = "#" + target.toLowerCase().replace(/\s+/g, "-");
          if (window.location.hash !== hashVal) {
            history.replaceState(null, "", hashVal);
          }
        }
      }
    } catch (e) {
    }
    this.notify();
  }
  setView(view) {
    if (!view) return;
    const views = ["Dashboard", "Studio", "Service", "Present", "Bible", "CustomScripture", "Songs", "Media", "Sermons", "AI Center", "Stream", "Outputs", "Remote", "Settings", "Admin"];
    const matched = views.find((v) => v.toLowerCase() === String(view).trim().toLowerCase());
    const normalized = matched || view.charAt(0).toUpperCase() + view.slice(1);
    this.setActiveView(normalized);
  }
  toggleOfflineMode() {
    this.offlineMode = !this.offlineMode;
    this.notify();
  }
  updateSystemHealth(key, status, ok = true) {
    if (this.systemHealth[key]) {
      this.systemHealth[key].status = status;
      this.systemHealth[key].ok = ok;
      this.notify();
    }
  }
};
var appStore = new AppStore();

export {
  eventBus,
  ShellPrefs,
  appStore
};

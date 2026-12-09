/**
 * SCRINUS App Store
 * Manages active church, campuses, user session, view routing, and system health.
 */

import { eventBus } from '../core/eventBus.js';
import { migrateRoleId, appRoleLabel } from '../database/schema.js';
import { ShellPrefs } from '../app/shellPrefs.js';

const APP_STATE_KEY = 'scrinus.app.state.v2';

// A fresh install has NO church yet: the empty name is what routes the
// first run into onboarding, where the owner sets up their real church.
// (Before the 2026-12-04 production pass this default was a fictional
// "Grace City Community Church" — demo data presented as the user's own
// church. loadFromStorage below recognises that exact old seed in saved
// state and treats it as not-set-up, so installs that never customised it
// land in onboarding; any church a user actually edited is untouched.)
export const LEGACY_SEED_CHURCH_NAME = 'Grace City Community Church';
export const LEGACY_SEED_CHURCH_EMAIL = 'media@gracecity.org';

const initialChurch = {
  id: 'church_default',
  name: '',
  email: '',
  phone: '',
  country: 'Nigeria',
  city: '',
  address: '',
  website: '',
  pastor: '',
  language: 'English',
  timezone: 'West Africa Time (WAT)',
  currency: 'NGN (₦)',
  bibleTranslation: 'World English Bible (WEB)',
  branding: {
    primaryColor: '#2e7cf6',
    secondaryColor: '#0a1f3d',
    accentColor: '#53c8e8',
    font: 'Manrope',
    watermark: '',
    // The church's logo artwork (data URL, set in Church → Visual
    // Identity). Drawn as the corner bug on every Program surface
    // while the Studio's ◆ Logo switch is on (core/churchLogo.js).
    // Placement (owner spec, 2026-12-09): any corner or free,
    // with size + edge-padding controls — see core/churchLogo.js.
    logoDataUrl: '',
    logoPos: 'top-right',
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

/**
 * The factory-default operator: deliberately NAMELESS. A fresh install
 * must never inherit a pre-named person — the first-run setup (account
 * signup, or onboarding in this-device mode) collects the operator's own
 * name and that person becomes this workspace's owner. The role starts
 * at role_owner because whoever sets up a workspace owns it; the Admin
 * visibility rule is role-based and unchanged. An install that
 * already has a stored user record keeps it exactly as-is (see
 * loadFromStorage) — only the factory seeding of a named person stopped.
 */
const initialUser = {
  id: 'user_local_owner',
  name: '',
  email: '',
  role: 'role_owner',
  title: ''
};

const initialHealth = {
  audio: { label: 'Audio In', status: 'Standby', ok: true },
  displays: { label: 'Displays', status: 'Not configured', ok: true },
  bible: { label: 'Bible DB', status: 'Indexed (Offline)', ok: true },
  media: { label: 'Media Library', status: 'Ready', ok: true },
  ai: { label: 'AI Speech Engine', status: 'Standby', ok: true },
  streaming: { label: 'Livestream NDI', status: 'Not configured', ok: true },
  storage: { label: 'Local Storage', status: 'Local', ok: true },
  backup: { label: 'Backup Engine', status: 'Manual export', ok: true }
};


/**
 * Operator preferences edited in Settings. Persisted inside the existing
 * app-state record (no new storage key). Each field has a real consumer:
 * consoleTheme/consoleDensity/glassBlur/glowLevel -> document root data
 * attributes + CSS variables applied by applyConsoleSettings();
 * bibleLayout/bibleRefPos -> scripture screen classes; transitionStyle/
 * transitionSpeed -> --live-transition-* CSS variables; streamRes/recFormat
 * -> broadcast preference defaults; autoRecordOnStream -> Studio stream
 * start; audioInputDeviceId -> speechEngine microphone selection;
 * audioSource ('microphone' | 'system') -> speechEngine input source
 * (system sound is the desktop app's loopback capture — see
 * core/desktopBridge.js; on the web it is unavailable and the engine
 * says so honestly); recordAudioCleanup -> the sound-cleanup stage
 * of the recording capture chain (core/recordAudio.js), chosen in
 * the Record audio menu and remembered here like every other
 * operator preference.
 */
export const DEFAULT_SETTINGS = {
  consoleTheme: 'slate',
  consoleDensity: 'comfortable',
  glowLevel: 'standard',
  glassBlur: 'full',
  bibleLayout: 'hero',
  bibleRefPos: 'top-right',
  transitionStyle: 'fade',
  transitionSpeed: '500',
  streamRes: '1080p60',
  recFormat: 'webm',
  autoRecordOnStream: false,
  audioSource: 'microphone',
  audioInputDeviceId: '',
  recordAudioCleanup: true,
  aiAutopilot: 'Assisted',
  aiAutoThreshold: 95
};

class AppStore {
  constructor() {
    this.church = initialChurch;
    this.currentUser = initialUser;
    this.activeView = 'Dashboard';
    this.systemHealth = initialHealth;
    this.offlineMode = true;
    this.settings = { ...DEFAULT_SETTINGS };
    this.listeners = new Set();
    this.loadFromStorage();
  }

  loadFromStorage() {
    try {
      const saved = localStorage.getItem(APP_STATE_KEY) || localStorage.getItem('keryx.app.state.v2') || localStorage.getItem('keryx.app.state.v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.church) {
          // Retire the old fictional seed church: if the saved profile is
          // exactly the pre-production demo default (same name AND email,
          // never edited), it was never a real church — treat the install
          // as not set up so onboarding runs. Any edited profile is kept.
          const isLegacySeed =
            parsed.church.name === LEGACY_SEED_CHURCH_NAME &&
            parsed.church.email === LEGACY_SEED_CHURCH_EMAIL;
          this.church = isLegacySeed ? { ...initialChurch } : parsed.church;
        }
        if (parsed.currentUser) {
          this.currentUser = parsed.currentUser;
          // Admin rename migration (2026-12-04): a user record stored
          // before the rename may carry the legacy `role_super_admin`
          // role. Translate it so the operator keeps exactly the access
          // they had; the migrated value is what gets saved from now on.
          if (this.currentUser.role) {
            this.currentUser = { ...this.currentUser, role: migrateRoleId(this.currentUser.role) };
          }
        }
        if (parsed.settings) this.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
      }
      // Check if URL specifies a view via hash, e.g. #Studio. The hash goes
      // through the same normalisation as every other navigation path —
      // it was previously stored raw, so #bible-show / #ai booted into an
      // unmatched view name and fell through to an unhighlighted Dashboard
      // (audit 2026-12-04).
      let hash = typeof window !== 'undefined' && window.location.hash ? window.location.hash.replace(/^#\/?/, '').trim() : '';
      if (hash && hash !== '/') {
        this.setActiveView(hash);
      } else {
        this.activeView = 'Dashboard';
      }
    } catch (e) {
      console.warn('[SCRINUS AppStore] Failed to parse saved app state:', e);
      this.activeView = 'Dashboard';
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
      console.warn('[SCRINUS AppStore] Failed to save app state:', e);
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.saveToStorage();
    this.listeners.forEach((listener) => listener(this.getState()));
    eventBus.emit('app:changed', this.getState());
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
    eventBus.emit('toast:notify', {
      type: 'success',
      title: 'Church Updated',
      message: `${this.church.name} profile saved.`
    });
  }

  setCurrentUser(user) {
    this.currentUser = user;
    this.notify();
    eventBus.emit('toast:notify', {
      type: 'info',
      title: 'Operator Switched',
      message: `Logged in as ${user.name} (${appRoleLabel(user.role)})`
    });
  }


  setSettings(patch) {
    this.settings = { ...this.settings, ...(patch || {}) };
    this.applyConsoleSettings();
    this.notify();
  }

  /**
   * Apply the appearance/transition preferences to the document root.
   * Called on boot and whenever preferences change. Pure DOM attributes and
   * CSS variables — the stylesheet does the rest.
   */
  applyConsoleSettings() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const st = this.settings || DEFAULT_SETTINGS;
    const root = document.documentElement;
    root.setAttribute('data-console-theme', st.consoleTheme || 'slate');
    root.setAttribute('data-console-density', st.consoleDensity || 'comfortable');
    root.setAttribute('data-glass-blur', st.glassBlur || 'full');
    root.setAttribute('data-glow', st.glowLevel || 'standard');
    root.style.setProperty('--live-transition-ms', `${Number(st.transitionSpeed) || 500}ms`);
    root.style.setProperty('--live-transition-style', st.transitionStyle === 'cut' ? 'step-end' : 'ease');
  }

  setActiveView(view) {
    if (!view) return;
    const clean = view.toLowerCase().replace(/[-_/]/g, '');
    const map = {
      'dashboard': 'Dashboard',
      'studio': 'Studio',
      'service': 'Service',
      'present': 'Present',
      'bible': 'Bible',
      'bibleshow': 'Bible',
      'versestage': 'Bible',
      'scripturestage': 'Bible',
      'scrinusbible': 'Bible',
      'customscripture': 'CustomScripture',
      'scriptures': 'CustomScripture',
      'songs': 'Songs',
      'media': 'Media',
      'sermons': 'Sermons',
      'ai': 'AI Center',
      'aicenter': 'AI Center',
      'stream': 'Stream',
      'outputs': 'Outputs',
      'remote': 'Remote',
      'analytics': 'Analytics',
      'church': 'Church',
      'settings': 'Settings',
      'superadmin': 'Admin',
      'admin': 'Admin'
    };
    const target = map[clean] || view;
    // Sidebar auto-collapse rule (owner, 2026-12-04): entering ANY page
    // returns the sidebar to the collapsed icon rail. The user may expand
    // it with the shell toggle while working on a page, but navigation
    // always writes collapsed=true again.
    if (target !== this.activeView) {
      try { ShellPrefs.setSidebarCollapsed(true); } catch (e) {}
    }
    this.activeView = target;
    try {
      if (typeof window !== 'undefined' && window.location) {
        if (target === 'Dashboard') {
          if (window.location.hash) {
            history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        } else {
          const hashVal = '#' + target.toLowerCase().replace(/\s+/g, '-');
          if (window.location.hash !== hashVal) {
            history.replaceState(null, '', hashVal);
          }
        }
      }
    } catch (e) {}
    this.notify();
    // NOTE: no separate 'view:navigate' emit — notify() already emits
    // 'app:changed', which the router renders on. Emitting both made every
    // navigation render the whole shell (and attach every view) twice
    // (audit 2026-12-04).
  }

  setView(view) {
    if (!view) return;
    const views = ['Dashboard', 'Studio', 'Service', 'Present', 'Bible', 'CustomScripture', 'Songs', 'Media', 'Sermons', 'AI Center', 'Stream', 'Outputs', 'Remote', 'Settings', 'Admin'];
    const matched = views.find((v) => v.toLowerCase() === String(view).trim().toLowerCase());
    const normalized = matched || (view.charAt(0).toUpperCase() + view.slice(1));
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
}

export const appStore = new AppStore();


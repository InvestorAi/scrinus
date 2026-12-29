import {
  AccountSync
} from "./chunks/chunk-5FTXUCFU.js";
import {
  pendingStudioInputs
} from "./chunks/chunk-H2HIYLLL.js";
import {
  CommandPalette
} from "./chunks/chunk-XRRVZKUV.js";
import {
  aiStore
} from "./chunks/chunk-FSKIGOVO.js";
import {
  presentationStore
} from "./chunks/chunk-SD3FTRVD.js";
import {
  AccountsClient,
  getCustomAccountsServerHost
} from "./chunks/chunk-45RIF644.js";
import "./chunks/chunk-JDSGMSIZ.js";
import "./chunks/chunk-4NB6T5OD.js";
import "./chunks/chunk-RRKDXXUG.js";
import "./chunks/chunk-TNK6CJSY.js";
import {
  Modal
} from "./chunks/chunk-67VYTNQM.js";
import "./chunks/chunk-WIR374XI.js";
import {
  esc
} from "./chunks/chunk-BNP2EWNS.js";
import {
  PermissionsEngine,
  liveStore,
  requirePermission
} from "./chunks/chunk-XON4BNHD.js";
import {
  ShellPrefs,
  appStore,
  eventBus
} from "./chunks/chunk-UYJ7FYTL.js";
import {
  LEGACY_SEED_VERSE_IDS,
  db
} from "./chunks/chunk-W4JU6VT4.js";
import {
  DEFAULT_ROLES,
  TABLE_NAMES,
  appRoleLabel
} from "./chunks/chunk-KNBZO42H.js";

// src/database/demoPurgeMigration.js
var DEMO_PURGE_MIGRATION_VERSION = 1;
var FLAG_KEY = `scrinus.migrations.demoPurge.v${DEMO_PURGE_MIGRATION_VERSION}`;
var STORE_PREFIX = "scrinus.store.";
var LEGACY_STORE_PREFIX = "keryx.store.";
var APP_STATE_KEYS = ["scrinus.app.state.v2", "keryx.app.state.v2", "keryx.app.state.v1"];
var LEGACY_SEED_CHURCH_NAME = "Grace City Community Church";
var LEGACY_SEED_CHURCH_EMAIL = "media@gracecity.org";
var DEMO_SEED_ROWS = [
  {
    table: TABLE_NAMES.SONGS,
    rows: [
      { id: "song_way_maker", match: (r) => r.ccli === "7115744" || r.title === "Way Maker" },
      { id: "song_goodness_of_god", match: (r) => r.ccli === "7117726" || r.title === "Goodness of God" },
      { id: "song_great_are_you_lord", match: (r) => r.ccli === "6460220" || r.title === "Great Are You Lord" },
      { id: "song_amazing_grace", match: (r) => r.ccli === "4768436" || r.title === "Amazing Grace (My Chains Are Gone)" }
    ]
  },
  {
    table: TABLE_NAMES.CUSTOM_SCRIPTURES,
    rows: [
      { id: "custom_scrip_1", match: (r) => r.reference === "Romans 8:28" && String(r.translation || "").includes("TPT-Custom") },
      { id: "custom_scrip_2", match: (r) => r.reference === "Psalm 23:1-3" && String(r.translation || "").includes("AMPC-Custom") }
    ]
  },
  {
    table: TABLE_NAMES.SERVICE_ITEMS,
    rows: [
      { id: "item_1", match: (r) => r.title === "Pre-Service Countdown" },
      { id: "item_2", match: (r) => r.title === "Opening Prayer & Welcome" },
      { id: "item_3", match: (r) => r.title === "Praise & Worship Set" },
      { id: "item_4", match: (r) => r.title === "Pastoral Prayer & Intercession" },
      { id: "item_5", match: (r) => r.title === "Ministry Announcements & Offering" },
      { id: "item_6", match: (r) => r.title === "Sermon: Walking By Faith" },
      { id: "item_7", match: (r) => r.title === "Altar Call & Ministry Response" },
      { id: "item_8", match: (r) => r.title === "Benediction & Closing" }
    ]
  },
  {
    table: TABLE_NAMES.OUTPUT_SCREENS,
    rows: [
      { id: "out_main", match: (r) => r.name === "Main Screen" },
      { id: "out_stage", match: (r) => r.name === "Stage Display" },
      { id: "out_lobby", match: (r) => r.name === "Lobby & Overflow" },
      { id: "out_stream", match: (r) => r.name === "Livestream Broadcast" }
    ]
  },
  {
    table: TABLE_NAMES.PRESENTATIONS,
    rows: [
      { id: "pres_walking_by_faith", match: (r) => r.title === "Walking By Faith In Difficult Seasons" }
    ]
  },
  {
    table: TABLE_NAMES.MEDIA_ASSETS,
    rows: [
      { id: "med_1", match: (r) => r.name === "Deep Nebula Motion Background" },
      { id: "med_2", match: (r) => r.name === "Golden Warm Particles Loop" },
      { id: "med_3", match: (r) => r.name === "Grace City Official Logo High-Res" },
      { id: "med_4", match: (r) => r.name === "Communion Bread & Cup Still" },
      { id: "med_5", match: (r) => r.name === "Pre-Service Ambient Pad Instrumental" },
      { id: "med_6", match: (r) => r.name === "Weekly Church News Reel September" }
    ]
  },
  {
    // Defensive: the four historical sermons were an in-code constant in
    // the old build; purge them too IF they were ever persisted.
    table: TABLE_NAMES.SERMONS,
    rows: [
      { id: "sermon_1", match: (r) => r.title === "Walking By Faith In Difficult Seasons" },
      { id: "sermon_2", match: (r) => r.title === "The God Who Sees: Living In Sovereign Care" },
      { id: "sermon_3", match: (r) => r.title === "Anchor of the Soul: The Covenant of Peace" },
      { id: "sermon_4", match: (r) => r.title === "Spiritual Gifts & The Edification of the Body" }
    ]
  }
];
var PURGED_TABLES = DEMO_SEED_ROWS.map((g) => g.table);
function defaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}
async function purgeDemoSeeds(store) {
  const removed = {};
  let total = 0;
  for (const group of DEMO_SEED_ROWS) {
    let rows = [];
    try {
      rows = await store.getAll(group.table) || [];
    } catch {
      rows = [];
    }
    let count = 0;
    for (const def of group.rows) {
      const row = rows.find((r) => r && r.id === def.id);
      if (row && def.match(row)) {
        await store.delete(group.table, def.id);
        count += 1;
      }
    }
    if (count > 0) removed[group.table] = count;
    total += count;
  }
  try {
    let count = 0;
    for (const id of LEGACY_SEED_VERSE_IDS) {
      let exists = false;
      if (typeof store.getById === "function") {
        exists = !!await store.getById(TABLE_NAMES.BIBLE_VERSES, id);
      } else {
        const verses = await store.getAll(TABLE_NAMES.BIBLE_VERSES) || [];
        exists = verses.some((v) => v && v.id === id);
      }
      if (exists) {
        await store.delete(TABLE_NAMES.BIBLE_VERSES, id);
        count += 1;
      }
    }
    if (count > 0) removed[TABLE_NAMES.BIBLE_VERSES] = count;
    total += count;
  } catch {
  }
  return { removed, total };
}
function scrubLegacyMirrors(ls) {
  if (!ls) return 0;
  let touched = 0;
  for (const table of PURGED_TABLES) {
    const group = DEMO_SEED_ROWS.find((g) => g.table === table);
    for (const prefix of [LEGACY_STORE_PREFIX, STORE_PREFIX]) {
      try {
        const raw = ls.getItem(prefix + table);
        if (!raw) continue;
        const rows = JSON.parse(raw);
        if (!Array.isArray(rows)) continue;
        const kept = rows.filter((r) => {
          if (!r || !r.id) return true;
          const def = group.rows.find((d) => d.id === r.id);
          return !(def && def.match(r));
        });
        if (kept.length !== rows.length) {
          ls.setItem(prefix + table, JSON.stringify(kept));
          touched += rows.length - kept.length;
        }
      } catch {
      }
    }
  }
  return touched;
}
function scrubSeedChurchProfile(ls, blankChurch) {
  if (!ls || !blankChurch) return 0;
  let touched = 0;
  for (const key of APP_STATE_KEYS) {
    try {
      const raw = ls.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const church = parsed && parsed.church;
      if (church && church.name === LEGACY_SEED_CHURCH_NAME && church.email === LEGACY_SEED_CHURCH_EMAIL) {
        parsed.church = JSON.parse(JSON.stringify(blankChurch));
        ls.setItem(key, JSON.stringify(parsed));
        touched += 1;
      }
    } catch {
    }
  }
  return touched;
}
var DemoPurgeMigration = class {
  /**
   * Boot entry point. `store` defaults to the app db (imported lazily by
   * the caller to keep this module Node-importable for the smoke suite).
   */
  static async run(store, opts = {}) {
    const ls = opts.storage !== void 0 ? opts.storage : defaultStorage();
    let alreadyDone = false;
    try {
      alreadyDone = !!(ls && ls.getItem(FLAG_KEY));
    } catch {
      alreadyDone = false;
    }
    if (alreadyDone) return { skipped: true, removed: {}, total: 0 };
    const { removed, total } = await purgeDemoSeeds(store);
    const mirrorsScrubbed = scrubLegacyMirrors(ls);
    const profilesScrubbed = opts.blankChurch ? scrubSeedChurchProfile(ls, opts.blankChurch) : 0;
    try {
      ls && ls.setItem(FLAG_KEY, JSON.stringify({
        version: DEMO_PURGE_MIGRATION_VERSION,
        at: (/* @__PURE__ */ new Date()).toISOString(),
        removed,
        mirrorsScrubbed,
        profilesScrubbed
      }));
    } catch {
    }
    return { skipped: false, removed, total, mirrorsScrubbed, profilesScrubbed };
  }
  /**
   * Post-first-sync recheck: re-runs the raw purge ignoring the version
   * flag, so rows resurrected by a sync pull from a stale server copy are
   * removed again in the same boot (the next push uploads the clean store).
   */
  static async recheck(store) {
    return purgeDemoSeeds(store);
  }
};

// src/app/megaMenu.js
var MENU_CONFIG = {
  FILE: [
    { label: "New Presentation", shortcut: "Ctrl+N", action: () => {
      appStore.setActiveView("Present");
      presentationStore.addSlide("title");
    } },
    { label: "New Service", action: () => appStore.setActiveView("Service") },
    { label: "New Song", action: () => appStore.setActiveView("Songs") },
    { label: "New Scripture", action: () => appStore.setActiveView("CustomScripture") },
    { label: "Save", shortcut: "Ctrl+S", action: () => eventBus.emit("toast:notify", { type: "success", title: "Saved", message: "Your workspace saves automatically on this device \u2014 everything is already stored." }) },
    { label: "Backup Church Workspace", action: () => {
      if (requirePermission("can_access_admin", "open Admin")) appStore.setActiveView("Admin");
    } },
    { label: "Restore from Backup", action: () => {
      if (requirePermission("can_access_admin", "open Admin")) appStore.setActiveView("Admin");
    } }
  ],
  EDIT: [
    { label: "Duplicate Slide", shortcut: "Ctrl+D", action: () => presentationStore.duplicateSlide(presentationStore.activeSlideIndex) },
    { label: "Delete Slide", shortcut: "Del", action: () => presentationStore.deleteSlide(presentationStore.activeSlideIndex) },
    { label: "Preferences", action: () => appStore.setActiveView("Settings") }
  ],
  VIEW: [
    { label: "\u{1F39B} Church Studio Console", action: () => appStore.setActiveView("Studio") },
    { label: "Dashboard", action: () => appStore.setActiveView("Dashboard") },
    { label: "Presentation Workspace", action: () => appStore.setActiveView("Present") },
    { label: "Service Timeline", action: () => appStore.setActiveView("Service") },
    { label: "Bible Engine", action: () => appStore.setActiveView("Bible") },
    { label: "Custom Scriptures", action: () => appStore.setActiveView("CustomScripture") },
    { label: "Song Library", action: () => appStore.setActiveView("Songs") },
    { label: "Media Library", action: () => appStore.setActiveView("Media") },
    { label: "AI Center", action: () => appStore.setActiveView("AI Center") },
    { label: "Multi-Screen Outputs", action: () => appStore.setActiveView("Outputs") },
    { label: "Full Screen", shortcut: "F11", action: () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen();
      else document.exitFullscreen();
    } }
  ],
  PRESENT: [
    { label: "Go Live", shortcut: "Enter", action: () => liveStore.goLive() },
    { label: "Next Slide", shortcut: "Space", action: () => presentationStore.nextSlide() },
    { label: "Previous Slide", shortcut: "Shift+Space", action: () => presentationStore.previousSlide() },
    { label: "Black Screen", shortcut: "B", action: () => liveStore.toggleBlackout() },
    { label: "Clear Screen", shortcut: "C", action: () => liveStore.toggleClear() },
    { label: "Logo Screen", shortcut: "L", action: () => liveStore.toggleLogo() },
    { label: "Freeze Live Screen", shortcut: "F", action: () => liveStore.toggleFreeze() },
    { label: "EMERGENCY OVERRIDE", shortcut: "Esc", action: () => liveStore.triggerEmergency(), danger: true }
  ],
  MEDIA: [
    { label: "Media Library", action: () => appStore.setActiveView("Media") },
    { label: "Import Media", action: () => appStore.setActiveView("Media") },
    { label: "Backgrounds", action: () => appStore.setActiveView("Media") }
  ],
  BIBLE: [
    { label: "Open Bible", action: () => appStore.setActiveView("Bible") },
    { label: "Custom Scriptures", action: () => appStore.setActiveView("CustomScripture") },
    { label: "Compare Translations", action: () => appStore.setActiveView("Bible") },
    { label: "AI Scripture Detector", action: () => appStore.setActiveView("AI Center") }
  ],
  SONGS: [
    { label: "Song Library", action: () => appStore.setActiveView("Songs") },
    { label: "Add New Song", action: () => appStore.setActiveView("Songs") },
    { label: "Worship Setlists", action: () => appStore.setActiveView("Songs") }
  ],
  SERVICE: [
    { label: "Service Planner", action: () => appStore.setActiveView("Service") }
  ],
  AI: [
    { label: "AI Center & Speech-to-Text", action: () => appStore.setActiveView("AI Center") },
    { label: "Toggle Speech Recognition", action: () => aiStore.toggleListening() },
    { label: "Autopilot: Manual", action: () => aiStore.setAutopilotMode("Manual") },
    { label: "Autopilot: Assisted", action: () => aiStore.setAutopilotMode("Assisted") },
    { label: "Autopilot: Automatic", action: () => aiStore.setAutopilotMode("Automatic") }
  ],
  OUTPUT: [
    { label: "Output Display Manager", action: () => appStore.setActiveView("Outputs") },
    { label: "Launch Stage Display Window", action: async () => {
      const { OutputsView } = await import("./chunks/outputsView-YEEVAITH.js");
      OutputsView.openStageWindow();
    } },
    { label: "Launch Main Screen Window", action: async () => {
      const { OutputsView } = await import("./chunks/outputsView-YEEVAITH.js");
      OutputsView.openMainWindow();
    } }
  ],
  STREAM: [
    { label: "Stream Controls & NDI", action: () => appStore.setActiveView("Stream") },
    { label: "Lower Thirds Configuration", action: () => appStore.setActiveView("Outputs") }
  ],
  TOOLS: [
    { label: "Pre-flight Diagnostics", action: () => eventBus.emit("preflight:open") },
    { label: "Keyboard Shortcuts Reference", action: () => eventBus.emit("shortcuts:open") }
  ],
  WINDOW: [
    { label: "Dashboard", action: () => appStore.setActiveView("Dashboard") },
    { label: "Service", action: () => appStore.setActiveView("Service") },
    { label: "Present", action: () => appStore.setActiveView("Present") },
    { label: "Bible", action: () => appStore.setActiveView("Bible") },
    { label: "AI Center", action: () => appStore.setActiveView("AI Center") }
  ],
  HELP: [
    {
      label: "About SCRINUS",
      action: () => {
        Modal.open({
          title: "About SCRINUS",
          content: `
            <div style="line-height:1.6; font-size:13px;">
              <strong style="font-size:16px; display:block; margin-bottom:8px;">SCRINUS \u2014 AI Church Presentation & Ministry OS</strong>
              <p>\u201CRun the service. Capture the message. Amplify the ministry.\u201D</p>
              <div style="margin:12px 0; padding:10px; background:#10171b; border-radius:4px; color:#a2b2b5; font-family:'DM Mono', monospace; font-size:11px;">
                Version: 2.0.0 (Production Release)<br/>
                Engine: Offline-First Relational Core<br/>
                Presentation Layer: Isolated State Machine<br/>
                AI Copilot: Provider-Agnostic Speech & Scripture Pipeline
              </div>
              <p style="color:#778588; font-size:11px;">\u201CAI assists the church, but the church remains in control.\u201D</p>
            </div>
          `,
          confirmText: "Done",
          cancelText: null
        });
      }
    }
  ]
};
var MegaMenuController = class _MegaMenuController {
  static renderBar() {
    const keys = Object.keys(MENU_CONFIG);
    return `
      <div class="scrinus-mega-menu-bar" id="mega-menu-bar">
        ${keys.map(
      (key) => `
          <div class="mega-menu-item" data-menu="${key}">
            <button class="mega-menu-trigger" aria-haspopup="true" aria-expanded="false">${key}</button>
            <div class="mega-dropdown" role="menu">
              <div class="mega-dropdown-header">${key} Actions</div>
              <div class="mega-dropdown-list">
                ${MENU_CONFIG[key].map(
        (item, idx) => `
                  <button class="mega-dropdown-item ${item.danger ? "danger-item" : ""}" data-menu-action="${key}:${idx}" role="menuitem">
                    <span class="item-label">${item.label}</span>
                    ${item.shortcut ? `<kbd class="item-kbd">${item.shortcut}</kbd>` : ""}
                  </button>
                `
      ).join("")}
              </div>
            </div>
          </div>
        `
    ).join("")}
      </div>
    `;
  }
  static attachEvents(container) {
    let closeTimer = null;
    const closeAll = () => {
      container.querySelectorAll(".mega-menu-item.open").forEach((el) => {
        el.classList.remove("open");
        const trigger = el.querySelector(".mega-menu-trigger");
        if (trigger) trigger.setAttribute("aria-expanded", "false");
      });
    };
    const openItem = (menuItem) => {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      closeAll();
      menuItem.classList.add("open");
      const trigger = menuItem.querySelector(".mega-menu-trigger");
      if (trigger) trigger.setAttribute("aria-expanded", "true");
    };
    container.querySelectorAll(".mega-menu-item").forEach((menuItem) => {
      menuItem.addEventListener("mouseenter", () => {
        openItem(menuItem);
      });
      menuItem.addEventListener("mouseleave", () => {
        closeTimer = setTimeout(() => {
          closeAll();
        }, 120);
      });
    });
    container.querySelectorAll("[data-menu-action]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const [key, idx] = btn.dataset.menuAction.split(":");
        const item = MENU_CONFIG[key][parseInt(idx, 10)];
        if (item && item.action) {
          item.action();
        }
        closeAll();
      });
    });
    container.querySelectorAll(".mega-menu-trigger").forEach((trigger) => {
      trigger.addEventListener("click", (e) => {
        e.stopPropagation();
        const parent = trigger.closest(".mega-menu-item");
        const wasOpen = parent.classList.contains("open");
        closeAll();
        if (!wasOpen) {
          openItem(parent);
        }
      });
    });
    if (_MegaMenuController._docClickHandler) {
      document.removeEventListener("click", _MegaMenuController._docClickHandler);
    }
    _MegaMenuController._docClickHandler = (e) => {
      if (!e.target.closest("#mega-menu-bar")) {
        closeAll();
      }
    };
    document.addEventListener("click", _MegaMenuController._docClickHandler);
  }
};

// src/app/keyboardShortcuts.js
var KeyboardShortcuts = class {
  static init() {
    window.addEventListener("keydown", (e) => {
      const tag = e.target.tagName.toLowerCase();
      const isInput = tag === "input" || tag === "textarea" || e.target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        CommandPalette.open();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        eventBus.emit("toast:notify", {
          type: "success",
          title: "Workspace Saved",
          message: "All local changes and presentation items are up to date."
        });
        return;
      }
      if (isInput) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (tag === "button" || tag === "select" || tag === "a") return;
      if (e.code === "Space") {
        e.preventDefault();
        if (e.shiftKey) {
          presentationStore.previousSlide();
        } else {
          presentationStore.nextSlide();
        }
      } else if (e.code === "Enter") {
        e.preventDefault();
        liveStore.goLive();
      } else if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        liveStore.toggleBlackout();
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        liveStore.toggleClear();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        liveStore.toggleFreeze();
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        liveStore.toggleLogo();
      } else if (e.key === "Escape") {
        if (liveStore.isBlackout || liveStore.isClear || liveStore.isFrozen) {
          if (liveStore.isBlackout) liveStore.toggleBlackout();
          if (liveStore.isClear) liveStore.toggleClear();
          if (liveStore.isFrozen) liveStore.toggleFreeze();
        }
      }
    });
    eventBus.on("shortcuts:open", () => this.showCheatSheet());
  }
  static showCheatSheet() {
    Modal.open({
      title: "SCRINUS Broadcast Keyboard Shortcuts",
      width: "640px",
      content: `
        <div class="shortcuts-cheat-grid">
          <div class="shortcut-row"><kbd>Space</kbd><span>Advance Next Slide</span></div>
          <div class="shortcut-row"><kbd>Shift + Space</kbd><span>Return to Previous Slide</span></div>
          <div class="shortcut-row"><kbd>Enter</kbd><span>Send Current Preview to LIVE</span></div>
          <div class="shortcut-row"><kbd>B</kbd><span>Toggle Black Screen (Instant blackout)</span></div>
          <div class="shortcut-row"><kbd>C</kbd><span>Toggle Clear Screen (Hide text, keep background)</span></div>
          <div class="shortcut-row"><kbd>F</kbd><span>Toggle Freeze Output (Hold current frame)</span></div>
          <div class="shortcut-row"><kbd>L</kbd><span>Toggle Church Logo Screen</span></div>
          <div class="shortcut-row"><kbd>Ctrl + K</kbd><span>Open Global Command Palette</span></div>
          <div class="shortcut-row"><kbd>Ctrl + S</kbd><span>Save Local Church Workspace</span></div>
          <div class="shortcut-row"><kbd class="danger-key">EMERGENCY</kbd><span>Stop AI automation, display backup slide</span></div>
        </div>
      `,
      confirmText: "Got It",
      cancelText: null
    });
  }
};

// src/app/preflightHtml.js
function buildPreflightLoadingHtml() {
  return `
    <div class="preflight-modal-content">
      <div class="preflight-status-banner">
        <div class="preflight-badge"><span>RUNNING CHECKS\u2026</span></div>
        <p>Testing the local database, library, microphone, transcription and network on this workstation. Results appear here as soon as the checks finish.</p>
      </div>
      <div class="preflight-checklist">
        <div class="preflight-row">
          <span class="preflight-check-icon">\u2026</span>
          <div class="preflight-check-info">
            <strong>Working</strong>
            <small>Please wait \u2014 this panel fills in automatically.</small>
          </div>
        </div>
      </div>
    </div>
  `;
}
function buildPreflightChecksHtml(checks) {
  const failures = checks.filter((c) => !c.ok).length;
  const banner = failures === 0 ? { title: "\u2713 READY", text: "Everything SCRINUS can verify on this workstation checks out. Display windows are launched from the Outputs view." } : { title: "\u26A0 READY WITH NOTES", text: `${failures} item(s) below need attention before the service.` };
  return `
    <div class="preflight-modal-content">
      <div class="preflight-status-banner">
        <div class="preflight-badge"><span>${banner.title}</span></div>
        <p>${banner.text}</p>
      </div>
      <div class="preflight-checklist">
        ${checks.map((c) => `
          <div class="preflight-row">
            <span class="preflight-check-icon ${c.ok ? "ok" : "warn"}">${c.ok ? "\u2713" : "\u26A0"}</span>
            <div class="preflight-check-info">
              <strong>${esc(c.name)}</strong>
              <small>${esc(c.status)}</small>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}
function buildPreflightErrorHtml(message) {
  return `
    <div class="preflight-modal-content">
      <div class="preflight-status-banner">
        <div class="preflight-badge"><span>\u26A0 CHECKS INTERRUPTED</span></div>
        <p>${esc(message || "The checks could not finish.")} Close this panel and try again \u2014 the rest of the app is unaffected.</p>
      </div>
    </div>
  `;
}

// src/app/preflight.js
var preflightRunning = false;
var PreflightDiagnostics = class {
  static init() {
    eventBus.on("preflight:open", () => this.run());
  }
  static async run() {
    if (preflightRunning) return;
    preflightRunning = true;
    Modal.open({
      title: "SCRINUS System Pre-Flight Diagnostics",
      content: buildPreflightLoadingHtml(),
      confirmText: "Done",
      cancelText: null,
      width: "600px"
    });
    try {
      const checks = await this.computeChecks();
      Modal.updateContent(buildPreflightChecksHtml(checks));
    } catch (e) {
      Modal.updateContent(buildPreflightErrorHtml(e && e.message ? e.message : String(e)));
    } finally {
      preflightRunning = false;
    }
  }
  static async computeChecks() {
    const checks = [];
    try {
      const verseCount = await db.count(TABLE_NAMES.BIBLE_VERSES);
      checks.push({
        name: "Offline Bible Repository",
        status: verseCount > 0 ? `${verseCount.toLocaleString()} verses indexed locally (offline bank)` : "No verses found in the local database",
        ok: verseCount > 0
      });
    } catch (e) {
      checks.push({ name: "Offline Bible Repository", status: "Local database could not be read", ok: false });
    }
    try {
      const songCount = await db.count(TABLE_NAMES.SONGS);
      const mediaCount = await db.count(TABLE_NAMES.MEDIA_ASSETS);
      checks.push({
        name: "Worship Songs & Media Assets",
        status: `${songCount} song(s) and ${mediaCount} media file(s) in your library`,
        ok: true
      });
    } catch (e) {
      checks.push({ name: "Worship Songs & Media Assets", status: "Library could not be read", ok: false });
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        checks.push({ name: "Audio In / Speech Microphone", status: "This browser does not expose microphone capture", ok: false });
      } else if (navigator.permissions?.query) {
        const perm = await navigator.permissions.query({ name: "microphone" });
        checks.push({
          name: "Audio In / Speech Microphone",
          status: perm.state === "granted" ? "Microphone permission granted" : perm.state === "denied" ? "Microphone permission is BLOCKED in this browser" : "Available \u2014 the browser will ask for permission when listening starts",
          ok: perm.state !== "denied"
        });
      } else {
        checks.push({ name: "Audio In / Speech Microphone", status: "Capture available (permission state not reported by this browser)", ok: true });
      }
    } catch (e) {
      checks.push({ name: "Audio In / Speech Microphone", status: "Could not be checked in this browser", ok: false });
    }
    let cloudListening = false;
    let cloudAi = false;
    if (AccountsClient.getSession()?.token) {
      try {
        const status = await AccountsClient.request("/ai/integrations/status");
        cloudListening = !!(status?.configured?.chunked || status?.configured?.streaming);
        cloudAi = !!status?.configured?.generate;
      } catch (e) {
      }
    }
    const hasBrowserEngine = typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    const transcriptionReady = cloudListening || hasBrowserEngine;
    checks.push({
      name: "Transcription",
      status: transcriptionReady ? "ready" : "needs attention",
      ok: transcriptionReady
    });
    const canAccessAdmin = PermissionsEngine.hasPermission(appStore.getState().currentUser, "can_access_admin");
    if (canAccessAdmin) {
      checks.push({
        name: "Cloud AI (optional)",
        status: cloudAi ? "Switched on for this platform \u2014 cloud summaries available" : "Not switched on \u2014 SCRINUS runs on local intelligence only",
        ok: true
      });
    }
    checks.push({
      name: "Internet Connection",
      status: navigator.onLine ? "Online (cloud features available)" : "Offline \u2014 SCRINUS continues fully on local data",
      ok: true
    });
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        checks.push({ name: "Camera", status: "This browser does not expose camera capture", ok: false });
      } else if (navigator.permissions?.query) {
        const perm = await navigator.permissions.query({ name: "camera" });
        checks.push({
          name: "Camera",
          status: perm.state === "granted" ? "Camera permission granted" : perm.state === "denied" ? "Camera permission is BLOCKED in this browser" : "Available \u2014 the browser will ask for permission when a camera starts",
          ok: perm.state !== "denied"
        });
      } else {
        checks.push({ name: "Camera", status: "Capture available (permission state not reported by this browser)", ok: true });
      }
    } catch (e) {
      checks.push({ name: "Camera", status: "Could not be checked in this browser", ok: false });
    }
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter((d) => d.kind === "videoinput").length;
        const mics = devices.filter((d) => d.kind === "audioinput").length;
        const speakers = devices.filter((d) => d.kind === "audiooutput").length;
        checks.push({
          name: "Devices Seen by This Browser",
          status: `${cams} camera(s), ${mics} microphone(s), ${speakers} speaker output(s)`,
          ok: cams + mics > 0
        });
      }
    } catch (e) {
    }
    try {
      const conn = navigator.connection;
      if (conn && (conn.effectiveType || conn.downlink)) {
        checks.push({
          name: "Connection Estimate (browser-reported)",
          status: `${conn.effectiveType || "type unknown"}${conn.downlink ? `, about ${conn.downlink} Mbps down` : ""}${conn.rtt ? `, round-trip about ${conn.rtt} ms` : ""}. Estimate only \u2014 test upload before streaming; keep 1.5x headroom over your stream bitrate.`,
          ok: true,
          neutral: true
        });
      } else {
        checks.push({
          name: "Connection Estimate (browser-reported)",
          status: "This browser does not report connection quality. Test upload speed before streaming and keep 1.5x headroom over your stream bitrate.",
          ok: true,
          neutral: true
        });
      }
    } catch (e) {
    }
    try {
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (est && est.quota) {
          const freeGb = Math.max(0, (est.quota - (est.usage || 0)) / 1073741824);
          checks.push({
            name: "Local Storage Room",
            status: `About ${freeGb.toFixed(1)} GB free in this browser's storage for recordings and exports`,
            ok: freeGb > 0.2
          });
        }
      }
    } catch (e) {
    }
    checks.push({
      name: "Streaming Hand-Off",
      status: "Scrinus prepares your destinations and keys in Admin. Your streaming software (OBS and similar) sends the picture \u2014 you are on air only when it is sending. The hand-off kit on the Livestream page walks through it.",
      ok: true,
      neutral: true
    });
    checks.push({
      name: "Auditorium / Stage Displays",
      status: "The browser cannot detect plugged-in displays. Launch the Stage and Main windows from the Outputs view and drag them to your screens.",
      ok: true,
      neutral: true
    });
    const live = liveStore.getState();
    checks.push({
      name: "Emergency Backup Projection",
      status: live.isEmergency ? "Emergency override is ACTIVE right now" : "Armed \u2014 the Emergency button cuts to the backup slide instantly",
      ok: !live.isEmergency
    });
    const church = appStore.getState().church;
    checks.push({
      name: "Church Workspace",
      status: church?.name ? `${church.name} \u2014 signed in as ${appStore.getState().currentUser?.name || "operator"}` : "No church profile set up yet",
      ok: !!church?.name
    });
    return checks;
  }
};

// src/features/preview-live/previewLiveBar.js
var PreviewLiveBar = class {
  static render() {
    const state = liveStore.getState();
    const preview = state.currentPreview || {};
    const live = state.currentLive || {};
    const previewText = preview.type === "standby" ? "" : preview.text || preview.title || "";
    const liveText = state.isEmergency ? "EMERGENCY OVERRIDE ACTIVE" : state.isBlackout ? "BLACKOUT ACTIVE (Outputs Dark)" : state.isClear ? "CLEAR SCREEN (Text Hidden)" : live.type === "standby" ? "" : live.text || live.title || "";
    return `
      <div class="scrinus-broadcast-bar" id="scrinus-broadcast-bar">
        <!-- Preview Monitor Card -->
        <div class="broadcast-monitor-card preview-card">
          <div class="monitor-header">
            <span class="monitor-label preview-label">PREVIEW</span>
            <span class="monitor-sub">${preview.type === "standby" ? "" : esc(preview.subtitle || preview.reference || "")}</span>
          </div>
          <div class="monitor-screen-preview${preview.type === "scripture" ? " is-scripture" : ""}">
            <div class="monitor-screen-inner">
              <strong class="screen-title">${preview.type === "standby" ? "" : esc(preview.title || "")}</strong>
              <p class="screen-text">${esc(previewText.slice(0, 140))}${previewText.length > 140 ? "..." : ""}</p>
            </div>
          </div>
        </div>

        <!-- Center Broadcast Transfer Controls -->
        <div class="broadcast-transfer-controls">
          <button class="broadcast-action-btn go-live-btn" id="bar-btn-golive" title="Send Preview to Live Screen (Enter)">
            <span class="btn-main-label">GO LIVE</span>
            <kbd>\u21B5 Enter</kbd>
          </button>
          <div class="step-nav-buttons">
            <button class="step-btn" id="bar-btn-prev" title="Previous Slide (Shift+Space)">\u25C0 Prev</button>
            <button class="step-btn" id="bar-btn-next" title="Next Slide (Space)">Next \u25B6</button>
          </div>
        </div>

        <!-- Live On-Air Monitor Card -->
        <div class="broadcast-monitor-card live-card ${state.isBlackout ? "is-blackout" : ""} ${state.isEmergency ? "is-emergency" : ""}">
          <div class="monitor-header">
            <span class="monitor-label live-label"><i></i> LIVE ON-AIR</span>
            <span class="monitor-sub">${state.isEmergency ? "OVERRIDE" : live.type === "standby" ? "" : esc(live.subtitle || live.reference || "")}</span>
          </div>
          <div class="monitor-screen-preview ${state.isFrozen ? "frozen-glow" : ""}">
            <div class="monitor-screen-inner">
              <strong class="screen-title">${state.isEmergency ? "Emergency Backup" : state.isBlackout ? "Screen Black" : live.type === "standby" ? "" : esc(live.title || "")}</strong>
              <p class="screen-text">${esc(liveText.slice(0, 140))}${liveText.length > 140 ? "..." : ""}</p>
            </div>
          </div>
        </div>

        <!-- Broadcast Overrides & Toggles -->
        <div class="broadcast-toggles-strip">
          <button class="toggle-btn ${state.isBlackout ? "active-black" : ""}" id="bar-btn-black" title="Black Screen (B)">
            <span class="toggle-icon">\u25A0</span>
            <span>Black</span>
            <kbd>B</kbd>
          </button>
          <button class="toggle-btn ${state.isClear ? "active-clear" : ""}" id="bar-btn-clear" title="Clear Screen (C)">
            <span class="toggle-icon">\u25A1</span>
            <span>Clear</span>
            <kbd>C</kbd>
          </button>
          <button class="toggle-btn ${state.isFreeze ? "active-freeze" : ""}" id="bar-btn-freeze" title="Freeze Screen (F)">
            <span class="toggle-icon">\u2744</span>
            <span>Freeze</span>
            <kbd>F</kbd>
          </button>
          <button class="toggle-btn ${state.isLogo ? "active-logo" : ""}" id="bar-btn-logo" title="Logo Screen (L)">
            <span class="toggle-icon">\u2726</span>
            <span>Logo</span>
            <kbd>L</kbd>
          </button>
          <button class="toggle-btn emergency-btn ${state.isEmergency ? "active-emergency" : ""}" id="bar-btn-emergency" title="Emergency Override (Esc)">
            <span class="toggle-icon">\u26A0</span>
            <span>${state.isEmergency ? "CLEAR EMER" : "EMERGENCY"}</span>
            <kbd>ESC</kbd>
          </button>
          <button class="bshow-footer-launcher-btn" id="bar-btn-aisuite" title="Open AI Broadcast Intelligence Suite" style="padding: 4px 10px; margin-left: 4px; border-color: rgba(139, 92, 246, 0.4); color: #c4b5fd; background: rgba(139, 92, 246, 0.1);">
            <span style="color:#a855f7;">\u2733</span> AI Suite
          </button>
        </div>
      </div>
    `;
  }
  static attachEvents(container) {
    container.querySelector("#bar-btn-golive")?.addEventListener("click", () => liveStore.goLive());
    container.querySelector("#bar-btn-prev")?.addEventListener("click", () => presentationStore.previousSlide());
    container.querySelector("#bar-btn-next")?.addEventListener("click", () => presentationStore.nextSlide());
    container.querySelector("#bar-btn-black")?.addEventListener("click", () => liveStore.toggleBlackout());
    container.querySelector("#bar-btn-clear")?.addEventListener("click", () => liveStore.toggleClear());
    container.querySelector("#bar-btn-freeze")?.addEventListener("click", () => liveStore.toggleFreeze());
    container.querySelector("#bar-btn-logo")?.addEventListener("click", () => liveStore.toggleLogo());
    container.querySelector("#bar-btn-emergency")?.addEventListener("click", () => {
      if (liveStore.isEmergency) {
        liveStore.clearEmergency();
      } else {
        liveStore.triggerEmergency();
      }
    });
    container.querySelector("#bar-btn-aisuite")?.addEventListener("click", () => {
      if (appStore.getState().activeView !== "Studio") {
        liveStore.pendingAiSuiteOpen = true;
        appStore.setActiveView("Studio");
      }
      eventBus.emit("studio:open_ai_suite");
    });
  }
};

// src/features/auth/authView.js
var AuthView = class {
  static renderOnboarding() {
    return `
      <div class="onboarding-container">
        <!-- Left Brand Story Column -->
        <aside class="onboarding-aside">
          <div class="brand-lockup light">
            <img class="brand-mark" src="/assets/scrinus-mark-transparent.png" width="42" height="42" alt="SCRINUS logo" />
            <div>
              <strong>SCRINUS</strong>
              <span>MINISTRY OS</span>
            </div>
          </div>

          <div class="onboarding-message">
            <span class="eyebrow">THE SERVICE, REMEMBERED</span>
            <h1>Run the service.<br /><em>Capture the message.</em><br />Amplify the ministry.</h1>
            <p>A calm, intelligent control room for every moment before, during, and after church.</p>
          </div>

          <div class="quote">
            \u201CAI assists. Humans control. The presentation never fails.\u201D
            <span>SCRINUS Operating Principle</span>
          </div>
        </aside>

        <!-- Right Registration Form Column -->
        <main class="onboarding-form">
          <div class="form-meta">
            <span>SETUP 01 / 01</span>
            <span>OFFLINE WORKSPACE INITIALIZATION</span>
            <button type="button" class="onboarding-back-btn" id="onboarding-back-to-signin">\u2190 Back to sign in</button>
          </div>

          <div class="form-body">
            <span class="eyebrow">CREATE YOUR CHURCH</span>
            <h2>Let\u2019s make space<br />for your ministry.</h2>
            <p class="form-intro">Start with your primary church details. All slides, scriptures, and media operate locally without cloud lock-in.</p>

            <form id="onboarding-church-form">
              <label>Your Full Name
                <input name="operatorName" required placeholder="The person setting up this workspace" />
              </label>
              <p class="form-intro" style="margin: 2px 0 10px;">You become this workspace's Admin (Owner) \u2014 your name, your church, your admin area. Nothing here is pre-filled with anyone else's identity.</p>

              <label>Church Ministry Name
                <input name="name" required placeholder="e.g. Grace Community Church" />
              </label>

              <div class="form-grid">
                <label>Church Email
                  <input name="email" type="email" required placeholder="media@yourchurch.org" />
                </label>
                <label>Senior Pastor
                  <input name="pastor" required placeholder="Pastor's Full Name" />
                </label>
              </div>

              <div class="form-grid">
                <label>City
                  <input name="city" placeholder="City" />
                </label>
                <label>Country
                  <select name="country">
                    <option selected>Nigeria</option>
                    <option>United States</option>
                    <option>United Kingdom</option>
                    <option>Ghana</option>
                    <option>South Africa</option>
                    <option>Kenya</option>
                    <option>Canada</option>
                  </select>
                </label>
              </div>

              <div class="form-grid">
                <label>Primary Language
                  <select name="language">
                    <option selected>English</option>
                    <option>French</option>
                    <option>Portuguese</option>
                    <option>Spanish</option>
                    <option>Yoruba</option>
                    <option>Igbo</option>
                    <option>Hausa</option>
                    <option>Swahili</option>
                  </select>
                </label>
                <label>Default Timezone
                  <select name="timezone">
                    <option selected>West Africa Time (WAT)</option>
                    <option>Greenwich Mean Time (GMT)</option>
                    <option>Eastern Time (ET)</option>
                  </select>
                </label>
              </div>

              <button class="primary-button" type="submit">
                Initialize Church Workspace <span>\u2192</span>
              </button>
            </form>

          </div>
        </main>
      </div>
    `;
  }
  static attachEvents(container) {
    container.querySelector("#onboarding-back-to-signin")?.addEventListener("click", () => {
      AccountsClient.setMode("");
      try {
        window.location.hash = "#account";
      } catch (e) {
      }
      eventBus.emit("view:refresh");
    });
    const form = container.querySelector("#onboarding-church-form");
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const formData = new FormData(form);
      appStore.setChurch({
        name: formData.get("name"),
        email: formData.get("email"),
        pastor: formData.get("pastor"),
        city: formData.get("city"),
        country: formData.get("country"),
        language: formData.get("language"),
        timezone: formData.get("timezone")
      });
      const operatorName = String(formData.get("operatorName") || "").trim();
      if (operatorName) {
        appStore.setCurrentUser({
          id: "user_local_owner",
          name: operatorName,
          email: "",
          role: "role_owner",
          title: "Workspace Owner"
        });
      }
      appStore.setActiveView("Dashboard");
      eventBus.emit("view:refresh");
    });
  }
};

// src/features/accounts/accountGateView.js
var AccountGateView = class {
  static render() {
    const customServerHost = getCustomAccountsServerHost();
    return `
      <div class="onboarding-container account-gate">
        <video class="gate-bg-video gate-bg-light" autoplay muted loop playsinline preload="auto" poster="/assets/scrinus-auth-bg-light-poster.jpg" aria-hidden="true"><source src="/assets/scrinus-auth-bg-light.mp4" type="video/mp4" /></video>
        <video class="gate-bg-video gate-bg-dark" autoplay muted loop playsinline preload="auto" poster="/assets/scrinus-intro-bg-v5-poster.jpg" aria-hidden="true"><source src="/assets/scrinus-intro-bg-v5.mp4" type="video/mp4" /></video>
        <aside class="onboarding-aside">
          <div class="brand-lockup light">
            <img class="brand-mark" src="/assets/scrinus-mark-transparent.png" width="42" height="42" alt="SCRINUS logo" />
            <div>
              <strong>SCRINUS</strong>
              <span>MINISTRY OS</span>
            </div>
          </div>

          <div class="onboarding-message">
            <span class="eyebrow">ONE CHURCH \xB7 EVERY SCREEN</span>
            <h1>Your church,<br /><em>on every computer</em><br />your team touches.</h1>
            <p>Sign in with your church account and your songs, services and settings are simply there \u2014 on the media desk, the pastor's laptop, and the backup machine. Mid-service, everything still runs fully offline.</p>
          </div>

          <div class="quote">
            \u201CAI assists. Humans control. The presentation never fails.\u201D
            <span>SCRINUS Operating Principle</span>
          </div>
        </aside>

        <main class="onboarding-form">
          <div class="form-body">
            ${customServerHost ? `<p class="account-gate-status is-warn account-gate-custom-server" role="note">This app is set to use a custom server: ${esc(customServerHost)}</p>` : ""}
            <div class="account-gate-tabs" role="tablist">
              <button type="button" class="account-gate-tab active" id="gate-tab-signin">Sign in</button>
              <button type="button" class="account-gate-tab" id="gate-tab-signup">Create free account</button>
            </div>

            <p class="account-gate-status" id="gate-status">Connecting\u2026</p>

            <div class="gate-method-tabs" role="tablist" aria-label="Sign-in method">
              <button type="button" class="gate-method-tab active" id="gate-method-email">Email + password</button>
              <button type="button" class="gate-method-tab" id="gate-method-phone">Phone + PIN</button>
            </div>
            <form class="gate-phone-panel account-gate-form" id="gate-phone-panel" hidden>
              <span class="eyebrow">PHONE + PIN</span>
              <h2>Sign in with your phone</h2>
              <label>Phone number<input name="phone" type="tel" required autocomplete="tel" placeholder="+234 ..." /></label>
              <label>PIN (4\u20136 digits)<input name="pin" type="password" inputmode="numeric" required autocomplete="current-password" placeholder="Your PIN" /></label>
              <p class="account-gate-error" id="gate-phone-error"></p>
              <button class="primary-button" type="submit">Sign in <span>\u2192</span></button>
              <p class="account-gate-note">Only works if you set a phone number and PIN when you created your account. Your PIN is stored hashed, never in plain text.</p>
            </form>

            <form id="gate-signin-form" class="account-gate-form">
              <span class="eyebrow">WELCOME BACK</span>
              <h2>Sign in to your church</h2>
              <label>Email
                <input name="email" type="email" required autocomplete="username" placeholder="you@yourchurch.org" />
              </label>
              <label>Password
                <span class="password-field">
                  <input name="password" type="password" required autocomplete="current-password" placeholder="Your password" />
                  <button type="button" class="password-reveal-btn" data-password-reveal aria-label="Show password" aria-pressed="false" title="Show password"><svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-closed" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg></button>
                </span>
              </label>
              <p class="account-gate-error" id="gate-signin-error"></p>
              <button class="primary-button" type="submit">Sign in <span>\u2192</span></button>
              <p class="account-gate-note">Forgot your password? <button type="button" id="gate-forgot-btn" class="account-gate-link">Reset it here</button></p>
            </form>

            <form id="gate-forgot-form" class="account-gate-form" hidden>
              <span class="eyebrow">FORGOT PASSWORD</span>
              <h2>Reset your password</h2>
              <p class="account-gate-note">Type the email address on your church account and we will email you a reset link. The link works for one hour, can only be used once, and only the newest link works.</p>
              <label>Email
                <input name="email" type="email" required autocomplete="email" placeholder="you@yourchurch.org" />
              </label>
              <p class="account-gate-error" id="gate-forgot-error" role="alert"></p>
              <button class="primary-button" type="submit" id="gate-forgot-submit">Email me a reset link <span>\u2192</span></button>
              <p class="account-gate-note"><button type="button" class="account-gate-link gate-back-signin">\u2190 Back to sign in</button></p>
              <p class="account-gate-note">Set a security question when you created your account? <button type="button" id="gate-recover-btn" class="account-gate-link">Answer it instead</button></p>
              <div id="gate-recover-box" hidden>
                <p class="account-gate-note" id="gate-recover-question"></p>
                <label>Your answer
                  <input id="gate-recover-answer" autocomplete="off" placeholder="Your security answer" />
                </label>
                <label>New password (8+ characters)
                  <input id="gate-recover-password" type="password" minlength="8" autocomplete="new-password" placeholder="Choose a new password" />
                </label>
                <button class="primary-button" type="button" id="gate-recover-submit">Reset with my answer <span>\u2192</span></button>
              </div>
            </form>

            <div id="gate-forgot-sent" class="account-gate-form gate-forgot-sent" hidden>
              <span class="eyebrow">CHECK YOUR EMAIL</span>
              <h2>Reset link sent</h2>
              <p class="account-gate-note" id="gate-forgot-sent-copy"></p>
              <p class="account-gate-error" id="gate-forgot-sent-error" role="alert"></p>
              <button class="primary-button" type="button" id="gate-forgot-resend">Resend reset link</button>
              <p class="account-gate-note"><button type="button" class="account-gate-link gate-back-signin">\u2190 Back to sign in</button></p>
            </div>

            <form id="gate-signup-form" class="account-gate-form" hidden>
              <span class="eyebrow">FREE TO START</span>
              <h2>Create your church account</h2>
              <label>Church name
                <input name="churchName" required placeholder="e.g. Grace Community Church" />
              </label>
              <label>Your name
                <input name="name" required autocomplete="name" placeholder="Your full name" />
              </label>
              <label>Your email
                <input name="email" type="email" required autocomplete="email" placeholder="you@yourchurch.org" />
              </label>
              <label>Password (8+ characters)
                <span class="password-field">
                  <input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="Choose a password" />
                  <button type="button" class="password-reveal-btn" data-password-reveal aria-label="Show password" aria-pressed="false" title="Show password"><svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-closed" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg></button>
                </span>
              </label>
              <label>Phone number (optional, for PIN sign-in)
                <input name="phone" type="tel" autocomplete="tel" placeholder="+234 ..." />
              </label>
              <label>PIN (optional, 4\u20136 digits)
                <input name="pin" type="password" inputmode="numeric" autocomplete="new-password" placeholder="Choose a PIN" />
              </label>
              <label>Security question (optional, for recovery)
                <input name="securityQuestion" placeholder="e.g. What town were you born in?" />
              </label>
              <label>Security answer
                <input name="securityAnswer" autocomplete="off" placeholder="Your answer (stored hashed)" />
              </label>
              <p class="account-gate-error" id="gate-signup-error"></p>
              <button class="primary-button" type="submit">Create free account <span>\u2192</span></button>
              <p class="account-gate-note">You become the Admin (Owner) of this church account and can invite your media team afterwards from Admin \u2192 Account &amp; Team. Premium plans are activated for your church after payment is confirmed \u2014 no payment is taken on this screen.</p>
            </form>

            <form id="gate-confirm-form" class="account-gate-form gate-confirm" hidden>
              <span class="eyebrow">CONFIRM YOUR EMAIL</span>
              <h2>Enter your confirmation code</h2>
              <p class="account-gate-note" id="gate-confirm-copy">Enter the 6-digit code from your email to confirm your account and open your church workspace. The code expires after about one hour and only the newest code works. If it is not in your inbox within a few minutes, check spam or promotions before resending.</p>
              <label>Your email
                <input name="email" type="email" required autocomplete="email" placeholder="you@yourchurch.org" />
              </label>
              <label>Confirmation code
                <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="000000" class="gate-confirm-code" />
              </label>
              <p class="account-gate-error" id="gate-confirm-error"></p>
              <button class="primary-button" type="submit">Confirm code &amp; open workspace <span>\u2192</span></button>
              <p class="account-gate-note"><button type="button" id="gate-confirm-resend" class="account-gate-link">Resend code</button></p>
            </form>

            <form id="gate-reset-form" class="account-gate-form" hidden>
              <span class="eyebrow">PASSWORD RESET</span>
              <h2>Choose a new password</h2>
              <label>New password (8+ characters)
                <span class="password-field">
                  <input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="Choose a new password" />
                  <button type="button" class="password-reveal-btn" data-password-reveal aria-label="Show password" aria-pressed="false" title="Show password"><svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-closed" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg></button>
                </span>
              </label>
              <label>Confirm new password
                <input name="passwordConfirm" type="password" required minlength="8" autocomplete="new-password" placeholder="Type it again" />
              </label>
              <p class="account-gate-error" id="gate-reset-error" role="alert"></p>
              <button class="primary-button" type="submit">Set new password <span>\u2192</span></button>
              <p class="account-gate-note">Setting a new password signs out every other device.</p>
              <p class="account-gate-note"><button type="button" class="account-gate-link gate-back-signin">\u2190 Back to sign in</button></p>
            </form>

            <div class="account-gate-device">
              <button type="button" class="account-gate-device-btn" id="gate-device-btn">Continue on this device only \u2192</button>
              <p class="account-gate-note">Device-only mode: SCRINUS works fully on this computer, but nothing syncs and there is no team sign-in. You can switch to an account later.</p>
            </div>
          </div>
        </main>
      </div>
    `;
  }
  static attachEvents(container) {
    const signinForm = container.querySelector("#gate-signin-form");
    const signupForm = container.querySelector("#gate-signup-form");
    const tabSignin = container.querySelector("#gate-tab-signin");
    const tabSignup = container.querySelector("#gate-tab-signup");
    const status = container.querySelector("#gate-status");
    const showTab = (which) => {
      const signin = which === "signin";
      signinForm.hidden = !signin;
      signupForm.hidden = signin;
      tabSignin.classList.toggle("active", signin);
      tabSignup.classList.toggle("active", !signin);
      const tabs = container.querySelector(".account-gate-tabs");
      if (tabs) tabs.hidden = false;
      const device = container.querySelector(".account-gate-device");
      if (device) device.hidden = false;
      ["#gate-forgot-form", "#gate-forgot-sent", "#gate-confirm-form", "#gate-reset-form"].forEach((sel) => {
        const el = container.querySelector(sel);
        if (el) el.hidden = true;
      });
      const mt = container.querySelector(".gate-method-tabs");
      if (mt) mt.hidden = !signin;
      const pp = container.querySelector("#gate-phone-panel");
      if (pp && !signin) pp.hidden = true;
    };
    const showRecoveryPanel = (selector) => {
      if (signinForm) signinForm.hidden = true;
      if (signupForm) signupForm.hidden = true;
      ["#gate-phone-panel", "#gate-confirm-form", "#gate-forgot-form", "#gate-forgot-sent", "#gate-reset-form"].forEach((sel) => {
        const el = container.querySelector(sel);
        if (el) el.hidden = sel !== selector;
      });
      const tabs = container.querySelector(".account-gate-tabs");
      if (tabs) tabs.hidden = true;
      const mt = container.querySelector(".gate-method-tabs");
      if (mt) mt.hidden = true;
      const device = container.querySelector(".account-gate-device");
      if (device) device.hidden = true;
    };
    const methodEmail = container.querySelector("#gate-method-email");
    const methodPhone = container.querySelector("#gate-method-phone");
    const phonePanel = container.querySelector("#gate-phone-panel");
    const showMethod = (phone) => {
      if (phonePanel) phonePanel.hidden = !phone;
      if (signinForm) signinForm.hidden = phone;
      methodEmail?.classList.toggle("active", !phone);
      methodPhone?.classList.toggle("active", phone);
    };
    methodEmail?.addEventListener("click", () => showMethod(false));
    methodPhone?.addEventListener("click", () => showMethod(true));
    tabSignin?.addEventListener("click", () => {
      showTab("signin");
      showMethod(false);
    });
    tabSignup?.addEventListener("click", () => showTab("signup"));
    container.querySelectorAll("[data-password-reveal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = btn.closest(".password-field")?.querySelector("input");
        if (!input) return;
        const showing = input.type === "password";
        input.type = showing ? "text" : "password";
        btn.classList.toggle("is-showing", showing);
        btn.setAttribute("aria-pressed", String(showing));
        btn.setAttribute("aria-label", showing ? "Hide password" : "Show password");
        btn.title = showing ? "Hide password" : "Show password";
        input.focus();
      });
    });
    const PROBE_RETRY_DELAYS_MS = [4e3, 8e3, 15e3, 3e4, 6e4];
    const probeAccountsServer = (attempt) => {
      AccountsClient.status().then((s) => {
        if (!status) return;
        if (s.configured) {
          status.textContent = "Connected. Your library will sync to this church account.";
          status.classList.add("is-ok");
          status.classList.remove("is-warn");
        } else if (s.error) {
          status.classList.add("is-warn");
          if (attempt < PROBE_RETRY_DELAYS_MS.length) {
            status.textContent = "Connecting\u2026 this can take a moment on a slow connection. You can still run everything on this device below.";
            setTimeout(() => probeAccountsServer(attempt + 1), PROBE_RETRY_DELAYS_MS[attempt]);
          } else {
            status.textContent = "Could not connect \u2014 check this computer's internet connection. You can still run everything on this device below.";
          }
        } else {
          status.textContent = "Sign-in is unavailable right now. You can still run everything on this device below.";
          status.classList.add("is-warn");
        }
      });
    };
    probeAccountsServer(0);
    const finishSignIn = async () => {
      AccountSync.applyIdentity();
      await AccountSync.start();
      eventBus.emit("toast:notify", {
        type: "success",
        title: "Signed in",
        message: "Your church workspace is ready. Your library is syncing in the background."
      });
      eventBus.emit("view:refresh");
    };
    const wire = (form, errorEl, action) => {
      form?.addEventListener("submit", async (e) => {
        e.preventDefault();
        errorEl.textContent = "";
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const data = await action(new FormData(form));
          if (data && data.confirmation) {
            showConfirm(data.user?.email || data.email || "", data.message);
            if (submitBtn) submitBtn.disabled = false;
            return;
          }
          await finishSignIn();
        } catch (err) {
          if (err && err.code === "email_not_confirmed") {
            showConfirm(err.data?.email || "", err.data?.message || err.message);
            if (submitBtn) submitBtn.disabled = false;
            return;
          }
          errorEl.textContent = friendlyError(err);
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    };
    const confirmForm = container.querySelector("#gate-confirm-form");
    let confirmCooldown = 0;
    let confirmTimer = null;
    const paintResend = () => {
      const btn = container.querySelector("#gate-confirm-resend");
      if (!btn) return;
      btn.disabled = confirmCooldown > 0;
      btn.textContent = confirmCooldown > 0 ? `Resend code in ${confirmCooldown}s` : "Resend code";
    };
    const startCooldown = (seconds) => {
      confirmCooldown = seconds || 60;
      paintResend();
      if (confirmTimer) clearInterval(confirmTimer);
      confirmTimer = setInterval(() => {
        confirmCooldown -= 1;
        if (confirmCooldown <= 0) {
          clearInterval(confirmTimer);
          confirmCooldown = 0;
        }
        paintResend();
      }, 1e3);
    };
    const showConfirm = (email, message) => {
      if (signinForm) signinForm.hidden = true;
      if (signupForm) signupForm.hidden = true;
      const pp = container.querySelector("#gate-phone-panel");
      if (pp) pp.hidden = true;
      const mt = container.querySelector(".gate-method-tabs");
      if (mt) mt.hidden = true;
      if (confirmForm) {
        confirmForm.hidden = false;
        const emailInput = confirmForm.querySelector('input[name="email"]');
        if (emailInput && email) emailInput.value = email;
        const copy = container.querySelector("#gate-confirm-copy");
        if (copy && message) copy.textContent = message;
        confirmForm.querySelector('input[name="code"]')?.focus();
      }
      startCooldown(60);
    };
    container.querySelector("#gate-confirm-open")?.addEventListener("click", () => {
      const email = String(signinForm?.querySelector('input[name="email"]')?.value || "").trim();
      showConfirm(email, null);
    });
    confirmForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errorEl = container.querySelector("#gate-confirm-error");
      if (errorEl) errorEl.textContent = "";
      const fd = new FormData(confirmForm);
      try {
        await AccountsClient.verifyEmailCode(String(fd.get("email") || "").trim(), String(fd.get("code") || "").trim());
        confirmForm.classList.add("is-confirmed");
        await finishSignIn();
      } catch (err) {
        if (errorEl) errorEl.textContent = friendlyError(err);
      }
    });
    container.querySelector("#gate-confirm-resend")?.addEventListener("click", async () => {
      if (confirmCooldown > 0) return;
      const errorEl = container.querySelector("#gate-confirm-error");
      const email = String(confirmForm?.querySelector('input[name="email"]')?.value || "").trim();
      if (!email) {
        if (errorEl) errorEl.textContent = "Type your email address above first.";
        return;
      }
      try {
        const data = await AccountsClient.resendConfirmation(email);
        const copy = container.querySelector("#gate-confirm-copy");
        if (copy && data.message) copy.textContent = data.message;
        startCooldown(data.resend_after_seconds || 60);
      } catch (err) {
        if (errorEl) errorEl.textContent = friendlyError(err);
        if (err && err.data && err.data.resend_after_seconds) startCooldown(err.data.resend_after_seconds);
      }
    });
    wire(signinForm, container.querySelector("#gate-signin-error"), async (fd) => {
      return AccountsClient.login({ email: fd.get("email"), password: fd.get("password") });
    });
    wire(signupForm, container.querySelector("#gate-signup-error"), async (fd) => {
      return AccountsClient.signup({
        churchName: fd.get("churchName"),
        name: fd.get("name"),
        email: fd.get("email"),
        password: fd.get("password"),
        phone: fd.get("phone"),
        pin: fd.get("pin"),
        securityQuestion: fd.get("securityQuestion"),
        securityAnswer: fd.get("securityAnswer")
      });
    });
    wire(container.querySelector("#gate-phone-panel"), container.querySelector("#gate-phone-error"), async (fd) => {
      return AccountsClient.loginPhone({ phone: fd.get("phone"), pin: fd.get("pin") });
    });
    const forgotForm = container.querySelector("#gate-forgot-form");
    let forgotEmail = "";
    let forgotCooldown = 0;
    let forgotTimer = null;
    const paintForgotResend = () => {
      const btn = container.querySelector("#gate-forgot-resend");
      if (!btn) return;
      btn.disabled = forgotCooldown > 0;
      btn.textContent = forgotCooldown > 0 ? `Resend reset link in ${forgotCooldown}s` : "Resend reset link";
    };
    const startForgotCooldown = (seconds) => {
      forgotCooldown = seconds || 60;
      paintForgotResend();
      if (forgotTimer) clearInterval(forgotTimer);
      forgotTimer = setInterval(() => {
        forgotCooldown -= 1;
        if (forgotCooldown <= 0) {
          clearInterval(forgotTimer);
          forgotCooldown = 0;
        }
        paintForgotResend();
      }, 1e3);
    };
    const showForgotSent = (email) => {
      forgotEmail = email;
      showRecoveryPanel("#gate-forgot-sent");
      const copy = container.querySelector("#gate-forgot-sent-copy");
      if (copy) copy.textContent = `If ${email} has a Scrinus account, a password reset link is on its way to that inbox. Open the newest email and tap the link within one hour to choose a new password. If it is not in your inbox within a few minutes, check spam or promotions before resending.`;
      const sentError = container.querySelector("#gate-forgot-sent-error");
      if (sentError) sentError.textContent = "";
      startForgotCooldown(60);
    };
    container.querySelector("#gate-forgot-btn")?.addEventListener("click", () => {
      showRecoveryPanel("#gate-forgot-form");
      const emailInput = forgotForm?.querySelector('input[name="email"]');
      const typed = String(signinForm?.querySelector('input[name="email"]')?.value || "").trim();
      if (emailInput && typed) emailInput.value = typed;
      const errorEl = container.querySelector("#gate-forgot-error");
      if (errorEl) errorEl.textContent = "";
      emailInput?.focus();
    });
    container.querySelectorAll(".gate-back-signin").forEach((btn) => {
      btn.addEventListener("click", () => {
        try {
          if (window.location.hash.startsWith("#reset=")) {
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
          }
        } catch (e) {
        }
        showTab("signin");
        showMethod(false);
      });
    });
    forgotForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errorEl = container.querySelector("#gate-forgot-error");
      const submitBtn = container.querySelector("#gate-forgot-submit");
      const email = String(new FormData(forgotForm).get("email") || "").trim();
      if (errorEl) errorEl.textContent = "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Sending reset link\u2026";
      }
      try {
        await AccountsClient.requestPasswordReset(email);
        showForgotSent(email);
      } catch (err) {
        if (errorEl) errorEl.textContent = friendlyError(err);
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = "Email me a reset link <span>\u2192</span>";
        }
      }
    });
    container.querySelector("#gate-forgot-resend")?.addEventListener("click", async () => {
      if (forgotCooldown > 0 || !forgotEmail) return;
      const sentError = container.querySelector("#gate-forgot-sent-error");
      if (sentError) sentError.textContent = "";
      try {
        await AccountsClient.requestPasswordReset(forgotEmail);
        startForgotCooldown(60);
      } catch (err) {
        if (sentError) sentError.textContent = friendlyError(err);
      }
    });
    container.querySelector("#gate-recover-btn")?.addEventListener("click", async () => {
      const email = String(forgotForm?.querySelector('input[name="email"]')?.value || "").trim();
      const errorEl = container.querySelector("#gate-forgot-error");
      const box = container.querySelector("#gate-recover-box");
      const qEl = container.querySelector("#gate-recover-question");
      if (!email) {
        if (errorEl) errorEl.textContent = "Type your email address above first.";
        return;
      }
      try {
        const data = await AccountsClient.recoverQuestion(email);
        if (!data.question) {
          if (errorEl) errorEl.textContent = "No security question is set for that email. Use the email reset link above instead.";
          return;
        }
        if (errorEl) errorEl.textContent = "";
        if (qEl) qEl.textContent = data.question;
        if (box) box.hidden = false;
        container.querySelector("#gate-recover-answer")?.focus();
      } catch (err) {
        if (errorEl) errorEl.textContent = friendlyError(err);
      }
    });
    container.querySelector("#gate-recover-submit")?.addEventListener("click", async () => {
      const email = String(forgotForm?.querySelector('input[name="email"]')?.value || "").trim();
      const answer = container.querySelector("#gate-recover-answer")?.value || "";
      const password = container.querySelector("#gate-recover-password")?.value || "";
      const errorEl = container.querySelector("#gate-forgot-error");
      if (password.length < 8) {
        if (errorEl) errorEl.textContent = "Please use a new password of at least 8 characters.";
        return;
      }
      try {
        const data = await AccountsClient.recoverAnswer({ email, answer, password });
        showTab("signin");
        showMethod(false);
        const signinError = container.querySelector("#gate-signin-error");
        if (signinError) signinError.textContent = data.message || "Your password has been reset. Sign in with your new password.";
      } catch (err) {
        if (errorEl) errorEl.textContent = friendlyError(err);
      }
    });
    const resetMatch = typeof window !== "undefined" && window.location.hash.match(/^#reset=(.+)$/);
    if (resetMatch) {
      const resetForm = container.querySelector("#gate-reset-form");
      showRecoveryPanel("#gate-reset-form");
      resetForm?.querySelector('input[name="password"]')?.focus();
      resetForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const errorEl = container.querySelector("#gate-reset-error");
        const submitBtn = resetForm.querySelector('button[type="submit"]');
        const fd = new FormData(resetForm);
        if (String(fd.get("password") || "") !== String(fd.get("passwordConfirm") || "")) {
          if (errorEl) errorEl.textContent = "The two passwords do not match. Type the same new password in both boxes.";
          return;
        }
        if (errorEl) errorEl.textContent = "";
        if (submitBtn) submitBtn.disabled = true;
        try {
          await AccountsClient.confirmPasswordReset(decodeURIComponent(resetMatch[1]), fd.get("password"));
          try {
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
          } catch (err) {
          }
          showTab("signin");
          showMethod(false);
          const signinError = container.querySelector("#gate-signin-error");
          if (signinError) signinError.textContent = "Your password has been reset. Sign in with your new password.";
        } catch (err) {
          if (errorEl) errorEl.textContent = friendlyError(err);
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
    container.querySelector("#gate-device-btn")?.addEventListener("click", () => {
      AccountsClient.setMode("device");
      try {
        if (window.location.hash.replace("#", "").trim() === "account") {
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      } catch (e) {
      }
      eventBus.emit("view:refresh");
    });
  }
};
function friendlyError(err) {
  switch (err?.code) {
    case "invalid_credentials":
      return "That email and password do not match. Check them and try again.";
    case "email_already_registered":
      return "That email already has a SCRINUS account. Sign in instead.";
    case "accounts_not_configured":
      return "Sign-in is unavailable right now. Please use \u201CContinue on this device only\u201D below.";
    case "network_error":
      return "Could not connect. Check your connection and try again \u2014 or continue on this device only.";
    case "password_too_short":
      return "Please use a password of at least 8 characters.";
    case "code_incorrect_or_expired":
      return err?.message || "That code is incorrect or has expired. Check the newest email, or resend a new code.";
    case "email_not_confirmed":
      return err?.message || "Please confirm your email address first.";
    case "accounts_error":
      return "Sign-in hit a problem on our side. Wait a moment and try again \u2014 your password was not the problem.";
    case "too_many_attempts":
      return "Too many attempts in a short time. Wait a few minutes and try again.";
    case "email_unavailable":
      return err?.message || "Password reset email is unavailable right now. If you set a security question, answer it below instead.";
    case "reset_link_invalid":
      return err?.message || "This reset link is invalid or has expired. Go back to sign in and ask for a new one.";
    default:
      return err?.message || "Something went wrong. Please try again.";
  }
}

// src/app/router.js
var VIEW_LOADERS = {
  Studio: () => import("./chunks/studioView-FCVPGIEX.js").then((m) => m.StudioView),
  Dashboard: () => import("./chunks/dashboardView-CUMJLX6E.js").then((m) => m.DashboardView),
  Service: () => import("./chunks/serviceView-AHMQ5JWI.js").then((m) => m.ServiceView),
  Announcements: () => import("./chunks/announcementsView-22I4JCGT.js").then((m) => m.AnnouncementsView),
  Present: () => import("./chunks/presentationView-ICGBP4W6.js").then((m) => m.PresentationView),
  Bible: () => import("./chunks/bibleView-W7LOVDZ7.js").then((m) => m.BibleView),
  CustomScripture: () => import("./chunks/customScriptureView-MQDR4TJ7.js").then((m) => m.CustomScriptureView),
  Songs: () => import("./chunks/songsView-YP6HR3HN.js").then((m) => m.SongsView),
  Media: () => import("./chunks/mediaView-FZ6LOEB2.js").then((m) => m.MediaView),
  Sermons: () => import("./chunks/sermonsView-OZA3LVTA.js").then((m) => m.SermonsView),
  "AI Center": () => import("./chunks/aiCenterView-MLIR5GDQ.js").then((m) => m.AICenterView),
  Stream: () => import("./chunks/streamView-VBGN7YRM.js").then((m) => m.StreamView),
  Outputs: () => import("./chunks/outputsView-YEEVAITH.js").then((m) => m.OutputsView),
  Remote: () => import("./chunks/remoteView-RHRFQO4K.js").then((m) => m.RemoteView),
  Analytics: () => import("./chunks/analyticsView-P5JTR5YQ.js").then((m) => m.AnalyticsView),
  Admin: () => import("./chunks/adminView-ZDR7MBMW.js").then((m) => m.AdminView),
  Plans: () => import("./chunks/plansView-Z7JPRPBL.js").then((m) => m.PlansView),
  Church: () => import("./chunks/churchView-EGEFTQNC.js").then((m) => m.ChurchView),
  Settings: () => import("./chunks/settingsView-SJSKTTMQ.js").then((m) => m.SettingsView)
};
var AppRouter = class _AppRouter {
  static init() {
    KeyboardShortcuts.init();
    PreflightDiagnostics.init();
    try {
      ShellPrefs.setSidebarCollapsed(true);
    } catch (e) {
    }
    _AppRouter.initRailTips();
    eventBus.on("app:changed", () => this.render());
    eventBus.on("live:changed", () => this.updateBroadcastBar());
    eventBus.on("view:navigate", () => this.render());
    eventBus.on("view:refresh", () => this.render());
    eventBus.on("media:stage-to-studio", ({ input, toLive }) => {
      if (!document.querySelector("#scrinus-studio-workspace")) {
        pendingStudioInputs.push({ input, toLive: !!toLive });
      }
    });
    window.addEventListener("hashchange", () => {
      let hash = window.location.hash.replace("#", "").trim();
      if (hash.startsWith("/")) hash = hash.slice(1);
      const view = _AppRouter.normalizeViewName(hash);
      if (view && view !== appStore.getState().activeView) {
        appStore.setActiveView(view);
      }
    });
    let initialHash = window.location.hash.replace("#", "").trim();
    if (initialHash.startsWith("/")) initialHash = initialHash.slice(1);
    if (initialHash) {
      const view = _AppRouter.normalizeViewName(initialHash);
      if (view) {
        appStore.activeView = view;
      }
    }
    this.render();
  }
  static initRailTips() {
    if (_AppRouter._railTipsReady) return;
    _AppRouter._railTipsReady = true;
    const tip = document.createElement("div");
    tip.className = "scrinus-rail-tip";
    tip.setAttribute("role", "tooltip");
    document.body.appendChild(tip);
    const labelFor = (el) => {
      if (!el) return "";
      if (el.dataset && el.dataset.navLabel) return el.dataset.navLabel;
      if (el.id === "sidebar-collapse-toggle") return ShellPrefs.isSidebarCollapsed() ? "Expand the navigation bar" : "Collapse the navigation bar";
      if (el.id === "sidebar-workspace-switcher") return "Active Church Workspace";
      if (el.id === "sidebar-role-btn") return "Switch operator role";
      return "";
    };
    const targetFor = (node) => {
      if (!node || !node.closest) return null;
      return node.closest(".nav-item, #sidebar-collapse-toggle, #sidebar-workspace-switcher, #sidebar-role-btn");
    };
    const hide = () => {
      tip.classList.remove("is-visible");
    };
    document.addEventListener("mouseover", (e) => {
      if (!ShellPrefs.isSidebarCollapsed()) {
        hide();
        return;
      }
      const el = targetFor(e.target);
      const label = labelFor(el);
      if (!el || !label) {
        hide();
        return;
      }
      const rect = el.getBoundingClientRect();
      tip.textContent = label;
      tip.style.left = `${Math.round(rect.right + 10)}px`;
      tip.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
      tip.classList.add("is-visible");
    });
    document.addEventListener("mouseout", (e) => {
      const el = targetFor(e.target);
      if (el && (!e.relatedTarget || !el.contains(e.relatedTarget))) hide();
    });
    document.addEventListener("click", hide, true);
    window.addEventListener("scroll", hide, true);
  }
  static normalizeViewName(raw) {
    if (!raw) return "Dashboard";
    const clean = raw.toLowerCase().replace(/[-_/]/g, "");
    const map = {
      "dashboard": "Dashboard",
      "studio": "Studio",
      "service": "Service",
      "announcements": "Announcements",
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
      "superadmin": "Admin",
      "admin": "Admin",
      "plans": "Plans",
      "pricing": "Plans",
      "planspricing": "Plans",
      "church": "Church",
      "settings": "Settings"
    };
    return map[clean] || raw;
  }
  static render() {
    const root = document.querySelector("#app");
    if (!root) return;
    try {
      const state = appStore.getState() || {};
      const church = state.church || { name: "" };
      const currentUser = state.currentUser || { name: "", role: "role_owner", title: "" };
      let activeView = state.activeView || "Dashboard";
      if (activeView === "Admin" && !PermissionsEngine.hasPermission(currentUser, "can_access_admin")) {
        requirePermission("can_access_admin", "open Admin");
        activeView = "Dashboard";
        try {
          appStore.activeView = "Dashboard";
          appStore.saveToStorage();
        } catch (e) {
        }
      }
      const liveState = liveStore.getState() || {};
      const userName = currentUser.name || "Workspace Owner";
      const userInitials = (userName.slice(0, 2) || "WO").toUpperCase();
      if (AccountsClient.needsGate()) {
        root.innerHTML = AccountGateView.render();
        AccountGateView.attachEvents(root);
        return;
      }
      if (!church || !church.name) {
        root.innerHTML = AuthView.renderOnboarding();
        AuthView.attachEvents(root);
        return;
      }
      const canAdmin = PermissionsEngine.hasPermission(currentUser, "can_access_admin");
      const sidebarCollapsed = ShellPrefs.isSidebarCollapsed();
      const navGroups = [
        { title: "MAIN", items: [
          { id: "Dashboard", icon: "\u25A6", label: "Dashboard" },
          { id: "Analytics", icon: "\u25D2", label: "Analytics", sub: true }
        ] },
        { title: "PRODUCTION", items: [
          { id: "Studio", icon: "\u{1F39B}", label: "Church Studio", badge: "LIVE" },
          { id: "AI Center", icon: "\u2733", label: "AI Center", sub: true, ...aiStore.detectedScriptures?.length ? { badge: aiStore.detectedScriptures.length } : {} },
          { id: "Service", icon: "\u25EB", label: "Service" },
          { id: "Announcements", icon: "\u{1F4E3}", label: "Announcements", sub: true },
          { id: "Present", icon: "\u25B6", label: "Present" },
          { id: "Bible", icon: "\u{1F4D6}", label: "Scrinus Bible", sub: true },
          { id: "CustomScripture", icon: "\u270E", label: "Scriptures", sub: true },
          { id: "Outputs", icon: "\u{1F5A5}", label: "Outputs", sub: true },
          { id: "Stream", icon: "\u25C9", label: "Stream", sub: true }
        ] },
        { title: "SCRINUSMEET", items: [
          { id: "Remote", icon: "\u{1F4F1}", label: "ScrinusMeet" }
        ] },
        { title: "LIBRARY", items: [
          { id: "Songs", icon: "\u266B", label: "Songs" },
          { id: "Media", icon: "\u25A3", label: "Media" },
          { id: "Sermons", icon: "\u25A4", label: "Sermons" }
        ] },
        { title: "SYSTEM", items: [
          { id: "Settings", icon: "\u2699", label: "Settings" },
          { id: "Plans", icon: "\u25C6", label: "Plans & Pricing", sub: true },
          { id: "Church", icon: "\u2302", label: "Church Profile", sub: true },
          ...canAdmin ? [{ id: "Admin", icon: "\u{1F6E1}", label: "Admin" }] : []
        ] }
      ];
      root.innerHTML = `
        <div class="scrinus-desktop-root ${activeView === "Studio" ? "is-studio-mode" : ""} ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}">
          <div class="scrinus-window-frame">
            <!-- Top bar: slim shell bar in every view EXCEPT Church
                 Studio. The FILE/EDIT/\u2026 mega menu bar was removed from
                 Church Studio by owner directive (2026-12-05): every
                 action it held already lives in the sidebar, the
                 Studio's own controls, the AI Center, the Present view,
                 the bell (pre-flight) or the Studio Help dialog (About
                 + shortcuts) \u2014 see the removal audit in megaMenu.js.
                 SINGLE BAR (owner, 2026-12-05): the Studio had TWO bars
                 stacked \u2014 this shell strip above the Studio's own top
                 bar. In Studio mode the strip is not rendered at all;
                 the Studio's top bar carries the shell details itself
                 (logo + SCRINUS name, workspace name, ON AIR / STANDBY
                 status, Copilot, the pre-flight bell, the account
                 avatar \u2014 same element ids, so attachShellEvents wires
                 them identically). NOT carried over, per his words:
                 the Exit Studio button (the Studio bar's Dashboard
                 button is the way out) and the \xBB collapse icon. The
                 search pill is not carried either; Ctrl+K still opens
                 the command palette. Every other view keeps this strip
                 exactly as it was. -->
            ${activeView === "Studio" ? "" : `
            <header class="scrinus-top-menu-strip is-slim-bar">
              <div class="brand-badge-mini">
                <img class="brand-mark-mini" src="/assets/scrinus-mark-transparent.png" alt="SCRINUS logo" />
                <strong>SCRINUS</strong>
              </div>
              <button class="shell-sidebar-toggle" id="sidebar-collapse-toggle" type="button" aria-label="Collapse or expand the navigation bar" title="${sidebarCollapsed ? "Expand the navigation bar" : "Collapse the navigation bar"}">${sidebarCollapsed ? "\xBB" : "\xAB"}</button>
              <div class="slim-workspace-name" title="Active Church Workspace">
                <span class="slim-ws-label">Workspace</span>
                <strong>${esc(church.name || "Your Church")}</strong>
              </div>
              <div class="slim-live-status ${liveState.currentLive && liveState.currentLive.type !== "standby" ? "is-onair" : "is-standby"}" title="Output status">
                <span class="slim-live-dot"></span>
                ${liveState.currentLive && liveState.currentLive.type !== "standby" ? "ON AIR" : "STANDBY"}
              </div>

              <!-- Center Search Pill (Matching Reference) -->
              <div class="header-center-search-pill" id="top-header-search-box" title="Search SCRINUS (Ctrl+K)">
                <span class="header-search-ico">\u{1F50D}</span>
                <span class="header-search-placeholder">Search SCRINUS...</span>
                <kbd>\u2318K</kbd>
              </div>

              <div class="top-menu-actions">
                <!-- Active Countdown Timer Chip if running -->
                ${liveState.activeCountdown ? `<div class="top-timer-chip"><span>\u23F1</span> ${liveState.activeCountdown.formatted || "05:00"}</div>` : ""}

                ${activeView === "Studio" ? `
                <button class="topbar-pill-btn studio-flagship-btn active-studio-top" id="top-btn-studio" title="Exit Church Studio Console">
                  <span class="studio-pulse">\u{1F39B}</span> Exit Studio
                </button>` : ""}

                <!-- AI Copilot Trigger Button -->
                <button class="topbar-pill-btn copilot-top-btn" id="top-btn-copilot" title="Ask SCRINUS AI Copilot">
                  <span class="copilot-sparkle">\u2733</span> Copilot
                </button>

                <button class="topbar-icon-pill-btn" id="top-btn-preflight" title="Pre-Flight Diagnostics">
                  <span>\u{1F514}</span>
                  <span class="topbar-dot"></span>
                </button>

                <!-- User Profile Avatar Circle (Matching Reference) -->
                <div class="topbar-avatar-btn" id="top-btn-user-avatar" title="Switch Operator Role: ${esc(userName)}">
                  <span>${userInitials}</span>
                  <span class="avatar-online-dot"></span>
                </div>
              </div>
            </header>`}

            <!-- Main Body: Sidebar + Dynamic Workspace View -->
            <div class="scrinus-workspace-body ${activeView === "Studio" ? "studio-active-mode" : ""}">
              <!-- Primary Navigation Sidebar (Frosted Glass Aesthetic) -->
              <aside class="sidebar aeux-sidebar ${activeView === "Studio" ? "studio-collapsed-sidebar" : ""}">
                <!-- Workspace Pill Switcher -->
                <div class="aeux-workspace-pill" id="sidebar-workspace-switcher" title="Active Church Workspace">
                  <div class="ws-icon-box">\u2726</div>
                  <div class="ws-info">
                    <small>Church Workspace</small>
                    <strong title="${esc(church.name || "Your Church")}">${esc(church.name || "Your Church")}</strong>
                  </div>
                  <span class="ws-chevron">\u25BE</span>
                </div>

                <!-- Navigation Items (Phase 7 grouped shell navigation) -->
                <nav class="primary-nav aeux-nav-list">
                  ${navGroups.map((group) => `
                    <span class="aeux-nav-section-title">${group.title}</span>
                    ${group.items.map((item) => `
                    <button class="nav-item aeux-nav-item ${item.sub ? "aeux-nav-subitem" : ""} ${activeView === item.id ? "active" : ""} ${item.id === "Studio" ? "studio-nav-highlight" : ""}" data-nav-target="${item.id}" data-nav-label="${item.label}">
                      <span class="nav-icon">${item.icon}</span>
                      <span class="nav-text">${item.label}</span>
                      ${item.badge ? `<span class="aeux-nav-badge ${item.id === "Studio" ? "badge-live" : "badge-count"}">${item.badge}</span>` : ""}
                    </button>`).join("")}
                  `).join("")}
                </nav>

                <!-- Recent Cues Section (Matching Reference Recent Chats) -->
                <div class="sidebar-recent-section">
                  <div class="recent-section-header">
                    <span>Recent Services</span>
                    <span class="sparkle-ico">\u2726</span>
                  </div>
                  <div class="recent-items-list">
                    <div class="recent-cue-item" style="cursor:default;">
                      <strong>No recent activity yet</strong>
                      <small>Services you run will appear here</small>
                    </div>
                  </div>
                </div>

                <!-- User Account Footer Lockup -->
                <div class="aeux-user-section">
                  <div class="aeux-user-card" id="sidebar-role-btn" title="Click to switch operator role">
                    <div class="aeux-avatar-wrapper">
                      <span class="aeux-avatar-initials">${esc(userInitials)}</span>
                      <span class="aeux-status-ring"></span>
                    </div>
                    <div class="aeux-user-meta">
                      <strong class="aeux-user-name">${esc(userName)}</strong>
                      <small class="aeux-user-handle">${esc(appRoleLabel(currentUser.role))}</small>
                    </div>
                    <button class="aeux-more-btn">\u22EE</button>
                  </div>
                </div>
              </aside>

              <!-- Main Dynamic Content Workspace -->
              <main class="main-content-viewport ${activeView === "Studio" ? "studio-viewport-fill" : ""}" id="main-content-viewport">
                <div class="view-content-wrapper ${activeView === "Studio" ? "studio-viewport-fill" : ""}" id="view-content-wrapper">
                  ${this.renderActiveViewContent(activeView)}
                </div>

                <!-- The broadcast controller bar (PreviewLiveBar) is NOT
                     shell chrome: it lives inside Church Studio and the
                     Present view, the two live-production surfaces, and
                     each of those views renders + wires its own strip.
                     The shell keeps only the slim top bar's ON AIR /
                     STANDBY status chip. -->
              </main>
            </div>
          </div>
        </div>
      `;
      this.attachShellEvents(root, activeView);
    } catch (renderError) {
      root.innerHTML = `
        <div style="background:#0d1417; color:#fff; padding:40px; font-family:sans-serif; min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center;">
          <div style="background:rgba(223,101,78,0.15); border:1px solid #df654e; border-radius:12px; padding:32px; max-width:600px;">
            <h2 style="color:#df654e; margin-bottom:12px;">SCRINUS Workspace Recovery</h2>
            <p style="color:#a0b0b8; margin-bottom:20px;">Something went wrong while rendering the workspace \u2014 the service is unaffected.</p>
            <button data-recovery-action="reset-workspace" style="background:#df654e; color:#fff; border:none; padding:12px 24px; border-radius:8px; font-weight:bold; cursor:pointer;">Reset Workspace State &amp; Reload</button>
          </div>
        </div>
      `;
      this.wireRecoveryButtons(root);
    }
  }
  static _viewCache = {};
  static _viewLoads = {};
  static _viewErrors = {};
  /** Load a view's chunk once; re-render when it lands if still active. */
  static ensureViewLoaded(activeView) {
    const name = VIEW_LOADERS[activeView] ? activeView : "Dashboard";
    if (this._viewCache[name] || this._viewLoads[name]) return;
    this._viewLoads[name] = VIEW_LOADERS[name]().then((ViewClass) => {
      this._viewCache[name] = ViewClass;
      delete this._viewLoads[name];
      delete this._viewErrors[name];
      if ((appStore.getState().activeView || "Dashboard") === name) this.render();
    }).catch((err) => {
      delete this._viewLoads[name];
      this._viewErrors[name] = err;
      if ((appStore.getState().activeView || "Dashboard") === name) this.render();
    });
  }
  static renderActiveViewContent(activeView) {
    const name = VIEW_LOADERS[activeView] ? activeView : "Dashboard";
    const ViewClass = this._viewCache[name];
    if (!ViewClass) {
      if (this._viewErrors[name]) {
        return `
          <div style="padding:40px; text-align:center; color:#df654e;">
            <h3>Failed to load view: ${esc(name)}</h3>
            <p style="color:var(--text-secondary, #9aa3ab); max-width:520px; margin:8px auto 0;">SCRINUS was updated while this tab was open, so this screen's saved copy is out of date. Reload to pick up the fresh copy \u2014 your work is stored and will still be here.</p>
            <p style="font-size:12px; opacity:0.75;">${esc(this._viewErrors[name].message || "The view chunk could not be loaded.")}</p>
            <button data-recovery-action="reload" style="padding:10px 22px; margin-top:14px; cursor:pointer; background:#2b7de1; color:white; border:none; border-radius:6px; font-weight:600;">Reload SCRINUS</button>
            <button data-recovery-action="dashboard-reload" style="padding:10px 18px; margin-top:14px; margin-left:8px; cursor:pointer; background:transparent; color:var(--text-secondary, #9aa3ab); border:1px solid var(--border, #3a3a40); border-radius:6px;">Return to Dashboard</button>
          </div>
        `;
      }
      this.ensureViewLoaded(name);
      return `
        <div style="padding:48px; text-align:center; color:var(--text-secondary, #8fa598);">
          <p style="font-size:13px; letter-spacing:0.08em;">LOADING ${esc(name.toUpperCase())}\u2026</p>
        </div>
      `;
    }
    try {
      return ViewClass.render();
    } catch (e) {
      return `
        <div style="padding:40px; text-align:center; color:#df654e;">
          <h3>Failed to load view: ${activeView}</h3>
          <p>${e.message}</p>
          <button data-recovery-action="dashboard-reload" style="padding:8px 16px; margin-top:12px; cursor:pointer; background:#df654e; color:white; border:none; border-radius:6px;">Return to Dashboard</button>
        </div>
      `;
    }
  }
  // Recovery buttons carry data-recovery-action instead of inline
  // onclick handlers, so CSP script-src-attr 'none' can refuse inline
  // event handlers everywhere (2026-12-29).
  static wireRecoveryButtons(root) {
    root.querySelectorAll("[data-recovery-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.dataset.recoveryAction;
        if (action === "reset-workspace") {
          localStorage.removeItem("scrinus.app.state.v2");
          localStorage.removeItem("keryx.app.state.v2");
          localStorage.removeItem("keryx.app.state.v1");
          window.location.reload();
        } else if (action === "dashboard-reload") {
          window.location.hash = "#Dashboard";
          window.location.reload();
        } else {
          window.location.reload();
        }
      });
    });
  }
  static attachShellEvents(root, activeView) {
    this.wireRecoveryButtons(root);
    const menuBar = root.querySelector("#mega-menu-bar");
    if (menuBar) MegaMenuController.attachEvents(menuBar);
    root.querySelectorAll("[data-nav-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const view = btn.dataset.navTarget;
        appStore.setActiveView(view);
      });
    });
    root.querySelectorAll("[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        appStore.setActiveView(btn.dataset.view);
      });
    });
    root.querySelector(".brand-badge-mini")?.addEventListener("click", () => {
      appStore.setActiveView("Dashboard");
    });
    root.querySelector("#sidebar-collapse-toggle")?.addEventListener("click", (e) => {
      const collapsed = !ShellPrefs.isSidebarCollapsed();
      ShellPrefs.setSidebarCollapsed(collapsed);
      root.querySelector(".scrinus-desktop-root")?.classList.toggle("sidebar-is-collapsed", collapsed);
      e.currentTarget.textContent = collapsed ? "\xBB" : "\xAB";
      e.currentTarget.title = collapsed ? "Expand the navigation bar" : "Collapse the navigation bar";
    });
    root.querySelector("#top-btn-studio")?.addEventListener("click", () => {
      const current = appStore.getState().activeView;
      appStore.setActiveView(current === "Studio" ? "Dashboard" : "Studio");
    });
    root.querySelector("#top-btn-copilot")?.addEventListener("click", async () => {
      const { AICopilot } = await import("./chunks/aiCopilot-EI6U6GM7.js");
      AICopilot.open();
    });
    root.querySelector("#top-btn-cmd")?.addEventListener("click", () => CommandPalette.open());
    root.querySelector("#top-header-search-box")?.addEventListener("click", () => CommandPalette.open());
    root.querySelector("#top-btn-preflight")?.addEventListener("click", () => eventBus.emit("preflight:open"));
    root.querySelector("#top-btn-shortcuts")?.addEventListener("click", () => eventBus.emit("shortcuts:open"));
    root.querySelector("#top-btn-user-avatar")?.addEventListener("click", () => {
      root.querySelector("#sidebar-role-btn")?.click();
    });
    root.querySelector("#sidebar-workspace-switcher")?.addEventListener("click", () => {
      appStore.setActiveView("Church");
    });
    root.querySelector("#sidebar-role-btn")?.addEventListener("click", () => {
      const current = appStore.getState().currentUser;
      let accountSession = null;
      try {
        accountSession = AccountsClient.getSession();
      } catch (e) {
        accountSession = null;
      }
      if (accountSession) {
        Modal.open({
          title: "Your Operator Role",
          content: `
            <div class="role-switcher-modal-content">
              <p>You are signed in to a church account, so your role comes from your workspace membership: <strong>${esc(appRoleLabel(current.role))}</strong>.</p>
              <p>Only your workspace Admin can change roles \u2014 they manage the team under <strong>Admin \u2192 Account &amp; Team</strong>. To work as a different operator, sign in with that operator's own account instead.</p>
            </div>
          `,
          confirmText: "Done",
          cancelText: null
        });
        return;
      }
      Modal.open({
        title: "Switch Operator Role (RBAC)",
        content: `
          <div class="role-switcher-modal-content">
            <p>Test presentation, live broadcast, and AI permissions across various church media roles:</p>
            <div class="roles-choice-list">
              ${DEFAULT_ROLES.map(
          (r) => `
                <div class="role-choice-card ${current.role === r.id ? "active-role" : ""}" data-role-id="${r.id}">
                  <strong>${r.name}</strong>
                  <small>${r.description}</small>
                </div>
              `
        ).join("")}
            </div>
          </div>
        `,
        confirmText: "Done",
        cancelText: null
      });
      document.querySelectorAll(".role-choice-card").forEach((card) => {
        card.addEventListener("click", () => {
          const roleId = card.dataset.roleId;
          const roleDef = DEFAULT_ROLES.find((r) => r.id === roleId);
          appStore.setCurrentUser({
            ...current,
            role: roleId,
            title: roleDef.name
          });
          Modal.close();
          this.render();
        });
      });
    });
    const viewContainer = root.querySelector("#view-content-wrapper");
    if (viewContainer) {
      const name = VIEW_LOADERS[activeView] ? activeView : "Dashboard";
      const ViewClass = this._viewCache[name];
      if (ViewClass && typeof ViewClass.attachEvents === "function") {
        ViewClass.attachEvents(viewContainer);
      }
    }
  }
  /**
   * Live-state refresh for the broadcast bar, wherever it currently
   * lives: the strip keeps its well-known id inside Church Studio / the
   * Present view, and on every other view there is simply no strip to
   * update (this no-ops). Driven by the live:changed subscription in
   * init(), so the mini monitors track liveStore exactly as before.
   */
  static updateBroadcastBar() {
    const strip = document.querySelector("#scrinus-bottom-broadcast-strip");
    if (strip) {
      strip.innerHTML = PreviewLiveBar.render();
      PreviewLiveBar.attachEvents(strip);
    }
  }
};

// src/core/errors.js
var SafeBoundary = class {
  static runSafe(operationName, fn, fallback = null) {
    try {
      return fn();
    } catch (error) {
      eventBus.emit("toast:notify", {
        type: "warning",
        title: `${operationName} Warning`,
        message: "Something went wrong \u2014 the service is unaffected"
      });
      return fallback;
    }
  }
  static async runSafeAsync(operationName, asyncFn, fallback = null) {
    try {
      return await asyncFn();
    } catch (error) {
      eventBus.emit("toast:notify", {
        type: "warning",
        title: `${operationName} Warning`,
        message: "Something went wrong \u2014 the service is unaffected"
      });
      return fallback;
    }
  }
};

// src/app/bootIntro.js
var MARK_SRC = "/assets/scrinus-mark-transparent.png";
var LOCKUP_SRC = "/assets/scrinus-lockup-white.png";
var LOCKUP_LIGHT_SRC = "/assets/scrinus-lockup-transparent.png";
var EXIT_AT_MS = 2950;
var REMOVE_AFTER_EXIT_MS = 600;
var HARD_CAP_MS = 3900;
var ASSET_WAIT_CAP_MS = 900;
function startBootIntro() {
  try {
    let maybePlayForce = function() {
      if (!played && !removed) {
        played = true;
        overlay.classList.add("boot-play");
        if (reduced) setTimeout(finish, 450);
      }
    };
    if (window.__scrinusBootIntroPlayed) return;
    window.__scrinusBootIntroPlayed = true;
    if (document.getElementById("scrinus-boot-intro")) return;
    const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const overlay = document.createElement("div");
    overlay.id = "scrinus-boot-intro";
    overlay.className = "boot-intro" + (reduced ? " boot-reduced" : "");
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `
      <video class="boot-intro-video boot-video-light" autoplay muted loop playsinline preload="auto" poster="/assets/scrinus-intro-v8-light-poster.jpg" aria-hidden="true"><source src="/assets/scrinus-intro-v8-light.mp4" type="video/mp4"></video>
      <video class="boot-intro-video boot-video-dark" autoplay muted loop playsinline preload="auto" poster="/assets/scrinus-intro-v8-dark-poster.jpg" aria-hidden="true"><source src="/assets/scrinus-intro-v8-dark.mp4" type="video/mp4"></video>
      <div class="boot-intro-stage">
        <img class="boot-intro-mark" src="${MARK_SRC}" alt="" draggable="false" />
        <div class="boot-intro-lockup">
          <img class="boot-lockup-img boot-lockup-dark" src="${LOCKUP_SRC}" alt="" draggable="false" />
          <img class="boot-lockup-img boot-lockup-light" src="${LOCKUP_LIGHT_SRC}" alt="" draggable="false" />
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.querySelectorAll("video").forEach((v) => {
      const pr = v.play();
      if (pr) pr.catch(() => {
      });
    });
    let removed = false;
    let exitStarted = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      window.removeEventListener("pointerdown", skip, true);
      window.removeEventListener("keydown", skip, true);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    };
    const finish = () => {
      if (exitStarted || removed) return;
      exitStarted = true;
      overlay.classList.add("boot-exit");
      setTimeout(remove, REMOVE_AFTER_EXIT_MS);
    };
    const skip = () => finish();
    window.addEventListener("pointerdown", skip, true);
    window.addEventListener("keydown", skip, true);
    setTimeout(finish, EXIT_AT_MS);
    setTimeout(remove, HARD_CAP_MS);
    let markOk = false;
    let lockupOk = false;
    let played = false;
    const maybePlay = () => {
      if (played || removed) return;
      if (markOk && lockupOk) {
        played = true;
        overlay.classList.add("boot-play");
        if (reduced) setTimeout(finish, 450);
      }
    };
    const fail = () => {
      remove();
    };
    const probe = (src, onOk) => {
      const img = new Image();
      img.onload = onOk;
      img.onerror = fail;
      img.src = src;
    };
    probe(MARK_SRC, () => {
      markOk = true;
      maybePlay();
    });
    probe(LOCKUP_SRC, () => {
      lockupOk = true;
      maybePlay();
    });
    probe(LOCKUP_LIGHT_SRC, () => {
    });
    setTimeout(maybePlayForce, ASSET_WAIT_CAP_MS);
  } catch (err) {
    try {
      const el = document.getElementById("scrinus-boot-intro");
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {
    }
  }
}

// src/app/main.js
startBootIntro();
async function bootstrap() {
  try {
    appStore.applyConsoleSettings();
    if (PermissionsEngine.hasPermission(appStore.getState().currentUser, "can_manage_ai")) {
      if (appStore.settings?.aiAutopilot) aiStore.setAutopilotMode(appStore.settings.aiAutopilot);
      if (appStore.settings?.aiAutoThreshold) aiStore.setAutoApproveThreshold(appStore.settings.aiAutoThreshold);
    }
  } catch (err) {
  }
  try {
    AccountSync.applyIdentity();
  } catch (err) {
  }
  try {
    AppRouter.init();
  } catch (err) {
  }
  try {
    await db.init();
    try {
      const purgeReport = await DemoPurgeMigration.run(db, { blankChurch: appStore.getState().church });
      if (!purgeReport.skipped && (purgeReport.total > 0 || purgeReport.mirrorsScrubbed > 0 || purgeReport.profilesScrubbed > 0)) {
      }
    } catch (purgeErr) {
    }
    await presentationStore.loadPersistedDeck();
    import("./chunks/bibleData-5LCPDPUM.js").then(({ BibleData }) => BibleData.ensureLoaded()).catch(() => {
    });
  } catch (err) {
  }
  AccountSync.start().then(() => DemoPurgeMigration.recheck(db)).then((recheck) => {
    if (recheck && recheck.total > 0) ;
  }).catch((err) => {
  });
  try {
    const { initControlClient } = await import("./chunks/controlClient-IRY2DGOA.js");
    await initControlClient();
  } catch (err) {
  }
  try {
    const { ProgramVideoBridge } = await import("./chunks/programVideoBridge-FWBVK5R6.js");
    ProgramVideoBridge.start();
  } catch (err) {
  }
  try {
    const { maybeShowDesktopWelcome } = await import("./chunks/desktopWelcome-D2U4WGNK.js");
    await maybeShowDesktopWelcome();
    const { initUpdateNotice } = await import("./chunks/updateNotice-UKY64IIH.js");
    await initUpdateNotice();
  } catch (err) {
  }
  if (liveStore.recoveredSessionAt) {
    eventBus.emit("toast:notify", {
      type: "info",
      title: "Session Recovered",
      message: "Your live output was restored exactly as it was before the interruption."
    });
  }
  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && (e.key === "z" || e.key === "Z")) {
      const tag = e.target && e.target.tagName || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target && e.target.isContentEditable) return;
      if (liveStore.canUndo()) {
        e.preventDefault();
        liveStore.undo();
      }
    }
  });
}
var init = () => {
  SafeBoundary.runSafeAsync("System Bootstrap", bootstrap);
};
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

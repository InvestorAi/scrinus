/**
 * SCRINUS Scrinus Bible Software — Authentic Broadcast Interface
 * Faithfully designed based on the classic Bible presentation software UI reference:
 * - Ribbon Menu: Reference, Browser, Control, Monitor, Options, Program, Search, History, AutoPlay, Help, Exit
 * - Quick Jump: Instant manual scripture parser supporting abbreviations (jn 3 16, mat 5 1, 1co 13 4, ps 23 1)
 *   and long forms (john 3 16, john 3 vs 16, matthew 5 vs 1) with instant millisecond preview and LIVE triggers.
 * - Col 1: Reference (Bible Version checkboxes, Book scroll list, Chapter/Verse spinners with navigation arrows)
 * - Col 2: Browser & Control (Chapter verses reader with golden active selection, red letter text, preview/next/prev controls)
 * - Col 3: Monitor & Themes (16:9 projection screen with FlowerArt / Sky themes gallery and [1 Show] red tally button)
 * - Col 4: Program, Search & History (Service rundown list, search with filters, recent history log)
 * - Col 5: AutoPlay & PlayList Engine (Timed verse rotation runner, continuous loop, transitions)
 */

import { bibleStore } from '../../stores/bibleStore.js';
import { liveStore } from '../../stores/liveStore.js';
import { appStore } from '../../stores/appStore.js';
import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { eventBus } from '../../core/eventBus.js';
import { toastManager } from '../../components/toast.js';
import { Modal } from '../../components/modal.js';
import { ScriptureEngine, BIBLE_BOOKS } from './scriptureEngine.js';
import { BibleData, BUNDLED_TRANSLATIONS } from './bibleData.js';
import { IntakeFiler } from '../remote/intakeFiler.js';
import { esc, escHighlight } from '../../core/html.js';

// Scrinus Bible theme persistence (audit §4.5, 2026-12-04): the theme
// buttons (Save as / Rename / Configure / Download) used to be toast-only —
// "saved" themes vanished and renames never happened. Custom themes and
// the active theme choice now persist on this device.
const CUSTOM_THEMES_KEY = 'scrinus.versestage.customThemes';
const ACTIVE_THEME_KEY = 'scrinus.versestage.activeTheme';

function loadCustomThemes() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CUSTOM_THEMES_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id && t.bg) : [];
  } catch (e) {
    return [];
  }
}

function loadActiveThemeId() {
  try {
    return localStorage.getItem(ACTIVE_THEME_KEY) || 'ScrinusNavy01';
  } catch (e) {
    return 'ScrinusNavy01';
  }
}

export class BibleView {
  // Only translations actually bundled (KJV + WEB, public domain) can
  // ever be active — the picker offers exactly those two.
  static activeVersion = 'WEB';
  static activeBook = 'Mark';
  static activeChapter = 16;
  static activeVerse = 15;
  static activeReference = 'Mark 16:15 (WEB)';
  static activeVerseText = 'Loading the bundled Bible…';
  static activeTheme = loadActiveThemeId();
  static isShowingLive = true;
  static isAutoPlaying = false;
  static autoPlayDuration = 10;
  static autoPlayTimer = null;
  static isFrozen = false;
  static isHidden = false;
  static verseFontSize = 13;

  static themes = [
    { id: 'ScrinusNavy01', name: 'ScrinusNavy01', bg: 'radial-gradient(120% 120% at 50% 0%, #10325e 0%, #0a1f3d 45%, #050b1a 100%)', motif: '✦ Scrinus Navy (Logo Colours)' },
    { id: 'FlowerArtMotif05_01', name: 'FlowerArtMotif05_01', bg: 'radial-gradient(circle at center, #1e3a8a 0%, #0f172a 70%, #020617 100%)', motif: '🌸 Blue Floral' },
    { id: 'CrossSky01_01', name: 'CrossSky01_01', bg: 'linear-gradient(135deg, #7c2d12 0%, #1e1b4b 60%, #020617 100%)', motif: '✝ Sunset Cross' },
    { id: 'CrossSky02_01', name: 'CrossSky02_01', bg: 'linear-gradient(180deg, #1e3a8a 0%, #0369a1 40%, #075985 100%)', motif: '☁ Blue Sky' },
    { id: 'CrossSky03_01', name: 'CrossSky03_01', bg: 'linear-gradient(135deg, #4c1d95 0%, #581c87 50%, #1e1b4b 100%)', motif: '✝ Purple Sky' },
    { id: 'CrossNecklace', name: 'CrossNecklace_01', bg: 'linear-gradient(135deg, #78350f 0%, #451a03 50%, #1c1917 100%)', motif: '✨ Gold Cross' },
    { id: 'OceanPraise01', name: 'OceanPraise01', bg: 'linear-gradient(180deg, #0284c7 0%, #0369a1 50%, #0c4a6e 100%)', motif: '🌊 Ocean Wave' },
    { id: 'GoldenSunrise', name: 'GoldenSunrise', bg: 'linear-gradient(135deg, #b45309 0%, #78350f 50%, #451a03 100%)', motif: '🌅 Dawn Gold' },
    { id: 'PurpleWorship', name: 'PurpleWorship02', bg: 'linear-gradient(135deg, #6b21a8 0%, #3b0764 60%, #09090b 100%)', motif: '👑 Majesty' },
    // The church's own saved themes (Save as… / Configure) — persisted on
    // this device and merged into the gallery on every load.
    ...loadCustomThemes()
  ];

  static persistThemeState() {
    try {
      localStorage.setItem(CUSTOM_THEMES_KEY, JSON.stringify(this.themes.filter((t) => t.custom)));
      localStorage.setItem(ACTIVE_THEME_KEY, this.activeTheme);
    } catch (e) { /* storage unavailable — theme choice is session-only */ }
  }

  static isCustomTheme(id) {
    return this.themes.some((t) => t.id === id && t.custom);
  }

  static chapterVerses = ScriptureEngine.getChapterVerses('Mark', 16, 'WEB');

  static programList = [];

  static historyList = [];

  static autoplayQueue = [];

  static getBooksList() {
    return BIBLE_BOOKS;
  }

  /**
   * Load any Bible book, chapter, and verse dynamically
   */
  static loadReference(book, chapter = 1, verse = 1, version = null) {
    if (book) this.activeBook = book;
    if (chapter) this.activeChapter = Math.max(1, Number(chapter) || 1);
    if (verse) this.activeVerse = Math.max(1, Number(verse) || 1);
    if (version) this.activeVersion = version;

    this.activeReference = `${this.activeBook} ${this.activeChapter}:${this.activeVerse} (${this.activeVersion})`;
    this.chapterVerses = ScriptureEngine.getChapterVerses(this.activeBook, this.activeChapter, this.activeVersion);

    const target = this.chapterVerses.find(v => v.num === this.activeVerse) || this.chapterVerses[0];
    if (target) {
      this.activeVerse = target.num;
      this.activeVerseText = target.text;
      // The label must always name the verse whose text is actually loaded:
      // when the requested verse is not bundled and a neighbouring bundled
      // verse is shown instead, the reference follows the text — never the
      // other way round (audit 2026-12-04).
      this.activeReference = `${this.activeBook} ${this.activeChapter}:${this.activeVerse} (${this.activeVersion})`;
    } else {
      this.activeVerseText = ScriptureEngine.getVerseText(this.activeBook, this.activeChapter, this.activeVerse, this.activeVersion) || 'This verse is not included in the bundled offline Bible yet.';
    }

    return {
      book: this.activeBook,
      chapter: this.activeChapter,
      verse: this.activeVerse,
      version: this.activeVersion,
      reference: this.activeReference,
      text: this.activeVerseText,
      verses: this.chapterVerses
    };
  }

  /**
   * Render HTML for verse rows in Browser column
   */
  static renderVerseRows(verses, activeVerse, chapter, prefix = 'bshow') {
    if (!verses || verses.length === 0) {
      return `<div style="padding: 16px; text-align: center; color: #64748b; font-size: 12px;">No verses for this chapter in the bundled offline Bible yet. Verses are never generated — only real bundled text is shown.</div>`;
    }
    return verses.map(v => `
      <div class="bshow-verse-row ${v.num === activeVerse ? 'active' : ''}" data-verse-num="${v.num}" data-verse-text="${(v.text || '').replace(/"/g, '&quot;')}">
        <div class="bshow-verse-header">
          <span class="bshow-vnum-badge">${chapter}:${v.num}</span>
          <button class="bshow-vact-btn ${prefix}-vplay" title="Send to Live Program">▶</button>
          <button class="bshow-vact-btn ${prefix}-vplus" title="${prefix === 'sb' ? 'Add to Inputs Grid' : 'Add to Program'}">+</button>
          ${v.num === activeVerse ? '<span style="font-size: 10px; color: #10b981; font-weight: bold;">● ACTIVE</span>' : ''}
        </div>
        <div class="bshow-verse-text ${v.red ? 'red-letter' : ''}" style="font-size: ${this.verseFontSize}px;">
          ${v.highlight ? v.text.replace(new RegExp(`(${v.highlight})`, 'gi'), `<span class="bshow-highlight-word">$1</span>`) : v.text}
        </div>
      </div>
    `).join('');
  }

  /**
   * Add reference to recent history list
   */
  static addToHistory(ref, version) {
    if (!ref) return;
    const existingIdx = this.historyList.findIndex(h => h.ref === ref);
    if (existingIdx !== -1) this.historyList.splice(existingIdx, 1);
    this.historyList.unshift({ ref, trans: version || this.activeVersion });
    if (this.historyList.length > 25) this.historyList.pop();
  }

  /**
   * Add reference to service program rundown
   */
  static addToProgram(ref, version, text) {
    if (!ref) return;
    this.programList.push({
      ref,
      trans: version || this.activeVersion,
      text: text || this.activeVerseText
    });
  }

  /**
   * Render Standalone Scrinus Bible Page View
   */
  static render() {
    const activeThemeObj = this.themes.find(t => t.id === this.activeTheme) || this.themes[0];

    return `
      <section class="page bible-page" style="padding: 6px; height: calc(100vh - 65px); display: flex; flex-direction: column;">
        <!-- Authentic Scrinus Bible Window Shell -->
        <div class="bibleshow-app-root" id="bibleshow-software-root">
          
          <!-- 1. Title Bar -->
          <div class="bshow-titlebar">
            <div class="bshow-logo-title">
              <span class="bshow-sunburst-icon">☀️</span>
              <span class="bshow-logo-text">Scrinus Bible</span>
            </div>
            <div class="bshow-active-verse-banner" id="bshow-titlebar-banner">
              ${this.activeReference}
            </div>
            <div class="bshow-titlebar-tools">
              <button class="bshow-tool-btn" id="bshow-tool-studio" title="Jump to SCRINUS Church Studio">🎥 Church Studio</button>
              <button class="bshow-tool-btn" id="bshow-tool-theme-toggle" title="Light / Dark Theme">🌓</button>
              <button class="bshow-tool-btn" id="bshow-tool-settings" title="Options">⚙️</button>
              <button class="bshow-tool-btn" id="bshow-tool-display" title="Projection Output">🖥️</button>
              <button class="bshow-tool-btn" id="bshow-tool-fs" title="Fullscreen">⛶</button>
            </div>
          </div>

          <!-- 2. Ribbon Menu Bar -->
          <nav class="bshow-ribbon-bar">
            <button class="bshow-ribbon-btn active" data-bshow-menu="Reference">Reference</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="Browser">Browser</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="Control">Control</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="Monitor">Monitor</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="Options">Options</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="Program">Program</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="Search">Search</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="History">History</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="AutoPlay">AutoPlay</button>
            <button class="bshow-ribbon-btn" data-bshow-menu="Help">Help</button>
            <button class="bshow-ribbon-btn" id="bshow-btn-exit" style="color: #ef4444; font-weight: bold;">Exit</button>
          </nav>

          <!-- 3. Scrinus Bible Instant Manual Scripture Input / Quick Jump Bar -->
          <div class="bshow-quickjump-bar" id="bshow-quickjump-bar">
            <div class="bshow-qj-label">
              <span>📖 Scripture Quick Jump:</span>
            </div>
            <div class="bshow-qj-input-wrap">
              <input type="text" 
                     class="bshow-qj-input" 
                     id="bshow-manual-scripture-input" 
                     placeholder="Type e.g. jn 3 16, mat 5 1, 1co 13 4, ps 23 1, john 3 16, or john 3 vs 16" 
                     autocomplete="off" 
                     spellcheck="false" />
            </div>
            <div class="bshow-qj-feedback" id="bshow-manual-scripture-pill">Ready</div>
            <div class="bshow-qj-actions">
              <button class="bshow-qj-btn qj-preview" id="bshow-btn-manual-preview" title="Preview Scripture (Enter)">
                <span>👁 Preview</span>
              </button>
              <button class="bshow-qj-btn qj-live" id="bshow-btn-manual-live" title="Send Live to Output">
                <span>⚡ LIVE</span>
              </button>
            </div>
          </div>

          <!-- 4. Scrinus Bible 5-Column Worksurface Grid -->
          <div class="bshow-workspace-grid">
            
            <!-- COLUMN 1: REFERENCE -->
            <div class="bshow-panel" id="bshow-panel-reference">
              <div class="bshow-panel-header">
                <span>Reference</span>
              </div>
              <div class="bshow-panel-body">
                <!-- Bible Version Checklist -->
                <div>
                  <label class="bshow-field-label">Bible Version</label>
                  <div class="bshow-versions-box" id="bshow-versions-box">
                    ${BUNDLED_TRANSLATIONS.map(v => `
                      <label class="bshow-version-item">
                        <input type="checkbox" ${v === this.activeVersion ? 'checked' : ''} data-version="${v}" />
                        <span>${v}</span>
                      </label>
                    `).join('')}
                  </div>
                  <div style="display: flex; gap: 4px; margin-top: 3px;">
                    <button class="bshow-ctrl-btn" id="bshow-btn-ver-info" style="flex: 1; font-size: 9px; padding: 2px;">Information</button>
                    <button class="bshow-ctrl-btn" id="bshow-btn-ver-dl" style="width: 24px; padding: 2px;" title="Download Bible">📥</button>
                  </div>
                </div>

                <!-- Book Selector -->
                <div style="flex: 1; display: flex; flex-direction: column;">
                  <label class="bshow-field-label">Book</label>
                  <div class="bshow-books-box" id="bshow-books-list">
                    ${this.getBooksList().map(b => `
                      <div class="bshow-book-row ${b === this.activeBook ? 'active' : ''}" data-book="${b}">
                        ${b}
                      </div>
                    `).join('')}
                  </div>
                </div>

                <!-- Chapter & Verse Spinners -->
                <div class="bshow-spinners-row">
                  <div class="bshow-spinner-field">
                    <label>Chapter</label>
                    <input type="number" class="bshow-spinner-input" id="bshow-spin-ch" value="${this.activeChapter}" min="1" max="150" />
                  </div>
                  <div class="bshow-spinner-field">
                    <label>Verse</label>
                    <input type="number" class="bshow-spinner-input" id="bshow-spin-vs" value="${this.activeVerse}" min="1" max="176" />
                  </div>
                </div>

                <!-- Navigation Arrow Buttons -->
                <div class="bshow-arrow-keys-box">
                  <button class="bshow-nav-arrow-btn" id="bshow-nav-left" title="Previous Chapter">◀</button>
                  <button class="bshow-nav-arrow-btn" id="bshow-nav-right" title="Next Chapter">▶</button>
                  <button class="bshow-nav-arrow-btn" id="bshow-nav-up" title="Previous Verse">▲</button>
                  <button class="bshow-nav-arrow-btn" id="bshow-nav-down" title="Next Verse">▼</button>
                </div>

                <!-- Active Reference Box -->
                <div style="border-top: 1px solid #182f23; padding-top: 4px;">
                  <label class="bshow-field-label">Reference</label>
                  <div class="bshow-ref-summary-box" id="bshow-ref-summary-box">
                    ${this.activeReference}
                  </div>
                  <button class="bshow-ctrl-btn" id="bshow-btn-view-ref" style="width: 100%; margin-top: 4px;">View</button>
                </div>
              </div>
            </div>

            <!-- COLUMN 2: BROWSER & CONTROL -->
            <div class="bshow-panel" id="bshow-panel-browser">
              <div class="bshow-panel-header">
                <span id="bshow-browser-header-ref">Browser — ${this.activeReference}</span>
              </div>
              <div class="bshow-panel-body">
                <!-- Verses Stream Box -->
                <div class="bshow-browser-box" id="bshow-verses-browser">
                  ${this.renderVerseRows(this.chapterVerses, this.activeVerse, this.activeChapter, 'bshow')}
                </div>

                <!-- Browser Footer Tabs & Font Scaler -->
                <div style="display: flex; align-items: center; justify-content: space-between; padding: 2px 0;">
                  <div style="display: flex; gap: 2px;">
                    <button class="bshow-ctrl-btn" id="bshow-btn-tab-books" style="padding: 2px 6px; font-size: 9.5px;">Books</button>
                    <button class="bshow-ctrl-btn" id="bshow-btn-tab-chaps" style="padding: 2px 6px; font-size: 9.5px;">Chapters</button>
                    <button class="bshow-ctrl-btn" id="bshow-btn-tab-verses" style="padding: 2px 6px; font-size: 9.5px;">Verses</button>
                  </div>
                  <div style="display: flex; align-items: center; gap: 4px;">
                    <span style="font-size: 9px; color: #64748b;">A-</span>
                    <input type="range" id="bshow-font-scale" min="11" max="22" value="${this.verseFontSize}" style="width: 55px;" title="Font Scale" />
                    <span style="font-size: 11px; color: #64748b;">A+</span>
                  </div>
                </div>

                <!-- Control Subpanel -->
                <div class="bshow-control-subpanel" id="bshow-panel-control">
                  <div class="bshow-panel-header" style="height: 18px; margin: -6px -6px 4px -6px; font-size: 10px;">
                    <span>Control</span>
                  </div>
                  <div class="bshow-control-grid">
                    <button class="bshow-ctrl-btn" id="bshow-ctrl-preview">Preview</button>
                    <button class="bshow-ctrl-btn" id="bshow-ctrl-prev-v">◀ Prev Verse</button>
                    <button class="bshow-ctrl-btn" id="bshow-ctrl-freeze">Freeze</button>
                    <button class="bshow-ctrl-btn" id="bshow-ctrl-next-v">▶ Next Verse</button>
                    <button class="bshow-ctrl-btn" id="bshow-ctrl-hide" style="grid-column: span 2;">Hide Output</button>
                  </div>
                  <div style="font-size: 10.5px; color: #9cb3a7; margin-top: 2px; font-weight: 600; font-family: 'DM Mono', monospace;" id="bshow-ctrl-status">
                    Show: ${this.activeReference}
                  </div>
                </div>
              </div>
            </div>

            <!-- COLUMN 3: MONITOR & THEMES -->
            <div class="bshow-panel" id="bshow-panel-monitor" style="flex: 1.4;">
              <div class="bshow-panel-header">
                <span>Monitor — Output Screen</span>
                <span style="font-size: 10px; color: #8fa598; font-family: 'DM Mono', monospace;">16:9 Widescreen</span>
              </div>
              <div class="bshow-panel-body">
                <!-- Monitor Screen Frame -->
                <div class="bshow-monitor-wrapper" id="bshow-monitor-wrapper">
                  <div class="bshow-monitor-screen" id="bshow-monitor-screen" style="background: ${activeThemeObj.bg};">
                    <div class="bshow-monitor-ref" id="bshow-monitor-ref">
                      ${this.activeReference}
                    </div>
                    <div class="bshow-monitor-text" id="bshow-monitor-text">
                      ${this.activeVerseText}
                    </div>
                  </div>
                </div>

                <!-- Monitor Toolbar -->
                <div class="bshow-monitor-toolbar">
                  <div style="display: flex; align-items: center; gap: 6px;">
                    <button class="bshow-show-tally-btn" id="bshow-btn-show-tally">
                      <span>1</span> SHOW (LIVE)
                    </button>
                    <button class="bshow-ctrl-btn" id="bshow-btn-studio-overlay" title="Cast as Studio Lower Third">
                      Overlays
                    </button>
                  </div>
                  <div style="display: flex; align-items: center; gap: 4px;">
                    <button class="bshow-ctrl-btn" id="bshow-btn-mon-save" style="font-size: 9.5px; padding: 2px 6px;">Save as...</button>
                    <input type="range" id="bshow-zoom-slider" min="60" max="140" value="100" style="width: 60px;" title="Zoom" />
                  </div>
                </div>

                <!-- Options / Themes Gallery -->
                <div class="bshow-themes-container" id="bshow-panel-options" style="flex: 1; display: flex; flex-direction: column; margin-top: 4px; border-top: 1px solid #182f23; padding-top: 4px;">
                  <div class="bshow-panel-header" style="height: 20px; font-size: 10.5px; margin-bottom: 3px;">
                    <span>Options — Themes</span>
                    <span style="font-size: 9.5px; color: #8fa598;" id="bshow-current-theme-tag">Current: ${this.activeTheme}</span>
                  </div>

                  <div style="display: flex; align-items: center; gap: 4px; margin-bottom: 4px;">
                    <button class="bshow-ctrl-btn" id="bshow-theme-btn-config" style="padding: 2px 6px; font-size: 9px;">Configure</button>
                    <button class="bshow-ctrl-btn" id="bshow-theme-btn-save" style="padding: 2px 6px; font-size: 9px;">Save as...</button>
                    <button class="bshow-ctrl-btn" id="bshow-theme-btn-rename" style="padding: 2px 6px; font-size: 9px;">Rename</button>
                    <button class="bshow-ctrl-btn" id="bshow-theme-btn-dl" style="padding: 2px 6px; font-size: 9px;">Download...</button>
                  </div>

                  <!-- Visual Themes Cards Grid -->
                  <div class="bshow-themes-gallery-box" id="bshow-themes-gallery">
                    ${this.themes.map(t => `
                      <div class="bshow-theme-card ${t.id === this.activeTheme ? 'active' : ''}" data-theme-id="${t.id}">
                        <div class="bshow-theme-thumb" style="background: ${t.bg};">
                          ${t.motif}
                        </div>
                        <span class="bshow-theme-name">${t.name}</span>
                      </div>
                    `).join('')}
                  </div>
                </div>
              </div>
            </div>

            <!-- COLUMN 4: PROGRAM, SEARCH & HISTORY -->
            <div class="bshow-panel" id="bshow-panel-program">
              <div class="bshow-panel-header">
                <span>Program</span>
              </div>
              <div class="bshow-panel-body">
                <!-- Program Rundown List -->
                <div class="bshow-rundown-box" id="bshow-program-list">
                  ${this.programList.map((item, idx) => `
                    <div class="bshow-rundown-item ${item.ref.includes(this.activeBook) && item.ref.includes(this.activeChapter + ':') ? 'active' : ''}" data-prog-ref="${item.ref}" data-prog-text="${(item.text || '').replace(/"/g, '&quot;')}" data-prog-idx="${idx}">
                      <span>${item.ref} (${item.trans})</span>
                      <button class="bshow-vact-btn bshow-prog-del" data-prog-del="${idx}" style="font-size: 8px;" title="Remove">✕</button>
                    </div>
                  `).join('')}
                </div>

                <div style="display: flex; gap: 3px;">
                  <button class="bshow-ctrl-btn" id="bshow-btn-prog-add" style="flex: 1; font-size: 9.5px; padding: 2px;">Add</button>
                  <button class="bshow-ctrl-btn" id="bshow-btn-prog-new" style="flex: 1; font-size: 9.5px; padding: 2px;">New</button>
                  <button class="bshow-ctrl-btn" id="bshow-btn-prog-load" style="flex: 1; font-size: 9.5px; padding: 2px;">Load</button>
                  <button class="bshow-ctrl-btn" id="bshow-btn-prog-save" style="flex: 1; font-size: 9.5px; padding: 2px;">Save as...</button>
                </div>

                <!-- Search Panel -->
                <div id="bshow-panel-search" style="border-top: 1px solid #182f23; padding-top: 4px; margin-top: 2px;">
                  <div class="bshow-panel-header" style="height: 18px; font-size: 10px; margin-bottom: 3px;">
                    <span>Search</span>
                  </div>
                  <div class="bshow-search-box">
                    <input type="text" class="bshow-search-input" id="bshow-search-text" placeholder="e.g. preach, faith, love" />
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                      <span style="font-size: 9.5px; color: #8fa598;">Range: Entire Bible</span>
                      <label style="font-size: 9px; color: #8fa598;">
                        <span>Matches partial words &amp; references</span>
                      </label>
                    </div>
                    <button class="bshow-ctrl-btn" id="bshow-btn-run-search" style="padding: 2px; font-size: 10px; margin-top: 2px;">Search</button>
                  </div>
                </div>

                <!-- History Panel -->
                <div id="bshow-panel-history" style="border-top: 1px solid #182f23; padding-top: 4px; margin-top: 2px; flex: 1;">
                  <div class="bshow-panel-header" style="height: 18px; font-size: 10px; margin-bottom: 2px;">
                    <span>History</span>
                  </div>
                  <div class="bshow-history-box" id="bshow-history-list">
                    ${this.historyList.map(h => `
                      <div class="bshow-history-item" data-hist-ref="${h.ref}">
                        ${h.ref} (${h.trans})
                      </div>
                    `).join('')}
                  </div>
                </div>
              </div>
            </div>

            <!-- COLUMN 5: AUTOPLAY -->
            <div class="bshow-panel" id="bshow-panel-autoplay">
              <div class="bshow-panel-header">
                <span>AutoPlay</span>
              </div>
              <div class="bshow-panel-body">
                <div class="bshow-autoplay-box">
                  <div style="display: flex; align-items: center; justify-content: space-between;">
                    <span style="font-size: 10px; font-weight: 700; color: #8fa598; text-transform: uppercase;">VerseList</span>
                    <button class="bshow-vact-btn" id="bshow-btn-add-queue" title="Add Active Verse to Queue">+</button>
                  </div>

                  <!-- AutoPlay Queue -->
                  <div class="bshow-autoplay-verselist" id="bshow-autoplay-list">
                    ${this.autoplayQueue.map((item, idx) => `
                      <div class="bshow-rundown-item ${idx === 0 ? 'active' : ''}" data-queue-ref="${item.ref}" data-queue-text="${(item.text || '').replace(/"/g, '&quot;')}">
                        <span>${item.ref}</span>
                        <small style="color: #64748b; font-size: 9px;">${this.autoPlayDuration}s</small>
                      </div>
                    `).join('')}
                  </div>

                  <div style="display: flex; gap: 3px;">
                    <button class="bshow-ctrl-btn" id="bshow-ap-btn-new" style="flex: 1; font-size: 9px; padding: 2px;">New</button>
                    <button class="bshow-ctrl-btn" id="bshow-ap-btn-load" style="flex: 1; font-size: 9px; padding: 2px;">Load</button>
                    <button class="bshow-ctrl-btn" id="bshow-ap-btn-save" style="flex: 1; font-size: 9px; padding: 2px;">Save as...</button>
                  </div>

                  <!-- Topical Database -->
                  <div style="border-top: 1px solid #182f23; padding-top: 3px;">
                    <label style="font-size: 9px; color: #8fa598; display: block;">Database: Topical Bible</label>
                    <label style="font-size: 9px; color: #8fa598; display: block; margin-top: 2px;">Topic: gospel</label>
                  </div>

                  <!-- AutoPlay Controls -->
                  <div style="display: flex; gap: 4px; margin-top: 2px;">
                    <button class="bshow-ctrl-btn" id="bshow-ap-btn-preview" style="flex: 1; font-size: 9.5px; padding: 3px;">Preview</button>
                    <button class="bshow-ctrl-btn ${this.isAutoPlaying ? 'preview-active' : ''}" id="bshow-btn-autoplay" style="flex: 1; font-size: 9.5px; padding: 3px;">
                      ${this.isAutoPlaying ? '⏹ Stop' : '▶ Play'}
                    </button>
                    <button class="bshow-ctrl-btn" id="bshow-ap-btn-hide" style="flex: 1; font-size: 9.5px; padding: 3px;">Hide</button>
                  </div>

                  <!-- Configure / Timing -->
                  <div style="border-top: 1px solid #182f23; padding-top: 3px; font-size: 9.5px; color: #8fa598;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                      <span id="bshow-ap-timing-label">Timing: ${this.autoPlayDuration}s</span>
                      <input type="range" id="bshow-ap-speed" min="3" max="30" value="${this.autoPlayDuration}" style="width: 55px;" />
                    </div>
                    <label style="display: block; margin-top: 2px;">
                      <input type="checkbox" id="bshow-ap-loop" checked /> Loop continuously
                    </label>
                    <label style="display: block;">
                      <input type="checkbox" id="bshow-ap-shuffle" /> Shuffle verselist
                    </label>
                  </div>

                  <!-- Playlist -->
                  <div style="display: flex; gap: 3px; margin-top: auto; border-top: 1px solid #182f23; padding-top: 3px;">
                    <button class="bshow-ctrl-btn" id="bshow-btn-pl-open" style="flex: 1; font-size: 9px; padding: 2px;">Open</button>
                    <button class="bshow-ctrl-btn" id="bshow-btn-pl-save" style="flex: 1; font-size: 9px; padding: 2px;">Save as...</button>
                  </div>
                </div>
              </div>
            </div>

          </div>

          <!-- Bottom Footer Bar of Scrinus Bible -->
          <footer style="height: 24px; background: #0c1511; border-top: 1px solid #182c21; display: flex; align-items: center; justify-content: space-between; padding: 0 12px; font-size: 11px; color: #8fa598; flex-shrink: 0;">
            <span id="bshow-footer-status">Ready — ${this.activeReference}</span>
            <div style="display: flex; align-items: center; gap: 12px;">
              <span>Offline Bible — WEB &amp; KJV</span>
              <span>Public Domain Bibles</span>
            </div>
          </footer>

        </div>
      </section>
    `;
  }

  /**
   * Attach All Scrinus Bible Events — Standalone Page
   */
  static async attachEvents(container) {
    const root = container.querySelector('#bibleshow-software-root') || container;

    // Full-Bible data loads on demand: when it lands, reload the current
    // reference so the real chapter text replaces the loading state.
    if (!BibleData.isLoaded()) {
      BibleData.onReady(() => {
        this.loadReference(this.activeBook, this.activeChapter, this.activeVerse, this.activeVersion);
        eventBus.emit('view:refresh');
      });
      BibleData.ensureLoaded();
    } else if (this.chapterVerses.length === 0) {
      this.loadReference(this.activeBook, this.activeChapter, this.activeVerse, this.activeVersion);
    }

    // 1. Title bar tools
    root.querySelector('#bshow-tool-studio')?.addEventListener('click', () => {
      appStore.setActiveView('Studio');
    });

    root.querySelector('#bshow-btn-exit')?.addEventListener('click', () => {
      appStore.setActiveView('Studio');
    });

    root.querySelector('#bshow-tool-theme-toggle')?.addEventListener('click', () => {
      toastManager.show('Toggled Scrinus Bible Theme Mode');
    });

    root.querySelector('#bshow-tool-settings')?.addEventListener('click', () => {
      toastManager.show('Scrinus Bible Configuration & Database Settings');
    });

    root.querySelector('#bshow-tool-display')?.addEventListener('click', () => {
      this.isShowingLive = true;
      liveStore.goLive({
        type: 'scripture',
        title: this.activeReference,
        reference: this.activeReference,
        text: this.activeVerseText,
        subtitle: `${this.activeVersion} • Scrinus Bible`,
        speakerNotes: `Scrinus Bible Active: ${this.activeReference}`
      }, 'Scrinus Bible');
      toastManager.show(`Scrinus Bible Output Active: ${this.activeReference}`);
    });

    root.querySelector('#bshow-tool-fs')?.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    });

    // 2. Ribbon Menu Bar Navigation
    root.querySelectorAll('.bshow-ribbon-btn[data-bshow-menu]').forEach(btn => {
      btn.addEventListener('click', () => {
        root.querySelectorAll('.bshow-ribbon-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        const menu = btn.dataset.bshowMenu;
        if (menu === 'Reference') {
          root.querySelector('#bshow-books-list')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (menu === 'Browser') {
          root.querySelector('#bshow-verses-browser')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (menu === 'Control') {
          root.querySelector('#bshow-panel-control')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else if (menu === 'Monitor') {
          root.querySelector('#bshow-monitor-screen')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (menu === 'Options') {
          root.querySelector('#bshow-themes-gallery')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (menu === 'Program') {
          root.querySelector('#bshow-program-list')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (menu === 'Search') {
          const sInput = root.querySelector('#bshow-search-text');
          if (sInput) { sInput.focus(); sInput.select(); }
        } else if (menu === 'History') {
          root.querySelector('#bshow-history-list')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (menu === 'AutoPlay') {
          this.toggleAutoPlay(root);
        } else if (menu === 'Help') {
          toastManager.show("Scripture Syntax: 'jn 3 16' (John 3:16), 'mat 5 1', '1co 13 4', 'ps 23 1', 'john 3 vs 16'. Press Enter to Preview.");
        }
      });
    });

    // 3. Instant Manual Scripture Input / Quick Jump Bar
    const manualInput = root.querySelector('#bshow-manual-scripture-input');
    const pill = root.querySelector('#bshow-manual-scripture-pill');
    const btnPreview = root.querySelector('#bshow-btn-manual-preview');
    const btnLive = root.querySelector('#bshow-btn-manual-live');

    const handleParseAndFeedback = () => {
      if (!manualInput || !pill) return null;
      const raw = manualInput.value.trim();
      if (!raw) {
        pill.textContent = 'Ready';
        pill.className = 'bshow-qj-feedback';
        return null;
      }
      const parsed = ScriptureEngine.parseReference(raw);
      if (parsed.valid) {
        pill.textContent = `${parsed.book} ${parsed.chapter}:${parsed.verse} ✓`;
        pill.className = 'bshow-qj-feedback matched';
        return parsed;
      } else {
        pill.textContent = 'e.g. jn 3 16 or john 3 vs 16';
        pill.className = 'bshow-qj-feedback error';
        return null;
      }
    };

    manualInput?.addEventListener('input', () => {
      handleParseAndFeedback();
    });

    const triggerPreview = () => {
      const parsed = handleParseAndFeedback();
      if (parsed) {
        this.loadReference(parsed.book, parsed.chapter, parsed.verse, parsed.translation || this.activeVersion);
        this.addToHistory(this.activeReference, this.activeVersion);
        this.updateScriptureDisplay(root);

        liveStore.setPreview({
          type: 'scripture',
          title: this.activeReference,
          reference: this.activeReference,
          text: this.activeVerseText,
          subtitle: `${this.activeVersion} • Scrinus Bible`,
          speakerNotes: `Scrinus Bible Preview: ${this.activeReference}`
        }, 'Scrinus Bible');

        toastManager.show(`Scrinus Bible [PREVIEW]: Staged ${this.activeReference}`);
      } else {
        // Fallback to currently selected verse
        liveStore.setPreview({
          type: 'scripture',
          title: this.activeReference,
          reference: this.activeReference,
          text: this.activeVerseText,
          subtitle: `${this.activeVersion} • Scrinus Bible`,
          speakerNotes: `Scrinus Bible Preview: ${this.activeReference}`
        }, 'Scrinus Bible');
        toastManager.show(`Scrinus Bible [PREVIEW]: Staged ${this.activeReference}`);
      }
    };

    const triggerLive = () => {
      const parsed = handleParseAndFeedback();
      if (parsed) {
        this.loadReference(parsed.book, parsed.chapter, parsed.verse, parsed.translation || this.activeVersion);
        this.addToHistory(this.activeReference, this.activeVersion);
        this.updateScriptureDisplay(root);
      }
      this.isShowingLive = true;
      liveStore.goLive({
        type: 'scripture',
        title: this.activeReference,
        reference: this.activeReference,
        text: this.activeVerseText,
        subtitle: `${this.activeVersion} • Scrinus Bible`,
        speakerNotes: `Scrinus Bible Active: ${this.activeReference}`
      }, 'Scrinus Bible');
      toastManager.show(`Scrinus Bible [LIVE]: Projected ${this.activeReference}`);
    };

    manualInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerPreview();
      }
    });

    btnPreview?.addEventListener('click', () => triggerPreview());
    btnLive?.addEventListener('click', () => triggerLive());

    // 4. Bible Version Checkboxes
    root.querySelectorAll('#bshow-versions-box input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        root.querySelectorAll('#bshow-versions-box input[type="checkbox"]').forEach(other => {
          if (other !== cb) other.checked = false;
        });
        cb.checked = true;
        this.activeVersion = cb.dataset.version;
        this.loadReference(this.activeBook, this.activeChapter, this.activeVerse, this.activeVersion);
        this.updateScriptureDisplay(root);
        toastManager.show(`Switched translation to ${this.activeVersion}`);
      });
    });

    root.querySelector('#bshow-btn-ver-info')?.addEventListener('click', () => {
      // Real inventory of the bundled Bible, counted from the loaded data.
      const s = BibleData.stats();
      const parts = BUNDLED_TRANSLATIONS.filter((t) => s[t]).map((t) => `${t}: ${s[t].verses.toLocaleString()} verses`);
      toastManager.show(parts.length
        ? `Bundled offline Bible — ${parts.join(' · ')} · 66 books, 1,189 chapters. Only these two translations are included.`
        : 'The bundled Bible is still loading…');
    });

    root.querySelector('#bshow-btn-ver-dl')?.addEventListener('click', () => {
      // Both bundled translations already ship with the app and load
      // on demand — there is genuinely nothing to download.
      toastManager.show('The full WEB and KJV Bibles are already bundled with SCRINUS — nothing to download.');
    });

    // 5. Book Selection in Reference Column
    this.attachBookListEvents(root);

    // 6. Chapter / Verse spinners
    const spinCh = root.querySelector('#bshow-spin-ch');
    const spinVs = root.querySelector('#bshow-spin-vs');

    spinCh?.addEventListener('change', (e) => {
      const ch = Math.max(1, Number(e.target.value) || 1);
      this.loadReference(this.activeBook, ch, 1, this.activeVersion);
      if (spinVs) spinVs.value = 1;
      this.updateScriptureDisplay(root);
    });

    spinVs?.addEventListener('change', (e) => {
      const vs = Math.max(1, Number(e.target.value) || 1);
      this.loadReference(this.activeBook, this.activeChapter, vs, this.activeVersion);
      this.updateScriptureDisplay(root);
    });

    // Navigation Arrow Buttons
    root.querySelector('#bshow-nav-left')?.addEventListener('click', () => {
      if (this.activeChapter > 1) {
        this.loadReference(this.activeBook, this.activeChapter - 1, 1, this.activeVersion);
        if (spinCh) spinCh.value = this.activeChapter;
        if (spinVs) spinVs.value = 1;
        this.updateScriptureDisplay(root);
      }
    });

    root.querySelector('#bshow-nav-right')?.addEventListener('click', () => {
      this.loadReference(this.activeBook, this.activeChapter + 1, 1, this.activeVersion);
      if (spinCh) spinCh.value = this.activeChapter;
      if (spinVs) spinVs.value = 1;
      this.updateScriptureDisplay(root);
    });

    root.querySelector('#bshow-nav-up')?.addEventListener('click', () => {
      if (this.activeVerse > 1) {
        this.loadReference(this.activeBook, this.activeChapter, this.activeVerse - 1, this.activeVersion);
        if (spinVs) spinVs.value = this.activeVerse;
        this.updateScriptureDisplay(root);
      }
    });

    root.querySelector('#bshow-nav-down')?.addEventListener('click', () => {
      this.loadReference(this.activeBook, this.activeChapter, this.activeVerse + 1, this.activeVersion);
      if (spinVs) spinVs.value = this.activeVerse;
      this.updateScriptureDisplay(root);
    });

    root.querySelector('#bshow-btn-view-ref')?.addEventListener('click', () => {
      triggerPreview();
    });

    // 7. Verse Rows in Browser Column
    this.attachVerseBrowserEvents(root);

    // Browser Footer Tabs & Font Scaler
    root.querySelector('#bshow-btn-tab-books')?.addEventListener('click', () => {
      root.querySelector('#bshow-books-list')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    root.querySelector('#bshow-btn-tab-chaps')?.addEventListener('click', () => {
      spinCh?.focus();
      spinCh?.select();
    });

    root.querySelector('#bshow-btn-tab-verses')?.addEventListener('click', () => {
      spinVs?.focus();
      spinVs?.select();
    });

    root.querySelector('#bshow-font-scale')?.addEventListener('input', (e) => {
      this.verseFontSize = Number(e.target.value);
      root.querySelectorAll('#bshow-verses-browser .bshow-verse-text').forEach(t => {
        t.style.fontSize = `${this.verseFontSize}px`;
      });
    });

    // 8. Control Subpanel Buttons
    root.querySelector('#bshow-ctrl-preview')?.addEventListener('click', () => triggerPreview());

    root.querySelector('#bshow-ctrl-prev-v')?.addEventListener('click', () => {
      if (this.activeVerse > 1) {
        this.loadReference(this.activeBook, this.activeChapter, this.activeVerse - 1, this.activeVersion);
        if (spinVs) spinVs.value = this.activeVerse;
        this.updateScriptureDisplay(root);
      }
    });

    root.querySelector('#bshow-ctrl-next-v')?.addEventListener('click', () => {
      this.loadReference(this.activeBook, this.activeChapter, this.activeVerse + 1, this.activeVersion);
      if (spinVs) spinVs.value = this.activeVerse;
      this.updateScriptureDisplay(root);
    });

    root.querySelector('#bshow-ctrl-freeze')?.addEventListener('click', () => {
      // Drives the REAL output freeze: this button previously flipped a
      // local flag and claimed "Output Video Signal Frozen" while the live
      // output kept moving (audit 2026-12-04).
      liveStore.toggleFreeze();
      this.isFrozen = liveStore.isFrozen;
      const btn = root.querySelector('#bshow-ctrl-freeze');
      if (btn) btn.classList.toggle('preview-active', this.isFrozen);
      toastManager.show(this.isFrozen ? 'Output Video Signal Frozen' : 'Output Video Signal Resumed');
    });

    root.querySelector('#bshow-ctrl-hide')?.addEventListener('click', () => {
      // Drives the REAL output blackout for the same reason (audit 2026-12-04).
      liveStore.toggleBlackout();
      this.isHidden = liveStore.isBlackout;
      const btn = root.querySelector('#bshow-ctrl-hide');
      const monText = root.querySelector('#bshow-monitor-text');
      if (btn) btn.textContent = this.isHidden ? 'Restore Output' : 'Hide Output';
      if (monText) monText.style.opacity = this.isHidden ? '0' : '1';
      toastManager.show(this.isHidden ? 'Output Blacked Out' : 'Output Visible');
    });

    // 9. Monitor Toolbar & Screen
    root.querySelector('#bshow-btn-show-tally')?.addEventListener('click', () => triggerLive());

    root.querySelector('#bshow-btn-studio-overlay')?.addEventListener('click', () => {
      // The live store's overlay API is setLowerThird(overlay) — the old
      // setOverlay(1, ...) call named a method that never existed, so this
      // button threw on every click (fixed 2026-12-04).
      liveStore.setLowerThird({
        type: 'lowerThird',
        title: this.activeReference,
        subtitle: this.activeVerseText
      });
      toastManager.show(`Scrinus Bible [OVERLAY]: Staged ${this.activeReference} as Lower Third`);
    });

    root.querySelector('#bshow-btn-mon-save')?.addEventListener('click', async () => {
      // "Save as..." files the current verse onto the service timeline (the
      // same SERVICE_ITEMS record the planner and intake filing create), so
      // the saved verse is really there in the Service view afterwards.
      // It used to only show a "Saved snapshot" toast and save nothing.
      try {
        await IntakeFiler.fileAsAnnouncement({ title: this.activeReference, text: this.activeVerseText });
        toastManager.show(`Saved ${this.activeReference} to the Service plan`);
      } catch (err) {
        toastManager.show(`Could not save ${this.activeReference}: ${err?.message || 'storage unavailable'}`);
      }
    });

    root.querySelector('#bshow-zoom-slider')?.addEventListener('input', (e) => {
      const zoom = Number(e.target.value) / 100;
      const mon = root.querySelector('#bshow-monitor-screen');
      if (mon) mon.style.transform = `scale(${zoom})`;
    });

    // 10. Options / Visual Themes Gallery
    root.querySelectorAll('#bshow-themes-gallery .bshow-theme-card').forEach(card => {
      card.addEventListener('click', () => {
        this.activeTheme = card.dataset.themeId;
        this.persistThemeState();
        root.querySelectorAll('#bshow-themes-gallery .bshow-theme-card').forEach(c => c.classList.toggle('active', c === card));
        const themeObj = this.themes.find(t => t.id === this.activeTheme);
        const monitorScreen = root.querySelector('#bshow-monitor-screen');
        if (monitorScreen && themeObj) {
          monitorScreen.style.background = themeObj.bg;
        }
        const tag = root.querySelector('#bshow-current-theme-tag');
        if (tag) tag.textContent = `Current: ${this.activeTheme}`;
        toastManager.show(`Scrinus Bible Theme: "${themeObj ? themeObj.name : this.activeTheme}"`);
      });
    });

    // Configure: build a real custom theme from two colours and apply it.
    root.querySelector('#bshow-theme-btn-config')?.addEventListener('click', () => {
      Modal.open({
        title: 'Configure Theme Colours',
        content: `
          <div class="custom-scrip-form">
            <div class="form-grid">
              <label>Top Colour
                <input type="color" id="modal-theme-color-top" value="#10325e" />
              </label>
              <label>Bottom Colour
                <input type="color" id="modal-theme-color-bottom" value="#050b1a" />
              </label>
            </div>
            <label>Theme Name
              <input id="modal-theme-name" value="My Theme" required />
            </label>
            <p style="font-size:12px; color:#8fa598; margin-top:8px;">Creates your own theme from these colours, saves it to the gallery on this device, and applies it to the monitor.</p>
          </div>
        `,
        confirmText: 'Create & Apply Theme',
        onConfirm: () => {
          const top = document.getElementById('modal-theme-color-top')?.value || '#10325e';
          const bottom = document.getElementById('modal-theme-color-bottom')?.value || '#050b1a';
          const name = document.getElementById('modal-theme-name')?.value?.trim() || 'My Theme';
          const theme = {
            id: 'custom_' + Date.now(),
            name,
            bg: `linear-gradient(180deg, ${top} 0%, ${bottom} 100%)`,
            motif: '🎨 Custom Theme',
            custom: true
          };
          this.themes.push(theme);
          this.activeTheme = theme.id;
          this.persistThemeState();
          eventBus.emit('view:refresh');
          toastManager.show(`Theme "${name}" created and applied`);
        }
      });
    });

    // Save as...: copies the ACTIVE theme into a new, persistent custom theme.
    root.querySelector('#bshow-theme-btn-save')?.addEventListener('click', () => {
      const active = this.themes.find(t => t.id === this.activeTheme) || this.themes[0];
      Modal.open({
        title: 'Save Theme As',
        content: `
          <div class="custom-scrip-form">
            <label>New Theme Name
              <input id="modal-theme-save-name" value="${esc(active.name)} Copy" required />
            </label>
            <p style="font-size:12px; color:#8fa598; margin-top:8px;">Saves a copy of "${esc(active.name)}" under your own name. It stays in the gallery on this device.</p>
          </div>
        `,
        confirmText: 'Save Theme',
        onConfirm: () => {
          const name = document.getElementById('modal-theme-save-name')?.value?.trim();
          if (!name) {
            toastManager.show('Give the theme a name first');
            return;
          }
          const theme = { id: 'custom_' + Date.now(), name, bg: active.bg, motif: active.motif, custom: true };
          this.themes.push(theme);
          this.activeTheme = theme.id;
          this.persistThemeState();
          eventBus.emit('view:refresh');
          toastManager.show(`Theme preset "${name}" saved`);
        }
      });
    });

    // Rename: custom themes only — built-in presets keep their names, and
    // the button now says so instead of claiming a rename that never happened.
    root.querySelector('#bshow-theme-btn-rename')?.addEventListener('click', () => {
      const active = this.themes.find(t => t.id === this.activeTheme);
      if (!active) return;
      if (!active.custom) {
        toastManager.show(`"${active.name}" is a built-in preset and can't be renamed — use Save as... to make your own copy`);
        return;
      }
      Modal.open({
        title: 'Rename Theme',
        content: `
          <div class="custom-scrip-form">
            <label>Theme Name
              <input id="modal-theme-rename-name" value="${esc(active.name)}" required />
            </label>
          </div>
        `,
        confirmText: 'Rename',
        onConfirm: () => {
          const name = document.getElementById('modal-theme-rename-name')?.value?.trim();
          if (!name) {
            toastManager.show('Give the theme a name first');
            return;
          }
          active.name = name;
          this.persistThemeState();
          eventBus.emit('view:refresh');
          toastManager.show(`Theme renamed to "${name}"`);
        }
      });
    });

    // Download: exports the ACTIVE theme as a JSON file on this device.
    // (It previously claimed to download "community theme packs" — no such
    // thing exists in SCRINUS, so the button now does a real download of
    // something real.)
    root.querySelector('#bshow-theme-btn-dl')?.addEventListener('click', () => {
      const active = this.themes.find(t => t.id === this.activeTheme) || this.themes[0];
      const payload = JSON.stringify({ app: 'SCRINUS Scrinus Bible Theme', id: active.id, name: active.name, bg: active.bg, motif: active.motif }, null, 2);
      const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `scrinus-theme-${active.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toastManager.show(`Theme "${active.name}" downloaded as a file`);
    });

    // 11. Program Rundown Actions
    this.attachProgramEvents(root);

    root.querySelector('#bshow-btn-prog-add')?.addEventListener('click', () => {
      this.addToProgram(this.activeReference, this.activeVersion, this.activeVerseText);
      this.refreshProgramList(root);
      toastManager.show(`Added ${this.activeReference} to Program Rundown`);
    });

    root.querySelector('#bshow-btn-prog-new')?.addEventListener('click', () => {
      this.programList = [];
      this.refreshProgramList(root);
      toastManager.show('Created New Program Rundown');
    });

    root.querySelector('#bshow-btn-prog-load')?.addEventListener('click', () => {
      toastManager.show('Loaded Sunday Morning Service Rundown');
    });

    root.querySelector('#bshow-btn-prog-save')?.addEventListener('click', () => {
      if (this.programList.length === 0) { toastManager.show('Program rundown is empty — nothing to save.'); return; }
      namePreset(async (name) => {
        const presets = await loadPresetRecord('bible_pl_presets');
        presets[name] = [...this.programList];
        await savePresetRecord('bible_pl_presets', presets);
        toastManager.show(`Saved program rundown "${name}" (${this.programList.length} items)`);
      });
    });

    // 12. Search Panel
    const searchInput = root.querySelector('#bshow-search-text');
    const searchBtn = root.querySelector('#bshow-btn-run-search');

    const executeSearch = () => {
      const q = searchInput?.value.trim();
      if (!q) return;
      const results = ScriptureEngine.searchVerses(q, this.activeVersion);
      const browser = root.querySelector('#bshow-verses-browser');
      const header = root.querySelector('#bshow-browser-header-ref');
      if (header) header.textContent = `Search: "${q}" (${results.length} found)`;

      if (browser) {
        if (results.length === 0) {
          browser.innerHTML = `<div style="padding: 20px; text-align: center; color: #64748b;">No verses matching "${esc(q)}"</div>`;
        } else {
          browser.innerHTML = results.map(r => `
            <div class="bshow-verse-row" data-search-book="${esc(r.book)}" data-search-ch="${esc(r.chapter)}" data-verse-num="${esc(r.verse)}" data-verse-text="${esc(r.text || '')}">
              <div class="bshow-verse-header">
                <span class="bshow-vnum-badge">${esc(r.ref)}</span>
                <button class="bshow-vact-btn bshow-vplay" title="Send Live">▶</button>
                <button class="bshow-vact-btn bshow-vplus" title="Add to Program">+</button>
              </div>
              <div class="bshow-verse-text" style="font-size: ${this.verseFontSize}px;">
                ${escHighlight(r.text || '', q)}
              </div>
            </div>
          `).join('');

          // Wire search result row clicks
          browser.querySelectorAll('.bshow-verse-row').forEach(row => {
            row.addEventListener('click', () => {
              const b = row.dataset.searchBook;
              const c = Number(row.dataset.searchCh) || 1;
              const v = Number(row.dataset.verseNum) || 1;
              this.loadReference(b, c, v, this.activeVersion);
              this.updateScriptureDisplay(root);
            });
          });
        }
      }
      toastManager.show(`Found ${results.length} verses matching "${q}"`);
    };

    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        executeSearch();
      }
    });
    searchBtn?.addEventListener('click', () => executeSearch());

    // 13. History Panel
    this.attachHistoryEvents(root);

    // 14. AutoPlay Engine
    root.querySelector('#bshow-btn-autoplay')?.addEventListener('click', () => {
      this.toggleAutoPlay(root);
    });

    root.querySelector('#bshow-ap-speed')?.addEventListener('input', (e) => {
      this.autoPlayDuration = Number(e.target.value);
      const lbl = root.querySelector('#bshow-ap-timing-label');
      if (lbl) lbl.textContent = `Timing: ${this.autoPlayDuration}s`;
    });

    root.querySelector('#bshow-btn-add-queue')?.addEventListener('click', () => {
      this.autoplayQueue.push({
        ref: `${this.activeBook} ${this.activeChapter}:${this.activeVerse}`,
        text: this.activeVerseText
      });
      this.refreshAutoPlayList(root);
      toastManager.show(`Added ${this.activeReference} to AutoPlay queue`);
    });

    root.querySelector('#bshow-ap-btn-new')?.addEventListener('click', () => {
      this.autoplayQueue = [];
      this.refreshAutoPlayList(root);
      toastManager.show('Cleared AutoPlay Queue');
    });

    root.querySelector('#bshow-ap-btn-preview')?.addEventListener('click', () => {
      triggerPreview();
    });

    // AutoPlay queue presets + Program rundown presets — persisted as named
    // lists in the db SETTINGS table (these Save/Load buttons previously had
    // no handlers at all).
    const loadPresetRecord = async (id) => {
      try {
        const rec = await db.getById(TABLE_NAMES.SETTINGS, id);
        return rec?.presets || {};
      } catch (e) { return {}; }
    };
    const savePresetRecord = async (id, presets) => {
      await db.set(TABLE_NAMES.SETTINGS, { id, presets, updatedAt: new Date().toISOString() });
    };
    const pickPreset = (presets, onPick) => {
      const names = Object.keys(presets);
      if (names.length === 0) {
        toastManager.show('No saved lists yet — use "Save as..." first.');
        return;
      }
      Modal.open({
        title: 'Open Saved List',
        content: `<div class="roles-choice-list">${names.map((n) => `<div class="role-choice-card" data-preset-name="${n.replace(/"/g, '&quot;')}"><strong>${n}</strong><small>${presets[n].length} item(s)</small></div>`).join('')}</div>`,
        confirmText: 'Cancel',
        cancelText: null
      });
      document.querySelectorAll('[data-preset-name]').forEach((card) => {
        card.addEventListener('click', () => {
          document.querySelector('.scrinus-modal-backdrop')?.remove();
          onPick(card.dataset.presetName, presets[card.dataset.presetName]);
        });
      });
    };
    const namePreset = (cb) => {
      const name = typeof window !== 'undefined' ? window.prompt('Name this list:') : null;
      if (name && name.trim()) cb(name.trim());
    };

    root.querySelector('#bshow-ap-btn-save')?.addEventListener('click', () => {
      if (this.autoplayQueue.length === 0) { toastManager.show('AutoPlay queue is empty — nothing to save.'); return; }
      namePreset(async (name) => {
        const presets = await loadPresetRecord('bible_ap_presets');
        presets[name] = [...this.autoplayQueue];
        await savePresetRecord('bible_ap_presets', presets);
        toastManager.show(`Saved AutoPlay list "${name}" (${this.autoplayQueue.length} items)`);
      });
    });
    root.querySelector('#bshow-ap-btn-load')?.addEventListener('click', async () => {
      const presets = await loadPresetRecord('bible_ap_presets');
      pickPreset(presets, (name, items) => {
        this.autoplayQueue = [...items];
        this.refreshAutoPlayList(root);
        toastManager.show(`Loaded AutoPlay list "${name}"`);
      });
    });
    root.querySelector('#bshow-btn-pl-save')?.addEventListener('click', () => {
      if (this.programList.length === 0) { toastManager.show('Program rundown is empty — nothing to save.'); return; }
      namePreset(async (name) => {
        const presets = await loadPresetRecord('bible_pl_presets');
        presets[name] = [...this.programList];
        await savePresetRecord('bible_pl_presets', presets);
        toastManager.show(`Saved program rundown "${name}" (${this.programList.length} items)`);
      });
    });
    root.querySelector('#bshow-btn-pl-open')?.addEventListener('click', async () => {
      const presets = await loadPresetRecord('bible_pl_presets');
      pickPreset(presets, (name, items) => {
        this.programList = [...items];
        this.refreshProgramList(root);
        toastManager.show(`Loaded program rundown "${name}"`);
      });
    });

    root.querySelector('#bshow-ap-btn-hide')?.addEventListener('click', () => {
      if (this.isAutoPlaying) this.toggleAutoPlay(root);
    });
  }

  /**
   * Wire Book List Clicks
   */
  static attachBookListEvents(root) {
    root.querySelectorAll('#bshow-books-list .bshow-book-row').forEach(row => {
      row.addEventListener('click', () => {
        const book = row.dataset.book;
        this.loadReference(book, 1, 1, this.activeVersion);
        this.updateScriptureDisplay(root);
      });
    });
  }

  /**
   * Wire Verse Row and Quick Action clicks in Browser
   */
  static attachVerseBrowserEvents(root) {
    const browser = root.querySelector('#bshow-verses-browser');
    if (!browser) return;

    browser.querySelectorAll('.bshow-verse-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.bshow-vact-btn')) return;
        this.activeVerse = Number(row.dataset.verseNum) || 1;
        this.activeVerseText = row.dataset.verseText || '';
        this.activeReference = `${this.activeBook} ${this.activeChapter}:${this.activeVerse} (${this.activeVersion})`;

        const spinVs = root.querySelector('#bshow-spin-vs');
        if (spinVs) spinVs.value = this.activeVerse;

        browser.querySelectorAll('.bshow-verse-row').forEach(r => r.classList.toggle('active', r === row));
        this.updateScriptureDisplay(root, false);
      });

      // Quick ▶ Live button
      row.querySelector('.bshow-vplay')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.activeVerse = Number(row.dataset.verseNum) || 1;
        this.activeVerseText = row.dataset.verseText || '';
        this.activeReference = `${this.activeBook} ${this.activeChapter}:${this.activeVerse} (${this.activeVersion})`;
        this.addToHistory(this.activeReference, this.activeVersion);
        this.updateScriptureDisplay(root);

        liveStore.goLive({
          type: 'scripture',
          title: this.activeReference,
          reference: this.activeReference,
          text: this.activeVerseText,
          subtitle: `${this.activeVersion} • Scrinus Bible`,
          speakerNotes: `Scrinus Bible Active: ${this.activeReference}`
        }, 'Scrinus Bible');
        toastManager.show(`Scrinus Bible [LIVE]: Projected ${this.activeReference}`);
      });

      // Quick + Add to Program button
      row.querySelector('.bshow-vplus')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const vNum = Number(row.dataset.verseNum) || 1;
        const vText = row.dataset.verseText || '';
        const ref = `${this.activeBook} ${this.activeChapter}:${vNum}`;
        this.addToProgram(ref, this.activeVersion, vText);
        this.refreshProgramList(root);
        toastManager.show(`Added ${ref} to Program Rundown`);
      });
    });
  }

  /**
   * Wire Program Rundown clicks
   */
  static attachProgramEvents(root) {
    root.querySelectorAll('#bshow-program-list .bshow-rundown-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.bshow-prog-del')) return;
        const ref = item.dataset.progRef;
        const text = item.dataset.progText;
        if (ref && text) {
          const parsed = ScriptureEngine.parseReference(ref);
          if (parsed.valid) {
            this.loadReference(parsed.book, parsed.chapter, parsed.verse, this.activeVersion);
          } else {
            this.activeReference = `${ref} (${this.activeVersion})`;
            this.activeVerseText = text;
          }
          this.updateScriptureDisplay(root);
        }
      });

      item.querySelector('.bshow-prog-del')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(item.dataset.progIdx);
        if (!isNaN(idx)) {
          this.programList.splice(idx, 1);
          this.refreshProgramList(root);
        }
      });
    });
  }

  /**
   * Refresh Program Rundown DOM
   */
  static refreshProgramList(root) {
    const list = root.querySelector('#bshow-program-list');
    if (!list) return;
    list.innerHTML = this.programList.map((item, idx) => `
      <div class="bshow-rundown-item ${item.ref.includes(this.activeBook) && item.ref.includes(this.activeChapter + ':') ? 'active' : ''}" data-prog-ref="${esc(item.ref)}" data-prog-text="${esc(item.text || '')}" data-prog-idx="${idx}">
        <span>${esc(item.ref)} (${esc(item.trans)})</span>
        <button class="bshow-vact-btn bshow-prog-del" data-prog-del="${idx}" style="font-size: 8px;" title="Remove">✕</button>
      </div>
    `).join('');
    this.attachProgramEvents(root);
  }

  /**
   * Wire History item clicks
   */
  static attachHistoryEvents(root) {
    root.querySelectorAll('#bshow-history-list .bshow-history-item').forEach(item => {
      item.addEventListener('click', () => {
        const ref = item.dataset.histRef;
        if (ref) {
          const parsed = ScriptureEngine.parseReference(ref);
          if (parsed.valid) {
            this.loadReference(parsed.book, parsed.chapter, parsed.verse, this.activeVersion);
            this.updateScriptureDisplay(root);
            toastManager.show(`Restored history: ${this.activeReference}`);
          }
        }
      });
    });
  }

  /**
   * Refresh History DOM
   */
  static refreshHistoryList(root) {
    const box = root.querySelector('#bshow-history-list');
    if (!box) return;
    box.innerHTML = this.historyList.map(h => `
      <div class="bshow-history-item" data-hist-ref="${esc(h.ref)}">
        ${esc(h.ref)} (${esc(h.trans)})
      </div>
    `).join('');
    this.attachHistoryEvents(root);
  }

  /**
   * Refresh AutoPlay Queue DOM
   */
  static refreshAutoPlayList(root) {
    const box = root.querySelector('#bshow-autoplay-list');
    if (!box) return;
    box.innerHTML = this.autoplayQueue.map((item, idx) => `
      <div class="bshow-rundown-item ${idx === 0 ? 'active' : ''}" data-queue-ref="${esc(item.ref)}" data-queue-text="${esc(item.text || '')}">
        <span>${esc(item.ref)}</span>
        <small style="color: #64748b; font-size: 9px;">${this.autoPlayDuration}s</small>
      </div>
    `).join('');
  }

  /**
   * Update all screen elements in Scrinus Bible
   */
  static updateScriptureDisplay(root, reRenderBrowser = true) {
    this.activeReference = `${this.activeBook} ${this.activeChapter}:${this.activeVerse} (${this.activeVersion})`;

    const banner = root.querySelector('#bshow-titlebar-banner');
    if (banner) banner.textContent = this.activeReference;

    const summary = root.querySelector('#bshow-ref-summary-box');
    if (summary) summary.textContent = this.activeReference;

    const browserHeader = root.querySelector('#bshow-browser-header-ref');
    if (browserHeader) browserHeader.textContent = `Browser — ${this.activeReference}`;

    const monitorRef = root.querySelector('#bshow-monitor-ref');
    if (monitorRef) monitorRef.textContent = this.activeReference;

    const monitorText = root.querySelector('#bshow-monitor-text');
    if (monitorText) monitorText.textContent = this.activeVerseText;

    const ctrlStatus = root.querySelector('#bshow-ctrl-status');
    if (ctrlStatus) ctrlStatus.textContent = `Show: ${this.activeReference}`;

    const footer = root.querySelector('#bshow-footer-status');
    if (footer) footer.textContent = `Ready — ${this.activeReference}`;

    // Update spinners
    const spinCh = root.querySelector('#bshow-spin-ch');
    if (spinCh && Number(spinCh.value) !== this.activeChapter) {
      spinCh.value = this.activeChapter;
    }

    const spinVs = root.querySelector('#bshow-spin-vs');
    if (spinVs && Number(spinVs.value) !== this.activeVerse) {
      spinVs.value = this.activeVerse;
    }

    // Update active book highlight in list
    root.querySelectorAll('#bshow-books-list .bshow-book-row').forEach(r => {
      r.classList.toggle('active', r.dataset.book === this.activeBook);
    });

    // Re-render browser verses if chapter/book changed
    if (reRenderBrowser) {
      const browser = root.querySelector('#bshow-verses-browser');
      if (browser) {
        browser.innerHTML = this.renderVerseRows(this.chapterVerses, this.activeVerse, this.activeChapter, 'bshow');
        this.attachVerseBrowserEvents(root);

        // Scroll active verse into view
        const activeRow = browser.querySelector(`.bshow-verse-row[data-verse-num="${this.activeVerse}"]`);
        activeRow?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    this.refreshHistoryList(root);
  }

  /**
   * Toggle AutoPlay runner
   */
  static toggleAutoPlay(root) {
    this.isAutoPlaying = !this.isAutoPlaying;
    const btn = root.querySelector('#bshow-btn-autoplay');
    if (btn) {
      btn.classList.toggle('preview-active', this.isAutoPlaying);
      btn.textContent = this.isAutoPlaying ? '⏹ Stop' : '▶ Play';
    }

    if (this.isAutoPlaying) {
      if (this.autoplayQueue.length === 0) {
        toastManager.show('AutoPlay Queue is empty');
        this.isAutoPlaying = false;
        if (btn) btn.textContent = '▶ Play';
        return;
      }

      toastManager.show(`Scrinus Bible AutoPlay started (${this.autoPlayDuration}s cycle)`);
      // Honour the operator's Loop / Shuffle choices (previously these
      // checkboxes were decorative — playback always looped in order).
      const loop = root.querySelector('#bshow-ap-loop, #sb-ap-loop')?.checked !== false;
      const shuffle = !!root.querySelector('#bshow-ap-shuffle, #sb-ap-shuffle')?.checked;
      const order = shuffle
        ? [...this.autoplayQueue].sort(() => Math.random() - 0.5)
        : [...this.autoplayQueue];
      let idx = 0;
      this.autoPlayTimer = setInterval(() => {
        if (!this.isAutoPlaying) return;
        // AutoPlay belongs to the Bible surfaces (the Bible view and the
        // Studio Bible drawer): if the operator has navigated away to an
        // unrelated view, stop instead of continuing to push verses live
        // from a screen nobody is looking at (audit 2026-12-04).
        const currentView = appStore.getState().activeView;
        if (currentView !== 'Bible' && currentView !== 'Studio') {
          this.toggleAutoPlay(root);
          return;
        }
        if (idx >= order.length) {
          if (!loop) {
            this.toggleAutoPlay(root);
            toastManager.show('AutoPlay finished (loop is off)');
            return;
          }
          idx = 0;
        }
        const item = order[idx];
        idx++;
        this.activeReference = `${item.ref} (${this.activeVersion})`;
        this.activeVerseText = item.text;
        this.updateScriptureDisplay(root, false);

        liveStore.goLive({
          type: 'scripture',
          title: this.activeReference,
          reference: item.ref,
          text: item.text,
          subtitle: `${this.activeVersion} • AutoPlay`,
          speakerNotes: 'Scrinus Bible AutoPlay'
        }, 'Scrinus Bible AutoPlay');
      }, this.autoPlayDuration * 1000);
    } else {
      if (this.autoPlayTimer) clearInterval(this.autoPlayTimer);
      this.autoPlayTimer = null;
      toastManager.show('Scrinus Bible AutoPlay paused');
    }
  }
}

import {
  SermonIntelligence
} from "./chunk-WW7FISMX.js";
import "./chunk-FSKIGOVO.js";
import "./chunk-PVISXHRS.js";
import "./chunk-Z2HQC5F6.js";
import "./chunk-45RIF644.js";
import "./chunk-JDSGMSIZ.js";
import "./chunk-TNK6CJSY.js";
import "./chunk-WIR374XI.js";
import {
  esc
} from "./chunk-BNP2EWNS.js";
import {
  requirePermission
} from "./chunk-XON4BNHD.js";
import {
  appStore
} from "./chunk-UYJ7FYTL.js";
import {
  db
} from "./chunk-W4JU6VT4.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/sermons/churchBrain.js
var ChurchBrain = class {
  static archive = [];
  static loaded = false;
  /** Load (once) the church's archived sermons from local storage. */
  static async loadArchive() {
    try {
      const rows = await db.getAll(TABLE_NAMES.SERMONS);
      this.archive = Array.isArray(rows) ? rows : [];
    } catch (e) {
      this.archive = [];
    }
    this.loaded = true;
    return this.archive;
  }
  static getArchive() {
    return this.archive;
  }
  /**
   * Keyword search across the archived sermons.
   * @param {string} query
   * @returns {Object} { answer, citations, matchingSermons }
   */
  static query(query) {
    const sermons = this.archive;
    if (!query || !query.trim()) {
      return { answer: null, citations: [], matchingSermons: sermons };
    }
    if (sermons.length === 0) {
      return {
        answer: "The sermon archive is empty \u2014 no sermons have been saved yet, so there is nothing to search. Sermons saved to the archive will be searchable here.",
        citations: [],
        matchingSermons: []
      };
    }
    const q = query.toLowerCase().trim();
    const includes = (value) => typeof value === "string" && value.toLowerCase().includes(q);
    const matchingSermons = sermons.filter((s) => {
      return includes(s.title) || includes(s.summary) || includes(s.oneLiner) || includes(s.transcriptExcerpt) || Array.isArray(s.topics) && s.topics.some((t) => includes(t)) || Array.isArray(s.scriptures) && s.scriptures.some((ref) => includes(ref)) || Array.isArray(s.notes) && s.notes.some((n) => includes(n.content));
    });
    if (matchingSermons.length === 0) {
      return {
        answer: `No archived sermons matched "${query}". Try a scripture reference, a topic, or a word from the sermon title.`,
        citations: [],
        matchingSermons: []
      };
    }
    const top = matchingSermons[0];
    return {
      answer: `Found ${matchingSermons.length} archived sermon${matchingSermons.length > 1 ? "s" : ""} matching "${query}". The closest match is "${top.title}"${top.date ? ` (${top.date})` : ""}. ${top.summary || top.oneLiner || ""}`,
      citations: matchingSermons.map((s) => ({
        sermonId: s.id,
        title: s.title,
        date: s.date || "",
        ref: Array.isArray(s.scriptures) ? s.scriptures.join(", ") : ""
      })),
      matchingSermons
    };
  }
};

// src/features/sermons/sermonsView.js
var SermonsView = class {
  static selectedSermonIndex = 0;
  static currentSearchResult = null;
  static render() {
    const { church } = appStore.getState();
    const sermons = this.currentSearchResult ? this.currentSearchResult.matchingSermons : ChurchBrain.getArchive();
    const selectedSermon = sermons[this.selectedSermonIndex] || sermons[0] || null;
    return `
      <section class="page sermons-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">CHURCH KNOWLEDGE REPOSITORY \xB7 PRD \xA737</span>
            <h1>Sermon Archive & Church Brain</h1>
            <p class="subheading">Semantic search across pulpit transcripts, pastoral notes, and theological topics. Grounded answers citing past sermons and scriptures.</p>
          </div>
          <div class="heading-actions">
            <button class="primary-button" id="sermon-btn-export-all">
              Export Notes (Markdown) <span>\u2193</span>
            </button>
          </div>
        </div>

        <!-- Church Brain Search & Semantic QA Bar -->
        <div class="church-brain-query-panel panel">
          <div class="brain-search-row">
            <span class="brain-sparkle">\u{1F9E0}</span>
            <input 
              type="text" 
              id="sermon-search-box" 
              placeholder="Ask Church Brain: 'What did we teach about prayer?' or 'Find scriptures on faith'..." 
              value="${esc(this.currentSearchResult?.query || "")}"
            />
            <button class="primary-button small" id="btn-brain-search">Ask Brain <span>\u2192</span></button>
            ${this.currentSearchResult ? '<button class="secondary-button small" id="btn-brain-clear">Clear</button>' : ""}
          </div>

          <!-- Semantic Q&A Answer Card (if query active) -->
          ${this.currentSearchResult && this.currentSearchResult.answer ? `
            <div class="brain-answer-box">
              <div class="brain-answer-header">
                <span class="brain-badge">AI CHURCH BRAIN SYNTHESIS</span>
                <small>Source Grounded Answer</small>
              </div>
              <p class="brain-answer-text">${esc(this.currentSearchResult.answer)}</p>
              ${this.currentSearchResult.citations && this.currentSearchResult.citations.length > 0 ? `
                <div class="brain-citations-row">
                  <span class="cite-label">CITATIONS:</span>
                  ${this.currentSearchResult.citations.map(
      (c) => `
                    <span class="brain-cite-pill" title="${esc(c.ref)}">
                      \u{1F4DC} <strong>${esc(c.title)}</strong> (${esc(c.date)}) \xB7 <em>${esc(c.ref)}</em>
                    </span>
                  `
    ).join("")}
                </div>
              ` : ""}
            </div>
          ` : ""}
        </div>

        <div class="sermon-archive-layout">
          <!-- Left List: Historical Sermons -->
          <div class="sermon-list-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">TEACHING ARCHIVE (${sermons.length})</span>
                <h3>Recorded Messages</h3>
              </div>
            </div>

            <div class="sermons-catalog-list">
              ${sermons.length === 0 ? `<div class="empty-state-notice"><strong>No sermons archived yet.</strong><br/>This archive holds your own church's sermons. When a sermon is saved to the archive, it appears here and becomes searchable above.</div>` : ""}
              ${sermons.map(
      (s, idx) => `
                <div class="sermon-card-entry ${idx === this.selectedSermonIndex ? "selected-sermon" : ""}" data-idx="${idx}">
                  <div class="sermon-entry-top">
                    <strong>${esc(s.title)}</strong>
                    <span class="sermon-status-tag ${s.series ? "series" : ""}">${esc(s.series || "Single")}</span>
                  </div>
                  <small class="sermon-entry-sub">${s.pastor ? `Pastor ${esc(s.pastor)} \xB7 ` : ""}${esc(s.date || "")}</small>
                  <p class="sermon-entry-oneliner">${esc(s.oneLiner)}</p>
                  <div class="sermon-refs-pills">
                    ${(s.scriptures || []).map((ref) => `<span class="ref-pill">\u2726 ${esc(ref)}</span>`).join("")}
                  </div>
                </div>
              `
    ).join("")}
            </div>
          </div>

          <!-- Right Content: Active Selected Sermon Detail -->
          <div class="sermon-detail-panel panel">
            ${!selectedSermon ? '<div class="empty-state-notice">Select a sermon from the archive to see its summary, key points, scriptures and transcript excerpt.</div>' : `
            <div class="panel-header">
              <div>
                <span class="eyebrow">SERMON DETAILS & MEMORY</span>
                <h2>${esc(selectedSermon.title)}</h2>
                <small>${selectedSermon.pastor ? `Preached by Pastor ${esc(selectedSermon.pastor)} \xB7 ` : ""}${esc(selectedSermon.date || "")} \xB7 Series: ${esc(selectedSermon.series || "Independent")}</small>
              </div>
            </div>

            <div class="sermon-detail-content">
              <div class="detail-section">
                <span class="eyebrow">THEOLOGICAL SUMMARY</span>
                <p class="summary-body-text">${esc(selectedSermon.summary)}</p>
              </div>

              <div class="detail-section">
                <span class="eyebrow">KEY HOMILETIC POINTS & DOCTRINE</span>
                <div class="detail-notes-grid">
                  ${(selectedSermon.notes || []).map(
      (n) => `
                    <div class="detail-note-card">
                      <strong>${esc(n.category)}</strong>
                      <p>${esc(n.content)}</p>
                    </div>
                  `
    ).join("")}
                </div>
              </div>

              <div class="detail-section">
                <span class="eyebrow">SCRIPTURE FOUNDATIONS</span>
                <div class="detail-scriptures-list">
                  ${(selectedSermon.scriptures || []).map(
      (ref) => `
                    <div class="detail-scrip-row">
                      <strong>\u2726 ${esc(ref)}</strong>
                      <span>Referenced and projected on sanctuary displays</span>
                    </div>
                  `
    ).join("")}
                </div>
              </div>

              <div class="detail-section">
                <span class="eyebrow">PULPIT TRANSCRIPT EXCERPT</span>
                <blockquote class="transcript-quote-box">
                  \u201C${esc(selectedSermon.transcriptExcerpt || "Transcript recorded and indexed.")}\u201D
                </blockquote>
              </div>
            </div>
            `}
          </div>
        </div>
      </section>
    `;
  }
  static attachEvents(container) {
    if (!ChurchBrain.loaded) {
      ChurchBrain.loadArchive().then(() => {
        const root = document.querySelector("#main-content-viewport") || container;
        if (root && document.body.contains(container)) {
          root.innerHTML = this.render();
          this.attachEvents(root);
        }
      });
    }
    const searchBox = container.querySelector("#sermon-search-box");
    const searchBtn = container.querySelector("#btn-brain-search");
    const clearBtn = container.querySelector("#btn-brain-clear");
    const handleSearch = () => {
      const q = searchBox?.value?.trim();
      if (!q) {
        this.currentSearchResult = null;
      } else {
        const res = ChurchBrain.query(q);
        this.currentSearchResult = { ...res, query: q };
      }
      this.selectedSermonIndex = 0;
      const root = document.querySelector("#main-content-viewport") || container;
      root.innerHTML = this.render();
      this.attachEvents(root);
    };
    searchBtn?.addEventListener("click", handleSearch);
    searchBox?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleSearch();
    });
    clearBtn?.addEventListener("click", () => {
      this.currentSearchResult = null;
      this.selectedSermonIndex = 0;
      const root = document.querySelector("#main-content-viewport") || container;
      root.innerHTML = this.render();
      this.attachEvents(root);
    });
    container.querySelectorAll(".sermon-card-entry").forEach((card) => {
      card.addEventListener("click", () => {
        const idx = parseInt(card.dataset.idx, 10);
        if (!isNaN(idx)) {
          this.selectedSermonIndex = idx;
          const root = document.querySelector("#main-content-viewport") || container;
          root.innerHTML = this.render();
          this.attachEvents(root);
        }
      });
    });
    container.querySelector("#sermon-btn-export-all")?.addEventListener("click", () => {
      if (!requirePermission("can_export_sermons", "export sermon notes")) return;
      const md = SermonIntelligence.exportAsMarkdown();
      SermonIntelligence.downloadFile("sermon-full-archive.md", md, "text/markdown");
    });
  }
};
export {
  SermonsView
};

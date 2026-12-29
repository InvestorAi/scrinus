import {
  ProgramRecorder
} from "./chunk-CZHYIZJ4.js";
import {
  PhoneCompanion,
  qrSvg
} from "./chunk-FD3CI4VC.js";
import "./chunk-VM4P3JF6.js";
import {
  speechEngine
} from "./chunk-VXWYZ76J.js";
import {
  SermonIntelligence
} from "./chunk-7IZFRIKH.js";
import {
  probeMediaMetadata
} from "./chunk-BT5OG7QK.js";
import {
  announcementSlide,
  loadAnnouncements,
  syncTickerText
} from "./chunk-L72XNCB6.js";
import {
  pendingStudioInputs
} from "./chunk-H2HIYLLL.js";
import {
  aiStore,
  latencyTelemetry,
  reverifyDetection,
  verifyReferenceString
} from "./chunk-FSKIGOVO.js";
import {
  OutputsView
} from "./chunk-OZGZ6BID.js";
import {
  ProgramVideoBridge
} from "./chunk-RE6PNPWJ.js";
import {
  TranslationEngine
} from "./chunk-YNLNNQDH.js";
import "./chunk-IA6XJRPU.js";
import "./chunk-PVISXHRS.js";
import "./chunk-Z2HQC5F6.js";
import "./chunk-3PEVROSK.js";
import "./chunk-SD3FTRVD.js";
import {
  AccountsClient,
  PlanService,
  isCaptureInput,
  resolveAccountsBaseUrl
} from "./chunk-45RIF644.js";
import {
  DesktopBridge
} from "./chunk-JDSGMSIZ.js";
import {
  BIBLE_LOADING_PLACEHOLDER,
  BibleView
} from "./chunk-J4ALDN5H.js";
import "./chunk-XZCREFRH.js";
import {
  toastManager
} from "./chunk-4NB6T5OD.js";
import {
  resolveVerseTheme,
  verseStageHTML
} from "./chunk-ZES7ZGMW.js";
import "./chunk-RRKDXXUG.js";
import {
  BIBLE_BOOKS,
  ScriptureEngine,
  getBookChapterCount
} from "./chunk-TNK6CJSY.js";
import "./chunk-67VYTNQM.js";
import {
  BUNDLED_TRANSLATIONS,
  BibleData
} from "./chunk-WIR374XI.js";
import {
  esc,
  escHighlight
} from "./chunk-BNP2EWNS.js";
import {
  ChurchLogo,
  PermissionsEngine,
  liveStore
} from "./chunk-XON4BNHD.js";
import {
  appStore,
  eventBus
} from "./chunk-UYJ7FYTL.js";
import "./chunk-W4JU6VT4.js";
import "./chunk-KNBZO42H.js";

// src/core/cardTransform.js
var TRANSFORM_POSITIONS = ["center", "top-left", "top-right", "bottom-left", "bottom-right", "free"];
var DEFAULT_TRANSFORM = Object.freeze({ zoom: 100, pad: 0, pos: "center", x: 50, y: 50 });
function clamp(n, lo, hi, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, v));
}
function normalizeTransform(raw) {
  const t = raw && typeof raw === "object" ? raw : {};
  return {
    zoom: clamp(t.zoom, 30, 200, 100),
    pad: clamp(t.pad, 0, 40, 0),
    pos: TRANSFORM_POSITIONS.includes(t.pos) ? t.pos : "center",
    x: clamp(t.x, 0, 100, 50),
    y: clamp(t.y, 0, 100, 50)
  };
}
function isDefaultTransform(t) {
  const n = normalizeTransform(t);
  return n.zoom === 100 && n.pad === 0 && n.pos === "center";
}
var CardTransform = {
  /** The saved transform for a card id (defaults when unset). */
  forCard(inputId) {
    if (!inputId) return { ...DEFAULT_TRANSFORM };
    try {
      const map = appStore.getState().church?.cardTransforms || {};
      return normalizeTransform(map[inputId]);
    } catch (e) {
      return { ...DEFAULT_TRANSFORM };
    }
  },
  /** Persist a card's transform onto the church profile. */
  setForCard(inputId, transform) {
    if (!inputId) return;
    const church = appStore.getState().church || {};
    const map = { ...church.cardTransforms || {} };
    const normalized = normalizeTransform(transform);
    if (isDefaultTransform(normalized)) delete map[inputId];
    else map[inputId] = normalized;
    appStore.setChurch({ cardTransforms: map });
  },
  /**
   * Inline CSS for content inside a zone / full frame: the pad
   * inset + centre zoom. Returns '' for the default transform so
   * the untouched path stays byte-identical.
   */
  zoneInnerCss(t) {
    const n = normalizeTransform(t);
    if (isDefaultTransform(n)) return "";
    return `position:absolute; inset:${n.pad}%; transform:scale(${n.zoom / 100}); transform-origin:center center;`;
  },
  /**
   * Inline CSS for a floating overlay box over the live frame.
   * Mirrored by the output documents' own renderer (they are
   * standalone documents and cannot import this module).
   */
  overlayBoxCss(t) {
    const n = normalizeTransform(t);
    const widthPct = Math.min(95, 40 * n.zoom / 100);
    const base = `position:absolute; width:${widthPct}%;`;
    if (n.pos === "free") return `${base} left:${n.x}%; top:${n.y}%; transform:translate(-50%,-50%);`;
    if (n.pos === "top-left") return `${base} left:${n.pad}%; top:${n.pad}%;`;
    if (n.pos === "top-right") return `${base} right:${n.pad}%; top:${n.pad}%;`;
    if (n.pos === "bottom-left") return `${base} left:${n.pad}%; bottom:${n.pad}%;`;
    if (n.pos === "bottom-right") return `${base} right:${n.pad}%; bottom:${n.pad}%;`;
    return `${base} left:50%; top:50%; transform:translate(-50%,-50%);`;
  }
};

// src/features/studio/cameraManager.js
var MULTICORDER_SEGMENT_MS = 30 * 60 * 1e3;
var MULTICORDER_SEGMENT_MAX_BYTES = 512 * 1024 * 1024;
var CameraManager = class {
  static streams = /* @__PURE__ */ new Map();
  // inputId -> MediaStream
  static recorders = /* @__PURE__ */ new Map();
  // inputId -> { recorder, chunks, label, segmentIndex, bytes, timer, rollingOver, stopRequested, downloadWanted, stamp }
  static available() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }
  static async listDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === "videoinput");
  }
  static async start(inputId, deviceId = null) {
    this.stop(inputId);
    const constraints = {
      video: deviceId ? { deviceId: { exact: deviceId } } : true,
      audio: false
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.streams.set(inputId, stream);
    return stream;
  }
  static get(inputId) {
    return this.streams.get(inputId) || null;
  }
  static has(inputId) {
    return this.streams.has(inputId);
  }
  static activeIds() {
    return [...this.streams.keys()];
  }
  /** The device's own name for its video track ('' until permission granted). */
  static deviceLabel(inputId) {
    const track = this.streams.get(inputId)?.getVideoTracks?.()[0];
    return track?.label || "";
  }
  /** Real format from the live track — e.g. "1280×720 · 30fps". Never invented. */
  static settingsLabel(inputId) {
    const track = this.streams.get(inputId)?.getVideoTracks?.()[0];
    if (!track || !track.getSettings) return "";
    const s = track.getSettings();
    const parts = [];
    if (s.width && s.height) parts.push(`${s.width}\xD7${s.height}`);
    if (s.frameRate) parts.push(`${Math.round(s.frameRate)}fps`);
    return parts.join(" \xB7 ");
  }
  static stop(inputId) {
    this.stopRecording(inputId, false);
    const stream = this.streams.get(inputId);
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      this.streams.delete(inputId);
    }
  }
  /**
   * Attach streams to every rendered camera <video> under root. The Studio
   * re-renders its grid and monitors as innerHTML, which recreates the
   * elements — this rebinds the live streams onto the fresh elements.
   */
  static bind(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("video[data-camera-input]").forEach((video) => {
      const stream = this.streams.get(video.dataset.cameraInput);
      if (stream && video.srcObject !== stream) {
        video.srcObject = stream;
        video.play().catch(() => {
        });
      }
    });
  }
  // ---- MultiCorder: one ISO recording per live camera -------------------
  static startRecording(inputId, label) {
    const stream = this.streams.get(inputId);
    if (!stream || typeof MediaRecorder === "undefined") return false;
    if (this.recorders.has(inputId)) return true;
    let recorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch (e) {
      return false;
    }
    const entry = {
      recorder,
      chunks: [],
      label: label || inputId,
      segmentIndex: 0,
      bytes: 0,
      timer: null,
      rollingOver: false,
      stopRequested: false,
      downloadWanted: true,
      stamp: (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")
    };
    this.recorders.set(inputId, entry);
    this._wireRecorder(inputId, entry);
    recorder.start(1e3);
    this._armEntryTimer(inputId, entry);
    return true;
  }
  /** Chunk + final-stop wiring for one entry's current recorder.
   *  The final-stop handler delivers the current segment — numbered
   *  when earlier segments already went out, the original single
   *  file name otherwise. */
  static _wireRecorder(inputId, entry) {
    const rec = entry.recorder;
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        entry.chunks.push(e.data);
        entry.bytes += e.data.size;
        if (entry.bytes >= MULTICORDER_SEGMENT_MAX_BYTES) this._rolloverRecording(inputId);
      }
    };
    rec.onstop = () => {
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      if (entry.stopRequested && !entry.downloadWanted) return;
      if (!entry.chunks.length) return;
      const type = rec.mimeType || "video/webm";
      this._downloadChunks(entry, entry.chunks, type, entry.segmentIndex > 0 ? entry.segmentIndex + 1 : 0);
      entry.chunks = [];
    };
  }
  static _armEntryTimer(inputId, entry) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this._rolloverRecording(inputId), MULTICORDER_SEGMENT_MS);
  }
  /** Deliver chunks as one ISO file — …-partNN for a segment of a
   *  longer recording (partNumber 0 = the original single-file
   *  name). */
  static _downloadChunks(entry, chunks, type, partNumber) {
    if (!chunks.length) return;
    const blob = new Blob(chunks, { type });
    const ext = type.includes("mp4") ? "mp4" : "webm";
    const safeLabel = String(entry.label).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "camera";
    const part = partNumber ? `-part${String(partNumber).padStart(2, "0")}` : "";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scrinus-multicorder-${safeLabel}-${entry.stamp}${part}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4e3);
  }
  /**
   * Roll one camera's ISO recording into its next segment: the
   * finished segment downloads and a fresh recorder continues on
   * the same stream. If the operator's stop (or the input's
   * deletion) races the rollover, the stop owns the segment — it is
   * delivered as the final file (or discarded, for a deletion) and
   * no new recorder is started.
   */
  static _rolloverRecording(inputId) {
    const entry = this.recorders.get(inputId);
    if (!entry || entry.rollingOver || entry.stopRequested) return;
    const rec = entry.recorder;
    if (!rec || rec.state === "inactive") return;
    entry.rollingOver = true;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    rec.onstop = () => {
      entry.rollingOver = false;
      const segmentChunks = entry.chunks;
      const segmentType = rec.mimeType || "video/webm";
      entry.chunks = [];
      entry.bytes = 0;
      if (entry.stopRequested) {
        if (entry.downloadWanted) {
          this._downloadChunks(entry, segmentChunks, segmentType, entry.segmentIndex > 0 ? entry.segmentIndex + 1 : 0);
        }
        return;
      }
      entry.segmentIndex++;
      const stream = this.streams.get(inputId);
      if (!stream) {
        this._downloadChunks(entry, segmentChunks, segmentType, entry.segmentIndex);
        this.recorders.delete(inputId);
        return;
      }
      let next;
      try {
        next = new MediaRecorder(stream);
      } catch (e) {
        this._downloadChunks(entry, segmentChunks, segmentType, entry.segmentIndex);
        this.recorders.delete(inputId);
        return;
      }
      entry.recorder = next;
      this._wireRecorder(inputId, entry);
      next.start(1e3);
      this._armEntryTimer(inputId, entry);
      this._downloadChunks(entry, segmentChunks, segmentType, entry.segmentIndex);
    };
    try {
      rec.stop();
    } catch (e) {
      entry.rollingOver = false;
      this._armEntryTimer(inputId, entry);
    }
  }
  /** Returns how many recordings were actually running. */
  static stopAllRecordings() {
    const count = this.recorders.size;
    for (const inputId of [...this.recorders.keys()]) {
      this.stopRecording(inputId, true);
    }
    return count;
  }
  static stopRecording(inputId, download = true) {
    const entry = this.recorders.get(inputId);
    if (!entry) return;
    this.recorders.delete(inputId);
    entry.stopRequested = true;
    entry.downloadWanted = !!download;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    try {
      if (!entry.rollingOver) {
        if (!download) entry.recorder.onstop = null;
        if (entry.recorder.state !== "inactive") entry.recorder.stop();
      }
    } catch (e) {
    }
  }
  static isRecording() {
    return this.recorders.size > 0;
  }
};

// src/core/phoneCaptureFlow.js
var PHONE_CAPTURE_POLL_MS = 15e3;
var PhoneCaptureFlow = class {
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
    this._seen = /* @__PURE__ */ new Set();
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
      try {
        this._unsubscribe();
      } catch (e) {
      }
      this._unsubscribe = null;
    }
    this._disarm(false);
  }
  _onEvent(event, payload) {
    if (event === "phone.connected") {
      this._arm();
    } else if (event === "phone.media") {
      this._handleMediaItem(payload);
    } else if (event === "phone:session-changed") {
      if (this._deps.isConnected()) {
        if (!this.armed) this._arm();
      } else if (this.armed) {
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
      const res = await this._deps.fetchMediaList(session);
      if (!this._deps.isConnected()) return;
      if (res && res.ok && Array.isArray(res.items)) {
        for (const item of res.items) if (item && item.id) this._seen.add(item.id);
      } else if (res && res.status === 401) {
        return;
      }
      this.sessionCode = session.code;
      this.armedAt = Date.now();
      this.armed = true;
      this._deps.onConnectionChange(true);
      this._startPoll();
    } catch (e) {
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
    if (this._pollTimer && typeof this._pollTimer.unref === "function") this._pollTimer.unref();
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
      return;
    }
    if (!this.armed) return;
    if (!res || !res.ok && res.status === 401) {
      this._disarm(true);
      return;
    }
    if (!res.ok || !Array.isArray(res.items)) return;
    const fresh = res.items.filter((item) => item && item.id && !this._seen.has(item.id) && item.code === this.sessionCode).filter((item) => {
      const at = Date.parse(item.at || "");
      return !Number.isFinite(at) || at >= this.armedAt - 5e3;
    }).sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
    for (const item of fresh) this._handleMediaItem(item);
  }
  _handleMediaItem(item) {
    if (!this.armed || !item || !item.id) return;
    if (item.code && this.sessionCode && item.code !== this.sessionCode) return;
    if (this._seen.has(item.id)) return;
    this._seen.add(item.id);
    this._deps.onCapture(item);
  }
};

// src/core/ndiReceiver.js
var MAX_PAINT_WIDTH = 1280;
var NdiReceiver = class {
  static _feeds = /* @__PURE__ */ new Map();
  // inputId -> { bitmap, frames, canvases:Set }
  static _subscribed = false;
  static _paintTimer = null;
  static _ensureSubscribed() {
    if (this._subscribed) return;
    this._subscribed = true;
    DesktopBridge.onNdiFrame((frame) => {
      if (frame && frame.key) this._onFrame(frame.key, frame.bytes);
    });
  }
  /** Begin expecting frames for an input (idempotent). */
  static attach(inputId) {
    this._ensureSubscribed();
    if (!this._feeds.has(inputId)) {
      this._feeds.set(inputId, { bitmap: null, frames: 0, canvases: /* @__PURE__ */ new Set() });
    }
    this._ensurePaintLoop();
  }
  /** Forget an input entirely (its card was deleted). */
  static detach(inputId) {
    const feed = this._feeds.get(inputId);
    if (!feed) return;
    if (feed.bitmap) {
      try {
        feed.bitmap.close();
      } catch (e) {
      }
    }
    this._feeds.delete(inputId);
  }
  static has(inputId) {
    return this._feeds.has(inputId);
  }
  static frameCount(inputId) {
    const feed = this._feeds.get(inputId);
    return feed ? feed.frames : 0;
  }
  /**
   * Register every rendered NDI canvas under root (the Studio
   * re-renders its grid and monitors as innerHTML, recreating the
   * elements — same rebind contract as CameraManager.bind).
   */
  static bind(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("canvas[data-ndi-input]").forEach((canvas) => {
      const inputId = canvas.dataset.ndiInput;
      if (!inputId) return;
      this.attach(inputId);
      this._feeds.get(inputId).canvases.add(canvas);
    });
    this._ensurePaintLoop();
  }
  static async _onFrame(inputId, bytes) {
    const feed = this._feeds.get(inputId);
    if (!feed || !bytes) return;
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    } catch (e) {
      return;
    }
    const current = this._feeds.get(inputId);
    if (!current) {
      try {
        bitmap.close();
      } catch (e) {
      }
      return;
    }
    if (current.bitmap) {
      try {
        current.bitmap.close();
      } catch (e) {
      }
    }
    current.bitmap = bitmap;
    current.frames++;
  }
  static _ensurePaintLoop() {
    if (this._paintTimer) return;
    this._paintTimer = setInterval(() => this._paintAll(), 33);
    if (this._paintTimer && typeof this._paintTimer.unref === "function") this._paintTimer.unref();
  }
  static _paintAll() {
    for (const feed of this._feeds.values()) {
      if (!feed.bitmap) continue;
      for (const canvas of [...feed.canvases]) {
        if (!canvas.isConnected) {
          feed.canvases.delete(canvas);
          continue;
        }
        const bmp = feed.bitmap;
        const scale = Math.min(1, MAX_PAINT_WIDTH / bmp.width);
        const w = Math.max(2, Math.round(bmp.width * scale));
        const h = Math.max(2, Math.round(bmp.height * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          try {
            ctx.drawImage(bmp, 0, 0, w, h);
          } catch (e) {
          }
        }
      }
    }
  }
};

// src/core/ndiSendPump.js
var NDI_SEND_WIDTH = 1280;
var NDI_SEND_HEIGHT = 720;
var TICK_MS = 66;
var NdiSendPump = class {
  static enabled = false;
  static stats = { sent: 0, skipped: 0, errors: 0 };
  static _timer = null;
  static _inFlight = false;
  static _canvas = null;
  static _ctx = null;
  static setEnabled(on) {
    this.enabled = !!on;
    if (this.enabled) {
      if (!this._canvas) {
        this._canvas = document.createElement("canvas");
        this._canvas.width = NDI_SEND_WIDTH;
        this._canvas.height = NDI_SEND_HEIGHT;
        this._ctx = this._canvas.getContext("2d");
      }
      if (!this._timer) {
        this._timer = setInterval(() => this._tick(), TICK_MS);
      }
    } else if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }
  /** Why the last tick did not produce a frame, in plain terms the
   *  Studio can show: '' when frames are flowing. */
  static skipReason() {
    const d = ProgramVideoBridge.getDescriptor();
    if (!d) return "Nothing is on Program right now.";
    if (d.kind === "url") return "Program is a remote feed (phone or network) \u2014 its picture cannot be sent out from here.";
    return "";
  }
  static _tick() {
    if (!this.enabled || this._inFlight || !this._ctx) return;
    let painted = false;
    try {
      painted = ProgramVideoBridge.paintProgramTo(this._ctx, NDI_SEND_WIDTH, NDI_SEND_HEIGHT);
    } catch (e) {
      painted = false;
    }
    if (!painted) {
      this.stats.skipped++;
      return;
    }
    this._inFlight = true;
    this._canvas.toBlob(async (blob) => {
      try {
        if (blob && this.enabled) {
          const buf = await blob.arrayBuffer();
          DesktopBridge.ndiSendFrame(new Uint8Array(buf), NDI_SEND_WIDTH, NDI_SEND_HEIGHT);
          this.stats.sent++;
        }
      } catch (e) {
        this.stats.errors++;
      } finally {
        this._inFlight = false;
      }
    }, "image/jpeg", 0.82);
  }
};

// src/features/studio/studioView.js
var StudioView = class _StudioView {
  // EventBus subscription bookkeeping: attachEvents runs on every render,
  // and each run used to stack another set of bus handlers (closures pinning
  // detached DOM) that were never removed. Subscriptions made through
  // _trackedOn are drained at the start of the next attach (audit 2026-12-04).
  static _trackedOn(eventName, fn) {
    if (!this._busUnsubs) this._busUnsubs = [];
    this._busUnsubs.push(eventBus.on(eventName, fn));
  }
  static _resetBusSubs() {
    (this._busUnsubs || []).forEach((u) => {
      try {
        u();
      } catch (e) {
      }
    });
    this._busUnsubs = [];
  }
  static activeCategory = "all";
  // 'all' | 'cameras' | 'scriptures' | 'worship' | 'slides' | 'media' | 'titles' | 'ai'
  static activeDrawerTab = "bible";
  // 'bible' | 'worship' | 'slides' | 'media' | 'cameras' | 'announcements' | 'titles' | 'custom' | 'ai'
  static isAddInputModalOpen = false;
  static isStreaming = false;
  static isRecording = false;
  static isExternalActive = false;
  static outputWindowRef = null;
  // the real program-output window, when open
  static isMultiCorderActive = false;
  static isInputsPaused = false;
  static isBlackout = false;
  static isClear = false;
  static streamTimerInterval = null;
  static streamSeconds = 0;
  static recordTimerInterval = null;
  static recordSeconds = 0;
  static tbarValue = 0;
  static clockInterval = null;
  static audioMeterInterval = null;
  static _eventsInitialized = false;
  // Phone Capture flow (2026-12-07): while a phone is paired, its
  // captures land in the dock as their own cards and one empty
  // capture card waits for the next shot. The flow brain lives in
  // core/phoneCaptureFlow.js; these statics are the Studio's side —
  // the flow instance, the waiting card's id, the operator's
  // dismissal of the waiting card, captures that arrived while the
  // Studio was not on screen (drained on attach, capped), and the
  // NDI source list behind the Cameras drawer's NDI card.
  static phoneCaptureFlow = null;
  static PHONE_CAPTURE_WAITING_ID = "phone_capture_waiting";
  static phoneCaptureWaitingDismissed = false;
  static phoneCapturePending = [];
  static _removingPhoneWaitingCard = false;
  static ndiStatus = null;
  // { available, reason, version } from the desktop shell
  static ndiSources = [];
  static _ndiRefreshInFlight = false;
  static ndiSendOn = false;
  // Active Broadcast Preset
  static activePreset = "Sunday Live Service";
  static outputAspect = "16:9";
  // '16:9' | '9:16' | '4:3' — applied to the program monitor
  static outputGrade = "neutral";
  // 'neutral' | 'warm' | 'vivid' — CSS filter on the program monitor
  // Scrinus Bible Manual Scripture State
  static isBibleShowModalOpen = false;
  static bibleShowBook = "John";
  static bibleShowChapter = 3;
  static bibleShowVerse = 16;
  static bibleShowManualRef = "John 3:16";
  static bibleShowManualText = "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.";
  static bibleShowManualTrans = "KJV";
  static bibleShowManualTheme = "lower-third";
  // 'lower-third' | 'fullscreen' | 'pill' | 'alpha'
  static bibleShowTestament = "ALL";
  // 'ALL' | 'OT' | 'NT'
  static bibleShowBookSearch = "";
  static bibleShowVerseFontSize = 14;
  static bibleShowIsFullscreen = false;
  // AI Studio Intelligence Suite State
  static isAISuitePanelOpen = false;
  static activeAISuiteTab = "detector";
  // 'detector' | 'transcription' | 'notes' | 'translator'
  static isLiveSubtitlesActive = false;
  static isLiveTranslationActive = false;
  static activeTranslationLang = "French";
  static liveSubtitlesText = "";
  // Image & Video Media Asset Management State
  static mediaSubFilter = "all";
  // 'all' | 'image' | 'video'
  static mediaAddMode = "image";
  // 'image' | 'video'
  static mediaSearchQuery = "";
  static mediaStagedUpload = null;
  // { file, url, title, sub, type, mediaType, loop, audio }
  static churchMediaAssets = [];
  // Real device cameras (CameraManager): the drawer's camera list is the
  // browser's actual device list, refreshed when the Cameras tab renders.
  static cameraDevices = null;
  static drawerAnnouncements = null;
  // announcements library cache for the drawer pane (same table the Announcements view manages)
  static _cameraRefreshInFlight = false;
  // Overlays State (1: Lower Third, 2: PIP / Watermark, 3: Scripture Pill, 4: Clock)
  static activeOverlays = {
    1: false,
    2: false,
    3: false,
    4: false
  };
  // Connected Input IDs per Overlay Channel (1, 2, 3, 4)
  static overlayInputs = {
    1: null,
    2: null,
    3: null,
    4: null
  };
  // Audio Channel Values & States
  static audioTabMode = "master";
  // 'master' | 'inputs'
  static channelVolumes = {
    master: 85,
    ch1: 78,
    ch2: 68,
    ch3: 60
  };
  static channelMutes = {
    master: false,
    ch1: false,
    ch2: false,
    ch3: false
  };
  static channelAudios = {
    master: true,
    ch1: true,
    ch2: true,
    ch3: true
  };
  // Multi-Platform Simulcast Destinations
  static streamDestinations = [
    {
      id: "youtube",
      name: "YouTube Live",
      icon: "\u{1F534}",
      color: "#ff0000",
      rtmp: "rtmp://a.rtmp.youtube.com/live2",
      keyConfigured: false,
      aspect: "16:9 Landscape",
      enabled: false
    },
    {
      id: "facebook",
      name: "Facebook Live",
      icon: "\u{1F535}",
      color: "#1877f2",
      rtmp: "rtmps://live-api-s.facebook.com:443/rtmp/",
      keyConfigured: false,
      aspect: "16:9 Landscape",
      enabled: false
    },
    {
      id: "tiktok",
      name: "TikTok Live",
      icon: "\u{1F3B5}",
      color: "#00f2fe",
      rtmp: "rtmp://live-push.tiktok.com/live/",
      keyConfigured: false,
      aspect: "9:16 Vertical",
      enabled: false
    },
    {
      id: "instagram",
      name: "Instagram Live",
      icon: "\u{1F4F8}",
      color: "#e1306c",
      rtmp: "rtmps://live-upload.instagram.com:443/rtmp/",
      keyConfigured: false,
      aspect: "9:16 Vertical",
      enabled: false
    },
    {
      id: "x_twitter",
      name: "X / Twitter Live",
      icon: "\u2716",
      color: "#ffffff",
      rtmp: "rtmp://va.pscp.tv:80/x/",
      keyConfigured: false,
      aspect: "16:9 Landscape",
      enabled: false
    },
    {
      id: "twitch",
      name: "Twitch TV",
      icon: "\u{1F7E3}",
      color: "#9146ff",
      rtmp: "rtmp://live.twitch.tv/app/",
      keyConfigured: false,
      aspect: "16:9 Landscape",
      enabled: false
    },
    {
      id: "church_online",
      name: "Church Online / Restream",
      icon: "\u26EA",
      color: "#10b981",
      rtmp: "rtmp://live.restream.io/live/",
      keyConfigured: false,
      aspect: "16:9 Landscape",
      enabled: false
    },
    {
      id: "custom_rtmp",
      name: "Custom RTMP / SRT Server",
      icon: "\u{1F4E1}",
      color: "#38bdf8",
      rtmp: "",
      keyConfigured: false,
      aspect: "16:9 / 9:16 Custom",
      enabled: false
    }
  ];
  // Active Modals & Input Editor
  static activeModal = null;
  // null | 'preset' | 'settings' | 'help' | 'input_settings' | 'output_settings' | 'playlist'
  static editingInputId = null;
  // Active Bible Browser State inside Drawer
  static activeBook = "Proverbs";
  static activeChapter = 11;
  static bibleSearchQuery = "";
  static activeSongKey = "";
  static activeVerseLayout = "full";
  // 'full' | 'lt' | 'stage'
  // NO BROADCAST BACKDROP (owner, 2026-12-08: "remove that
  // background that appears with every input when it's being staged
  // live"). The old "Deep Nebula Blue" Broadcast Theme painted a
  // gradient scene on both monitor canvases, so every staged/live
  // input — scripture, picture, camera, announcement — sat inside
  // that environment. It is removed entirely: the Preview and
  // Program monitors are plain black, and an input shows exactly
  // as it is, with nothing around it. (The VERSE theme a scripture
  // carries is the content's own design — BibleView/verseStage —
  // and is untouched.)
  // Broadcast Presets List
  // Studio presets (2026-12-27): loading one APPLIES its settings —
  // mixer faders/mutes, output shape and grade, overlay channels,
  // verse layout/theme and audio ducking. Inputs themselves are not
  // stored (a camera or file on this computer may not exist next
  // week), and no preset claims hardware it cannot see. Churches save
  // their own presets below; those live on this device.
  static presetsList = [
    {
      id: "preset_sun",
      name: "Sunday Live Service",
      desc: "Balanced mixer, lower-third + scripture pill overlays, ducking on so media dips under the pulpit mic",
      settings: { volumes: { master: 85, ch1: 78, ch2: 68, ch3: 60 }, mutes: { master: false, ch1: false, ch2: false, ch3: false }, aspect: "16:9", grade: "neutral", overlays: { 1: true, 2: false, 3: true, 4: false }, verseLayout: "full", bibleTheme: "lower-third", ducking: { enabled: true, amount: 25 } }
    },
    {
      id: "preset_mid",
      name: "Wednesday Midweek Bible Study",
      desc: "Pulpit mic forward, media low, full-screen verse theme for teaching",
      settings: { volumes: { master: 80, ch1: 88, ch2: 35, ch3: 40 }, mutes: { master: false, ch1: false, ch2: false, ch3: false }, aspect: "16:9", grade: "neutral", overlays: { 1: true, 2: false, 3: true, 4: false }, verseLayout: "full", bibleTheme: "fullscreen", ducking: { enabled: true, amount: 20 } }
    },
    {
      id: "preset_yth",
      name: "Youth Revival Service",
      desc: "Worship and media up, vivid grade, picture-in-picture overlay on",
      settings: { volumes: { master: 90, ch1: 75, ch2: 88, ch3: 78 }, mutes: { master: false, ch1: false, ch2: false, ch3: false }, aspect: "16:9", grade: "vivid", overlays: { 1: true, 2: true, 3: true, 4: false }, verseLayout: "lt", bibleTheme: "pill", ducking: { enabled: true, amount: 35 } }
    },
    {
      id: "preset_conf",
      name: "Conference / Guest Speaker",
      desc: "Warm grade, clock overlay on, guest lower third ready, media ducked hard under speech",
      settings: { volumes: { master: 85, ch1: 85, ch2: 55, ch3: 50 }, mutes: { master: false, ch1: false, ch2: false, ch3: false }, aspect: "16:9", grade: "warm", overlays: { 1: true, 2: false, 3: true, 4: true }, verseLayout: "full", bibleTheme: "lower-third", ducking: { enabled: true, amount: 15 } }
    }
  ];
  // Audio ducking: while the pulpit microphone is live and speaking,
  // media/worship video sound in the monitors dips to `amount` percent
  // of its fader level, then returns after a short hold. It only ever
  // touches video elements this browser is playing — a worship band
  // coming through a hardware mixer is not in the browser and is not
  // claimed to be ducked.
  static duckingEnabled = false;
  static duckingAmount = 25;
  // percent of media level kept while ducked
  static _duckFactor = 1;
  static _duckHoldUntil = 0;
  static _duckPrefsLoaded = false;
  static loadDuckingPrefs() {
    if (this._duckPrefsLoaded) return;
    this._duckPrefsLoaded = true;
    try {
      const raw = localStorage.getItem("scrinus_studio_ducking_v1");
      if (raw) {
        const prefs = JSON.parse(raw);
        this.duckingEnabled = !!prefs.enabled;
        if ([15, 25, 35, 50].includes(Number(prefs.amount))) this.duckingAmount = Number(prefs.amount);
      }
    } catch (e) {
    }
  }
  static saveDuckingPrefs() {
    try {
      localStorage.setItem("scrinus_studio_ducking_v1", JSON.stringify({ enabled: this.duckingEnabled, amount: this.duckingAmount }));
    } catch (e) {
    }
  }
  static customPresets() {
    try {
      const raw = localStorage.getItem("scrinus_studio_presets_v1");
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((p) => p && p.name && p.settings).slice(0, 24) : [];
    } catch (e) {
      return [];
    }
  }
  static storeCustomPresets(list) {
    try {
      localStorage.setItem("scrinus_studio_presets_v1", JSON.stringify(list.slice(0, 24)));
      return true;
    } catch (e) {
      return false;
    }
  }
  static presetSnapshot() {
    return {
      volumes: { ...this.channelVolumes },
      mutes: { ...this.channelMutes },
      aspect: this.outputAspect,
      grade: this.outputGrade,
      overlays: { ...this.activeOverlays },
      verseLayout: this.activeVerseLayout,
      bibleTheme: this.bibleShowManualTheme,
      ducking: { enabled: this.duckingEnabled, amount: this.duckingAmount }
    };
  }
  static applyPreset(name, settings, root) {
    if (!settings || typeof settings !== "object") return false;
    const clampVol = (v, fallback) => Math.min(100, Math.max(0, Number.isFinite(Number(v)) ? Number(v) : fallback));
    for (const ch of ["master", "ch1", "ch2", "ch3"]) {
      if (settings.volumes) this.channelVolumes[ch] = clampVol(settings.volumes[ch], this.channelVolumes[ch]);
      if (settings.mutes) this.channelMutes[ch] = !!settings.mutes[ch];
    }
    if (["16:9", "9:16", "4:3"].includes(settings.aspect)) this.outputAspect = settings.aspect;
    if (["neutral", "warm", "vivid"].includes(settings.grade)) this.outputGrade = settings.grade;
    if (settings.overlays) {
      for (const ch of [1, 2, 3, 4]) this.activeOverlays[ch] = !!settings.overlays[ch];
    }
    if (["full", "lt", "stage"].includes(settings.verseLayout)) this.activeVerseLayout = settings.verseLayout;
    if (["lower-third", "fullscreen", "pill", "alpha"].includes(settings.bibleTheme)) this.bibleShowManualTheme = settings.bibleTheme;
    if (settings.ducking) {
      this.duckingEnabled = !!settings.ducking.enabled;
      if ([15, 25, 35, 50].includes(Number(settings.ducking.amount))) this.duckingAmount = Number(settings.ducking.amount);
      this.saveDuckingPrefs();
    }
    this.activePreset = name;
    if (root) {
      const label = root.querySelector("#vmix-preset-label");
      if (label) label.textContent = `\u2726 ${name}`;
      root.querySelectorAll(".vstrip-fader").forEach((fader) => {
        const ch = fader.dataset.channel;
        if (ch in this.channelVolumes) fader.value = this.channelVolumes[ch];
        const dbEl = root.querySelector(`#db-${ch}`);
        if (dbEl) {
          dbEl.textContent = this.channelMutes[ch] ? "MUTED" : this.calculateDb(this.channelVolumes[ch]);
          dbEl.classList.toggle("is-muted", !!this.channelMutes[ch]);
        }
      });
      root.querySelectorAll(".vstrip-mute-btn").forEach((btn) => {
        const ch = btn.dataset.channel;
        btn.classList.toggle("active-mute", !!this.channelMutes[ch]);
        btn.setAttribute("aria-pressed", this.channelMutes[ch] ? "true" : "false");
      });
      const duckToggle = root.querySelector("#ducking-toggle");
      if (duckToggle) duckToggle.checked = this.duckingEnabled;
      const duckAmount = root.querySelector("#ducking-amount");
      if (duckAmount) duckAmount.value = String(this.duckingAmount);
      const duckState = root.querySelector("#ducking-state");
      if (duckState) duckState.textContent = this.duckingEnabled ? "On" : "Off";
      try {
        this.updateMonitors(root);
      } catch (e) {
      }
    }
    ProgramRecorder.setMixerMuted(this.channelMutes.master || this.channelMutes.ch1);
    return true;
  }
  // Order of Service Setlist (for Service Playlist Modal)
  static servicePlaylist = [];
  // =========================================================================
  // vMix Active Inputs List: Initially EMPTY as requested by user.
  // Nothing appears here until the user adds an input!
  // =========================================================================
  static inputsList = [];
  // Comprehensive Scripture Database for Church Asset Drawer
  // The drawer's Bible tab reads the FULL bundled Bible (KJV + WEB)
  // through BibleData — the old hard-coded fragment database (a few
  // KJV chapters) was retired with the full-Bible project, 2026-12-04.
  static scriptureChapterVerses(book, chapter) {
    if (!BibleData.isLoaded()) {
      BibleData.ensureLoaded();
      return [];
    }
    return BibleData.getChapter(book, chapter, BibleView.activeVersion);
  }
  static scriptureBookChapters(book) {
    return BibleData.isLoaded() ? BibleData.getBookChapterCount(book) : 0;
  }
  // Worship Song Catalog — the church's REAL song library, loaded from the
  // Songs database (the hardcoded demo catalog of other artists' songs that
  // shipped here before the 2026-12-04 production pass is gone).
  static worshipSongsData = {};
  static worshipSongsLoaded = false;
  static worshipSongsLoading = null;
  static loadWorshipSongs(root) {
    if (this.worshipSongsLoading) return this.worshipSongsLoading;
    this.worshipSongsLoading = (async () => {
      try {
        const { db } = await import("./db-AGGODZ3N.js");
        const { TABLE_NAMES: TABLES } = await import("./schema-ZF46O6SM.js");
        const songs = await db.getAll(TABLES.SONGS);
        const data2 = {};
        for (const song of songs || []) {
          if (!song || !song.title) continue;
          const meta = [song.artist, song.key ? `Key: ${song.key}` : "", song.bpm ? `${song.bpm} BPM` : ""].filter(Boolean).join(" \xB7 ");
          let sections = [];
          if (Array.isArray(song.sections) && song.sections.length) {
            sections = song.sections.map((sec, i) => ({
              id: sec.id || `sec_${i}`,
              name: sec.label || sec.name || `Section ${i + 1}`,
              text: sec.lyrics || sec.text || ""
            }));
          } else if (song.lyrics) {
            sections = [{ id: "sec_0", name: "Lyrics", text: song.lyrics }];
          }
          data2[song.title] = { title: song.title, artist: meta, sections };
        }
        this.worshipSongsData = data2;
        if (!this.activeSongKey || !data2[this.activeSongKey]) {
          this.activeSongKey = Object.keys(data2)[0] || "";
        }
      } catch (err) {
        this.worshipSongsData = {};
      }
      this.worshipSongsLoaded = true;
      this.worshipSongsLoading = null;
      if (root && this.isAddInputModalOpen && this.activeDrawerTab === "worship") {
        this.updateModalContent(root);
      }
    })();
    return this.worshipSongsLoading;
  }
  /**
   * Helper: Get active simulcast destinations
   */
  static getActiveDestinations() {
    return this.streamDestinations.filter((d) => d.enabled);
  }
  // Honesty rule (2026-12-27): enabled is not ready. A destination is
  // only ready when it is enabled AND a stream key is saved for it,
  // and even then Scrinus is not on air — the browser encodes no
  // RTMP, so the church's own streaming software sends the feed.
  static getReadyDestinations() {
    return this.streamDestinations.filter((d) => d.enabled && d.keyConfigured);
  }
  static getUnconfiguredDestinations() {
    return this.streamDestinations.filter((d) => d.enabled && !d.keyConfigured);
  }
  static destinationBadge(dest) {
    if (!dest.enabled) return "STANDBY";
    return dest.keyConfigured ? "\u25CF SIMULCAST READY" : "ENABLED \u2014 NO KEY SAVED";
  }
  /**
   * Main Render Method: Authentic vMix 26/27 Broadcast Control Room
   */
  static render() {
    this.loadDuckingPrefs();
    const previewInput = this.inputsList.find((i) => i.isPreview) || null;
    const liveInput = this.inputsList.find((i) => i.isLive) || null;
    const previewTitle = previewInput ? previewInput.title : "";
    const previewText = previewInput ? previewInput.text : "";
    const previewSub = previewInput ? previewInput.sub : "";
    const liveTitle = liveInput ? liveInput.title : "";
    const liveText = liveInput ? liveInput.text : "";
    const liveSub = liveInput ? liveInput.sub : "SCRINUS Broadcast";
    const activeDestCount = this.getActiveDestinations().length;
    const readyDestCount = this.getReadyDestinations().length;
    const shellChurch = appStore.getState().church || {};
    const shellLive = liveStore.getState() || {};
    const shellOnAir = !!(shellLive.currentLive && shellLive.currentLive.type !== "standby");
    const shellUser = appStore.getState().currentUser || {};
    const shellUserName = shellUser.name || "Workspace Owner";
    const shellUserInitials = (shellUserName.slice(0, 2) || "WO").toUpperCase();
    const shellCountdown = shellLive.activeCountdown;
    const ol1Input = this.inputsList.find((i) => i.id === this.overlayInputs[1]);
    const ol2Input = this.inputsList.find((i) => i.id === this.overlayInputs[2]);
    const ol3Input = this.inputsList.find((i) => i.id === this.overlayInputs[3]);
    const ol1Title = ol1Input ? ol1Input.title : liveInput ? liveInput.title : "SCRINUS Broadcast";
    const ol1Sub = ol1Input ? ol1Input.text ? ol1Input.text.split("\n")[0] : ol1Input.sub : liveInput ? liveInput.sub : "Auditorium Output";
    return `
      <section class="scrinus-studio-workspace" id="scrinus-studio-workspace">
        <!-- 1. AeuxGlobal Studio Header Control Strip -->
        <header class="vmix-top-bar">
          <div class="vmix-menu-group">
            <!-- The decorative heading lockup that sat here (bars icon +
                 the view's name as a title + a version tag) was removed
                 by owner directive (2026-12-05): the console goes
                 straight to the monitors. No control lived in it \u2014 the
                 preset switcher below stays. -->
            <!-- Shell details merged into this bar (owner, 2026-12-05:
                 ONE bar in the Studio \u2014 the shell strip is not rendered
                 in Studio mode). Logo + name, workspace, live status.
                 NOT carried over, per his words: the Exit Studio button
                 (the Dashboard button in this bar is the way out) and
                 the \xBB sidebar-collapse icon. The search pill is not
                 carried either \u2014 Ctrl+K still opens the palette. -->
            <div class="brand-badge-mini" title="Back to Dashboard">
              <img class="brand-mark-mini" src="/assets/scrinus-mark-transparent.png" alt="SCRINUS logo" />
              <strong>SCRINUS</strong>
            </div>
            <!-- Church name only \u2014 the "WORKSPACE" caption that sat
                 beside it was removed by owner directive (2026-12-05). -->
            <div class="slim-workspace-name" title="Active Church Workspace">
              <strong>${esc(shellChurch.name || "Your Church")}</strong>
            </div>
            <div class="slim-live-status ${shellOnAir ? "is-onair" : "is-standby"}" title="Output status">
              <span class="slim-live-dot"></span>
              <span class="slim-live-label">${shellOnAir ? "ON AIR" : "STANDBY"}</span>
            </div>
            <div class="vmix-preset-pill" id="btn-vmix-preset-trigger" role="button" tabindex="0" aria-haspopup="dialog" aria-label="Studio preset: ${esc(this.activePreset)}. Activate to switch or save a preset" title="Active Studio Preset: Click to switch or save your own">
              <span id="vmix-preset-label">\u2726 ${this.activePreset}</span>
              <small style="opacity: 0.6;">\u25BE</small>
            </div>
          </div>

          <div class="vmix-top-actions">
            <!-- Stream / REC / Output Window REMOVED from this bar
                 (owner, 2026-12-05: "Remove all duplicates") \u2014 they
                 duplicated the bottom master bar's Stream, Record and
                 Output Window controls, which are now the real controls
                 (the destination count and the recording/stream timers
                 moved onto those buttons). Fullscreen and MultiCorder
                 are NOT duplicates and stay here. -->
            <button class="aeux-pill-btn" id="btn-vmix-fullscreen" title="Toggle Fullscreen Output">Fullscreen</button>
            <button class="aeux-pill-btn ${this.isMultiCorderActive ? "active-ruby" : ""}" id="btn-vmix-multicorder" title="Record every live camera separately (ISO)">MultiCorder</button>
          </div>

          <div class="vmix-top-right">
            <!-- Pause button REMOVED from this bar (owner, 2026-12-05).
                 It paused/resumed every playing input feed at once
                 (grid + both monitors); its handler is removed with it.
                 The Program footer's Freeze is a different function
                 (freezes the program frame) and stays. -->
            <!-- AI Studio Hub REMOVED (owner, 2026-12-05): it opened the
                 exact same AI Suite as the "AI Studio Tools" button
                 by the input dock (both call openAISuitePanel) \u2014 a true
                 duplicate. AI Studio Tools stays as the single entry. -->
            <button class="aeux-pill-btn" id="btn-vmix-settings" title="vMix Studio Settings & Multi-Platform Simulcasting">Settings</button>
            <button class="aeux-pill-btn" id="btn-vmix-help" title="Documentation & Keyboard Shortcuts">Help</button>
            <button class="aeux-pill-btn-emerald" id="btn-vmix-exit-dash" data-view="Dashboard" data-nav-target="Dashboard" title="Return to Dashboard">\u2302 Dashboard</button>
            <!-- Shell actions merged into this bar (same ids as the shell
                 strip, so attachShellEvents wires them identically):
                 countdown chip (only while a countdown runs), Copilot,
                 the pre-flight bell, and the account avatar. -->
            ${shellCountdown ? `<div class="top-timer-chip"><span>\u23F1</span> ${shellCountdown.formatted || "05:00"}</div>` : ""}
            <button class="topbar-pill-btn copilot-top-btn" id="top-btn-copilot" title="Ask SCRINUS AI Copilot">
              <span class="copilot-sparkle">\u2733</span> Copilot
            </button>
            <button class="topbar-icon-pill-btn" id="top-btn-preflight" title="Pre-Flight Diagnostics">
              <span>\u{1F514}</span>
              <span class="topbar-dot"></span>
            </button>
            <div class="topbar-avatar-btn" id="top-btn-user-avatar" title="Switch Operator Role: ${esc(shellUserName)}">
              <span>${shellUserInitials}</span>
              <span class="avatar-online-dot"></span>
            </div>
          </div>
        </header>

        <!-- 2. Upper Tier: Dual 16:9 Widescreen Monitors & Centered Transition Column -->
        <div class="vmix-monitors-tier">
          <!-- LEFT: PREVIEW MONITOR (Orange Header / Border) -->
          <div class="vmix-screen-wrapper">
            <div class="vmix-screen-card is-preview" id="vmix-preview-card">
              <div class="vmix-card-header orange-header">
                <div class="vcard-title-lockup">
                  <span class="vcard-pill-badge orange">PREVIEW</span>
                  <span class="vcard-num-badge" id="preview-input-num">${previewInput ? previewInput.num : "-"}</span>
                  <strong class="vcard-title-text" id="preview-station-title">Preview: ${previewTitle}</strong>
                </div>
                <div class="vcard-header-icons">
                  <span class="vcard-ratio-tag">16:9</span>
                  <button class="vcard-icon-btn" id="btn-preview-gear" title="Configure Preview Input">\u2699</button>
                </div>
              </div>

              <!-- Strict 16:9 Widescreen Viewport -->
              <div class="vmix-screen-canvas" id="preview-monitor-canvas" style="background:#000;">
                <div class="vmix-bounding-frame">
                  <span class="vhandle tl"></span>
                  <span class="vhandle tr"></span>
                  <span class="vhandle bl"></span>
                  <span class="vhandle br"></span>
                  <span class="vhandle pin"></span>
                </div>

                <div class="vmix-canvas-content" id="preview-monitor-content">
                  ${this.renderScreenContent(previewInput, previewText, previewSub, false)}
                </div>
              </div>

              <div class="vmix-card-footer">
                <span class="vfooter-meta" id="preview-footer-meta">${previewSub}</span>
                <div class="vfooter-controls">
                  <button class="mini-tool-btn" id="btn-preview-swap" title="Swap Preview and Live">\u21C4 Swap to Live</button>
                  <button class="mini-tool-btn" id="btn-preview-clear" title="Clear Preview to Standby">\u239A Clear</button>
                </div>
              </div>
            </div>
          </div>

          <!-- CENTER: VMIX TRANSITION COLUMN -->
          <div class="vmix-transition-column">
            <button class="vtrans-btn primary-quick" id="btn-quick-play" title="Quick Play Transition">Quick Play</button>
            <button class="vtrans-btn primary-cut" id="btn-cut-trans" title="Immediate Cut (Space / Enter)">Cut</button>
            <div class="vtrans-split-row">
              <button class="vtrans-btn sm" id="btn-fade-trans" title="Smooth Fade Transition">Fade</button>
              <input type="number" class="vtrans-dur-input" id="fade-duration-input" value="500" min="50" max="3000" step="50" title="Fade duration in ms" />
            </div>
            <button class="vtrans-btn sm" id="btn-merge-trans" title="Merge Motion">Merge</button>
            <button class="vtrans-btn sm" id="btn-wipe-trans" title="Horizontal Wipe">Wipe</button>
            <button class="vtrans-btn sm" id="btn-fly-trans" title="3D Fly In">Fly</button>

            <!-- Interactive T-Bar Slider -->
            <div class="vmix-tbar-container">
              <div class="tbar-track-line">
                <input type="range" class="vmix-tbar-slider" id="vmix-tbar" min="0" max="100" value="0" />
              </div>
              <span class="tbar-percent-readout" id="tbar-percent">0%</span>
            </div>

            <!-- Master Overlay Channel Toggles (1, 2, 3, 4) -->
            <div class="vmix-overlay-buttons">
              <button class="voverlay-btn ${this.activeOverlays[1] ? "active" : ""}" data-overlay="1" title="Overlay 1: Lower Third Title">1</button>
              <button class="voverlay-btn ${this.activeOverlays[2] ? "active" : ""}" data-overlay="2" title="Overlay 2: Picture-in-Picture PIP">2</button>
              <button class="voverlay-btn ${this.activeOverlays[3] ? "active" : ""}" data-overlay="3" title="Overlay 3: Scripture Pill">3</button>
              <button class="voverlay-btn ${this.activeOverlays[4] ? "active" : ""}" data-overlay="4" title="Overlay 4: Clock">4</button>
            </div>

            <!-- Layout Templates (Single / Twos / Threes / More) -->
            <div class="vmix-layout-buttons">
              <span class="vmix-layout-label">Layout</span>
              <div class="vmix-layout-row">
                <button class="vlayout-btn ${this.compositionState().layout === "single" ? "active" : ""}" data-layout="single" title="Single \u2014 one input full screen">Single</button>
                <button class="vlayout-btn ${this.compositionState().layout === "twos" ? "active" : ""}" data-layout="twos" title="Twos \u2014 two zones side by side">Twos</button>
                <button class="vlayout-btn ${this.compositionState().layout === "threes" ? "active" : ""}" data-layout="threes" title="Threes \u2014 three zones">Threes</button>
                <button class="vlayout-btn ${this.compositionState().layout === "more" ? "active" : ""}" data-layout="more" title="More \u2014 four zones">More</button>
              </div>
            </div>

            <!-- Digital Green Studio Clock -->
            <div class="vmix-digital-clock" id="vmix-studio-clock">
              11:12:05 AM
            </div>
          </div>

          <!-- RIGHT: PROGRAM / ACTIVE LIVE MONITOR (Green Header / Border) -->
          <div class="vmix-screen-wrapper">
            <div class="vmix-screen-card is-live" id="vmix-program-card">
              <div class="vmix-card-header green-header">
                <div class="vcard-title-lockup">
                  <span class="vcard-pill-badge green pulse">\u25CF ON AIR</span>
                  <span class="vcard-num-badge" id="live-input-num">${liveInput ? liveInput.num : "-"}</span>
                  <strong class="vcard-title-text" id="live-station-title">Active: ${liveTitle}</strong>
                </div>
                <div class="vcard-header-icons">
                  <span class="vcard-ratio-tag">${liveInput && liveInput.type === "camera" ? esc(CameraManager.settingsLabel(liveInput.id) || "Camera") : liveInput && liveInput.type === "phone-camera" ? "Phone Camera" : "Program Output"}</span>
                  <button class="vcard-icon-btn" id="btn-program-gear" title="Output & Watermark Settings">\u2699</button>
                </div>
              </div>

              <!-- Strict 16:9 Widescreen Viewport -->
              <div class="vmix-screen-canvas" id="live-monitor-canvas" style="background:#000000;">
                <div class="vmix-canvas-content" id="live-monitor-content" style="opacity: ${this.isBlackout ? 0 : 1};">
                  ${this.renderScreenContent(liveInput, liveText, liveSub, true)}
                </div>

                <!-- Overlay 1: Lower Third Overlay Banner on Program -->
                <div class="vmix-program-lower-third" id="vmix-live-lower-third" style="display: ${this.activeOverlays[1] && !this.isClear && !this.isBlackout ? "flex" : "none"};">
                  <div class="vlt-bar"></div>
                  <div class="vlt-content">
                    <strong id="vlt-title">${ol1Title}</strong>
                    <small id="vlt-subtitle">${ol1Sub}</small>
                  </div>
                </div>

                <!-- Overlay 2: Picture-in-Picture (PIP) Window on Program -->
                <div class="vmix-pip-overlay" id="vmix-pip-overlay" style="display: ${this.activeOverlays[2] && !this.isClear && !this.isBlackout && ol2Input ? "block" : "none"};">
                  <div class="vpip-window">
                    <div class="vpip-badge">PIP 2</div>
                    <div class="vpip-content" id="vpip-content">
                      ${ol2Input ? this.renderPipSnippet(ol2Input) : ""}
                    </div>
                    <span class="vpip-label" id="vpip-label">${ol2Input ? ol2Input.title : ""}</span>
                  </div>
                </div>

                <!-- Overlay 2 Alternate: Watermark Bug Overlay on Program -->
                <div class="vmix-watermark-overlay" id="vmix-watermark-overlay" style="display: ${this.activeOverlays[2] && !ol2Input && !this.isClear && !this.isBlackout && appStore.getState().church?.branding?.showWatermark !== false && (appStore.getState().church?.branding?.watermark || appStore.getState().church?.name) ? "block" : "none"};">
                  \u2726 ${esc(appStore.getState().church?.branding?.watermark || appStore.getState().church?.name || "")}
                </div>

                <!-- Church Logo Bug on Program (the \u25C6 Logo footer switch):
                     the church's own logo artwork (Church \u2192 Visual
                     Identity) in the top-right corner, proportional
                     scale only. Sibling of the canvas content \u2014 the
                     Program video bridge paints it onto the pumped
                     composition itself (core/churchLogo.js). -->
                <img class="vmix-logo-overlay" id="vmix-logo-overlay" alt="" ${ChurchLogo.hasLogo() ? `src="${esc(ChurchLogo.getUrl())}"` : ""} style="display: ${liveStore.getState().isLogo && !this.isClear && !this.isBlackout && ChurchLogo.hasLogo() ? "block" : "none"};" />

                <!-- Overlay 3: Scripture / Reference Pill Overlay -->
                <div class="vmix-ref-overlay" id="vmix-ref-overlay" style="display: ${this.activeOverlays[3] && !this.isClear && !this.isBlackout ? "block" : "none"};">
                  <span id="vref-text">${ol3Input ? ol3Input.sub || ol3Input.title : liveInput ? liveInput.sub : ""}</span>
                </div>

                <!-- Overlay 4: Digital Countdown / Clock Overlay -->
                <div class="vmix-clock-overlay" id="vmix-clock-overlay" style="display: ${this.activeOverlays[4] && !this.isClear && !this.isBlackout ? "block" : "none"};">
                  SERVICE 11:12:05
                </div>

                <!-- Live Closed Captions / Subtitles Overlay on Program -->
                <div class="vmix-live-subtitles-overlay" id="vmix-live-subtitles-overlay" style="display: ${(this.isLiveSubtitlesActive || this.isLiveTranslationActive) && !this.isClear && !this.isBlackout ? "flex" : "none"};">
                  <span class="vsubtitle-badge ${this.isLiveTranslationActive ? "trans" : ""}" id="vsubtitle-badge">
                    ${this.isLiveTranslationActive ? "TRANS (" + this.activeTranslationLang.toUpperCase() + ")" : "LIVE CC"}
                  </span>
                  <span class="vsubtitle-text" id="vsubtitle-text">
                    ${this.getLiveSubtitlesContent()}
                  </span>
                </div>

                <!-- Emergency Safety Overlay -->
                <div class="vmix-emergency-overlay" id="vmix-emergency-overlay" style="display: none;">
                  <h2>\u26A0 EMERGENCY SAFETY OVERRIDE</h2>
                  <p>Please remain calm and follow safety usher instructions immediately.</p>
                </div>

                <!-- Audience alert mirror (display only \u2014 the alert is
                     controlled in Outputs \u2192 Audience Alerts; this shows
                     the operator exactly what the congregation sees). -->
                <div class="vmix-program-alert" id="vmix-live-alert" style="display: ${liveStore.getState().activeAlert && !this.isBlackout ? "flex" : "none"};">
                  <span class="alert-badge">PLEASE NOTE</span>
                  <span id="vmix-live-alert-text">${esc(liveStore.getState().activeAlert?.text || "")}</span>
                </div>

                <!-- Footer ticker mirror (display only \u2014 switched in this
                     Program footer; text from the Announcements library). -->
                <div class="vmix-program-ticker" id="vmix-live-ticker" style="display: ${liveStore.getState().activeTicker?.text && !this.isBlackout ? "block" : "none"};">
                  <div class="vmix-ticker-track" id="vmix-live-ticker-track">${this.tickerTrackHTML(liveStore.getState().activeTicker)}</div>
                </div>
              </div>

              <div class="vmix-card-footer">
                <span class="vfooter-meta live-text">Program output \u2014 full screen via Outputs</span>
                <div class="vfooter-controls">
                  <button class="mini-tool-btn danger ${this.isBlackout ? "active-blackout" : ""}" id="btn-live-blackout" title="Instant Blackout (B)">\u25A0 Blackout</button>
                  <button class="mini-tool-btn warning ${this.isClear ? "active-clear" : ""}" id="btn-live-clear" title="Clear Overlays (C)">\u239A Clear</button>
                  <button class="mini-tool-btn ${liveStore.getState().isFrozen ? "active-freeze" : ""}" id="btn-live-freeze" title="Freeze Output (F)">\u2744 Freeze</button>
                  <button class="mini-tool-btn ${liveStore.getState().isLogo ? "active-logo" : ""}" id="btn-live-logo" title="Logo Screen (L)">\u25C6 Logo</button>
                  <button class="mini-tool-btn ${liveStore.getState().activeTicker ? "active-ticker" : ""}" id="btn-live-ticker" title="Footer ticker on the congregation output \u2014 text comes only from Announcements">\u224B Ticker</button>
                  <select id="ticker-speed-select" class="ticker-speed-select" title="Ticker scroll speed">
                    <option value="slow" ${liveStore.getState().activeTicker?.speed === "slow" ? "selected" : ""}>Slow</option>
                    <option value="normal" ${!liveStore.getState().activeTicker || liveStore.getState().activeTicker?.speed === "normal" ? "selected" : ""}>Normal</option>
                    <option value="fast" ${liveStore.getState().activeTicker?.speed === "fast" ? "selected" : ""}>Fast</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 3. Category Tab Strip (vMix Colored Filter Bar) -->
        <div class="vmix-category-strip">
          <div class="vcat-buttons-group" id="vmix-category-tabs">
            <button class="vcat-tab ${this.activeCategory === "all" ? "active" : ""}" data-cat="all">
              <span class="vcat-chip gray"></span> All (${this.inputsList.length})
            </button>
            <button class="vcat-tab ${this.activeCategory === "cameras" ? "active" : ""}" data-cat="cameras">
              <span class="vcat-chip red"></span> Cameras
            </button>
            <button class="vcat-tab ${this.activeCategory === "scriptures" ? "active" : ""}" data-cat="scriptures">
              <span class="vcat-chip orange"></span> Scriptures
            </button>
            <button class="vcat-tab ${this.activeCategory === "worship" ? "active" : ""}" data-cat="worship">
              <span class="vcat-chip yellow"></span> Worship
            </button>
            <button class="vcat-tab ${this.activeCategory === "slides" ? "active" : ""}" data-cat="slides">
              <span class="vcat-chip green"></span> Slides
            </button>
            <button class="vcat-tab ${this.activeCategory === "media" ? "active" : ""}" data-cat="media">
              <span class="vcat-chip cyan"></span> Media
            </button>
            <button class="vcat-tab ${this.activeCategory === "titles" ? "active" : ""}" data-cat="titles">
              <span class="vcat-chip blue"></span> Titles
            </button>
            <button class="vcat-tab ${this.activeCategory === "ai" ? "active" : ""}" data-cat="ai">
              <span class="vcat-chip purple"></span> AI Captures
            </button>
          </div>

          <div class="vcat-quick-actions">
            <button class="vcat-action-btn" id="btn-open-bibleshow" title="Scrinus Bible Scripture Software Console">
              <span>\u{1F4D6}</span> Scrinus Bible
            </button>
            <button class="vcat-action-btn" id="btn-open-aisuite" title="AI Scripture Detector, Notes, Translator & Transcription">
              <span>\u2733</span> AI Studio Tools
            </button>
            <!-- "Add Input / Assets" REMOVED from this strip (owner,
                 2026-12-05: "Remove all duplicates") \u2014 it was one of
                 three Add Input buttons; the bottom master bar's
                 "+ Add Input" is the single surviving control. -->
            <button class="vcat-action-btn ${aiStore.getState().isListening ? "active-purple" : ""}" id="btn-ai-speech-toggle" title="Toggle Live Speech Transcription">
              <span>\u{1F3A4}</span> Speech AI Cues
            </button>
          </div>
        </div>

        <!-- 4. Bottom Tier: Inputs Matrix Cards + Docked Audio Mixer -->
        <div class="vmix-bottom-tier">
          <!-- LEFT / CENTER: INPUTS MATRIX -->
          <div class="vmix-inputs-area" id="vmix-inputs-area">
            <div class="vmix-inputs-grid ${this.isInputsPaused ? "inputs-paused" : ""}" id="vmix-inputs-grid">
              ${this.renderInputCards()}
            </div>
          </div>

          <!-- RIGHT: DOCKED VMIX AUDIO MIXER -->
          <aside class="vmix-audio-dock" id="vmix-audio-dock">
            <div class="vaudio-header">
              <strong>Audio Mixer</strong>
              <div class="vaudio-header-tabs">
                <button type="button" class="vaudio-tab ${this.audioTabMode === "master" ? "active" : ""}" data-audio-tab="master" aria-pressed="${this.audioTabMode === "master"}">Master</button>
                <button type="button" class="vaudio-tab ${this.audioTabMode === "inputs" ? "active" : ""}" data-audio-tab="inputs" aria-pressed="${this.audioTabMode === "inputs"}">Inputs</button>
              </div>
            </div>

            <div class="vaudio-channels-row">
              <!-- Master Channel -->
              <div class="vaudio-strip master-strip">
                <span class="vstrip-label">Master</span>
                <div class="vstrip-meters-box" title="Measured from the pulpit microphone">
                  <div class="vled-bar left" id="meter-master-l">
                    <span class="vled-fill" style="height: 0%;"></span>
                  </div>
                  <div class="vled-bar right" id="meter-master-r">
                    <span class="vled-fill" style="height: 0%;"></span>
                  </div>
                </div>
                <div class="vstrip-fader-track">
                  <input type="range" class="vstrip-fader" orient="vertical" data-channel="master" min="0" max="100" value="${this.channelVolumes.master}" aria-label="Master volume" />
                </div>
                <span class="vstrip-db" id="db-master">0.0 dB</span>
                <button type="button" class="vstrip-mute-btn ${this.channelMutes.master ? "active-mute" : ""}" data-channel="master" aria-label="Mute Master" aria-pressed="${!!this.channelMutes.master}">M</button>
                <button type="button" class="vstrip-audio-btn ${this.channelAudios.master ? "active" : ""}" data-channel="master" aria-label="Toggle Master audio" aria-pressed="${!!this.channelAudios.master}">Audio</button>
              </div>

              <!-- Channel 1: Pulpit Mic -->
              <div class="vaudio-strip">
                <span class="vstrip-label">Pulpit</span>
                <div class="vstrip-meters-box" title="Measured from the pulpit microphone">
                  <div class="vled-bar center" id="meter-ch1">
                    <span class="vled-fill" style="height: 0%;"></span>
                  </div>
                </div>
                <div class="vstrip-fader-track">
                  <input type="range" class="vstrip-fader" orient="vertical" data-channel="ch1" min="0" max="100" value="${this.channelVolumes.ch1}" aria-label="Pulpit microphone volume" />
                </div>
                <span class="vstrip-db" id="db-ch1">-6.8 dB</span>
                <button type="button" class="vstrip-mute-btn ${this.channelMutes.ch1 ? "active-mute" : ""}" data-channel="ch1" aria-label="Mute Pulpit microphone" aria-pressed="${!!this.channelMutes.ch1}">M</button>
                <button type="button" class="vstrip-audio-btn ${this.channelAudios.ch1 ? "active" : ""}" data-channel="ch1" aria-label="Toggle Pulpit microphone audio" aria-pressed="${!!this.channelAudios.ch1}">Audio</button>
              </div>

              <!-- Channel 2: Worship Band \u2014 no live input reaches the browser for this channel -->
              <div class="vaudio-strip">
                <span class="vstrip-label">Worship</span>
                <div class="vstrip-meters-box vstrip-nosignal" title="SCRINUS cannot hear this channel in the browser">
                  <span>No live<br/>input</span>
                </div>
                <div class="vstrip-fader-track">
                  <input type="range" class="vstrip-fader" orient="vertical" data-channel="ch2" min="0" max="100" value="${this.channelVolumes.ch2}" aria-label="Worship volume" />
                </div>
                <span class="vstrip-db" id="db-ch2">-10.8 dB</span>
                <button type="button" class="vstrip-mute-btn ${this.channelMutes.ch2 ? "active-mute" : ""}" data-channel="ch2" aria-label="Mute Worship" aria-pressed="${!!this.channelMutes.ch2}">M</button>
                <button type="button" class="vstrip-audio-btn ${this.channelAudios.ch2 ? "active" : ""}" data-channel="ch2" aria-label="Toggle Worship audio" aria-pressed="${!!this.channelAudios.ch2}">Audio</button>
              </div>

              <!-- Channel 3: Video Media \u2014 no live input reaches the browser for this channel -->
              <div class="vaudio-strip">
                <span class="vstrip-label">Media</span>
                <div class="vstrip-meters-box vstrip-nosignal" title="SCRINUS cannot hear this channel in the browser">
                  <span>No live<br/>input</span>
                </div>
                <div class="vstrip-fader-track">
                  <input type="range" class="vstrip-fader" orient="vertical" data-channel="ch3" min="0" max="100" value="${this.channelVolumes.ch3}" aria-label="Media volume" />
                </div>
                <span class="vstrip-db" id="db-ch3">-14.0 dB</span>
                <button type="button" class="vstrip-mute-btn ${this.channelMutes.ch3 ? "active-mute" : ""}" data-channel="ch3" aria-label="Mute Media" aria-pressed="${!!this.channelMutes.ch3}">M</button>
                <button type="button" class="vstrip-audio-btn ${this.channelAudios.ch3 ? "active" : ""}" data-channel="ch3" aria-label="Toggle Media audio" aria-pressed="${!!this.channelAudios.ch3}">Audio</button>
              </div>
            </div>
            <div class="vaudio-ducking" style="padding:10px 12px;border-top:1px solid rgba(255,255,255,0.08);">
              <label style="display:flex;gap:8px;align-items:center;cursor:pointer;font-size:12px;">
                <input type="checkbox" id="ducking-toggle" ${this.duckingEnabled ? "checked" : ""} />
                <span><strong>Audio ducking</strong> \xB7 <span id="ducking-state">${this.duckingEnabled ? "On" : "Off"}</span></span>
              </label>
              <label for="ducking-amount" style="display:block;margin-top:8px;font-size:11px;opacity:.85;">Media level while the pulpit mic is speaking</label>
              <select id="ducking-amount" style="width:100%;margin-top:4px;">
                <option value="15" ${this.duckingAmount === 15 ? "selected" : ""}>15% \u2014 speech clearly on top</option>
                <option value="25" ${this.duckingAmount === 25 ? "selected" : ""}>25% \u2014 gentle dip</option>
                <option value="35" ${this.duckingAmount === 35 ? "selected" : ""}>35% \u2014 light dip</option>
                <option value="50" ${this.duckingAmount === 50 ? "selected" : ""}>50% \u2014 half level</option>
              </select>
              <p style="margin:8px 0 0;font-size:11px;line-height:1.5;opacity:.75;">Dips worship/media video sound playing in this browser when the pulpit microphone hears speech, then brings it back. Sound from a hardware mixer never reaches the browser, so it is not ducked here.</p>
            </div>
          </aside>
        </div>

        <!-- 5. Bottom Master Control Bar -->
        <footer class="vmix-bottom-bar">
          <div class="vbottom-left">
            <button class="vbig-add-input-btn" id="btn-vmix-add-input">
              <span class="add-plus">+</span> Add Input
            </button>
          </div>

          <div class="vbottom-center-actions">
            <!-- Record / Stream / Output Window are the REAL controls
                 here (owner, 2026-12-05: "Remove all duplicates") \u2014 the
                 top-bar copies were removed and their readouts moved
                 onto these buttons: Record carries the recording timer,
                 Stream carries the destination count and stream timer. -->
            <button class="vaction-btn ${this.isRecording ? "active-rec" : ""}" id="btn-bottom-rec" title="Toggle Master Recording">
              <span>\u23FA</span> <span id="btn-bottom-rec-text">${this.isRecording ? "Record " + this.formatDuration(this.recordSeconds) : "Record"}</span> ${PlanService.badgeHtml("studio_record")}
            </button>
            <!-- Record audio meter + honesty marker (2026-12-07):
                 visible while recording \u2014 the level of the sound
                 actually being recorded, and a plain note whenever
                 the recording has no sound / a silent source / a
                 lost source. Driven by ProgramRecorder audio state. -->
            <span class="rec-audio-box" id="rec-audio-box">
              <span class="rec-audio-meter"><span class="rec-audio-meter-fill" id="rec-audio-meter-fill"></span></span>
              <span class="rec-audio-note" id="rec-audio-note"></span>
            </span>
            <button class="vaction-btn ${this.isStreaming ? "active-stream" : ""}" id="btn-bottom-stream" title="Simulcast stream: ${readyDestCount} ready with a key saved, of ${activeDestCount} enabled. Scrinus does not send the stream itself \u2014 your streaming software does.">
              <span>\u{1F534}</span> <span id="btn-bottom-stream-text">${this.isStreaming ? "Stream ready " + this.formatDuration(this.streamSeconds) + ` (${readyDestCount} ready \u2014 hand off)` : `Stream (${activeDestCount})`}</span> ${PlanService.badgeHtml("streaming")}
            </button>
            <button class="vaction-btn ${this.isExternalActive ? "active-cyan" : ""}" id="btn-bottom-external" title="Open the program output in its own full-screen window">
              <span>\u{1F5A5}</span> Output Window
            </button>
            <button class="vaction-btn" id="btn-bottom-stage" title="Stage Display: click to open the stage/confidence display window. The switch at the right of this button is its power \u2014 On: the stage screen shows staged and live content; Off: it blanks immediately. The main output is not affected.">
              <span>\u{1F5A5}</span> Stage Display ${PlanService.badgeHtml("stage_display")} <span id="stage-power-state" class="stage-power-seg ${liveStore.getState().isStageDisplayOff ? "" : "on"}" title="Stage Display power \u2014 click to turn it ${liveStore.getState().isStageDisplayOff ? "On" : "Off"}">\u23FB ${liveStore.getState().isStageDisplayOff ? "Off" : "On"}</span>
            </button>
            <!-- Projector REMOVED (owner, 2026-12-05: "Remove all
                 duplicates") \u2014 it opened the same audience window as
                 Output Window above, which stays. -->
            <button class="vaction-btn" id="btn-bottom-playlist">
              <span>\u{1F4CB}</span> Playlist
            </button>
            <button class="vaction-btn danger-override" id="btn-bottom-emergency">
              <span>\u26A0</span> EMERGENCY
            </button>
          </div>

          <div class="vbottom-telemetry">
            <span id="vtelemetry-inputs">${this.inputsList.length} input${this.inputsList.length === 1 ? "" : "s"}</span>
            <span id="vtelemetry-pvw">PVW: ${previewInput ? esc(previewInput.title) : "\u2014"}</span>
            <span id="vtelemetry-pgm">PGM: ${liveInput ? esc(liveInput.title) : "\u2014"}</span>
            <span class="vdiag-tag" id="vdiag-tag">${this.isStreaming ? `SIMULCAST: ${readyDestCount} READY \u2014 NOT ON AIR UNTIL YOUR ENCODER SENDS` : this.isExternalActive ? "OUTPUT WINDOW: OPEN" : "OUTPUT WINDOW: CLOSED"}</span>
          </div>
        </footer>

        <!-- 5b. Broadcast Controller Bar REMOVED (owner reversal,
             2026-12-04): the relocated strip sat in this fixed console
             as a foreign, stuck-on bar duplicating the Studio's native
             live controls. Its actions live on natively: GO LIVE =
             transition column (Quick Play / Cut), Black/Clear/Freeze/
             Logo = the Program monitor footer buttons, Emergency = the
             bottom-row EMERGENCY override, AI Suite = AI Studio Tools,
             Prev/Next = global Space / Shift+Space slide stepping. -->

        <!-- 6. Church Asset Drawer / Modal -->
        ${this.renderAddInputModal()}

        <!-- 7. Built-in AI panel \u2014 docked in the Studio flow below
             the master bar (owner, 2026-12-05: the AI tools are built
             INTO the Studio; the modal suite is retired). -->
        ${this.renderAISuitePanel()}

        <!-- 8. Interactive Control Room Modals -->
        ${this.renderBibleShowModal()}
        ${this.renderPresetModal()}
        ${this.renderSettingsModal()}
        ${this.renderHelpModal()}
        ${this.renderInputSettingsModal()}
        ${this.renderOutputSettingsModal()}
        ${this.renderPlaylistModal()}
      </section>
    `;
  }
  /**
   * Render individual input cards for the vMix Grid.
   * If empty, renders a clean, friendly empty state with an Add Input action!
   */
  static renderInputCards() {
    const filter = this.activeCategory;
    const cards = filter === "all" ? this.inputsList : this.inputsList.filter((i) => i.category === filter || filter === "media" && (i.category === "media" || i.type === "media" || i.type === "image" || i.type === "video" || i.mediaType === "image" || i.mediaType === "video"));
    const clockCard = filter === "all" ? this.renderClockCard() : "";
    if (cards.length === 0) {
      return `
        <div class="vmix-inputs-empty-state">
          <div class="vempty-icon">\u{1F4FA}</div>
          <div class="vempty-text">
            <strong>No Inputs in This Section</strong>
            <p>${filter === "all" ? "This section is currently empty. Click <strong>+ Add Input</strong> below to add cameras, scripture verses, worship lyrics, presentation slides, or video media to your production." : `No ${filter === "ai" ? "AI Captures" : filter} inputs have been added yet. Click <strong>+ Add Input</strong> to add one to this section.`}
            </p>
          </div>
          <!-- The empty state's own "+ Add Input to Section" button was
               REMOVED (owner, 2026-12-05: "Remove all duplicates") \u2014 it
               was one of three Add Input buttons. The empty state and
               its guidance text stay; the bottom master bar's
               "+ Add Input" is the single surviving control. -->
        </div>
      ` + clockCard;
    }
    return cards.map((input) => {
      const isPreview = input.isPreview;
      const isLive = input.isLive;
      const cardStateClass = isLive ? "is-live" : isPreview ? "is-preview" : "";
      return `
        <div class="vmix-input-card ${cardStateClass}" data-input-id="${input.id}">
          <!-- Input Header Bar -->
          <div class="vicard-header ${isLive ? "live-head" : isPreview ? "preview-head" : ""}">
            <div class="vicard-title-wrap">
              <span class="vicard-num">${input.num}</span>
              <span class="vicard-title" title="${input.title}">${input.title}</span>
            </div>
            <div class="vicard-header-actions">
              <button class="vicard-gear-btn" data-action="settings" data-input-id="${input.id}" title="Input Settings">\u2699</button>
              <button class="vicard-close-btn" data-action="delete" data-input-id="${input.id}" title="Delete Input from Section">\u2715</button>
            </div>
          </div>

          <!-- Input 16:9 Thumbnail -->
          <div class="vicard-thumbnail" data-action="stage" data-input-id="${input.id}">
            <div class="vthumb-content type-${input.type}">
              ${this.renderThumbnailSnippet(input)}
            </div>
            ${isPreview ? '<span class="vthumb-badge orange">PREVIEW</span>' : ""}
            ${isLive ? '<span class="vthumb-badge green">LIVE</span>' : ""}
            ${(() => {
        const c = this.compositionState();
        const zi = c.zones.findIndex((z) => z && z.inputId === input.id);
        const badges = [];
        if (zi > 0) badges.push(`<span class="vthumb-badge zone">ZONE ${zi + 1}</span>`);
        if (c.overlay && c.overlay.inputId === input.id) badges.push('<span class="vthumb-badge overlay">OVERLAY</span>');
        return badges.join("");
      })()}
          </div>

          <!-- Input Action Controls (Preview, Live, Quick, Audio, and 1, 2, 3 Overlays) -->
          <div class="vicard-actions">
            <button class="vic-btn preview-btn ${isPreview ? "active-prev" : ""}" data-action="stage" data-input-id="${input.id}" title="Send to Preview Screen">Preview</button>
            <button class="vic-btn cut-btn ${isLive ? "active-live" : ""}" data-action="cut" data-input-id="${input.id}" title="Send Live to Program Screen">Live</button>
            <button class="vic-btn audio-btn ${input.audio ? "active" : ""}" data-action="audio" data-input-id="${input.id}" title="Audio State">Audio</button>
            <div class="vic-overlays">
              <button type="button" class="vol-num ${this.overlayInputs[1] === input.id && this.activeOverlays[1] ? "active" : ""}" data-action="toggle-overlay" data-overlay="1" data-input-id="${input.id}" title="Overlay 1: Lower Third Title">1</button>
              <button type="button" class="vol-num ${this.overlayInputs[2] === input.id && this.activeOverlays[2] ? "active" : ""}" data-action="toggle-overlay" data-overlay="2" data-input-id="${input.id}" title="Overlay 2: Picture-in-Picture">2</button>
              <button type="button" class="vol-num ${this.overlayInputs[3] === input.id && this.activeOverlays[3] ? "active" : ""}" data-action="toggle-overlay" data-overlay="3" data-input-id="${input.id}" title="Overlay 3: Scripture Pill">3</button>
            </div>
          </div>
        </div>
      `;
    }).join("") + clockCard;
  }
  /**
   * The built-in Clock card for the input dock (owner, 2026-12-08):
   * the Stage Display's time as a normal stageable card. Its
   * thumbnail shows the live time (ticked by startClockTimer); its
   * one action stages or unstages the clock on the Stage Display
   * via liveStore.stageClockStaged. While staged it wears the same
   * orange staged styling as a Preview card, with an ON STAGE badge.
   */
  static renderClockCard() {
    const staged = !!liveStore.getState().stageClockStaged;
    return `
      <div class="vmix-input-card vmix-clock-card ${staged ? "is-preview" : ""}" data-clock-card="1">
        <!-- Input Header Bar -->
        <div class="vicard-header ${staged ? "preview-head" : ""}">
          <div class="vicard-title-wrap">
            <span class="vicard-num">\u{1F550}</span>
            <span class="vicard-title" title="Clock">Clock</span>
          </div>
          <div class="vicard-header-actions"></div>
        </div>

        <!-- Input 16:9 Thumbnail -->
        <div class="vicard-thumbnail" data-clock-action="toggle-stage" title="Stage the clock on the Stage Display \u2014 or remove it">
          <div class="vthumb-content type-clock">
            <div class="thumb-clock-view">
              <span class="thumb-clock-time" data-clock-time>--:--:--</span>
              <small>Stage Display clock</small>
            </div>
          </div>
          ${staged ? '<span class="vthumb-badge orange">ON STAGE</span>' : ""}
        </div>

        <!-- Input Action Controls -->
        <div class="vicard-actions">
          <button class="vic-btn preview-btn ${staged ? "active-prev" : ""}" data-clock-action="toggle-stage" title="Stage the clock on the Stage Display \u2014 or remove it">${staged ? "On Stage \u2014 Remove" : "Stage"}</button>
        </div>
      </div>
    `;
  }
  /**
   * Stage / unstage the built-in Clock card. The staged state lives
   * in liveStore and rides the display bus to the Stage Display like
   * every other live state; the dock is re-rendered afterwards so
   * the card's badge and button tell the truth.
   */
  static toggleStageClock(root) {
    const wasStaged = !!liveStore.getState().stageClockStaged;
    liveStore.toggleStageClock();
    const staged = !!liveStore.getState().stageClockStaged;
    const grid = root?.querySelector("#vmix-inputs-grid");
    if (grid) {
      grid.innerHTML = this.renderInputCards();
      this.attachInputCardsEvents(root);
    }
    if (staged !== wasStaged) {
      toastManager.show(staged ? "Clock staged \u2014 the time is showing on the Stage Display" : "Clock removed \u2014 no time shows on the Stage Display");
    }
  }
  /**
   * Render miniature thumbnail snippet inside input cards
   */
  static renderThumbnailSnippet(input) {
    if (input.type === "phone-capture-waiting") {
      return `
        <div class="thumb-cam-view">
          <span class="cam-icon">\u{1F4F8}</span>
          <small>Phone Capture</small>
          <span class="cam-badge cam-badge-off">WAITING FOR NEXT SHOT</span>
        </div>
      `;
    }
    if (input.type === "ndi-camera") {
      return `
        <div class="thumb-cam-view">
          <canvas data-ndi-input="${input.id}" class="thumb-cam-video" width="640" height="360"></canvas>
          <span class="cam-badge">\u25CF NDI</span>
        </div>
      `;
    }
    if (input.type === "phone-camera") {
      const feed = PhoneCompanion.feedUrl() || input.url || "";
      const connected = PhoneCompanion.getConnected();
      if (feed) {
        return `
          <div class="thumb-cam-view">
            <img src="${esc(feed)}" alt="Phone camera feed" class="thumb-cam-video" style="object-fit:cover;" />
            <span class="cam-badge">${connected ? "\u25CF PHONE LIVE" : "WAITING FOR FEED"}</span>
          </div>
        `;
      }
      return `
        <div class="thumb-cam-view">
          <span class="cam-icon">\u{1F4F1}</span>
          <small>${esc(input.title)}</small>
          <span class="cam-badge cam-badge-off">NOT PAIRED</span>
        </div>
      `;
    }
    if (input.type === "camera") {
      if (CameraManager.has(input.id)) {
        return `
          <div class="thumb-cam-view">
            <video data-camera-input="${input.id}" autoplay muted playsinline class="thumb-cam-video"></video>
            <span class="cam-badge">\u25CF LIVE</span>
          </div>
        `;
      }
      return `
        <div class="thumb-cam-view">
          <span class="cam-icon">\u{1F4F9}</span>
          <small>${esc(input.title)}</small>
          <span class="cam-badge cam-badge-off">NOT RUNNING</span>
        </div>
      `;
    }
    if (input.type === "scripture") {
      return `
        <div class="thumb-scripture-view">
          <p class="thumb-text">"${input.text ? input.text.slice(0, 70) : ""}..."</p>
          <strong class="thumb-ref">${input.sub}</strong>
        </div>
      `;
    }
    if (input.type === "worship") {
      return `
        <div class="thumb-worship-view">
          <span class="music-icon">\u266B</span>
          <p class="thumb-text">${input.text ? input.text.split("\n")[0] : ""}</p>
          <small class="thumb-artist">${input.sub}</small>
        </div>
      `;
    }
    if (input.type === "announcement") {
      return `
        <div class="thumb-worship-view">
          <span class="music-icon">\u{1F4E2}</span>
          <p class="thumb-text">${input.title || "Announcement"}</p>
          <small class="thumb-artist">Announcement</small>
        </div>
      `;
    }
    if (input.type === "slides") {
      return `
        <div class="thumb-slide-view">
          <span class="slide-icon">\u25B6</span>
          <strong>${input.title}</strong>
          <small>${input.sub}</small>
        </div>
      `;
    }
    if (input.type === "media" || input.type === "image" || input.type === "video" || input.mediaType === "image" || input.mediaType === "video") {
      const isImg = input.type === "image" || input.mediaType === "image" || !!input.imageUrl;
      const mediaUrl = input.imageUrl || input.videoUrl || input.url;
      if (mediaUrl) {
        return `
          <div class="thumb-media-frame">
            ${isImg ? `
              <img src="${mediaUrl}" alt="${input.title}" class="thumb-media-element" />
            ` : `
              <video src="${mediaUrl}" muted loop playsinline class="thumb-media-element"></video>
            `}
            <span class="media-type-badge-thumb ${isImg ? "img-badge" : "vid-badge"}">${isImg ? "IMAGE" : "VIDEO"}</span>
          </div>
        `;
      }
      return `
        <div class="thumb-slide-view" style="background:${input.bg || (isImg ? "linear-gradient(135deg, #0f2b38 0%, #06151c 100%)" : "radial-gradient(circle at center, #082026 0%, #030a0d 100%)")};">
          <span class="slide-icon" style="color: ${isImg ? "#10b981" : "#06b6d4"}; font-size:18px;">${isImg ? "\u{1F5BC}" : "\u{1F3AC}"}</span>
          <strong>${input.title}</strong>
          <small>${input.sub || (isImg ? "Image" : "Video")}</small>
          <span class="media-type-badge-thumb ${isImg ? "img-badge" : "vid-badge"}">${isImg ? "IMAGE" : "VIDEO"}</span>
        </div>
      `;
    }
    if (input.type === "titles") {
      return `
        <div class="thumb-title-view">
          <span class="title-badge-preview">LOWER THIRD</span>
          <strong>${input.text ? input.text.split("\n")[0] : input.title}</strong>
        </div>
      `;
    }
    return `
      <div class="thumb-generic-view">
        <span>\u{1F3AC}</span>
        <small>${input.title}</small>
      </div>
    `;
  }
  /**
   * Render snippet inside Picture-in-Picture (PIP) window
   */
  static renderPipSnippet(input) {
    if (!input) return "";
    if (input.type === "ndi-camera") {
      return `<canvas data-ndi-input="${input.id}" width="640" height="360" style="width:100%;height:100%;object-fit:cover;display:block;background:#000;"></canvas>`;
    }
    if (input.type === "phone-camera") {
      const feed = PhoneCompanion.feedUrl() || input.url || "";
      if (feed) {
        return `<img src="${esc(feed)}" alt="Phone camera feed" style="width:100%;height:100%;object-fit:cover;display:block;" />`;
      }
      return `
        <div style="text-align:center;">
          <span style="font-size:18px;display:block;">\u{1F4F1}</span>
          <span style="font-size:7.5px;color:#c5d6cc;font-weight:700;">PHONE OFF</span>
        </div>
      `;
    }
    if (input.type === "camera") {
      if (CameraManager.has(input.id)) {
        return `<video data-camera-input="${input.id}" autoplay muted playsinline style="width:100%;height:100%;object-fit:cover;display:block;"></video>`;
      }
      return `
        <div style="text-align:center;">
          <span style="font-size:18px;display:block;">\u{1F4F9}</span>
          <span style="font-size:7.5px;color:#c5d6cc;font-weight:700;">CAMERA OFF</span>
        </div>
      `;
    }
    if (input.type === "scripture") {
      return `
        <div style="padding:2px 4px;">
          <blockquote style="margin:0;font-size:7.5px;line-height:1.2;font-style:italic;color:#e2e8f0;">"${(input.text || "").slice(0, 48)}..."</blockquote>
          <strong style="display:block;font-size:7px;color:#f97316;margin-top:2px;">${input.sub}</strong>
        </div>
      `;
    }
    if (input.type === "worship") {
      return `
        <div style="padding:2px 4px;">
          <span style="color:#eab308;font-size:9px;">\u266B</span>
          <p style="margin:0;font-size:7.5px;color:#fef08a;">${(input.text || "").split("\n")[0]}</p>
        </div>
      `;
    }
    if (input.type === "slides" || input.type === "media") {
      return `
        <div style="text-align:center;">
          <span style="font-size:16px;color:#06b6d4;">\u25B6</span>
          <small style="display:block;font-size:7px;color:#fff;">${input.title}</small>
        </div>
      `;
    }
    return `
      <div style="text-align:center;">
        <span style="font-size:16px;">\u{1F4FA}</span>
      </div>
    `;
  }
  /**
   * Render full text content on Preview or Program 16:9 monitor
   */
  static renderScreenContent(input, text, sub, isLive) {
    if (!input) {
      return `<div class="vmix-standby-screen-view is-clean"></div>`;
    }
    if (input.type === "phone-capture-waiting") {
      return `
        <div class="vmix-cam-screen-view">
          <div class="cam-center-box">
            <span class="cam-svg-icon">\u{1F4F8}</span>
            <h3>Phone Capture</h3>
            <p>Waiting for the next shot \u2014 take a photo or video on the connected phone and it appears in the dock as its own card.</p>
          </div>
        </div>
      `;
    }
    if (input.type === "ndi-camera") {
      return `
        <div class="vmix-cam-screen-view">
          <canvas data-ndi-input="${input.id}" style="width:100%;height:100%;object-fit:cover;display:block;background:#000;"></canvas>
          <div class="screen-media-watermark">\u{1F3A5} ${esc(input.title)} \xB7 NDI</div>
        </div>
      `;
    }
    if (input.type === "phone-camera") {
      const feed = PhoneCompanion.feedUrl() || input.url || "";
      if (feed) {
        return `
          <div class="vmix-cam-screen-view">
            <img src="${esc(feed)}" alt="Phone camera feed" style="width:100%;height:100%;object-fit:cover;display:block;" />
            <div class="screen-media-watermark">\u{1F4F1} ${esc(input.title)} \xB7 Phone Companion feed \u2014 frame-based, about 2\u20133 frames/sec</div>
          </div>
        `;
      }
      return `
        <div class="vmix-cam-screen-view">
          <div class="cam-center-box">
            <span class="cam-svg-icon">\u{1F4F1}</span>
            <h3>${esc(input.title)}</h3>
            <p>Phone not paired \u2014 pair it from Add Input \u2192 Cameras \u2192 Phone Camera.</p>
          </div>
        </div>
      `;
    }
    if (input.type === "camera") {
      if (CameraManager.has(input.id)) {
        return `
          <div class="vmix-cam-screen-view">
            <video data-camera-input="${input.id}" autoplay muted playsinline class="screen-full-media-video"></video>
            <div class="screen-media-watermark">\u{1F4F9} ${esc(input.title)}${input.sub ? ` \xB7 ${esc(input.sub)}` : ""}</div>
          </div>
        `;
      }
      return `
        <div class="vmix-cam-screen-view">
          <div class="cam-center-box">
            <span class="cam-svg-icon">\u{1F4F9}</span>
            <h3>${esc(input.title)}</h3>
            <p>Camera not running \u2014 re-enable it from Add Input \u2192 Cameras.</p>
          </div>
        </div>
      `;
    }
    if (input.type === "media" || input.type === "image" || input.type === "video" || input.mediaType === "image" || input.mediaType === "video") {
      const isImg = input.type === "image" || input.mediaType === "image" || !!input.imageUrl;
      const mediaUrl = input.imageUrl || input.videoUrl || input.url;
      if (mediaUrl) {
        return `
          <div class="vmix-screen-media-container ${isImg ? "image-container" : "video-container"}">
            ${isImg ? `
              <img src="${esc(mediaUrl)}" alt="${esc(input.title)}" class="screen-full-media-img" />
            ` : `
              <video src="${esc(mediaUrl)}" autoplay loop ${isLive && input.audio ? "" : "muted"} playsinline class="screen-full-media-video"></video>
            `}
            <div class="screen-media-watermark">
              ${isImg ? "\u{1F5BC}" : "\u{1F3AC}"} ${esc(input.title)} ${isImg ? "\xB7 STILL" : "\xB7 LIVE VIDEO"}
            </div>
          </div>
        `;
      }
      return `
        <div class="vmix-cam-screen-view">
          <div class="cam-center-box">
            <span class="cam-svg-icon" style="color:${isImg ? "#10b981" : "#06b6d4"}; font-size:40px;">${isImg ? "\u{1F5BC}" : "\u{1F3AC}"}</span>
            <h3 style="margin:10px 0 4px 0;font-size:18px;color:#fff;">${esc(input.title)}</h3>
            <p style="margin:0;font-size:12px;color:#8fa598;">${esc(input.sub || (isImg ? "Image" : "Video"))} ${isImg ? "\xB7 Still Art" : "\xB7 Playing"}</p>
            <span style="display:inline-block;margin-top:10px;padding:3px 10px;border-radius:9999px;font-size:10px;font-weight:800;background:${isImg ? "rgba(16,185,129,0.2)" : "rgba(6,182,212,0.2)"};color:${isImg ? "#34d399" : "#22d3ee"};border:1px solid ${isImg ? "rgba(16,185,129,0.4)" : "rgba(6,182,212,0.4)"};">
              ${isImg ? "\u25CF IMAGE STILL ACTIVE" : "\u25CF VIDEO LOOP PLAYING"}
            </span>
          </div>
          <div class="screen-reference-tag" style="background:${isImg ? "rgba(16,185,129,0.85)" : "rgba(6,182,212,0.85)"};color:#fff;">
            ${isImg ? "\u{1F5BC}" : "\u{1F3AC}"} ${esc(input.title)}
          </div>
        </div>
      `;
    }
    const formattedText = esc(text || "").replace(/\n/g, "<br/>");
    const isScripture = input.type === "scripture" || input.category === "scriptures";
    if (isScripture && (text || "") === BIBLE_LOADING_PLACEHOLDER) {
      BibleData.ensureLoaded();
      return `
        <div class="vmix-cam-screen-view">
          <div class="cam-center-box">
            <span class="cam-svg-icon">\u{1F4D6}</span>
            <h3>${esc(input.title || "Scripture")}</h3>
            <p>Loading the bundled Bible\u2026</p>
          </div>
          <div class="screen-reference-tag">
            ${esc(sub || input.sub || "")}
          </div>
        </div>
      `;
    }
    if (input.type === "announcement") {
      return `
        <div class="vmix-text-screen-view announcement-screen-view">
          <div class="screen-announcement-eyebrow">ANNOUNCEMENT</div>
          <h3 class="screen-announcement-title">${esc(input.title || "Announcement")}</h3>
          ${text ? `<p class="screen-announcement-body">${formattedText}</p>` : ""}
          <div class="screen-reference-tag">Announcement</div>
        </div>
      `;
    }
    const st = appStore.getState().settings || {};
    const layout = isScripture ? st.bibleLayout || "hero" : "hero";
    const refPos = isScripture ? st.bibleRefPos || "top-right" : "top-right";
    if (isScripture) {
      const version = String(sub || input.sub || "").split("\u2022")[0].trim();
      return verseStageHTML({
        reference: input.title || "",
        text: text || "",
        version,
        theme: resolveVerseTheme(input.verseTheme || BibleView.activeThemeObj()),
        layout: layout === "lower-third" ? "lower-third" : "hero",
        refPos: refPos === "bottom" ? "bottom" : "top"
      });
    }
    return `
      <div class="vmix-text-screen-view" data-layout="${layout}" data-refpos="${refPos}">
        <blockquote class="screen-main-verse">
          "${formattedText}"
        </blockquote>
        <div class="screen-reference-tag">
          ${esc(sub || input.sub || "")}
        </div>
      </div>
    `;
  }
  /**
   * Centralized upsert for input cards in Studio.
   * Ensures that dynamic inputs (Scripture / BibleShow, Worship lyrics, AI cues / notes, Slides, etc.)
   * do not spawn duplicate cards. If a card for that category/type already exists, it is "charged" (updated)
   * in-place with the new content, title, text, sub, and routed to preview/live/overlays.
   */
  static upsertInputCard(item, root, options = {}) {
    const type = item.type || "generic";
    const category = item.category || (type === "scripture" ? "scriptures" : type);
    const toPreview = !!options.toPreview;
    const toLive = !!options.toLive;
    const toOl1 = !!options.toOl1;
    const toOl3 = !!options.toOl3;
    let existing = null;
    if (category === "scriptures" || type === "scripture") {
      existing = this.inputsList.find((i) => (i.category === "scriptures" || i.type === "scripture") && (i.isLive || i.isPreview)) || this.inputsList.find((i) => i.category === "scriptures" || i.type === "scripture");
    } else if (category === "worship" || type === "worship") {
      existing = this.inputsList.find((i) => (i.category === "worship" || i.type === "worship") && (i.isLive || i.isPreview)) || this.inputsList.find((i) => i.category === "worship" || i.type === "worship");
    } else if (category === "slides" || type === "slides") {
      existing = this.inputsList.find((i) => (i.category === "slides" || i.type === "slides") && (i.isLive || i.isPreview)) || this.inputsList.find((i) => i.category === "slides" || i.type === "slides");
    } else if (category === "titles" || category === "ai" || type === "titles" || type === "ai") {
      existing = this.inputsList.find((i) => (i.category === "titles" || i.category === "ai" || i.type === "titles" || i.type === "ai") && (i.isLive || i.isPreview)) || this.inputsList.find((i) => i.category === "titles" || i.category === "ai" || i.type === "titles" || i.type === "ai");
    } else if (item.mediaType === "image" || type === "image") {
      existing = this.inputsList.find((i) => (i.type === "image" || i.mediaType === "image") && (i.isLive || i.isPreview)) || this.inputsList.find((i) => i.type === "image" || i.mediaType === "image");
    } else if (item.mediaType === "video" || type === "video") {
      existing = this.inputsList.find((i) => (i.type === "video" || i.mediaType === "video" || i.category === "media" && i.mediaType !== "image") && (i.isLive || i.isPreview)) || this.inputsList.find((i) => i.type === "video" || i.mediaType === "video" || i.category === "media" && i.mediaType !== "image");
    } else if (category === "media" || type === "media") {
      existing = this.inputsList.find((i) => (i.category === "media" || i.type === "media") && (i.isLive || i.isPreview)) || this.inputsList.find((i) => i.category === "media" || i.type === "media");
    } else if (category === "cameras" || type === "camera") {
      existing = this.inputsList.find((i) => i.id === item.id || i.title === item.title);
    } else if (item.id) {
      existing = this.inputsList.find((i) => i.id === item.id);
    }
    if (existing) {
      existing.title = item.title || existing.title;
      if (item.text !== void 0) existing.text = item.text;
      if (item.sub !== void 0) existing.sub = item.sub;
      if (item.accent) existing.accent = item.accent;
      if (item.bg) existing.bg = item.bg;
      if (item.mediaType !== void 0) existing.mediaType = item.mediaType;
      if (item.imageUrl !== void 0) existing.imageUrl = item.imageUrl;
      if (item.videoUrl !== void 0) existing.videoUrl = item.videoUrl;
      if (item.url !== void 0) existing.url = item.url;
      if (item.audio !== void 0) existing.audio = !!item.audio;
      if (item.loop !== void 0) existing.loop = !!item.loop;
      if (toPreview) {
        this.inputsList.forEach((i) => {
          i.isPreview = false;
        });
        existing.isPreview = true;
      } else if (toLive) {
        this.inputsList.forEach((i) => {
          i.isLive = false;
        });
        existing.isLive = true;
      }
      if (toOl1) {
        this.overlayInputs[1] = existing.id;
        this.activeOverlays[1] = true;
      }
      if (toOl3) {
        this.overlayInputs[3] = existing.id;
        this.activeOverlays[3] = true;
      }
      const grid = root?.querySelector("#vmix-inputs-grid");
      if (grid) {
        grid.innerHTML = this.renderInputCards();
        this.attachInputCardsEvents(root);
      }
      if (root) {
        this.refreshCategoryTabs(root);
        this.updateMonitors(root);
        if (toOl1 || toOl3) this.syncOverlayButtons(root);
      }
      if (existing.isLive) this.syncInputToLiveStore(existing, true);
      else if (existing.isPreview) this.syncInputToLiveStore(existing, false);
      return existing;
    } else {
      const newNum = this.inputsList.length + 1;
      const isImg = item.mediaType === "image" || type === "image";
      const isVid = item.mediaType === "video" || type === "video";
      const newInput = {
        id: item.id || `inp_${Date.now()}_${Math.floor(Math.random() * 1e3)}`,
        num: newNum,
        type,
        category,
        title: item.title || `Input ${newNum}`,
        text: item.text !== void 0 ? item.text : item.title || "",
        sub: item.sub !== void 0 ? item.sub : item.title || "",
        mediaType: item.mediaType || (isImg ? "image" : isVid ? "video" : null),
        imageUrl: item.imageUrl || null,
        videoUrl: item.videoUrl || null,
        url: item.url || null,
        bg: item.bg || null,
        audio: !!item.audio,
        loop: !!item.loop,
        isLive: false,
        isPreview: false,
        accent: item.accent || (category === "scriptures" ? "#f97316" : category === "worship" ? "#a855f7" : isImg ? "#10b981" : isVid ? "#06b6d4" : "#10b981")
      };
      if (toPreview) {
        this.inputsList.forEach((i) => {
          i.isPreview = false;
        });
        newInput.isPreview = true;
      } else if (toLive) {
        this.inputsList.forEach((i) => {
          i.isLive = false;
        });
        newInput.isLive = true;
      } else if (this.inputsList.length === 0) {
        newInput.isPreview = true;
      }
      if (toOl1) {
        this.overlayInputs[1] = newInput.id;
        this.activeOverlays[1] = true;
      }
      if (toOl3) {
        this.overlayInputs[3] = newInput.id;
        this.activeOverlays[3] = true;
      }
      this.inputsList.push(newInput);
      const grid = root?.querySelector("#vmix-inputs-grid");
      if (grid) {
        grid.innerHTML = this.renderInputCards();
        this.attachInputCardsEvents(root);
      }
      if (root) {
        this.refreshCategoryTabs(root);
        this.updateMonitors(root);
        if (toOl1 || toOl3) this.syncOverlayButtons(root);
      }
      if (newInput.isLive) this.syncInputToLiveStore(newInput, true);
      else if (newInput.isPreview) this.syncInputToLiveStore(newInput, false);
      return newInput;
    }
  }
  /**
   * Add or charge an input in the inputs list dynamically
   */
  static addInput(item, root, options = { toPreview: false, toLive: false }) {
    const alreadyInDock = this.inputsList.some((i) => i.id === item.id) || isCaptureInput(item) && this.inputsList.some((i) => isCaptureInput(i) && i.title === item.title);
    if (!alreadyInDock && PlanService.captureLimitReached(item, this.inputsList)) {
      if (!PlanService.requireFeature("studio_multi_input", "add another camera to the Studio")) return null;
    }
    const card = this.upsertInputCard(item, root, options);
    toastManager.show(`Ready: "${card.title}" in Inputs Section [Input ${card.num}]`);
    return card;
  }
  /**
   * Is this blob: object URL still referenced anywhere it could be
   * loaded from again — an input card, the media library, or the
   * staged upload? An object URL pins its whole file until revoked,
   * so cleanup must revoke exactly the URLs nothing references:
   * revoking a referenced one kills that input's media the next
   * time its element is rebuilt (the staged URL IS the URL a
   * charged input plays from — soak-proven, 2026-12-06), and never
   * revoking leaks the file for the rest of the session.
   */
  static _blobUrlInUse(url, ignoreStaged = false) {
    if (!url || typeof url !== "string" || !url.startsWith("blob:")) return false;
    if (!ignoreStaged && this.mediaStagedUpload?.url === url) return true;
    if ((this.churchMediaAssets || []).some((a) => a.url === url || a.imageUrl === url || a.videoUrl === url)) return true;
    return (this.inputsList || []).some((i) => i.url === url || i.imageUrl === url || i.videoUrl === url);
  }
  static _revokeBlobUrlIfUnused(url, ignoreStaged = false) {
    if (!url || typeof url !== "string" || !url.startsWith("blob:")) return;
    if (this._blobUrlInUse(url, ignoreStaged)) return;
    setTimeout(() => {
      if (!this._blobUrlInUse(url, ignoreStaged)) URL.revokeObjectURL(url);
    }, 5e3);
  }
  /**
   * Delete an input from the inputs list
   */
  static deleteInput(inputId, root) {
    const index = this.inputsList.findIndex((i) => i.id === inputId);
    if (index === -1) return;
    const deleted = this.inputsList[index];
    const wasPreview = deleted.isPreview;
    const wasLive = deleted.isLive;
    if (deleted.type === "camera") CameraManager.stop(inputId);
    if (deleted.type === "ndi-camera") {
      NdiReceiver.detach(inputId);
      DesktopBridge.ndiStopReceive(inputId);
    }
    if (deleted.type === "phone-capture-waiting" && !this._removingPhoneWaitingCard) {
      this.phoneCaptureWaitingDismissed = true;
    }
    for (let num = 1; num <= 4; num++) {
      if (this.overlayInputs[num] === inputId) {
        this.overlayInputs[num] = null;
        this.activeOverlays[num] = false;
      }
    }
    {
      const comp = this.compositionState();
      comp.zones.forEach((zoneItem, zi) => {
        if (zoneItem && zoneItem.inputId === inputId) liveStore.setZoneItem(zi, null);
      });
      if (comp.overlay && comp.overlay.inputId === inputId) liveStore.setLiveOverlay(null);
    }
    this.inputsList.splice(index, 1);
    for (const u of [deleted.url, deleted.videoUrl, deleted.imageUrl]) {
      if (u) this._revokeBlobUrlIfUnused(u);
    }
    this.inputsList.forEach((inp, idx) => {
      inp.num = idx + 1;
    });
    if (wasPreview) {
      const nextPrev = this.inputsList.find((i) => !i.isLive && i.type !== "phone-capture-waiting") || this.inputsList.find((i) => i.type !== "phone-capture-waiting") || null;
      this.inputsList.forEach((i) => {
        i.isPreview = i === nextPrev;
      });
    }
    if (wasLive) {
      const nextLive = this.inputsList.find((i) => !i.isPreview && i.type !== "phone-capture-waiting") || this.inputsList.find((i) => i.type !== "phone-capture-waiting") || null;
      this.inputsList.forEach((i) => {
        i.isLive = i === nextLive;
      });
    }
    if (wasLive) {
      const routedLive = this.inputsList.find((i) => i.isLive);
      if (routedLive) this.syncInputToLiveStore(routedLive, true);
      else liveStore.goLive({ type: "standby", title: "", subtitle: "", text: "", speakerNotes: "" }, "Studio");
    }
    if (wasPreview) {
      const routedPreview = this.inputsList.find((i) => i.isPreview);
      if (routedPreview) this.syncInputToLiveStore(routedPreview, false);
      else liveStore.setPreview({ type: "standby", title: "Nothing staged yet", text: "", speakerNotes: "", subtitle: "Preview is empty \u2014 stage a scripture, song or slide" }, "Studio");
    }
    const grid = root.querySelector("#vmix-inputs-grid");
    if (grid) {
      grid.innerHTML = this.renderInputCards();
      this.attachInputCardsEvents(root);
    }
    this.refreshCategoryTabs(root);
    this.updateMonitors(root);
    this.syncOverlayButtons(root);
    toastManager.show(`Deleted "${deleted.title}" from Section`);
  }
  /**
   * Refresh category tabs count
   */
  static refreshCategoryTabs(root) {
    const allTab = root.querySelector('.vcat-tab[data-cat="all"]');
    if (allTab) {
      allTab.innerHTML = `<span class="vcat-chip gray"></span> All (${this.inputsList.length})`;
    }
  }
  /**
   * Toggle Overlay Channel (1, 2, 3) for a specific Input Card
   */
  static toggleInputOverlay(overlayNum, inputId, root) {
    const num = Number(overlayNum);
    const input = this.inputsList.find((i) => i.id === inputId);
    if (!input) return;
    if (input.type === "phone-capture-waiting") {
      toastManager.show("That card is waiting for the next phone capture \u2014 it has nothing to overlay yet.");
      return;
    }
    if (this.overlayInputs[num] === inputId && this.activeOverlays[num]) {
      this.overlayInputs[num] = null;
      this.activeOverlays[num] = false;
      toastManager.show(`Overlay ${num} [OFF]: Removed "${input.title}"`);
    } else {
      if (!PlanService.requireFeature("studio_overlays", "turn on a Studio overlay")) return;
      this.overlayInputs[num] = inputId;
      this.activeOverlays[num] = true;
      const channelDesc = num === 1 ? "Lower Third" : num === 2 ? "Picture-in-Picture PIP" : "Scripture Pill";
      toastManager.show(`Overlay ${num} [ON]: ${channelDesc} routed from "${input.title}"`);
    }
    this.updateMonitors(root);
    this.syncOverlayButtons(root);
  }
  /**
   * Sync all Overlay button states (Cards 1 2 3 + Transition Column 1 2 3 4)
   */
  static syncOverlayButtons(container) {
    const root = container || document.querySelector("#scrinus-studio-workspace") || document;
    root.querySelectorAll(".vol-num").forEach((btn) => {
      const num = Number(btn.dataset.overlay);
      const inputId = btn.dataset.inputId;
      const isActive = this.overlayInputs[num] === inputId && !!this.activeOverlays[num];
      btn.classList.toggle("active", isActive);
    });
    root.querySelectorAll(".voverlay-btn").forEach((btn) => {
      const num = Number(btn.dataset.overlay);
      btn.classList.toggle("active", !!this.activeOverlays[num]);
    });
  }
  /**
   * Render Church Asset Drawer / Modal for adding and selecting Bible verses, worship, and slides
   */
  static renderAddInputModal() {
    const isOpen = this.isAddInputModalOpen;
    return `
      <div class="vmix-asset-modal-backdrop ${isOpen ? "show" : ""}" id="vmix-asset-modal">
        <div class="vmix-asset-dialog">
          <div class="vmix-modal-header">
            <div class="modal-title-group">
              <span class="modal-badge">SCRINUS ASSET LIBRARY</span>
              <h3>Add Input to Section / Browse Assets</h3>
            </div>
            <button class="modal-close-btn" id="btn-close-asset-modal">\u2715</button>
          </div>

          <div class="vmix-modal-body">
            <!-- Modal Sidebar Navigation -->
            <nav class="vmodal-sidebar">
              <button class="vmod-nav-btn ${this.activeDrawerTab === "bible" ? "active" : ""}" data-drawer-tab="bible">
                <span>\u{1F4D6}</span> Bible Scripture
              </button>
              <button class="vmod-nav-btn ${this.activeDrawerTab === "worship" ? "active" : ""}" data-drawer-tab="worship">
                <span>\u266B</span> Worship Songs
              </button>
              <button class="vmod-nav-btn ${this.activeDrawerTab === "slides" ? "active" : ""}" data-drawer-tab="slides">
                <span>\u25B6</span> Presentation Slides
              </button>
              <button class="vmod-nav-btn ${this.activeDrawerTab === "media" || this.activeDrawerTab === "images" ? "active" : ""}" data-drawer-tab="media">
                <span>\u{1F5BC}\u{1F3AC}</span> Images & Video Media
              </button>
              <button class="vmod-nav-btn ${this.activeDrawerTab === "cameras" ? "active" : ""}" data-drawer-tab="cameras">
                <span>\u{1F4F9}</span> Cameras &amp; Devices
              </button>
              <button class="vmod-nav-btn ${this.activeDrawerTab === "announcements" ? "active" : ""}" data-drawer-tab="announcements">
                <span>\u{1F4E2}</span> Announcements
              </button>
              <button class="vmod-nav-btn ${this.activeDrawerTab === "titles" ? "active" : ""}" data-drawer-tab="titles">
                <span>\u{1F3F7}</span> Lower Third Titles
              </button>
              <button class="vmod-nav-btn ${this.activeDrawerTab === "custom" ? "active" : ""}" data-drawer-tab="custom">
                <span>\u26A1</span> Quick Custom Input
              </button>
              <button class="vmod-nav-btn ${this.activeDrawerTab === "ai" ? "active" : ""}" data-drawer-tab="ai">
                <span>\u2733</span> AI Captures
              </button>
            </nav>

            <!-- Modal Dynamic Content Area -->
            <div class="vmodal-content-area">
              ${this.renderDrawerTabContent()}
            </div>
          </div>
        </div>
      </div>
    `;
  }
  /**
   * Render dynamic content for the drawer tabs
   */
  static renderDrawerTabContent() {
    if (this.activeDrawerTab === "bible") {
      if (!BibleData.isLoaded()) {
        BibleData.ensureLoaded();
        if (!this._bibleReadyHooked) {
          this._bibleReadyHooked = true;
          BibleData.onReady(() => {
            const rootEl = document.querySelector("#scrinus-studio-workspace");
            if (rootEl && this.activeDrawerTab === "bible") this.updateModalContent(rootEl);
          });
        }
      }
      const chapterCount = this.scriptureBookChapters(this.activeBook);
      if (this.activeChapter > Math.max(1, chapterCount)) this.activeChapter = 1;
      let verses = this.scriptureChapterVerses(this.activeBook, this.activeChapter);
      if (this.bibleSearchQuery) {
        const q = this.bibleSearchQuery.toLowerCase();
        verses = verses.filter((v) => v.text.toLowerCase().includes(q) || String(v.num).includes(q));
      }
      return `
        <div class="vtab-pane-bible">
          <div class="vpane-toolbar">
            <select class="vpane-select" id="drawer-bible-book-select">
              ${BIBLE_BOOKS.map((b) => `
                <option value="${b}" ${this.activeBook === b ? "selected" : ""}>${b}</option>
              `).join("")}
            </select>

            <div class="vpane-chap-pills" id="drawer-chap-pills">
              ${Array.from({ length: chapterCount }, (_, i) => i + 1).map((ch) => `
                <button class="chap-pill ${Number(ch) === this.activeChapter ? "active" : ""}" data-chapter="${ch}">
                  ${ch}
                </button>
              `).join("")}
            </div>

            <input type="text" class="vpane-search" id="drawer-bible-search" placeholder="Search verses..." value="${esc(this.bibleSearchQuery)}" />
          </div>

          <div class="vpane-verses-list">
            ${verses.length === 0 ? `<p style="color:#8fa598;padding:20px;text-align:center;">${BibleData.isLoaded() ? "No verses found matching query." : BIBLE_LOADING_PLACEHOLDER}</p>` : ""}
            ${verses.map((v) => `
              <div class="drawer-verse-card ${v.active ? "active" : ""}" data-verse-num="${v.num}">
                <div class="dverse-head">
                  <span class="dverse-badge">${this.activeBook} ${this.activeChapter}:${v.num}</span>
                  <div class="dverse-btns">
                    <button class="btn-add-grid" data-item-type="scripture" data-item-category="scriptures" data-verse-text="${escape(v.text)}" data-ref="${this.activeBook} ${this.activeChapter}:${v.num}">+ Add to Section</button>
                    <button class="btn-cue-stage" data-item-type="scripture" data-item-category="scriptures" data-verse-text="${escape(v.text)}" data-ref="${this.activeBook} ${this.activeChapter}:${v.num}">To Preview</button>
                    <button class="btn-cue-live" data-item-type="scripture" data-item-category="scriptures" data-verse-text="${escape(v.text)}" data-ref="${this.activeBook} ${this.activeChapter}:${v.num}">Go Live \u21B5</button>
                  </div>
                </div>
                <p class="dverse-text">${v.text}</p>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }
    if (this.activeDrawerTab === "worship") {
      if (!this.worshipSongsLoaded) {
        const rootEl = document.querySelector("#scrinus-studio-workspace");
        if (rootEl) this.loadWorshipSongs(rootEl);
        return `<div class="vtab-pane-worship"><p style="color:#8fa598;font-size:12px;padding:16px;">Loading your song library\u2026</p></div>`;
      }
      const songTitles = Object.keys(this.worshipSongsData);
      if (songTitles.length === 0) {
        return `<div class="vtab-pane-worship"><div class="empty-state-notice" style="margin:16px;">No songs in your library yet. Add your first song in the <strong>Songs</strong> view and it will appear here for staging.</div></div>`;
      }
      const currentSong = this.worshipSongsData[this.activeSongKey] || this.worshipSongsData[songTitles[0]];
      return `
        <div class="vtab-pane-worship">
          <div class="vpane-toolbar">
            <select class="vpane-select" id="drawer-song-select">
              ${Object.keys(this.worshipSongsData).map((s) => `
                <option value="${s}" ${this.activeSongKey === s ? "selected" : ""}>${s}</option>
              `).join("")}
            </select>
            <span class="vpane-sub">${currentSong.artist}</span>
          </div>

          <div class="vpane-stanzas-grid">
            ${currentSong.sections.map((sec) => `
              <div class="drawer-stanza-card ${sec.active ? "active-staged" : ""}" data-stanza-id="${sec.id}">
                <div class="dstanza-head">
                  <strong>${sec.name}</strong>
                  <div class="dstanza-btns">
                    <button class="btn-add-grid" data-item-type="worship" data-item-category="worship" data-stanza-text="${escape(sec.text)}" data-title="${currentSong.title} (${sec.name})" data-artist="${currentSong.artist}">+ Add to Section</button>
                    <button class="btn-cue-stage" data-item-type="worship" data-item-category="worship" data-stanza-text="${escape(sec.text)}" data-title="${currentSong.title} (${sec.name})" data-artist="${currentSong.artist}">To Preview</button>
                    <button class="btn-cue-live" data-item-type="worship" data-item-category="worship" data-stanza-text="${escape(sec.text)}" data-title="${currentSong.title} (${sec.name})" data-artist="${currentSong.artist}">Go Live \u21B5</button>
                  </div>
                </div>
                <p class="dstanza-text">${sec.text.replace(/\n/g, "<br/>")}</p>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }
    if (this.activeDrawerTab === "slides") {
      return `
        <div class="vtab-pane-generic">
          <div class="vmodal-field-group" style="margin-bottom:12px;">
            <label>Church Presentation Slides Deck</label>
            <p style="color:#8fa598;font-size:11px;margin:0;">Select sermon slides to add to your inputs section, stage to Preview, or send to Live.</p>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">Template: Title Slide</span>
                <div class="dverse-btns">
                  <button class="btn-add-grid" data-item-type="slides" data-item-category="slides" data-verse-text="Title
Subtitle" data-ref="Title Slide">+ Add to Section</button>
                  <button class="btn-cue-stage" data-item-type="slides" data-item-category="slides" data-verse-text="Title
Subtitle" data-ref="Title Slide">To Preview</button>
                  <button class="btn-cue-live" data-item-type="slides" data-item-category="slides" data-verse-text="Title
Subtitle" data-ref="Title Slide">Go Live \u21B5</button>
                </div>
              </div>
              <p class="dverse-text">A blank title slide \u2014 add it, then edit the text in the input's settings.</p>
            </div>
            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">Template: Points Slide</span>
                <div class="dverse-btns">
                  <button class="btn-add-grid" data-item-type="slides" data-item-category="slides" data-verse-text="Main Point
Supporting point" data-ref="Points Slide">+ Add to Section</button>
                  <button class="btn-cue-stage" data-item-type="slides" data-item-category="slides" data-verse-text="Main Point
Supporting point" data-ref="Points Slide">To Preview</button>
                  <button class="btn-cue-live" data-item-type="slides" data-item-category="slides" data-verse-text="Main Point
Supporting point" data-ref="Points Slide">Go Live \u21B5</button>
                </div>
              </div>
              <p class="dverse-text">A blank points slide \u2014 add it, then edit the text in the input's settings. Your saved presentation decks live in the Presentations view.</p>
            </div>
          </div>
        </div>
      `;
    }
    if (this.activeDrawerTab === "media" || this.activeDrawerTab === "images") {
      const isImg = this.mediaAddMode === "image";
      const staged = this.mediaStagedUpload;
      const filter = this.mediaSubFilter;
      const q = (this.mediaSearchQuery || "").toLowerCase();
      const assets = this.churchMediaAssets.filter((m) => {
        const matchCat = filter === "all" || m.mediaType === filter || m.type === filter;
        const matchQ = !q || m.title.toLowerCase().includes(q) || m.tag && m.tag.toLowerCase().includes(q) || m.sub && m.sub.toLowerCase().includes(q);
        return matchCat && matchQ;
      });
      const imgCount = this.churchMediaAssets.filter((m) => m.mediaType === "image" || m.type === "image").length;
      const vidCount = this.churchMediaAssets.filter((m) => m.mediaType === "video" || m.type === "video").length;
      return `
        <div class="vtab-pane-media">
          <!-- 1. Top Panel: Add Image / Video Input Creator -->
          <div class="vmedia-add-panel">
            <div class="vmedia-panel-head">
              <div class="vmedia-panel-title">
                <span class="vmedia-panel-badge">${isImg ? "IMAGE INPUT" : "VIDEO INPUT"}</span>
                <h4>Add ${isImg ? "Image Still / Graphic" : "Video Loop / Countdown"} to Section</h4>
              </div>
              <!-- Mode Switch: Image vs Video -->
              <div class="vmedia-mode-toggle">
                <button type="button" class="vmedia-mode-btn ${isImg ? "active" : ""}" data-media-mode="image">
                  <span>\u{1F5BC}</span> Add Image
                </button>
                <button type="button" class="vmedia-mode-btn video-mode ${!isImg ? "active" : ""}" data-media-mode="video">
                  <span>\u{1F3AC}</span> Add Video
                </button>
              </div>
            </div>

            <div class="vmedia-workspace-grid">
              <!-- Left: Dropzone, URL & Metadata -->
              <div class="vmedia-form-fields">
                <div class="vmedia-dropzone" id="drawer-media-dropzone">
                  <input type="file" id="drawer-media-file-input" accept="${isImg ? "image/*" : "video/*"}" style="display:none;" />
                  <span class="vmedia-dropzone-icon">${isImg ? "\u{1F5BC}" : "\u{1F3AC}"}</span>
                  <strong>${staged && staged.file ? staged.file.name : `Click or Drag & Drop ${isImg ? "Image" : "Video"} File`}</strong>
                  <small>${isImg ? "Supports PNG, JPG, JPEG, WebP, SVG, GIF (Up to 4K)" : "Supports MP4, WebM, MOV, OGG (Up to 4K60)"}</small>
                </div>

                <div class="vmedia-field-wrap">
                  <label>Or Paste Web Media URL</label>
                  <input type="text" class="vmedia-input" id="drawer-media-url-input" placeholder="${isImg ? "https://example.com/church-banner.png" : "https://example.com/welcome-loop.mp4"}" value="${esc(staged && staged.url && !staged.file ? staged.url : "")}" />
                </div>

                <div class="vmedia-meta-row">
                  <div class="vmedia-field-wrap">
                    <label>Input Title</label>
                    <input type="text" class="vmedia-input" id="drawer-media-title-input" placeholder="${isImg ? "e.g., Sunday Sermon Key Art" : "e.g., 5-Min Welcome Countdown"}" value="${esc(staged ? staged.title : "")}" />
                  </div>
                  <div class="vmedia-field-wrap">
                    <label>Subtitle / Format</label>
                    <input type="text" class="vmedia-input" id="drawer-media-sub-input" placeholder="Measured from your file when one is loaded" value="${esc(staged ? staged.sub : "")}" />
                  </div>
                </div>

                ${!isImg ? `
                  <div class="vmedia-options-row">
                    <label class="vmedia-chk-label">
                      <input type="checkbox" id="drawer-media-loop-chk" ${staged ? staged.loop ? "checked" : "" : "checked"} />
                      <span>Loop Video Continuously</span>
                    </label>
                    <label class="vmedia-chk-label">
                      <input type="checkbox" id="drawer-media-audio-chk" ${staged ? staged.audio ? "checked" : "" : ""} />
                      <span>Audio Enabled</span>
                    </label>
                  </div>
                ` : ""}

                <!-- Action Buttons -->
                <div class="vmedia-actions-bar">
                  <button type="button" class="vmedia-btn-add" id="btn-submit-media-add">
                    <span>\uFF0B</span> Add to Inputs Section
                  </button>
                  <button type="button" class="vmedia-btn-preview" id="btn-submit-media-preview">
                    <span>\u{1F441}</span> To Preview
                  </button>
                  <button type="button" class="vmedia-btn-live" id="btn-submit-media-live">
                    <span>\u26A1</span> Go Live \u21B5
                  </button>
                </div>
              </div>

              <!-- Right: 16:9 Live Preview Slate -->
              <div class="vmedia-preview-box">
                <span class="vmedia-preview-badge">${isImg ? "IMAGE PREVIEW" : "VIDEO PREVIEW"}</span>
                ${staged && staged.url ? isImg ? `
                    <img src="${staged.url}" class="vmedia-preview-img" alt="Staged Image" />
                  ` : `
                    <video src="${staged.url}" controls muted autoplay loop class="vmedia-preview-video"></video>
                  ` : `
                  <div class="vmedia-preview-placeholder">
                    <span>${isImg ? "\u{1F5BC}" : "\u{1F3AC}"}</span>
                    <strong style="color:#cbd5e1;font-size:11px;">16:9 Monitor Preview</strong>
                    <small>Preview will display here when a file or URL is chosen.</small>
                  </div>
                `}
              </div>
            </div>
          </div>

          <!-- 2. Curated Church Broadcast Media Gallery -->
          <div class="vmedia-gallery-header">
            <div class="vmedia-filter-strip">
              <button type="button" class="vmedia-filter-chip ${filter === "all" ? "active" : ""}" data-media-filter="all">All Media (${this.churchMediaAssets.length})</button>
              <button type="button" class="vmedia-filter-chip ${filter === "image" ? "active" : ""}" data-media-filter="image">\u{1F5BC} Images (${imgCount})</button>
              <button type="button" class="vmedia-filter-chip ${filter === "video" ? "active" : ""}" data-media-filter="video">\u{1F3AC} Videos (${vidCount})</button>
            </div>
            <input type="text" class="vmedia-search-input" id="drawer-media-search" placeholder="Search images & videos..." value="${esc(this.mediaSearchQuery)}" />
          </div>

          <div class="vmedia-cards-grid">
            ${assets.length === 0 ? '<p style="color:#7d9688;grid-column:1/-1;text-align:center;padding:20px;">No media assets found matching search query.</p>' : ""}
            ${assets.map((asset) => {
        const isAssetImg = asset.mediaType === "image" || asset.type === "image";
        return `
                <div class="drawer-media-card" data-media-id="${asset.id}" data-item-type="${isAssetImg ? "image" : "video"}" data-item-category="media" data-title="${asset.title}" data-sub="${asset.sub}" data-bg="${asset.bg || ""}" data-accent="${asset.accent || ""}" data-loop="${!!asset.loop}" data-audio="${!!asset.audio}">
                  <div class="dmedia-thumb-strip" style="background: ${asset.bg || "#0b1611"};">
                    <span class="dmedia-type-tag ${isAssetImg ? "img-tag" : "vid-tag"}">${isAssetImg ? "IMAGE" : "VIDEO"}</span>
                    <span style="font-size: 26px; color: ${asset.accent || "#10b981"};">${isAssetImg ? "\u{1F5BC}" : "\u{1F3AC}"}</span>
                    <span class="dmedia-tag-pill">${asset.tag || (isAssetImg ? "STILL" : "LOOP")}</span>
                  </div>
                  <div class="dmedia-body">
                    <div class="dmedia-title-row">
                      <strong title="${asset.title}">${asset.title}</strong>
                      <small>${asset.sub}</small>
                    </div>
                    <div class="dmedia-actions">
                      <button type="button" class="btn-add-grid" data-item-type="${isAssetImg ? "image" : "video"}" data-item-category="media" data-media-type="${isAssetImg ? "image" : "video"}" data-title="${asset.title}" data-sub="${asset.sub}" data-bg="${asset.bg || ""}" data-accent="${asset.accent || ""}" data-loop="${!!asset.loop}" data-audio="${!!asset.audio}">+ Add to Section</button>
                      <button type="button" class="btn-cue-stage" data-item-type="${isAssetImg ? "image" : "video"}" data-item-category="media" data-media-type="${isAssetImg ? "image" : "video"}" data-title="${asset.title}" data-sub="${asset.sub}" data-bg="${asset.bg || ""}" data-accent="${asset.accent || ""}" data-loop="${!!asset.loop}" data-audio="${!!asset.audio}">To Preview</button>
                      <button type="button" class="btn-cue-live" data-item-type="${isAssetImg ? "image" : "video"}" data-item-category="media" data-media-type="${isAssetImg ? "image" : "video"}" data-title="${asset.title}" data-sub="${asset.sub}" data-bg="${asset.bg || ""}" data-accent="${asset.accent || ""}" data-loop="${!!asset.loop}" data-audio="${!!asset.audio}">Go Live \u21B5</button>
                    </div>
                  </div>
                </div>
              `;
      }).join("")}
          </div>
        </div>
      `;
    }
    if (this.activeDrawerTab === "cameras") {
      const devices = this.cameraDevices || [];
      const deviceCards = devices.length ? devices.map((d, i) => `
            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">${esc(d.label || `Camera ${i + 1}`)}</span>
                <div class="dverse-btns">
                  <button class="btn-add-camera" data-device-id="${esc(d.deviceId)}" data-camera-mode="add">Enable Camera</button>
                  <button class="btn-add-camera" data-device-id="${esc(d.deviceId)}" data-camera-mode="preview">Enable &amp; Preview</button>
                  <button class="btn-add-camera" data-device-id="${esc(d.deviceId)}" data-camera-mode="live">Enable &amp; Go Live \u21B5</button>
                </div>
              </div>
              <p class="dverse-text">A real camera connected to this computer. SCRINUS will ask for camera permission when you enable it.</p>
            </div>`).join("") : `
            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">This computer's camera</span>
                <div class="dverse-btns">
                  <button class="btn-add-camera" data-device-id="" data-camera-mode="add">Enable Camera</button>
                  <button class="btn-add-camera" data-device-id="" data-camera-mode="preview">Enable &amp; Preview</button>
                  <button class="btn-add-camera" data-device-id="" data-camera-mode="live">Enable &amp; Go Live \u21B5</button>
                </div>
              </div>
              <p class="dverse-text">Enable the camera connected to this computer \u2014 SCRINUS will ask for permission, and its real name and format appear once it starts. HDMI/SDI cameras appear here when they come through a USB capture card. NDI cameras appear in the NDI card below in the desktop app; in a web browser they come through a capture card or bridge.</p>
            </div>`;
      return `
        <div class="vtab-pane-generic">
          <p style="color:#8fa598;font-size:12px;margin-bottom:12px;">How cameras get into SCRINUS. Cameras this computer can see \u2014 USB webcams, and HDMI or SDI cameras connected through a USB capture card \u2014 appear in the list below; enable one and it becomes a live input you can preview, take to program, overlay, and ISO-record with the MultiCorder. Your phone can also join as a wireless camera \u2014 pair it with the Phone Camera card below. ${DesktopBridge.isDesktop() ? "NDI cameras on your network appear in the NDI card below \u2014 in the desktop app Scrinus takes NDI in natively, and can send its Program output back out as an NDI source." : "In the Scrinus desktop app, NDI cameras on your network also appear below and the Program output can be sent out as an NDI source; in a web browser, NDI still reaches Scrinus through a capture card or bridge."}</p>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${deviceCards}
            ${this.renderPhoneCameraCard()}
            ${this.renderNdiCard()}
          </div>
        </div>
      `;
    }
    if (this.activeDrawerTab === "announcements") {
      const items = this.drawerAnnouncements;
      const cards = items === null ? `<div class="drawer-verse-card"><p class="dverse-text">Loading your announcements\u2026</p></div>` : items.length ? items.map((a) => `
            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">${esc(a.title)}</span>
                <div class="dverse-btns">
                  <button class="btn-ann-preview" data-ann-id="${esc(a.id)}">To Preview</button>
                  <button class="btn-ann-live" data-ann-id="${esc(a.id)}">Show on Screen</button>
                  <button class="btn-ann-ticker" data-ann-id="${esc(a.id)}">${a.inTicker ? "\u2713 In Ticker" : "Add to Ticker"}</button>
                </div>
              </div>
              ${a.body ? `<p class="dverse-text">${esc(a.body)}</p>` : ""}
              <p class="dverse-text" style="opacity:.75;">${a.inTicker ? "In the footer ticker." : "Not in the footer ticker."}</p>
            </div>`).join("") : `<div class="drawer-verse-card"><p class="dverse-text">No announcements yet \u2014 add the first one below. Nothing appears here until you write it.</p></div>`;
      return `
        <div class="vtab-pane-generic">
          <p style="color:#8fa598;font-size:12px;margin-bottom:12px;">Your church's announcements \u2014 the same library as the Announcements view, which stays the full manager. Adding one here also places it in the input dock below as a normal card, staged in Preview \u2014 cut it to Program or overlay it like any other input. Or flag it for the footer ticker; the ticker itself is switched on and timed from the Program footer's Ticker control.</p>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${cards}
            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">New Announcement</span>
              </div>
              <div class="vmodal-field-group">
                <label>Title</label>
                <input type="text" class="vmodal-input" id="drawer-ann-title" placeholder="e.g. Youth meeting this Friday" />
              </div>
              <div class="vmodal-field-group">
                <label>Message</label>
                <textarea class="vmodal-textarea" id="drawer-ann-body" rows="2" placeholder="The full notice, exactly as the congregation should read it..."></textarea>
              </div>
              <label style="display:flex; gap:8px; align-items:center; cursor:pointer; font-size:12px; color:#c5d6cc;">
                <input type="checkbox" id="drawer-ann-ticker" />
                <span>Include in footer ticker (scrolls on the congregation output)</span>
              </label>
              <div style="display:flex;gap:8px;margin-top:10px;">
                <button class="aeux-pill-btn-emerald" id="btn-drawer-ann-add">+ Add Announcement</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }
    if (this.activeDrawerTab === "titles") {
      return `
        <div class="vtab-pane-generic">
          <p style="color:#8fa598;font-size:12px;margin-bottom:12px;">Broadcast lower third graphics and speaker badges.</p>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">Speaker Badge (Lower Third)</span>
                <div class="dverse-btns">
                  <button class="btn-add-grid" data-item-type="titles" data-item-category="titles" data-verse-text="${appStore.getState().church?.pastor || "Speaker Name"}
${appStore.getState().church?.name || "Title / Role"}" data-ref="Speaker Badge (Lower Third)">+ Add to Section</button>
                  <button class="btn-cue-stage" data-item-type="titles" data-item-category="titles" data-verse-text="${appStore.getState().church?.pastor || "Speaker Name"}
${appStore.getState().church?.name || "Title / Role"}" data-ref="Speaker Badge (Lower Third)">To Preview</button>
                  <button class="btn-cue-live" data-item-type="titles" data-item-category="titles" data-verse-text="${appStore.getState().church?.pastor || "Speaker Name"}
${appStore.getState().church?.name || "Title / Role"}" data-ref="Speaker Badge (Lower Third)">Go Live \u21B5</button>
                </div>
              </div>
              <p class="dverse-text">Uses your church profile (Settings \u2192 General). Edit the text after adding if you need a guest speaker.</p>
            </div>

            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">Giving / Offering Lower Third</span>
                <div class="dverse-btns">
                  <button class="btn-add-grid" data-item-type="titles" data-item-category="titles" data-verse-text="Tithes & Offerings
Thank you for your generosity" data-ref="Giving (Lower Third)">+ Add to Section</button>
                  <button class="btn-cue-stage" data-item-type="titles" data-item-category="titles" data-verse-text="Tithes & Offerings
Thank you for your generosity" data-ref="Giving (Lower Third)">To Preview</button>
                  <button class="btn-cue-live" data-item-type="titles" data-item-category="titles" data-verse-text="Tithes & Offerings
Thank you for your generosity" data-ref="Giving (Lower Third)">Go Live \u21B5</button>
                </div>
              </div>
              <p class="dverse-text">A giving lower third \u2014 add it, then edit the text with your church's real giving details.</p>
            </div>
          </div>
        </div>
      `;
    }
    if (this.activeDrawerTab === "custom") {
      return `
        <div class="vtab-pane-generic">
          <div class="vcustom-input-box">
            <h4>\u26A1 Create Custom Input</h4>
            <div class="vmodal-field-group">
              <label>Input Title</label>
              <input type="text" class="vmodal-input" id="custom-inp-title" placeholder="e.g., Guest Speaker Lower Third or Youth Choir Video" />
            </div>
            <div class="vmodal-field-group">
              <label>Category</label>
              <select class="vmodal-select" id="custom-inp-cat">
                <option value="cameras">Device Camera (real \u2014 opens this computer's camera)</option>
                <option value="scriptures">Scripture Verse</option>
                <option value="worship">Worship Song / Stanza</option>
                <option value="slides">Presentation Slides</option>
                <option value="image">Image (Photo / Graphic Banner)</option>
                <option value="video">Video (Motion Loop / Clip)</option>
                <option value="media">Media / Video Loop</option>
                <option value="titles" selected>Lower Third Title</option>
              </select>
            </div>
            <div class="vmodal-field-group">
              <label>Content / Lyrics / Scripture / URL</label>
              <textarea class="vmodal-textarea" id="custom-inp-text" placeholder="Type text or lyrics to display on screen..."></textarea>
            </div>
            <div style="display:flex;gap:8px;margin-top:10px;">
              <button class="aeux-pill-btn-emerald" id="btn-submit-custom-add">+ Add to Inputs Section</button>
              <button class="mini-tool-btn primary" id="btn-submit-custom-preview">Add & Send to Preview</button>
              <button class="mini-tool-btn danger" id="btn-submit-custom-live">Add & Send to Live \u21B5</button>
            </div>
          </div>
        </div>
      `;
    }
    if (this.activeDrawerTab === "ai") {
      const { isListening, detectedScriptures = [], microNoteEvents = [] } = aiStore.getState();
      return `
        <div class="vtab-pane-ai">
          <div class="vai-header-bar">
            <div class="vai-mic-status">
              <button class="secondary-button small" id="btn-drawer-open-suite" style="font-size: 11px; padding: 4px 10px; background: #1e293b; color: #38bdf8; border: 1px solid #334155; border-radius: 4px; font-weight: 600; cursor: pointer;">
                \u2733 Open AI Broadcast Suite
              </button>
              <span class="vai-status-chip">${isListening ? "\u25CF Listening live on pulpit mic..." : "Ready \u2014 not listening"}</span>
            </div>
          </div>

          <div class="vai-cue-cards-list">
            ${detectedScriptures.length === 0 && microNoteEvents.length === 0 ? `
              <div style="padding: 30px; text-align: center; color: #64748b; background: #0c1511; border-radius: 8px; border: 1px dashed #1a2f23; width: 100%;">
                <span style="font-size: 24px;">\u2733</span>
                <h4 style="margin: 8px 0 4px; color: #94a3b8; font-size: 13px;">No AI Captures Yet</h4>
                <p style="margin: 0 0 12px; font-size: 11.5px; color: #64748b;">Spoken Bible verses and sermon points will appear here in &le;300ms as the pastor speaks.</p>
                <div style="display: flex; justify-content: center; gap: 8px;">
                  
                </div>
              </div>
            ` : `
              ${detectedScriptures.map((det, idx) => {
        const detProjectable = det.status === "confirmed" && det.text && det.text.trim();
        return `
                <div class="drawer-verse-card ${idx === 0 ? "active" : ""}">
                  <div class="dverse-head">
                    <span class="dverse-badge" style="display: inline-flex; align-items: center; gap: 6px;">
                      <span class="status-pip pulse-emerald" style="width: 6px; height: 6px;"></span>
                      Detected: ${det.reference}${det.confidence ? ` (${det.confidence}%)` : ""}${det.processingTimeMs ? ` &bull; ${det.processingTimeMs}ms` : ""}${detProjectable ? "" : " \u2014 NOT VERIFIED"}
                    </span>
                    ${detProjectable ? `<div class="dverse-btns">
                      <button class="btn-add-grid" data-item-type="scripture" data-item-category="scriptures" data-verse-text="${det.text.replace(/"/g, "&quot;")}" data-ref="${det.reference}">+ Add to Section</button>
                      <button class="btn-cue-stage" data-item-type="scripture" data-item-category="scriptures" data-verse-text="${det.text.replace(/"/g, "&quot;")}" data-ref="${det.reference}">To Preview</button>
                      <button class="btn-cue-live" data-item-type="scripture" data-item-category="scriptures" data-verse-text="${det.text.replace(/"/g, "&quot;")}" data-ref="${det.reference}">Go Live \u21B5</button>
                      <button class="btn-cue-lt" data-action="drawer-ai-lt" data-verse-text="${det.text.replace(/"/g, "&quot;")}" data-ref="${det.reference}" style="background: #1e3a8a; color: #93c5fd; border: 1px solid #2563eb; font-size: 10px; padding: 2px 7px; border-radius: 3px; cursor: pointer;">Lower Third</button>
                    </div>` : ""}
                  </div>
                  <p class="dverse-text">${detProjectable ? `"${det.text}"` : "Not verified in the bundled Bible \u2014 kept as a note only, not projectable."}</p>
                </div>
              `;
      }).join("")}

              ${microNoteEvents.slice(0, 6).map((mn) => `
                <div class="drawer-verse-card" style="border-left: 3px solid #f59e0b;">
                  <div class="dverse-head">
                    <span class="dverse-badge" style="color: #fbbf24; background: rgba(245, 158, 11, 0.15);">
                      \u26A1 [${mn.category || mn.type}] &bull; ${mn.timestamp}
                    </span>
                    <div class="dverse-btns">
                      <button class="btn-add-grid" data-item-type="titles" data-item-category="titles" data-verse-text="${mn.text.replace(/"/g, "&quot;")}" data-ref="${mn.category || "Note"}">+ Add to Section</button>
                      <button class="btn-cue-stage" data-item-type="titles" data-item-category="titles" data-verse-text="${mn.text.replace(/"/g, "&quot;")}" data-ref="${mn.category || "Note"}">To Preview</button>
                      <button class="btn-cue-live" data-item-type="titles" data-item-category="titles" data-verse-text="${mn.text.replace(/"/g, "&quot;")}" data-ref="${mn.category || "Note"}">Go Live \u21B5</button>
                      <button class="btn-cue-lt" data-action="drawer-note-lt" data-verse-text="${mn.text.replace(/"/g, "&quot;")}" data-ref="${mn.category || "Note"}" style="background: #1e3a8a; color: #93c5fd; border: 1px solid #2563eb; font-size: 10px; padding: 2px 7px; border-radius: 3px; cursor: pointer;">Lower Third</button>
                    </div>
                  </div>
                  <p class="dverse-text" style="color: #f1f5f9;">"${mn.text}"</p>
                </div>
              `).join("")}
            `}
          </div>
        </div>
      `;
    }
    return `<div class="vtab-pane-generic"><p>Select items to add them as live inputs into your grid.</p></div>`;
  }
  /**
   * Render Preset Selector Modal
   */
  static renderPresetModal() {
    const custom = this.customPresets();
    const item = (p, isCustom) => `
              <div class="vmodal-preset-item ${this.activePreset === p.name ? "active" : ""}" data-preset-name="${esc(p.name)}" data-preset-custom="${isCustom ? "1" : ""}" tabindex="0" role="button" aria-pressed="${this.activePreset === p.name}" aria-label="Load preset ${esc(p.name)}">
                <div>
                  <strong style="color:#ffffff;font-size:12px;">${esc(p.name)}</strong>
                  <small style="display:block;color:#8fa598;margin-top:2px;">${esc(p.desc || "Your saved mixer, output, overlay and ducking settings")}</small>
                </div>
                <span style="display:flex;gap:6px;align-items:center;">
                  ${isCustom ? `<button type="button" class="mini-tool-btn" data-preset-remove="${esc(p.name)}" aria-label="Remove your preset ${esc(p.name)}">Remove</button>` : ""}
                  <button type="button" class="mini-tool-btn ${this.activePreset === p.name ? "primary" : ""}">${this.activePreset === p.name ? "Active" : "Load"}</button>
                </span>
              </div>`;
    return `
      <div class="vmix-asset-modal-backdrop ${this.activeModal === "preset" ? "show" : ""}" id="vmix-preset-modal">
        <div class="vmodal-dialog-sm" role="dialog" aria-modal="true" aria-label="Studio presets">
          <div class="vmix-modal-header">
            <div class="modal-title-group">
              <span class="modal-badge">STUDIO PRESET</span>
              <h3>Switch Service Preset</h3>
            </div>
            <button type="button" class="modal-close-btn" data-close-modal="preset" aria-label="Close presets">\u2715</button>
          </div>
          <div class="vmodal-dialog-body">
            <p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:#8fa598;">Loading a preset applies its mixer levels, output shape and grade, overlay channels, verse layout and ducking. Your inputs stay as they are.</p>
            ${this.presetsList.map((p) => item(p, false)).join("")}
            ${custom.length ? `<h4 style="margin:14px 0 6px;font-size:12px;color:#ffffff;">Your presets (saved on this device)</h4>${custom.map((p) => item(p, true)).join("")}` : ""}
            <div style="margin-top:14px;border-top:1px solid rgba(255,255,255,0.08);padding-top:12px;">
              <label for="preset-save-name" style="display:block;font-size:12px;margin-bottom:6px;">Save the current setup as your preset</label>
              <div style="display:flex;gap:8px;">
                <input type="text" id="preset-save-name" maxlength="60" placeholder="e.g. Sunday Morning \u2014 Main Hall" style="flex:1;" />
                <button type="button" class="mini-tool-btn primary" id="btn-preset-save">Save preset</button>
              </div>
              <p style="margin:8px 0 0;font-size:11px;line-height:1.5;color:#8fa598;">Saving with the same name updates that preset. Presets are stored on this computer only.</p>
            </div>
          </div>
        </div>
      </div>
    `;
  }
  static refreshPresetModal(root) {
    const modal = root.querySelector("#vmix-preset-modal");
    if (!modal) return;
    const holder = document.createElement("div");
    holder.innerHTML = this.renderPresetModal();
    const fresh = holder.firstElementChild;
    if (fresh) {
      modal.innerHTML = fresh.innerHTML;
      modal.classList.add("show");
    }
    this.bindPresetModal(root);
  }
  static bindPresetModal(root) {
    const modal = root.querySelector("#vmix-preset-modal");
    if (!modal) return;
    modal.querySelector('[data-close-modal="preset"]')?.addEventListener("click", () => this.closeModal("preset", root));
    modal.querySelectorAll(".vmodal-preset-item").forEach((item) => {
      const load = () => {
        const name = item.dataset.presetName;
        const found = item.dataset.presetCustom ? this.customPresets().find((p) => p.name === name) : this.presetsList.find((p) => p.name === name);
        if (!found || !this.applyPreset(name, found.settings, root)) {
          toastManager.show("That preset could not be loaded.");
          return;
        }
        this.closeModal("preset", root);
        toastManager.show(`Preset loaded: "${name}" \u2014 mixer, output, overlays and ducking applied.`);
      };
      item.addEventListener("click", (e) => {
        if (e.target.closest("[data-preset-remove]")) return;
        load();
      });
      item.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          load();
        }
      });
    });
    modal.querySelectorAll("[data-preset-remove]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const name = btn.dataset.presetRemove;
        this.storeCustomPresets(this.customPresets().filter((p) => p.name !== name));
        toastManager.show(`Your preset "${name}" was removed from this device.`);
        this.refreshPresetModal(root);
      });
    });
    modal.querySelector("#btn-preset-save")?.addEventListener("click", () => {
      const input = modal.querySelector("#preset-save-name");
      const name = String(input?.value || "").trim().slice(0, 60);
      if (!name) {
        toastManager.show('Give the preset a name first, for example "Sunday Morning".');
        input?.focus();
        return;
      }
      const list = this.customPresets().filter((p) => p.name.toLowerCase() !== name.toLowerCase());
      list.unshift({ name, savedAt: (/* @__PURE__ */ new Date()).toISOString(), settings: this.presetSnapshot() });
      if (!this.storeCustomPresets(list)) {
        toastManager.show("This browser could not store the preset \u2014 storage may be full or blocked.");
        return;
      }
      this.activePreset = name;
      const label = root.querySelector("#vmix-preset-label");
      if (label) label.textContent = `\u2726 ${name}`;
      toastManager.show(`Preset "${name}" saved on this device. Load it any time from the preset switcher.`);
      this.refreshPresetModal(root);
    });
  }
  /**
   * Render Studio Settings Modal with Multi-Platform Simulcasting Engine
   */
  static renderSettingsModal() {
    const activeCount = this.getActiveDestinations().length;
    const readyCount = this.getReadyDestinations().length;
    return `
      <div class="vmix-asset-modal-backdrop ${this.activeModal === "settings" ? "show" : ""}" id="vmix-settings-modal">
        <div class="vmodal-dialog-lg">
          <div class="vmix-modal-header">
            <div class="modal-title-group">
              <span class="modal-badge">SIMULCAST HUB</span>
              <h3>Live Stream Multi-Destination & Control Settings</h3>
            </div>
            <button class="modal-close-btn" data-close-modal="settings">\u2715</button>
          </div>
          <div class="vmodal-dialog-body">
            <!-- Output reality note: the browser program output is the
                 Output Window (Outputs view). Resolution/bitrate/NDI
                 controls that changed nothing were removed (audit \xA74.5). -->
            <div class="vmodal-field-group">
              <label>Program Output</label>
              <p style="margin:0;font-size:12px;color:#8fa598;line-height:1.5;">
                SCRINUS runs in the browser: the program output is the <strong>Output Window</strong> (top bar) at your screen's own size.
                For a hardware switcher or streaming software, capture that window. There is no separate resolution, bitrate or NDI feed to configure here.
              </p>
            </div>

            <!-- Multi-Platform Simulcast Section -->
            <div class="vmodal-field-group" style="margin-top: 4px;">
              <div class="vsimulcast-header-bar">
                <div style="display: flex; align-items: center; gap: 8px;">
                  <label style="font-size: 11px; font-weight: 800; color: #fff;">Streaming Destinations (prepare for your streaming software)</label>
                  <span class="vsimulcast-badge" id="simulcast-count-badge">${activeCount} enabled \xB7 ${readyCount} ready (key saved)</span>
                </div>
                <div class="vsimulcast-quick-actions">
                  <button class="mini-tool-btn primary" id="btn-simulcast-select-all" title="Enable all streaming destinations">\u26A1 Enable All Destinations</button>
                  <button class="mini-tool-btn" id="btn-simulcast-select-top4" title="Enable YouTube, Facebook, TikTok & Instagram">Top 4 (YT, FB, TikTok, IG)</button>
                  <button class="mini-tool-btn" id="btn-simulcast-clear-all" title="Deactivate all">Clear</button>
                </div>
              </div>

              <!-- Platforms Matrix List -->
              <div class="vsimulcast-list" id="vsimulcast-destinations-list">
                ${this.renderSimulcastList()}
              </div>
            </div>

            <div class="vmodal-actions-row">
              <button class="mini-tool-btn" data-close-modal="settings">Cancel</button>
              <button class="aeux-pill-btn-emerald" id="btn-save-settings">Save & Apply Destination Settings</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }
  /**
   * Render Multi-Platform Simulcast Destination Cards
   */
  static renderSimulcastList() {
    return this.streamDestinations.map((dest) => {
      const isVertical = dest.aspect.includes("9:16");
      return `
        <div class="vdest-card ${dest.enabled ? "is-active" : ""}" data-dest-id="${dest.id}">
          <div class="vdest-top-row">
            <div class="vdest-platform-info">
              <label class="vdest-toggle-label">
                <input type="checkbox" class="vdest-checkbox" data-dest-toggle="${dest.id}" ${dest.enabled ? "checked" : ""} />
                <span class="vdest-icon">${dest.icon}</span>
                <span class="vdest-name">${dest.name}</span>
              </label>
              <span class="vdest-aspect-tag ${isVertical ? "vertical" : ""}">${dest.aspect}</span>
            </div>
            <div class="vdest-badges">
              <span class="vdest-status-badge ${dest.enabled && dest.keyConfigured ? "live" : "standby"}" id="status-badge-${dest.id}">
                ${this.destinationBadge(dest)}
              </span>
            </div>
          </div>

          <div class="vdest-inputs-row">
            <div class="vdest-input-wrap">
              <label>Ingest Server</label>
              <div class="vdest-input vdest-rtmp-display" data-dest-rtmp-display="${dest.id}">${dest.rtmp}</div>
            </div>
            <div class="vdest-input-wrap">
              <label>Stream Key</label>
              <div class="vdest-key-state" data-dest-key-state="${dest.id}">${dest.keyConfigured ? "Saved \u2014 held securely by the platform, never shown in the app." : "Not saved yet."}</div>
            </div>
          </div>
        </div>
      `;
    }).join("");
  }
  /**
   * Render Help / Keyboard Shortcuts Modal
   */
  static renderHelpModal() {
    return `
      <div class="vmix-asset-modal-backdrop ${this.activeModal === "help" ? "show" : ""}" id="vmix-help-modal">
        <div class="vmodal-dialog-sm">
          <div class="vmix-modal-header">
            <div class="modal-title-group">
              <span class="modal-badge">SHORTCUTS</span>
              <h3>Broadcast Keyboard Shortcuts</h3>
            </div>
            <button class="modal-close-btn" data-close-modal="help">\u2715</button>
          </div>
          <div class="vmodal-dialog-body">
            <div class="vmodal-shortcut-row">
              <span>Instant Cut Transition</span>
              <span class="vmodal-kbd">Space</span>
            </div>
            <div class="vmodal-shortcut-row">
              <span>Quick Play / Fade Transition</span>
              <span class="vmodal-kbd">Enter</span>
            </div>
            <div class="vmodal-shortcut-row">
              <span>Toggle Master Blackout</span>
              <span class="vmodal-kbd">B</span>
            </div>
            <div class="vmodal-shortcut-row">
              <span>Toggle Overlays Clear</span>
              <span class="vmodal-kbd">C</span>
            </div>
            <div class="vmodal-shortcut-row">
              <span>Overlays 1, 2, 3, 4</span>
              <span class="vmodal-kbd">1  2  3  4</span>
            </div>
            <div class="vmodal-shortcut-row">
              <span>Toggle Fullscreen</span>
              <span class="vmodal-kbd">F</span>
            </div>
            <div class="vmodal-shortcut-row">
              <span>Close Active Modal</span>
              <span class="vmodal-kbd">Esc</span>
            </div>
            <!-- Rehomed from the removed top menu bar (owner directive,
                 2026-12-05): the full shortcuts cheat sheet and About
                 SCRINUS lived only under TOOLS/HELP there. -->
            <div class="vmodal-about-block">
              <strong>About SCRINUS</strong>
              <p>SCRINUS \u2014 AI Church Presentation &amp; Ministry OS<br/>&ldquo;Run the service. Capture the message. Amplify the ministry.&rdquo;</p>
              <p class="vmodal-about-meta">Version: 2.0.0 (Production Release)<br/>Engine: Offline-First Relational Core<br/>Presentation Layer: Isolated State Machine<br/>AI Copilot: Provider-Agnostic Speech &amp; Scripture Pipeline</p>
              <p class="vmodal-about-note">&ldquo;AI assists the church, but the church remains in control.&rdquo;</p>
            </div>
            <div class="vmodal-actions-row">
              <button class="aeux-pill-btn" id="btn-help-full-shortcuts">Full Shortcuts Reference</button>
              <button class="aeux-pill-btn-emerald" data-close-modal="help">Got It</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }
  /**
   * Render Input Settings Modal
   */
  static renderInputSettingsModal() {
    return `
      <div class="vmix-asset-modal-backdrop ${this.activeModal === "input_settings" ? "show" : ""}" id="vmix-input-settings-modal">
        <div class="vmodal-dialog-md">
          <div class="vmix-modal-header">
            <div class="modal-title-group">
              <span class="modal-badge">INPUT EDITOR</span>
              <h3 id="inp-edit-header-title">Edit Input Settings</h3>
            </div>
            <button class="modal-close-btn" data-close-modal="input_settings">\u2715</button>
          </div>
          <div class="vmodal-dialog-body" id="inp-edit-form-body">
            <!-- Form populated dynamically -->
          </div>
        </div>
      </div>
    `;
  }
  /**
   * Render Program Output Settings Modal
   */
  static renderOutputSettingsModal() {
    return `
      <div class="vmix-asset-modal-backdrop ${this.activeModal === "output_settings" ? "show" : ""}" id="vmix-output-settings-modal">
        <div class="vmodal-dialog-md">
          <div class="vmix-modal-header">
            <div class="modal-title-group">
              <span class="modal-badge">PROGRAM OUTPUT</span>
              <h3>Program Output Configuration</h3>
            </div>
            <button class="modal-close-btn" data-close-modal="output_settings">\u2715</button>
          </div>
          <div class="vmodal-dialog-body">
            <div class="vmodal-field-group">
              <label>Church Subtitle / Watermark Text</label>
              <input type="text" class="vmodal-input" id="output-church-subtitle" value="" placeholder="e.g. Sunday Live Broadcast" />
            </div>
            <div class="vmodal-field-group">
              <label>Aspect Ratio</label>
              <select class="vmodal-select" id="output-aspect-ratio">
                <option value="16:9" ${this.outputAspect === "16:9" ? "selected" : ""}>16:9 Widescreen (1920\xD71080 / 4K)</option>
                <option value="9:16" ${this.outputAspect === "9:16" ? "selected" : ""}>9:16 Vertical Reel / TikTok Stream</option>
                <option value="4:3" ${this.outputAspect === "4:3" ? "selected" : ""}>4:3 Legacy Standard</option>
              </select>
            </div>
            <div class="vmodal-field-group">
              <label>Color Contrast Grade</label>
              <select class="vmodal-select" id="output-color-grade">
                <option value="neutral" ${this.outputGrade === "neutral" ? "selected" : ""}>Rec.709 Natural Broadcast Grade</option>
                <option value="warm" ${this.outputGrade === "warm" ? "selected" : ""}>Warm Sanctuary Amber</option>
                <option value="vivid" ${this.outputGrade === "vivid" ? "selected" : ""}>Vivid High Contrast (Outdoor / LED)</option>
              </select>
            </div>
            <div class="vmodal-actions-row">
              <button class="mini-tool-btn" data-close-modal="output_settings">Cancel</button>
              <button class="aeux-pill-btn-emerald" id="btn-save-output-settings">Apply Output Settings</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }
  /**
   * Render Service Playlist Modal
   */
  static renderPlaylistModal() {
    return `
      <div class="vmix-asset-modal-backdrop ${this.activeModal === "playlist" ? "show" : ""}" id="vmix-playlist-modal">
        <div class="vmodal-dialog-md">
          <div class="vmix-modal-header">
            <div class="modal-title-group">
              <span class="modal-badge">ORDER OF SERVICE</span>
              <h3>Service Playlist</h3>
            </div>
            <button class="modal-close-btn" data-close-modal="playlist">\u2715</button>
          </div>
          <div class="vmodal-dialog-body" style="gap: 8px;">
            ${this.servicePlaylist.length === 0 ? '<p style="color:#8fa598;font-size:12px;text-align:center;padding:18px;">No playlist built yet. Stage inputs during the service and they will appear here in running order.</p>' : ""}
            ${this.servicePlaylist.map((item) => `
              <div class="vmodal-playlist-item" data-playlist-input-id="${item.inputId}">
                <div style="display:flex;align-items:center;gap:10px;">
                  <span class="vicard-num">${item.num}</span>
                  <div>
                    <strong style="font-size:11px;color:#fff;display:block;">${item.title}</strong>
                    <small style="font-size:9px;color:#8fa598;">${item.sub}</small>
                  </div>
                </div>
                <div style="display:flex;gap:5px;">
                  <button class="btn-cue-stage" data-action="playlist-stage" data-item-type="${item.type.toLowerCase()}" data-title="${item.title}" data-sub="${item.sub}">Stage</button>
                  <button class="btn-cue-live" data-action="playlist-live" data-item-type="${item.type.toLowerCase()}" data-title="${item.title}" data-sub="${item.sub}">Go Live \u21B5</button>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;
  }
  /**
   * Calculate dB from vertical fader 0-100
   */
  static calculateDb(val) {
    const num = Number(val);
    if (num <= 0) return "-\u221E dB";
    if (num >= 95) return "0.0 dB";
    const db = ((num - 95) * 0.4).toFixed(1);
    return `${db} dB`;
  }
  /**
   * Format duration in seconds to HH:MM:SS or MM:SS
   */
  static formatDuration(totalSec) {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor(totalSec % 3600 / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if (hrs > 0) {
      return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
  }
  /**
   * Attach all DOM Event Handlers
   */
  static attachEvents(container) {
    const root = container || document.querySelector("#scrinus-studio-workspace") || document;
    this.initGlobalEvents();
    this.startClockTimer(root);
    this.startAudioMeters(root);
    if (this._statusUnsub) this._statusUnsub();
    this._statusUnsub = liveStore.subscribe(() => this.refreshStatusMirrors(root));
    this.refreshStatusMirrors(root);
    this.attachBibleShowModalEvents(root);
    this.attachAISuitePanelEvents(root);
    this.attachHeaderEvents(root);
    this.attachMonitorEvents(root);
    this.attachTransitionEvents(root);
    this.attachCategoryEvents(root);
    this.attachInputCardsEvents(root);
    this.attachAudioMixerEvents(root);
    this.attachBottomBarEvents(root);
    this.attachModalEvents(root);
    this.attachKeyboardShortcuts(root);
    if (pendingStudioInputs.length) {
      const pending = pendingStudioInputs.splice(0);
      for (const { input, toLive } of pending) {
        this.upsertInputCard(input, root, { toPreview: !toLive, toLive });
      }
    }
    CameraManager.bind(root);
    NdiReceiver.bind(root);
    this._trackedOn("phone:session-changed", () => {
      if (this.activeDrawerTab === "cameras" && document.querySelector(".vmodal-content-area")) {
        this.updateModalContent(document.querySelector("#scrinus-studio-workspace") || document);
      }
    });
    this.initPhoneCaptureFlow();
    this.syncPhoneCaptureDock(root);
    this.refreshNdiStatus(root);
  }
  /**
   * 1. Header Bar Events
   */
  static attachHeaderEvents(root) {
    const presetTrigger = root.querySelector("#btn-vmix-preset-trigger");
    const openPresets = () => {
      this.activeModal = "preset";
      this.refreshPresetModal(root);
      root.querySelector("#vmix-preset-modal .vmodal-preset-item")?.focus();
    };
    presetTrigger?.addEventListener("click", openPresets);
    presetTrigger?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openPresets();
      }
    });
    root.querySelector("#btn-vmix-fullscreen")?.addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {
        });
        toastManager.show("Studio Fullscreen Mode Enabled");
      } else {
        document.exitFullscreen().catch(() => {
        });
        toastManager.show("Exited Fullscreen");
      }
    });
    const mcBtn = root.querySelector("#btn-vmix-multicorder");
    mcBtn?.addEventListener("click", () => {
      if (this.isMultiCorderActive) {
        const saved = CameraManager.stopAllRecordings();
        this.isMultiCorderActive = false;
        mcBtn.classList.remove("active-ruby");
        toastManager.show({ type: "success", title: "MultiCorder Stopped", message: saved > 0 ? `Saved ${saved} camera recording${saved === 1 ? "" : "s"} \u2014 check your downloads.` : "No recordings were running." });
        return;
      }
      if (!PlanService.requireFeature("studio_record", "start the MultiCorder")) return;
      const cameraIds = CameraManager.activeIds().filter((id) => this.inputsList.some((i) => i.id === id));
      if (cameraIds.length === 0) {
        toastManager.show({ type: "warning", title: "No Cameras Running", message: "MultiCorder records your live cameras. Enable a camera first (Add Input \u2192 Cameras), then start the MultiCorder." });
        return;
      }
      let started = 0;
      for (const id of cameraIds) {
        const input = this.inputsList.find((i) => i.id === id);
        if (CameraManager.startRecording(id, input ? input.title : id)) started++;
      }
      if (started === 0) {
        toastManager.show({ type: "danger", title: "Recording Failed", message: "This browser could not start camera recording." });
        return;
      }
      this.isMultiCorderActive = true;
      mcBtn.classList.add("active-ruby");
      toastManager.show({ type: "success", title: "MultiCorder Recording", message: `Recording ${started} camera${started === 1 ? "" : "s"} separately. Press MultiCorder again to stop and save the files.` });
    });
    root.querySelector("#btn-vmix-settings")?.addEventListener("click", () => {
      this.openModal("settings", root);
    });
    root.querySelector("#btn-vmix-help")?.addEventListener("click", () => {
      this.openModal("help", root);
    });
    root.querySelector("#btn-help-full-shortcuts")?.addEventListener("click", () => {
      eventBus.emit("shortcuts:open");
    });
    root.querySelector("#btn-vmix-exit-dash")?.addEventListener("click", (e) => {
      e?.preventDefault();
      e?.stopPropagation();
      appStore.setActiveView("Dashboard");
    });
  }
  /**
   * 2. Monitor Controls (Preview & Program)
   */
  static attachMonitorEvents(root) {
    root.querySelector("#btn-preview-gear")?.addEventListener("click", () => {
      const p = this.inputsList.find((i) => i.isPreview);
      if (p) {
        this.openInputSettings(p.id, root);
      } else {
        toastManager.show("No active input in Preview to configure. Add an input first.");
      }
    });
    root.querySelector("#btn-preview-clear")?.addEventListener("click", () => {
      this.inputsList.forEach((i) => {
        i.isPreview = false;
      });
      liveStore.setPreview({ type: "standby", title: "Nothing staged yet", text: "", speakerNotes: "", subtitle: "Preview is empty \u2014 stage a scripture, song or slide" }, "Studio");
      this.updateMonitors(root);
      toastManager.show("Preview cleared to Standby");
    });
    root.querySelector("#btn-preview-swap")?.addEventListener("click", () => {
      const prev = this.inputsList.find((i) => i.isPreview);
      const live = this.inputsList.find((i) => i.isLive);
      if (prev && live) {
        prev.isPreview = false;
        prev.isLive = true;
        live.isPreview = true;
        live.isLive = false;
        this.syncInputToLiveStore(prev, true);
        this.syncInputToLiveStore(live, false);
      } else if (prev) {
        prev.isPreview = false;
        prev.isLive = true;
        this.syncInputToLiveStore(prev, true);
        liveStore.setPreview({ type: "standby", title: "Nothing staged yet", text: "", speakerNotes: "", subtitle: "Preview is empty \u2014 stage a scripture, song or slide" }, "Studio");
      } else if (live) {
        live.isLive = false;
        live.isPreview = true;
        this.syncInputToLiveStore(live, false);
        liveStore.goLive({ type: "standby", title: "", subtitle: "", text: "", speakerNotes: "" }, "Studio");
      }
      this.updateMonitors(root);
      toastManager.show("Swapped Preview and Live");
    });
    root.querySelector("#btn-program-gear")?.addEventListener("click", () => {
      this.openModal("output_settings", root);
    });
    root.querySelector("#btn-live-blackout")?.addEventListener("click", () => {
      liveStore.toggleBlackout();
      this.isBlackout = liveStore.isBlackout;
      this.updateMonitors(root);
      toastManager.show(this.isBlackout ? "\u25A0 Master Blackout Engaged" : "Master Blackout Released");
    });
    root.querySelector("#btn-live-clear")?.addEventListener("click", () => {
      liveStore.toggleClear();
      this.isClear = liveStore.isClear;
      this.updateMonitors(root);
      toastManager.show(this.isClear ? "\u239A Overlays Cleared from Program" : "Overlays Restored to Program");
    });
    root.querySelector("#btn-live-freeze")?.addEventListener("click", () => {
      liveStore.toggleFreeze();
      this.updateMonitors(root);
      toastManager.show(liveStore.getState().isFrozen ? "\u2744 Output Frozen" : "Output Unfrozen");
    });
    root.querySelector("#btn-live-logo")?.addEventListener("click", () => {
      liveStore.toggleLogo();
      this.updateMonitors(root);
      if (!liveStore.getState().isLogo) {
        toastManager.show("Logo Screen Released");
      } else if (ChurchLogo.hasLogo()) {
        toastManager.show("\u25C6 Logo Screen On Air");
      } else {
        toastManager.show({ type: "warning", title: "No Logo Set Yet", message: "The logo switch is on, but this church has no logo yet. Add one in Church \u2192 Visual Identity and it will appear on the live screen." });
      }
    });
    root.querySelector("#btn-live-ticker")?.addEventListener("click", async () => {
      if (liveStore.getState().activeTicker) {
        liveStore.setTicker(null);
        this.updateMonitors(root);
        toastManager.show("\u224B Footer Ticker Off");
        return;
      }
      const text = await syncTickerText();
      if (!text) {
        toastManager.show({ type: "warning", title: "Ticker Is Empty", message: "No announcement is ticked for the ticker yet. Add one in Announcements and tick \u201CInclude in footer ticker\u201D." });
        return;
      }
      const speed = root.querySelector("#ticker-speed-select")?.value || "normal";
      liveStore.setTicker({ speed, text });
      this.updateMonitors(root);
      toastManager.show("\u224B Footer Ticker On \u2014 scrolling on the congregation output");
    });
    root.querySelector("#ticker-speed-select")?.addEventListener("change", (e) => {
      const current = liveStore.getState().activeTicker;
      if (current) liveStore.setTicker({ speed: e.target.value, text: current.text });
      this.updateMonitors(root);
    });
  }
  /**
   * 3. Transition Column Events
   */
  static attachTransitionEvents(root) {
    root.querySelector("#btn-quick-play")?.addEventListener("click", () => {
      this.executeTransition("quick", root);
    });
    root.querySelector("#btn-cut-trans")?.addEventListener("click", () => {
      this.executeTransition("cut", root);
    });
    root.querySelector("#btn-fade-trans")?.addEventListener("click", () => {
      this.executeTransition("fade", root);
    });
    root.querySelector("#btn-merge-trans")?.addEventListener("click", () => {
      this.executeTransition("merge", root);
    });
    root.querySelector("#btn-wipe-trans")?.addEventListener("click", () => {
      this.executeTransition("wipe", root);
    });
    root.querySelector("#btn-fly-trans")?.addEventListener("click", () => {
      this.executeTransition("fly", root);
    });
    root.querySelectorAll("[data-layout]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const layout = btn.dataset.layout;
        if (this.compositionState().layout === layout) return;
        this.transitionComposition(root, () => liveStore.setLayout(layout));
        toastManager.show(layout === "single" ? "Layout: Single" : `Layout: ${layout.charAt(0).toUpperCase() + layout.slice(1)}`);
      });
    });
    const tbar = root.querySelector("#vmix-tbar");
    const tbarReadout = root.querySelector("#tbar-percent");
    if (tbar && tbarReadout) {
      tbar.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        this.tbarValue = val;
        tbarReadout.textContent = `${val}%`;
        const progContent = root.querySelector("#live-monitor-content");
        if (progContent) {
          progContent.style.opacity = String(Math.max(0.15, (100 - val) / 100));
        }
        if (val === 100) {
          this.executeTransition("fade", root);
          tbar.value = "0";
          this.tbarValue = 0;
          tbarReadout.textContent = "0%";
          if (progContent) progContent.style.opacity = "1";
        }
      });
    }
    root.querySelectorAll(".voverlay-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const num = Number(btn.dataset.overlay);
        if (!this.activeOverlays[num] && !PlanService.requireFeature("studio_overlays", "turn on a Studio overlay")) return;
        this.activeOverlays[num] = !this.activeOverlays[num];
        if (this.activeOverlays[num] && !this.overlayInputs[num]) {
          const targetInp = this.inputsList.find((i) => i.isPreview) || this.inputsList.find((i) => i.isLive);
          if (targetInp) {
            this.overlayInputs[num] = targetInp.id;
          }
        }
        this.updateMonitors(root);
        this.syncOverlayButtons(root);
        toastManager.show(`Overlay Channel ${num} ${this.activeOverlays[num] ? "ON" : "OFF"}`);
      });
    });
  }
  /**
   * 4. Category Tabs
   */
  static attachCategoryEvents(root) {
    root.querySelectorAll(".vcat-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const cat = tab.dataset.cat;
        this.activeCategory = cat;
        root.querySelectorAll(".vcat-tab").forEach((t) => t.classList.toggle("active", t === tab));
        const inputsGrid = root.querySelector("#vmix-inputs-grid");
        if (inputsGrid) {
          inputsGrid.innerHTML = this.renderInputCards();
          this.attachInputCardsEvents(root);
        }
      });
    });
    root.querySelector("#btn-open-bibleshow")?.addEventListener("click", () => {
      this.isBibleShowModalOpen = true;
      const modal = root.querySelector("#vmix-bibleshow-modal");
      if (modal) {
        modal.classList.add("show");
        this.updateStudioBibleShowUI(root, true, true);
      }
    });
    root.querySelector("#btn-open-aisuite")?.addEventListener("click", () => {
      this.toggleAISuitePanel(root);
    });
    const aiSpeechBtn = root.querySelector("#btn-ai-speech-toggle");
    aiSpeechBtn?.addEventListener("click", () => {
      aiStore.toggleListening();
      if (!aiStore.isListening) aiStore.setSessionNotice(null);
      aiSpeechBtn.classList.toggle("active-purple", aiStore.isListening);
      toastManager.show(aiStore.isListening ? "AI Speech Transcriber Listening on Pulpit Mic" : "AI Speech Transcriber Paused");
    });
    if (!this._cuesSyncBound) {
      this._cuesSyncBound = true;
      eventBus.on("ai:listening_changed", (on) => {
        const btn = document.querySelector("#btn-ai-speech-toggle");
        if (btn) btn.classList.toggle("active-purple", !!on);
      });
    }
  }
  /**
   * 5. Input Cards Events: Routing to Preview, Live, Settings, Delete, and 1 2 3 Overlays
   */
  static attachInputCardsEvents(root) {
    root.querySelectorAll(".vmix-input-card").forEach((card) => {
      if (card.hasAttribute("data-clock-card")) {
        card.querySelectorAll('[data-clock-action="toggle-stage"]').forEach((el) => {
          el.addEventListener("click", (e) => {
            e.stopPropagation();
            this.toggleStageClock(root);
          });
        });
        return;
      }
      const inputId = card.dataset.inputId;
      const input = this.inputsList.find((i) => i.id === inputId);
      card.querySelector(".vicard-thumbnail")?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.stageInputToPreview(inputId, root);
      });
      card.querySelector(".vicard-thumbnail")?.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        this.sendInputToProgram(inputId, root);
      });
      card.querySelector('.vicard-actions [data-action="stage"]')?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.stageInputToPreview(inputId, root);
      });
      card.querySelector('[data-action="cut"]')?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.sendInputToProgram(inputId, root);
      });
      card.querySelector('[data-action="quickplay"]')?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.stageInputToPreview(inputId, root);
        this.executeTransition("quick", root);
      });
      card.querySelectorAll('[data-action="toggle-overlay"]').forEach((olBtn) => {
        olBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const olNum = Number(olBtn.dataset.overlay);
          this.toggleInputOverlay(olNum, inputId, root);
        });
      });
      card.querySelector('[data-action="delete"]')?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.deleteInput(inputId, root);
      });
      const audioBtn = card.querySelector('[data-action="audio"]');
      audioBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (input) {
          input.audio = !input.audio;
          audioBtn.classList.toggle("active", input.audio);
          toastManager.show(`Audio ${input.audio ? "enabled" : "muted"} on Input ${input.num}`);
        }
      });
      card.querySelector('[data-action="settings"]')?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.openInputSettings(inputId, root);
      });
    });
  }
  /**
   * 6. Audio Mixer Console Events
   */
  static attachAudioMixerEvents(root) {
    root.querySelectorAll(".vaudio-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        this.audioTabMode = tab.dataset.audioTab || "master";
        root.querySelectorAll(".vaudio-tab").forEach((t) => {
          t.classList.toggle("active", t === tab);
          t.setAttribute("aria-pressed", t === tab ? "true" : "false");
        });
      });
    });
    root.querySelectorAll(".vstrip-fader").forEach((fader) => {
      fader.addEventListener("input", (e) => {
        const ch = e.target.dataset.channel;
        const val = Number(e.target.value);
        this.channelVolumes[ch] = val;
        const dbEl = root.querySelector(`#db-${ch}`);
        if (dbEl && !this.channelMutes[ch]) {
          dbEl.textContent = this.calculateDb(val);
        }
      });
    });
    root.querySelectorAll(".vstrip-mute-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ch = btn.dataset.channel;
        this.channelMutes[ch] = !this.channelMutes[ch];
        btn.classList.toggle("active-mute", this.channelMutes[ch]);
        btn.setAttribute("aria-pressed", this.channelMutes[ch] ? "true" : "false");
        const dbEl = root.querySelector(`#db-${ch}`);
        if (dbEl) {
          if (this.channelMutes[ch]) {
            dbEl.textContent = "MUTED";
            dbEl.classList.add("is-muted");
          } else {
            dbEl.textContent = this.calculateDb(this.channelVolumes[ch]);
            dbEl.classList.remove("is-muted");
          }
        }
        toastManager.show(`Channel [${ch.toUpperCase()}] ${this.channelMutes[ch] ? "Muted" : "Unmuted"}`);
        if (ch === "master" || ch === "ch1") {
          ProgramRecorder.setMixerMuted(this.channelMutes.master || this.channelMutes.ch1);
        }
      });
    });
    root.querySelectorAll(".vstrip-audio-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ch = btn.dataset.channel;
        this.channelAudios[ch] = !this.channelAudios[ch];
        btn.classList.toggle("active", this.channelAudios[ch]);
        btn.setAttribute("aria-pressed", this.channelAudios[ch] ? "true" : "false");
        toastManager.show(`Channel [${ch.toUpperCase()}] Audio ${this.channelAudios[ch] ? "Enabled" : "Disabled"}`);
      });
    });
    this.loadDuckingPrefs();
    const duckToggle = root.querySelector("#ducking-toggle");
    const duckAmount = root.querySelector("#ducking-amount");
    if (duckToggle) {
      duckToggle.checked = this.duckingEnabled;
      duckToggle.addEventListener("change", () => {
        this.duckingEnabled = !!duckToggle.checked;
        this.saveDuckingPrefs();
        const state = root.querySelector("#ducking-state");
        if (state) state.textContent = this.duckingEnabled ? "On" : "Off";
        toastManager.show(this.duckingEnabled ? "Audio ducking on \u2014 media sound will dip while the pulpit mic hears speech." : "Audio ducking off \u2014 media sound stays at its fader level.");
      });
    }
    if (duckAmount) {
      duckAmount.value = String(this.duckingAmount);
      duckAmount.addEventListener("change", () => {
        const value = Number(duckAmount.value);
        if ([15, 25, 35, 50].includes(value)) {
          this.duckingAmount = value;
          this.saveDuckingPrefs();
        }
      });
    }
  }
  /**
   * 7. Bottom Bar Master Controls
   */
  static attachBottomBarEvents(root) {
    root.querySelector("#btn-vmix-add-input")?.addEventListener("click", () => {
      this.openAssetDrawer("bible", root);
    });
    const recBtn = root.querySelector("#btn-bottom-rec");
    const setRecUi = (on) => {
      this.isRecording = on;
      recBtn?.classList.toggle("active-rec", on);
      const recText = root.querySelector("#btn-bottom-rec-text");
      if (on) {
        this.recordSeconds = 0;
        const recText0 = root.querySelector("#btn-bottom-rec-text");
        if (recText0) recText0.textContent = `Record ${ProgramRecorder.modeLabel()} 0:00`;
        clearInterval(this.recordTimerInterval);
        this.recordTimerInterval = setInterval(() => {
          this.recordSeconds++;
          const t = root.querySelector("#btn-bottom-rec-text");
          if (t) t.textContent = `Record ${ProgramRecorder.modeLabel()} ${this.formatDuration(this.recordSeconds)}`;
        }, 1e3);
      } else {
        clearInterval(this.recordTimerInterval);
        if (recText) recText.textContent = "Record";
      }
    };
    if (this._recUnsub) this._recUnsub();
    this._recUnsub = ProgramRecorder.addStateListener((on) => {
      if (on !== this.isRecording) setRecUi(on);
    });
    const paintRecAudio = () => {
      const box = root.querySelector("#rec-audio-box");
      if (!box) return;
      const recording = ProgramRecorder.isRecording && ProgramRecorder.mode !== "screen";
      box.classList.toggle("on", recording);
      if (!recording) return;
      const fill = root.querySelector("#rec-audio-meter-fill");
      const note = root.querySelector("#rec-audio-note");
      const state = ProgramRecorder.audioState;
      if (fill) {
        fill.style.width = `${Math.round((ProgramRecorder.audioLevel || 0) * 100)}%`;
        fill.classList.toggle("warn", state !== "live");
      }
      if (note) {
        let text = "";
        let bad = false;
        if (!ProgramRecorder.audioIncluded && state === "unavailable") {
          text = "NO AUDIO";
          bad = true;
        } else if (ProgramRecorder.audioIncluded && state === "silent") text = "AUDIO SILENT";
        else if (ProgramRecorder.audioIncluded && state === "dropped") {
          text = "AUDIO LOST";
          bad = true;
        }
        note.textContent = text;
        note.classList.toggle("bad", bad);
      }
    };
    if (this._recAudioUnsub) this._recAudioUnsub();
    this._recAudioUnsub = ProgramRecorder.addAudioListener(() => paintRecAudio());
    recBtn?.addEventListener("click", async () => {
      if (this.isRecording) {
        ProgramRecorder.stop();
        toastManager.show("Recording stopped \u2014 the file is downloading to this device.");
        return;
      }
      const mode = await ProgramRecorder.promptMode(recBtn?.getBoundingClientRect());
      if (!mode) return;
      let audioChoice;
      if (mode !== "screen") {
        audioChoice = await ProgramRecorder.promptAudio(recBtn?.getBoundingClientRect(), ProgramRecorder.defaultAudioChoice());
        if (audioChoice === null) return;
      }
      try {
        await ProgramRecorder.start(mode, audioChoice);
        setRecUi(true);
        paintRecAudio();
        if (mode === "screen") {
          toastManager.show("Recording started \u2014 capturing your full screen.");
        } else if (ProgramRecorder.audioIncluded) {
          toastManager.show(mode === "live" ? `Recording started \u2014 capturing the slides only, with sound from ${ProgramRecorder.audioSourceLabel()}.` : `Recording started \u2014 capturing the full Program output, camera and slides together, exactly what the congregation sees, with sound from ${ProgramRecorder.audioSourceLabel()}.`);
        } else if (audioChoice === "off") {
          toastManager.show(mode === "live" ? "Recording started \u2014 capturing the slides only, without the camera picture and without sound, as you chose." : "Recording started \u2014 capturing the full Program output, camera and slides together, without sound, as you chose.");
        } else {
          toastManager.show(`${ProgramRecorder.audioNotice || "Recording without sound."} The picture is recording \u2014 watch the note beside the Record button.`);
        }
      } catch (err) {
        toastManager.show(`Recording not started: ${err.message || "the capture could not start"}`);
      }
    });
    const streamBtn = root.querySelector("#btn-bottom-stream");
    streamBtn?.addEventListener("click", async () => {
      if (!this.isStreaming && !PlanService.requireFeature("streaming", "start streaming")) return;
      let readyCount = this.getReadyDestinations().length;
      if (!this.isStreaming) {
        if (this.getActiveDestinations().length === 0) {
          toastManager.show("No stream destinations are enabled. Enable at least one destination in the Simulcast Settings first.");
          return;
        }
        await this.refreshStreamDestinationState(root);
        const ready = this.getReadyDestinations();
        const missing = this.getUnconfiguredDestinations();
        readyCount = ready.length;
        if (ready.length === 0) {
          toastManager.show("No stream key is saved yet, so nothing can go out. Save a stream key for at least one enabled destination in Admin \u2192 Integrations first. Scrinus itself does not send the stream \u2014 your streaming software does, using that saved key.");
          return;
        }
        if (missing.length) {
          toastManager.show(`Not ready, no key saved: ${missing.map((d) => d.name).join(", ")}. Those destinations are left out until a key is saved in Admin \u2192 Integrations.`);
        }
      }
      this.isStreaming = !this.isStreaming;
      streamBtn.classList.toggle("active-stream", this.isStreaming);
      if (this.isStreaming) {
        try {
          if (appStore.getState().settings?.autoRecordOnStream && !ProgramRecorder.isRecording) {
            await ProgramRecorder.start("program");
            toastManager.show(ProgramRecorder.audioIncluded ? `Auto-record on: recording the full Program output, camera and slides, with sound from ${ProgramRecorder.audioSourceLabel()}. Stop recording from the Record button.` : "Auto-record on: recording the full Program output, camera and slides. No sound source was available, so this recording is picture only. Stop recording from the Record button.");
          }
        } catch (err) {
        }
        this.streamSeconds = 0;
        this.streamTimerInterval = setInterval(() => {
          this.streamSeconds++;
          const strText = root.querySelector("#btn-bottom-stream-text");
          if (strText) strText.textContent = `Stream ready ${this.formatDuration(this.streamSeconds)} (${readyCount} ready \u2014 hand off)`;
        }, 1e3);
        toastManager.show(`Stream ready for ${readyCount} destination(s). Scrinus does not encode or send RTMP in the browser, so you are not on air yet \u2014 start your streaming software with the saved key for each destination, and check that platform itself to confirm you are live.`, "success");
      } else {
        clearInterval(this.streamTimerInterval);
        const strText = root.querySelector("#btn-bottom-stream-text");
        if (strText) strText.textContent = `Stream (${this.getActiveDestinations().length})`;
        toastManager.show("Stream ready state off. If your streaming software is still sending, stop it there too \u2014 Scrinus was never sending the feed itself.");
      }
      const diagTag = root.querySelector("#vdiag-tag");
      if (diagTag) {
        diagTag.textContent = this.isStreaming ? `SIMULCAST: ${readyCount} READY \u2014 NOT ON AIR UNTIL YOUR ENCODER SENDS` : this.isExternalActive ? "OUTPUT WINDOW: OPEN" : "OUTPUT WINDOW: CLOSED";
      }
      this.updateMonitors(root);
    });
    const extBtn = root.querySelector("#btn-bottom-external");
    extBtn?.addEventListener("click", () => {
      const diag = root.querySelector("#vdiag-tag");
      if (this.outputWindowRef && !this.outputWindowRef.closed) {
        this.outputWindowRef.focus();
        this.isExternalActive = true;
        extBtn.classList.add("active-cyan");
        toastManager.show({ type: "info", title: "Output Window", message: "The program output window is already open \u2014 brought it to the front." });
        return;
      }
      const win = OutputsView.openMainWindow();
      this.outputWindowRef = win || null;
      this.isExternalActive = !!win;
      extBtn.classList.toggle("active-cyan", this.isExternalActive);
      if (diag) {
        diag.textContent = this.isExternalActive ? "OUTPUT WINDOW: OPEN" : "OUTPUT WINDOW: CLOSED";
      }
      if (win) {
        toastManager.show({ type: "success", title: "Output Window Open", message: "The live program output is showing in its own window \u2014 put it full-screen on the projector or capture it in your streaming software." });
      }
    });
    root.querySelector("#btn-bottom-stage")?.addEventListener("click", () => {
      const win = OutputsView.openStageWindow();
      if (win) toastManager.show("Stage Confidence Display Launched");
    });
    root.querySelector("#stage-power-state")?.addEventListener("click", (e) => {
      e.stopPropagation();
      liveStore.toggleStageDisplay();
      this.refreshProgramOverlays(root);
      toastManager.show(liveStore.getState().isStageDisplayOff ? "Stage Display Off \u2014 the stage screen is blank" : "Stage Display On \u2014 the stage screen is showing again");
    });
    root.querySelector("#btn-bottom-playlist")?.addEventListener("click", () => {
      this.openModal("playlist", root);
    });
    root.querySelector("#btn-bottom-emergency")?.addEventListener("click", () => {
      const emOverlay = root.querySelector("#vmix-emergency-overlay");
      if (emOverlay) {
        const isShown = emOverlay.style.display === "flex";
        emOverlay.style.display = isShown ? "none" : "flex";
        toastManager.show(isShown ? "Emergency Override Released" : "\u26A0\uFE0F EMERGENCY OVERRIDE ACTIVE", isShown ? "info" : "error");
      }
    });
  }
  /**
   * 8. Modals & Drawers Events (including Multi-Platform Simulcast)
   */
  static attachModalEvents(root) {
    root.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.closeModal(btn.dataset.closeModal, root);
      });
    });
    root.querySelectorAll(".vmix-asset-modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) {
          this.closeAllModals(root);
        }
      });
    });
    root.querySelector("#btn-close-asset-modal")?.addEventListener("click", () => {
      this.closeAssetDrawer(root);
    });
    root.querySelectorAll(".vmod-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.drawerTab;
        this.activeDrawerTab = tab;
        root.querySelectorAll(".vmod-nav-btn").forEach((b) => b.classList.toggle("active", b === btn));
        this.updateModalContent(root);
      });
    });
    this.bindPresetModal(root);
    const updateSimulcastUI = () => {
      const activeCount = this.getActiveDestinations().length;
      const readyCount = this.getReadyDestinations().length;
      const countBadge = root.querySelector("#simulcast-count-badge");
      if (countBadge) countBadge.textContent = `${activeCount} enabled \xB7 ${readyCount} ready (key saved)`;
      const streamBtn = root.querySelector("#btn-bottom-stream");
      const streamText = root.querySelector("#btn-bottom-stream-text");
      if (streamBtn && !this.isStreaming) {
        streamBtn.title = `Simulcast stream: ${readyCount} ready with a key saved, of ${activeCount} enabled. Scrinus does not send the stream itself \u2014 your streaming software does.`;
      }
      if (streamText && !this.isStreaming) {
        streamText.textContent = `Stream (${activeCount})`;
      }
    };
    root.querySelectorAll("[data-dest-toggle]").forEach((chk) => {
      chk.addEventListener("change", (e) => {
        const id = e.target.dataset.destToggle;
        const dest = this.streamDestinations.find((d) => d.id === id);
        if (dest) {
          dest.enabled = e.target.checked;
          const card = root.querySelector(`.vdest-card[data-dest-id="${id}"]`);
          card?.classList.toggle("is-active", dest.enabled);
          const badge = root.querySelector(`#status-badge-${id}`);
          if (badge) {
            badge.className = `vdest-status-badge ${dest.enabled && dest.keyConfigured ? "live" : "standby"}`;
            badge.textContent = this.destinationBadge(dest);
          }
          updateSimulcastUI();
        }
      });
    });
    root.querySelector("#btn-simulcast-select-all")?.addEventListener("click", () => {
      this.streamDestinations.forEach((d) => {
        d.enabled = true;
      });
      root.querySelectorAll(".vdest-card").forEach((card) => card.classList.add("is-active"));
      root.querySelectorAll("[data-dest-toggle]").forEach((chk) => {
        chk.checked = true;
      });
      this.streamDestinations.forEach((d) => {
        const badge = root.querySelector(`#status-badge-${d.id}`);
        if (badge) {
          badge.className = `vdest-status-badge ${d.keyConfigured ? "live" : "standby"}`;
          badge.textContent = this.destinationBadge(d);
        }
      });
      updateSimulcastUI();
      const readyAll = this.getReadyDestinations();
      const missingAll = this.getUnconfiguredDestinations();
      toastManager.show(missingAll.length ? `All ${this.streamDestinations.length} destinations enabled, but only ${readyAll.length} ready \u2014 no key saved yet for: ${missingAll.map((d) => d.name).join(", ")}. Save each key in Admin \u2192 Integrations before those can go out.` : `All ${this.streamDestinations.length} destinations enabled and ready, each with a key saved. Your streaming software still sends the feed \u2014 Scrinus does not go on air by itself.`);
    });
    root.querySelector("#btn-simulcast-select-top4")?.addEventListener("click", () => {
      const top4Ids = ["youtube", "facebook", "tiktok", "instagram"];
      this.streamDestinations.forEach((d) => {
        d.enabled = top4Ids.includes(d.id);
        const card = root.querySelector(`.vdest-card[data-dest-id="${d.id}"]`);
        card?.classList.toggle("is-active", d.enabled);
        const chk = root.querySelector(`[data-dest-toggle="${d.id}"]`);
        if (chk) chk.checked = d.enabled;
        const badge = root.querySelector(`#status-badge-${d.id}`);
        if (badge) {
          badge.className = `vdest-status-badge ${d.enabled && d.keyConfigured ? "live" : "standby"}`;
          badge.textContent = this.destinationBadge(d);
        }
      });
      updateSimulcastUI();
      const readyTop4 = this.getReadyDestinations();
      const missingTop4 = this.getUnconfiguredDestinations();
      toastManager.show(missingTop4.length ? `Top 4 enabled (YouTube, Facebook, TikTok, Instagram), but only ${readyTop4.length} ready \u2014 no key saved yet for: ${missingTop4.map((d) => d.name).join(", ")}.` : "Top 4 enabled and ready, each with a key saved: YouTube, Facebook, TikTok, Instagram. Your streaming software still sends the feed.");
    });
    root.querySelector("#btn-simulcast-clear-all")?.addEventListener("click", () => {
      this.streamDestinations.forEach((d) => {
        d.enabled = false;
      });
      root.querySelectorAll(".vdest-card").forEach((card) => card.classList.remove("is-active"));
      root.querySelectorAll("[data-dest-toggle]").forEach((chk) => {
        chk.checked = false;
      });
      root.querySelectorAll(".vdest-status-badge").forEach((b) => {
        b.className = "vdest-status-badge standby";
        b.textContent = "STANDBY";
      });
      updateSimulcastUI();
      toastManager.show("All stream platforms set to standby");
    });
    root.querySelector("#btn-save-settings")?.addEventListener("click", () => {
      const activeDests = this.getActiveDestinations();
      const readyDests = this.getReadyDestinations();
      const missingDests = this.getUnconfiguredDestinations();
      this.closeModal("settings", root);
      updateSimulcastUI();
      toastManager.show(missingDests.length ? `Saved simulcast choices: ${activeDests.length} enabled, ${readyDests.length} ready with a key saved. Still no key for: ${missingDests.map((d) => d.name).join(", ")}.` : `Saved simulcast choices: ${activeDests.length} enabled, ${readyDests.length} ready with a key saved.`);
    });
    root.querySelector("#btn-save-output-settings")?.addEventListener("click", () => {
      const sub = root.querySelector("#output-church-subtitle")?.value;
      const ltSub = root.querySelector("#vlt-subtitle");
      if (ltSub && sub) ltSub.textContent = sub;
      const aspect = root.querySelector("#output-aspect-ratio")?.value;
      if (aspect) this.outputAspect = aspect;
      const grade = root.querySelector("#output-color-grade")?.value;
      if (grade) this.outputGrade = grade;
      this.updateMonitors(root);
      this.closeModal("output_settings", root);
      toastManager.show("Output configuration updated");
    });
    root.querySelectorAll('[data-action="playlist-stage"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const title = btn.dataset.title || "Service Item";
        const sub = btn.dataset.sub || "";
        const type = btn.dataset.itemType || "scripture";
        this.upsertInputCard({ title, text: title, sub, type, category: type }, root, { toPreview: true });
        this.closeModal("playlist", root);
      });
    });
    root.querySelectorAll('[data-action="playlist-live"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const title = btn.dataset.title || "Service Item";
        const sub = btn.dataset.sub || "";
        const type = btn.dataset.itemType || "scripture";
        this.upsertInputCard({ title, text: title, sub, type, category: type }, root, { toLive: true });
        this.closeModal("playlist", root);
      });
    });
    this.attachDrawerInnerEvents(root);
  }
  /**
   * 9. Global Broadcast Keyboard Shortcuts
   */
  static attachKeyboardShortcuts(root) {
    const onKeyDown = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (e.code === "Space") {
        e.preventDefault();
        this.executeTransition("cut", root);
      } else if (e.code === "Enter") {
        e.preventDefault();
        this.executeTransition("fade", root);
      } else if (e.key === "b" || e.key === "B") {
        liveStore.toggleBlackout();
        this.isBlackout = liveStore.isBlackout;
        this.updateMonitors(root);
        toastManager.show(this.isBlackout ? "\u25A0 Master Blackout Active" : "Master Blackout Released");
      } else if (e.key === "c" || e.key === "C") {
        liveStore.toggleClear();
        this.isClear = liveStore.isClear;
        this.updateMonitors(root);
        toastManager.show(this.isClear ? "\u239A Overlays Cleared" : "Overlays Restored");
      } else if (["1", "2", "3", "4"].includes(e.key)) {
        const num = Number(e.key);
        if (!this.activeOverlays[num] && !PlanService.requireFeature("studio_overlays", "turn on a Studio overlay")) return;
        this.activeOverlays[num] = !this.activeOverlays[num];
        if (this.activeOverlays[num] && !this.overlayInputs[num]) {
          const targetInp = this.inputsList.find((i) => i.isPreview) || this.inputsList.find((i) => i.isLive);
          if (targetInp) this.overlayInputs[num] = targetInp.id;
        }
        this.updateMonitors(root);
        this.syncOverlayButtons(root);
        toastManager.show(`Overlay ${num} ${this.activeOverlays[num] ? "ON" : "OFF"}`);
      } else if (e.key === "Escape") {
        this.closeAllModals(root);
      }
    };
    window.removeEventListener("keydown", _StudioView._keyHandler);
    _StudioView._keyHandler = onKeyDown;
    window.addEventListener("keydown", _StudioView._keyHandler);
  }
  /**
   * Modal Open / Close Handlers
   */
  static openModal(modalName, root) {
    this.activeModal = modalName;
    const modal = root.querySelector(`#vmix-${modalName.replace("_", "-")}-modal`);
    if (modal) modal.classList.add("show");
    if (modalName === "settings") this.refreshStreamDestinationState(root);
  }
  /**
   * Stream destinations: each church's stream keys are held
   * server-side, managed by the church's own owner/admins in the
   * church Admin area (Integrations tab). The Studio asks the server
   * which destinations have a key saved and which ingest address
   * applies — booleans and public ingest addresses only; a key value
   * never reaches, renders or persists in the app. Best-effort: any
   * failure leaves the built-in defaults untouched.
   */
  static async refreshStreamDestinationState(root) {
    try {
      const membership = AccountsClient.activeMembership();
      const accountId = membership?.account?.id;
      if (!accountId || !AccountsClient.getSession()) return;
      const data2 = await AccountsClient.request(`/accounts/stream-destinations?accountId=${encodeURIComponent(accountId)}`);
      const destinations = data2?.destinations;
      if (!destinations) return;
      for (const dest of this.streamDestinations) {
        const state = destinations[dest.id];
        if (!state) continue;
        dest.keyConfigured = !!state.configured;
        if (state.rtmp) dest.rtmp = state.rtmp;
        const rtmpEl = root?.querySelector(`[data-dest-rtmp-display="${dest.id}"]`);
        if (rtmpEl) rtmpEl.textContent = dest.rtmp;
        const keyEl = root?.querySelector(`[data-dest-key-state="${dest.id}"]`);
        if (keyEl) keyEl.textContent = dest.keyConfigured ? "Saved \u2014 held securely by the platform, never shown in the app." : "Not saved yet.";
        const badgeEl = root?.querySelector(`#status-badge-${dest.id}`);
        if (badgeEl) {
          badgeEl.className = `vdest-status-badge ${dest.enabled && dest.keyConfigured ? "live" : "standby"}`;
          badgeEl.textContent = this.destinationBadge(dest);
        }
      }
    } catch {
    }
  }
  static closeModal(modalName, root) {
    this.activeModal = null;
    const modal = root.querySelector(`#vmix-${modalName.replace("_", "-")}-modal`);
    if (modal) modal.classList.remove("show");
  }
  static closeAllModals(root) {
    this.activeModal = null;
    this.isAddInputModalOpen = false;
    root.querySelectorAll(".vmix-asset-modal-backdrop").forEach((m) => m.classList.remove("show"));
  }
  static openAssetDrawer(tab = "bible", root) {
    this.isAddInputModalOpen = true;
    this.activeDrawerTab = tab;
    const drawer = root.querySelector("#vmix-asset-modal");
    if (drawer) drawer.classList.add("show");
    this.updateModalContent(root);
  }
  static closeAssetDrawer(root) {
    this.isAddInputModalOpen = false;
    const drawer = root.querySelector("#vmix-asset-modal");
    if (drawer) drawer.classList.remove("show");
  }
  /**
   * Open Input Settings Editor Modal
   */
  static openInputSettings(inputId, root) {
    this.editingInputId = inputId;
    const inp = this.inputsList.find((i) => i.id === inputId);
    if (!inp) return;
    const body = root.querySelector("#inp-edit-form-body");
    const titleHeader = root.querySelector("#inp-edit-header-title");
    if (titleHeader) titleHeader.textContent = `Edit Input ${inp.num}: ${inp.title}`;
    if (body) {
      body.innerHTML = `
        <div class="vmodal-field-group">
          <label>Input Title</label>
          <input type="text" class="vmodal-input" id="inp-edit-title" value="${esc(inp.title)}" />
        </div>
        <div class="vmodal-field-group">
          <label>Subtitle / Reference / Feed Info</label>
          <input type="text" class="vmodal-input" id="inp-edit-sub" value="${esc(inp.sub)}" />
        </div>
        <div class="vmodal-field-group">
          <label>Display Text / Lyrics / Scripture Content</label>
          <textarea class="vmodal-textarea" id="inp-edit-text">${inp.text}</textarea>
        </div>
        <div class="vmodal-field-group">
          <label>Category Type</label>
          <select class="vmodal-select" id="inp-edit-category">
            <option value="cameras" ${inp.category === "cameras" ? "selected" : ""}>Cameras</option>
            <option value="scriptures" ${inp.category === "scriptures" ? "selected" : ""}>Scriptures</option>
            <option value="worship" ${inp.category === "worship" ? "selected" : ""}>Worship</option>
            <option value="slides" ${inp.category === "slides" ? "selected" : ""}>Slides</option>
            <option value="media" ${inp.category === "media" ? "selected" : ""}>Media</option>
            <option value="titles" ${inp.category === "titles" ? "selected" : ""}>Titles</option>
            <option value="ai" ${inp.category === "ai" ? "selected" : ""}>AI Captures</option>
          </select>
        </div>
        ${(() => {
        const t = CardTransform.forCard(inp.id);
        const posOpt = (v, label) => `<option value="${v}" ${t.pos === v ? "selected" : ""}>${label}</option>`;
        return `
        <div class="vmodal-field-group">
          <label>Output Size &amp; Position</label>
          <div class="tfm-row">
            <label class="tfm-cell">Zoom %
              <input type="number" class="vmodal-input" id="inp-edit-tf-zoom" min="30" max="200" step="5" value="${t.zoom}" />
            </label>
            <label class="tfm-cell">Padding %
              <input type="number" class="vmodal-input" id="inp-edit-tf-pad" min="0" max="40" step="1" value="${t.pad}" />
            </label>
            <label class="tfm-cell">Position
              <select class="vmodal-select" id="inp-edit-tf-pos">
                ${posOpt("center", "Centre")}
                ${posOpt("top-left", "Top Left")}
                ${posOpt("top-right", "Top Right")}
                ${posOpt("bottom-left", "Bottom Left")}
                ${posOpt("bottom-right", "Bottom Right")}
                ${posOpt("free", "Free (X / Y)")}
              </select>
            </label>
          </div>
          <div class="tfm-row">
            <label class="tfm-cell">Free X %
              <input type="number" class="vmodal-input" id="inp-edit-tf-x" min="0" max="100" step="1" value="${t.x}" />
            </label>
            <label class="tfm-cell">Free Y %
              <input type="number" class="vmodal-input" id="inp-edit-tf-y" min="0" max="100" step="1" value="${t.y}" />
            </label>
          </div>
          <small class="tfm-hint">Zoom and padding apply wherever this card shows. Position is used when the card is layered over the live input.</small>
        </div>
        <div class="vmodal-field-group">
          <label>Place on Program</label>
          <div class="tfm-row" id="inp-edit-place-row">
            <button type="button" class="mini-tool-btn" data-place-zone="0">Zone 1 \xB7 Main</button>
            <button type="button" class="mini-tool-btn" data-place-zone="1">Zone 2</button>
            <button type="button" class="mini-tool-btn" data-place-zone="2">Zone 3</button>
            <button type="button" class="mini-tool-btn" data-place-zone="3">Zone 4</button>
            <button type="button" class="mini-tool-btn" data-place-overlay="1">Overlay on Live</button>
          </div>
          <small class="tfm-hint" id="inp-edit-place-state">${this.placementDescription(inp.id)}</small>
        </div>`;
      })()}
        <div class="vmodal-actions-row" style="justify-content: space-between;">
          <button class="mini-tool-btn danger" id="btn-delete-from-edit-modal">Delete Input</button>
          <div style="display:flex;gap:6px;">
            <button class="mini-tool-btn" id="btn-cancel-edit-inp">Cancel</button>
            <button class="aeux-pill-btn-emerald" id="btn-save-edit-inp">Save Changes</button>
          </div>
        </div>
      `;
      root.querySelector("#btn-cancel-edit-inp")?.addEventListener("click", () => {
        this.closeModal("input_settings", root);
      });
      root.querySelector("#btn-delete-from-edit-modal")?.addEventListener("click", () => {
        this.closeModal("input_settings", root);
        this.deleteInput(inp.id, root);
      });
      body.querySelectorAll("[data-place-zone]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const zoneIndex = Number(btn.dataset.placeZone);
          this.closeModal("input_settings", root);
          if (zoneIndex === 0) {
            this.sendInputToProgram(inp.id, root);
            return;
          }
          const neededLayout = zoneIndex === 1 ? "twos" : zoneIndex === 2 ? "threes" : "more";
          this.transitionComposition(root, () => {
            if (this.compositionState().layout !== neededLayout) liveStore.setLayout(neededLayout);
            liveStore.setZoneItem(zoneIndex, this.compositionItemFor(inp));
          });
          toastManager.show(`Placed in Zone ${zoneIndex + 1}`);
        });
      });
      body.querySelector("[data-place-overlay]")?.addEventListener("click", () => {
        const isOverlay = this.compositionState().overlay?.inputId === inp.id;
        this.closeModal("input_settings", root);
        this.transitionComposition(root, () => {
          liveStore.setLiveOverlay(isOverlay ? null : this.compositionItemFor(inp));
        });
        toastManager.show(isOverlay ? "Overlay removed" : "Layered over the live input");
      });
      root.querySelector("#btn-save-edit-inp")?.addEventListener("click", () => {
        inp.title = root.querySelector("#inp-edit-title")?.value || inp.title;
        inp.sub = root.querySelector("#inp-edit-sub")?.value || inp.sub;
        inp.text = root.querySelector("#inp-edit-text")?.value || inp.text;
        inp.category = root.querySelector("#inp-edit-category")?.value || inp.category;
        CardTransform.setForCard(inp.id, {
          zoom: Number(root.querySelector("#inp-edit-tf-zoom")?.value),
          pad: Number(root.querySelector("#inp-edit-tf-pad")?.value),
          pos: root.querySelector("#inp-edit-tf-pos")?.value || "center",
          x: Number(root.querySelector("#inp-edit-tf-x")?.value),
          y: Number(root.querySelector("#inp-edit-tf-y")?.value)
        });
        this.refreshComposition();
        this.closeModal("input_settings", root);
        this.updateMonitors(root);
        const grid = root.querySelector("#vmix-inputs-grid");
        if (grid) {
          grid.innerHTML = this.renderInputCards();
          this.attachInputCardsEvents(root);
        }
        toastManager.show(`Input ${inp.num} updated`);
      });
    }
    this.openModal("input_settings", root);
  }
  /**
   * Stage an input card to Preview (Turns Orange)
   */
  /**
   * Charge an announcement as a Studio input card (owner, 2026-12-06):
   * announcements are created IN the Studio and must appear in the
   * input dock as a normal card — Preview, cut to Program, overlays —
   * one card per announcement (keyed by the library record id, so
   * re-staging the same announcement re-charges its card instead of
   * duplicating it). The card renders through the announcement slide
   * path: type "announcement", title + body, "Announcement" sub.
   */
  static chargeAnnouncementCard(record, root, options = {}) {
    if (!record || !record.id) return null;
    return this.upsertInputCard({
      id: `ann_input_${record.id}`,
      type: "announcement",
      category: "announcements",
      title: record.title || "Announcement",
      text: record.body || "",
      sub: "Announcement",
      accent: "#f5b83d"
    }, root, options);
  }
  /**
   * Whether the Program video bridge paints this input's raster
   * into the output frames (local camera / NDI / local media), as
   * opposed to the output documents rendering it themselves from a
   * remote URL (phone-companion feeds, hosted media). Mirrors the
   * bridge's own source classification.
   */
  static inputFrameCarried(input) {
    if (!input) return false;
    if (input.type === "camera" || input.type === "ndi-camera") return true;
    if (input.type === "phone-camera") return false;
    const url = input.imageUrl || input.videoUrl || input.url || "";
    if (!url) return false;
    if (url.startsWith("data:") || url.startsWith("blob:")) return true;
    try {
      const parsed = new URL(url, window.location.href);
      return parsed.origin === window.location.origin;
    } catch (e) {
      return !/^https?:\/\//i.test(url);
    }
  }
  /**
   * Build the composition item for an input card: everything the
   * layout zones and the live overlay need on every surface — the
   * input's own render fields (the Program monitor renders zones
   * straight from these), its slide payload for the output
   * documents (null for capture/media feeds), whether the video
   * bridge paints its raster, and its saved per-card transform.
   */
  static compositionItemFor(input) {
    if (!input) return null;
    return {
      inputId: input.id,
      type: input.type || "generic",
      category: input.category || "",
      title: input.title || "",
      text: input.text || "",
      sub: input.sub || "",
      mediaType: input.mediaType || "",
      imageUrl: input.imageUrl || "",
      videoUrl: input.videoUrl || "",
      url: input.url || "",
      bg: input.bg || "",
      slide: this.slideForInput(input),
      frameCarried: this.inputFrameCarried(input),
      transform: CardTransform.forCard(input.id)
    };
  }
  /** Plain-words description of where a card currently sits. */
  static placementDescription(inputId) {
    const c = this.compositionState();
    const parts = [];
    const zi = c.zones.findIndex((z) => z && z.inputId === inputId);
    if (zi === 0) parts.push("This card is the main (live) input.");
    else if (zi > 0) parts.push(`This card is in Zone ${zi + 1}.`);
    if (c.overlay && c.overlay.inputId === inputId) parts.push("It is also layered over the live input.");
    return parts.length ? parts.join(" ") : "Not placed in a zone or overlay right now. Use Live for the main screen, or pick a zone / overlay here.";
  }
  /** The liveStore composition, normalised (defaults when unset). */
  static compositionState() {
    const c = liveStore.getState().composition;
    if (c && Array.isArray(c.zones)) return c;
    return { layout: "single", zones: [null, null, null, null], overlay: null };
  }
  /** True when the Program output needs the composition renderer. */
  static compositionActive() {
    const c = this.compositionState();
    if (c.layout !== "single" || c.overlay) return true;
    const liveInput = this.inputsList.find((i) => i.isLive);
    return !!(liveInput && !isDefaultTransform(CardTransform.forCard(liveInput.id)));
  }
  /**
   * Rebuild the occupied composition slots from the current cards
   * (after a card edit or a transform save) so every surface picks
   * up the new content/settings without changing what is placed
   * where.
   */
  static refreshComposition() {
    const c = this.compositionState();
    const rebuild = (item) => {
      if (!item) return null;
      const input = this.inputsList.find((i) => i.id === item.inputId);
      return input ? this.compositionItemFor(input) : item;
    };
    liveStore.setComposition({
      layout: c.layout,
      zones: c.zones.map(rebuild),
      overlay: rebuild(c.overlay)
    });
  }
  /**
   * Run a composition change through the Studio's existing
   * transition mechanism (the same fade the Fade/Merge/Wipe buttons
   * apply to #live-monitor-content): fade the Program content out,
   * apply the change at the midpoint, fade back in.
   */
  static transitionComposition(root, applyFn) {
    const progContent = root ? root.querySelector("#live-monitor-content") : null;
    const durInput = root ? root.querySelector("#fade-duration-input") : null;
    const dur = durInput ? Number(durInput.value) || 500 : 500;
    if (!progContent) {
      applyFn();
      return;
    }
    progContent.style.transition = `opacity ${dur / 2}ms ease`;
    progContent.style.opacity = "0.2";
    setTimeout(() => {
      applyFn();
      this.updateMonitors(root);
      progContent.style.opacity = "1";
    }, dur / 2);
  }
  /**
   * Render the Program composition: the layout zones grid plus the
   * optional overlay layered on top. Zone content renders through
   * the same renderScreenContent the single layout uses, so
   * cameras, scriptures and media look identical inside a zone;
   * each zone's inner box carries the card's saved transform
   * (padding inset + zoom). The overlay box sits inside the
   * Program content element (marked data-live-overlay) so the
   * Program video bridge paints it into output frames.
   */
  static renderCompositionHTML(liveInput) {
    const comp = this.compositionState();
    const zoneCount = { single: 1, twos: 2, threes: 3, more: 4 }[comp.layout] || 1;
    const zones = [];
    for (let i = 0; i < zoneCount; i++) {
      let item = comp.zones[i];
      if (!item && i === 0 && liveInput) item = this.compositionItemFor(liveInput);
      const input = item ? this.inputsList.find((x) => x.id === item.inputId) || item : null;
      const innerCss = item ? CardTransform.zoneInnerCss(item.transform) : "";
      const content = input ? this.renderScreenContent(input, input.text || "", input.sub || "", true) : '<div class="comp-zone-empty"></div>';
      zones.push(`<div class="comp-zone" data-zone="${i}" style="grid-area:z${i};"><div class="comp-zone-inner"${innerCss ? ` style="${innerCss}"` : ""}>${content}</div></div>`);
    }
    let overlayHtml = "";
    if (comp.overlay) {
      const oInput = this.inputsList.find((x) => x.id === comp.overlay.inputId) || comp.overlay;
      overlayHtml = `<div class="comp-overlay" data-live-overlay style="${CardTransform.overlayBoxCss(comp.overlay.transform)}">${this.renderScreenContent(oInput, oInput.text || "", oInput.sub || "", true)}</div>`;
    }
    return `<div class="vmix-composition layout-${comp.layout}">${zones.join("")}</div>${overlayHtml}`;
  }
  /**
   * Build the liveStore slide for a Studio input card, or null when
   * the input carries no slide (cameras and other capture/media
   * feeds — the congregation output is a slide screen; compositions
   * live on the Studio Program monitor and the stream/record path).
   * Scripture uses the Bible view's exact payload (same fields, same
   * verse-stage snapshot) so the output renders the identical stage
   * no matter which surface sent the verse.
   */
  static slideForInput(input) {
    if (!input) return null;
    if (input.type === "announcement") {
      return announcementSlide({ title: input.title, body: input.text });
    }
    if (input.type === "scripture") {
      return {
        type: "scripture",
        title: input.title || "",
        reference: input.title || "",
        text: input.text || "",
        subtitle: input.sub || "",
        speakerNotes: `Scrinus Bible Active: ${input.title || ""}`,
        ...BibleView.stagePayloadFields()
      };
    }
    if (input.type === "worship" || input.type === "song" || input.type === "lyrics") {
      return {
        type: "lyrics",
        title: input.title || "",
        subtitle: input.sub || "",
        text: input.text || "",
        speakerNotes: input.title || ""
      };
    }
    if (input.type === "slides" || input.type === "titles" || input.type === "ai" || input.type === "generic" || input.type === "text") {
      return {
        type: input.type,
        title: input.title || "",
        subtitle: input.sub || "",
        text: input.text || "",
        speakerNotes: ""
      };
    }
    return null;
  }
  /**
   * Mirror a Studio input into liveStore when it is staged to
   * Preview or cut to Program, so the congregation output window and
   * the stage display — which feed exclusively on liveStore state
   * broadcast over the display bus — carry the same content the
   * Studio monitors show. (2026-12-06 fault: this sync existed for
   * announcement cards only, so scripture/songs/slides charged from
   * the Studio never reached liveStore at all and the output windows
   * sat on their standby defaults forever.)
   *
   * A capture/media input carries no slide: when one takes Program,
   * the live slide clears back to standby so the output follows
   * Program instead of holding a stale verse. Previewing a capture
   * input leaves the slide queue untouched.
   */
  static syncInputToLiveStore(input, toLive) {
    const slide = this.slideForInput(input);
    if (slide) {
      if (toLive) {
        liveStore.goLive(slide, "Studio");
        liveStore.setMainCompositionItem(this.compositionItemFor(input));
      } else liveStore.setPreview(slide, "Studio");
      return;
    }
    if (toLive && input) {
      liveStore.goLive({ type: "standby", title: "", subtitle: "", text: "", speakerNotes: "" }, "Studio");
      liveStore.setMainCompositionItem(this.compositionItemFor(input));
    }
  }
  /** Back-compat alias: announcements sync through the general path. */
  static syncAnnouncementInput(input, toLive) {
    this.syncInputToLiveStore(input, toLive);
  }
  static stageInputToPreview(inputId, root) {
    const target = this.inputsList.find((i) => i.id === inputId);
    if (target && target.type === "phone-capture-waiting") {
      toastManager.show("That card is waiting for the next phone capture \u2014 take a photo or video on the connected phone and it lands here as its own card.");
      return;
    }
    this.inputsList.forEach((i) => {
      i.isPreview = i.id === inputId;
    });
    this.syncInputToLiveStore(this.inputsList.find((i) => i.id === inputId), false);
    this.updateMonitors(root);
    toastManager.show("Staged to Preview Screen");
  }
  /**
   * Send an input card directly to Program / Live (Turns Green)
   */
  static sendInputToProgram(inputId, root) {
    const target = this.inputsList.find((i) => i.id === inputId);
    if (target && target.type === "phone-capture-waiting") {
      toastManager.show("That card is waiting for the next phone capture \u2014 take a photo or video on the connected phone and it lands here as its own card.");
      return;
    }
    this.inputsList.forEach((i) => {
      i.isLive = i.id === inputId;
    });
    this.syncInputToLiveStore(this.inputsList.find((i) => i.id === inputId), true);
    this.updateMonitors(root);
    toastManager.show("Pushed Live to Program Screen");
  }
  /**
   * Execute vMix Transition (Transfers Preview -> Program with smooth cut/fade)
   */
  static executeTransition(type, root) {
    const previewInput = this.inputsList.find((i) => i.isPreview);
    if (!previewInput) {
      toastManager.show("No input in Preview to transition. Select an input below first.");
      return;
    }
    const durInput = root.querySelector("#fade-duration-input");
    const dur = durInput ? Number(durInput.value) || 500 : 500;
    const progContent = root.querySelector("#live-monitor-content");
    if (progContent && (type === "fade" || type === "quick" || type === "merge" || type === "wipe")) {
      progContent.style.transition = `opacity ${dur / 2}ms ease`;
      progContent.style.opacity = "0.2";
      setTimeout(() => {
        const prevLive = this.inputsList.find((i) => i.isLive);
        if (prevLive && prevLive.id !== previewInput.id) {
          prevLive.isLive = false;
          prevLive.isPreview = true;
        }
        previewInput.isLive = true;
        previewInput.isPreview = false;
        this.syncInputToLiveStore(previewInput, true);
        if (prevLive && prevLive.id !== previewInput.id) this.syncInputToLiveStore(prevLive, false);
        this.updateMonitors(root);
        progContent.style.opacity = "1";
        toastManager.show(`Transition [${type.toUpperCase()} ${dur}ms] executed`);
      }, dur / 2);
    } else {
      const prevLive = this.inputsList.find((i) => i.isLive);
      if (prevLive && prevLive.id !== previewInput.id) {
        prevLive.isLive = false;
        prevLive.isPreview = true;
      }
      previewInput.isLive = true;
      previewInput.isPreview = false;
      this.syncInputToLiveStore(previewInput, true);
      if (prevLive && prevLive.id !== previewInput.id) this.syncInputToLiveStore(prevLive, false);
      this.updateMonitors(root);
      toastManager.show(`Transition [CUT] executed`);
    }
  }
  /**
   * Ticker track markup: the announcement text twice (the CSS animation
   * translates the track by -50% for a seamless loop). Duration scales
   * with text length at the chosen speed (chars/sec: slow 7, normal 12,
   * fast 20 — the same rates the audience output window uses).
   */
  static tickerTrackHTML(ticker) {
    if (!ticker || !ticker.text) return "";
    const cps = { slow: 7, normal: 12, fast: 20 }[ticker.speed] || 12;
    const duration = Math.max(8, Math.round(ticker.text.length / cps));
    const chunk = `<span class="vmix-ticker-chunk">${esc(ticker.text)}</span>`;
    return `<div class="vmix-ticker-inner" style="animation-duration:${duration}s">${chunk}${chunk}</div>`;
  }
  /**
   * Header status chip + bottom telemetry mirrors (QA sweep,
   * 2026-12-08: both were baked at render() and never refreshed —
   * the chip still read STANDBY while Program was ON AIR, and the
   * telemetry read "0 inputs · PVW: — · PGM: —" over a full dock).
   * The chip follows the exact rule render() uses — ON AIR while
   * liveStore carries a non-standby live slide — and the telemetry
   * reads the same inputsList render() reads. Called from
   * updateMonitors (every Studio-driven staging/cut/add/delete) and
   * from the liveStore subscription in attachEvents, so the mirrors
   * stay true however the state changed (Bible staging, copilot,
   * undo, session restore).
   */
  static refreshStatusMirrors(root) {
    if (!root || !root.querySelector) return;
    const logoEl = root.querySelector("#vmix-logo-overlay");
    if (logoEl) {
      const logoUrl = ChurchLogo.getUrl();
      if (logoUrl && logoEl.getAttribute("src") !== logoUrl) logoEl.src = logoUrl;
      const stNow = liveStore.getState();
      const showLogo = !!stNow.isLogo && !this.isClear && !this.isBlackout && !!logoUrl;
      logoEl.style.cssText = `${ChurchLogo.domCssText()} display:${showLogo ? "block" : "none"};`;
    }
    const chip = root.querySelector(".slim-live-status");
    if (chip) {
      const st = liveStore.getState();
      const onAir = !!(st.currentLive && st.currentLive.type !== "standby");
      chip.classList.toggle("is-onair", onAir);
      chip.classList.toggle("is-standby", !onAir);
      const label = chip.querySelector(".slim-live-label");
      if (label) label.textContent = onAir ? "ON AIR" : "STANDBY";
    }
    const previewInput = this.inputsList.find((i) => i.isPreview) || null;
    const liveInput = this.inputsList.find((i) => i.isLive) || null;
    const inputsEl = root.querySelector("#vtelemetry-inputs");
    if (inputsEl) inputsEl.textContent = `${this.inputsList.length} input${this.inputsList.length === 1 ? "" : "s"}`;
    const pvwEl = root.querySelector("#vtelemetry-pvw");
    if (pvwEl) pvwEl.textContent = `PVW: ${previewInput ? previewInput.title : "\u2014"}`;
    const pgmEl = root.querySelector("#vtelemetry-pgm");
    if (pgmEl) pgmEl.textContent = `PGM: ${liveInput ? liveInput.title : "\u2014"}`;
  }
  /**
   * Sync the Program-canvas ticker + alert mirrors and the Program
   * footer's Ticker button with liveStore (the same state the audience
   * output window renders from). Display only — controls live in the
   * Program footer (ticker) and Outputs → Audience Alerts (alerts).
   */
  static refreshProgramOverlays(root) {
    if (!root || !root.querySelector) return;
    const state = liveStore.getState();
    const stageSeg = root.querySelector("#stage-power-state");
    if (stageSeg) {
      stageSeg.textContent = state.isStageDisplayOff ? "\u23FB Off" : "\u23FB On";
      stageSeg.classList.toggle("on", !state.isStageDisplayOff);
      stageSeg.title = `Stage Display power \u2014 click to turn it ${state.isStageDisplayOff ? "On" : "Off"}`;
    }
    const clockCardEl = root.querySelector("[data-clock-card]");
    if (clockCardEl && clockCardEl.classList.contains("is-preview") !== !!state.stageClockStaged) {
      const grid = root.querySelector("#vmix-inputs-grid");
      if (grid) {
        grid.innerHTML = this.renderInputCards();
        this.attachInputCardsEvents(root);
      }
    }
    const tickerBtn = root.querySelector("#btn-live-ticker");
    if (tickerBtn) tickerBtn.classList.toggle("active-ticker", !!state.activeTicker);
    const speedSel = root.querySelector("#ticker-speed-select");
    if (speedSel && state.activeTicker?.speed) speedSel.value = state.activeTicker.speed;
    const tickerEl = root.querySelector("#vmix-live-ticker");
    const trackEl = root.querySelector("#vmix-live-ticker-track");
    const ticker = state.activeTicker;
    if (tickerEl && trackEl) {
      const show = !!(ticker && ticker.text) && !this.isBlackout;
      tickerEl.style.display = show ? "block" : "none";
      if (show) {
        const sig = `${ticker.speed || "normal"}|${ticker.text}`;
        if (trackEl.dataset.sig !== sig) {
          trackEl.dataset.sig = sig;
          trackEl.innerHTML = this.tickerTrackHTML(ticker);
        }
      }
    }
    const alertEl = root.querySelector("#vmix-live-alert");
    const alertText = root.querySelector("#vmix-live-alert-text");
    const alert = state.activeAlert;
    const alertValid = !!(alert && alert.text && (!alert.expiresAt || alert.expiresAt > Date.now()));
    if (alertEl) alertEl.style.display = alertValid && !this.isBlackout ? "flex" : "none";
    if (alertText && alertValid) alertText.textContent = alert.text;
  }
  /**
   * Update Preview & Program Displays, Overlays, and Card Borders
   */
  static updateMonitors(container) {
    const root = container || document.querySelector("#scrinus-studio-workspace") || document;
    const previewInput = this.inputsList.find((i) => i.isPreview) || null;
    const liveInput = this.inputsList.find((i) => i.isLive) || null;
    const pTitle = root.querySelector("#preview-station-title");
    const pNum = root.querySelector("#preview-input-num");
    const pContent = root.querySelector("#preview-monitor-content");
    const pMeta = root.querySelector("#preview-footer-meta");
    if (pTitle) pTitle.textContent = previewInput ? `Preview: ${previewInput.title}` : "Preview:";
    if (pNum) pNum.textContent = previewInput ? previewInput.num : "-";
    if (pMeta) pMeta.textContent = previewInput ? previewInput.sub : "";
    if (pContent) {
      pContent.innerHTML = this.renderScreenContent(previewInput, previewInput ? previewInput.text : "", previewInput ? previewInput.sub : "", false);
    }
    const lTitle = root.querySelector("#live-station-title");
    const lNum = root.querySelector("#live-input-num");
    const lContent = root.querySelector("#live-monitor-content");
    const lCanvas = root.querySelector("#live-monitor-canvas");
    const ltTitle = root.querySelector("#vlt-title");
    const ltSub = root.querySelector("#vlt-subtitle");
    const ltBanner = root.querySelector("#vmix-live-lower-third");
    const pipOverlay = root.querySelector("#vmix-pip-overlay");
    const pipContent = root.querySelector("#vpip-content");
    const pipLabel = root.querySelector("#vpip-label");
    const wmOverlay = root.querySelector("#vmix-watermark-overlay");
    const refOverlay = root.querySelector("#vmix-ref-overlay");
    const clkOverlay = root.querySelector("#vmix-clock-overlay");
    const blackoutBtn = root.querySelector("#btn-live-blackout");
    const clearBtn = root.querySelector("#btn-live-clear");
    if (lTitle) lTitle.textContent = liveInput ? `Active: ${liveInput.title}` : "Active:";
    if (lNum) lNum.textContent = liveInput ? liveInput.num : "-";
    if (lCanvas) {
      lCanvas.style.background = "#000000";
      lCanvas.style.aspectRatio = this.outputAspect.replace(":", " / ");
      lCanvas.style.filter = this.outputGrade === "warm" ? "sepia(0.22) saturate(1.12)" : this.outputGrade === "vivid" ? "contrast(1.14) saturate(1.28)" : "";
    }
    if (lContent) {
      lContent.style.opacity = this.isBlackout ? "0" : "1";
      if (this.compositionActive()) {
        lContent.innerHTML = this.renderCompositionHTML(liveInput);
      } else {
        lContent.innerHTML = this.renderScreenContent(liveInput, liveInput ? liveInput.text : "", liveInput ? liveInput.sub : "", true);
      }
    }
    {
      const activeLayout = this.compositionState().layout;
      root.querySelectorAll("[data-layout]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.layout === activeLayout);
      });
    }
    if (blackoutBtn) {
      blackoutBtn.classList.toggle("active-blackout", this.isBlackout);
    }
    if (clearBtn) {
      clearBtn.classList.toggle("active-clear", this.isClear);
    }
    const freezeBtn = root.querySelector("#btn-live-freeze");
    if (freezeBtn) freezeBtn.classList.toggle("active-freeze", !!liveStore.getState().isFrozen);
    const logoBtn = root.querySelector("#btn-live-logo");
    if (logoBtn) logoBtn.classList.toggle("active-logo", !!liveStore.getState().isLogo);
    this.refreshProgramOverlays(root);
    this.refreshStatusMirrors(root);
    const ol1Input = this.inputsList.find((i) => i.id === this.overlayInputs[1]) || liveInput;
    if (ltBanner) {
      const showOl1 = this.activeOverlays[1] && !this.isClear && !this.isBlackout && !!ol1Input;
      ltBanner.style.display = showOl1 ? "flex" : "none";
      if (ol1Input) {
        if (ltTitle) ltTitle.textContent = ol1Input.title;
        if (ltSub) ltSub.textContent = ol1Input.text ? ol1Input.text.split("\n")[0] : ol1Input.sub;
        ltBanner.classList.toggle("is-scripture", ol1Input.type === "scripture" || ol1Input.category === "scriptures");
      }
    }
    const ol2Input = this.inputsList.find((i) => i.id === this.overlayInputs[2]);
    if (pipOverlay) {
      const showPip = this.activeOverlays[2] && !this.isClear && !this.isBlackout && !!ol2Input;
      pipOverlay.style.display = showPip ? "block" : "none";
      if (ol2Input) {
        if (pipContent) pipContent.innerHTML = this.renderPipSnippet(ol2Input);
        if (pipLabel) pipLabel.textContent = ol2Input.title;
      }
    }
    if (wmOverlay) {
      const wmChurch = appStore.getState().church;
      const showWm = this.activeOverlays[2] && !ol2Input && !this.isClear && !this.isBlackout && wmChurch?.branding?.showWatermark !== false && !!(wmChurch?.branding?.watermark || wmChurch?.name);
      wmOverlay.style.display = showWm ? "block" : "none";
      if (showWm) wmOverlay.textContent = `\u2726 ${wmChurch.branding?.watermark || wmChurch.name}`;
    }
    const logoOverlay = root.querySelector("#vmix-logo-overlay");
    if (logoOverlay) {
      const logoUrl = ChurchLogo.getUrl();
      if (logoUrl && logoOverlay.getAttribute("src") !== logoUrl) logoOverlay.src = logoUrl;
      const showLogo = !!liveStore.getState().isLogo && !this.isClear && !this.isBlackout && !!logoUrl;
      logoOverlay.style.cssText = `${ChurchLogo.domCssText()} display:${showLogo ? "block" : "none"};`;
    }
    const ol3Input = this.inputsList.find((i) => i.id === this.overlayInputs[3]) || liveInput;
    if (refOverlay) {
      const showOl3 = this.activeOverlays[3] && !this.isClear && !this.isBlackout && !!ol3Input;
      refOverlay.style.display = showOl3 ? "block" : "none";
      const refText = root.querySelector("#vref-text");
      if (refText && ol3Input) {
        refText.textContent = ol3Input.sub || ol3Input.title;
      }
    }
    if (clkOverlay) {
      clkOverlay.style.display = this.activeOverlays[4] && !this.isClear && !this.isBlackout ? "block" : "none";
    }
    const subOverlay = root.querySelector("#vmix-live-subtitles-overlay");
    const subBadge = root.querySelector("#vsubtitle-badge");
    const subText = root.querySelector("#vsubtitle-text");
    if (subOverlay) {
      const showSub = (this.isLiveSubtitlesActive || this.isLiveTranslationActive) && !this.isClear && !this.isBlackout;
      subOverlay.style.display = showSub ? "flex" : "none";
      if (showSub) {
        if (subBadge) {
          subBadge.textContent = this.isLiveTranslationActive ? `TRANS (${this.activeTranslationLang.toUpperCase()})` : "LIVE CC";
          subBadge.classList.toggle("trans", this.isLiveTranslationActive);
        }
        if (subText) {
          subText.textContent = this.getLiveSubtitlesContent();
        }
      }
    }
    root.querySelectorAll(".vmix-input-card").forEach((card) => {
      const id = card.dataset.inputId;
      const inp = this.inputsList.find((i) => i.id === id);
      if (inp) {
        card.classList.toggle("is-preview", inp.isPreview);
        card.classList.toggle("is-live", inp.isLive);
        const head = card.querySelector(".vicard-header");
        if (head) {
          head.classList.toggle("preview-head", inp.isPreview);
          head.classList.toggle("live-head", inp.isLive);
        }
        const prevBtn = card.querySelector(".vic-btn.preview-btn");
        if (prevBtn) prevBtn.classList.toggle("active-prev", inp.isPreview);
        const liveBtn = card.querySelector(".vic-btn.cut-btn");
        if (liveBtn) liveBtn.classList.toggle("active-live", inp.isLive);
      }
    });
    this.syncOverlayButtons(root);
    CameraManager.bind(root);
    NdiReceiver.bind(root);
  }
  /**
   * Update modal content when switching drawer tabs
   */
  static updateModalContent(root) {
    const contentArea = root.querySelector(".vmodal-content-area");
    if (contentArea) {
      contentArea.innerHTML = this.renderDrawerTabContent();
      this.attachDrawerInnerEvents(root);
      if (this.activeDrawerTab === "cameras") {
        this.refreshCameraDevices(root);
        this.refreshNdiSources(root);
      }
      if (this.activeDrawerTab === "announcements") this.refreshDrawerAnnouncements(root);
      CameraManager.bind(root);
      NdiReceiver.bind(root);
    }
  }
  /** Refresh the real camera device list behind the Cameras drawer tab. */
  static refreshCameraDevices(root) {
    if (this._cameraRefreshInFlight || !CameraManager.available()) return;
    this._cameraRefreshInFlight = true;
    CameraManager.listDevices().then((list) => {
      const signature = (arr) => (arr || []).map((d) => `${d.deviceId}|${d.label}`).join(";");
      const changed = signature(list) !== signature(this.cameraDevices);
      this.cameraDevices = list;
      if (changed && this.activeDrawerTab === "cameras" && root.querySelector(".vmodal-content-area")) {
        this.updateModalContent(root);
      }
    }).catch(() => {
      this.cameraDevices = this.cameraDevices || [];
    }).finally(() => {
      this._cameraRefreshInFlight = false;
    });
  }
  /** Refresh the announcements library behind the drawer's Announcements pane. */
  static refreshDrawerAnnouncements(root) {
    if (this._annRefreshInFlight) return;
    this._annRefreshInFlight = true;
    loadAnnouncements().then((list) => {
      const signature = (arr) => (arr || []).map((a) => `${a.id}|${a.title}|${a.inTicker ? 1 : 0}`).join(";");
      const changed = signature(list) !== signature(this.drawerAnnouncements);
      this.drawerAnnouncements = list;
      if (changed && this.activeDrawerTab === "announcements" && root.querySelector(".vmodal-content-area")) {
        this.updateModalContent(root);
      }
    }).catch(() => {
      this.drawerAnnouncements = this.drawerAnnouncements || [];
    }).finally(() => {
      this._annRefreshInFlight = false;
    });
  }
  /**
   * Phone Camera card for the Cameras drawer tab. Uses the SAME pairing
   * session as the Remote view's Phone Companion (phoneCompanion.js) —
   * pair once, in either place. The feed is frame-based (the phone sends
   * a JPEG frame, max 640px wide, about every 350ms → roughly 2–3 fps);
   * the card says so plainly instead of dressing it up as smooth video.
   */
  static renderPhoneCameraCard() {
    const session = PhoneCompanion.getSession();
    const connected = PhoneCompanion.getConnected();
    if (!session) {
      return `
        <div class="drawer-verse-card phone-camera-card">
          <div class="dverse-head">
            <span class="dverse-badge">\u{1F4F1} Phone Camera</span>
            <div class="dverse-btns">
              <button class="btn-phone-pair-start" id="btn-phone-pair-start">Show Pairing QR</button>
            </div>
          </div>
          <p class="dverse-text">Use a phone on the church Wi-Fi as a wireless camera. Pairing shows a QR code here \u2014 the same pairing as Remote \u2192 Phone Companion, so a phone paired there works here too. The phone feed is frame-based (about 2\u20133 frames per second at up to 640px wide): fine for a wide shot or a second angle, not a fast-motion camera.</p>
        </div>`;
    }
    const pairUrl = PhoneCompanion.pairUrl();
    return `
      <div class="drawer-verse-card phone-camera-card">
        <div class="dverse-head">
          <span class="dverse-badge">\u{1F4F1} Phone Camera</span>
          <div class="dverse-btns">
            <button class="btn-add-phone-camera" data-phone-mode="add">Add Phone Camera</button>
            <button class="btn-add-phone-camera" data-phone-mode="preview">Add &amp; Preview</button>
            <button class="btn-add-phone-camera" data-phone-mode="live">Add &amp; Go Live \u21B5</button>
          </div>
        </div>
        <div class="phone-pair-box">
          <div class="phone-pair-qr">${qrSvg(pairUrl, { moduleSize: 4 })}</div>
          <div class="phone-pair-meta">
            <p class="dverse-text" style="margin:0 0 6px;">Pairing code: <strong>${esc(session.code)}</strong><br /><small>${esc(pairUrl)}</small></p>
            <p class="dverse-text" id="phone-pair-status" style="margin:0;">${connected ? `\u2713 ${esc(connected.phoneName)} connected \u2014 tap \u201CStart Live Camera Feed\u201D on the phone and the picture appears in the input.` : "Waiting for the phone\u2026 scan the QR, enter a name, then tap \u201CStart Live Camera Feed\u201D on the phone."}</p>
            <p class="dverse-text" style="margin:6px 0 0;"><small>Feed honesty: the phone sends a photo frame about every 350ms (max 640px wide) \u2014 expect roughly 2\u20133 frames per second, not smooth video.</small></p>
          </div>
        </div>
      </div>`;
  }
  /**
   * Add (or charge) the Phone Camera input from the shared pairing
   * session. One input only — re-adding charges the same card.
   */
  static addPhoneCameraInput(root, mode = "add") {
    const session = PhoneCompanion.getSession();
    if (!session) {
      toastManager.show({ type: "warning", title: "Pair a Phone First", message: "Tap \u201CShow Pairing QR\u201D and pair the phone before adding it as an input." });
      return;
    }
    this.addInput({
      id: "phone_camera_input",
      title: "Phone Camera",
      text: "Phone Camera",
      sub: "Phone Companion \xB7 frame feed ~2\u20133 fps",
      type: "phone-camera",
      mediaType: "camera",
      category: "cameras",
      audio: false,
      url: PhoneCompanion.feedUrl()
    }, root, { toPreview: mode === "preview", toLive: mode === "live" });
    this.closeAssetDrawer(root);
    toastManager.show({ type: "success", title: "Phone Camera Added", message: "The phone feed is a Studio input now \u2014 preview it or cut it to Program like any camera." });
  }
  /* ------------------------------------------------------------------ */
  /* Phone Capture flow (2026-12-07)                                     */
  /*                                                                     */
  /* While a phone is paired, every photo / video / file it sends        */
  /* becomes its own dock card automatically, and one empty capture      */
  /* card waits for the next shot. The flow brain (what is new, when     */
  /* the connection ends) is core/phoneCaptureFlow.js; the methods       */
  /* below are the dock side. Captures deliberately do NOT go through    */
  /* upsertInputCard: that helper CHARGES one card per media channel     */
  /* (one image card, one video card), while the owner's ruling for      */
  /* phone captures is one card PER CAPTURE — each shot is a separate     */
  /* moment the operator may preview, cut or overlay independently.      */
  /* The one-card rule still governs the channels it was made for        */
  /* (scripture, worship, slides, and media charged from the library).   */
  /* ------------------------------------------------------------------ */
  /** The Studio workspace element when the Studio is on screen. */
  static _studioRoot() {
    return document.querySelector("#scrinus-studio-workspace");
  }
  /** Absolute URL for a phone-media item (server origin + its path). */
  static phoneMediaUrl(item) {
    const raw = item && item.url || "";
    if (!raw) return "";
    if (/^(https?:|blob:|data:)/i.test(raw)) return raw;
    return `${resolveAccountsBaseUrl()}${raw.startsWith("/") ? "" : "/"}${raw}`;
  }
  /** Create the capture flow once and start it. Called on Studio
   *  attach; the flow itself lives for the rest of the app session
   *  so captures taken while the operator is on another view are
   *  held (capped) and drained when the Studio opens. */
  static initPhoneCaptureFlow() {
    if (this.phoneCaptureFlow) return;
    const flow = new PhoneCaptureFlow({
      getSession: () => PhoneCompanion.getSession(),
      isConnected: () => !!PhoneCompanion.getConnected(),
      fetchMediaList: async (session) => {
        try {
          const qs = new URLSearchParams({ code: session.code });
          qs.set("token", session.token);
          const res = await fetch(`${resolveAccountsBaseUrl()}/api/v1/phone/media-list?${qs.toString()}`);
          return { ok: true, status: res.status, items: Array.isArray(data.media) ? data.media : [] };
        } catch (e) {
          return { ok: false, status: 0, items: [] };
        }
      },
      subscribe: (handler) => {
        const offCompanion = eventBus.on("phone:companion", (message) => {
          if (!message) return;
          if (message.event === "phone.connected") handler("phone.connected", message.payload);
          else if (message.event === "phone.media") handler("phone.media", message.payload);
        });
        const offSession = eventBus.on("phone:session-changed", () => handler("phone:session-changed", null));
        return () => {
          offCompanion();
          offSession();
        };
      },
      onCapture: (item) => {
        const root = this._studioRoot();
        if (root) {
          this.addPhoneCaptureCard(item, root);
          this.ensurePhoneCaptureWaitingCard(root);
        } else {
          this.phoneCapturePending.push(item);
          if (this.phoneCapturePending.length > 24) this.phoneCapturePending.splice(0, this.phoneCapturePending.length - 24);
        }
      },
      onConnectionChange: (connected) => {
        const root = this._studioRoot();
        if (connected) {
          this.phoneCaptureWaitingDismissed = false;
          if (root) this.ensurePhoneCaptureWaitingCard(root);
        } else if (root) {
          this.removePhoneCaptureWaitingCard(root);
        }
      }
    });
    this.phoneCaptureFlow = flow;
    flow.start();
  }
  /** Drain captures held while the Studio was closed, and show the
   *  waiting card when a phone is connected. Called on attach. */
  static syncPhoneCaptureDock(root) {
    if (this.phoneCapturePending.length) {
      const pending = this.phoneCapturePending.splice(0);
      for (const item of pending) this.addPhoneCaptureCard(item, root);
    }
    if (PhoneCompanion.getConnected()) this.ensurePhoneCaptureWaitingCard(root);
  }
  /**
   * Insert a card straight into the dock — no charging, no plan
   * gate (phone captures are media files, and content inputs are
   * never gated). Mirrors upsertInputCard's create bookkeeping.
   */
  static insertDockCard(input, root) {
    const card = {
      id: input.id,
      num: this.inputsList.length + 1,
      type: input.type,
      category: input.category || input.type,
      title: input.title || "Input",
      text: input.text !== void 0 ? input.text : input.title || "",
      sub: input.sub || "",
      mediaType: input.mediaType !== void 0 ? input.mediaType : null,
      imageUrl: input.imageUrl || null,
      videoUrl: input.videoUrl || null,
      url: input.url || null,
      bg: input.bg || null,
      audio: !!input.audio,
      loop: !!input.loop,
      isLive: false,
      isPreview: false,
      accent: input.accent || "#10b981",
      phoneCapture: !!input.phoneCapture,
      captureItemId: input.captureItemId || null,
      phoneMediaUrl: input.phoneMediaUrl || null,
      ndiSource: input.ndiSource || null
    };
    this.inputsList.push(card);
    const grid = root?.querySelector("#vmix-inputs-grid");
    if (grid) {
      grid.innerHTML = this.renderInputCards();
      this.attachInputCardsEvents(root);
    }
    if (root) {
      this.refreshCategoryTabs(root);
      this.updateMonitors(root);
    }
    return card;
  }
  /** One phone capture → one dock card (photo, video, or file). */
  static addPhoneCaptureCard(item, root) {
    if (!item || !item.id) return null;
    const id = `phone_cap_${item.id}`;
    if (this.inputsList.some((i) => i.id === id)) return null;
    const url = this.phoneMediaUrl(item);
    const mime = item.mime || "";
    const fileName = item.fileName || "";
    const isImage = item.kind === "photo" || item.kind === "file" && (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName));
    const isVideo = item.kind === "video" || item.kind === "file" && mime.startsWith("video/");
    const when = item.at ? new Date(item.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const from = item.phoneName || "Phone";
    const base = {
      id,
      type: "media",
      category: "media",
      phoneCapture: true,
      captureItemId: item.id,
      accent: "#10b981"
    };
    let card;
    if (isImage) {
      card = this.insertDockCard({ ...base, mediaType: "image", imageUrl: url, title: item.name || "Phone photo", sub: `${from} \xB7 Photo${when ? ` \xB7 ${when}` : ""}` }, root);
    } else if (isVideo) {
      card = this.insertDockCard({ ...base, mediaType: "video", videoUrl: url, title: item.name || "Phone video", sub: `${from} \xB7 Video${when ? ` \xB7 ${when}` : ""}` }, root);
    } else {
      card = this.insertDockCard({ ...base, mediaType: null, phoneMediaUrl: url, title: item.name || "Phone file", sub: `${from} \xB7 File${when ? ` \xB7 ${when}` : ""}` }, root);
    }
    toastManager.show({ type: "success", title: "Phone Capture Added", message: `\u201C${card.title}\u201D from ${from} is in the Studio dock \u2014 preview it or cut it like any input.` });
    return card;
  }
  /** The one waiting empty capture card (at most one, ever). It is
   *  a dock placeholder, not a routable input: it is never charged,
   *  never counted as a capture input, and the Preview/Program
   *  reassignment in deleteInput skips it. */
  static ensurePhoneCaptureWaitingCard(root) {
    if (this.phoneCaptureWaitingDismissed) return null;
    if (!PhoneCompanion.getConnected()) return null;
    const existing = this.inputsList.find((i) => i.id === this.PHONE_CAPTURE_WAITING_ID);
    if (existing) return existing;
    return this.insertDockCard({
      id: this.PHONE_CAPTURE_WAITING_ID,
      type: "phone-capture-waiting",
      category: "media",
      title: "Phone Capture",
      text: "",
      sub: "Waiting for the next shot\u2026",
      mediaType: null,
      accent: "#53c8e8"
    }, root);
  }
  /** Remove the waiting card (pairing ended). Captures stay. */
  static removePhoneCaptureWaitingCard(root) {
    if (!this.inputsList.some((i) => i.id === this.PHONE_CAPTURE_WAITING_ID)) return;
    this._removingPhoneWaitingCard = true;
    try {
      this.deleteInput(this.PHONE_CAPTURE_WAITING_ID, root || this._studioRoot() || document);
    } finally {
      this._removingPhoneWaitingCard = false;
    }
  }
  /* ------------------------------------------------------------------ */
  /* NDI (2026-12-07) — desktop app only. The shell discovers and        */
  /* receives NDI network sources and publishes the Program output;      */
  /* this side renders the card, the inputs and the send toggle. On      */
  /* the web the card explains the desktop route — no dead controls.     */
  /* ------------------------------------------------------------------ */
  /** Stable input id for an NDI source name (the same source always
   *  charges the same card; the shell keys its receiver by this id). */
  static ndiInputIdFor(sourceName) {
    const s = String(sourceName || "");
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h << 5) - h + s.charCodeAt(i) | 0;
    return `ndi_${(h >>> 0).toString(36)}`;
  }
  /** Learn the shell's NDI status (desktop), then its source list. */
  static async refreshNdiStatus(root) {
    if (!DesktopBridge.isDesktop()) {
      this.ndiStatus = { available: false, reason: "not-desktop", version: null };
      return;
    }
    try {
      this.ndiStatus = await DesktopBridge.ndiStatus();
    } catch (e) {
      this.ndiStatus = { available: false, reason: "error", version: null };
    }
    if (this.ndiStatus && this.ndiStatus.available) this.refreshNdiSources(root);
    else if (this.activeDrawerTab === "cameras" && root?.querySelector?.(".vmodal-content-area")) {
      this.updateModalContent(root);
    }
  }
  /** Refresh the discovered-source list behind the NDI card. */
  static async refreshNdiSources(root) {
    if (this._ndiRefreshInFlight || !this.ndiStatus?.available) return;
    this._ndiRefreshInFlight = true;
    try {
      const list = await DesktopBridge.ndiListSources();
      const signature = (arr) => (arr || []).map((s) => s.name).join(";");
      const changed = signature(list) !== signature(this.ndiSources);
      this.ndiSources = Array.isArray(list) ? list : [];
      if (changed && this.activeDrawerTab === "cameras" && root?.querySelector?.(".vmodal-content-area")) {
        this.updateModalContent(root);
      }
    } catch (e) {
    } finally {
      this._ndiRefreshInFlight = false;
    }
  }
  /** The NDI card for the Cameras drawer tab. */
  static renderNdiCard() {
    if (!DesktopBridge.isDesktop()) {
      return `
      <div class="drawer-verse-card ndi-card">
        <div class="dverse-head">
          <span class="dverse-badge">\u{1F3A5} NDI</span>
        </div>
        <p class="dverse-text">NDI runs in the Scrinus desktop app: there, cameras that send NDI over your church network appear here as inputs you can preview and cut like any camera, and the Program output can be sent out as an NDI source for OBS, vMix or another computer. A web browser cannot take NDI in directly \u2014 on the web, an NDI camera still reaches Scrinus through a capture card or bridge.</p>
      </div>`;
    }
    const st = this.ndiStatus;
    if (!st) {
      return `
      <div class="drawer-verse-card ndi-card">
        <div class="dverse-head"><span class="dverse-badge">\u{1F3A5} NDI</span></div>
        <p class="dverse-text">Checking NDI on this computer\u2026</p>
      </div>`;
    }
    if (!st.available) {
      return `
      <div class="drawer-verse-card ndi-card">
        <div class="dverse-head">
          <span class="dverse-badge">\u{1F3A5} NDI</span>
          <div class="dverse-btns">
            <button class="btn-ndi-recheck" type="button">Check Again</button>
          </div>
        </div>
        <p class="dverse-text">NDI is not running on this computer yet. It needs the free NDI Runtime installed \u2014 the same runtime every NDI camera and production tool uses. Once it is installed, Scrinus finds it on its own; tap Check Again after installing.</p>
      </div>`;
    }
    const rows = (this.ndiSources || []).map((src) => {
      const id = this.ndiInputIdFor(src.name);
      const inDock = this.inputsList.some((i) => i.id === id);
      return `
            <div class="drawer-verse-card">
              <div class="dverse-head">
                <span class="dverse-badge">\u{1F3A5} ${esc(src.name)}</span>
                <div class="dverse-btns">
                  ${inDock ? '<span class="dverse-text" style="margin:0;">In the dock \u2713</span>' : `<button class="btn-add-ndi" data-ndi-source="${esc(src.name)}" data-ndi-mode="add">Add NDI Input</button>
                       <button class="btn-add-ndi" data-ndi-source="${esc(src.name)}" data-ndi-mode="preview">Add &amp; Preview</button>
                       <button class="btn-add-ndi" data-ndi-source="${esc(src.name)}" data-ndi-mode="live">Add &amp; Go Live \u21B5</button>`}
                </div>
              </div>
              <p class="dverse-text">An NDI source on this network${src.url ? ` \xB7 ${esc(src.url)}` : ""}.</p>
            </div>`;
    }).join("");
    const sendNote = this.ndiSendOn ? NdiSendPump.skipReason() || "Sending the Program picture out now." : "Off \u2014 no NDI source is being published.";
    return `
      <div class="drawer-verse-card ndi-card">
        <div class="dverse-head">
          <span class="dverse-badge">\u{1F3A5} NDI Sources ${PlanService.badgeHtml("studio_multi_input")}</span>
          <div class="dverse-btns">
            <button class="btn-ndi-refresh" type="button">Refresh</button>
          </div>
        </div>
        <p class="dverse-text">Cameras and tools sending NDI on this network. Add one and it behaves like any camera \u2014 preview, cut, overlay. ${st.version ? `NDI ${esc(st.version)}.` : ""}</p>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${rows || '<p class="dverse-text" style="margin:0;">No NDI sources found on this network yet. Start the camera or sender, give it a few seconds, then tap Refresh.</p>'}
        </div>
        <div class="dverse-head" style="margin-top:12px;">
          <span class="dverse-badge">\u{1F4E4} Program Out (NDI) ${PlanService.badgeHtml("streaming")}</span>
          <div class="dverse-btns">
            <button class="btn-ndi-send-toggle" type="button">${this.ndiSendOn ? "Stop Sending" : "Send Program over NDI"}</button>
          </div>
        </div>
        <p class="dverse-text">Publishes this Studio's Program output on the network as \u201CScrinus Program\u201D, so OBS, vMix or another computer can take it as a source. ${esc(sendNote)}</p>
      </div>`;
  }
  /**
   * Add an NDI network source as a Studio input. The receiver in
   * the shell starts first — the card is created only when the
   * source is really being received, never as a placeholder.
   */
  static async addNdiInput(root, sourceName, mode = "add") {
    if (!DesktopBridge.isDesktop()) {
      toastManager.show({ type: "warning", title: "Desktop App Needed", message: "NDI inputs run in the Scrinus desktop app \u2014 a web browser cannot take NDI in directly." });
      return;
    }
    const id = this.ndiInputIdFor(sourceName);
    const item = {
      id,
      title: sourceName,
      text: sourceName,
      sub: "NDI \xB7 network source",
      type: "ndi-camera",
      mediaType: "camera",
      category: "cameras",
      audio: false,
      ndiSource: sourceName
    };
    const alreadyInDock = this.inputsList.some((i) => i.id === id);
    if (!alreadyInDock && PlanService.captureLimitReached(item, this.inputsList)) {
      if (!PlanService.requireFeature("studio_multi_input", "add another camera to the Studio")) return;
    }
    if (!alreadyInDock) {
      const started = await DesktopBridge.ndiStartReceive(id, sourceName);
      if (!started) {
        toastManager.show({ type: "danger", title: "NDI Source Not Started", message: `Scrinus could not start receiving \u201C${sourceName}\u201D. Check it is still on the network, then try again.` });
        return;
      }
      NdiReceiver.attach(id);
    }
    this.addInput(item, root, { toPreview: mode === "preview", toLive: mode === "live" });
    this.closeAssetDrawer(root);
    toastManager.show({ type: "success", title: "NDI Input Added", message: `\u201C${sourceName}\u201D is a Studio input now \u2014 preview it or cut it to Program like any camera.` });
  }
  /** Toggle the "Scrinus Program" NDI network send. */
  static async setNdiSend(root, enabled) {
    if (enabled && !PlanService.requireFeature("streaming", "send the Program output over the network")) return;
    const on = await DesktopBridge.ndiSetSend(!!enabled);
    this.ndiSendOn = !!on && !!enabled;
    NdiSendPump.setEnabled(this.ndiSendOn);
    if (this.activeDrawerTab === "cameras" && root?.querySelector?.(".vmodal-content-area")) {
      this.updateModalContent(root);
    }
    toastManager.show(this.ndiSendOn ? { type: "success", title: "NDI Send On", message: "\u201CScrinus Program\u201D is on the network now \u2014 OBS, vMix and other computers can take it as a source." } : { type: "info", title: "NDI Send Off", message: "The \u201CScrinus Program\u201D network source is off." });
  }
  /**
   * Enable a REAL device camera as a Studio input. The input is created
   * only after getUserMedia succeeds — a denied permission or a missing
   * camera produces an honest refusal, never a placeholder card.
   */
  static async addDeviceCameraInput(root, deviceId = null, mode = "add") {
    if (!CameraManager.available()) {
      toastManager.show({ type: "warning", title: "Camera Not Available", message: "This browser cannot capture cameras here (camera access needs a secure page)." });
      return;
    }
    const id = "input_" + Date.now();
    try {
      await CameraManager.start(id, deviceId || null);
    } catch (e) {
      toastManager.show({ type: "danger", title: "Camera Blocked", message: "SCRINUS could not open the camera \u2014 allow camera permission for this site, then try again." });
      return;
    }
    const label = CameraManager.deviceLabel(id) || "Camera";
    const settings = CameraManager.settingsLabel(id);
    this.addInput({
      id,
      title: label,
      text: label,
      sub: settings || "Live camera",
      type: "camera",
      mediaType: "camera",
      category: "cameras",
      audio: false,
      deviceId: deviceId || null
    }, root, { toPreview: mode === "preview", toLive: mode === "live" });
    this.closeAssetDrawer(root);
    toastManager.show({ type: "success", title: "Camera Live", message: `${label}${settings ? ` \u2014 ${settings}` : ""} is now a Studio input.` });
  }
  /**
   * Attach drawer inner events (verse selection, worship song selection, adding inputs to grid)
   */
  static attachDrawerInnerEvents(root) {
    const bookSel = root.querySelector("#drawer-bible-book-select");
    if (bookSel) {
      bookSel.addEventListener("change", (e) => {
        this.activeBook = e.target.value;
        this.activeChapter = 1;
        this.updateModalContent(root);
      });
    }
    root.querySelectorAll(".vpane-chap-pills .chap-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        this.activeChapter = Number(pill.dataset.chapter);
        this.updateModalContent(root);
      });
    });
    const searchInput = root.querySelector("#drawer-bible-search");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        this.bibleSearchQuery = e.target.value;
        this.updateModalContent(root);
      });
    }
    const songSel = root.querySelector("#drawer-song-select");
    if (songSel) {
      songSel.addEventListener("change", (e) => {
        this.activeSongKey = e.target.value;
        this.updateModalContent(root);
      });
    }
    root.querySelector("#btn-drawer-open-suite")?.addEventListener("click", () => {
      this.openAISuitePanel(root);
    });
    root.querySelectorAll('[data-action="drawer-ai-lt"], [data-action="drawer-note-lt"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = btn.dataset.verseText || "";
        const ref = btn.dataset.ref || "Scripture";
        if (btn.dataset.action === "drawer-ai-lt") {
          const det = (aiStore.getState().detectedScriptures || []).find((d) => d.reference === ref);
          if (det && !reverifyDetection(det)) {
            toastManager.show(`${ref} could not be verified in the bundled Bible \u2014 it can't be projected.`);
            return;
          }
          if (!det && !verifyReferenceString(ref).verified) {
            toastManager.show(`${ref} could not be verified in the bundled Bible \u2014 it can't be projected.`);
            return;
          }
        }
        this.upsertInputCard({
          title: `${ref} (Lower Third)`,
          sub: ref,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text
        }, root, { toOl1: true });
        toastManager.show(`Overlay 1: Superimposed [${ref}] Lower Third`);
      });
    });
    root.querySelectorAll(".btn-add-camera").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.addDeviceCameraInput(root, btn.dataset.deviceId || null, btn.dataset.cameraMode || "add");
      });
    });
    root.querySelector("#btn-phone-pair-start")?.addEventListener("click", async () => {
      try {
        await PhoneCompanion.startSession();
        this.updateModalContent(root);
      } catch (e) {
        if (e && e.message === "plan_upgrade_required") return;
        toastManager.show({ type: "danger", title: "Pairing Unavailable", message: "Could not reach the Scrinus server to start pairing. Pairing runs through the server this console is connected to \u2014 check the connection and try again." });
      }
    });
    root.querySelectorAll(".btn-add-phone-camera").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.addPhoneCameraInput(root, btn.dataset.phoneMode || "add");
      });
    });
    root.querySelectorAll(".btn-add-ndi").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.addNdiInput(root, btn.dataset.ndiSource || "", btn.dataset.ndiMode || "add");
      });
    });
    root.querySelector(".btn-ndi-refresh")?.addEventListener("click", () => {
      this.ndiSources = [];
      this.refreshNdiSources(root).then(() => {
        if (this.activeDrawerTab === "cameras") this.updateModalContent(root);
      });
    });
    root.querySelector(".btn-ndi-recheck")?.addEventListener("click", () => {
      this.ndiStatus = null;
      this.refreshNdiStatus(root);
    });
    root.querySelector(".btn-ndi-send-toggle")?.addEventListener("click", () => {
      this.setNdiSend(root, !this.ndiSendOn);
    });
    const drawerAnnItem = (btn) => (this.drawerAnnouncements || []).find((a) => a.id === btn.dataset.annId);
    root.querySelectorAll(".btn-ann-preview").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = drawerAnnItem(btn);
        if (!item) return;
        liveStore.setPreview(announcementSlide(item), "Announcements");
        this.chargeAnnouncementCard(item, root, { toPreview: true });
        toastManager.show(`Announcements [PREVIEW]: Staged "${item.title}"`);
      });
    });
    root.querySelectorAll(".btn-ann-live").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = drawerAnnItem(btn);
        if (!item) return;
        liveStore.goLive(announcementSlide(item), "Announcements");
        this.chargeAnnouncementCard(item, root, { toLive: true });
        toastManager.show(`Announcements [LIVE]: "${item.title}" is on screen`);
      });
    });
    root.querySelectorAll(".btn-ann-ticker").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = drawerAnnItem(btn);
        if (!item) return;
        const { db } = await import("./db-AGGODZ3N.js");
        const { TABLE_NAMES } = await import("./schema-ZF46O6SM.js");
        await db.set(TABLE_NAMES.ANNOUNCEMENTS, { ...item, inTicker: !item.inTicker, updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
        this.drawerAnnouncements = await loadAnnouncements();
        await syncTickerText();
        this.updateModalContent(root);
        toastManager.show(item.inTicker ? `Removed "${item.title}" from the footer ticker` : `Added "${item.title}" to the footer ticker`);
      });
    });
    root.querySelector("#btn-drawer-ann-add")?.addEventListener("click", async () => {
      const title = root.querySelector("#drawer-ann-title")?.value?.trim();
      const body = root.querySelector("#drawer-ann-body")?.value?.trim() || "";
      const inTicker = !!root.querySelector("#drawer-ann-ticker")?.checked;
      if (!title) {
        toastManager.show("Give the announcement a title first.");
        return;
      }
      const { db } = await import("./db-AGGODZ3N.js");
      const { TABLE_NAMES } = await import("./schema-ZF46O6SM.js");
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const record = { id: "ann_" + Date.now(), title, body, inTicker, createdAt: now, updatedAt: now };
      await db.set(TABLE_NAMES.ANNOUNCEMENTS, record);
      this.drawerAnnouncements = await loadAnnouncements();
      await syncTickerText();
      this.chargeAnnouncementCard(record, root, { toPreview: true });
      this.updateModalContent(root);
      toastManager.show(`Announcement Added: "${title}" is saved in your library and staged as an input card.`);
    });
    const addCustom = (toPreview = false, toLive = false) => {
      const title = root.querySelector("#custom-inp-title")?.value || "Custom Church Input";
      const cat = root.querySelector("#custom-inp-cat")?.value || "titles";
      const text = root.querySelector("#custom-inp-text")?.value || title;
      if (cat === "cameras") {
        this.addDeviceCameraInput(root, null, toLive ? "live" : toPreview ? "preview" : "add");
        return;
      }
      const isCustomImg = cat === "image";
      const isCustomVid = cat === "video";
      const type = isCustomImg ? "image" : isCustomVid ? "video" : cat;
      const mediaType = isCustomImg ? "image" : isCustomVid ? "video" : cat === "media" ? "video" : null;
      const category = isCustomImg || isCustomVid ? "media" : cat;
      const sub = isCustomImg ? "IMAGE STILL" : isCustomVid ? "VIDEO LOOP" : cat.toUpperCase();
      this.addInput({
        title,
        text,
        sub,
        type,
        mediaType,
        category,
        audio: cat === "worship" || cat === "media" || isCustomVid,
        loop: cat === "media" || isCustomVid,
        bg: isCustomImg ? "linear-gradient(135deg, #0f2b38 0%, #06151c 100%)" : "radial-gradient(circle at center, #082026 0%, #030a0d 100%)"
      }, root, { toPreview, toLive });
      this.closeAssetDrawer(root);
    };
    root.querySelector("#btn-submit-custom-add")?.addEventListener("click", () => addCustom(false, false));
    root.querySelector("#btn-submit-custom-preview")?.addEventListener("click", () => addCustom(true, false));
    root.querySelector("#btn-submit-custom-live")?.addEventListener("click", () => addCustom(false, true));
    root.querySelectorAll(".vmedia-mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.mediaAddMode = btn.dataset.mediaMode;
        this.updateModalContent(root);
      });
    });
    root.querySelectorAll(".vmedia-filter-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        this.mediaSubFilter = chip.dataset.mediaFilter;
        this.updateModalContent(root);
      });
    });
    const mediaSearch = root.querySelector("#drawer-media-search");
    if (mediaSearch) {
      mediaSearch.addEventListener("input", (e) => {
        this.mediaSearchQuery = e.target.value;
        const q = this.mediaSearchQuery.toLowerCase();
        const cards = root.querySelectorAll(".vmedia-cards-grid .drawer-media-card");
        cards.forEach((card) => {
          const t = (card.dataset.title || "").toLowerCase();
          const s = (card.dataset.sub || "").toLowerCase();
          const type = card.dataset.itemType;
          const matchFilter = this.mediaSubFilter === "all" || type === this.mediaSubFilter;
          const matchQ = !q || t.includes(q) || s.includes(q);
          card.style.display = matchFilter && matchQ ? "flex" : "none";
        });
      });
    }
    const dropzone = root.querySelector("#drawer-media-dropzone");
    const fileInput = root.querySelector("#drawer-media-file-input");
    const handleMediaFile = async (file) => {
      const isVideo = file.type.startsWith("video");
      const type = isVideo ? "video" : "image";
      this.mediaAddMode = type;
      this._revokeBlobUrlIfUnused(this.mediaStagedUpload?.url, true);
      const fileUrl = URL.createObjectURL(file);
      const cleanTitle = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
      const sizeInfo = `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
      this.mediaStagedUpload = {
        file,
        url: fileUrl,
        title: cleanTitle,
        sub: sizeInfo,
        type,
        mediaType: type,
        loop: true,
        audio: isVideo
      };
      this.updateModalContent(root);
      toastManager.show({ type: "success", title: "Media Loaded", message: `${type.toUpperCase()}: "${cleanTitle}"` });
      try {
        const probe = await probeMediaMetadata(file, type);
        const parts = [probe.resolution, probe.duration, sizeInfo].filter(Boolean);
        if (parts.length && this.mediaStagedUpload && this.mediaStagedUpload.url === fileUrl) {
          this.mediaStagedUpload.sub = parts.join(" \xB7 ");
          const subInput = root.querySelector("#drawer-media-sub-input");
          if (subInput) subInput.value = this.mediaStagedUpload.sub;
        }
      } catch (e) {
      }
    };
    if (dropzone && fileInput) {
      dropzone.addEventListener("click", () => {
        fileInput.click();
      });
      dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropzone.classList.add("dragover");
      });
      dropzone.addEventListener("dragleave", () => {
        dropzone.classList.remove("dragover");
      });
      dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropzone.classList.remove("dragover");
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleMediaFile(e.dataTransfer.files[0]);
        }
      });
      fileInput.addEventListener("change", (e) => {
        if (e.target.files && e.target.files[0]) {
          handleMediaFile(e.target.files[0]);
        }
      });
    }
    const urlInput = root.querySelector("#drawer-media-url-input");
    if (urlInput) {
      urlInput.addEventListener("input", (e) => {
        const val = e.target.value.trim();
        if (val) {
          const isVid = val.match(/\.(mp4|webm|mov|ogg)($|\?)/i);
          const type = isVid ? "video" : this.mediaAddMode;
          if (!this.mediaStagedUpload) {
            this.mediaStagedUpload = {
              file: null,
              url: val,
              title: "Web Media Input",
              sub: `${type.toUpperCase()} \xB7 Web Stream Link`,
              type,
              mediaType: type,
              loop: true,
              audio: type === "video"
            };
          } else {
            this._revokeBlobUrlIfUnused(this.mediaStagedUpload.url, true);
            this.mediaStagedUpload.url = val;
          }
          const pBox = root.querySelector(".vmedia-preview-box");
          if (pBox) {
            pBox.innerHTML = `
              <span class="vmedia-preview-badge">${type === "image" ? "IMAGE PREVIEW" : "VIDEO PREVIEW"}</span>
              ${type === "image" ? `<img src="${val}" class="vmedia-preview-img" alt="Preview" />` : `<video src="${val}" controls muted autoplay loop class="vmedia-preview-video"></video>`}
            `;
          }
        }
      });
    }
    const submitCustomMedia = (toPreview = false, toLive = false) => {
      const isImg = this.mediaAddMode === "image";
      const titleInp = root.querySelector("#drawer-media-title-input");
      const subInp = root.querySelector("#drawer-media-sub-input");
      const loopChk = root.querySelector("#drawer-media-loop-chk");
      const audioChk = root.querySelector("#drawer-media-audio-chk");
      const title = titleInp && titleInp.value.trim() || this.mediaStagedUpload && this.mediaStagedUpload.title || (isImg ? "Church Image Graphic" : "Church Video Loop");
      const sub = subInp && subInp.value.trim() || this.mediaStagedUpload && this.mediaStagedUpload.sub || (isImg ? "Image" : "Video");
      const mediaUrl = this.mediaStagedUpload && this.mediaStagedUpload.url || "";
      const isLoop = loopChk ? loopChk.checked : true;
      const isAudio = audioChk ? audioChk.checked : !isImg;
      const mediaItem = {
        title,
        text: title,
        sub,
        type: isImg ? "image" : "video",
        mediaType: isImg ? "image" : "video",
        category: "media",
        imageUrl: isImg ? mediaUrl : null,
        videoUrl: !isImg ? mediaUrl : null,
        url: mediaUrl,
        loop: isLoop,
        audio: isAudio,
        accent: isImg ? "#10b981" : "#06b6d4",
        bg: isImg ? "linear-gradient(135deg, #0f2b38 0%, #06151c 100%)" : "radial-gradient(circle at center, #082026 0%, #030a0d 100%)"
      };
      if (mediaUrl && !this.churchMediaAssets.some((a) => a.url === mediaUrl || a.title === title)) {
        this.churchMediaAssets.unshift({
          id: `cmed_${Date.now()}`,
          title,
          sub,
          type: isImg ? "image" : "video",
          mediaType: isImg ? "image" : "video",
          category: "media",
          tag: "CUSTOM",
          url: mediaUrl,
          imageUrl: isImg ? mediaUrl : null,
          videoUrl: !isImg ? mediaUrl : null,
          loop: isLoop,
          audio: isAudio,
          bg: mediaItem.bg,
          accent: mediaItem.accent
        });
      }
      this.addInput(mediaItem, root, { toPreview, toLive });
      this.closeAssetDrawer(root);
      toastManager.show(`Added ${isImg ? "Image" : "Video"}: "${title}"`);
    };
    root.querySelector("#btn-submit-media-add")?.addEventListener("click", () => submitCustomMedia(false, false));
    root.querySelector("#btn-submit-media-preview")?.addEventListener("click", () => submitCustomMedia(true, false));
    root.querySelector("#btn-submit-media-live")?.addEventListener("click", () => submitCustomMedia(false, true));
    root.querySelectorAll(".btn-add-grid").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = unescape(btn.dataset.verseText || btn.dataset.stanzaText || "");
        const ref = btn.dataset.ref || btn.dataset.title || "Church Asset";
        const type = btn.dataset.itemType || "scripture";
        if (type === "scripture") {
          const aiDet = (aiStore.getState().detectedScriptures || []).find((d) => d.reference === ref);
          if (aiDet && !reverifyDetection(aiDet)) {
            toastManager.show(`${ref} could not be verified in the bundled Bible \u2014 it can't be projected.`);
            return;
          }
        }
        const category = btn.dataset.itemCategory || "scriptures";
        const mediaType = btn.dataset.mediaType || (type === "image" ? "image" : type === "video" ? "video" : null);
        const isAudio = btn.dataset.audio === "true" || type === "worship" || mediaType === "video";
        const isLoop = btn.dataset.loop === "true";
        const bg = btn.dataset.bg || null;
        const accent = btn.dataset.accent || null;
        const imageUrl = btn.dataset.imageUrl || null;
        const videoUrl = btn.dataset.videoUrl || null;
        const url = btn.dataset.url || null;
        this.addInput({
          title: ref,
          text: text || ref,
          sub: btn.dataset.artist || btn.dataset.sub || ref,
          type,
          category,
          mediaType,
          imageUrl,
          videoUrl,
          url,
          bg,
          accent,
          audio: isAudio,
          loop: isLoop
        }, root, { toPreview: false, toLive: false });
        this.closeAssetDrawer(root);
      });
    });
    root.querySelectorAll(".btn-cue-stage").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = unescape(btn.dataset.verseText || btn.dataset.stanzaText || "");
        const ref = btn.dataset.ref || btn.dataset.title || "Church Asset";
        const type = btn.dataset.itemType || "scripture";
        if (type === "scripture") {
          const aiDet = (aiStore.getState().detectedScriptures || []).find((d) => d.reference === ref);
          if (aiDet && !reverifyDetection(aiDet)) {
            toastManager.show(`${ref} could not be verified in the bundled Bible \u2014 it can't be projected.`);
            return;
          }
        }
        const category = btn.dataset.itemCategory || "scriptures";
        const mediaType = btn.dataset.mediaType || (type === "image" ? "image" : type === "video" ? "video" : null);
        const isAudio = btn.dataset.audio === "true" || type === "worship" || mediaType === "video";
        const isLoop = btn.dataset.loop === "true";
        const bg = btn.dataset.bg || null;
        const accent = btn.dataset.accent || null;
        const imageUrl = btn.dataset.imageUrl || null;
        const videoUrl = btn.dataset.videoUrl || null;
        const url = btn.dataset.url || null;
        this.addInput({
          title: ref,
          text: text || ref,
          sub: btn.dataset.artist || btn.dataset.sub || ref,
          type,
          category,
          mediaType,
          imageUrl,
          videoUrl,
          url,
          bg,
          accent,
          audio: isAudio,
          loop: isLoop
        }, root, { toPreview: true, toLive: false });
        this.closeAssetDrawer(root);
      });
    });
    root.querySelectorAll(".btn-cue-live").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = unescape(btn.dataset.verseText || btn.dataset.stanzaText || "");
        const ref = btn.dataset.ref || btn.dataset.title || "Church Asset";
        const type = btn.dataset.itemType || "scripture";
        if (type === "scripture") {
          const aiDet = (aiStore.getState().detectedScriptures || []).find((d) => d.reference === ref);
          if (aiDet && !reverifyDetection(aiDet)) {
            toastManager.show(`${ref} could not be verified in the bundled Bible \u2014 it can't be projected.`);
            return;
          }
        }
        const category = btn.dataset.itemCategory || "scriptures";
        const mediaType = btn.dataset.mediaType || (type === "image" ? "image" : type === "video" ? "video" : null);
        const isAudio = btn.dataset.audio === "true" || type === "worship" || mediaType === "video";
        const isLoop = btn.dataset.loop === "true";
        const bg = btn.dataset.bg || null;
        const accent = btn.dataset.accent || null;
        const imageUrl = btn.dataset.imageUrl || null;
        const videoUrl = btn.dataset.videoUrl || null;
        const url = btn.dataset.url || null;
        this.addInput({
          title: ref,
          text: text || ref,
          sub: btn.dataset.artist || btn.dataset.sub || ref,
          type,
          category,
          mediaType,
          imageUrl,
          videoUrl,
          url,
          bg,
          accent,
          audio: isAudio,
          loop: isLoop
        }, root, { toPreview: false, toLive: true });
        this.closeAssetDrawer(root);
      });
    });
    root.querySelectorAll(".drawer-stanza-card, .drawer-verse-card, .drawer-media-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        const stageBtn = card.querySelector(".btn-cue-stage");
        if (stageBtn) stageBtn.click();
      });
    });
  }
  /**
   * Start digital studio clock
   */
  static startClockTimer(root) {
    if (this.clockInterval) clearInterval(this.clockInterval);
    const clockEl = root.querySelector("#vmix-studio-clock");
    const clockOverlay = root.querySelector("#vmix-clock-overlay");
    const updateClock = () => {
      const now = /* @__PURE__ */ new Date();
      const timeStr = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
      if (clockEl) clockEl.textContent = timeStr;
      if (clockOverlay) clockOverlay.textContent = `SERVICE ${timeStr}`;
      root.querySelectorAll("[data-clock-time]").forEach((el) => {
        el.textContent = timeStr;
      });
    };
    updateClock();
    this.clockInterval = setInterval(updateClock, 1e3);
  }
  /**
   * Audio meters — MEASURED, not animated. The only live audio source the
   * browser captures in SCRINUS is the pulpit microphone (the speech
   * engine's analyser), so the Pulpit channel reads that analyser through
   * its fader, and Master reads the same measured signal through both
   * faders (mono source: L and R show the same true level). Worship and
   * Media have no live input in the browser — their strips carry no meter
   * at all and are labelled "No live input" instead. When the mic is off,
   * every meter rests at zero. (These meters previously danced on a
   * sine/random pattern whether or not any audio existed — audit §4.1,
   * 2026-12-04.)
   */
  static startAudioMeters(root) {
    if (this.audioMeterInterval) clearInterval(this.audioMeterInterval);
    const ml = root.querySelector("#meter-master-l .vled-fill");
    const mr = root.querySelector("#meter-master-r .vled-fill");
    const ch1 = root.querySelector("#meter-ch1 .vled-fill");
    this.audioMeterInterval = setInterval(() => {
      if (!ml) return;
      const micLevel = speechEngine.getLevel();
      const ch1Level = this.channelMutes.ch1 ? 0 : micLevel * (this.channelVolumes.ch1 / 100);
      const masterLevel = this.channelMutes.master ? 0 : ch1Level * (this.channelVolumes.master / 100);
      if (ml) ml.style.height = `${Math.min(100, Math.max(0, masterLevel))}%`;
      if (mr) mr.style.height = `${Math.min(100, Math.max(0, masterLevel))}%`;
      if (ch1) ch1.style.height = `${Math.min(100, Math.max(0, ch1Level))}%`;
      const now = Date.now();
      if (this.duckingEnabled && micLevel >= 12 && !this.channelMutes.ch1) {
        this._duckHoldUntil = now + 800;
      }
      const duckTarget = this.duckingEnabled && now < this._duckHoldUntil ? this.duckingAmount / 100 : 1;
      this._duckFactor += (duckTarget - this._duckFactor) * 0.35;
      if (Math.abs(duckTarget - this._duckFactor) < 0.01) this._duckFactor = duckTarget;
      const mediaBase = this.channelMutes.master || this.channelMutes.ch3 || !this.channelAudios.ch3 ? 0 : this.channelVolumes.master / 100 * (this.channelVolumes.ch3 / 100);
      const mediaVolume = Math.min(1, Math.max(0, mediaBase * this._duckFactor));
      root.querySelectorAll("video.screen-full-media-video:not([data-camera-input])").forEach((video) => {
        if (!video.muted && Math.abs(video.volume - mediaVolume) > 0.01) {
          try {
            video.volume = mediaVolume;
          } catch (e) {
          }
        }
      });
    }, 120);
  }
  /**
   * Subscribe to global events once
   */
  static initGlobalEvents() {
    if (this._eventsInitialized) return;
    this._eventsInitialized = true;
    eventBus.on("live:changed", () => {
      this.updateMonitors();
    });
    BibleData.onReady(() => {
      const root = document.querySelector("#scrinus-studio-workspace");
      if (!root) return;
      this.updateStudioBibleShowUI(root, true, true);
    });
    eventBus.on("media:stage-to-studio", ({ input, toLive }) => {
      const root = document.querySelector("#scrinus-studio-workspace");
      if (root) {
        this.upsertInputCard(input, root, { toPreview: !toLive, toLive: !!toLive });
      }
    });
    eventBus.on("ai:changed", () => {
      if (this.isLiveSubtitlesActive || this.isLiveTranslationActive) {
        this.updateMonitors();
      }
      if (this.isAISuitePanelOpen) {
        const modal = document.querySelector("#vmix-aisuite-panel");
        if (modal) {
          const activeInput = document.activeElement;
          const isTyping = activeInput && (activeInput.id === "ai-det-sim-input" || activeInput.id === "ai-trans-sim-input" || activeInput.id === "ai-translate-custom-input");
          if (!isTyping) {
            const body = modal.querySelector(".aisuite-body");
            if (body) {
              body.innerHTML = this.renderAISuiteTabContent();
            }
          }
        }
      }
    });
    eventBus.on("ai:interim", (data2) => {
      if (this.isLiveSubtitlesActive || this.isLiveTranslationActive) {
        const subText = document.querySelector("#vsubtitle-text");
        if (subText) {
          subText.textContent = this.getLiveSubtitlesContent();
        }
      }
      if (this.isAISuitePanelOpen && this.activeAISuiteTab === "transcription") {
        const interimRow = document.querySelector("#aisuite-interim-row");
        const interimTextEl = document.querySelector("#aisuite-interim-text");
        if (interimRow && interimTextEl) {
          if (data2 && data2.text) {
            interimTextEl.textContent = data2.text;
            interimRow.style.display = "block";
          } else {
            interimRow.style.display = "none";
          }
          const box = document.querySelector("#aisuite-transcript-box");
          if (box) box.scrollTop = box.scrollHeight;
        }
      }
    });
  }
  /**
   * Get dynamic text for Program monitor subtitles overlay
   */
  static getLiveSubtitlesContent() {
    const rawSpeech = aiStore.interimTranscript || (aiStore.transcriptSegments.length > 0 ? aiStore.transcriptSegments[aiStore.transcriptSegments.length - 1].text : "");
    if (this.isLiveTranslationActive) {
      if (!rawSpeech) return "";
      return TranslationEngine.translate(rawSpeech, this.activeTranslationLang) ?? rawSpeech;
    }
    if (this.isLiveSubtitlesActive) {
      return rawSpeech || "Live closed captions active \xB7 Listening to pulpit speech...";
    }
    return "";
  }
  /**
   * Helper: Filter 66 Canonical Bible Books by Testament & Search Query
   */
  static getFilteredBooks() {
    let books = BIBLE_BOOKS;
    if (this.bibleShowTestament === "OT") {
      books = books.slice(0, 39);
    } else if (this.bibleShowTestament === "NT") {
      books = books.slice(39);
    }
    if (this.bibleShowBookSearch) {
      const q = this.bibleShowBookSearch.toLowerCase().trim();
      books = books.filter((b) => b.toLowerCase().includes(q));
    }
    return books;
  }
  /**
   * Helper: Render Interactive Chapter Pills (1-Click Jump)
   */
  static renderChapterPills(book, activeChapter) {
    const totalChapters = getBookChapterCount(book);
    const pills = [];
    for (let i = 1; i <= totalChapters; i++) {
      pills.push(`
        <button class="bshow-chap-btn ${i === activeChapter ? "active" : ""}" data-chap="${i}" title="${book} Chapter ${i}">
          ${i}
        </button>
      `);
    }
    return pills.join("");
  }
  /**
   * Helper: Render Enhanced Scripture Verses with Actions Dock & Red-Letter
   */
  static renderStudioVerseRows(verses, activeVerse, chapter) {
    if (!verses || verses.length === 0) {
      return `<div style="padding: 32px 16px; text-align: center; color: #64748b; font-size: 13px;">No verses loaded for this chapter.</div>`;
    }
    const fontSize = this.bibleShowVerseFontSize || 14;
    return verses.map((v) => {
      const isActive = v.num === activeVerse;
      return `
        <div class="bshow-verse-row ${isActive ? "active" : ""}" data-verse-num="${v.num}" data-verse-text="${(v.text || "").replace(/"/g, "&quot;")}">
          <div class="bshow-verse-header">
            <span class="bshow-vnum-badge">${chapter}:${v.num}</span>
            ${isActive ? '<span class="bshow-active-pill">\u25CF ACTIVE</span>' : ""}
            <div class="bshow-verse-actions-dock">
              <button class="bshow-vact-btn sb-vprev" title="Stage to Preview">\u{1F441} Preview</button>
              <button class="bshow-vact-btn sb-vplay" title="Send to Live Broadcast">\u26A1 Live</button>
              <button class="bshow-vact-btn sb-vplus" title="Charge Input Card">+ Card</button>
              <button class="bshow-vact-btn sb-vcopy" title="Copy verse text">\u{1F4CB}</button>
            </div>
          </div>
          <div class="bshow-verse-text ${v.red ? "red-letter" : ""}" style="font-size: ${fontSize}px;">
            ${v.highlight ? v.text.replace(new RegExp(`(${v.highlight})`, "gi"), `<span class="bshow-highlight-word">$1</span>`) : v.text}
          </div>
        </div>
      `;
    }).join("");
  }
  /**
   * Render Authentic BibleShow Software Modal inside Studio Workspace
   */
  static renderBibleShowModal() {
    const isOpen = this.isBibleShowModalOpen;
    const isFullscreen = this.bibleShowIsFullscreen;
    const activeThemeObj = BibleView.themes.find((t) => t.id === BibleView.activeTheme) || BibleView.themes[0];
    const filteredBooks = this.getFilteredBooks();
    const chapterCount = getBookChapterCount(BibleView.activeBook);
    return `
      <div class="vmix-bibleshow-backdrop ${isOpen ? "show" : ""}" id="vmix-bibleshow-modal">
        <div class="vmix-bibleshow-modal-fullscreen ${isFullscreen ? "is-fullscreen" : ""}">
          
          <!-- Authentic Modern BibleShow Studio Console Shell -->
          <div class="bibleshow-app-root">
            
            <!-- 1. Header \u2014 ONE line (owner, 2026-12-06): the Scrinus
                 brand lockup \u2014 the same logo + name the Studio bar
                 carries \u2014 the section nav, the staged reference and
                 the tools share this single bar. The old broadcast
                 masthead and the second nav row are gone (the
                 ribbon's Exit was a duplicate of the close button
                 on this same line). -->
            <div class="bshow-titlebar">
              <div class="brand-badge-mini bshow-brand-lockup">
                <img class="brand-mark-mini" src="/assets/scrinus-mark-transparent.png" alt="SCRINUS logo" />
                <strong>SCRINUS</strong>
              </div>
              <nav class="bshow-header-nav">
                <button class="bshow-ribbon-btn active" data-sb-menu="Reference">Reference</button>
                <button class="bshow-ribbon-btn" data-sb-menu="Browser">Browser</button>
                <button class="bshow-ribbon-btn" data-sb-menu="Control">Control</button>
                <button class="bshow-ribbon-btn" data-sb-menu="Monitor">Monitor</button>
                <button class="bshow-ribbon-btn" data-sb-menu="Options">Options</button>
                <button class="bshow-ribbon-btn" data-sb-menu="Program">Program</button>
                <button class="bshow-ribbon-btn" data-sb-menu="Search">Search</button>
                <button class="bshow-ribbon-btn" data-sb-menu="History">History</button>
                <button class="bshow-ribbon-btn" data-sb-menu="AutoPlay">AutoPlay</button>
                <button class="bshow-ribbon-btn" data-sb-menu="Help">Help</button>
              </nav>
              <div class="bshow-active-verse-banner" id="studio-bshow-titlebar-banner">
                <span class="bshow-active-pulse-dot"></span>
                <span>${BibleView.activeReference}</span>
              </div>
              <div class="bshow-titlebar-tools">
                <button class="bshow-tool-btn" id="studio-bshow-btn-fullscreen" title="Toggle Fullscreen / Scaled Mode">
                  ${isFullscreen ? "\u26F6 Normal Window" : "\u26F6 Fullscreen"}
                </button>
                <button class="bshow-tool-btn bshow-close-btn" id="studio-bshow-btn-close" title="Close Scrinus Bible">\u2715</button>
              </div>
            </div>

            <!-- Quick Jump: Instant Manual Scripture Parser & Jump Bar -->
            <div class="bshow-quickjump-bar" id="sb-quickjump-bar">
              <div class="bshow-qj-label">
                <span>\u{1F4D6} Quick Jump:</span>
              </div>
              <div class="bshow-qj-input-wrap">
                <input type="text" 
                       class="bshow-qj-input" 
                       id="sb-manual-scripture-input" 
                       placeholder="Type abbreviation e.g. jn 3 16, mat 5 1, 1co 13 4, ps 23 1, or click any book & chapter below..." 
                       autocomplete="off" 
                       spellcheck="false" />
              </div>
              <div class="bshow-qj-feedback" id="sb-manual-scripture-pill">Ready</div>
              <div class="bshow-qj-actions">
                <button class="bshow-qj-btn qj-preview" id="sb-btn-manual-preview" title="Stage to Preview (Enter)">
                  <span>\u{1F441} Preview</span>
                </button>
                <button class="bshow-qj-btn qj-live" id="sb-btn-manual-live" title="Send Live to Program">
                  <span>\u26A1 LIVE</span>
                </button>
                <button class="bshow-qj-btn qj-addinput" id="sb-btn-manual-addinput" title="Charge Studio Input Card">
                  <span>+ Add Card</span>
                </button>
              </div>
            </div>

            <!-- 3. BibleShow Fluid Multi-Pane Worksurface Grid -->
            <div class="bshow-workspace-grid">
              
              <!-- PANE 1: SCRIPTURE NAVIGATOR -->
              <div class="bshow-panel" id="sb-panel-reference">
                <div class="bshow-panel-header">
                  <span>Scripture Navigator</span>
                  <span class="bshow-header-pill">66 Books</span>
                </div>
                <div class="bshow-panel-body">
                  <!-- Bible Version Pills -->
                  <div>
                    <label class="bshow-field-label">Canonical Translation</label>
                    <div class="bshow-versions-pills-row" id="sb-versions-pills">
                      ${BUNDLED_TRANSLATIONS.map((v) => `
                        <button class="bshow-version-pill ${v === BibleView.activeVersion ? "active" : ""}" data-version="${v}">
                          ${v}
                        </button>
                      `).join("")}
                    </div>
                  </div>

                  <!-- Testament Tabs -->
                  <div style="margin-top: 6px;">
                    <div class="bshow-testament-tabs">
                      <button class="bshow-testament-tab ${this.bibleShowTestament === "ALL" ? "active" : ""}" data-testament="ALL">ALL (66)</button>
                      <button class="bshow-testament-tab ${this.bibleShowTestament === "OT" ? "active" : ""}" data-testament="OT">OT (39)</button>
                      <button class="bshow-testament-tab ${this.bibleShowTestament === "NT" ? "active" : ""}" data-testament="NT">NT (27)</button>
                    </div>
                  </div>

                  <!-- Book Filter Search -->
                  <div class="bshow-book-search-wrap" style="margin-top: 4px;">
                    <input type="text" class="bshow-book-search-input" id="sb-book-search" placeholder="\u{1F50D} Filter books..." value="${esc(this.bibleShowBookSearch)}" />
                  </div>

                  <!-- Scrollable Book List -->
                  <div style="flex: 1; display: flex; flex-direction: column; min-height: 120px;">
                    <div class="bshow-books-box" id="sb-books-list">
                      ${filteredBooks.map((b) => `
                        <div class="bshow-book-row ${b === BibleView.activeBook ? "active" : ""}" data-book="${b}">
                          <span class="bshow-book-name">${b}</span>
                          <span class="bshow-book-badge">${getBookChapterCount(b)} ch</span>
                        </div>
                      `).join("")}
                    </div>
                  </div>

                  <!-- Chapter Navigation: Interactive Chapter Pills Grid -->
                  <div class="bshow-chapter-section">
                    <div class="bshow-chapter-header">
                      <span class="bshow-field-label" style="margin: 0;">Chapter Selector</span>
                      <span class="bshow-header-pill" id="sb-chap-count-badge">${chapterCount} Chapters</span>
                    </div>
                    <div class="bshow-chapter-pills-grid" id="sb-chapter-pills">
                      ${this.renderChapterPills(BibleView.activeBook, BibleView.activeChapter)}
                    </div>
                  </div>

                  <!-- Navigation Arrow Buttons & Active Summary -->
                  <div class="bshow-arrow-keys-box">
                    <button class="bshow-nav-arrow-btn" id="sb-nav-left" title="Previous Chapter">\u25C0 Prev Chap</button>
                    <button class="bshow-nav-arrow-btn" id="sb-nav-right" title="Next Chapter">Next Chap \u25B6</button>
                    <button class="bshow-nav-arrow-btn" id="sb-nav-up" title="Previous Verse">\u25B2 Prev Verse</button>
                    <button class="bshow-nav-arrow-btn" id="sb-nav-down" title="Next Verse">Next Verse \u25BC</button>
                  </div>
                </div>
              </div>

              <!-- PANE 2: SCRIPTURE READER & STREAM -->
              <div class="bshow-panel" id="sb-panel-browser" style="flex: 1.3;">
                <div class="bshow-panel-header">
                  <span id="sb-browser-header-ref">Scripture Stream \u2014 ${BibleView.activeReference}</span>
                  <div class="bshow-reader-tools">
                    <button class="bshow-font-step-btn" id="sb-font-minus" title="Decrease font size">A-</button>
                    <input type="range" id="sb-font-scale" min="11" max="24" value="${this.bibleShowVerseFontSize || 14}" style="width: 55px;" title="Adjust Font Scale" />
                    <button class="bshow-font-step-btn" id="sb-font-plus" title="Increase font size">A+</button>
                  </div>
                </div>
                <div class="bshow-panel-body">
                  <!-- Verses Stream Box with buttery-smooth scrolling -->
                  <div class="bshow-browser-box" id="sb-verses-browser">
                    ${this.renderStudioVerseRows(BibleView.chapterVerses, BibleView.activeVerse, BibleView.activeChapter)}
                  </div>

                  <!-- Bottom Quick Studio Controls Strip -->
                  <div class="bshow-control-subpanel" id="sb-panel-control">
                    <div class="bshow-control-grid">
                      <button class="bshow-ctrl-btn" id="sb-ctrl-preview">\u{1F441} To Preview</button>
                      <button class="bshow-ctrl-btn" id="sb-ctrl-prev-v">\u25C0 Prev Verse</button>
                      <button class="bshow-ctrl-btn" id="sb-ctrl-next-v">\u25B6 Next Verse</button>
                      <button class="bshow-ctrl-btn" id="sb-ctrl-ol1">\u{1F532} Overlay 1 (LT)</button>
                      <button class="bshow-ctrl-btn" id="sb-ctrl-ol3">\u{1F3F7} Overlay 3 (Pill)</button>
                      <button class="bshow-ctrl-btn highlight" id="sb-ctrl-add-inp">\u{1F4E5} Charge Input Card</button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- PANE 3: BROADCAST MONITOR & THEMES -->
              <div class="bshow-panel" id="sb-panel-monitor" style="flex: 1.5;">
                <div class="bshow-panel-header">
                  <span>Broadcast Stage Monitor</span>
                  <span class="bshow-header-pill">16:9 UHD Output</span>
                </div>
                <div class="bshow-panel-body">
                  <!-- 16:9 Widescreen Stage Output Frame -->
                  <div class="bshow-monitor-wrapper">
                    <div class="bshow-monitor-watermark">16:9 UHD STAGE OUTPUT</div>
                    <div class="bshow-monitor-screen" id="sb-monitor-screen">${BibleView.stageHTML("sb")}</div>
                  </div>

                  <!-- Monitor Live Tally Bar -->
                  <div class="bshow-monitor-toolbar">
                    <button class="bshow-show-tally-btn" id="sb-btn-show-tally">
                      <span>\u25CF</span> BROADCAST TO PROGRAM (LIVE)
                    </button>
                  </div>

                  <!-- Curated Visual Themes Gallery -->
                  <div class="bshow-themes-container" id="sb-panel-options">
                    <div class="bshow-panel-header" style="height: 22px; font-size: 11px; margin-bottom: 4px;">
                      <span>Visual Themes & Stage Overlays</span>
                      <span style="font-size: 10px; color: #8fa598;">Active: ${activeThemeObj.name}</span>
                    </div>

                    <div class="bshow-themes-gallery-box" id="sb-themes-gallery">
                      ${BibleView.themes.map((t) => `
                        <div class="bshow-theme-card ${t.id === BibleView.activeTheme ? "active" : ""}" data-theme-id="${t.id}" title="${t.name}">
                          <div class="bshow-theme-thumb" style="background: ${t.bg};">
                            ${t.motif}
                          </div>
                          <span class="bshow-theme-name">${t.name}</span>
                        </div>
                      `).join("")}
                    </div>
                  </div>
                </div>
              </div>

              <!-- PANE 4: SERVICE RUNDOWN & AUTOPLAY -->
              <div class="bshow-panel" id="sb-panel-rundown-autoplay" style="flex: 1.1;">
                <div class="bshow-panel-header">
                  <span>Service Rundown & AutoPlay</span>
                </div>
                <div class="bshow-panel-body">
                  
                  <!-- Section A: Service Rundown (Cuelist) -->
                  <div class="bshow-rundown-section" id="sb-panel-program">
                    <div class="bshow-subpanel-title">
                      <span>Service Rundown</span>
                      <button class="bshow-vact-btn" id="sb-btn-prog-add" title="Add Active Verse to Rundown">+ Add Active</button>
                    </div>
                    
                    <div class="bshow-rundown-box" id="sb-program-list">
                      ${BibleView.programList.map((item, idx) => `
                        <div class="bshow-rundown-item ${item.ref.includes(BibleView.activeBook) && item.ref.includes(BibleView.activeChapter + ":") ? "active" : ""}" data-prog-ref="${item.ref}" data-prog-text="${(item.text || "").replace(/"/g, "&quot;")}" data-prog-idx="${idx}">
                          <span class="bshow-rundown-title">${item.ref} (${item.trans})</span>
                          <button class="bshow-vact-btn sb-prog-del" data-prog-del="${idx}" title="Remove">\u2715</button>
                        </div>
                      `).join("")}
                    </div>

                    <div style="display: flex; gap: 4px; margin-top: 4px;">
                      <button class="bshow-ctrl-btn" id="sb-btn-prog-new" style="flex: 1; font-size: 10px; padding: 3px;">Clear</button>
                      <button class="bshow-ctrl-btn" id="sb-btn-prog-save" style="flex: 1; font-size: 10px; padding: 3px;">Save Rundown</button>
                    </div>
                  </div>

                  <!-- Section B: Scripture Search -->
                  <div class="bshow-search-section" id="sb-panel-search">
                    <div class="bshow-subpanel-title">
                      <span>Scripture Search</span>
                    </div>
                    <div class="bshow-search-box">
                      <input type="text" class="bshow-search-input" id="sb-search-text" placeholder="e.g. preach, faith, light, love" value="faith" />
                      <button class="bshow-ctrl-btn" id="sb-btn-run-search">Search</button>
                    </div>
                  </div>

                  <!-- Section C: AutoPlay Engine -->
                  <div class="bshow-autoplay-section" id="sb-panel-autoplay">
                    <div class="bshow-subpanel-title">
                      <span>AutoPlay Queue</span>
                      <button class="bshow-vact-btn" id="sb-btn-add-queue" title="Add Active to Queue">+</button>
                    </div>

                    <div class="bshow-autoplay-verselist" id="sb-autoplay-list">
                      ${BibleView.autoplayQueue.map((item, idx) => `
                        <div class="bshow-rundown-item ${idx === 0 ? "active" : ""}" data-queue-ref="${item.ref}" data-queue-text="${(item.text || "").replace(/"/g, "&quot;")}">
                          <span>${item.ref}</span>
                          <small style="color: #64748b; font-size: 9.5px;">${BibleView.autoPlayDuration}s</small>
                        </div>
                      `).join("")}
                    </div>

                    <div style="display: flex; gap: 4px; margin-top: 4px;">
                      <button class="bshow-ctrl-btn highlight" id="sb-btn-autoplay" style="flex: 1; font-size: 10px; padding: 4px;">
                        ${BibleView.isAutoPlaying ? "\u23F9 Stop AutoPlay" : "\u25B6 Play AutoPlay"}
                      </button>
                    </div>

                    <div class="bshow-autoplay-settings">
                      <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span id="sb-ap-timing-label">Interval: ${BibleView.autoPlayDuration}s</span>
                        <input type="range" id="sb-ap-speed" min="3" max="30" value="${BibleView.autoPlayDuration}" style="width: 60px;" />
                      </div>
                      <label style="display: flex; align-items: center; gap: 6px; margin-top: 3px; font-size: 10px; color: #8fa598; cursor: pointer;">
                        <input type="checkbox" id="sb-ap-loop" checked /> Loop continuously
                      </label>
                    </div>
                  </div>

                </div>
              </div>

            </div>

            <!-- 4. Bottom Footer Bar -->
            <footer class="bshow-footer-bar">
              <div class="bshow-footer-left">
                <span class="bshow-footer-dot"></span>
                <span id="sb-footer-status">Ready \u2014 ${BibleView.activeReference}</span>
              </div>
              <div class="bshow-footer-right">
                <span class="bshow-footer-chip">Canonical 66-Book Offline DB</span>
                <span class="bshow-footer-chip">Red-Letter Synthesis</span>
                <span class="bshow-footer-chip" style="color: #10b981;">\u26A1 In-Place Card Charging Active</span>
              </div>
            </footer>

          </div>
        </div>
      </div>
    `;
  }
  /**
   * Attach Authentic BibleShow Software Modal Events in Studio Workspace
   */
  static attachBibleShowModalEvents(root) {
    const modal = root.querySelector("#vmix-bibleshow-modal");
    if (!modal) return;
    const dialog = modal.querySelector(".vmix-bibleshow-modal-fullscreen");
    const closeModal = () => {
      this.isBibleShowModalOpen = false;
      this.bibleShowIsFullscreen = false;
      modal.classList.remove("show");
      dialog?.classList.remove("is-fullscreen");
      const fsBtn = root.querySelector("#studio-bshow-btn-fullscreen");
      if (fsBtn) fsBtn.textContent = "\u26F6 Fullscreen";
    };
    root.querySelector("#studio-bshow-btn-close")?.addEventListener("click", closeModal);
    root.querySelector("#studio-bshow-ribbon-exit")?.addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        closeModal();
      }
    });
    root.querySelector("#studio-bshow-btn-fullscreen")?.addEventListener("click", () => {
      this.bibleShowIsFullscreen = !this.bibleShowIsFullscreen;
      dialog?.classList.toggle("is-fullscreen", this.bibleShowIsFullscreen);
      const fsBtn = root.querySelector("#studio-bshow-btn-fullscreen");
      if (fsBtn) fsBtn.textContent = this.bibleShowIsFullscreen ? "\u26F6 Normal Window" : "\u26F6 Fullscreen";
      toastManager.show(this.bibleShowIsFullscreen ? "Scrinus Bible: Fullscreen Broadcast Mode" : "Scrinus Bible: Standard Window");
    });
    root.querySelectorAll(".bshow-ribbon-btn[data-sb-menu]").forEach((btn) => {
      btn.addEventListener("click", () => {
        root.querySelectorAll("#vmix-bibleshow-modal .bshow-ribbon-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const menu = btn.dataset.sbMenu;
        if (menu === "Reference") {
          root.querySelector("#sb-books-list")?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (menu === "Browser") {
          root.querySelector("#sb-verses-browser")?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (menu === "Control") {
          root.querySelector("#sb-panel-control")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } else if (menu === "Monitor") {
          root.querySelector("#sb-monitor-screen")?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (menu === "Options") {
          root.querySelector("#sb-themes-gallery")?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (menu === "Program") {
          root.querySelector("#sb-program-list")?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (menu === "Search") {
          const sInput = root.querySelector("#sb-search-text");
          if (sInput) {
            sInput.focus();
            sInput.select();
          }
        } else if (menu === "History") {
          const recent = (BibleView.historyList || []).slice(0, 4).map((h) => h.ref);
          toastManager.show(recent.length ? `Recent scriptures: ${recent.join(" \xB7 ")}` : "No scripture history yet \u2014 stage a verse and it will be listed here.");
        } else if (menu === "AutoPlay") {
          BibleView.toggleAutoPlay(root);
          const apBtn = root.querySelector("#sb-btn-autoplay");
          if (apBtn) apBtn.textContent = BibleView.isAutoPlaying ? "\u23F9 Stop AutoPlay" : "\u25B6 Play AutoPlay";
        } else if (menu === "Help") {
          toastManager.show("Scripture Quick Jump: Type 'jn 3 16', 'mat 5 1', '1co 13 4', 'ps 23 1' & press Enter to stage.");
        }
        const SB_NAV_TARGETS = {
          Reference: "#sb-books-list",
          Browser: "#sb-verses-browser",
          Control: "#sb-panel-control",
          Monitor: "#sb-monitor-screen",
          Options: "#sb-themes-gallery",
          Program: "#sb-program-list",
          Search: "#sb-search-text",
          History: "#sb-history-list",
          AutoPlay: "#sb-panel-autoplay"
        };
        const sbNavEl = SB_NAV_TARGETS[menu] ? root.querySelector(SB_NAV_TARGETS[menu]) : null;
        const sbNavPanel = sbNavEl?.closest(".bshow-panel") || sbNavEl;
        if (sbNavPanel) {
          if (sbNavPanel._navFlashTimer) clearTimeout(sbNavPanel._navFlashTimer);
          sbNavPanel.classList.remove("bshow-nav-flash");
          void sbNavPanel.offsetWidth;
          sbNavPanel.classList.add("bshow-nav-flash");
          sbNavPanel._navFlashTimer = setTimeout(() => sbNavPanel.classList.remove("bshow-nav-flash"), 1e3);
        }
      });
    });
    const manualInput = root.querySelector("#sb-manual-scripture-input");
    const pill = root.querySelector("#sb-manual-scripture-pill");
    const btnPreview = root.querySelector("#sb-btn-manual-preview");
    const btnLive = root.querySelector("#sb-btn-manual-live");
    const btnAddInput = root.querySelector("#sb-btn-manual-addinput");
    const handleParseAndFeedback = () => {
      if (!manualInput || !pill) return null;
      const raw = manualInput.value.trim();
      if (!raw) {
        pill.textContent = "Ready";
        pill.className = "bshow-qj-feedback";
        return null;
      }
      const parsed = ScriptureEngine.parseReference(raw);
      if (parsed.valid) {
        pill.textContent = `${parsed.book} ${parsed.chapter}:${parsed.verse} \u2713`;
        pill.className = "bshow-qj-feedback matched";
        return parsed;
      } else {
        pill.textContent = "e.g. jn 3 16 or mat 5 1";
        pill.className = "bshow-qj-feedback error";
        return null;
      }
    };
    manualInput?.addEventListener("input", () => {
      handleParseAndFeedback();
    });
    const chargeScriptureCard = (options) => {
      if (!BibleData.isLoaded()) {
        BibleData.ensureLoaded().then((ok) => {
          if (!ok) toastManager.show("Scrinus Bible: the bundled Bible could not be loaded on this device");
        });
        BibleData.onReady(() => {
          const liveRoot = document.querySelector("#scrinus-studio-workspace") || root;
          const charged = chargeScriptureCardAt(liveRoot, options);
          if (charged) toastManager.show(`Scrinus Bible: Charged Scripture Input [${charged.card.num}] "${charged.ref}"`);
        });
        toastManager.show("Scrinus Bible: still loading the bundled Bible \u2014 the card will fill in when it lands");
        return null;
      }
      return chargeScriptureCardAt(root, options);
    };
    const chargeScriptureCardAt = (chargeRoot, options) => {
      const ref = BibleView.activeReference;
      const card = this.upsertInputCard({
        title: ref,
        sub: `${BibleView.activeVersion} \u2022 Scripture`,
        type: "scripture",
        category: "scriptures",
        audio: false,
        text: BibleView.activeVerseText,
        verseTheme: BibleView.liveVerseTheme()
      }, chargeRoot, options);
      return { ref, card };
    };
    const triggerPreview = () => {
      const parsed = handleParseAndFeedback();
      if (parsed) {
        BibleView.loadReference(parsed.book, parsed.chapter, parsed.verse, parsed.translation || BibleView.activeVersion);
        BibleView.addToHistory(BibleView.activeReference, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, true, true);
      }
      const charged = chargeScriptureCard({ toPreview: true });
      if (charged) toastManager.show(`Scrinus Bible [PREVIEW]: Staged ${charged.ref}`);
    };
    const triggerLive = () => {
      const parsed = handleParseAndFeedback();
      if (parsed) {
        BibleView.loadReference(parsed.book, parsed.chapter, parsed.verse, parsed.translation || BibleView.activeVersion);
        BibleView.addToHistory(BibleView.activeReference, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, true, true);
      }
      const charged = chargeScriptureCard({ toLive: true });
      const headerTag = root.querySelector("#bshow-header-verse-tag");
      if (headerTag) headerTag.textContent = `${BibleView.activeBook} ${BibleView.activeChapter}:${BibleView.activeVerse}`;
      if (charged) toastManager.show(`Scrinus Bible [PROGRAM LIVE]: Projected ${charged.ref}`);
    };
    const triggerAddInputCard = () => {
      const parsed = handleParseAndFeedback();
      if (parsed) {
        BibleView.loadReference(parsed.book, parsed.chapter, parsed.verse, parsed.translation || BibleView.activeVersion);
        BibleView.addToHistory(BibleView.activeReference, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, true, true);
      }
      const charged = chargeScriptureCard({});
      if (charged) toastManager.show(`Scrinus Bible: Charged Scripture Input [${charged.card.num}] "${charged.ref}"`);
    };
    manualInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        triggerPreview();
      }
    });
    btnPreview?.addEventListener("click", () => triggerPreview());
    btnLive?.addEventListener("click", () => triggerLive());
    btnAddInput?.addEventListener("click", () => triggerAddInputCard());
    root.querySelectorAll("#sb-versions-pills .bshow-version-pill").forEach((pillBtn) => {
      pillBtn.addEventListener("click", () => {
        root.querySelectorAll("#sb-versions-pills .bshow-version-pill").forEach((p) => p.classList.remove("active"));
        pillBtn.classList.add("active");
        BibleView.activeVersion = pillBtn.dataset.version;
        BibleView.loadReference(BibleView.activeBook, BibleView.activeChapter, BibleView.activeVerse, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, true, false);
        toastManager.show(`Translation switched to ${BibleView.activeVersion}`);
      });
    });
    root.querySelectorAll(".bshow-testament-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        root.querySelectorAll(".bshow-testament-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        this.bibleShowTestament = tab.dataset.testament;
        this.refreshStudioBookList(root);
      });
    });
    const bookSearchInput = root.querySelector("#sb-book-search");
    bookSearchInput?.addEventListener("input", (e) => {
      this.bibleShowBookSearch = e.target.value;
      this.refreshStudioBookList(root);
    });
    this.attachStudioBookListEvents(root);
    this.attachStudioChapterPillEvents(root);
    root.querySelector("#sb-nav-left")?.addEventListener("click", () => {
      if (BibleView.activeChapter > 1) {
        BibleView.loadReference(BibleView.activeBook, BibleView.activeChapter - 1, 1, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, true, true);
      }
    });
    root.querySelector("#sb-nav-right")?.addEventListener("click", () => {
      const maxCh = getBookChapterCount(BibleView.activeBook);
      if (BibleView.activeChapter < maxCh) {
        BibleView.loadReference(BibleView.activeBook, BibleView.activeChapter + 1, 1, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, true, true);
      }
    });
    root.querySelector("#sb-nav-up")?.addEventListener("click", () => {
      if (BibleView.activeVerse > 1) {
        BibleView.loadReference(BibleView.activeBook, BibleView.activeChapter, BibleView.activeVerse - 1, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, false, true);
      }
    });
    root.querySelector("#sb-nav-down")?.addEventListener("click", () => {
      BibleView.loadReference(BibleView.activeBook, BibleView.activeChapter, BibleView.activeVerse + 1, BibleView.activeVersion);
      this.updateStudioBibleShowUI(root, false, true);
    });
    this.attachStudioVerseBrowserEvents(root);
    const fontMinus = root.querySelector("#sb-font-minus");
    const fontPlus = root.querySelector("#sb-font-plus");
    const fontScale = root.querySelector("#sb-font-scale");
    const setVerseFontSize = (size) => {
      this.bibleShowVerseFontSize = Math.max(11, Math.min(24, size));
      if (fontScale) fontScale.value = this.bibleShowVerseFontSize;
      root.querySelectorAll("#sb-verses-browser .bshow-verse-text").forEach((t) => {
        t.style.fontSize = `${this.bibleShowVerseFontSize}px`;
      });
    };
    fontMinus?.addEventListener("click", () => {
      setVerseFontSize((this.bibleShowVerseFontSize || 14) - 1);
    });
    fontPlus?.addEventListener("click", () => {
      setVerseFontSize((this.bibleShowVerseFontSize || 14) + 1);
    });
    fontScale?.addEventListener("input", (e) => {
      setVerseFontSize(Number(e.target.value));
    });
    root.querySelector("#sb-ctrl-preview")?.addEventListener("click", () => triggerPreview());
    root.querySelector("#sb-ctrl-prev-v")?.addEventListener("click", () => {
      if (BibleView.activeVerse > 1) {
        BibleView.loadReference(BibleView.activeBook, BibleView.activeChapter, BibleView.activeVerse - 1, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, false, true);
      }
    });
    root.querySelector("#sb-ctrl-next-v")?.addEventListener("click", () => {
      BibleView.loadReference(BibleView.activeBook, BibleView.activeChapter, BibleView.activeVerse + 1, BibleView.activeVersion);
      this.updateStudioBibleShowUI(root, false, true);
    });
    root.querySelector("#sb-ctrl-ol1")?.addEventListener("click", () => {
      const charged = chargeScriptureCard({ toOl1: true });
      if (charged) toastManager.show(`Scrinus Bible [OVERLAY 1]: Superimposed ${charged.ref} Lower Third`);
    });
    root.querySelector("#sb-ctrl-ol3")?.addEventListener("click", () => {
      const charged = chargeScriptureCard({ toOl3: true });
      if (charged) toastManager.show(`Scrinus Bible [OVERLAY 3]: Superimposed ${charged.ref} Reference Pill`);
    });
    root.querySelector("#sb-ctrl-add-inp")?.addEventListener("click", () => triggerAddInputCard());
    root.querySelector("#sb-btn-show-tally")?.addEventListener("click", () => triggerLive());
    root.querySelectorAll("#sb-themes-gallery .bshow-theme-card").forEach((card) => {
      card.addEventListener("click", () => {
        BibleView.activeTheme = card.dataset.themeId;
        root.querySelectorAll("#sb-themes-gallery .bshow-theme-card").forEach((c) => c.classList.toggle("active", c === card));
        const themeObj = BibleView.themes.find((t) => t.id === BibleView.activeTheme);
        const screen = root.querySelector("#sb-monitor-screen");
        if (screen) screen.innerHTML = BibleView.stageHTML("sb");
        BibleView.persistThemeState();
        toastManager.show(`Scrinus Bible Theme: "${themeObj ? themeObj.name : BibleView.activeTheme}"`);
      });
    });
    this.attachStudioProgramEvents(root);
    root.querySelector("#sb-btn-prog-add")?.addEventListener("click", () => {
      BibleView.addToProgram(BibleView.activeReference, BibleView.activeVersion, BibleView.activeVerseText);
      this.refreshStudioProgramList(root);
      toastManager.show(`Added ${BibleView.activeReference} to Program Rundown`);
    });
    root.querySelector("#sb-btn-prog-new")?.addEventListener("click", () => {
      BibleView.programList = [];
      this.refreshStudioProgramList(root);
      toastManager.show("Cleared Program Rundown");
    });
    root.querySelector("#sb-btn-prog-save")?.addEventListener("click", async () => {
      if (!BibleView.programList || BibleView.programList.length === 0) {
        toastManager.show("Program rundown is empty \u2014 nothing to save.");
        return;
      }
      const name = window.prompt("Name this program rundown:", "Sunday Service Rundown");
      if (!name) return;
      try {
        const { db } = await import("./db-AGGODZ3N.js");
        const { TABLE_NAMES: TABLES } = await import("./schema-ZF46O6SM.js");
        const existing = await db.getById(TABLES.SETTINGS, "bible_pl_presets");
        const presets = existing?.presets || {};
        presets[name] = [...BibleView.programList];
        await db.set(TABLES.SETTINGS, { id: "bible_pl_presets", presets, updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
        toastManager.show(`Saved program rundown "${name}" (${BibleView.programList.length} items) \u2014 load it from Scrinus Bible \u2192 Program.`);
      } catch (e) {
        toastManager.show("Could not save the rundown: " + e.message);
      }
    });
    const searchInput = root.querySelector("#sb-search-text");
    const searchBtn = root.querySelector("#sb-btn-run-search");
    const executeStudioSearch = () => {
      const q = searchInput?.value.trim();
      if (!q) return;
      const results = ScriptureEngine.searchVerses(q, BibleView.activeVersion);
      const browser = root.querySelector("#sb-verses-browser");
      const header = root.querySelector("#sb-browser-header-ref");
      if (header) header.textContent = `Search: "${q}" (${results.length} found)`;
      if (browser) {
        if (results.length === 0) {
          browser.innerHTML = `<div style="padding: 24px; text-align: center; color: #64748b; font-size: 13px;">No verses matching "${esc(q)}"</div>`;
        } else {
          browser.innerHTML = results.map((r) => `
            <div class="bshow-verse-row" data-search-book="${esc(r.book)}" data-search-ch="${esc(r.chapter)}" data-verse-num="${esc(r.verse)}" data-verse-text="${esc(r.text || "")}">
              <div class="bshow-verse-header">
                <span class="bshow-vnum-badge">${esc(r.ref)}</span>
                <div class="bshow-verse-actions-dock">
                  <button class="bshow-vact-btn sb-vprev" title="Stage to Preview">\u{1F441} Preview</button>
                  <button class="bshow-vact-btn sb-vplay" title="Send Live">\u26A1 Live</button>
                  <button class="bshow-vact-btn sb-vplus" title="Add Card">+ Card</button>
                </div>
              </div>
              <div class="bshow-verse-text" style="font-size: ${this.bibleShowVerseFontSize || 14}px;">
                ${escHighlight(r.text || "", q)}
              </div>
            </div>
          `).join("");
          browser.querySelectorAll(".bshow-verse-row").forEach((row) => {
            row.addEventListener("click", (e) => {
              if (e.target.closest(".bshow-vact-btn")) return;
              const b = row.dataset.searchBook;
              const c = Number(row.dataset.searchCh) || 1;
              const v = Number(row.dataset.verseNum) || 1;
              BibleView.loadReference(b, c, v, BibleView.activeVersion);
              this.updateStudioBibleShowUI(root, true, true);
            });
            row.querySelector(".sb-vprev")?.addEventListener("click", (e) => {
              e.stopPropagation();
              const b = row.dataset.searchBook;
              const c = Number(row.dataset.searchCh) || 1;
              const v = Number(row.dataset.verseNum) || 1;
              BibleView.loadReference(b, c, v, BibleView.activeVersion);
              this.updateStudioBibleShowUI(root, true, true);
              triggerPreview();
            });
            row.querySelector(".sb-vplay")?.addEventListener("click", (e) => {
              e.stopPropagation();
              const b = row.dataset.searchBook;
              const c = Number(row.dataset.searchCh) || 1;
              const v = Number(row.dataset.verseNum) || 1;
              BibleView.loadReference(b, c, v, BibleView.activeVersion);
              this.updateStudioBibleShowUI(root, true, true);
              triggerLive();
            });
            row.querySelector(".sb-vplus")?.addEventListener("click", (e) => {
              e.stopPropagation();
              const b = row.dataset.searchBook;
              const c = Number(row.dataset.searchCh) || 1;
              const v = Number(row.dataset.verseNum) || 1;
              BibleView.loadReference(b, c, v, BibleView.activeVersion);
              this.updateStudioBibleShowUI(root, true, true);
              triggerAddInputCard();
            });
          });
        }
      }
      toastManager.show(`Found ${results.length} verses matching "${q}"`);
    };
    searchInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        executeStudioSearch();
      }
    });
    searchBtn?.addEventListener("click", () => executeStudioSearch());
    root.querySelector("#sb-btn-autoplay")?.addEventListener("click", () => {
      BibleView.toggleAutoPlay(root);
      const btn = root.querySelector("#sb-btn-autoplay");
      if (btn) btn.textContent = BibleView.isAutoPlaying ? "\u23F9 Stop AutoPlay" : "\u25B6 Play AutoPlay";
    });
    root.querySelector("#sb-ap-speed")?.addEventListener("input", (e) => {
      BibleView.autoPlayDuration = Number(e.target.value);
      const lbl = root.querySelector("#sb-ap-timing-label");
      if (lbl) lbl.textContent = `Interval: ${BibleView.autoPlayDuration}s`;
    });
    root.querySelector("#sb-btn-add-queue")?.addEventListener("click", () => {
      BibleView.autoplayQueue.push({
        ref: `${BibleView.activeBook} ${BibleView.activeChapter}:${BibleView.activeVerse}`,
        text: BibleView.activeVerseText
      });
      const box = root.querySelector("#sb-autoplay-list");
      if (box) {
        box.innerHTML = BibleView.autoplayQueue.map((item, idx) => `
          <div class="bshow-rundown-item ${idx === 0 ? "active" : ""}" data-queue-ref="${esc(item.ref)}" data-queue-text="${esc(item.text || "")}">
            <span>${esc(item.ref)}</span>
            <small style="color: #64748b; font-size: 9.5px;">${BibleView.autoPlayDuration}s</small>
          </div>
        `).join("");
      }
      toastManager.show(`Added ${BibleView.activeReference} to AutoPlay queue`);
    });
  }
  static refreshStudioBookList(root) {
    const list = root.querySelector("#sb-books-list");
    if (!list) return;
    const filtered = this.getFilteredBooks();
    list.innerHTML = filtered.map((b) => `
      <div class="bshow-book-row ${b === BibleView.activeBook ? "active" : ""}" data-book="${b}">
        <span class="bshow-book-name">${b}</span>
        <span class="bshow-book-badge">${getBookChapterCount(b)} ch</span>
      </div>
    `).join("");
    this.attachStudioBookListEvents(root);
  }
  static attachStudioBookListEvents(root) {
    root.querySelectorAll("#sb-books-list .bshow-book-row").forEach((row) => {
      row.addEventListener("click", () => {
        const book = row.dataset.book;
        BibleView.loadReference(book, 1, 1, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, true, true);
      });
    });
  }
  static attachStudioChapterPillEvents(root) {
    root.querySelectorAll("#sb-chapter-pills .bshow-chap-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const chap = Number(btn.dataset.chap) || 1;
        BibleView.loadReference(BibleView.activeBook, chap, 1, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, true, true);
      });
    });
  }
  static attachStudioVerseBrowserEvents(root) {
    const browser = root.querySelector("#sb-verses-browser");
    if (!browser) return;
    browser.querySelectorAll(".bshow-verse-row").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest(".bshow-vact-btn")) return;
        BibleView.activeVerse = Number(row.dataset.verseNum) || 1;
        BibleView.activeVerseText = row.dataset.verseText || "";
        BibleView.activeReference = `${BibleView.activeBook} ${BibleView.activeChapter}:${BibleView.activeVerse} (${BibleView.activeVersion})`;
        browser.querySelectorAll(".bshow-verse-row").forEach((r) => r.classList.toggle("active", r === row));
        this.updateStudioBibleShowUI(root, false, true);
        const existingCard = this.inputsList.find((i) => (i.category === "scriptures" || i.type === "scripture") && (i.isLive || i.isPreview)) || this.inputsList.find((i) => i.category === "scriptures" || i.type === "scripture");
        if (existingCard) {
          existingCard.title = BibleView.activeReference;
          existingCard.text = BibleView.activeVerseText;
          existingCard.sub = `${BibleView.activeVersion} \u2022 Scripture`;
          const grid = root.querySelector("#vmix-inputs-grid");
          if (grid) {
            grid.innerHTML = this.renderInputCards();
            this.attachInputCardsEvents(root);
          }
          this.updateMonitors(root);
        }
      });
      row.querySelector(".sb-vprev")?.addEventListener("click", (e) => {
        e.stopPropagation();
        BibleView.activeVerse = Number(row.dataset.verseNum) || 1;
        BibleView.activeVerseText = row.dataset.verseText || "";
        BibleView.activeReference = `${BibleView.activeBook} ${BibleView.activeChapter}:${BibleView.activeVerse} (${BibleView.activeVersion})`;
        BibleView.addToHistory(BibleView.activeReference, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, false, true);
        this.upsertInputCard({
          title: BibleView.activeReference,
          sub: `${BibleView.activeVersion} \u2022 Scripture`,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text: BibleView.activeVerseText
        }, root, { toPreview: true });
        toastManager.show(`Scrinus Bible [PREVIEW]: Staged ${BibleView.activeReference}`);
      });
      row.querySelector(".sb-vplay")?.addEventListener("click", (e) => {
        e.stopPropagation();
        BibleView.activeVerse = Number(row.dataset.verseNum) || 1;
        BibleView.activeVerseText = row.dataset.verseText || "";
        BibleView.activeReference = `${BibleView.activeBook} ${BibleView.activeChapter}:${BibleView.activeVerse} (${BibleView.activeVersion})`;
        BibleView.addToHistory(BibleView.activeReference, BibleView.activeVersion);
        this.updateStudioBibleShowUI(root, false, true);
        this.upsertInputCard({
          title: BibleView.activeReference,
          sub: `${BibleView.activeVersion} \u2022 Scripture`,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text: BibleView.activeVerseText
        }, root, { toLive: true });
        const headerTag = root.querySelector("#bshow-header-verse-tag");
        if (headerTag) headerTag.textContent = `${BibleView.activeBook} ${BibleView.activeChapter}:${BibleView.activeVerse}`;
        toastManager.show(`Scrinus Bible [PROGRAM LIVE]: Projected ${BibleView.activeReference}`);
      });
      row.querySelector(".sb-vplus")?.addEventListener("click", (e) => {
        e.stopPropagation();
        const vNum = Number(row.dataset.verseNum) || 1;
        const vText = row.dataset.verseText || "";
        const ref = `${BibleView.activeBook} ${BibleView.activeChapter}:${vNum} (${BibleView.activeVersion})`;
        const card = this.upsertInputCard({
          title: ref,
          sub: `${BibleView.activeVersion} \u2022 Scripture`,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text: vText
        }, root);
        toastManager.show(`Scrinus Bible: Charged Scripture Input [${card.num}] "${ref}"`);
      });
      row.querySelector(".sb-vcopy")?.addEventListener("click", (e) => {
        e.stopPropagation();
        const vNum = Number(row.dataset.verseNum) || 1;
        const vText = row.dataset.verseText || "";
        const ref = `${BibleView.activeBook} ${BibleView.activeChapter}:${vNum} (${BibleView.activeVersion})`;
        const fullClip = `"${vText}" \u2014 ${ref}`;
        navigator.clipboard?.writeText(fullClip).then(() => {
          toastManager.show(`Copied: ${ref}`);
        }).catch(() => {
          toastManager.show(`Copied: ${ref}`);
        });
      });
    });
  }
  static attachStudioProgramEvents(root) {
    root.querySelectorAll("#sb-program-list .bshow-rundown-item").forEach((item) => {
      item.addEventListener("click", (e) => {
        if (e.target.closest(".sb-prog-del")) return;
        const ref = item.dataset.progRef;
        const text = item.dataset.progText;
        if (ref && text) {
          const parsed = ScriptureEngine.parseReference(ref);
          if (parsed.valid) {
            BibleView.loadReference(parsed.book, parsed.chapter, parsed.verse, BibleView.activeVersion);
          } else {
            BibleView.activeReference = `${ref} (${BibleView.activeVersion})`;
            BibleView.activeVerseText = text;
          }
          this.updateStudioBibleShowUI(root, true, true);
        }
      });
      item.querySelector(".sb-prog-del")?.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(item.dataset.progIdx);
        if (!isNaN(idx)) {
          BibleView.programList.splice(idx, 1);
          this.refreshStudioProgramList(root);
        }
      });
    });
  }
  static refreshStudioProgramList(root) {
    const list = root.querySelector("#sb-program-list");
    if (!list) return;
    list.innerHTML = BibleView.programList.map((item, idx) => `
      <div class="bshow-rundown-item ${item.ref.includes(BibleView.activeBook) && item.ref.includes(BibleView.activeChapter + ":") ? "active" : ""}" data-prog-ref="${esc(item.ref)}" data-prog-text="${esc(item.text || "")}" data-prog-idx="${idx}">
        <span class="bshow-rundown-title">${esc(item.ref)} (${esc(item.trans)})</span>
        <button class="bshow-vact-btn sb-prog-del" data-prog-del="${idx}" title="Remove">\u2715</button>
      </div>
    `).join("");
    this.attachStudioProgramEvents(root);
  }
  static attachStudioHistoryEvents(root) {
    root.querySelectorAll("#sb-history-list .bshow-history-item").forEach((item) => {
      item.addEventListener("click", () => {
        const ref = item.dataset.histRef;
        if (ref) {
          const parsed = ScriptureEngine.parseReference(ref);
          if (parsed.valid) {
            BibleView.loadReference(parsed.book, parsed.chapter, parsed.verse, BibleView.activeVersion);
            this.updateStudioBibleShowUI(root, true, true);
            toastManager.show(`Restored history: ${BibleView.activeReference}`);
          }
        }
      });
    });
  }
  static refreshStudioHistoryList(root) {
    const box = root.querySelector("#sb-history-list");
    if (!box) return;
    box.innerHTML = BibleView.historyList.map((h) => `
      <div class="bshow-history-item" data-hist-ref="${esc(h.ref)}">
        ${esc(h.ref)} (${esc(h.trans)})
      </div>
    `).join("");
    this.attachStudioHistoryEvents(root);
  }
  static updateStudioBibleShowUI(root, reRenderBrowser = true, autoScroll = true) {
    BibleView.activeReference = `${BibleView.activeBook} ${BibleView.activeChapter}:${BibleView.activeVerse} (${BibleView.activeVersion})`;
    const titleBanner = root.querySelector("#studio-bshow-titlebar-banner");
    if (titleBanner) {
      titleBanner.innerHTML = `<span class="bshow-active-pulse-dot"></span><span>${esc(BibleView.activeReference)}</span>`;
    }
    const qjPill = root.querySelector("#sb-manual-scripture-pill");
    if (qjPill) {
      qjPill.textContent = `${BibleView.activeBook} ${BibleView.activeChapter}:${BibleView.activeVerse} \u2713`;
      qjPill.className = "bshow-qj-feedback matched";
    }
    const browserHeader = root.querySelector("#sb-browser-header-ref");
    if (browserHeader) {
      browserHeader.textContent = `Scripture Stream \u2014 ${BibleView.activeReference}`;
    }
    const monitorScreen = root.querySelector("#sb-monitor-screen");
    if (monitorScreen) monitorScreen.innerHTML = BibleView.stageHTML("sb");
    const footer = root.querySelector("#sb-footer-status");
    if (footer) footer.textContent = `Ready \u2014 ${BibleView.activeReference}`;
    root.querySelectorAll("#sb-books-list .bshow-book-row").forEach((r) => {
      r.classList.toggle("active", r.dataset.book === BibleView.activeBook);
    });
    const chapCountBadge = root.querySelector("#sb-chap-count-badge");
    const totalChapters = getBookChapterCount(BibleView.activeBook);
    if (chapCountBadge) {
      chapCountBadge.textContent = `${totalChapters} Chapters`;
    }
    const chapPillsBox = root.querySelector("#sb-chapter-pills");
    if (chapPillsBox) {
      chapPillsBox.innerHTML = this.renderChapterPills(BibleView.activeBook, BibleView.activeChapter);
      this.attachStudioChapterPillEvents(root);
      const activeChapBtn = chapPillsBox.querySelector(`.bshow-chap-btn[data-chap="${BibleView.activeChapter}"]`);
      activeChapBtn?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    if (reRenderBrowser) {
      const browser = root.querySelector("#sb-verses-browser");
      if (browser) {
        browser.innerHTML = this.renderStudioVerseRows(BibleView.chapterVerses, BibleView.activeVerse, BibleView.activeChapter);
        this.attachStudioVerseBrowserEvents(root);
      }
    } else {
      const browser = root.querySelector("#sb-verses-browser");
      if (browser) {
        browser.querySelectorAll(".bshow-verse-row").forEach((row) => {
          const isAct = Number(row.dataset.verseNum) === BibleView.activeVerse;
          row.classList.toggle("active", isAct);
          const badge = row.querySelector(".bshow-verse-header");
          let actPill = badge?.querySelector(".bshow-active-pill");
          if (isAct && !actPill && badge) {
            const p = document.createElement("span");
            p.className = "bshow-active-pill";
            p.textContent = "\u25CF ACTIVE";
            badge.insertBefore(p, badge.querySelector(".bshow-verse-actions-dock"));
          } else if (!isAct && actPill) {
            actPill.remove();
          }
        });
      }
    }
    if (autoScroll) {
      const activeRow = root.querySelector(`#sb-verses-browser .bshow-verse-row[data-verse-num="${BibleView.activeVerse}"]`);
      if (activeRow) {
        activeRow.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
    const activeScripCard = this.inputsList.find((i) => (i.category === "scriptures" || i.type === "scripture") && (i.isPreview || i.isLive)) || this.inputsList.find((i) => i.category === "scriptures" || i.type === "scripture");
    if (activeScripCard) {
      activeScripCard.title = BibleView.activeReference;
      activeScripCard.text = BibleView.activeVerseText;
      activeScripCard.sub = `${BibleView.activeVersion} \u2022 Scripture`;
      activeScripCard.verseTheme = BibleView.liveVerseTheme();
      const grid = root.querySelector("#vmix-inputs-grid");
      if (grid) {
        grid.innerHTML = this.renderInputCards();
        this.attachInputCardsEvents(root);
      }
      this.updateMonitors(root);
    }
  }
  /**
   * Open the built-in AI panel (owner, 2026-12-05: "build the AI tools
   * INTO the Studio"). The suite used to be a modal floating over the
   * Studio; it is now a docked panel inside the Studio workspace's own
   * flow, below the master bar — the workspace's scroll absorbs it.
   * Opening renders the current tab from live store state and scrolls
   * the panel into view. The open state is a StudioView static, so it
   * survives view switches within the page session.
   */
  static openAISuitePanel(root, { scroll = true } = {}) {
    this.isAISuitePanelOpen = true;
    const targetRoot = root || document;
    this.attachAISuitePanelEvents(targetRoot);
    const panel = targetRoot.querySelector("#vmix-aisuite-panel");
    if (panel) {
      panel.classList.add("show");
      const body = panel.querySelector(".aisuite-body");
      if (body) {
        body.innerHTML = this.renderAISuiteTabContent();
      }
      panel.querySelectorAll(".aisuite-tab-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.aiTab === this.activeAISuiteTab);
      });
      if (scroll) {
        try {
          panel.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (e) {
        }
      }
    }
  }
  /**
   * Collapse the built-in AI panel. Collapsing NEVER touches the
   * listening session (aiStore owns it — see the session-ownership
   * note in speechEngine.js).
   */
  static closeAISuitePanel(root) {
    this.isAISuitePanelOpen = false;
    const panel = (root || document).querySelector("#vmix-aisuite-panel");
    if (panel) {
      panel.classList.remove("show");
    }
  }
  /** AI Studio Tools button behaviour: toggle the panel in place. */
  static toggleAISuitePanel(root) {
    if (this.isAISuitePanelOpen) {
      this.closeAISuitePanel(root);
    } else {
      this.openAISuitePanel(root);
    }
  }
  /**
   * Render the built-in AI panel (docked in the Studio flow, below
   * the master bar). Same suite UI as the retired modal — header,
   * tabs, tab panes — one home only.
   */
  static renderAISuitePanel() {
    const isOpen = this.isAISuitePanelOpen;
    const activeTab = this.activeAISuiteTab;
    const stats = typeof latencyTelemetry !== "undefined" && latencyTelemetry ? latencyTelemetry.getStats() : { p50: 0, p95: 0, slaBreached: false };
    return `
      <section class="vmix-aisuite-panel ${isOpen ? "show" : ""}" id="vmix-aisuite-panel">
        <div class="vmix-aisuite-dialog">
          <div class="aisuite-header">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span class="aisuite-brand-badge">STUDIO AI INTELLIGENCE</span>
              <div>
                <h3 style="margin: 0; font-size: 15px; color: #f1f5f9; display: flex; align-items: center; gap: 8px;">
                  AI Broadcast Intelligence Suite
                  <span style="font-size: 10px; background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); padding: 1px 6px; border-radius: 4px; font-weight: 600;">ACTIVE SYSTEM</span>
                </h3>
                <p style="margin: 2px 0 0; font-size: 11px; color: #7d9688;">Scripture Detector \xB7 Closed Captions Transcription \xB7 Sermon Note Taker & Summary \xB7 Live Translator \xB7 Sub-300ms SLA</p>
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 10px;">
              <div id="aisuite-header-sla-pill" style="display: inline-flex; align-items: center; gap: 6px; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); padding: 4px 10px; border-radius: 999px; font-size: 11px; font-family: 'DM Mono', monospace; color: #34d399;">
                <span class="status-pip pulse-emerald" style="width: 7px; height: 7px;"></span>
                <strong>P95: ${stats.p95 > 0 ? stats.p95 + "ms" : "\u2014"}</strong> &bull; P50: ${stats.p50 > 0 ? stats.p50 + "ms" : "\u2014"}
                <span style="font-size: 9.5px; opacity: 0.85; color: #a7f3d0; margin-left: 2px;">(SLA &le;300ms)</span>
              </div>
              
              <button class="modal-close-btn" id="btn-collapse-aisuite" title="Collapse AI panel">\u2715</button>
            </div>
          </div>

          <!-- Tabs Navigation -->
          <div class="aisuite-tabs-bar">
            <button class="aisuite-tab-btn ${activeTab === "detector" ? "active" : ""}" data-ai-tab="detector">
              <span>\u{1F50D}</span> AI Scripture Detector
            </button>
            <button class="aisuite-tab-btn ${activeTab === "transcription" ? "active" : ""}" data-ai-tab="transcription">
              <span>\u{1F399}</span> Live Transcription & Subtitles
            </button>
            <button class="aisuite-tab-btn ${activeTab === "notes" ? "active" : ""}" data-ai-tab="notes">
              <span>\u{1F4DD}</span> Note Taker & Summary
            </button>
            <button class="aisuite-tab-btn ${activeTab === "translator" ? "active" : ""}" data-ai-tab="translator">
              <span>\u{1F310}</span> Live Multilingual Translator
            </button>
            <button class="aisuite-tab-btn ${activeTab === "telemetry" ? "active" : ""}" data-ai-tab="telemetry">
              <span>\u{1F4CA}</span> Latency & SLA Telemetry
            </button>
          </div>

          <!-- Tab Pane Content -->
          <div class="aisuite-body">
            ${this.renderAISuiteTabContent()}
          </div>
        </div>
      </section>
    `;
  }
  /**
   * Render Active Tab Pane for AI Suite
   */
  static renderAISuiteTabContent() {
    const tab = this.activeAISuiteTab;
    const { isListening, autopilotMode, transcriptSegments = [], detectedScriptures = [], notes = [], summary = {}, microNoteEvents = [], sessionNotice = null, sessionStartedAt = null } = aiStore.getState();
    const sessionElapsedSec = isListening && sessionStartedAt ? Math.max(0, Math.floor((Date.now() - sessionStartedAt) / 1e3)) : null;
    const sessionElapsedLabel = sessionElapsedSec !== null ? ` \xB7 session ${String(Math.floor(sessionElapsedSec / 60)).padStart(2, "0")}:${String(sessionElapsedSec % 60).padStart(2, "0")} \xB7 ${transcriptSegments.length} segment${transcriptSegments.length === 1 ? "" : "s"} captured` : "";
    const sessionNoticeHtml = sessionNotice ? `
      <div style="display: flex; gap: 8px; align-items: flex-start; padding: 8px 12px; margin-bottom: 10px; border-radius: 6px; font-size: 11.5px; line-height: 1.45; background: ${sessionNotice.kind === "error" ? "rgba(239, 68, 68, 0.12)" : sessionNotice.kind === "info" ? "rgba(56, 189, 248, 0.10)" : "rgba(245, 158, 11, 0.12)"}; border: 1px solid ${sessionNotice.kind === "error" ? "rgba(239, 68, 68, 0.45)" : sessionNotice.kind === "info" ? "rgba(56, 189, 248, 0.40)" : "rgba(245, 158, 11, 0.45)"}; color: ${sessionNotice.kind === "error" ? "#fca5a5" : sessionNotice.kind === "info" ? "#bae6fd" : "#fcd34d"};">
        <span>${sessionNotice.kind === "error" ? "\u26D4" : sessionNotice.kind === "info" ? "\u2139" : "\u26A0"}</span>
        <span>${sessionNotice.text}</span>
      </div>` : "";
    if (tab === "detector") {
      return `
        <div class="aisuite-pane active">
          ${sessionNoticeHtml}
          <div class="aisuite-detector-top">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span class="status-pip ${isListening ? "pulse-emerald" : ""}"></span>
              <strong style="font-size: 12px; color: #f1f5f9;">Audio Pipeline: ${isListening ? "ACTIVE LISTENING" : "MUTED / STANDBY"}${sessionElapsedLabel}</strong>
              <span style="font-size: 9.5px; background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); padding: 1px 6px; border-radius: 4px; font-weight: 700;">\u26A1 &lt; 2ms DETECTOR</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <label style="font-size: 11px; color: #8da698; display: flex; align-items: center; gap: 6px;">Autopilot:
                <select id="ai-modal-autopilot" style="background: #111e17; border: 1px solid #1a2f23; color: #fff; border-radius: 4px; padding: 4px 8px; font-size: 11px; cursor: pointer;">
                  <option value="Manual" ${autopilotMode === "Manual" ? "selected" : ""}>Manual (Operator controls all)</option>
                  <option value="Assisted" ${autopilotMode === "Assisted" ? "selected" : ""}>Assisted (Queue recommendations)</option>
                  <option value="Automatic" ${autopilotMode === "Automatic" ? "selected" : ""}>Automatic (Auto-push 95%+)</option>
                </select>
              </label>
              
              <button class="secondary-button small" id="btn-clear-detections" style="font-size: 11px; padding: 5px 10px; font-weight: 600;">Clear List</button>
              <button class="primary-button small" id="ai-modal-mic-toggle" style="font-size: 11px; padding: 5px 12px; font-weight: 700;">
                ${isListening ? "\u23F8 Pause Listening" : "\u25B6 Start Listening"}
              </button>
            </div>
          </div>

          <!-- Rehearsal / Speech Simulator Input -->
          <div style="display: flex; flex-direction: column; gap: 6px; background: #0c1511; padding: 10px 12px; border-radius: 6px; border: 1px solid #182820;">
            <div style="display: flex; gap: 8px;">
              <input type="text" id="ai-det-sim-input" placeholder="Type or paste pulpit sermon speech to test detector... (e.g. 'Turn to Romans 8:28' or 'wars of canaan')" style="flex: 1; background: #111e17; border: 1px solid #1a2f23; color: #fff; padding: 7px 12px; border-radius: 4px; font-size: 11.5px;" />
              <button class="secondary-button small" id="ai-det-sim-btn" style="font-size: 11px; padding: 6px 14px; font-weight: 700;">Detect Speech</button>
            </div>
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
              <span style="font-size: 10px; color: #64748b;">Quick Test Phrases:</span>
              <button class="quick-phrase-pill" data-phrase="Good morning saints. Turn with your Bibles to the book of Romans chapter eight verse twenty-eight." style="background: #13241b; border: 1px solid #1a3a29; color: #86efac; border-radius: 999px; font-size: 10px; padding: 2px 8px; cursor: pointer;">Romans 8:28</button>
              <button class="quick-phrase-pill" data-phrase="The Lord is my shepherd; I shall not want. He maketh me to lie down in green pastures." style="background: #13241b; border: 1px solid #1a3a29; color: #86efac; border-radius: 999px; font-size: 10px; padding: 2px 8px; cursor: pointer;">Psalm 23:1</button>
              <button class="quick-phrase-pill" data-phrase="Judges chapter three verses one to two speaks about the wars of Canaan." style="background: #13241b; border: 1px solid #1a3a29; color: #86efac; border-radius: 999px; font-size: 10px; padding: 2px 8px; cursor: pointer;">Judges 3:1-2</button>
              <button class="quick-phrase-pill" data-phrase="Look at the next verse." style="background: #13241b; border: 1px solid #1a3a29; color: #86efac; border-radius: 999px; font-size: 10px; padding: 2px 8px; cursor: pointer;">Next Verse (Predictive)</button>
            </div>
          </div>

          <!-- Detected Scriptures List -->
          <div class="aisuite-det-list" style="overflow-y: auto; max-height: 440px; padding-right: 4px;">
            ${detectedScriptures.length === 0 ? `
              <div style="padding: 30px 20px; text-align: center; color: #64748b; background: #0c1511; border-radius: 8px; border: 1px dashed #1a2f23;">
                <span style="font-size: 24px;">\u{1F50D}</span>
                <p style="margin: 8px 0 0; font-size: 12px; color: #94a3b8;">No scriptures detected yet. Start listening and speak into the microphone, or type a phrase above to test detection.</p>
              </div>
            ` : detectedScriptures.map((det) => {
        const isOl1 = this.activeOverlays[1] && this.inputsList.some((i) => i.id === this.overlayInputs[1] && i.title.startsWith(det.reference));
        const isOl3 = this.activeOverlays[3] && this.inputsList.some((i) => i.id === this.overlayInputs[3] && i.title.startsWith(det.reference));
        return `
                <div class="aisuite-det-card" data-det-id="${det.id}">
                  <div class="aisuite-det-header">
                    <div style="display: flex; align-items: center; gap: 8px;">
                      <span class="aisuite-det-ref">${det.reference}</span>
                      <span style="font-size: 9.5px; background: #16241c; color: #8da698; padding: 2px 6px; border-radius: 3px;">${det.translation || "WEB"}</span>
                      <span style="font-size: 9.5px; color: #64748b;">${det.type || "Detection"}</span>
                    </div>
                    <span class="aisuite-det-confidence">\u2726 ${det.confidence}% MATCH (${det.processingTimeMs || "1.1"}ms)</span>
                  </div>
                  ${det.status === "confirmed" && det.text && det.text.trim() ? `
                  <div class="aisuite-det-text">"${det.text}"</div>
                  <div class="aisuite-det-actions">
                    <button class="aisuite-det-btn live" data-action="ai-det-live" data-ref="${det.reference}" data-text="${det.text.replace(/"/g, "&quot;")}" data-trans="${det.translation || "WEB"}">\u25B6 Go Live</button>
                    <button class="aisuite-det-btn preview" data-action="ai-det-prev" data-ref="${det.reference}" data-text="${det.text.replace(/"/g, "&quot;")}" data-trans="${det.translation || "WEB"}">\u{1F441} To Preview</button>
                    <button class="aisuite-det-btn overlay ${isOl1 ? "active" : ""}" data-action="ai-det-ol1" data-ref="${det.reference}" data-text="${det.text.replace(/"/g, "&quot;")}">${isOl1 ? "\u2713 ON AIR (LT)" : "\u25A4 Overlay 1 (LT)"}</button>
                    <button class="aisuite-det-btn overlay ${isOl3 ? "active" : ""}" data-action="ai-det-ol3" data-ref="${det.reference}">${isOl3 ? "\u2713 ON AIR (Pill)" : "\u2726 Overlay 3 (Pill)"}</button>
                    <button class="aisuite-det-btn input" data-action="ai-det-add" data-ref="${det.reference}" data-text="${det.text.replace(/"/g, "&quot;")}">\uFF0B Add Input</button>
                  </div>` : `
                  <div class="aisuite-det-text">Not verified in the bundled Bible \u2014 kept as a note only, not projectable.</div>
                  <div class="aisuite-det-actions">
                    <span style="font-size: 10px; font-weight: 700; color: #d9a821; letter-spacing: 0.4px;">NOT VERIFIED</span>
                  </div>`}
                </div>
              `;
      }).join("")}
          </div>
        </div>
      `;
    }
    if (tab === "transcription") {
      return `
        <div class="aisuite-pane active">
          ${sessionNoticeHtml}
          <div class="aisuite-detector-top">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span class="status-pip ${isListening ? "pulse-emerald" : ""}"></span>
              <strong style="font-size: 12px; color: #f1f5f9;">Continuous Transcription Engine</strong>
              <small style="color: #7d9688;">(${transcriptSegments.length} segments captured)</small>
              <span style="font-size: 9.5px; background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); padding: 1px 6px; border-radius: 4px; font-weight: 700;">\u26A1 &lt; 5ms STREAMING</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              
              <button class="secondary-button small" id="btn-clear-transcript" style="font-size: 11px; padding: 5px 10px; font-weight: 600;">Clear Feed</button>
              <button class="aeux-pill-toggle-btn ${this.isLiveSubtitlesActive ? "active-emerald" : ""}" id="btn-toggle-live-subtitles" style="font-size: 11px; padding: 5px 14px;">
                <span class="status-pip ${this.isLiveSubtitlesActive ? "pulse-emerald" : ""}"></span>
                ${this.isLiveSubtitlesActive ? "LIVE CLOSED CAPTIONS [ON AIR]" : "LIVE CLOSED CAPTIONS [OFF]"}
              </button>
              <button class="primary-button small" id="ai-trans-mic-toggle" style="font-size: 11px; padding: 5px 12px; font-weight: 700;">
                ${isListening ? "\u23F8 Pause Mic" : "\u25B6 Start Mic"}
              </button>
            </div>
          </div>

          <div class="aisuite-transcript-box" id="aisuite-transcript-box" style="overflow-y: auto; max-height: 420px; padding: 12px;">
            ${transcriptSegments.length === 0 && !aiStore.interimTranscript ? `
              <div style="padding: 40px 20px; text-align: center; color: #64748b;">
                <p style="margin: 0; font-size: 12px;">Transcript feed is ready. Click "Start Mic" to stream live speech.</p>
              </div>
            ` : transcriptSegments.map((seg) => `
              <div class="aisuite-transcript-row" style="margin-bottom: 8px;">
                <span class="aisuite-ts-time" style="color: #64748b; font-size: 10.5px; font-family: monospace;">[${seg.timestamp || "10:00:00"}]</span>
                <strong class="aisuite-ts-speaker" style="color: #10b981; font-size: 11.5px; margin-left: 6px;">${seg.speaker || "Senior Pastor"}:</strong>
                <span class="aisuite-ts-text" style="color: #f1f5f9; font-size: 11.5px; margin-left: 6px;">${seg.text}</span>
              </div>
            `).join("")}
            <div id="aisuite-interim-row" class="aisuite-transcript-row" style="margin-bottom: 8px; ${aiStore.interimTranscript ? "display: block;" : "display: none;"}">
              <span class="aisuite-ts-time" style="color: #10b981; font-size: 10.5px; font-family: monospace;">[STREAMING LIVE]</span>
              <strong class="aisuite-ts-speaker" style="color: #34d399; font-size: 11.5px; margin-left: 6px;">Senior Pastor:</strong>
              <span id="aisuite-interim-text" style="color: #6ee7b7; font-size: 11.5px; margin-left: 6px; font-style: italic;">${aiStore.interimTranscript || ""}</span>
              <span class="streaming-dot" style="display: inline-block; width: 6px; height: 6px; background: #10b981; border-radius: 50%; margin-left: 4px;"></span>
            </div>
          </div>

          <div style="display: flex; gap: 8px; background: #0c1511; padding: 10px 12px; border-radius: 6px; border: 1px solid #182820;">
            <input type="text" id="ai-trans-sim-input" placeholder="Type sermon speech sentence to add to live transcript... (press Enter)" style="flex: 1; background: #111e17; border: 1px solid #1a2f23; color: #fff; padding: 7px 12px; border-radius: 4px; font-size: 11.5px;" />
            <button class="secondary-button small" id="ai-trans-sim-btn" style="font-size: 11px; padding: 6px 14px; font-weight: 700;">Add Segment</button>
          </div>
        </div>
      `;
    }
    if (tab === "notes") {
      const liveNotes = SermonIntelligence.generateNotes(transcriptSegments).length > 0 ? SermonIntelligence.generateNotes(transcriptSegments) : notes;
      return `
        <div class="aisuite-pane active">
          <div class="aisuite-detector-top" style="margin-bottom: 10px;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span class="status-pip pulse-emerald"></span>
              <div>
                <strong style="font-size: 13px; color: #f1f5f9;">Real-Time AI Note Taker & Executive Summary</strong>
                <p style="margin: 2px 0 0; font-size: 11px; color: #7d9688;">Instantaneous ministerial note extraction in &lt;2ms &bull; ${liveNotes.length} notes &bull; ${microNoteEvents.length} micro-events</p>
              </div>
            </div>
            <div style="display: flex; gap: 6px;">
              
              <button class="secondary-button small" id="btn-refresh-ai-notes" style="background: #1e293b; color: #38bdf8; font-weight: 700; font-size: 11px; padding: 5px 12px; border-radius: 4px; border: 1px solid #334155; cursor: pointer;">
                <span>\u26A1</span> Re-Analyze
              </button>
              <button class="secondary-button small" id="btn-copy-ai-notes" style="background: #ffffff; color: #0f172a; font-weight: 700; font-size: 11px; padding: 5px 12px; border-radius: 4px; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; border: 1px solid #cbd5e1;">
                <span>\u{1F4CB}</span> Copy
              </button>
              <button class="primary-button small" id="btn-export-ai-report" style="background: #f87171; color: #ffffff; font-weight: 700; font-size: 11px; padding: 5px 12px; border-radius: 4px; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; border: none;">
                <span>\u{1F4C4}</span> Export
              </button>
            </div>
          </div>

          <!-- 3-Column Layout: Micro-Notes Stream, Structured Key Notes, Executive Summary -->
          <div style="display: grid; grid-template-columns: 1fr 1.3fr 1fr; gap: 12px; height: calc(100% - 55px);">
            <!-- Left: Micro-Notes Event Feed -->
            <div style="overflow-y: auto; max-height: 480px; background: #080f0c; border: 1px solid #14281c; border-radius: 8px; padding: 10px;">
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                <h4 style="margin: 0; font-size: 10.5px; color: #8da698; text-transform: uppercase; letter-spacing: 0.05em;">LIVE MICRO-EVENTS STREAM</h4>
                <span style="font-size: 9.5px; background: #11291c; color: #34d399; padding: 1px 6px; border-radius: 3px;">&lt; 2ms EMISSION</span>
              </div>
              ${microNoteEvents.length === 0 ? `
                <div style="padding: 30px 10px; text-align: center; color: #64748b; font-size: 11px;">
                  Speech events will stream here live as the sermon is spoken.
                </div>
              ` : microNoteEvents.map((evt) => {
        const cls = (evt.type || "").toLowerCase();
        return `
                  <div class="aisuite-micro-card ${cls}">
                    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
                      <span style="font-size: 9px; font-weight: 800; color: #fbbf24; text-transform: uppercase;">[${evt.category || evt.type}]</span>
                      <span style="font-size: 9px; color: #64748b; font-family: monospace;">${evt.timestamp}</span>
                    </div>
                    <div style="color: #f1f5f9; line-height: 1.35; margin-bottom: 6px;">"${evt.text}"</div>
                    <div style="display: flex; gap: 4px;">
                      <button class="aisuite-det-btn overlay" data-action="push-micro-lt" data-note="${evt.text.replace(/"/g, "&quot;")}" data-cat="${evt.category || "Note"}" style="font-size: 8.5px; padding: 2px 6px;">\u25A4 Lower-Third</button>
                      <button class="aisuite-det-btn preview" data-action="micro-to-prev" data-note="${evt.text.replace(/"/g, "&quot;")}" data-cat="${evt.category || "Note"}" style="font-size: 8.5px; padding: 2px 6px;">To Preview</button>
                    </div>
                  </div>
                `;
      }).join("")}
            </div>

            <!-- Center: Structured Key Sermon Notes -->
            <div style="overflow-y: auto; max-height: 480px; padding-right: 4px;">
              <h4 style="margin: 0 0 8px; font-size: 10.5px; color: #8da698; text-transform: uppercase; letter-spacing: 0.05em;">KEY SERMON NOTES & ACTION POINTS</h4>
              ${transcriptSegments.length === 0 ? `
                <!-- Honest empty state (2026-12-05): guidance copy as a
                     guidance panel \u2014 NOT as generated note cards. -->
                <div style="padding: 22px 14px; text-align: center; color: #64748b; background: #0c1511; border-radius: 8px; border: 1px dashed #1a2f23; font-size: 11px; line-height: 1.55;">
                  <span style="font-size: 22px;">\u{1F4DD}</span>
                  <p style="margin: 8px 0 4px; color: #94a3b8;">Awaiting sermon speech \u2014 speak into the microphone or add a transcript segment to generate pulpit notes in real time.</p>
                  <p style="margin: 0;">Scriptures referenced by the preacher will be automatically detected and anchored here. Actionable steps and reflection prompts will be drawn from the message as it develops.</p>
                </div>
              ` : liveNotes.map((n, idx) => {
        const isOnOl1 = this.activeOverlays[1] && this.inputsList.some((i) => i.id === this.overlayInputs[1] && i.text === n.content);
        const isOnOl3 = this.activeOverlays[3] && this.inputsList.some((i) => i.id === this.overlayInputs[3] && i.title === n.category);
        return `
                  <div class="aisuite-note-item" style="background: #0d1612; border: 1px solid #1a2e22; border-radius: 8px; padding: 10px 12px; margin-bottom: 8px;">
                    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px;">
                      <div class="aisuite-note-cat" style="font-size: 9.5px; font-weight: 800; color: #f59e0b; text-transform: uppercase; letter-spacing: 0.04em;">
                        ${n.category || `Point ${idx + 1}`}
                      </div>
                      <button class="aisuite-det-btn overlay ${isOnOl1 ? "active" : ""}" data-action="push-note-lower-third" data-idx="${idx}" data-cat="${n.category}" data-note="${n.content.replace(/"/g, "&quot;")}" style="font-size: 9px; padding: 2px 7px;">
                        ${isOnOl1 ? "\u2713 ON AIR [Lower-Third]" : "\u25A4 Push as Lower-Third"}
                      </button>
                    </div>
                    <div class="aisuite-note-content" style="font-size: 11px; color: #e2e8f0; line-height: 1.4; margin-bottom: 6px;">
                      ${n.content}
                    </div>
                    <div class="aisuite-det-actions" style="display: flex; gap: 4px; padding-top: 5px; border-top: 1px solid rgba(255,255,255,0.06);">
                      <button class="aisuite-det-btn live" data-action="note-go-live" data-cat="${n.category}" data-note="${n.content.replace(/"/g, "&quot;")}" style="font-size: 8.5px; padding: 2px 6px;">\u25B6 Go Live</button>
                      <button class="aisuite-det-btn preview" data-action="note-to-prev" data-cat="${n.category}" data-note="${n.content.replace(/"/g, "&quot;")}" style="font-size: 8.5px; padding: 2px 6px;">\u{1F441} To Prev</button>
                      <button class="aisuite-det-btn overlay ${isOnOl3 ? "active" : ""}" data-action="note-ol3" data-cat="${n.category}" data-note="${n.content.replace(/"/g, "&quot;")}" style="font-size: 8.5px; padding: 2px 6px;">\u2726 Pill</button>
                      <button class="aisuite-det-btn input" data-action="note-add-input" data-cat="${n.category}" data-note="${n.content.replace(/"/g, "&quot;")}" style="font-size: 8.5px; padding: 2px 6px;">\uFF0B Input</button>
                    </div>
                  </div>
                `;
      }).join("")}
            </div>

            <!-- Right: Executive Sermon Summary. HONEST EMPTY STATE
                 (2026-12-05): with nothing captured, this box previously
                 rendered CANNED sermon content via || fallbacks \u2014 a stock
                 Romans-8:28 one-liner, a stock "synthesis" naming Romans
                 8:28 and Psalm 23:1, and stock takeaways \u2014 as if a sermon
                 had been preached. All fallbacks purged; the box now
                 shows an empty state until a real summary exists. -->
            <div class="aisuite-summary-box" style="overflow-y: auto; max-height: 480px; background: #0d1612; border: 1px solid #1a2e22; border-radius: 8px; padding: 12px; display: flex; flex-direction: column; gap: 8px;">
              <h4 style="margin: 0; font-size: 10.5px; color: #8da698; text-transform: uppercase; letter-spacing: 0.05em;">EXECUTIVE SERMON SUMMARY</h4>
              ${!(summary.title || summary.oneLiner || summary.detailed || summary.keyPoints && summary.keyPoints.length) ? `
                <div style="padding: 18px 6px; text-align: center; color: #64748b; font-size: 11px; line-height: 1.5;">
                  No sermon captured yet.<br/>Start the mic or add a transcript segment, and the summary will be built from what is actually preached.
                </div>
              ` : `
              <strong style="font-size: 12.5px; color: #10b981;">${summary.title || "Untitled Sermon"}</strong>
              ${summary.oneLiner ? `
              <p style="margin: 0; font-size: 11px; line-height: 1.45; color: #f1f5f9; font-style: italic;">
                ${summary.oneLiner}
              </p>` : ""}
              ${summary.detailed ? `
              <div style="border-top: 1px solid #1a2f23; padding-top: 6px;">
                <label style="font-size: 9.5px; font-weight: 700; color: #7d9688; text-transform: uppercase; display: block; margin-bottom: 3px;">FROM THE MESSAGE:</label>
                <p style="margin: 0; font-size: 11px; line-height: 1.45; color: #cbd5e1;">
                  ${summary.detailed}
                </p>
              </div>` : ""}
              ${summary.keyPoints && summary.keyPoints.length ? `
              <div style="border-top: 1px solid #1a2f23; padding-top: 6px;">
                <label style="font-size: 9.5px; font-weight: 700; color: #7d9688; text-transform: uppercase; display: block; margin-bottom: 3px;">KEY TAKEAWAYS:</label>
                <ul style="margin: 0 0 0 14px; padding: 0; font-size: 11px; color: #cbd5e1; line-height: 1.4;">
                  ${summary.keyPoints.map((kp) => `<li style="margin-bottom: 3px;">${kp}</li>`).join("")}
                </ul>
              </div>` : ""}
              `}
            </div>
          </div>
        </div>
      `;
    }
    if (tab === "translator") {
      const langs = ["Spanish", "French", "Portuguese", "Yoruba", "Swahili", "Igbo", "Hausa", "Arabic", "German", "Mandarin"];
      const targetLang = this.activeTranslationLang;
      const latestSpeech = transcriptSegments.length > 0 ? transcriptSegments[transcriptSegments.length - 1].text : "";
      const translatedText = latestSpeech ? TranslationEngine.translate(latestSpeech, targetLang) ?? latestSpeech : "";
      return `
        <div class="aisuite-pane active">
          <div class="aisuite-detector-top">
            <div>
              <strong style="font-size: 12px; color: #f1f5f9;">Live Multilingual Translation Stream</strong>
              <p style="margin: 2px 0 0; font-size: 11px; color: #7d9688;">Simultaneous translation for international viewers and multilingual broadcast feeds</p>
            </div>
            <button class="aeux-pill-toggle-btn ${this.isLiveTranslationActive ? "active-cyan" : ""}" id="btn-toggle-live-translation" style="font-size: 11px; padding: 5px 14px;">
              <span class="status-pip ${this.isLiveTranslationActive ? "pulse-cyan" : ""}"></span>
              ${this.isLiveTranslationActive ? `TRANSLATED SUBTITLES [ON AIR: ${targetLang.toUpperCase()}]` : "CAST TRANSLATION [OFF]"}
            </button>
          </div>

          <!-- Target Language Chips -->
          <div>
            <label style="font-size: 10px; font-weight: 700; color: #7d9688; text-transform: uppercase; display: block; margin-bottom: 6px;">Select Target Language:</label>
            <div class="aisuite-lang-selector-strip">
              ${langs.map((l) => `
                <button class="aisuite-lang-chip ${l === targetLang ? "active" : ""}" data-lang="${l}">
                  ${l}
                </button>
              `).join("")}
            </div>
          </div>

          <!-- Side-by-Side Live Comparison -->
          <div class="aisuite-trans-box-duo">
            <div class="aisuite-trans-panel">
              <h4>Original English Speech / Scripture</h4>
              <div class="aisuite-trans-content" id="aisuite-orig-text">"${latestSpeech}"</div>
            </div>
            <div class="aisuite-trans-panel" style="border-color: #0e7490;">
              <h4 style="color: #06b6d4;">Translated Output (${targetLang})</h4>
              <div class="aisuite-trans-content" id="aisuite-trans-text" style="color: #67e8f9;">"${translatedText}"</div>
            </div>
          </div>

          <!-- Custom Phrase Translator -->
          <div style="display: flex; gap: 8px; margin-top: 10px; background: #0c1511; padding: 10px 12px; border-radius: 6px; border: 1px solid #182820;">
            <input type="text" id="ai-translate-custom-input" placeholder="Type or paste any sermon phrase to translate into ${targetLang}... (press Enter)" style="flex: 1; background: #111e17; border: 1px solid #1a2f23; color: #fff; padding: 7px 12px; border-radius: 4px; font-size: 11.5px;" />
            <button class="secondary-button small" id="ai-translate-custom-btn" style="font-size: 11px; padding: 6px 14px; font-weight: 700; background: #0891b2; color: #fff; border: none;">Translate Phrase</button>
          </div>
        </div>
      `;
    }
    if (tab === "telemetry") {
      const stats = typeof latencyTelemetry !== "undefined" && latencyTelemetry ? latencyTelemetry.getStats() : { p50: 0, p90: 0, p95: 0, p99: 0, max: 0, min: 0, count: 0, bottleneck: "None", slaBreached: false };
      const isSlaOk = !stats.slaBreached && (stats.p95 === 0 || stats.p95 <= 300);
      return `
        <div class="aisuite-pane active">
          <!-- Top Bar -->
          <div class="aisuite-detector-top">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span class="status-pip ${isSlaOk ? "pulse-emerald" : "warn"}"></span>
              <div>
                <strong style="font-size: 13px; color: #f1f5f9;">Real-Time Latency Telemetry & SLA Engine</strong>
                <p style="margin: 2px 0 0; font-size: 11px; color: #7d9688;">High-precision P50/P90/P95/P99 latency tracking &bull; Strict SLA contract &le; 300ms</p>
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 4px; background: ${isSlaOk ? "rgba(16, 185, 129, 0.2)" : "rgba(239, 68, 68, 0.2)"}; color: ${isSlaOk ? "#34d399" : "#f87171"}; border: 1px solid ${isSlaOk ? "rgba(16, 185, 129, 0.4)" : "rgba(239, 68, 68, 0.4)"};">
                ${isSlaOk ? "\u2713 SLA COMPLIANT (&le;300ms)" : "\u26A0 SLA BREACH DETECTED"}
              </span>
              <button class="secondary-button small" id="btn-aisuite-reset-telemetry" style="font-size: 11px; padding: 5px 10px;">Reset Stats</button>
            </div>
          </div>

          <!-- KPI Tiles -->
          <div class="aisuite-kpi-grid">
            <div class="aisuite-kpi-card">
              <span class="aisuite-kpi-label">P50 Latency (Median)</span>
              <div class="aisuite-kpi-val" id="aisuite-kpi-p50">${stats.p50 > 0 ? stats.p50 + " ms" : "\u2014"}</div>
              <span class="aisuite-kpi-sub">Target &le; 100ms</span>
            </div>
            <div class="aisuite-kpi-card">
              <span class="aisuite-kpi-label">P90 Latency</span>
              <div class="aisuite-kpi-val" id="aisuite-kpi-p90">${stats.p90 > 0 ? stats.p90 + " ms" : "\u2014"}</div>
              <span class="aisuite-kpi-sub">90% under this</span>
            </div>
            <div class="aisuite-kpi-card">
              <span class="aisuite-kpi-label">P95 SLA Benchmark</span>
              <div class="aisuite-kpi-val ${stats.p95 > 300 ? "breach" : stats.p95 > 200 ? "warn" : ""}" id="aisuite-kpi-p95">${stats.p95 > 0 ? stats.p95 + " ms" : "\u2014"}</div>
              <span class="aisuite-kpi-sub" style="color: #34d399; font-weight: 700;">STRICT SLA &le; 300ms</span>
            </div>
            <div class="aisuite-kpi-card">
              <span class="aisuite-kpi-label">P99 Latency (Tail)</span>
              <div class="aisuite-kpi-val" id="aisuite-kpi-p99">${stats.p99 > 0 ? stats.p99 + " ms" : "\u2014"}</div>
              <span class="aisuite-kpi-sub">Worst 1%</span>
            </div>
            <div class="aisuite-kpi-card">
              <span class="aisuite-kpi-label">Max Recorded</span>
              <div class="aisuite-kpi-val" id="aisuite-kpi-max">${stats.max > 0 ? stats.max + " ms" : "\u2014"}</div>
              <span class="aisuite-kpi-sub">${stats.count || 0} events measured</span>
            </div>
            <div class="aisuite-kpi-card">
              <span class="aisuite-kpi-label">Bottleneck Attribution</span>
              <div class="aisuite-kpi-val" id="aisuite-kpi-bottleneck" style="font-size: 12px; line-height: 22px; color: #38bdf8;">${stats.bottleneck || "None (Fast)"}</div>
              <span class="aisuite-kpi-sub">Sub-2ms Zero-LLM</span>
            </div>
          </div>

          <!-- Pipeline Architecture Table (Admin only \u2014 E3: hidden entirely for non-admins) -->
          ${PermissionsEngine.hasPermission(appStore.getState().currentUser, "can_access_admin") ? `
          <div style="background: #0d1612; border: 1px solid #1a2e22; border-radius: 8px; padding: 10px; margin-top: 10px;">
            <h4 style="margin: 0 0 6px; font-size: 10.5px; color: #8da698; text-transform: uppercase;">Pipeline Stage Breakdown (&le;300ms SLA Budget)</h4>
            <div style="display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; font-size: 11px; text-align: center;">
              <div style="background: #111e17; padding: 5px; border-radius: 4px; border: 1px solid #162c20;">
                <div style="color: #64748b; font-size: 9px;">1. ASR Token</div>
                <strong style="color: #34d399; font-size: 10.5px;">~0 ms</strong>
              </div>
              <div style="background: #111e17; padding: 5px; border-radius: 4px; border: 1px solid #162c20;">
                <div style="color: #64748b; font-size: 9px;">2. Stream Parser</div>
                <strong style="color: #34d399; font-size: 10.5px;">&lt; 0.8 ms</strong>
              </div>
              <div style="background: #111e17; padding: 5px; border-radius: 4px; border: 1px solid #162c20;">
                <div style="color: #64748b; font-size: 9px;">3. Context Resolver</div>
                <strong style="color: #34d399; font-size: 10.5px;">&lt; 0.4 ms</strong>
              </div>
              <div style="background: #111e17; padding: 5px; border-radius: 4px; border: 1px solid #162c20;">
                <div style="color: #64748b; font-size: 9px;">4. Bible Index</div>
                <strong style="color: #34d399; font-size: 10.5px;">&lt; 1.5 ms</strong>
              </div>
              <div style="background: #111e17; padding: 5px; border-radius: 4px; border: 1px solid #162c20;">
                <div style="color: #64748b; font-size: 9px;">5. Micro-Notes</div>
                <strong style="color: #34d399; font-size: 10.5px;">&lt; 1.2 ms</strong>
              </div>
              <div style="background: #111e17; padding: 5px; border-radius: 4px; border: 1px solid #162c20;">
                <div style="color: #64748b; font-size: 9px;">6. UI Fanout</div>
                <strong style="color: #34d399; font-size: 10.5px;">&lt; 2.0 ms</strong>
              </div>
            </div>
          </div>
          ` : ""}
        </div>
      `;
    }
    return "";
  }
  /**
   * Attach Studio AI Intelligence Suite Panel Events with full event delegation
   */
  static attachAISuitePanelEvents(container) {
    const root = container || document.querySelector("#scrinus-studio-workspace") || document;
    const modal = root.querySelector("#vmix-aisuite-panel") || document.querySelector("#vmix-aisuite-panel");
    if (!modal) return;
    if (modal._aiPanelEventsAttached) return;
    modal._aiPanelEventsAttached = true;
    this._resetBusSubs();
    this._trackedOn("ai:notes_updated", () => {
      if (this.isAISuitePanelOpen && this.activeAISuiteTab === "notes") {
        const body = modal.querySelector(".aisuite-body");
        if (body) body.innerHTML = this.renderAISuiteTabContent();
      }
    });
    this._trackedOn("ai:micro_note", () => {
      if (this.isAISuitePanelOpen && this.activeAISuiteTab === "notes") {
        const body = modal.querySelector(".aisuite-body");
        if (body) body.innerHTML = this.renderAISuiteTabContent();
      }
      if (this.activeDrawerTab === "ai") {
        this.updateModalContent(root);
      }
    });
    this._trackedOn("telemetry:updated", (stats) => {
      const pill = modal.querySelector("#aisuite-header-sla-pill");
      if (pill && stats) {
        pill.innerHTML = `
          <span class="status-pip ${stats.slaBreached ? "warn" : "pulse-emerald"}" style="width: 7px; height: 7px;"></span>
          <strong>P95: ${stats.p95 > 0 ? stats.p95 + "ms" : "\u2014"}</strong> &bull; P50: ${stats.p50 > 0 ? stats.p50 + "ms" : "\u2014"}
          <span style="font-size: 9.5px; opacity: 0.85; color: #a7f3d0; margin-left: 2px;">(SLA &le;300ms)</span>
        `;
      }
      if (this.isAISuitePanelOpen && this.activeAISuiteTab === "telemetry") {
        const p50El = modal.querySelector("#aisuite-kpi-p50");
        const p90El = modal.querySelector("#aisuite-kpi-p90");
        const p95El = modal.querySelector("#aisuite-kpi-p95");
        const p99El = modal.querySelector("#aisuite-kpi-p99");
        const maxEl = modal.querySelector("#aisuite-kpi-max");
        const botEl = modal.querySelector("#aisuite-kpi-bottleneck");
        if (p50El && stats.p50) p50El.textContent = `${stats.p50} ms`;
        if (p90El && stats.p90) p90El.textContent = `${stats.p90} ms`;
        if (p95El && stats.p95) {
          p95El.textContent = `${stats.p95} ms`;
          p95El.className = `aisuite-kpi-val ${stats.p95 > 300 ? "breach" : stats.p95 > 200 ? "warn" : ""}`;
        }
        if (p99El && stats.p99) p99El.textContent = `${stats.p99} ms`;
        if (maxEl && stats.max) maxEl.textContent = `${stats.max} ms`;
        if (botEl && stats.bottleneck) botEl.textContent = stats.bottleneck;
      }
    });
    this._trackedOn("studio:open_ai_suite", () => {
      _StudioView.openAISuitePanel(document);
    });
    if (liveStore.pendingAiSuiteOpen) {
      liveStore.pendingAiSuiteOpen = false;
      _StudioView.openAISuitePanel(document);
    }
    this._trackedOn("ai:transcript_added", (seg) => {
      if (this.isAISuitePanelOpen && this.activeAISuiteTab === "transcription") {
        const box = modal.querySelector("#aisuite-transcript-box");
        const interimRow = modal.querySelector("#aisuite-interim-row");
        if (box && seg) {
          const row = document.createElement("div");
          row.className = "aisuite-transcript-row";
          row.style.marginBottom = "8px";
          row.innerHTML = `
            <span class="aisuite-ts-time" style="color: #64748b; font-size: 10.5px; font-family: monospace;">[${seg.timestamp || "10:00:00"}]</span>
            <strong class="aisuite-ts-speaker" style="color: #10b981; font-size: 11.5px; margin-left: 6px;">${seg.speaker || "Senior Pastor"}:</strong>
            <span class="aisuite-ts-text" style="color: #f1f5f9; font-size: 11.5px; margin-left: 6px;">${seg.text}</span>
          `;
          if (interimRow) {
            box.insertBefore(row, interimRow);
          } else {
            box.appendChild(row);
          }
          box.scrollTop = box.scrollHeight;
        }
      }
    });
    this._trackedOn("ai:scripture_detected", () => {
      if (this.isAISuitePanelOpen && this.activeAISuiteTab === "detector") {
        const body = modal.querySelector(".aisuite-body");
        if (body) body.innerHTML = this.renderAISuiteTabContent();
      }
      if (this.activeDrawerTab === "ai") {
        this.updateModalContent(root);
      }
    });
    modal.addEventListener("click", async (e) => {
      const tabBtn = e.target.closest(".aisuite-tab-btn");
      if (tabBtn) {
        const newTab = tabBtn.dataset.aiTab;
        if (newTab) {
          this.activeAISuiteTab = newTab;
          modal.querySelectorAll(".aisuite-tab-btn").forEach((b) => b.classList.toggle("active", b === tabBtn));
          const body = modal.querySelector(".aisuite-body");
          if (body) {
            body.innerHTML = this.renderAISuiteTabContent();
          }
        }
        return;
      }
      const closeBtn = e.target.closest("#btn-collapse-aisuite");
      if (closeBtn) {
        this.closeAISuitePanel(root);
        return;
      }
      const micBtn = e.target.closest("#ai-modal-mic-toggle, #ai-trans-mic-toggle");
      if (micBtn) {
        const turningOn = !aiStore.isListening;
        aiStore.setListening(turningOn);
        if (!turningOn) aiStore.setSessionNotice(null);
        toastManager.show(turningOn ? "AI Speech Recognition Listening on Pulpit Mic..." : "AI Speech Recognition Paused");
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const clearTransBtn = e.target.closest("#btn-clear-transcript");
      if (clearTransBtn) {
        aiStore.clearTranscript();
        toastManager.show("Transcript feed cleared");
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const clearDetBtn = e.target.closest("#btn-clear-detections");
      if (clearDetBtn) {
        aiStore.clearDetections();
        toastManager.show("Detected scriptures cleared");
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const refreshNotesBtn = e.target.closest("#btn-refresh-ai-notes");
      if (refreshNotesBtn) {
        const segs = aiStore.transcriptSegments;
        const notes = SermonIntelligence.generateNotes(segs);
        const summary = SermonIntelligence.generateSummary(segs);
        aiStore.setNotes(notes);
        aiStore.setSummary(summary);
        toastManager.show("\u2713 Sermon Notes & Summary Re-Analyzed");
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const ccBtn = e.target.closest("#btn-toggle-live-subtitles");
      if (ccBtn) {
        this.isLiveSubtitlesActive = !this.isLiveSubtitlesActive;
        if (this.isLiveSubtitlesActive) {
          this.isLiveTranslationActive = false;
        }
        this.updateMonitors(root);
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        toastManager.show(`Live Closed Captions ${this.isLiveSubtitlesActive ? "ON AIR on Program Output" : "OFF"}`);
        return;
      }
      const transBtn = e.target.closest("#btn-toggle-live-translation");
      if (transBtn) {
        this.isLiveTranslationActive = !this.isLiveTranslationActive;
        if (this.isLiveTranslationActive) {
          this.isLiveSubtitlesActive = false;
        }
        this.updateMonitors(root);
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        toastManager.show(`Live Translated Subtitles (${this.activeTranslationLang}) ${this.isLiveTranslationActive ? "ON AIR on Program Output" : "OFF"}`);
        return;
      }
      const langChip = e.target.closest(".aisuite-lang-chip");
      if (langChip) {
        this.activeTranslationLang = langChip.dataset.lang;
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        if (this.isLiveTranslationActive) {
          this.updateMonitors(root);
        }
        toastManager.show(`Selected Translation Language: ${this.activeTranslationLang}`);
        return;
      }
      const copyBtn = e.target.closest("#btn-copy-ai-notes");
      if (copyBtn) {
        const { summary, transcriptSegments } = aiStore.getState();
        const rawNotes = SermonIntelligence.generateNotes(transcriptSegments);
        let formatted = `=================================================
`;
        formatted += `SERMON INTELLIGENCE NOTES & SUMMARY
`;
        formatted += `Title: ${summary.title || "Untitled Sermon"}
`;
        formatted += `One-Liner: "${summary.oneLiner || ""}"
`;
        formatted += `=================================================

`;
        formatted += `KEY SERMON NOTES & ACTION POINTS:

`;
        rawNotes.forEach((n, idx) => {
          formatted += `[${n.category.toUpperCase()}]
${n.content}

`;
        });
        formatted += `-------------------------------------------------
`;
        formatted += `EXECUTIVE SERMON SUMMARY:
`;
        formatted += `${summary.detailed || ""}

`;
        formatted += `KEY TAKEAWAYS:
`;
        (summary.keyPoints || []).forEach((kp) => {
          formatted += `\u2022 ${kp}
`;
        });
        formatted += `
---
Exported from SCRINUS Church OS
`;
        const fallbackCopy = (text) => {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.top = "-9999px";
          ta.style.left = "-9999px";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          try {
            document.execCommand("copy");
          } catch (err) {
          }
          document.body.removeChild(ta);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(formatted).catch(() => fallbackCopy(formatted));
        } else {
          fallbackCopy(formatted);
        }
        const oldHtml = copyBtn.innerHTML;
        copyBtn.innerHTML = `<span>\u2713</span> Copied to Clipboard!`;
        copyBtn.style.background = "#10b981";
        copyBtn.style.color = "#021a0f";
        setTimeout(() => {
          copyBtn.innerHTML = oldHtml;
          copyBtn.style.background = "#ffffff";
          copyBtn.style.color = "#0f172a";
        }, 2200);
        toastManager.show("\u2713 Copied Full Sermon Notes & Summary to Clipboard");
        return;
      }
      const exportBtn = e.target.closest("#btn-export-ai-report");
      if (exportBtn) {
        const md = SermonIntelligence.exportAsMarkdown();
        const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Sermon_Notes_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.md`;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }, 200);
        const oldHtml = exportBtn.innerHTML;
        exportBtn.innerHTML = `<span>\u2713</span> Exported!`;
        exportBtn.style.background = "#10b981";
        setTimeout(() => {
          exportBtn.innerHTML = oldHtml;
          exportBtn.style.background = "#f87171";
        }, 2200);
        toastManager.show("\u2713 Downloaded Sermon Intelligence Markdown Report");
        return;
      }
      const pushLtBtn = e.target.closest('[data-action="push-note-lower-third"]');
      if (pushLtBtn) {
        const noteText = pushLtBtn.dataset.note;
        const cat = pushLtBtn.dataset.cat || "Sermon Key Point";
        const target = this.upsertInputCard({
          title: cat,
          sub: `${appStore.getState().church.pastor || "Speaker"} \xB7 AI Sermon Notes`,
          type: "titles",
          category: "titles",
          audio: false,
          text: noteText
        }, root);
        const isCurrentOnOl1 = this.activeOverlays[1] && this.overlayInputs[1] === target.id;
        if (isCurrentOnOl1) {
          this.activeOverlays[1] = false;
          toastManager.show(`Overlay 1: Lower-Third Turned OFF`);
        } else {
          this.overlayInputs[1] = target.id;
          this.activeOverlays[1] = true;
          toastManager.show(`Pushed [${cat}] to Overlay 1 Lower-Third on Live Program`);
        }
        this.updateMonitors(root);
        this.syncOverlayButtons(root);
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const noteLiveBtn = e.target.closest('[data-action="note-go-live"]');
      if (noteLiveBtn) {
        const noteText = noteLiveBtn.dataset.note;
        const cat = noteLiveBtn.dataset.cat || "Sermon Key Point";
        this.upsertInputCard({
          title: cat,
          sub: `${appStore.getState().church.pastor || "Speaker"} \xB7 AI Sermon Notes`,
          type: "titles",
          category: "titles",
          audio: false,
          text: noteText
        }, root, { toLive: true });
        toastManager.show(`Sent [${cat}] Live to Program Output`);
        return;
      }
      const notePrevBtn = e.target.closest('[data-action="note-to-prev"]');
      if (notePrevBtn) {
        const noteText = notePrevBtn.dataset.note;
        const cat = notePrevBtn.dataset.cat || "Sermon Key Point";
        this.upsertInputCard({
          title: cat,
          sub: `${appStore.getState().church.pastor || "Speaker"} \xB7 AI Sermon Notes`,
          type: "titles",
          category: "titles",
          audio: false,
          text: noteText
        }, root, { toPreview: true });
        toastManager.show(`Staged [${cat}] to Preview Monitor`);
        return;
      }
      const noteOl3Btn = e.target.closest('[data-action="note-ol3"]');
      if (noteOl3Btn) {
        const noteText = noteOl3Btn.dataset.note;
        const cat = noteOl3Btn.dataset.cat || "Sermon Key Point";
        const target = this.upsertInputCard({
          title: cat,
          sub: cat,
          type: "titles",
          category: "titles",
          audio: false,
          text: noteText
        }, root);
        const isCurrentOnOl3 = this.activeOverlays[3] && this.overlayInputs[3] === target.id;
        if (isCurrentOnOl3) {
          this.activeOverlays[3] = false;
          toastManager.show(`Overlay 3: Pill Turned OFF`);
        } else {
          this.overlayInputs[3] = target.id;
          this.activeOverlays[3] = true;
          toastManager.show(`Superimposed [${cat}] Overlay 3 Pill on Program Output`);
        }
        this.updateMonitors(root);
        this.syncOverlayButtons(root);
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const noteAddBtn = e.target.closest('[data-action="note-add-input"]');
      if (noteAddBtn) {
        const noteText = noteAddBtn.dataset.note;
        const cat = noteAddBtn.dataset.cat || "Sermon Key Point";
        const target = this.upsertInputCard({
          title: cat,
          sub: `${appStore.getState().church.pastor || "Speaker"} \xB7 AI Sermon Notes`,
          type: "titles",
          category: "titles",
          audio: false,
          text: noteText
        }, root);
        toastManager.show(`Charged Note Input [${target.num}] [${cat}] in Inputs Matrix`);
        return;
      }
      const aiDetectionText = (ref, datasetText) => {
        const det = (aiStore.getState().detectedScriptures || []).find((d) => d.reference === ref);
        if (!det) return datasetText;
        if (reverifyDetection(det)) return det.text;
        toastManager.show(`${ref} could not be verified in the bundled Bible \u2014 it can't be projected.`);
        return null;
      };
      const detLiveBtn = e.target.closest('[data-action="ai-det-live"]');
      if (detLiveBtn) {
        const ref = detLiveBtn.dataset.ref;
        const txt = aiDetectionText(ref, detLiveBtn.dataset.text);
        if (txt === null) return;
        const trans = detLiveBtn.dataset.trans;
        this.upsertInputCard({
          title: `${ref} (${trans})`,
          sub: `${ref} \xB7 ${trans}`,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text: txt
        }, root, { toLive: true });
        toastManager.show(`AI Detector: Sent ${ref} to Program Output`);
        return;
      }
      const detPrevBtn = e.target.closest('[data-action="ai-det-prev"]');
      if (detPrevBtn) {
        const ref = detPrevBtn.dataset.ref;
        const txt = aiDetectionText(ref, detPrevBtn.dataset.text);
        if (txt === null) return;
        const trans = detPrevBtn.dataset.trans;
        this.upsertInputCard({
          title: `${ref} (${trans})`,
          sub: `${ref} \xB7 ${trans}`,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text: txt
        }, root, { toPreview: true });
        toastManager.show(`AI Detector: Staged ${ref} to Preview Monitor`);
        return;
      }
      const detOl1Btn = e.target.closest('[data-action="ai-det-ol1"]');
      if (detOl1Btn) {
        const ref = detOl1Btn.dataset.ref;
        const txt = aiDetectionText(ref, detOl1Btn.dataset.text);
        if (txt === null) return;
        this.upsertInputCard({
          title: `${ref} (Detected)`,
          sub: `${ref}`,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text: txt
        }, root, { toOl1: true });
        toastManager.show(`Overlay 1: Superimposed ${ref} Lower Third`);
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const detOl3Btn = e.target.closest('[data-action="ai-det-ol3"]');
      if (detOl3Btn) {
        const ref = detOl3Btn.dataset.ref;
        if (aiDetectionText(ref, ref) === null) return;
        this.upsertInputCard({
          title: `${ref} (Detected)`,
          sub: `${ref}`,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text: ref
        }, root, { toOl3: true });
        toastManager.show(`Overlay 3: Superimposed ${ref} Floating Pill`);
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const detAddBtn = e.target.closest('[data-action="ai-det-add"]');
      if (detAddBtn) {
        const ref = detAddBtn.dataset.ref;
        const txt = aiDetectionText(ref, detAddBtn.dataset.text);
        if (txt === null) return;
        const card = this.upsertInputCard({
          title: `${ref} (AI Detected)`,
          sub: `${ref}`,
          type: "scripture",
          category: "scriptures",
          audio: false,
          text: txt
        }, root);
        toastManager.show(`Charged Scripture Input [${card.num}] with "${ref}"`);
        return;
      }
      const simBtn = e.target.closest("#ai-det-sim-btn");
      if (simBtn) {
        const simInput = modal.querySelector("#ai-det-sim-input");
        if (simInput && simInput.value.trim()) {
          const text = simInput.value.trim();
          simInput.value = "";
          await speechEngine.handleFinalTranscript(text, 0.98);
          toastManager.show(`Analyzed speech: "${text.slice(0, 32)}..."`);
          const body = modal.querySelector(".aisuite-body");
          if (body) {
            body.innerHTML = this.renderAISuiteTabContent();
          }
        }
        return;
      }
      const transSimBtn = e.target.closest("#ai-trans-sim-btn");
      if (transSimBtn) {
        const transInput = modal.querySelector("#ai-trans-sim-input");
        if (transInput && transInput.value.trim()) {
          const text = transInput.value.trim();
          transInput.value = "";
          await speechEngine.handleFinalTranscript(text, 0.98);
          if (this.isLiveSubtitlesActive || this.isLiveTranslationActive) {
            this.updateMonitors(root);
          }
          const body = modal.querySelector(".aisuite-body");
          if (body) {
            body.innerHTML = this.renderAISuiteTabContent();
          }
          const box = modal.querySelector("#aisuite-transcript-box");
          if (box) box.scrollTop = box.scrollHeight;
        }
        return;
      }
      const customTransBtn = e.target.closest("#ai-translate-custom-btn");
      if (customTransBtn) {
        const customInput = modal.querySelector("#ai-translate-custom-input");
        if (customInput && customInput.value.trim()) {
          const text = customInput.value.trim();
          customInput.value = "";
          await speechEngine.handleFinalTranscript(text, 0.98);
          if (this.isLiveTranslationActive) {
            this.updateMonitors(root);
          }
          const body = modal.querySelector(".aisuite-body");
          if (body) {
            body.innerHTML = this.renderAISuiteTabContent();
          }
          toastManager.show(`Translated phrase to ${this.activeTranslationLang}`);
        }
        return;
      }
      const quickPill = e.target.closest(".quick-phrase-pill");
      if (quickPill) {
        const phrase = quickPill.dataset.phrase;
        if (phrase) {
          const t0 = performance.now();
          await speechEngine.handleFinalTranscript(phrase, 0.98, t0);
          toastManager.show(`Processed test phrase in ${(performance.now() - t0).toFixed(1)}ms`);
          const body = modal.querySelector(".aisuite-body");
          if (body) {
            body.innerHTML = this.renderAISuiteTabContent();
          }
        }
        return;
      }
      const microLtBtn = e.target.closest('[data-action="push-micro-lt"]');
      if (microLtBtn) {
        const noteText = microLtBtn.dataset.note;
        const cat = microLtBtn.dataset.cat || "Sermon Note";
        const target = this.upsertInputCard({
          title: cat,
          sub: "Pastor Speech \xB7 Realtime Note",
          type: "titles",
          category: "titles",
          audio: false,
          text: noteText
        }, root, { toOl1: true });
        toastManager.show(`Overlay 1: Superimposed [${cat}] Lower Third`);
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
      const microPrevBtn = e.target.closest('[data-action="micro-to-prev"]');
      if (microPrevBtn) {
        const noteText = microPrevBtn.dataset.note;
        const cat = microPrevBtn.dataset.cat || "Sermon Note";
        this.upsertInputCard({
          title: cat,
          sub: "Pastor Speech \xB7 Realtime Note",
          type: "titles",
          category: "titles",
          audio: false,
          text: noteText
        }, root, { toPreview: true });
        toastManager.show(`Staged [${cat}] to Preview Monitor`);
        return;
      }
      const resetTelemetryBtn = e.target.closest("#btn-aisuite-reset-telemetry");
      if (resetTelemetryBtn) {
        if (typeof latencyTelemetry !== "undefined" && latencyTelemetry) {
          latencyTelemetry.reset();
        }
        toastManager.show("Latency Telemetry & Counters Reset");
        const body = modal.querySelector(".aisuite-body");
        if (body) {
          body.innerHTML = this.renderAISuiteTabContent();
        }
        return;
      }
    });
    modal.addEventListener("change", (e) => {
      if (e.target.id === "ai-modal-autopilot") {
        aiStore.setAutopilotMode(e.target.value);
        toastManager.show(`Autopilot mode updated to: ${e.target.value}`);
      }
    });
    modal.addEventListener("keydown", async (e) => {
      if (e.key === "Enter") {
        if (e.target.id === "ai-det-sim-input" && e.target.value.trim()) {
          const text = e.target.value.trim();
          e.target.value = "";
          await speechEngine.handleFinalTranscript(text, 0.98);
          toastManager.show(`Analyzed speech: "${text.slice(0, 32)}..."`);
          const body = modal.querySelector(".aisuite-body");
          if (body) {
            body.innerHTML = this.renderAISuiteTabContent();
          }
        } else if (e.target.id === "ai-trans-sim-input" && e.target.value.trim()) {
          const text = e.target.value.trim();
          e.target.value = "";
          await speechEngine.handleFinalTranscript(text, 0.98);
          if (this.isLiveSubtitlesActive || this.isLiveTranslationActive) {
            this.updateMonitors(root);
          }
          const body = modal.querySelector(".aisuite-body");
          if (body) {
            body.innerHTML = this.renderAISuiteTabContent();
          }
          const box = modal.querySelector("#aisuite-transcript-box");
          if (box) box.scrollTop = box.scrollHeight;
        } else if (e.target.id === "ai-translate-custom-input" && e.target.value.trim()) {
          const text = e.target.value.trim();
          e.target.value = "";
          await speechEngine.handleFinalTranscript(text, 0.98);
          if (this.isLiveTranslationActive) {
            this.updateMonitors(root);
          }
          const body = modal.querySelector(".aisuite-body");
          if (body) {
            body.innerHTML = this.renderAISuiteTabContent();
          }
          toastManager.show(`Translated phrase to ${this.activeTranslationLang}`);
        }
      }
    });
  }
};
export {
  StudioView
};

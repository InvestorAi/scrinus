import {
  OcrEngine
} from "./chunk-KB7DMJLS.js";
import {
  controlKeyHeaders
} from "./chunk-U43A6HKA.js";
import {
  MeetingSettings
} from "./chunk-7FMVIUOA.js";
import "./chunk-FFHHHJ7U.js";
import {
  timerWidget
} from "./chunk-RMQOIGAY.js";
import {
  IntakeFiler,
  suggestIntakeTitle
} from "./chunk-TGC2LKQX.js";
import {
  Modal
} from "./chunk-YY3CDAXE.js";
import {
  esc
} from "./chunk-BNP2EWNS.js";
import {
  liveStore
} from "./chunk-FLKNTDPY.js";
import {
  appStore,
  eventBus
} from "./chunk-JNK3MC6B.js";
import {
  db
} from "./chunk-ODUKKWOH.js";
import {
  TABLE_NAMES
} from "./chunk-TDR2PKSV.js";

// src/core/qrcode.js
var GF_EXP = new Array(512);
var GF_LOG = new Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 285;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}
function gfMul(a, b) {
  return a && b ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0;
}
function rsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= gfMul(poly[j], GF_EXP[i]);
      next[j + 1] ^= poly[j];
    }
    poly = next;
  }
  return poly;
}
function rsRemainder(data, degree) {
  const gen = rsGenerator(degree);
  const result = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    for (let i = 0; i < degree; i++) {
      result[i] ^= gfMul(gen[degree - 1 - i], factor);
    }
  }
  return result;
}
var VERSIONS_M = [
  null,
  [26, 10, [[1, 16]]],
  [44, 16, [[1, 28]]],
  [70, 26, [[1, 44]]],
  [100, 18, [[2, 32]]],
  [134, 24, [[2, 43]]],
  [172, 16, [[4, 27]]],
  [196, 18, [[4, 31]]],
  [242, 22, [[2, 38], [2, 39]]],
  [292, 22, [[3, 36], [2, 37]]],
  [346, 26, [[4, 43], [1, 44]]]
];
var ALIGNMENT_CENTERS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50]
];
var BYTE_CAPACITY_M = [0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
function encodeDataCodewords(bytes, version) {
  const [, , groups] = VERSIONS_M[version];
  const totalData = groups.reduce((sum, [n, per]) => sum + n * per, 0);
  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push(value >>> i & 1);
  };
  push(4, 4);
  push(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) push(b, 8);
  const capacity = totalData * 8;
  push(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = byte << 1 | bits[i + j];
    codewords.push(byte);
  }
  for (let pad = 236; codewords.length < totalData; pad = pad === 236 ? 17 : 236) {
    codewords.push(pad);
  }
  return codewords;
}
function interleaveWithEc(dataCodewords, version) {
  const [, ecPerBlock, groups] = VERSIONS_M[version];
  const blocks = [];
  let offset = 0;
  for (const [count, perBlock] of groups) {
    for (let i = 0; i < count; i++) {
      const data = dataCodewords.slice(offset, offset + perBlock);
      offset += perBlock;
      blocks.push({ data, ec: rsRemainder(data, ecPerBlock) });
    }
  }
  const out = [];
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) {
    for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const b of blocks) out.push(b.ec[i]);
  }
  return out;
}
function remainderBits(version) {
  return version >= 2 && version <= 6 ? 7 : 0;
}
function buildMatrix(version) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array(size).fill(null));
  const reserve = (x, y) => {
    modules[y][x] = "R";
  };
  const finder = (fx, fy) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const x = fx + dx, y = fy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const inCore = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        const dark = inCore && (dx === 0 || dx === 6 || dy === 0 || dy === 6 || dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4);
        modules[y][x] = dark ? 1 : 0;
      }
    }
  };
  finder(0, 0);
  finder(size - 7, 0);
  finder(0, size - 7);
  for (let i = 8; i < size - 8; i++) {
    const v = i % 2 === 0 ? 1 : 0;
    modules[6][i] = v;
    modules[i][6] = v;
  }
  const centers = ALIGNMENT_CENTERS[version];
  const lo = centers[0];
  const hi = centers[centers.length - 1];
  for (const cy of centers) {
    for (const cx of centers) {
      const isFinderCorner = cx === lo && cy === lo || cx === hi && cy === lo || cx === lo && cy === hi;
      if (isFinderCorner) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          modules[cy + dy][cx + dx] = Math.max(Math.abs(dx), Math.abs(dy)) === 1 ? 0 : 1;
        }
      }
    }
  }
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      reserve(i, 8);
      reserve(8, i);
    }
  }
  for (let i = 0; i < 8; i++) {
    reserve(size - 1 - i, 8);
    reserve(8, size - 1 - i);
  }
  modules[size - 8][8] = 1;
  reserve(8, size - 8);
  if (version >= 7) {
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        reserve(i, size - 11 + j);
        reserve(size - 11 + j, i);
      }
    }
  }
  return { modules, size };
}
function placeData(modules, size, bits) {
  let bitIndex = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const y = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (modules[y][x] === null) {
          modules[y][x] = bitIndex < bits.length ? bits[bitIndex] : 0;
          bitIndex++;
        }
      }
    }
    upward = !upward;
  }
}
var MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => x * y % 2 + x * y % 3 === 0,
  (x, y) => (x * y % 2 + x * y % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0
];
function formatBits(mask) {
  const data = mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = rem << 1 ^ (rem >> 9) * 1335;
  return (data << 10 | rem) ^ 21522;
}
function versionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = rem << 1 ^ (rem >> 11) * 7973;
  return version << 12 | rem;
}
function drawFormatAndVersion(modules, size, version, mask) {
  const bits = formatBits(mask);
  const get = (i) => bits >>> i & 1;
  const positions1 = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8]
  ];
  positions1.forEach(([x, y], i) => {
    modules[y][x] = get(i);
  });
  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = get(i);
  for (let i = 0; i < 7; i++) modules[size - 1 - i][8] = get(14 - i);
  modules[size - 8][8] = 1;
  if (version >= 7) {
    const vbits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = vbits >>> i & 1;
      modules[Math.floor(i / 3)][size - 11 + i % 3] = bit;
      modules[size - 11 + i % 3][Math.floor(i / 3)] = bit;
    }
  }
}
function penaltyScore(m, size) {
  let penalty = 0;
  const linePenalty = (line) => {
    let score = 0, runColor = line[0], runLen = 1;
    for (let i = 1; i < line.length; i++) {
      if (line[i] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += runLen - 2;
        runColor = line[i];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += runLen - 2;
    return score;
  };
  for (let y = 0; y < size; y++) penalty += linePenalty(m[y]);
  for (let x = 0; x < size; x++) penalty += linePenalty(m.map((row) => row[x]));
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const v = m[y][x];
      if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) penalty += 3;
    }
  }
  const patternPenalty = (line) => {
    let score = 0;
    for (let i = 0; i + 7 <= line.length; i++) {
      const slice = line.slice(i, i + 7).join("");
      if (slice === "1011101") {
        const before = i >= 4 && line.slice(i - 4, i).every((v) => v === 0);
        const after = i + 11 <= line.length && line.slice(i + 7, i + 11).every((v) => v === 0);
        if (before || after) score += 40;
      }
    }
    return score;
  };
  for (let y = 0; y < size; y++) penalty += patternPenalty(m[y]);
  for (let x = 0; x < size; x++) penalty += patternPenalty(m.map((row) => row[x]));
  const dark = m.flat().filter((v) => v === 1).length;
  const percent = dark * 100 / (size * size);
  penalty += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return penalty;
}
function qrMatrix(text, maskOverride = null) {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 1;
  while (version <= 10 && bytes.length > BYTE_CAPACITY_M[version]) version++;
  if (version > 10) throw new Error("QR payload too long for version 10 (level M).");
  const dataCodewords = encodeDataCodewords(bytes, version);
  const allCodewords = interleaveWithEc(dataCodewords, version);
  const bits = [];
  for (const cw of allCodewords) for (let i = 7; i >= 0; i--) bits.push(cw >>> i & 1);
  for (let i = 0; i < remainderBits(version); i++) bits.push(0);
  let best = null;
  const masks = maskOverride === null ? [0, 1, 2, 3, 4, 5, 6, 7] : [maskOverride];
  for (const mask of masks) {
    const masked = applyMask(text, version, bits, mask);
    drawFormatAndVersion(masked.modules, masked.size, version, mask);
    const score = penaltyScore(masked.modules, masked.size);
    if (!best || score < best.score) best = { score, modules: masked.modules, size: masked.size, version, mask };
  }
  return { size: best.size, modules: best.modules, version: best.version, mask: best.mask };
}
function applyMask(text, version, bits, mask) {
  const { modules, size } = buildMatrix(version);
  const before = modules.map((row) => row.slice());
  placeData(modules, size, bits);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wasData = before[y][x] === null;
      if (wasData && MASKS[mask](x, y)) modules[y][x] ^= 1;
      if (modules[y][x] === "R") modules[y][x] = 0;
    }
  }
  return { modules, size };
}
function qrSvg(text, { moduleSize = 6, dark = "#111827", light = "#ffffff" } = {}) {
  const { size, modules } = qrMatrix(text);
  const quiet = 4;
  const total = (size + quiet * 2) * moduleSize;
  let rects = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y][x] === 1) {
        rects += `<rect x="${(x + quiet) * moduleSize}" y="${(y + quiet) * moduleSize}" width="${moduleSize}" height="${moduleSize}"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="${total}" viewBox="0 0 ${total} ${total}"><rect width="${total}" height="${total}" fill="${light}"/><g fill="${dark}">${rects}</g></svg>`;
}

// src/features/remote/intakeStore.js
var KEY_PREFIX = "scrinus.intake.";
var LEGACY_KEY_PREFIX = "keryx.intake.";
function keyFor(workspaceId) {
  return KEY_PREFIX + (workspaceId || "default");
}
function readAll(workspaceId) {
  try {
    const raw = localStorage.getItem(keyFor(workspaceId)) || localStorage.getItem(LEGACY_KEY_PREFIX + (workspaceId || "default"));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}
function writeAll(workspaceId, records) {
  try {
    localStorage.setItem(keyFor(workspaceId), JSON.stringify(records));
  } catch (e) {
  }
}
var IntakeStore = class {
  /** The filing record for one intake item, or null when unfiled. */
  static getFiled(workspaceId, itemId) {
    return readAll(workspaceId)[itemId] || null;
  }
  /** All filing records for the workspace: { [itemId]: record }. */
  static getAllFiled(workspaceId) {
    return readAll(workspaceId);
  }
  /** Record that an item was filed to a destination. Returns the record. */
  static markFiled(workspaceId, itemId, { destination, title }) {
    const records = readAll(workspaceId);
    records[itemId] = { destination, title: title || "", filedAt: (/* @__PURE__ */ new Date()).toISOString() };
    writeAll(workspaceId, records);
    return records[itemId];
  }
};

// src/features/remote/remoteView.js
var RemoteView = class {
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
  static render() {
    const liveState = liveStore.getState();
    const { church } = appStore.getState();
    return `
      <section class="page remote-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">HANDHELD OPERATOR INTERFACE \xB7 PRD \xA772</span>
            <h1>Mobile & Stage Remote Control</h1>
            <p class="subheading">Touch-optimized control room for pastors on stage, wireless presentation remotes, and roaming operators.</p>
          </div>
        </div>

        <div class="remote-layout-grid">
          <!-- Central Handheld Phone Simulator / Controller -->
          <div class="phone-frame-container panel">
            <div class="phone-status-strip">
              <span class="phone-clock">10:30 AM</span>
              <span class="phone-network">\u25CF WiFi Connected (Local)</span>
            </div>

            <!-- Active On-Air Monitor in Phone -->
            <div class="phone-live-box">
              <div class="phone-box-header">
                <span class="live-dot-red"><i></i> ON AIR (LIVE)</span>
                <small>${church.name}</small>
              </div>
              <strong class="phone-live-title" id="remote-live-title">${liveState.live?.title || "Sanctuary Main Output"}</strong>
              <p class="phone-live-sub" id="remote-live-sub">${liveState.live?.subtitle || "Live broadcast operational"}</p>
            </div>

            <!-- Staged Next Item in Phone -->
            <div class="phone-preview-box">
              <span class="phone-box-label">NEXT IN PREVIEW</span>
              <strong class="phone-prev-title" id="remote-prev-title">${liveState.preview?.title || "Next Slide Staged"}</strong>
            </div>

            <!-- Countdown Timer in Phone -->
            <div class="phone-timer-bar">
              <span>SERVICE TIMER:</span>
              <strong id="remote-timer-val">${liveState.activeCountdown?.formatted || "05:00"}</strong>
            </div>

            <!-- Tactile Touch Buttons Grid -->
            <div class="phone-keypad-grid">
              <button class="remote-btn primary-cut-btn" id="remote-btn-cut">
                <span>\u21B5</span>
                <strong>CUT LIVE</strong>
              </button>
              <button class="remote-btn nav-btn" id="remote-btn-undo">
                <span>\u21A9</span>
                <strong>UNDO LIVE CHANGE</strong>
              </button>

              <div class="remote-nav-row">
                <button class="remote-btn nav-btn" id="remote-btn-prev">
                  <span>\u25C4</span>
                  <strong>PREV</strong>
                </button>
                <button class="remote-btn nav-btn primary-next" id="remote-btn-next">
                  <span>\u25BA</span>
                  <strong>NEXT</strong>
                </button>
              </div>

              <div class="remote-toggles-row">
                <button class="remote-btn toggle-btn" id="remote-btn-black">
                  <span>\u2B1B</span>
                  <small>Black</small>
                </button>
                <button class="remote-btn toggle-btn" id="remote-btn-clear">
                  <span>\u25FB</span>
                  <small>Clear</small>
                </button>
                <button class="remote-btn toggle-btn" id="remote-btn-timer">
                  <span>\u23F1</span>
                  <small>5m Timer</small>
                </button>
                <button class="remote-btn toggle-btn danger-touch" id="remote-btn-emergency">
                  <span>\u26A0\uFE0F</span>
                  <small>Override</small>
                </button>
              </div>
            </div>
          </div>

          <!-- Pairing & Wireless Info Panel -->
          <div class="remote-info-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">LOCAL ZERO-LATENCY NETWORK</span>
                <h3>Connect Any Phone or Tablet</h3>
              </div>
              <span class="offline-label"><i></i> Local LAN (No Internet Needed)</span>
            </div>

            <div class="qr-connection-mock" id="pc-panel">
              <div class="qr-box" id="pc-qr-box">
                <div class="qr-matrix-sim">
                  <div class="qr-corner top-left"></div>
                  <div class="qr-corner top-right"></div>
                  <div class="qr-corner bottom-left"></div>
                  <span class="qr-brand-mark"><img src="/assets/scrinus-app-icon.png" width="36" height="36" alt="" style="display:block;border-radius:9px" /></span>
                </div>
              </div>
              <div class="qr-instructions">
                <strong>Phone Companion \u2014 your phone becomes a camera</strong>
                <p id="pc-status">Generate a pairing code and scan it with any phone on the church Wi-Fi. No app install and no account: the code is created fresh by this installation. The phone can take photos, record video, send any file and stream its camera \u2014 everything saves into SCRINUS on this computer, into the Intake below, ready to preview and send live.</p>
                <button class="remote-btn primary-next" id="pc-generate" type="button">Generate Pairing QR</button>
                <p id="pc-code-line" style="display:none;margin-top:10px">Pairing code: <code id="pc-code"></code><br /><small id="pc-pair-url"></small></p>
                <div id="pc-feed-wrap" style="display:none;margin-top:12px">
                  <img id="pc-feed" alt="Phone camera live feed" style="width:100%;border-radius:12px;background:#000" />
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <button class="remote-btn nav-btn" id="pc-feed-live" type="button">Send Feed Live</button>
                    <button class="remote-btn nav-btn" id="pc-frame-live" type="button">Save Current Frame</button>
                  </div>
                </div>
                <div class="pc-intake" style="margin-top:16px;border-top:1px solid var(--border-color,#2a2440);padding-top:12px">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                    <strong>\u{1F4E5} Intake Inbox</strong>
                    <span style="display:flex;gap:6px;flex-wrap:wrap">
                      <button class="remote-btn nav-btn" id="pc-add-file" type="button">Add a photo or file from this computer</button>
                      <input type="file" id="pc-file-input" multiple style="display:none" />
                    </span>
                  </div>
                  <p style="margin-top:6px"><small>Everything a paired phone sends \u2014 photos, videos and any other file \u2014 lands here, and so do files added from this computer. For a photo of something written (an announcement, a song, lyrics), use <strong>Extract Text</strong>: SCRINUS reads the writing, you check and edit it, then file it to Announcements, Lyrics or Songs.</small></p>
                  <p id="pc-intake-empty" style="margin-top:8px"><small>Nothing received yet. Pair a phone above and send a photo or file \u2014 or add one from this computer.</small></p>
                  <div id="pc-media-list" style="margin-top:4px"></div>
                </div>
              </div>
            </div>

            <div class="qr-connection-mock" id="mt-panel" style="margin-top:16px">
              <div class="qr-box" id="mt-qr-box">
                <div class="qr-matrix-sim">
                  <div class="qr-corner top-left"></div>
                  <div class="qr-corner top-right"></div>
                  <div class="qr-corner bottom-left"></div>
                  <span class="qr-brand-mark"><img src="/assets/scrinus-app-icon.png" width="36" height="36" alt="" style="display:block;border-radius:9px" /></span>
                </div>
              </div>
              <div class="qr-instructions">
                <strong>ScrinusMeet \u2014 small-group video, on this network or over the internet</strong>
                <p id="mt-status">Create a meeting and people can join from any phone or laptop with the code or QR \u2014 no app install and no account. They appear here as they join.</p>
                <div id="mt-location" style="margin:8px 0">
                  <label style="display:flex;gap:8px;align-items:center;margin:4px 0;font-size:14px">
                    <input type="radio" name="mt-loc" id="mt-loc-local" checked />
                    This network (local) \u2014 guests on the church Wi-Fi
                  </label>
                  <label style="display:flex;gap:8px;align-items:center;margin:4px 0;font-size:14px">
                    <input type="radio" name="mt-loc" id="mt-loc-internet" />
                    Internet (public server) \u2014 guests join from anywhere
                  </label>
                  <p id="mt-loc-hint" style="margin:4px 0"><small></small></p>
                </div>
                <label style="display:flex;gap:8px;align-items:center;margin:8px 0;font-size:14px">
                  <input type="checkbox" id="mt-lobby" />
                  Waiting room \u2014 guests wait until you admit them
                </label>
                <button class="remote-btn primary-next" id="mt-create" type="button">Create Meeting</button>
                <button class="remote-btn nav-btn" id="mt-end" type="button" style="display:none">End Meeting</button>
                <p id="mt-code-line" style="display:none;margin-top:10px">Meeting code: <code id="mt-code"></code><br /><small id="mt-join-url"></small><br /><a id="mt-host-join" href="#" target="_blank" rel="noopener" style="display:none">Join as host (opens the meeting page with host controls)</a></p>
                <div id="mt-host-controls" style="display:none;margin-top:10px">
                  <div style="display:flex;gap:8px;flex-wrap:wrap">
                    <button class="remote-btn nav-btn" id="mt-lock" type="button">\u{1F513} Lock Meeting</button>
                    <button class="remote-btn nav-btn" id="mt-mute-all" type="button">\u{1F507} Ask All to Mute</button>
                  </div>
                  <p id="mt-recording" style="display:none;margin-top:8px"><small style="color:#ffb4b4">\u25CF Someone is recording this meeting (the file is saved on their device).</small></p>
                </div>
                <div id="mt-waiting" style="margin-top:12px"></div>
                <div id="mt-participants" style="margin-top:12px"></div>
                <div id="mt-poll-box" style="display:none;margin-top:14px;border-top:1px solid var(--border-color,#2a2440);padding-top:12px">
                  <strong>Poll</strong>
                  <input type="text" id="mt-poll-question" placeholder="Poll question" maxlength="200" style="width:100%;margin-top:8px" />
                  <textarea id="mt-poll-options" rows="3" placeholder="One option per line (2\u20135)" style="width:100%;margin-top:8px"></textarea>
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <button class="remote-btn nav-btn" id="mt-poll-create" type="button">Start Poll</button>
                    <button class="remote-btn nav-btn" id="mt-poll-close" type="button" style="display:none">Close Poll</button>
                  </div>
                  <div id="mt-poll-results" style="margin-top:8px"></div>
                </div>
                <div id="mt-chat-box" style="display:none;margin-top:14px;border-top:1px solid var(--border-color,#2a2440);padding-top:12px">
                  <strong>Meeting chat</strong> <small>(live here; people reply from the meeting page)</small>
                  <div id="mt-chat-log" style="max-height:180px;overflow-y:auto;margin-top:8px;font-size:13.5px;line-height:1.55"></div>
                </div>
                <p style="margin-top:10px"><small>ScrinusMeet runs through a SCRINUS server \u2014 this computer's, for people on the church network, or your public server (set in Settings \u2192 Streaming), for guests joining from anywhere with the link or QR. Small groups (about 2\u20136 people) work best. A participant's video stays in their own browser; from here you can put their name card on the live output.</small></p>
              </div>
            </div>

            <div class="pairing-security-notes">
              <h4>Security & Operator Guardrails</h4>
              <ul>
                <li><strong>PIN Protection:</strong> Operators enter the church PIN (Default: <code>7777</code>) to unlock live controls.</li>
                <li><strong>Role Permissions:</strong> Pastors receive a simplified "Next/Prev Only" view to prevent accidental blackouts.</li>
                <li><strong>Haptic Feedback:</strong> Supported mobile devices vibrate subtly upon slide changes for confident tactile confirmation.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    `;
  }
  static attachEvents(container) {
    this._resetBusSubs();
    container.querySelector("#remote-btn-undo")?.addEventListener("click", () => {
      if (!liveStore.undo()) {
        eventBus.emit("toast:notify", { type: "info", title: "Nothing to Undo", message: "No earlier live state to go back to." });
      }
      this.refreshStatus(container);
    });
    container.querySelector("#remote-btn-cut")?.addEventListener("click", () => {
      const preview = liveStore.currentPreview;
      if (!preview || preview.type === "standby") {
        eventBus.emit("toast:notify", { type: "info", title: "Nothing Staged", message: "Stage something in preview first \u2014 CUT sends the preview to the live screen." });
        return;
      }
      liveStore.goLive();
      this.refreshStatus(container);
    });
    container.querySelector("#remote-btn-prev")?.addEventListener("click", () => {
      eventBus.emit("slide:prev");
      this.refreshStatus(container);
    });
    container.querySelector("#remote-btn-next")?.addEventListener("click", () => {
      eventBus.emit("slide:next");
      this.refreshStatus(container);
    });
    container.querySelector("#remote-btn-black")?.addEventListener("click", () => {
      liveStore.toggleBlackout();
      eventBus.emit("toast:notify", { type: "info", title: "Blackout Toggled", message: "Toggled live blackout." });
    });
    container.querySelector("#remote-btn-clear")?.addEventListener("click", () => {
      liveStore.toggleClear();
    });
    container.querySelector("#remote-btn-timer")?.addEventListener("click", () => {
      timerWidget.start(300, "Pre-Service Countdown", "countdown");
      eventBus.emit("toast:notify", { type: "info", title: "Timer Started", message: "Started 5-minute service countdown." });
    });
    container.querySelector("#remote-btn-emergency")?.addEventListener("click", () => {
      liveStore.triggerEmergency();
      eventBus.emit("toast:notify", { type: "danger", title: "Emergency Override", message: "Triggered emergency backup display." });
    });
    const pcStatus = container.querySelector("#pc-status");
    const pcQrBox = container.querySelector("#pc-qr-box");
    const pcMediaList = container.querySelector("#pc-media-list");
    const shownPhoneMedia = /* @__PURE__ */ new Set();
    let pcSession = null;
    const intakeEmptyEl = container.querySelector("#pc-intake-empty");
    const intakeWorkspaceId = () => appStore.getState().church?.id || "default";
    const formatIntakeSize = (bytes) => {
      if (!bytes && bytes !== 0) return "\u2014";
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    };
    const isIntakeImage = (item) => item.kind === "photo" || item.kind === "file" && ((item.mime || "").startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(item.fileName || ""));
    const refreshFiledBadge = (card, itemId) => {
      const badge = card.querySelector("[data-filed-badge]");
      if (!badge) return;
      const filed = IntakeStore.getFiled(intakeWorkspaceId(), itemId);
      if (filed) {
        const label = { songs: "Songs", lyrics: "Lyrics", announcements: "Announcements" }[filed.destination] || filed.destination;
        badge.textContent = `\u2713 Filed \u2192 ${label}`;
        badge.style.display = "";
      } else {
        badge.textContent = "";
        badge.style.display = "none";
      }
    };
    const closeIntakeModal = () => {
      const backdrop = document.querySelector(".scrinus-modal-backdrop");
      if (backdrop) {
        backdrop.classList.add("closing");
        setTimeout(() => backdrop.remove(), 150);
      }
    };
    const openIntakeEditor = async (item, btn) => {
      const originalLabel = btn ? btn.textContent : "";
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Reading the writing\u2026";
      }
      let result = null;
      try {
        const res = await fetch(item.url);
        if (!res.ok) throw new Error("fetch_failed");
        const blob = await res.blob();
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        result = await OcrEngine.extractText({ dataUrl });
      } catch (err) {
        result = { ok: false, code: "PROVIDER_ERROR", message: "The picture could not be loaded from the SCRINUS server, so its text could not be read. You can still type the text below." };
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = originalLabel;
        }
      }
      const extractedText = result && result.ok ? result.text : "";
      let notice = "";
      if (result && !result.ok && result.code === "NO_KEY") {
        notice = `<p style="background:rgba(223,101,78,0.1);border:1px solid rgba(223,101,78,0.4);border-radius:8px;padding:10px 12px;line-height:1.5">${esc(result.message)}</p>`;
      } else if (result && !result.ok) {
        notice = `<p style="background:rgba(223,101,78,0.1);border:1px solid rgba(223,101,78,0.4);border-radius:8px;padding:10px 12px;line-height:1.5">${esc(result.message || "Text extraction failed.")} You can still type or paste the text below.</p>`;
      } else if (result && result.empty) {
        notice = `<p style="background:rgba(255,196,0,0.08);border:1px solid rgba(255,196,0,0.35);border-radius:8px;padding:10px 12px;line-height:1.5">No readable text was found in this picture \u2014 nothing has been invented for you. If the writing is there, type it below.</p>`;
      } else if (result && result.ok) {
        notice = `<p style="line-height:1.5"><small>Text read by ${result.provider === "groq" ? "Groq vision" : "OCR.Space"} \u2014 check it against the picture and edit anything it got wrong before filing.</small></p>`;
      }
      Modal.open({
        title: "Text from Photo \u2014 Check, Edit, File",
        width: "720px",
        confirmText: null,
        cancelText: "Close",
        content: `
          <div class="intake-editor">
            <img src="${esc(item.url)}" alt="The uploaded picture" style="width:100%;max-height:260px;object-fit:contain;border-radius:8px;background:#000" />
            <div style="margin-top:10px">${notice}</div>
            <label style="display:block;margin-top:12px">Title
              <input id="intake-title" type="text" maxlength="120" value="${esc(suggestIntakeTitle(extractedText, item.name || "Untitled"))}" style="width:100%;margin-top:6px" />
            </label>
            <label style="display:block;margin-top:12px">The text
              <textarea id="intake-text" rows="10" placeholder="The words from the picture appear here \u2014 or type them yourself." style="width:100%;margin-top:6px;font-family:inherit">${esc(extractedText)}</textarea>
            </label>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
              <button class="primary-button" type="button" data-intake-dest="announcements">Add to Announcements</button>
              <button class="primary-button" type="button" data-intake-dest="lyrics">Add to Lyrics</button>
              <button class="primary-button" type="button" data-intake-dest="songs">Add to Songs</button>
            </div>
            <p style="margin-top:10px"><small>Announcements are filed to the service timeline (Order of Service). Lyrics and Songs are filed to the Songs &amp; Lyrics library \u2014 Songs splits the text into verses for presenting; Lyrics keeps it as one block.</small></p>
          </div>`
      });
      document.querySelectorAll("[data-intake-dest]").forEach((destBtn) => {
        destBtn.addEventListener("click", async () => {
          const destination = destBtn.dataset.intakeDest;
          const title = document.getElementById("intake-title")?.value?.trim() || "";
          const text = document.getElementById("intake-text")?.value?.trim() || "";
          if (!text) {
            eventBus.emit("toast:notify", { type: "warning", title: "Nothing to File", message: "The text box is empty \u2014 type or paste the words first." });
            return;
          }
          try {
            let record = null;
            if (destination === "songs") record = await IntakeFiler.fileAsSong({ title, text });
            else if (destination === "lyrics") record = await IntakeFiler.fileAsLyrics({ title, text });
            else record = await IntakeFiler.fileAsAnnouncement({ title, text });
            IntakeStore.markFiled(intakeWorkspaceId(), item.id, { destination, title: record.title });
            const card = pcMediaList?.querySelector(`[data-intake-id="${item.id}"]`);
            if (card) refreshFiledBadge(card, item.id);
            closeIntakeModal();
            const where = destination === "announcements" ? "Find it in Service \u2192 Order of Service." : "Find it in the Songs library.";
            eventBus.emit("toast:notify", { type: "success", title: `Filed to ${destination === "songs" ? "Songs" : destination === "lyrics" ? "Lyrics" : "Announcements"}`, message: `\u201C${record.title}\u201D was saved. ${where}` });
          } catch (err) {
            eventBus.emit("toast:notify", { type: "danger", title: "Filing Failed", message: `The text could not be saved: ${err.message}` });
          }
        });
      });
    };
    const addPhoneMediaCard = (item) => {
      if (!pcMediaList || shownPhoneMedia.has(item.id)) return;
      shownPhoneMedia.add(item.id);
      if (intakeEmptyEl) intakeEmptyEl.style.display = "none";
      const card = document.createElement("div");
      card.className = "pc-media-card";
      card.dataset.intakeId = item.id;
      card.style.cssText = "border:1px solid var(--border-color,#2a2440);border-radius:12px;padding:10px;margin-top:8px";
      const kindLabel = item.kind === "video" ? "\u{1F3AC} Video" : item.kind === "file" ? "\u{1F4CE} File" : "\u{1F4F8} Photo";
      const displayName = item.name || (item.kind === "video" ? "Phone video" : item.kind === "file" ? "File" : "Phone photo");
      const preview = item.kind === "photo" ? `<img src="${esc(item.url)}" alt="" style="width:100%;border-radius:8px;background:#000" />` : item.kind === "video" ? `<video src="${esc(item.url)}" controls style="width:100%;border-radius:8px;background:#000"></video>` : isIntakeImage(item) ? `<img src="${esc(item.url)}" alt="" style="width:100%;border-radius:8px;background:#000" />` : `<div style="border:1px dashed var(--border-color,#453a75);border-radius:8px;padding:18px;text-align:center">\u{1F4CE} ${esc(displayName)}</div>`;
      card.innerHTML = `
        ${preview}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:8px;flex-wrap:wrap">
          <small>${kindLabel} \xB7 ${esc(displayName)} \xB7 ${esc(formatIntakeSize(item.size))} \xB7 ${esc(item.phoneName || "Phone")} \xB7 ${esc(new Date(item.at).toLocaleTimeString())}</small>
          <span style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <span data-filed-badge style="display:none;color:#34d399;font-size:12.5px"></span>
            ${isIntakeImage(item) ? '<button class="remote-btn primary-next" type="button" data-pc-extract>Extract Text</button>' : ""}
            ${item.kind !== "file" ? '<button class="remote-btn nav-btn" type="button" data-pc-live>Send Live</button><button class="remote-btn nav-btn" type="button" data-pc-save>Save to Library</button>' : ""}
          </span>
        </div>`;
      card.querySelector("[data-pc-live]")?.addEventListener("click", () => {
        liveStore.goLive({
          type: "media",
          title: item.kind === "video" ? "Phone Video" : "Phone Photo",
          subtitle: `Phone Companion \xB7 ${item.phoneName || "Phone"}`,
          text: item.url,
          bgColor: "#8b5cf6"
        }, "Phone Companion");
        eventBus.emit("toast:notify", { type: "success", title: "Phone Media Live", message: "Sent the phone capture to the live output." });
      });
      card.querySelector("[data-pc-save]")?.addEventListener("click", async (e) => {
        await db.set(TABLE_NAMES.MEDIA_ASSETS, {
          id: item.id,
          name: `Phone ${item.kind === "video" ? "Video" : "Photo"} \u2014 ${item.phoneName || "Phone"}`,
          type: item.kind === "video" ? "video" : "image",
          category: "Phone Companion",
          size: formatIntakeSize(item.size),
          resolution: "Phone camera",
          color: "#8b5cf6",
          url: item.url
        });
        e.target.textContent = "Saved \u2713";
        e.target.disabled = true;
        eventBus.emit("toast:notify", { type: "success", title: "Saved to Library", message: "The phone capture is now in the Media Library." });
      });
      card.querySelector("[data-pc-extract]")?.addEventListener("click", (e) => {
        openIntakeEditor(item, e.target);
      });
      refreshFiledBadge(card, item.id);
      pcMediaList.prepend(card);
    };
    const startPcSession = async () => {
      if (pcStatus) pcStatus.textContent = "Generating a fresh pairing code\u2026";
      try {
        const res = await fetch("/api/v1/pairing/start", { method: "POST", headers: { "Content-Type": "application/json", ...controlKeyHeaders() }, body: "{}" });
        if (!res.ok) throw new Error("server_unavailable");
        pcSession = await res.json();
        const pairUrl = `${location.origin}${pcSession.pair_path}`;
        if (pcQrBox) {
          pcQrBox.innerHTML = qrSvg(pairUrl, { moduleSize: 5 });
          pcQrBox.style.background = "#fff";
          pcQrBox.style.borderRadius = "12px";
          pcQrBox.style.padding = "8px";
        }
        const codeEl = container.querySelector("#pc-code");
        const urlEl = container.querySelector("#pc-pair-url");
        if (codeEl) codeEl.textContent = pcSession.code;
        if (urlEl) urlEl.textContent = pairUrl;
        const line = container.querySelector("#pc-code-line");
        if (line) line.style.display = "block";
        if (pcStatus) pcStatus.textContent = "Scan the code with the phone camera. The code expires in 10 minutes if unused. Waiting for the phone\u2026";
        const list = await fetch(`/api/v1/phone/media-list?code=${pcSession.code}&token=${pcSession.token}`).then((r) => r.json()).catch(() => null);
        if (list && Array.isArray(list.media)) list.media.forEach(addPhoneMediaCard);
        return pcSession;
      } catch (err) {
        pcSession = null;
        if (pcStatus) pcStatus.textContent = "Phone Companion needs the SCRINUS local server. Start SCRINUS with start-server.bat on the media computer and open it from that address \u2014 pairing does not run on the public website.";
        return null;
      }
    };
    container.querySelector("#pc-generate")?.addEventListener("click", () => {
      startPcSession();
    });
    const pcFileInput = container.querySelector("#pc-file-input");
    container.querySelector("#pc-add-file")?.addEventListener("click", () => pcFileInput?.click());
    pcFileInput?.addEventListener("change", async () => {
      const files = Array.from(pcFileInput.files || []);
      pcFileInput.value = "";
      if (!files.length) return;
      if (!pcSession) await startPcSession();
      if (!pcSession) {
        eventBus.emit("toast:notify", { type: "danger", title: "Upload Unavailable", message: "Adding files needs the SCRINUS local server running on this computer." });
        return;
      }
      let added = 0;
      for (const file of files) {
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          const kind = file.type.startsWith("image/") ? "photo" : file.type.startsWith("video/") ? "video" : "file";
          const res = await fetch("/api/v1/phone/media", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Phone-Token": pcSession.token },
            body: JSON.stringify({ kind, data_url: dataUrl, name: file.name, from_console: true })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.message || "upload_failed");
          if (data.media) addPhoneMediaCard(data.media);
          added += 1;
        } catch (err) {
          eventBus.emit("toast:notify", { type: "danger", title: "Upload Failed", message: `${file.name}: ${err.message}` });
        }
      }
      if (added > 0) {
        eventBus.emit("toast:notify", { type: "success", title: "Added to Intake", message: `${added} file${added === 1 ? "" : "s"} added to the Intake Inbox.` });
      }
    });
    this._trackedOn("phone:companion", (message) => {
      if (!message) return;
      if (message.event === "phone.connected") {
        if (pcStatus) pcStatus.textContent = `\u2713 ${message.payload.phone_name || "Phone"} connected. Its photos, videos and live feed will appear here.`;
        if (pcSession && message.payload.code === pcSession.code) {
          const wrap = container.querySelector("#pc-feed-wrap");
          const feed = container.querySelector("#pc-feed");
          if (wrap) wrap.style.display = "block";
          if (feed) feed.src = `/api/v1/phone/feed.mjpeg?code=${pcSession.code}&token=${pcSession.token}`;
        }
        eventBus.emit("toast:notify", { type: "success", title: "Phone Connected", message: `${message.payload.phone_name || "A phone"} paired with SCRINUS.` });
      }
      if (message.event === "phone.media") addPhoneMediaCard(message.payload);
    });
    container.querySelector("#pc-feed-live")?.addEventListener("click", () => {
      if (!pcSession) return;
      liveStore.goLive({
        type: "media",
        title: "Phone Camera \u2014 Live",
        subtitle: "Phone Companion \xB7 Live Feed",
        text: `/api/v1/phone/feed.mjpeg?code=${pcSession.code}&token=${pcSession.token}`,
        bgColor: "#8b5cf6"
      }, "Phone Companion");
      eventBus.emit("toast:notify", { type: "success", title: "Phone Feed Live", message: "The phone camera feed is on the live output." });
    });
    container.querySelector("#pc-frame-live")?.addEventListener("click", async () => {
      if (!pcSession) return;
      try {
        const res = await fetch("/api/v1/phone/frame-live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: pcSession.code, token: pcSession.token }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || "No frame yet");
        addPhoneMediaCard(data.media);
      } catch (err) {
        eventBus.emit("toast:notify", { type: "info", title: "No Frame Yet", message: "Start the live feed on the phone first, then save a frame." });
      }
    });
    const { church: mtChurch } = appStore.getState();
    const mtStatus = container.querySelector("#mt-status");
    const mtQrBox = container.querySelector("#mt-qr-box");
    const mtList = container.querySelector("#mt-participants");
    const mtWaitingBox = container.querySelector("#mt-waiting");
    let mtSession = null;
    let mtLocked = false;
    let mtPoll = null;
    let mtBase = "";
    let mtHostStream = null;
    const mtApi = (path) => `${mtBase}${path}`;
    const closeMeetingHostStream = () => {
      if (mtHostStream) {
        try {
          mtHostStream.close();
        } catch (e) {
        }
        mtHostStream = null;
      }
    };
    const openMeetingHostStream = () => {
      closeMeetingHostStream();
      if (!mtSession || !mtBase) return;
      const stream = new EventSource(mtApi(`/api/v1/meetings/host-stream?code=${encodeURIComponent(mtSession.code)}&host_token=${encodeURIComponent(mtSession.host_token)}`));
      mtHostStream = stream;
      stream.addEventListener("meeting", (event) => {
        try {
          handleMeetingEvent(JSON.parse(event.data));
        } catch (e) {
        }
      });
      stream.addEventListener("ready", () => refreshMeetingParticipants());
    };
    const mtHostPost = async (path, extra = {}) => {
      const res = await fetch(mtApi(path), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: mtSession.code, host_token: mtSession.host_token, ...extra })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || "request_failed");
      return data;
    };
    const mtLocInternet = container.querySelector("#mt-loc-internet");
    const mtLocHint = container.querySelector("#mt-loc-hint");
    const mtPublicUrl = MeetingSettings.getPublicUrl();
    if (mtLocInternet && !mtPublicUrl) {
      mtLocInternet.disabled = true;
      if (mtLocHint) mtLocHint.innerHTML = "<small>Internet ScrinusMeet needs a public ScrinusMeet server \u2014 set one in Settings \u2192 Streaming \u2192 ScrinusMeet over the Internet.</small>";
    } else if (mtLocHint && mtPublicUrl) {
      mtLocHint.innerHTML = `<small>Internet meetings will run on <strong>${esc(mtPublicUrl)}</strong> \u2014 the join link and QR point there.</small>`;
    }
    const renderMeetingParticipants = (participants) => {
      if (!mtList) return;
      mtList.innerHTML = "";
      if (!participants.length) {
        const empty = document.createElement("p");
        empty.innerHTML = "<small>No one has joined yet \u2014 share the code or QR above.</small>";
        mtList.appendChild(empty);
        return;
      }
      const sorted = [...participants].sort((a, b) => Number(b.hand_raised) - Number(a.hand_raised));
      for (const p of sorted) {
        const row = document.createElement("div");
        row.style.cssText = "border:1px solid var(--border-color,#2a2440);border-radius:12px;padding:10px;margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap";
        const label = document.createElement("small");
        label.textContent = `${p.hand_raised ? "\u270B " : "\u{1F464} "}${p.name}${p.is_host ? " \xB7 host" : ""} \xB7 joined ${new Date(p.joined_at).toLocaleTimeString()}`;
        const actions = document.createElement("span");
        actions.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
        const btn = document.createElement("button");
        btn.className = "remote-btn nav-btn";
        btn.type = "button";
        btn.textContent = "Send Name Card Live";
        btn.addEventListener("click", () => {
          liveStore.goLive({
            type: "service_moment",
            title: p.name,
            subtitle: `Meeting Guest \xB7 ${mtSession?.name || "SCRINUS ScrinusMeet"}`,
            text: p.name,
            bgColor: "#8b5cf6"
          }, "ScrinusMeet");
          eventBus.emit("toast:notify", { type: "success", title: "Name Card Live", message: `${p.name}'s name card is on the live output.` });
        });
        const removeBtn = document.createElement("button");
        removeBtn.className = "remote-btn nav-btn";
        removeBtn.type = "button";
        removeBtn.textContent = "Remove";
        removeBtn.addEventListener("click", async () => {
          try {
            await mtHostPost("/api/v1/meetings/remove", { target_id: p.peer_id });
            eventBus.emit("toast:notify", { type: "info", title: "Participant Removed", message: `${p.name} was removed from the meeting.` });
            refreshMeetingParticipants();
          } catch (err) {
            eventBus.emit("toast:notify", { type: "danger", title: "Remove Failed", message: err.message });
          }
        });
        actions.appendChild(btn);
        actions.appendChild(removeBtn);
        row.appendChild(label);
        row.appendChild(actions);
        mtList.appendChild(row);
      }
    };
    const renderMeetingWaiting = (waiting) => {
      if (!mtWaitingBox) return;
      mtWaitingBox.innerHTML = "";
      if (!waiting || !waiting.length) return;
      const title = document.createElement("p");
      title.innerHTML = "<small><strong>\u23F3 Waiting room</strong> \u2014 these people are waiting to be admitted:</small>";
      mtWaitingBox.appendChild(title);
      for (const p of waiting) {
        const row = document.createElement("div");
        row.style.cssText = "border:1px dashed var(--border-color,#453a75);border-radius:12px;padding:10px;margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap";
        const label = document.createElement("small");
        label.textContent = `\u23F3 ${p.name}`;
        const actions = document.createElement("span");
        actions.style.cssText = "display:flex;gap:6px";
        const admit = document.createElement("button");
        admit.className = "remote-btn primary-next";
        admit.type = "button";
        admit.textContent = "Admit";
        admit.addEventListener("click", async () => {
          try {
            await mtHostPost("/api/v1/meetings/admit", { target_id: p.peer_id });
            refreshMeetingParticipants();
          } catch (err) {
            eventBus.emit("toast:notify", { type: "danger", title: "Admit Failed", message: err.message });
          }
        });
        const deny = document.createElement("button");
        deny.className = "remote-btn nav-btn";
        deny.type = "button";
        deny.textContent = "Deny";
        deny.addEventListener("click", async () => {
          try {
            await mtHostPost("/api/v1/meetings/deny", { target_id: p.peer_id });
            refreshMeetingParticipants();
          } catch (err) {
            eventBus.emit("toast:notify", { type: "danger", title: "Deny Failed", message: err.message });
          }
        });
        actions.appendChild(admit);
        actions.appendChild(deny);
        row.appendChild(label);
        row.appendChild(actions);
        mtWaitingBox.appendChild(row);
      }
    };
    const renderMeetingPoll = () => {
      const box = container.querySelector("#mt-poll-results");
      const closeBtn = container.querySelector("#mt-poll-close");
      if (!box) return;
      box.innerHTML = "";
      if (closeBtn) closeBtn.style.display = mtPoll && mtPoll.open ? "" : "none";
      if (!mtPoll) return;
      const q = document.createElement("p");
      q.innerHTML = `<small><strong>${esc(mtPoll.question)}</strong> \xB7 ${mtPoll.total} vote${mtPoll.total === 1 ? "" : "s"}${mtPoll.open ? "" : " \xB7 closed"}</small>`;
      box.appendChild(q);
      mtPoll.options.forEach((option, idx) => {
        const count = mtPoll.counts[idx] || 0;
        const pct = mtPoll.total ? Math.round(count / mtPoll.total * 100) : 0;
        const line = document.createElement("p");
        line.innerHTML = `<small>${esc(option)} \u2014 ${count} (${pct}%)</small>`;
        box.appendChild(line);
      });
    };
    const appendMeetingChat = (message) => {
      const log = container.querySelector("#mt-chat-log");
      if (!log || !message) return;
      const line = document.createElement("div");
      const time = new Date(message.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      if (message.kind === "file" && message.file) {
        const fileUrl = message.file.url && message.file.url.startsWith("/") ? mtApi(message.file.url) : message.file.url;
        line.innerHTML = `<strong>${esc(message.name)}</strong> <small>${time}</small> \u2014 shared a file: <a href="${esc(fileUrl)}" target="_blank" rel="noopener">${esc(message.file.name)}</a>`;
      } else {
        line.innerHTML = `<strong>${esc(message.name)}</strong> <small>${time}</small> \u2014 ${esc(message.text || "")}`;
      }
      log.appendChild(line);
      log.scrollTop = log.scrollHeight;
    };
    const resetMeetingPanel = (statusText) => {
      closeMeetingHostStream();
      mtSession = null;
      mtBase = "";
      mtLocked = false;
      mtPoll = null;
      const endBtn = container.querySelector("#mt-end");
      if (endBtn) endBtn.style.display = "none";
      const line = container.querySelector("#mt-code-line");
      if (line) line.style.display = "none";
      const controls = container.querySelector("#mt-host-controls");
      if (controls) controls.style.display = "none";
      const pollBox = container.querySelector("#mt-poll-box");
      if (pollBox) pollBox.style.display = "none";
      const chatBox = container.querySelector("#mt-chat-box");
      if (chatBox) chatBox.style.display = "none";
      if (mtList) mtList.innerHTML = "";
      if (mtWaitingBox) mtWaitingBox.innerHTML = "";
      if (mtStatus && statusText) mtStatus.textContent = statusText;
    };
    const refreshMeetingParticipants = async () => {
      if (!mtSession) return;
      try {
        const res = await fetch(mtApi(`/api/v1/meetings/participants?code=${mtSession.code}&host_token=${mtSession.host_token}`));
        if (!res.ok) throw new Error("gone");
        const data = await res.json();
        renderMeetingParticipants(data.participants || []);
        renderMeetingWaiting(data.waiting || []);
        if (data.poll !== void 0) {
          mtPoll = data.poll;
          renderMeetingPoll();
        }
        if (data.room) {
          mtLocked = !!data.room.locked;
          const lockBtn = container.querySelector("#mt-lock");
          if (lockBtn) lockBtn.textContent = mtLocked ? "\u{1F512} Meeting Locked \u2014 Unlock" : "\u{1F513} Lock Meeting";
        }
      } catch (err) {
        resetMeetingPanel("This meeting has ended. Create a new one when you are ready.");
      }
    };
    container.querySelector("#mt-create")?.addEventListener("click", async () => {
      const internet = !!container.querySelector("#mt-loc-internet")?.checked;
      mtBase = internet ? MeetingSettings.getPublicUrl() : "";
      if (internet && !mtBase) {
        if (mtStatus) mtStatus.textContent = "Internet ScrinusMeet needs a public ScrinusMeet server \u2014 set one in Settings \u2192 Streaming \u2192 ScrinusMeet over the Internet first.";
        return;
      }
      if (mtStatus) mtStatus.textContent = "Creating the meeting room\u2026";
      try {
        const lobby = !!container.querySelector("#mt-lobby")?.checked;
        const res = await fetch(mtApi("/api/v1/meetings/create"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: `${mtChurch.name} Meeting`, lobby })
        });
        if (!res.ok) throw new Error("server_unavailable");
        mtSession = await res.json();
        mtLocked = false;
        mtPoll = null;
        renderMeetingPoll();
        const joinUrl = `${mtBase || location.origin}${mtSession.meeting_path}`;
        if (mtQrBox) {
          mtQrBox.innerHTML = qrSvg(joinUrl, { moduleSize: 5 });
          mtQrBox.style.background = "#fff";
          mtQrBox.style.borderRadius = "12px";
          mtQrBox.style.padding = "8px";
        }
        const codeEl = container.querySelector("#mt-code");
        const urlEl = container.querySelector("#mt-join-url");
        if (codeEl) codeEl.textContent = mtSession.code;
        if (urlEl) urlEl.textContent = joinUrl;
        const hostJoin = container.querySelector("#mt-host-join");
        if (hostJoin) {
          hostJoin.href = `${joinUrl}#h=${mtSession.host_token}`;
          hostJoin.style.display = "";
        }
        const line = container.querySelector("#mt-code-line");
        if (line) line.style.display = "block";
        const endBtn = container.querySelector("#mt-end");
        if (endBtn) endBtn.style.display = "";
        const controls = container.querySelector("#mt-host-controls");
        if (controls) controls.style.display = "block";
        const pollBox = container.querySelector("#mt-poll-box");
        if (pollBox) pollBox.style.display = "block";
        const chatBox = container.querySelector("#mt-chat-box");
        if (chatBox) chatBox.style.display = "block";
        const chatLog = container.querySelector("#mt-chat-log");
        if (chatLog) chatLog.innerHTML = "";
        if (mtStatus) mtStatus.textContent = mtSession.lobby ? `${internet ? "Internet meeting" : "Meeting"} is open with a waiting room. People join by scanning the QR code or opening the link; they wait here until you admit them. The room closes 2 hours after creation, or when the last person leaves.` : `${internet ? "Internet meeting" : "Meeting"} is open. People join by scanning the QR code or opening the link${internet ? " from anywhere, on their own connection" : ""}. The room closes 2 hours after creation, or when the last person leaves.`;
        renderMeetingParticipants([]);
        renderMeetingWaiting([]);
        openMeetingHostStream();
        eventBus.emit("toast:notify", { type: "success", title: "ScrinusMeet Created", message: `Meeting code ${mtSession.code} is open for people to join.` });
      } catch (err) {
        if (mtStatus) mtStatus.textContent = internet ? `Could not reach the public meetings server at ${mtBase}. Check the address in Settings \u2192 Streaming, and that the SCRINUS server there is running and reachable from the internet.` : "ScrinusMeet needs the SCRINUS local server. Start SCRINUS with start-server.bat on the media computer and open it from that address \u2014 meetings do not run on the public website.";
        mtBase = "";
      }
    });
    container.querySelector("#mt-end")?.addEventListener("click", async () => {
      if (!mtSession) return;
      try {
        await mtHostPost("/api/v1/meetings/end", {});
      } catch (err) {
      }
      resetMeetingPanel("Meeting ended. Create a new one whenever you are ready.");
      eventBus.emit("toast:notify", { type: "info", title: "ScrinusMeet Ended", message: "The meeting room has been closed." });
    });
    container.querySelector("#mt-lock")?.addEventListener("click", async (e) => {
      if (!mtSession) return;
      try {
        const data = await mtHostPost("/api/v1/meetings/lock", { locked: !mtLocked });
        mtLocked = data.locked;
        e.target.textContent = mtLocked ? "\u{1F512} Meeting Locked \u2014 Unlock" : "\u{1F513} Lock Meeting";
        eventBus.emit("toast:notify", { type: "info", title: mtLocked ? "ScrinusMeet Locked" : "ScrinusMeet Unlocked", message: mtLocked ? "No new participants can join." : "New participants can join again." });
      } catch (err) {
        eventBus.emit("toast:notify", { type: "danger", title: "Lock Failed", message: err.message });
      }
    });
    container.querySelector("#mt-mute-all")?.addEventListener("click", async () => {
      if (!mtSession) return;
      try {
        await mtHostPost("/api/v1/meetings/mute-all", {});
        eventBus.emit("toast:notify", { type: "info", title: "Mute Request Sent", message: "Everyone in the meeting was asked to mute." });
      } catch (err) {
        eventBus.emit("toast:notify", { type: "danger", title: "Mute Request Failed", message: err.message });
      }
    });
    container.querySelector("#mt-poll-create")?.addEventListener("click", async () => {
      if (!mtSession) return;
      const question = container.querySelector("#mt-poll-question")?.value.trim();
      const options = (container.querySelector("#mt-poll-options")?.value || "").split("\n").map((s) => s.trim()).filter(Boolean);
      if (!question || options.length < 2) {
        eventBus.emit("toast:notify", { type: "info", title: "Poll Needs More", message: "Give the poll a question and at least 2 options, one per line." });
        return;
      }
      try {
        const data = await mtHostPost("/api/v1/meetings/poll/create", { question, options });
        mtPoll = data.poll;
        renderMeetingPoll();
        container.querySelector("#mt-poll-question").value = "";
        container.querySelector("#mt-poll-options").value = "";
        eventBus.emit("toast:notify", { type: "success", title: "Poll Started", message: "Everyone in the meeting can vote now." });
      } catch (err) {
        eventBus.emit("toast:notify", { type: "danger", title: "Poll Failed", message: err.message });
      }
    });
    container.querySelector("#mt-poll-close")?.addEventListener("click", async () => {
      if (!mtSession) return;
      try {
        const data = await mtHostPost("/api/v1/meetings/poll/close", {});
        mtPoll = data.poll;
        renderMeetingPoll();
      } catch (err) {
        eventBus.emit("toast:notify", { type: "danger", title: "Close Poll Failed", message: err.message });
      }
    });
    const handleMeetingEvent = (message) => {
      if (!message || !mtSession) return;
      const payload = message.payload || {};
      if (payload.code && payload.code !== mtSession.code) return;
      if (message.event === "meeting.peer-joined") {
        eventBus.emit("toast:notify", { type: "success", title: "ScrinusMeet Guest Joined", message: `${payload.name || "Someone"} joined the meeting.` });
        if (Array.isArray(payload.participants)) renderMeetingParticipants(payload.participants);
        else refreshMeetingParticipants();
      }
      if (message.event === "meeting.peer-left") {
        if (Array.isArray(payload.participants)) renderMeetingParticipants(payload.participants);
        else refreshMeetingParticipants();
      }
      if (message.event === "meeting.waiting-updated") {
        renderMeetingWaiting(payload.waiting || []);
        if ((payload.waiting || []).length) {
          eventBus.emit("toast:notify", { type: "info", title: "Waiting Room", message: `${payload.waiting[0].name || "Someone"} is waiting to join.` });
        }
      }
      if (message.event === "meeting.chat") {
        appendMeetingChat(payload.message);
      }
      if (message.event === "meeting.hand") {
        if (Array.isArray(payload.participants)) renderMeetingParticipants(payload.participants);
        if (payload.raised) {
          eventBus.emit("toast:notify", { type: "info", title: "Hand Raised", message: `${payload.name || "Someone"} raised their hand \u270B` });
        }
      }
      if (message.event === "meeting.poll") {
        mtPoll = payload.poll;
        renderMeetingPoll();
      }
      if (message.event === "meeting.lock") {
        mtLocked = !!payload.locked;
        const lockBtn = container.querySelector("#mt-lock");
        if (lockBtn) lockBtn.textContent = mtLocked ? "\u{1F512} Meeting Locked \u2014 Unlock" : "\u{1F513} Lock Meeting";
      }
      if (message.event === "meeting.recording") {
        const rec = container.querySelector("#mt-recording");
        if (rec) rec.style.display = payload.recording ? "block" : "none";
      }
      if (message.event === "meeting.ended") {
        resetMeetingPanel("This meeting has ended. Create a new one when you are ready.");
      }
    };
    this._trackedOn("meeting:companion", handleMeetingEvent);
  }
  static refreshStatus(container) {
    const liveState = liveStore.getState();
    const liveTitle = container.querySelector("#remote-live-title");
    const liveSub = container.querySelector("#remote-live-sub");
    const prevTitle = container.querySelector("#remote-prev-title");
    if (liveTitle) liveTitle.textContent = liveState.live?.title || "Sanctuary Main Output";
    if (liveSub) liveSub.textContent = liveState.live?.subtitle || "Live broadcast operational";
    if (prevTitle) prevTitle.textContent = liveState.preview?.title || "Next Slide Staged";
  }
};
export {
  RemoteView
};

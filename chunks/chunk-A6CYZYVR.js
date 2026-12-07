import {
  consoleAuthHeaders
} from "./chunk-OPL46TVW.js";
import {
  PlanService,
  resolveAccountsBaseUrl
} from "./chunk-3PDVLWXV.js";
import {
  eventBus
} from "./chunk-YVOVRRP2.js";

// src/features/remote/phoneCompanion.js
var session = null;
var connected = null;
var tracking = false;
function ensureTracking() {
  if (tracking) return;
  tracking = true;
  eventBus.on("phone:companion", (message) => {
    if (!message) return;
    if (message.event === "phone.connected") {
      connected = {
        phoneName: message.payload && message.payload.phone_name || "Phone",
        code: message.payload && message.payload.code || null
      };
      eventBus.emit("phone:session-changed");
    }
  });
}
var PhoneCompanion = {
  getSession() {
    ensureTracking();
    return session;
  },
  getConnected() {
    ensureTracking();
    return connected;
  },
  setSession(next) {
    ensureTracking();
    session = next;
    if (next) connected = null;
    eventBus.emit("phone:session-changed");
  },
  /**
   * Start a fresh pairing on the Scrinus server this console is
   * connected to. The base is resolved with the SAME logic as the
   * transcription relays and the Control API client
   * (resolveAccountsBaseUrl: operator override → scrinus.onrender.com
   * on the public site → meetings URL → same origin). Pairing is
   * server-mediated, so it works from the public website exactly as
   * it does on a local install — the previous RELATIVE fetch hit
   * the static site's own origin on the public site, 404'd, and the
   * UI wrongly concluded pairing "does not run on the public
   * website" (owner's live report, 2026-12-06). Throws
   * 'server_unavailable' only when the resolved server genuinely
   * does not answer — callers must say so plainly.
   */
  async startSession() {
    if (!PlanService.requireFeature("phone_companion", "pair a phone")) {
      throw new Error("plan_upgrade_required");
    }
    ensureTracking();
    const res = await fetch(`${resolveAccountsBaseUrl()}/api/v1/pairing/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...consoleAuthHeaders() },
      body: "{}"
    });
    if (!res.ok) throw new Error("server_unavailable");
    session = await res.json();
    connected = null;
    eventBus.emit("phone:session-changed");
    return session;
  },
  pairUrl() {
    if (!session) return "";
    return `${resolveAccountsBaseUrl() || location.origin}${session.pair_path}`;
  },
  feedUrl() {
    return session ? `${resolveAccountsBaseUrl()}/api/v1/phone/feed.mjpeg?code=${session.code}&token=${session.token}` : "";
  }
};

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

export {
  PhoneCompanion,
  qrSvg
};

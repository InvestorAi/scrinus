import {
  appStore,
  eventBus
} from "./chunk-UYJ7FYTL.js";
import {
  db
} from "./chunk-W4JU6VT4.js";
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

// src/core/svgSanitise.js
var MAX_SVG_TEXT_LENGTH = 2 * 1024 * 1024;
var MAX_LOGO_DATA_URL_LENGTH = 28e5;
var MAX_DEPTH = 200;
var ALLOWED_ELEMENTS = /* @__PURE__ */ new Set([
  "svg",
  "g",
  "defs",
  "symbol",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "title",
  "desc",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "pattern",
  "use"
]);
var ALLOWED_ATTRIBUTES = /* @__PURE__ */ new Set([
  "id",
  "class",
  "transform",
  "opacity",
  "display",
  "visibility",
  "overflow",
  "color",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "paint-order",
  "shape-rendering",
  "text-rendering",
  "color-interpolation",
  "flood-color",
  "flood-opacity",
  "lighting-color",
  "stop-color",
  "stop-opacity",
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "width",
  "height",
  "d",
  "points",
  "dx",
  "dy",
  "rotate",
  "pathlength",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-stretch",
  "letter-spacing",
  "word-spacing",
  "text-anchor",
  "text-decoration",
  "dominant-baseline",
  "alignment-baseline",
  "baseline-shift",
  "textlength",
  "lengthadjust",
  "viewbox",
  "preserveaspectratio",
  "gradientunits",
  "gradienttransform",
  "spreadmethod",
  "offset",
  "fx",
  "fy",
  "patternunits",
  "patterntransform",
  "patterncontentunits",
  "clippathunits",
  "maskunits",
  "maskcontentunits",
  "clip-rule",
  "clip-path",
  "mask",
  "refx",
  "refy",
  "startoffset"
]);
var ELEMENT_CANON = {
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
  clippath: "clipPath"
};
var ATTR_CANON = {
  viewbox: "viewBox",
  preserveaspectratio: "preserveAspectRatio",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
  spreadmethod: "spreadMethod",
  clippathunits: "clipPathUnits",
  maskunits: "maskUnits",
  maskcontentunits: "maskContentUnits",
  patternunits: "patternUnits",
  patterntransform: "patternTransform",
  patterncontentunits: "patternContentUnits",
  textlength: "textLength",
  lengthadjust: "lengthAdjust",
  pathlength: "pathLength",
  refx: "refX",
  refy: "refY",
  startoffset: "startOffset"
};
var FRAGMENT_REF_PATTERN = /^#[A-Za-z_][\w.-]*$/;
var SCHEME_PATTERN = /(?:javascript|vbscript|data)\s*:/i;
var ENTITY_PATTERN = /&(#x[0-9a-fA-F]+|#X[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g;
function decodeEntities(value) {
  return value.replace(ENTITY_PATTERN, (whole, body) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const code = parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 1114111) return whole;
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[body] || whole;
  });
}
function escapeAttr(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function escapeText(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function isSafeAttributeValue(value) {
  if (SCHEME_PATTERN.test(value)) return false;
  const lower = value.toLowerCase();
  const firstUrl = lower.indexOf("url(");
  if (firstUrl === -1) return true;
  if (lower.indexOf("url(", firstUrl + 4) !== -1) return false;
  return /url\(\s*(['"]?)#[A-Za-z_][\w.-]*\1\s*\)/i.test(value);
}
function tokeniseSvg(input) {
  const tokens = [];
  let i = 0;
  const n = input.length;
  while (i < n) {
    const lt = input.indexOf("<", i);
    if (lt === -1) {
      tokens.push({ type: "text", text: input.slice(i) });
      break;
    }
    if (lt > i) tokens.push({ type: "text", text: input.slice(i, lt) });
    if (input.startsWith("<!--", lt)) {
      const end = input.indexOf("-->", lt + 4);
      if (end === -1) return null;
      i = end + 3;
      continue;
    }
    if (input.startsWith("<![CDATA[", lt)) return null;
    if (input.startsWith("<?", lt)) {
      const end = input.indexOf("?>", lt + 2);
      if (end === -1) return null;
      i = end + 2;
      continue;
    }
    if (input.startsWith("<!", lt)) {
      const plainEnd = input.indexOf(">", lt + 2);
      if (plainEnd === -1) return null;
      const openBracket = input.indexOf("[", lt + 2);
      if (openBracket !== -1 && openBracket < plainEnd) {
        const subsetEnd = input.indexOf("]>", openBracket);
        if (subsetEnd === -1) return null;
        i = subsetEnd + 2;
      } else {
        i = plainEnd + 1;
      }
      continue;
    }
    if (input.startsWith("</", lt)) {
      const m = /^<\/([A-Za-z][A-Za-z0-9._:-]*)\s*>/.exec(input.slice(lt));
      if (!m) return null;
      tokens.push({ type: "close", name: m[1].toLowerCase() });
      i = lt + m[0].length;
      continue;
    }
    const nameMatch = /^<([A-Za-z][A-Za-z0-9._:-]*)/.exec(input.slice(lt));
    if (!nameMatch) return null;
    const name = nameMatch[1].toLowerCase();
    let j = lt + nameMatch[0].length;
    const attrs = [];
    let selfClose = false;
    let terminated = false;
    while (j < n) {
      while (j < n && /\s/.test(input[j])) j++;
      if (input.startsWith("/>", j)) {
        selfClose = true;
        terminated = true;
        j += 2;
        break;
      }
      if (input[j] === ">") {
        terminated = true;
        j += 1;
        break;
      }
      const attrMatch = /^[^\s=/>"'<]+/.exec(input.slice(j));
      if (!attrMatch) return null;
      const attrName = attrMatch[0];
      j += attrMatch[0].length;
      while (j < n && /\s/.test(input[j])) j++;
      if (input[j] !== "=") return null;
      j++;
      while (j < n && /\s/.test(input[j])) j++;
      const quote = input[j];
      if (quote !== '"' && quote !== "'") return null;
      const valueEnd = input.indexOf(quote, j + 1);
      if (valueEnd === -1) return null;
      attrs.push([attrName, input.slice(j + 1, valueEnd)]);
      j = valueEnd + 1;
    }
    if (!terminated) return null;
    tokens.push({ type: selfClose ? "selfclose" : "open", name, attrs });
    i = j;
  }
  return tokens;
}
function sanitiseAttributes(elementName, rawAttrs) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  let useHasRef = false;
  for (const [rawName, rawValue] of rawAttrs) {
    const lower = rawName.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    if (lower === "xmlns" || lower === "xmlns:xlink") continue;
    const value = decodeEntities(rawValue).trim();
    if (lower === "href" || lower === "xlink:href") {
      if (elementName === "use" && FRAGMENT_REF_PATTERN.test(value)) {
        out.push(["href", value]);
        useHasRef = true;
      }
      continue;
    }
    if (!ALLOWED_ATTRIBUTES.has(lower)) continue;
    if (!isSafeAttributeValue(value)) continue;
    out.push([ATTR_CANON[lower] || lower, value]);
  }
  return { attrs: out, useHasRef };
}
function serialiseNode(node) {
  const attrs = node.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join("");
  if (node.children.length === 0) return `<${node.name}${attrs}/>`;
  const inner = node.children.map((child) => typeof child === "string" ? escapeText(child) : serialiseNode(child)).join("");
  return `<${node.name}${attrs}>${inner}</${node.name}>`;
}
function sanitiseSvgText(input) {
  if (typeof input !== "string") return null;
  if (input.length === 0 || input.length > MAX_SVG_TEXT_LENGTH) return null;
  const tokens = tokeniseSvg(input);
  if (!tokens) return null;
  const rootFrame = { name: "#root", mode: "keep", node: { name: "#root", attrs: [], children: [] } };
  const stack = [rootFrame];
  const attach = (child) => {
    for (let s = stack.length - 1; s >= 0; s--) {
      if (stack[s].mode === "drop") return;
      if (stack[s].mode === "keep") {
        stack[s].node.children.push(child);
        return;
      }
    }
  };
  for (const token of tokens) {
    if (token.type === "text") {
      attach(decodeEntities(token.text));
      continue;
    }
    if (token.type === "close") {
      const top = stack[stack.length - 1];
      if (!top || top.name !== token.name) return null;
      stack.pop();
      continue;
    }
    const parentMode = stack[stack.length - 1].mode;
    let mode = "keep";
    let node = null;
    if (parentMode === "drop") {
      mode = "drop";
    } else if (token.name === "a") {
      mode = "pass";
    } else if (!ALLOWED_ELEMENTS.has(token.name)) {
      mode = "drop";
    }
    if (mode === "keep") {
      const { attrs, useHasRef } = sanitiseAttributes(token.name, token.attrs);
      if (token.name === "use" && !useHasRef) {
        mode = "drop";
      } else {
        node = { name: ELEMENT_CANON[token.name] || token.name, attrs, children: [] };
        attach(node);
      }
    }
    if (token.type === "open") {
      if (stack.length > MAX_DEPTH) return null;
      stack.push({ name: token.name, mode, node });
    }
  }
  if (stack.length !== 1) return null;
  const elementChildren = rootFrame.node.children.filter((c) => typeof c !== "string");
  const strayText = rootFrame.node.children.some((c) => typeof c === "string" && c.trim() !== "");
  if (strayText || elementChildren.length !== 1 || elementChildren[0].name !== "svg") return null;
  const svg = elementChildren[0];
  svg.attrs = [["xmlns", "http://www.w3.org/2000/svg"], ...svg.attrs];
  return serialiseNode(svg);
}
function base64ToUtf8(b64) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
function svgTextToDataUrl(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}
var LOGO_DATA_URL_PATTERN = /^data:image\/(png|jpeg|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/;
function sanitiseLogoDataUrl(value) {
  if (value === "" || value === null || value === void 0) return "";
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.length > MAX_LOGO_DATA_URL_LENGTH) return "";
  const m = LOGO_DATA_URL_PATTERN.exec(trimmed);
  if (!m) return "";
  if (m[1] !== "svg+xml") return trimmed;
  let text;
  try {
    text = base64ToUtf8(m[2]);
  } catch {
    return "";
  }
  const clean = sanitiseSvgText(text);
  if (!clean) return "";
  return svgTextToDataUrl(clean);
}

// src/core/churchLogo.js
var MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
var MAX_DIMENSION = 512;
var ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/svg+xml"];
var POSITIONS = ["top-right", "top-left", "bottom-right", "bottom-left", "free"];
var cachedUrl = null;
var cachedImage = null;
var cachedReady = false;
function clamp(n, lo, hi, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, v));
}
var ChurchLogo = {
  POSITIONS,
  /** The current logo data URL ('' when the church has set none). */
  getUrl() {
    try {
      return appStore.getState().church?.branding?.logoDataUrl || "";
    } catch (e) {
      return "";
    }
  },
  hasLogo() {
    return !!this.getUrl();
  },
  /** Placement settings with defaults applied (top-right, base size). */
  settings() {
    let b = {};
    try {
      b = appStore.getState().church?.branding || {};
    } catch (e) {
    }
    return {
      url: b.logoDataUrl || "",
      pos: POSITIONS.includes(b.logoPos) ? b.logoPos : "top-right",
      x: clamp(b.logoX, 0, 100, 50),
      y: clamp(b.logoY, 0, 100, 50),
      size: clamp(b.logoSize, 40, 250, 100),
      pad: clamp(b.logoPad, 0, 15, 2.5)
    };
  },
  /**
   * The drawn box for a frame of W×H under the current settings:
   * contain-fitted inside the size-scaled base box, never upscaled
   * past the artwork's own size, positioned by corner + pad or by
   * the free centre point (clamped so the bug stays in frame).
   * Returns { x, y, w, h } or null when no artwork size is known.
   */
  boxFor(W, H, naturalW, naturalH) {
    if (!W || !H || !naturalW || !naturalH) return null;
    const s = this.settings();
    const boxW = W * 0.17 * s.size / 100;
    const boxH = H * 0.16 * s.size / 100;
    const scale = Math.min(boxW / naturalW, boxH / naturalH, 1);
    const w = Math.max(1, Math.round(naturalW * scale));
    const h = Math.max(1, Math.round(naturalH * scale));
    const padX = W * s.pad / 100;
    const padY = H * s.pad / 100;
    let x, y;
    if (s.pos === "free") {
      x = W * s.x / 100 - w / 2;
      y = H * s.y / 100 - h / 2;
    } else if (s.pos === "top-left") {
      x = padX;
      y = padY;
    } else if (s.pos === "bottom-left") {
      x = padX;
      y = H - h - padY;
    } else if (s.pos === "bottom-right") {
      x = W - w - padX;
      y = H - h - padY;
    } else {
      x = W - w - padX;
      y = padY;
    }
    x = Math.min(Math.max(0, x), Math.max(0, W - w));
    y = Math.min(Math.max(0, y), Math.max(0, H - h));
    return { x: Math.round(x), y: Math.round(y), w, h };
  },
  /**
   * Inline CSS for a DOM bug <img> on an app surface (Studio
   * monitor): width-driven (height follows the artwork's aspect;
   * the surface class caps height with object-fit: contain, so the
   * artwork itself is never distorted).
   */
  domCssText() {
    const s = this.settings();
    const widthPct = Math.min(60, 17 * s.size / 100);
    const base = `position:absolute; width:${widthPct}%; height:auto;`;
    if (s.pos === "free") {
      return `${base} left:${s.x}%; top:${s.y}%; transform:translate(-50%,-50%); right:auto; bottom:auto;`;
    }
    const v = s.pos.startsWith("bottom") ? `bottom:${s.pad}%; top:auto` : `top:${s.pad}%; bottom:auto`;
    const hz = s.pos.endsWith("left") ? `left:${s.pad}%; right:auto` : `right:${s.pad}%; left:auto`;
    return `${base} ${v}; ${hz}; transform:none;`;
  },
  /**
   * The decoded Image for the current logo, or null while it is
   * still decoding / failed / unset. Decoding is (re)started lazily
   * whenever the stored artwork changes.
   */
  getImage() {
    const url = this.getUrl();
    if (!url) {
      cachedUrl = null;
      cachedImage = null;
      cachedReady = false;
      return null;
    }
    if (url !== cachedUrl) {
      cachedUrl = url;
      cachedReady = false;
      const img = new Image();
      img.onload = () => {
        if (cachedUrl === url) cachedReady = true;
      };
      img.onerror = () => {
        if (cachedUrl === url) {
          cachedImage = null;
          cachedReady = false;
        }
      };
      img.src = url;
      cachedImage = img;
    }
    return cachedReady ? cachedImage : null;
  },
  /**
   * Draw the logo bug onto a canvas context at W×H under the
   * current placement settings. Returns true when drawn.
   */
  drawOnto(ctx, W, H) {
    const img = this.getImage();
    if (!img || !ctx || !W || !H) return false;
    const nw = img.naturalWidth || img.width;
    const nh = img.naturalHeight || img.height;
    const box = this.boxFor(W, H, nw, nh);
    if (!box) return false;
    try {
      ctx.drawImage(img, box.x, box.y, box.w, box.h);
      return true;
    } catch (e) {
      return false;
    }
  },
  /**
   * Turn a picked file into the stored data URL. Raster artwork is
   * re-encoded as PNG at a broadcast-sane size (max 512px on the
   * long side, transparency preserved); SVG is sanitised (allowlist
   * rebuild — see svgSanitise.js) before it is stored, because the
   * artwork syncs to the church's other devices and is drawn onto
   * the outputs. Resolves { dataUrl } or { error } with plain user
   * wording.
   */
  processFile(file) {
    return new Promise((resolve) => {
      if (!file) return resolve({ error: "No file was picked." });
      if (!ACCEPTED_TYPES.includes(file.type)) {
        return resolve({ error: "That file is not a logo image \u2014 please pick a PNG, JPG or SVG file." });
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return resolve({ error: "That image is too large \u2014 please pick a logo file under 2 MB." });
      }
      if (file.type === "image/svg+xml") {
        const reader = new FileReader();
        reader.onload = () => {
          const clean = sanitiseSvgText(String(reader.result || ""));
          if (!clean) {
            return resolve({ error: "That SVG file could not be used \u2014 please pick another logo file." });
          }
          resolve({ dataUrl: svgTextToDataUrl(clean) });
        };
        reader.onerror = () => resolve({ error: "That file could not be read \u2014 please try another logo file." });
        reader.readAsText(file);
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const encode = (maxDim) => {
            const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
            const w = Math.max(1, Math.round(img.naturalWidth * scale));
            const h = Math.max(1, Math.round(img.naturalHeight * scale));
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            canvas.getContext("2d").drawImage(img, 0, 0, w, h);
            return canvas.toDataURL("image/png");
          };
          let dataUrl = encode(MAX_DIMENSION);
          if (dataUrl.length > 45e4) dataUrl = encode(320);
          URL.revokeObjectURL(objectUrl);
          resolve({ dataUrl });
        } catch (e) {
          URL.revokeObjectURL(objectUrl);
          resolve({ error: "That image could not be processed \u2014 please try another logo file." });
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve({ error: "That image could not be read \u2014 please try another logo file." });
      };
      img.src = objectUrl;
    });
  }
};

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
    this.isStageDisplayOff = false;
    this.stageClockStaged = false;
    this.activeLowerThird = null;
    this.activeCountdown = null;
    this.activeTicker = null;
    this.activeAlert = null;
    this._alertTimer = null;
    this.composition = { layout: "single", zones: [null, null, null, null], overlay: null };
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
      this.isStageDisplayOff = false;
      if (!this.composition || !Array.isArray(this.composition.zones)) {
        this.composition = { layout: "single", zones: [null, null, null, null], overlay: null };
      }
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
  // Stage Display power switch. Turning the stage display OFF is a
  // hide control — it must always work, so it is never permission
  // gated. Turning it back ON puts content in front of people again,
  // so it is gated like other live-content actions.
  setStageDisplayOff(off) {
    const next = !!off;
    if (next === this.isStageDisplayOff) return;
    if (!next && !requirePermission("can_control_live", "turn the stage display on")) return;
    this._pushHistory();
    this.isStageDisplayOff = next;
    AuditLogger.log({
      action: next ? "STAGE_DISPLAY_OFF" : "STAGE_DISPLAY_ON",
      resource: "Stage Display"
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
    if (next && !requirePermission("can_control_live", "stage the clock on the stage display")) return false;
    this._pushHistory();
    this.stageClockStaged = next;
    AuditLogger.log({
      action: next ? "STAGE_CLOCK_STAGED" : "STAGE_CLOCK_UNSTAGED",
      resource: "Stage Display"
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
  // --- Studio output composition (layouts + overlay on live) ------
  // Putting a layout / zone / overlay in front of people is gated
  // like goLive; clearing a zone or the overlay only ever removes
  // content, so it is never gated (same rule as the ticker).
  _compositionShape() {
    const c = this.composition && typeof this.composition === "object" ? this.composition : { layout: "single", zones: [null, null, null, null], overlay: null };
    const zones = Array.isArray(c.zones) ? c.zones.slice(0, 4) : [];
    while (zones.length < 4) zones.push(null);
    return {
      layout: ["single", "twos", "threes", "more"].includes(c.layout) ? c.layout : "single",
      zones,
      overlay: c.overlay || null
    };
  }
  /** Switch the layout template, keeping the zones already filled. */
  setLayout(layout) {
    if (!["single", "twos", "threes", "more"].includes(layout)) return;
    const current = this._compositionShape();
    if (current.layout === layout) return;
    if (!requirePermission("can_control_live", "change the output layout")) return;
    this._pushHistory();
    this.composition = { ...current, layout };
    AuditLogger.log({
      action: "LAYOUT_CHANGED",
      resource: "Live Output",
      details: `Layout template set to ${layout}.`
    });
    this.notify();
  }
  /** Fill (or clear, with null) one zone. Index 0 is the main zone. */
  setZoneItem(index, item) {
    if (!Number.isInteger(index) || index < 0 || index > 3) return;
    if (item && !requirePermission("can_control_live", "fill an output zone")) return;
    this._pushHistory();
    const next = this._compositionShape();
    next.zones[index] = item || null;
    this.composition = next;
    AuditLogger.log({
      action: item ? "LAYOUT_ZONE_SET" : "LAYOUT_ZONE_CLEARED",
      resource: "Live Output",
      details: item ? `Zone ${index + 1}: ${item.title || item.type || "Input"}` : `Zone ${index + 1} cleared.`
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
    if (item && !requirePermission("can_control_live", "overlay an input on the live screen")) return;
    this._pushHistory();
    const next = this._compositionShape();
    next.overlay = item || null;
    this.composition = next;
    AuditLogger.log({
      action: item ? "LIVE_OVERLAY_SET" : "LIVE_OVERLAY_CLEARED",
      resource: "Live Output",
      details: item ? item.title || item.type || "Input" : ""
    });
    this.notify();
  }
  /** Replace the whole composition (transform refresh path). */
  setComposition(composition) {
    if (!composition || typeof composition !== "object") return;
    this.composition = {
      layout: ["single", "twos", "threes", "more"].includes(composition.layout) ? composition.layout : "single",
      zones: Array.isArray(composition.zones) ? composition.zones.slice(0, 4) : [null, null, null, null],
      overlay: composition.overlay || null
    };
    while (this.composition.zones.length < 4) this.composition.zones.push(null);
    this.notify();
  }
};
var liveStore = new LiveStore();

export {
  AuditLogger,
  PermissionsEngine,
  requirePermission,
  sanitiseLogoDataUrl,
  ChurchLogo,
  liveStore
};

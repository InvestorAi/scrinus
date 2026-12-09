/**
 * SCRINUS — SVG sanitiser for church logo artwork (S2-1).
 *
 * A church logo SVG is stored in the church branding, synced to every
 * signed-in device of the church and drawn onto the outputs. SVG is
 * an active format — it can carry script, event handlers, external
 * references and javascript: URLs — so logo artwork is never stored
 * or applied as picked:
 *
 *   - the upload path (churchLogo.js) runs picked SVGs through
 *     sanitiseSvgText before storing them, and
 *   - the sync apply path (accounts/syncEngine.js) runs every synced
 *     logoDataUrl through sanitiseLogoDataUrl before applying it, so
 *     artwork that arrived from any client — including one that never
 *     sanitised — is cleaned on receipt.
 *
 * sanitiseSvgText is a strict allowlist REBUILD, not a blocklist
 * scrub: the document is tokenised and re-serialised from known-safe
 * elements and attributes only. Anything unrecognised — script,
 * foreignObject, animation elements, style elements, image, anchors
 * with external targets, event-handler attributes, style attributes,
 * external url(...) references — is dropped, and malformed input
 * fails closed (null). The functions are pure string work with no
 * DOM dependency, so the identical code runs in the browser, in
 * Electron and in the Node smoke suite.
 */

// The upload path caps logo files at 2 MB; synced data URLs carry
// the same artwork base64-inflated (≈ 2.8 MB worst case).
const MAX_SVG_TEXT_LENGTH = 2 * 1024 * 1024;
const MAX_LOGO_DATA_URL_LENGTH = 2800000;
const MAX_DEPTH = 200;

const ALLOWED_ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol',
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'title', 'desc',
  'lineargradient', 'radialgradient', 'stop',
  'clippath', 'mask', 'pattern', 'use'
]);

// Attribute allowlist (keys are lowercase; ATTR_CANON restores the
// canonical casing for the camelCase names SVG rendering depends on).
const ALLOWED_ATTRIBUTES = new Set([
  'id', 'class', 'transform', 'opacity', 'display', 'visibility',
  'overflow', 'color',
  'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray',
  'stroke-dashoffset', 'paint-order',
  'shape-rendering', 'text-rendering', 'color-interpolation',
  'flood-color', 'flood-opacity', 'lighting-color',
  'stop-color', 'stop-opacity',
  'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'd', 'points', 'dx', 'dy', 'rotate', 'pathlength',
  'font-family', 'font-size', 'font-weight', 'font-style',
  'font-stretch', 'letter-spacing', 'word-spacing', 'text-anchor',
  'text-decoration', 'dominant-baseline', 'alignment-baseline',
  'baseline-shift', 'textlength', 'lengthadjust',
  'viewbox', 'preserveaspectratio',
  'gradientunits', 'gradienttransform', 'spreadmethod',
  'offset', 'fx', 'fy',
  'patternunits', 'patterntransform', 'patterncontentunits',
  'clippathunits', 'maskunits', 'maskcontentunits', 'clip-rule',
  'clip-path', 'mask',
  'refx', 'refy', 'startoffset'
]);

// Element names are matched lowercase but SVG is case-sensitive:
// the gradient and clip elements only render under their canonical
// camelCase names, so those are restored on rebuild.
const ELEMENT_CANON = {
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  clippath: 'clipPath'
};

const ATTR_CANON = {
  viewbox: 'viewBox',
  preserveaspectratio: 'preserveAspectRatio',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
  spreadmethod: 'spreadMethod',
  clippathunits: 'clipPathUnits',
  maskunits: 'maskUnits',
  maskcontentunits: 'maskContentUnits',
  patternunits: 'patternUnits',
  patterntransform: 'patternTransform',
  patterncontentunits: 'patternContentUnits',
  textlength: 'textLength',
  lengthadjust: 'lengthAdjust',
  pathlength: 'pathLength',
  refx: 'refX',
  refy: 'refY',
  startoffset: 'startOffset'
};

const FRAGMENT_REF_PATTERN = /^#[A-Za-z_][\w.-]*$/;
const SCHEME_PATTERN = /(?:javascript|vbscript|data)\s*:/i;
const ENTITY_PATTERN = /&(#x[0-9a-fA-F]+|#X[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g;

/**
 * Single-pass entity decoding (numeric + the five XML names), done
 * BEFORE validation so an entity-encoded payload — java&#115;cript: —
 * is judged on what it decodes to, never on how it was spelled.
 */
function decodeEntities(value) {
  return value.replace(ENTITY_PATTERN, (whole, body) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const code = parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10FFFF) return whole;
      try { return String.fromCodePoint(code); } catch { return whole; }
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[body] || whole;
  });
}

function escapeAttr(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escapeText(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * A value carrying a reference is only safe when its single url(...)
 * points at an internal fragment (url(#id)) and no dangerous scheme
 * appears anywhere in it. Plain colours, keywords and numbers pass.
 */
function isSafeAttributeValue(value) {
  if (SCHEME_PATTERN.test(value)) return false;
  const lower = value.toLowerCase();
  const firstUrl = lower.indexOf('url(');
  if (firstUrl === -1) return true;
  if (lower.indexOf('url(', firstUrl + 4) !== -1) return false;
  return /url\(\s*(['"]?)#[A-Za-z_][\w.-]*\1\s*\)/i.test(value);
}

/**
 * Tokenise the document into open/close/self-close/text tokens.
 * Returns null on anything malformed — unquoted attribute values,
 * unterminated tags/comments/declarations, CDATA (logo artwork never
 * needs it), or a stray '<'.
 */
function tokeniseSvg(input) {
  const tokens = [];
  let i = 0;
  const n = input.length;
  while (i < n) {
    const lt = input.indexOf('<', i);
    if (lt === -1) {
      tokens.push({ type: 'text', text: input.slice(i) });
      break;
    }
    if (lt > i) tokens.push({ type: 'text', text: input.slice(i, lt) });

    if (input.startsWith('<!--', lt)) {
      const end = input.indexOf('-->', lt + 4);
      if (end === -1) return null;
      i = end + 3;
      continue;
    }
    if (input.startsWith('<![CDATA[', lt)) return null;
    if (input.startsWith('<?', lt)) {
      const end = input.indexOf('?>', lt + 2);
      if (end === -1) return null;
      i = end + 2;
      continue;
    }
    if (input.startsWith('<!', lt)) {
      // DOCTYPE / declaration: skip it (entity declarations inside a
      // subset are never honoured — the decoder above knows only
      // numeric references and the five XML names).
      const plainEnd = input.indexOf('>', lt + 2);
      if (plainEnd === -1) return null;
      const openBracket = input.indexOf('[', lt + 2);
      if (openBracket !== -1 && openBracket < plainEnd) {
        const subsetEnd = input.indexOf(']>', openBracket);
        if (subsetEnd === -1) return null;
        i = subsetEnd + 2;
      } else {
        i = plainEnd + 1;
      }
      continue;
    }
    if (input.startsWith('</', lt)) {
      const m = /^<\/([A-Za-z][A-Za-z0-9._:-]*)\s*>/.exec(input.slice(lt));
      if (!m) return null;
      tokens.push({ type: 'close', name: m[1].toLowerCase() });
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
      if (input.startsWith('/>', j)) { selfClose = true; terminated = true; j += 2; break; }
      if (input[j] === '>') { terminated = true; j += 1; break; }
      const attrMatch = /^[^\s=/>"'<]+/.exec(input.slice(j));
      if (!attrMatch) return null;
      const attrName = attrMatch[0];
      j += attrMatch[0].length;
      while (j < n && /\s/.test(input[j])) j++;
      if (input[j] !== '=') return null; // valueless attributes: fail closed
      j++;
      while (j < n && /\s/.test(input[j])) j++;
      const quote = input[j];
      if (quote !== '"' && quote !== "'") return null; // unquoted value: fail closed
      const valueEnd = input.indexOf(quote, j + 1);
      if (valueEnd === -1) return null;
      attrs.push([attrName, input.slice(j + 1, valueEnd)]);
      j = valueEnd + 1;
    }
    if (!terminated) return null;
    tokens.push({ type: selfClose ? 'selfclose' : 'open', name, attrs });
    i = j;
  }
  return tokens;
}

/**
 * Filter one element's attributes down to the allowlist. href is
 * honoured only on <use> and only as an internal fragment reference;
 * a <use> left without a reference renders nothing, so the caller
 * drops the element.
 */
function sanitiseAttributes(elementName, rawAttrs) {
  const out = [];
  const seen = new Set();
  let useHasRef = false;
  for (const [rawName, rawValue] of rawAttrs) {
    const lower = rawName.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    if (lower === 'xmlns' || lower === 'xmlns:xlink') continue; // the root re-emits its own
    const value = decodeEntities(rawValue).trim();
    if (lower === 'href' || lower === 'xlink:href') {
      if (elementName === 'use' && FRAGMENT_REF_PATTERN.test(value)) {
        out.push(['href', value]);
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
  const attrs = node.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
  if (node.children.length === 0) return `<${node.name}${attrs}/>`;
  const inner = node.children
    .map((child) => (typeof child === 'string' ? escapeText(child) : serialiseNode(child)))
    .join('');
  return `<${node.name}${attrs}>${inner}</${node.name}>`;
}

/**
 * Sanitise raw SVG markup. Returns the rebuilt, safe SVG string, or
 * null when the input is not a well-formed single-root SVG document
 * (fail closed — callers treat null as "this file cannot be used").
 */
export function sanitiseSvgText(input) {
  if (typeof input !== 'string') return null;
  if (input.length === 0 || input.length > MAX_SVG_TEXT_LENGTH) return null;
  const tokens = tokeniseSvg(input);
  if (!tokens) return null;

  // Frames: mode 'keep' (allowlisted element, children attach to its
  // node), 'drop' (element and its whole subtree are discarded), or
  // 'pass' (an <a> wrapper: the wrapper goes, its children are
  // promoted to the nearest kept ancestor).
  const rootFrame = { name: '#root', mode: 'keep', node: { name: '#root', attrs: [], children: [] } };
  const stack = [rootFrame];

  const attach = (child) => {
    for (let s = stack.length - 1; s >= 0; s--) {
      if (stack[s].mode === 'drop') return;
      if (stack[s].mode === 'keep') { stack[s].node.children.push(child); return; }
    }
  };

  for (const token of tokens) {
    if (token.type === 'text') {
      attach(decodeEntities(token.text));
      continue;
    }
    if (token.type === 'close') {
      const top = stack[stack.length - 1];
      if (!top || top.name !== token.name) return null;
      stack.pop();
      continue;
    }
    // open / selfclose
    const parentMode = stack[stack.length - 1].mode;
    let mode = 'keep';
    let node = null;
    if (parentMode === 'drop') {
      mode = 'drop';
    } else if (token.name === 'a') {
      // An anchor wrapper is never emitted, so its target can never
      // be followed — the wrapper goes and its artwork is promoted.
      mode = 'pass';
    } else if (!ALLOWED_ELEMENTS.has(token.name)) {
      mode = 'drop';
    }
    if (mode === 'keep') {
      const { attrs, useHasRef } = sanitiseAttributes(token.name, token.attrs);
      if (token.name === 'use' && !useHasRef) {
        mode = 'drop';
      } else {
        node = { name: ELEMENT_CANON[token.name] || token.name, attrs, children: [] };
        attach(node);
      }
    }
    if (token.type === 'open') {
      if (stack.length > MAX_DEPTH) return null;
      stack.push({ name: token.name, mode, node });
    }
  }
  if (stack.length !== 1) return null;

  const elementChildren = rootFrame.node.children.filter((c) => typeof c !== 'string');
  const strayText = rootFrame.node.children.some((c) => typeof c === 'string' && c.trim() !== '');
  if (strayText || elementChildren.length !== 1 || elementChildren[0].name !== 'svg') return null;

  const svg = elementChildren[0];
  svg.attrs = [['xmlns', 'http://www.w3.org/2000/svg'], ...svg.attrs];
  return serialiseNode(svg);
}

function base64ToUtf8(b64) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** Encode sanitised SVG text as the stored logo data URL. */
export function svgTextToDataUrl(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}

const LOGO_DATA_URL_PATTERN = /^data:image\/(png|jpeg|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/;

/**
 * Validate a logoDataUrl arriving from anywhere (a sync payload, an
 * older client, a hand-edited store). Returns a safe data URL — the
 * value itself for raster artwork (shape-checked only; raster
 * payloads are inert in <img>/canvas and the upload path re-encodes
 * them anyway), the re-encoded sanitised document for SVG — or ''
 * ("no logo") for anything else: external URLs, non-image data URLs,
 * oversize values, and SVGs that fail sanitisation.
 */
export function sanitiseLogoDataUrl(value) {
  if (value === '' || value === null || value === undefined) return '';
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.length > MAX_LOGO_DATA_URL_LENGTH) return '';
  const m = LOGO_DATA_URL_PATTERN.exec(trimmed);
  if (!m) return '';
  if (m[1] !== 'svg+xml') return trimmed;
  let text;
  try {
    text = base64ToUtf8(m[2]);
  } catch {
    return '';
  }
  const clean = sanitiseSvgText(text);
  if (!clean) return '';
  return svgTextToDataUrl(clean);
}

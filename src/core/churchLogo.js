/**
 * SCRINUS Church Logo — the church's own logo artwork, drawn as the
 * broadcast bug on every Program surface while the Studio's ◆ Logo
 * switch is on.
 *
 * The artwork and its placement live in the church profile
 * (appStore.church.branding: logoDataUrl + logoPos/logoX/logoY/
 * logoSize/logoPad — set in Church → Visual Identity), so this
 * module holds no second copy of the settings: it reads them live,
 * keeps a decoded Image ready for the canvas surfaces (Program
 * video bridge → output frames / NDI / recordings), and owns the
 * placement maths every surface shares. The artwork is only ever
 * scaled proportionally — never stretched, cropped or recoloured.
 *
 * Placement model (owner spec, 2026-12-09): the bug sits in any of
 * the four corners (edge inset = logoPad % of the frame) or free —
 * centred on (logoX %, logoY %) of the frame. Its base box is 17%
 * of the frame wide × 16% tall, scaled by logoSize % (100 = base).
 */

import { appStore } from '../stores/appStore.js';
import { sanitiseSvgText, svgTextToDataUrl } from './svgSanitise.js';

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_DIMENSION = 512;
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml'];
const POSITIONS = ['top-right', 'top-left', 'bottom-right', 'bottom-left', 'free'];

let cachedUrl = null;
let cachedImage = null;
let cachedReady = false;

function clamp(n, lo, hi, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, v));
}

export const ChurchLogo = {
  POSITIONS,

  /** The current logo data URL ('' when the church has set none). */
  getUrl() {
    try {
      return appStore.getState().church?.branding?.logoDataUrl || '';
    } catch (e) {
      return '';
    }
  },

  hasLogo() {
    return !!this.getUrl();
  },

  /** Placement settings with defaults applied (top-right, base size). */
  settings() {
    let b = {};
    try { b = appStore.getState().church?.branding || {}; } catch (e) {}
    return {
      url: b.logoDataUrl || '',
      pos: POSITIONS.includes(b.logoPos) ? b.logoPos : 'top-right',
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
    const boxW = (W * 0.17 * s.size) / 100;
    const boxH = (H * 0.16 * s.size) / 100;
    const scale = Math.min(boxW / naturalW, boxH / naturalH, 1);
    const w = Math.max(1, Math.round(naturalW * scale));
    const h = Math.max(1, Math.round(naturalH * scale));
    const padX = (W * s.pad) / 100;
    const padY = (H * s.pad) / 100;
    let x, y;
    if (s.pos === 'free') {
      x = (W * s.x) / 100 - w / 2;
      y = (H * s.y) / 100 - h / 2;
    } else if (s.pos === 'top-left') {
      x = padX; y = padY;
    } else if (s.pos === 'bottom-left') {
      x = padX; y = H - h - padY;
    } else if (s.pos === 'bottom-right') {
      x = W - w - padX; y = H - h - padY;
    } else {
      x = W - w - padX; y = padY;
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
    const widthPct = Math.min(60, (17 * s.size) / 100);
    const base = `position:absolute; width:${widthPct}%; height:auto;`;
    if (s.pos === 'free') {
      return `${base} left:${s.x}%; top:${s.y}%; transform:translate(-50%,-50%); right:auto; bottom:auto;`;
    }
    const v = s.pos.startsWith('bottom') ? `bottom:${s.pad}%; top:auto` : `top:${s.pad}%; bottom:auto`;
    const hz = s.pos.endsWith('left') ? `left:${s.pad}%; right:auto` : `right:${s.pad}%; left:auto`;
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
      img.onload = () => { if (cachedUrl === url) cachedReady = true; };
      img.onerror = () => { if (cachedUrl === url) { cachedImage = null; cachedReady = false; } };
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
      if (!file) return resolve({ error: 'No file was picked.' });
      if (!ACCEPTED_TYPES.includes(file.type)) {
        return resolve({ error: 'That file is not a logo image — please pick a PNG, JPG or SVG file.' });
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return resolve({ error: 'That image is too large — please pick a logo file under 2 MB.' });
      }
      if (file.type === 'image/svg+xml') {
        const reader = new FileReader();
        reader.onload = () => {
          const clean = sanitiseSvgText(String(reader.result || ''));
          if (!clean) {
            return resolve({ error: 'That SVG file could not be used — please pick another logo file.' });
          }
          resolve({ dataUrl: svgTextToDataUrl(clean) });
        };
        reader.onerror = () => resolve({ error: 'That file could not be read — please try another logo file.' });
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
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            return canvas.toDataURL('image/png');
          };
          let dataUrl = encode(MAX_DIMENSION);
          // A photo-like logo can still come out heavy at 512px;
          // step down once so the stored artwork stays modest.
          if (dataUrl.length > 450000) dataUrl = encode(320);
          URL.revokeObjectURL(objectUrl);
          resolve({ dataUrl });
        } catch (e) {
          URL.revokeObjectURL(objectUrl);
          resolve({ error: 'That image could not be processed — please try another logo file.' });
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve({ error: 'That image could not be read — please try another logo file.' });
      };
      img.src = objectUrl;
    });
  }
};

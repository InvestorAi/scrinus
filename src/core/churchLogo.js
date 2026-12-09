/**
 * SCRINUS Church Logo — the church's own logo artwork, drawn as the
 * broadcast bug (top-right corner overlay) on every Program surface
 * while the Studio's ◆ Logo switch is on.
 *
 * The artwork itself lives in the church profile
 * (appStore.church.branding.logoDataUrl — set in Church → Visual
 * Identity), so this module holds no second copy of the setting: it
 * reads the current value live, keeps a decoded Image ready for the
 * canvas surfaces (Program video bridge → output windows / NDI /
 * recordings), and owns the one proportional-fit draw every canvas
 * consumer shares. The artwork is only ever scaled proportionally —
 * never stretched, cropped or recoloured.
 */

import { appStore } from '../stores/appStore.js';

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_DIMENSION = 512;
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml'];

let cachedUrl = null;
let cachedImage = null;
let cachedReady = false;

export const ChurchLogo = {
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
   * Draw the logo bug onto a canvas context at W×H: top-right
   * corner, contain-fitted inside a broadcast-sized box (at most
   * 17% of the frame wide, 16% tall), proportional scale only,
   * never upscaled past the artwork's own size. Returns true when
   * the logo was drawn.
   */
  drawOnto(ctx, W, H) {
    const img = this.getImage();
    if (!img || !ctx || !W || !H) return false;
    const nw = img.naturalWidth || img.width;
    const nh = img.naturalHeight || img.height;
    if (!nw || !nh) return false;
    const boxW = W * 0.17;
    const boxH = H * 0.16;
    const scale = Math.min(boxW / nw, boxH / nh, 1);
    const w = Math.round(nw * scale);
    const h = Math.round(nh * scale);
    const x = Math.round(W - w - W * 0.025);
    const y = Math.round(H * 0.03);
    try {
      ctx.drawImage(img, x, y, w, h);
      return true;
    } catch (e) {
      return false;
    }
  },

  /**
   * Turn a picked file into the stored data URL. Raster artwork is
   * re-encoded as PNG at a broadcast-sane size (max 512px on the
   * long side, transparency preserved); SVG is stored as picked.
   * Resolves { dataUrl } or { error } with plain user wording.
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
        reader.onload = () => resolve({ dataUrl: String(reader.result || '') });
        reader.onerror = () => resolve({ error: 'That file could not be read — please try another logo file.' });
        reader.readAsDataURL(file);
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

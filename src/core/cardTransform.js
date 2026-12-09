/**
 * SCRINUS Card Transforms — per-input-card output rendering
 * settings (vMix-style): zoom/scale, padding, and position.
 *
 * Stored on the church profile (appStore.church.cardTransforms,
 * keyed by input card id) so they travel with the church like the
 * branding does, and read live by every surface that renders the
 * card — the Studio Program monitor, the audience Output Window,
 * the Stage Display and the Program video bridge — so what the
 * operator sets is what records and streams.
 *
 * Geometry:
 *  - Inside a zone (or full-screen), `pad` insets the content by
 *    that % of the zone and `zoom` scales it around the centre.
 *    Artwork is never distorted — content keeps its own fit rules
 *    inside the transformed box.
 *  - As a floating overlay on the live input, the box width is
 *    40% of the frame at zoom 100 (scaled by zoom), placed by the
 *    position preset (corners inset by `pad` % of the frame,
 *    centre, or a free centre point at x/y % of the frame).
 */

import { appStore } from '../stores/appStore.js';

export const TRANSFORM_POSITIONS = ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'free'];
export const DEFAULT_TRANSFORM = Object.freeze({ zoom: 100, pad: 0, pos: 'center', x: 50, y: 50 });

function clamp(n, lo, hi, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, v));
}

export function normalizeTransform(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  return {
    zoom: clamp(t.zoom, 30, 200, 100),
    pad: clamp(t.pad, 0, 40, 0),
    pos: TRANSFORM_POSITIONS.includes(t.pos) ? t.pos : 'center',
    x: clamp(t.x, 0, 100, 50),
    y: clamp(t.y, 0, 100, 50)
  };
}

export function isDefaultTransform(t) {
  const n = normalizeTransform(t);
  return n.zoom === 100 && n.pad === 0 && n.pos === 'center';
}

export const CardTransform = {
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
    const map = { ...(church.cardTransforms || {}) };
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
    if (isDefaultTransform(n)) return '';
    return `position:absolute; inset:${n.pad}%; transform:scale(${n.zoom / 100}); transform-origin:center center;`;
  },

  /**
   * Inline CSS for a floating overlay box over the live frame.
   * Mirrored by the output documents' own renderer (they are
   * standalone documents and cannot import this module).
   */
  overlayBoxCss(t) {
    const n = normalizeTransform(t);
    const widthPct = Math.min(95, (40 * n.zoom) / 100);
    const base = `position:absolute; width:${widthPct}%;`;
    if (n.pos === 'free') return `${base} left:${n.x}%; top:${n.y}%; transform:translate(-50%,-50%);`;
    if (n.pos === 'top-left') return `${base} left:${n.pad}%; top:${n.pad}%;`;
    if (n.pos === 'top-right') return `${base} right:${n.pad}%; top:${n.pad}%;`;
    if (n.pos === 'bottom-left') return `${base} left:${n.pad}%; bottom:${n.pad}%;`;
    if (n.pos === 'bottom-right') return `${base} right:${n.pad}%; bottom:${n.pad}%;`;
    return `${base} left:50%; top:50%; transform:translate(-50%,-50%);`;
  }
};

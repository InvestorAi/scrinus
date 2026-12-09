/**
 * SCRINUS Program Video Bridge (main window side)
 *
 * The audience Output Window and the Stage Display are separate
 * documents that feed on liveStore state over the display bus — and
 * liveStore carries slides only. A camera or media input on Program
 * therefore reached them as "standby" (2026-12-06 owner live test:
 * the staging never transmitted what was on the live screen to the
 * TV). MediaStreams cannot cross windows, so this bridge carries the
 * Program PICTURE instead:
 *
 *  - It watches the Studio Program surface (#live-monitor-canvas) —
 *    the one true composition the operator sees — and classifies its
 *    main raster: local camera/media (paintable) vs remote feed
 *    (phone-companion MJPEG / remote media URL, display-only).
 *  - Paintable compositions are drawn to a 1280x720 canvas (element
 *    rects + object-fit mirrored, PiP included) and pumped to the
 *    registered output windows as ImageBitmap frames over
 *    window.postMessage (transfer where the shell supports it, clone
 *    fallback). Frame rate and resolution adapt down when the host
 *    machine is slow — church laptops are modest.
 *  - Remote feeds are announced over the display bus as a
 *    PROGRAM_SOURCE descriptor; the output windows render their own
 *    <img>/<video> for the same URL, exactly like the Studio monitor
 *    does (no pixel access needed, so no CORS taint).
 *
 * Slides never travel this path — the output documents render them
 * from liveStore at full fidelity, as before.
 */

import { liveStore } from '../stores/liveStore.js';
import { ChurchLogo } from './churchLogo.js';

const BUS_NAME = 'scrinus_display_bus';
const FRAME_MSG = 'SCRINUS_PROGRAM_FRAME';
const FPS_STEPS = [30, 24, 20, 15, 12];
const BASE_W = 1280;

const targets = new Map(); // role -> { win, cloneMode }
const unpaintable = new WeakSet();
const fitCache = new WeakMap();

let bus = null;
let started = false;
let timer = null;
let descriptor = null;
let descriptorKey = '__init__';
let inFlight = false;
let fpsIdx = 0;
let lowRes = false;
let emaMs = 0;
let evalCycles = 0;
let goodEvals = 0;
let pumpCanvas = null;
let pumpCtx = null;

const stats = {
  framesSent: 0,
  fps: FPS_STEPS[0],
  emaMs: 0,
  width: BASE_W,
  height: 720,
  mode: 'idle',
  transferFallback: false
};

let adoptionHandler = null;

/**
 * Register the app-side handler that re-adopts an EXISTING output
 * window (stage/main) when an output document reports a live frames
 * source but this bridge holds no live window for its role — the
 * orphan case: the app window reloaded while the output stayed open,
 * so the output follows the bus but receives no pumped frames.
 * OutputsView installs this; the bridge never opens windows itself.
 */
function setOutputAdoptionHandler(fn) {
  adoptionHandler = typeof fn === 'function' ? fn : null;
}

function ensureBus() {
  if (bus || typeof BroadcastChannel === 'undefined') return bus;
  try {
    bus = new BroadcastChannel(BUS_NAME);
    bus.onmessage = (e) => {
      if (e.data && e.data.type === 'PROGRAM_SOURCE_REQUEST') {
        broadcastSource();
        const role = e.data.payload && e.data.payload.role;
        if ((role === 'stage' || role === 'main') && adoptionHandler) {
          const t = targets.get(role);
          if (!t || !t.win || t.win.closed) {
            try { adoptionHandler(role); } catch (err) { /* adoption is best-effort */ }
          }
        }
      }
    };
  } catch (e) { /* display bus unavailable — bridge stays inert */ }
  return bus;
}

function broadcastSource() {
  if (!ensureBus()) return;
  try { bus.postMessage({ type: 'PROGRAM_SOURCE', payload: descriptor }); } catch (e) {}
}

function isLocalUrl(u) {
  if (!u) return false;
  if (u.startsWith('blob:') || u.startsWith('data:')) return true;
  try { return new URL(u, location.href).origin === location.origin; } catch (e) { return false; }
}

/** Visible = no display:none / visibility:hidden / opacity:0 on the
 *  element or any ancestor up to (and including) the Program surface. */
function isShown(el, stopAt) {
  let n = el;
  while (n) {
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    if (n === stopAt) break;
    n = n.parentElement;
  }
  return true;
}

/**
 * Classify a raster element: 'frames' when the bridge may read its
 * pixels (getUserMedia streams, blob/same-origin media), 'url' when it
 * is a remote feed that output windows must render for themselves.
 */
function classify(el) {
  const tag = el.tagName;
  if (tag === 'CANVAS') return { mode: 'frames' };
  if (tag === 'VIDEO') {
    if (el.srcObject) return { mode: 'frames' };
    const u = el.currentSrc || el.src || '';
    if (!u || isLocalUrl(u)) return { mode: 'frames' };
    return { mode: 'url', media: 'video', url: u };
  }
  if (tag === 'IMG') {
    const u = el.currentSrc || el.src || '';
    if (!u) return null;
    // The phone-companion feed is an MJPEG stream served by the
    // accounts server (cross-origin): display-only, never painted.
    if (el.closest('.vmix-cam-screen-view')) return { mode: 'url', media: 'img', url: u };
    if (isLocalUrl(u)) return { mode: 'frames' };
    return { mode: 'url', media: 'img', url: u };
  }
  return null;
}

function discover() {
  const surface = document.querySelector('#live-monitor-canvas');
  const content = document.querySelector('#live-monitor-content');
  if (!surface || !content) return { descriptor: null, paint: [], surface: null };
  const rasterIn = (root) => Array.from(root.querySelectorAll('video, img, canvas'))
    .filter((el) => isShown(el, surface));
  const allContentEls = rasterIn(content);
  // Composition overlay rasters (the input layered over the live
  // input) are painted on top of the main composition but are never
  // the main source themselves.
  const overlayEls = allContentEls.filter((el) => el.closest('[data-live-overlay]'));
  const mainEls = allContentEls.filter((el) => !el.closest('[data-live-overlay]'));
  const pipRoot = surface.querySelector('#vpip-content');
  const pipEls = pipRoot ? rasterIn(pipRoot) : [];
  let main = mainEls[0] || null;
  let cls = main ? classify(main) : null;
  // Multi-zone layouts: a remote (URL-kind) feed cannot be the
  // frame source for the whole composition — prefer any paintable
  // raster as the frame source; with none, there is no frame feed
  // and the output documents render the zones themselves.
  let layoutActive = false;
  try {
    const c = liveStore.getState().composition;
    layoutActive = !!(c && c.layout && c.layout !== 'single');
  } catch (e) {}
  if (layoutActive && main && cls && cls.mode === 'url') {
    const alt = mainEls.find((el) => { const c2 = classify(el); return c2 && c2.mode === 'frames'; });
    if (alt) { main = alt; cls = classify(main); }
    else return { descriptor: null, paint: [], surface };
  }
  if (!main) return { descriptor: null, paint: [], surface };
  if (!cls) return { descriptor: null, paint: [], surface };
  if (cls.mode === 'url') {
    return { descriptor: { kind: 'url', media: cls.media, url: cls.url }, paint: [], surface };
  }
  const paint = [];
  for (const el of [...mainEls, ...pipEls, ...overlayEls]) {
    if (unpaintable.has(el)) continue;
    const c = classify(el);
    if (c && c.mode === 'frames') paint.push(el);
  }
  let filter = '';
  try {
    const f = getComputedStyle(surface).filter;
    if (f && f !== 'none') filter = f;
  } catch (e) {}
  return { descriptor: { kind: 'frames', filter }, paint, surface };
}

function fittedDraw(ctx, el, dx, dy, dw, dh) {
  let sw = 0, sh = 0;
  if (el.tagName === 'VIDEO') {
    if (el.readyState < 2) return false;
    sw = el.videoWidth; sh = el.videoHeight;
  } else if (el.tagName === 'IMG') {
    if (!el.complete) return false;
    sw = el.naturalWidth; sh = el.naturalHeight;
  } else if (el.tagName === 'CANVAS') {
    sw = el.width; sh = el.height;
  }
  if (!sw || !sh) return false;
  let fit = fitCache.get(el);
  if (!fit) {
    try { fit = getComputedStyle(el).objectFit || 'fill'; } catch (e) { fit = 'fill'; }
    fitCache.set(el, fit);
  }
  if (fit === 'cover' || fit === 'contain') {
    const scale = fit === 'cover' ? Math.max(dw / sw, dh / sh) : Math.min(dw / sw, dh / sh);
    const cw = dw / scale, ch = dh / scale;
    ctx.drawImage(el, (sw - cw) / 2, (sh - ch) / 2, cw, ch, dx, dy, dw, dh);
  } else {
    ctx.drawImage(el, 0, 0, sw, sh, dx, dy, dw, dh);
  }
  return true;
}

/**
 * Paint a discovered composition (main raster + PiP, element rects
 * and object-fit mirrored from the Program surface) onto any canvas
 * context at W×H. Shared by the output-window pump below and by
 * paintProgramTo (the NDI Program send and any other consumer that
 * needs the composited Program picture). Returns true when at least
 * one element actually painted.
 */
function paintComposition(ctx, W, H, found) {
  const surface = found.surface;
  if (!surface) return false;
  const sRect = surface.getBoundingClientRect();
  if (sRect.width < 10 || sRect.height < 10) return false;
  const dest = (el) => {
    const r = el.getBoundingClientRect();
    return {
      x: ((r.left - sRect.left) / sRect.width) * W,
      y: ((r.top - sRect.top) / sRect.height) * H,
      w: (r.width / sRect.width) * W,
      h: (r.height / sRect.height) * H,
      ok: r.width >= 2 && r.height >= 2
    };
  };
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  let painted = false;
  const paintOne = (el) => {
    if (!el.isConnected || unpaintable.has(el)) return false;
    const d = dest(el);
    if (!d.ok) return false;
    return fittedDraw(ctx, el, d.x, d.y, d.w, d.h);
  };
  for (const el of found.paint) {
    try {
      if (paintOne(el)) painted = true;
    } catch (err) {
      // A raster that taints despite classification (defensive): never
      // let it poison the canvas again; reset and repaint the
      // elements that came before it.
      unpaintable.add(el);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      painted = false;
      for (const prev of found.paint) {
        if (prev === el) break;
        try { if (paintOne(prev)) painted = true; } catch (e2) {}
      }
    }
  }
  // Church logo bug (◆ Logo switch): painted onto the composition
  // itself — it is an overlay, not a Program raster, so discover()
  // never classifies it; drawing it here is what carries it into
  // the pumped output frames, recordings of the video composition
  // and the NDI Program send. Hidden under Blackout / Clear like
  // every other Program overlay.
  if (painted) {
    try {
      const st = liveStore.getState();
      if (st.isLogo && !st.isBlackout && !st.isClear) ChurchLogo.drawOnto(ctx, W, H);
    } catch (e) { /* the bug must never break the composition */ }
  }
  return painted;
}

async function paintAndSend(found) {
  const surface = found.surface;
  if (!surface) return;
  const sRect = surface.getBoundingClientRect();
  if (sRect.width < 10 || sRect.height < 10) return;
  const W = Math.round(BASE_W * (lowRes ? 0.75 : 1));
  const H = Math.max(360, Math.round(W * (sRect.height / sRect.width)));
  if (!pumpCanvas) {
    pumpCanvas = document.createElement('canvas');
    pumpCtx = pumpCanvas.getContext('2d');
  }
  if (pumpCanvas.width !== W || pumpCanvas.height !== H) {
    pumpCanvas.width = W;
    pumpCanvas.height = H;
  }
  const painted = paintComposition(pumpCtx, W, H, found);
  if (!painted) return;
  stats.width = W;
  stats.height = H;
  for (const t of targets.values()) {
    if (!t.win || t.win.closed) continue;
    let bmp = null;
    try { bmp = await createImageBitmap(pumpCanvas); } catch (e) { continue; }
    try {
      if (t.cloneMode) {
        t.win.postMessage({ type: FRAME_MSG, v: 1, bitmap: bmp }, '*');
      } else {
        t.win.postMessage({ type: FRAME_MSG, v: 1, bitmap: bmp }, '*', [bmp]);
        bmp = null; // ownership transferred
      }
      stats.framesSent++;
    } catch (e) {
      // Transfer unsupported in this shell — fall back to a cloned
      // bitmap for this window from now on.
      try {
        const bmp2 = await createImageBitmap(pumpCanvas);
        t.win.postMessage({ type: FRAME_MSG, v: 1, bitmap: bmp2 }, '*');
        t.cloneMode = true;
        stats.transferFallback = true;
        stats.framesSent++;
      } catch (e2) { /* window went away */ }
      if (bmp) { try { bmp.close(); } catch (e3) {} }
    }
  }
}

function adapt(dt, hasVideo) {
  if (!hasVideo) return;
  emaMs = emaMs ? emaMs * 0.9 + dt * 0.1 : dt;
  stats.emaMs = Math.round(emaMs);
  if (++evalCycles < 90) return;
  evalCycles = 0;
  if (emaMs > 26) {
    if (fpsIdx < FPS_STEPS.length - 1) fpsIdx++;
    else if (!lowRes) lowRes = true;
    goodEvals = 0;
  } else if (emaMs < 10) {
    if (++goodEvals >= 3 && fpsIdx > 0) { fpsIdx--; goodEvals = 0; }
  } else {
    goodEvals = 0;
  }
}

async function cycle() {
  for (const [role, t] of targets) {
    if (!t.win || t.win.closed) targets.delete(role);
  }
  const found = discover();
  const key = JSON.stringify(found.descriptor);
  if (key !== descriptorKey) {
    descriptorKey = key;
    descriptor = found.descriptor;
    broadcastSource();
  }
  let frozen = false;
  try { frozen = !!liveStore.getState().isFrozen; } catch (e) {}
  let delay = 300;
  if (descriptor && descriptor.kind === 'frames') {
    const hasVideo = found.paint.some((el) => el.tagName === 'VIDEO');
    stats.mode = 'frames';
    stats.fps = hasVideo ? FPS_STEPS[fpsIdx] : 4;
    if (targets.size > 0 && !frozen && !inFlight && found.paint.length) {
      delay = Math.round(1000 / stats.fps);
      inFlight = true;
      const t0 = performance.now();
      try { await paintAndSend(found); } catch (e) { /* loop must survive */ }
      adapt(performance.now() - t0, hasVideo);
      inFlight = false;
    }
  } else {
    stats.mode = descriptor ? descriptor.kind : 'idle';
  }
  timer = setTimeout(cycle, delay);
}

function start() {
  if (started) return;
  started = true;
  ensureBus();
  try { window.__scrinusProgramVideoStats = stats; } catch (e) {}
  cycle();
}

function registerOutputWindow(win, role) {
  if (!win) return;
  start();
  targets.set(role, { win, cloneMode: false });
  // Re-announce the current source so a freshly opened window syncs
  // immediately instead of waiting for the next Program change.
  broadcastSource();
}

function unregisterOutputWindow(role) {
  targets.delete(role);
}

/** The current Program source descriptor ({ kind: 'frames' } |
 *  { kind: 'url', media, url } | null), as last broadcast. */
function getDescriptor() {
  return descriptor;
}

/**
 * Paint the current composited Program picture (the frames-kind
 * composition: local camera/media rasters + PiP, exactly what the
 * output windows receive) onto a caller-provided canvas context at
 * width×height. Returns true when a composition was painted.
 * URL-kind sources (phone/remote feeds) are display-only — their
 * pixels are not readable here — so this returns false for them and
 * the caller decides honestly what to do (the NDI send pump counts
 * and reports those frames instead of faking them).
 */
function paintProgramTo(ctx, width, height) {
  if (!ctx || !width || !height) return false;
  const found = discover();
  if (!found.descriptor || found.descriptor.kind !== 'frames' || !found.paint.length) return false;
  let frozen = false;
  try { frozen = !!liveStore.getState().isFrozen; } catch (e) {}
  if (frozen) return false;
  return paintComposition(ctx, width, height, found);
}

export const ProgramVideoBridge = {
  start,
  registerOutputWindow,
  unregisterOutputWindow,
  setOutputAdoptionHandler,
  getDescriptor,
  paintProgramTo,
  stats
};

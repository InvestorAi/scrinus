/**
 * SCRINUS NDI Receiver (renderer side) — desktop app only.
 *
 * The desktop shell receives an NDI network source in its main
 * process and forwards the picture as JPEG frames over the bridge
 * (DesktopBridge.onNdiFrame). This module owns those frames per
 * Studio input: the newest decoded bitmap is kept per input and
 * painted onto every <canvas data-ndi-input="…"> the Studio has
 * rendered for it (input card thumbnail, Preview/Program monitors,
 * PiP). Because the monitors hold a real <canvas>, the Program
 * video bridge classifies it as a paintable local raster — NDI
 * inputs reach the output windows and the Full Program recorder
 * exactly like a USB camera does.
 *
 * On the web there is no shell and no frames ever arrive; the
 * module stays inert and the Studio never offers NDI inputs there.
 *
 * Frame discipline mirrors the phone feed's honesty rules: frames
 * are latest-wins (a slow paint never queues stale pictures), old
 * bitmaps are closed the moment they are replaced, and canvases
 * that leave the document are pruned on the next paint tick.
 */

import { DesktopBridge } from './desktopBridge.js';

const MAX_PAINT_WIDTH = 1280;

export class NdiReceiver {
  static _feeds = new Map(); // inputId -> { bitmap, frames, canvases:Set }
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
      this._feeds.set(inputId, { bitmap: null, frames: 0, canvases: new Set() });
    }
    this._ensurePaintLoop();
  }

  /** Forget an input entirely (its card was deleted). */
  static detach(inputId) {
    const feed = this._feeds.get(inputId);
    if (!feed) return;
    if (feed.bitmap) { try { feed.bitmap.close(); } catch (e) { /* already closed */ } }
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
    root.querySelectorAll('canvas[data-ndi-input]').forEach((canvas) => {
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
      bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    } catch (e) {
      return; // an undecodable frame is dropped, never queued
    }
    const current = this._feeds.get(inputId);
    if (!current) { try { bitmap.close(); } catch (e) { /* gone */ } return; }
    if (current.bitmap) { try { current.bitmap.close(); } catch (e) { /* replaced */ } }
    current.bitmap = bitmap;
    current.frames++;
  }

  static _ensurePaintLoop() {
    if (this._paintTimer) return;
    this._paintTimer = setInterval(() => this._paintAll(), 33);
    if (this._paintTimer && typeof this._paintTimer.unref === 'function') this._paintTimer.unref();
  }

  static _paintAll() {
    for (const feed of this._feeds.values()) {
      if (!feed.bitmap) continue;
      for (const canvas of [...feed.canvases]) {
        if (!canvas.isConnected) { feed.canvases.delete(canvas); continue; }
        const bmp = feed.bitmap;
        const scale = Math.min(1, MAX_PAINT_WIDTH / bmp.width);
        const w = Math.max(2, Math.round(bmp.width * scale));
        const h = Math.max(2, Math.round(bmp.height * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) { try { ctx.drawImage(bmp, 0, 0, w, h); } catch (e) { /* bitmap raced closed */ } }
      }
    }
  }
}

/**
 * SCRINUS NDI Program Send Pump (renderer side) — desktop app only.
 *
 * While NDI sending is on, this pump paints the composited Program
 * picture (ProgramVideoBridge.paintProgramTo — the same composition
 * the output windows receive) onto an offscreen 1280×720 canvas,
 * encodes it as JPEG and hands the bytes to the desktop shell,
 * whose main process publishes them as the "Scrinus Program" NDI
 * source on the local network for OBS / vMix / other machines.
 *
 * Honest limits, kept visible in the stats the Studio reads:
 *  - URL-kind Program sources (the phone companion feed and other
 *    remote feeds) are display-only — their pixels cannot be read
 *    by this page — so those frames are SKIPPED and counted
 *    (stats.skipped), never faked or replaced with a stale frame.
 *  - The cadence is a steady ~15fps with a single frame in flight:
 *    a slow encode drops the next tick instead of queueing.
 *  - Frozen Program paints nothing (the bridge refuses), which the
 *    network sees as a held last frame — the same thing the
 *    congregation sees.
 */

import { DesktopBridge } from './desktopBridge.js';
import { ProgramVideoBridge } from './programVideoBridge.js';

export const NDI_SEND_WIDTH = 1280;
export const NDI_SEND_HEIGHT = 720;
const TICK_MS = 66; // ~15fps

export class NdiSendPump {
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
        this._canvas = document.createElement('canvas');
        this._canvas.width = NDI_SEND_WIDTH;
        this._canvas.height = NDI_SEND_HEIGHT;
        this._ctx = this._canvas.getContext('2d');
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
    if (!d) return 'Nothing is on Program right now.';
    if (d.kind === 'url') return 'Program is a remote feed (phone or network) — its picture cannot be sent out from here.';
    return '';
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
    }, 'image/jpeg', 0.82);
  }
}

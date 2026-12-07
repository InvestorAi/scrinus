/**
 * SCRINUS Desktop — NDI service (main process).
 *
 * Owns the NDI runtime binding for the shell: source discovery, one
 * receiver per Studio NDI input (its capture loop turns frames into
 * JPEGs for the renderer at a capped rate, latest-wins), and the
 * single "Scrinus Program" sender the renderer feeds Program frames
 * into. Everything degrades to the binding's honest status when the
 * NDI runtime is not on the machine.
 *
 * The JPEG encoder is injected by the shell (Electron's nativeImage
 * in production) so this service stays testable in plain Node.
 */

const { FOURCC_BGRX } = require('./libndi');

const RECEIVE_MAX_FPS = 30;
const RECEIVE_MIN_INTERVAL_MS = Math.floor(1000 / RECEIVE_MAX_FPS);
const DISCOVERY_FIRST_WAIT_MS = 1200;

class NdiService {
  /**
   * @param {object} opts
   * @param {object} opts.binding — loadNdi() result
   * @param {(bgra: Buffer, width: number, height: number, stride: number) => Buffer | null} opts.encodeJpeg
   */
  constructor({ binding, encodeJpeg }) {
    this.binding = binding || { available: false, reason: 'runtime-missing', version: null };
    this.encodeJpeg = typeof encodeJpeg === 'function' ? encodeJpeg : () => null;
    this.receivers = new Map(); // key -> { receiver, timer, stopped, lastSentAt, onFrame, onError }
    this.sender = null;
    this.senderName = null;
    this._discoveredOnce = false;
  }

  status() {
    return {
      available: !!this.binding.available,
      reason: this.binding.reason || 'error',
      version: this.binding.version || null
    };
  }

  listSources() {
    if (!this.binding.available) return [];
    const wait = this._discoveredOnce ? 0 : DISCOVERY_FIRST_WAIT_MS;
    this._discoveredOnce = true;
    try {
      return this.binding.findSources(wait) || [];
    } catch (e) {
      return [];
    }
  }

  /**
   * Start receiving the named source under `key` (the Studio input
   * id). onFrame({ key, jpeg, width, height }) fires at most
   * RECEIVE_MAX_FPS; onError(reason) fires once if the receiver
   * dies. Resolves true when the receiver was created.
   */
  startReceiver(key, sourceName, onFrame, onError) {
    if (!this.binding.available || !key || !sourceName) return false;
    this.stopReceiver(key);
    const sources = this.binding.findSources(0) || [];
    const known = sources.find((s) => s.name === sourceName);
    const receiver = this.binding.createReceiver(known || { name: sourceName, url: '' });
    if (!receiver) return false;
    const entry = {
      receiver,
      timer: null,
      stopped: false,
      lastSentAt: 0,
      onFrame: typeof onFrame === 'function' ? onFrame : () => {},
      onError: typeof onError === 'function' ? onError : () => {}
    };
    this.receivers.set(key, entry);
    const pump = () => {
      if (entry.stopped) return;
      let frame = null;
      try {
        frame = receiver.capture(30);
      } catch (e) {
        frame = { kind: 'error' };
      }
      if (entry.stopped) return;
      if (frame && frame.kind === 'error') {
        this.stopReceiver(key);
        entry.onError('receiver-error');
        return;
      }
      if (frame && frame.kind === 'video') {
        const now = Date.now();
        if (now - entry.lastSentAt >= RECEIVE_MIN_INTERVAL_MS) {
          entry.lastSentAt = now;
          try {
            const data = frame.fourCC === FOURCC_BGRX ? withOpaqueAlpha(frame.data, frame.stride, frame.height) : frame.data;
            const jpeg = this.encodeJpeg(data, frame.width, frame.height, frame.stride);
            if (jpeg) entry.onFrame({ key, jpeg, width: frame.width, height: frame.height });
          } catch (e) {
            /* an unencodable frame is dropped, never queued */
          }
        }
      }
      entry.timer = setTimeout(pump, frame && frame.kind === 'video' ? 0 : 5);
      if (entry.timer && typeof entry.timer.unref === 'function') entry.timer.unref();
    };
    entry.timer = setTimeout(pump, 0);
    return true;
  }

  stopReceiver(key) {
    const entry = this.receivers.get(key);
    if (!entry) return false;
    entry.stopped = true;
    if (entry.timer) clearTimeout(entry.timer);
    this.receivers.delete(key);
    try { entry.receiver.destroy(); } catch (e) { /* already gone */ }
    return true;
  }

  /** Turn the Program sender on/off. Returns the resulting state. */
  setSendEnabled(enabled, name = 'Scrinus Program') {
    if (!enabled) {
      if (this.sender) {
        try { this.sender.destroy(); } catch (e) { /* already gone */ }
        this.sender = null;
        this.senderName = null;
      }
      return false;
    }
    if (!this.binding.available) return false;
    if (!this.sender) {
      this.sender = this.binding.createSender(name);
      if (!this.sender) return false;
      this.senderName = name;
    }
    return true;
  }

  sendFrame({ data, width, height, stride }) {
    if (!this.sender) return false;
    try {
      return this.sender.sendVideo({ data, width, height, stride: stride || width * 4, fpsN: 30, fpsD: 1 });
    } catch (e) {
      return false;
    }
  }

  shutdown() {
    for (const key of [...this.receivers.keys()]) this.stopReceiver(key);
    this.setSendEnabled(false);
    if (this.binding && typeof this.binding.shutdown === 'function') {
      try { this.binding.shutdown(); } catch (e) { /* already gone */ }
    }
  }
}

/** BGRX frames carry an undefined 4th byte; the JPEG encoder's
 *  bitmap format wants a real alpha — force it opaque in place. */
function withOpaqueAlpha(data, stride, height) {
  const width = Math.floor(stride / 4);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      data[row + x * 4 + 3] = 255;
    }
  }
  return data;
}

module.exports = { NdiService, withOpaqueAlpha };

/**
 * SCRINUS Studio Camera Manager
 * Real device cameras for the Church Studio, plus per-camera ISO recording
 * (the MultiCorder). Streams come from getUserMedia — the same capture
 * plumbing the meeting pages use — and are keyed by Studio input id.
 *
 * Before this existed, Studio "camera" inputs were icon placeholders with
 * invented labels ("Sanctuary Cam 1 · 1080p60 NDI") and no video behind
 * them (audit §4.2, 2026-12-04). A camera input now exists only while a
 * real device stream backs it, its label comes from the device itself,
 * and its format line comes from the track's real settings.
 */

export class CameraManager {
  static streams = new Map(); // inputId -> MediaStream
  static recorders = new Map(); // inputId -> { recorder, chunks, label }

  static available() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  static async listDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  }

  static async start(inputId, deviceId = null) {
    this.stop(inputId);
    const constraints = {
      video: deviceId ? { deviceId: { exact: deviceId } } : true,
      audio: false
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.streams.set(inputId, stream);
    return stream;
  }

  static get(inputId) {
    return this.streams.get(inputId) || null;
  }

  static has(inputId) {
    return this.streams.has(inputId);
  }

  static activeIds() {
    return [...this.streams.keys()];
  }

  /** The device's own name for its video track ('' until permission granted). */
  static deviceLabel(inputId) {
    const track = this.streams.get(inputId)?.getVideoTracks?.()[0];
    return track?.label || '';
  }

  /** Real format from the live track — e.g. "1280×720 · 30fps". Never invented. */
  static settingsLabel(inputId) {
    const track = this.streams.get(inputId)?.getVideoTracks?.()[0];
    if (!track || !track.getSettings) return '';
    const s = track.getSettings();
    const parts = [];
    if (s.width && s.height) parts.push(`${s.width}×${s.height}`);
    if (s.frameRate) parts.push(`${Math.round(s.frameRate)}fps`);
    return parts.join(' · ');
  }

  static stop(inputId) {
    this.stopRecording(inputId, false);
    const stream = this.streams.get(inputId);
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      this.streams.delete(inputId);
    }
  }

  /**
   * Attach streams to every rendered camera <video> under root. The Studio
   * re-renders its grid and monitors as innerHTML, which recreates the
   * elements — this rebinds the live streams onto the fresh elements.
   */
  static bind(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('video[data-camera-input]').forEach((video) => {
      const stream = this.streams.get(video.dataset.cameraInput);
      if (stream && video.srcObject !== stream) {
        video.srcObject = stream;
        video.play().catch(() => { /* autoplay policies — a user gesture follows */ });
      }
    });
  }

  // ---- MultiCorder: one ISO recording per live camera -------------------

  static startRecording(inputId, label) {
    const stream = this.streams.get(inputId);
    if (!stream || typeof MediaRecorder === 'undefined') return false;
    if (this.recorders.has(inputId)) return true;
    let recorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch (e) {
      return false;
    }
    const entry = { recorder, chunks: [], label: label || inputId };
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) entry.chunks.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(entry.chunks, { type: recorder.mimeType || 'video/webm' });
      const ext = (recorder.mimeType || '').includes('mp4') ? 'mp4' : 'webm';
      const safeLabel = String(entry.label).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'camera';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `scrinus-multicorder-${safeLabel}-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    this.recorders.set(inputId, entry);
    recorder.start(1000);
    return true;
  }

  /** Returns how many recordings were actually running. */
  static stopAllRecordings() {
    const count = this.recorders.size;
    for (const inputId of [...this.recorders.keys()]) {
      this.stopRecording(inputId, true);
    }
    return count;
  }

  static stopRecording(inputId, download = true) {
    const entry = this.recorders.get(inputId);
    if (!entry) return;
    this.recorders.delete(inputId);
    try {
      if (!download) entry.recorder.onstop = null;
      if (entry.recorder.state !== 'inactive') entry.recorder.stop();
    } catch (e) { /* recorder already gone */ }
  }

  static isRecording() {
    return this.recorders.size > 0;
  }
}

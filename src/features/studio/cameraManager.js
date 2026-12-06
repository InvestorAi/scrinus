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

/** Segment rollover for ISO recordings — the same endurance rule as
 *  the Program recorder: no camera buffers a whole service in
 *  memory. Every SEGMENT_MS (30 min), or sooner past
 *  SEGMENT_MAX_BYTES, the finished segment downloads as its own
 *  file (…-part01, …-part02, …) and a fresh recorder continues on
 *  the same stream. */
export const MULTICORDER_SEGMENT_MS = 30 * 60 * 1000;
export const MULTICORDER_SEGMENT_MAX_BYTES = 512 * 1024 * 1024;

export class CameraManager {
  static streams = new Map(); // inputId -> MediaStream
  static recorders = new Map(); // inputId -> { recorder, chunks, label, segmentIndex, bytes, timer, rollingOver, stopRequested, downloadWanted, stamp }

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
    const entry = {
      recorder, chunks: [], label: label || inputId,
      segmentIndex: 0, bytes: 0, timer: null,
      rollingOver: false, stopRequested: false, downloadWanted: true,
      stamp: new Date().toISOString().replace(/[:.]/g, '-')
    };
    this.recorders.set(inputId, entry);
    this._wireRecorder(inputId, entry);
    recorder.start(1000);
    this._armEntryTimer(inputId, entry);
    return true;
  }

  /** Chunk + final-stop wiring for one entry's current recorder.
   *  The final-stop handler delivers the current segment — numbered
   *  when earlier segments already went out, the original single
   *  file name otherwise. */
  static _wireRecorder(inputId, entry) {
    const rec = entry.recorder;
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        entry.chunks.push(e.data);
        entry.bytes += e.data.size;
        if (entry.bytes >= MULTICORDER_SEGMENT_MAX_BYTES) this._rolloverRecording(inputId);
      }
    };
    rec.onstop = () => {
      if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
      if (entry.stopRequested && !entry.downloadWanted) return;
      if (!entry.chunks.length) return;
      const type = rec.mimeType || 'video/webm';
      this._downloadChunks(entry, entry.chunks, type, entry.segmentIndex > 0 ? entry.segmentIndex + 1 : 0);
      entry.chunks = [];
    };
  }

  static _armEntryTimer(inputId, entry) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this._rolloverRecording(inputId), MULTICORDER_SEGMENT_MS);
  }

  /** Deliver chunks as one ISO file — …-partNN for a segment of a
   *  longer recording (partNumber 0 = the original single-file
   *  name). */
  static _downloadChunks(entry, chunks, type, partNumber) {
    if (!chunks.length) return;
    const blob = new Blob(chunks, { type });
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const safeLabel = String(entry.label).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'camera';
    const part = partNumber ? `-part${String(partNumber).padStart(2, '0')}` : '';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scrinus-multicorder-${safeLabel}-${entry.stamp}${part}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /**
   * Roll one camera's ISO recording into its next segment: the
   * finished segment downloads and a fresh recorder continues on
   * the same stream. If the operator's stop (or the input's
   * deletion) races the rollover, the stop owns the segment — it is
   * delivered as the final file (or discarded, for a deletion) and
   * no new recorder is started.
   */
  static _rolloverRecording(inputId) {
    const entry = this.recorders.get(inputId);
    if (!entry || entry.rollingOver || entry.stopRequested) return;
    const rec = entry.recorder;
    if (!rec || rec.state === 'inactive') return;
    entry.rollingOver = true;
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    rec.onstop = () => {
      entry.rollingOver = false;
      const segmentChunks = entry.chunks;
      const segmentType = rec.mimeType || 'video/webm';
      entry.chunks = [];
      entry.bytes = 0;
      if (entry.stopRequested) {
        if (entry.downloadWanted) {
          this._downloadChunks(entry, segmentChunks, segmentType, entry.segmentIndex > 0 ? entry.segmentIndex + 1 : 0);
        }
        return;
      }
      entry.segmentIndex++;
      const stream = this.streams.get(inputId);
      if (!stream) {
        this._downloadChunks(entry, segmentChunks, segmentType, entry.segmentIndex);
        this.recorders.delete(inputId);
        return;
      }
      let next;
      try {
        next = new MediaRecorder(stream);
      } catch (e) {
        this._downloadChunks(entry, segmentChunks, segmentType, entry.segmentIndex);
        this.recorders.delete(inputId);
        return;
      }
      entry.recorder = next;
      this._wireRecorder(inputId, entry);
      next.start(1000);
      this._armEntryTimer(inputId, entry);
      this._downloadChunks(entry, segmentChunks, segmentType, entry.segmentIndex);
    };
    try { rec.stop(); } catch (e) { entry.rollingOver = false; this._armEntryTimer(inputId, entry); }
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
    entry.stopRequested = true;
    entry.downloadWanted = !!download;
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    try {
      // Mid-rollover, the segment is already stopping: the
      // rollover's own onstop delivers (or discards) it per the
      // flags above, and must not be replaced here.
      if (!entry.rollingOver) {
        if (!download) entry.recorder.onstop = null;
        if (entry.recorder.state !== 'inactive') entry.recorder.stop();
      }
    } catch (e) { /* recorder already gone */ }
  }

  static isRecording() {
    return this.recorders.size > 0;
  }
}

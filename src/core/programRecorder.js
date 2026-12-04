/**
 * SCRINUS Program Recorder — REAL local recording.
 *
 * Records a screen/window the operator picks (normally the audience output
 * window or the projector display) with the browser's own capture APIs and
 * downloads the finished file to this device when stopped. Nothing is
 * uploaded anywhere. Before this module existed, the Record buttons in the
 * Studio and Stream views only ran a timer and claimed a file had been
 * saved — that was not true, and it is why recording now goes through here.
 */
export class ProgramRecorder {
  static recorder = null;
  static stream = null;
  static chunks = [];
  static startedAt = 0;
  static onStateChange = null;
  static _listeners = new Set();
  static _finished = true;

  static get isRecording() {
    return !!this.recorder && this.recorder.state === 'recording';
  }

  // Multi-listener state subscription: Studio and Stream both show REC
  // state, but onStateChange is a single slot — whichever view attached
  // last silently owned it and the other view's REC button desynced
  // (audit 2026-12-04). Listeners all fire; the legacy slot still works.
  static addStateListener(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  static _emitState(on) {
    try { this.onStateChange?.(on); } catch (e) { /* listener errors must not break recording */ }
    this._listeners.forEach((fn) => { try { fn(on); } catch (e) { /* as above */ } });
  }

  static async start() {
    if (this.isRecording) return true;
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('This browser cannot record the screen (no display capture support).');
    }
    this.stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    this.chunks = [];
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      .find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
    try {
      this.recorder = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    } catch (e) {
      // A failed construction previously left the captured screen stream
      // live (tracks running, "sharing" indicator on) with nothing
      // recording it (audit 2026-12-04).
      this.stream.getTracks().forEach((t) => { try { t.stop(); } catch (err) {} });
      this.stream = null;
      throw e;
    }
    this.recorder.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.recorder.onstop = () => this._finish();
    // If the operator stops sharing from the browser's own UI, stop cleanly.
    const track = this.stream.getVideoTracks()[0];
    if (track) track.addEventListener('ended', () => { if (this.isRecording) this.stop(); });
    this.startedAt = Date.now();
    this._finished = false;
    this.recorder.start(1000);
    this._emitState(true);
    return true;
  }

  static stop() {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop();
    } else {
      this._finish();
    }
  }

  static _finish() {
    // Idempotent: recorder.onstop AND a manual stop() could both land here,
    // and the second pass truncated the download and re-emitted state
    // (audit 2026-12-04).
    if (this._finished) return;
    this._finished = true;
    const wasRecording = !!this.recorder;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (wasRecording && this.chunks.length) {
      const type = this.recorder.mimeType || 'video/webm';
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(this.chunks, { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `scrinus-recording-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    this.recorder = null;
    this.chunks = [];
    this._emitState(false);
  }
}

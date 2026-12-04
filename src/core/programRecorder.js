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

  static get isRecording() {
    return !!this.recorder && this.recorder.state === 'recording';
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
    this.recorder = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    this.recorder.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.recorder.onstop = () => this._finish();
    // If the operator stops sharing from the browser's own UI, stop cleanly.
    const track = this.stream.getVideoTracks()[0];
    if (track) track.addEventListener('ended', () => { if (this.isRecording) this.stop(); });
    this.startedAt = Date.now();
    this.recorder.start(1000);
    this.onStateChange?.(true);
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
    this.onStateChange?.(false);
  }
}

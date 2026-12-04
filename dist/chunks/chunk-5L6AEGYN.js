// src/core/programRecorder.js
var ProgramRecorder = class {
  static recorder = null;
  static stream = null;
  static chunks = [];
  static startedAt = 0;
  static onStateChange = null;
  static _listeners = /* @__PURE__ */ new Set();
  static _finished = true;
  static get isRecording() {
    return !!this.recorder && this.recorder.state === "recording";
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
    try {
      this.onStateChange?.(on);
    } catch (e) {
    }
    this._listeners.forEach((fn) => {
      try {
        fn(on);
      } catch (e) {
      }
    });
  }
  static async start() {
    if (this.isRecording) return true;
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") {
      throw new Error("This browser cannot record the screen (no display capture support).");
    }
    this.stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    this.chunks = [];
    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch (e) {
        return false;
      }
    }) || "";
    try {
      this.recorder = new MediaRecorder(this.stream, mime ? { mimeType: mime } : void 0);
    } catch (e) {
      this.stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch (err) {
        }
      });
      this.stream = null;
      throw e;
    }
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) this.chunks.push(e.data);
    };
    this.recorder.onstop = () => this._finish();
    const track = this.stream.getVideoTracks()[0];
    if (track) track.addEventListener("ended", () => {
      if (this.isRecording) this.stop();
    });
    this.startedAt = Date.now();
    this._finished = false;
    this.recorder.start(1e3);
    this._emitState(true);
    return true;
  }
  static stop() {
    if (this.recorder && this.recorder.state !== "inactive") {
      this.recorder.stop();
    } else {
      this._finish();
    }
  }
  static _finish() {
    if (this._finished) return;
    this._finished = true;
    const wasRecording = !!this.recorder;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (wasRecording && this.chunks.length) {
      const type = this.recorder.mimeType || "video/webm";
      const ext = type.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(this.chunks, { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `scrinus-recording-${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4e3);
    }
    this.recorder = null;
    this.chunks = [];
    this._emitState(false);
  }
};

export {
  ProgramRecorder
};

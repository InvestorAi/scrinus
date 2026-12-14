import {
  buildOutputDocumentHTML
} from "./chunk-SANX5ANJ.js";
import {
  ProgramVideoBridge
} from "./chunk-RE6PNPWJ.js";
import {
  PlanService
} from "./chunk-FJDFOESI.js";
import {
  DesktopBridge
} from "./chunk-JDSGMSIZ.js";
import {
  liveStore
} from "./chunk-XON4BNHD.js";
import {
  appStore,
  eventBus
} from "./chunk-UYJ7FYTL.js";

// src/core/recordAudio.js
var RECORD_AUDIO_GAIN = 0.8;
var RECORD_AUDIO_SILENCE_RMS = 4e-3;
var RECORD_AUDIO_RAW_SILENCE_RMS = 5e-3;
var RECORD_AUDIO_SILENCE_MS = 3e3;
var RECORD_AUDIO_CLEANUP_HIGHPASS_HZ = 80;
var RECORD_AUDIO_GATE_OPEN_RMS = 0.014;
var RECORD_AUDIO_GATE_CLOSE_RMS = 9e-3;
var RECORD_AUDIO_GATE_FLOOR = 0.05;
var RECORD_AUDIO_GATE_HOLD_MS = 200;
var TICK_MS = 125;
var RecordAudioMonitor = class {
  constructor(opts = {}) {
    this._createContext = typeof opts.createContext === "function" ? opts.createContext : null;
    this._silenceMs = typeof opts.silenceMs === "number" ? opts.silenceMs : RECORD_AUDIO_SILENCE_MS;
    this._silenceRms = typeof opts.silenceRms === "number" ? opts.silenceRms : RECORD_AUDIO_SILENCE_RMS;
    this._now = typeof opts.now === "function" ? opts.now : () => Date.now();
    this.cleanupRequested = opts.cleanup !== false;
    this.cleanupActive = false;
    this.cleanupFallback = false;
    this.ctx = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.analyser = null;
    this.destination = null;
    this.highPassNodes = null;
    this.gateNode = null;
    this.compressorNode = null;
    this.gateAnalyser = null;
    this.sourceStream = null;
    this.track = null;
    this.state = "off";
    this.level = 0;
    this.muted = false;
    this._silentSince = null;
    this._gateLastLoud = 0;
    this._timer = null;
    this._listeners = /* @__PURE__ */ new Set();
    this._disposed = false;
    this._onTrackEnded = () => this._markDropped();
  }
  /** Subscribe to state/level changes. Returns an unsubscribe fn. */
  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }
  _emit() {
    this._listeners.forEach((fn) => {
      try {
        fn(this);
      } catch (e) {
      }
    });
  }
  _defaultContext() {
    const AC = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
    if (!AC) return null;
    try {
      return new AC();
    } catch (e) {
      return null;
    }
  }
  /**
   * Build the chain around a raw source stream (microphone or
   * computer-sound capture). Returns true when the chain is live;
   * false when this environment cannot build it (no AudioContext)
   * — the caller then records video-only and says so. A cleanup
   * stage that cannot be built never fails the attach: the plain
   * chain is built instead and `cleanupFallback` says so.
   */
  attach(sourceStream) {
    this.dispose();
    this._disposed = false;
    if (!sourceStream || typeof sourceStream.getAudioTracks !== "function") return false;
    const track = sourceStream.getAudioTracks()[0];
    if (!track) return false;
    const ctx = this._createContext ? this._createContext() : this._defaultContext();
    if (!ctx) return false;
    try {
      this.ctx = ctx;
      if (typeof ctx.resume === "function" && ctx.state === "suspended") {
        ctx.resume().catch(() => {
        });
      }
      this.sourceStream = sourceStream;
      this.track = track;
      this.sourceNode = ctx.createMediaStreamSource(sourceStream);
      this.gainNode = ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : RECORD_AUDIO_GAIN;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.destination = ctx.createMediaStreamDestination();
      let head = this.sourceNode;
      this.cleanupActive = false;
      this.cleanupFallback = false;
      if (this.cleanupRequested) {
        const stage = this._buildCleanupStage(ctx);
        if (stage) {
          head = stage;
          this.cleanupActive = true;
        } else {
          this.cleanupFallback = true;
        }
      }
      head.connect(this.gainNode);
      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.destination);
      if (typeof track.addEventListener === "function") {
        track.addEventListener("ended", this._onTrackEnded);
      }
      this.state = track.readyState === "ended" ? "dropped" : "live";
      this._silentSince = null;
      this._gateLastLoud = this._now();
      this._timer = setInterval(() => this._tick(), TICK_MS);
      this._emit();
      return true;
    } catch (e) {
      this.dispose();
      return false;
    }
  }
  /**
   * Build source → high-pass ×2 → gate → compressor and return the
   * compressor (the stage's output node), or null when any piece
   * is unavailable in this environment. The gate starts at its
   * floor: a recording that begins in a quiet room begins quiet,
   * and the follower opens the gate within a tick of real sound.
   * The judgement tap (gateAnalyser) hangs off the high-pass
   * output — pre-gate, so silence is judged on the source, never
   * on the gate's own doing.
   */
  _buildCleanupStage(ctx) {
    try {
      if (typeof ctx.createBiquadFilter !== "function" || typeof ctx.createDynamicsCompressor !== "function") {
        return null;
      }
      const hp1 = ctx.createBiquadFilter();
      hp1.type = "highpass";
      hp1.frequency.value = RECORD_AUDIO_CLEANUP_HIGHPASS_HZ;
      hp1.Q.value = 0.7071;
      const hp2 = ctx.createBiquadFilter();
      hp2.type = "highpass";
      hp2.frequency.value = RECORD_AUDIO_CLEANUP_HIGHPASS_HZ;
      hp2.Q.value = 0.7071;
      const tap = ctx.createAnalyser();
      tap.fftSize = 2048;
      const gate = ctx.createGain();
      gate.gain.value = RECORD_AUDIO_GATE_FLOOR;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 30;
      comp.ratio.value = 2.2;
      comp.attack.value = 0.01;
      comp.release.value = 0.24;
      this.sourceNode.connect(hp1);
      hp1.connect(hp2);
      hp2.connect(tap);
      hp2.connect(gate);
      gate.connect(comp);
      this.highPassNodes = [hp1, hp2];
      this.gateAnalyser = tap;
      this.gateNode = gate;
      this.compressorNode = comp;
      return comp;
    } catch (e) {
      try {
        this.sourceNode.disconnect();
      } catch (err) {
      }
      this.highPassNodes = null;
      this.gateAnalyser = null;
      this.gateNode = null;
      this.compressorNode = null;
      return null;
    }
  }
  /** The audio-only stream to merge into the recording. */
  get outputStream() {
    return this.destination ? this.destination.stream : null;
  }
  /** Drive the record gain from the Studio mixer's mute (the
   *  microphone path only — ProgramRecorder decides when this
   *  applies). Ramps instead of steps so a mid-recording mute does
   *  not click. The gain sits AFTER the cleanup stage, so a mute
   *  silences the processed signal exactly as it did the raw one. */
  setMuted(muted) {
    this.muted = !!muted;
    if (!this.gainNode || !this.ctx) return;
    const target = this.muted ? 0 : RECORD_AUDIO_GAIN;
    try {
      if (this.gainNode.gain && typeof this.gainNode.gain.setTargetAtTime === "function") {
        this.gainNode.gain.setTargetAtTime(target, this.ctx.currentTime || 0, 0.03);
      } else if (this.gainNode.gain) {
        this.gainNode.gain.value = target;
      }
    } catch (e) {
    }
    this._emit();
  }
  /** Move the gate toward a target with the given time constant —
   *  fast in (speech onsets survive), slow out (no chatter). */
  _setGate(target, tau) {
    if (!this.gateNode || !this.ctx) return;
    const param = this.gateNode.gain;
    if (!param) return;
    if (Math.abs((param.value || 0) - target) < 1e-3) return;
    try {
      if (typeof param.setTargetAtTime === "function") {
        param.setTargetAtTime(target, this.ctx.currentTime || 0, tau);
      } else {
        param.value = target;
      }
    } catch (e) {
    }
  }
  _markDropped() {
    if (this._disposed || this.state === "dropped") return;
    this.state = "dropped";
    this.level = 0;
    this._emit();
  }
  /** RMS of an analyser's current frame, 0 when unreadable. */
  _rmsOf(analyser) {
    try {
      const arr = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(arr);
      let sum = 0;
      for (let i = 0; i < arr.length; i++) {
        const v = (arr[i] - 128) / 128;
        sum += v * v;
      }
      return Math.sqrt(sum / arr.length);
    } catch (e) {
      return 0;
    }
  }
  _tick() {
    if (this._disposed || !this.analyser) return;
    if (this.track && this.track.readyState === "ended") {
      this._markDropped();
      return;
    }
    const now = this._now();
    const outRms = this._rmsOf(this.analyser);
    const prevLevel = this.level;
    const prevState = this.state;
    this.level = Math.max(0, Math.min(1, outRms * 3));
    const tapRms = this.cleanupActive && this.gateAnalyser ? this._rmsOf(this.gateAnalyser) : null;
    if (tapRms !== null) {
      if (tapRms >= RECORD_AUDIO_GATE_OPEN_RMS) {
        this._gateLastLoud = now;
        this._setGate(1, 8e-3);
      } else if (tapRms < RECORD_AUDIO_GATE_CLOSE_RMS && now - this._gateLastLoud >= RECORD_AUDIO_GATE_HOLD_MS) {
        this._setGate(RECORD_AUDIO_GATE_FLOOR, 0.15);
      }
    }
    const judgeOnTap = tapRms !== null && !this.muted;
    const judgeRms = judgeOnTap ? tapRms : outRms;
    const judgeFloor = judgeOnTap ? RECORD_AUDIO_RAW_SILENCE_RMS : this._silenceRms;
    if (judgeRms >= judgeFloor) {
      this._silentSince = null;
      if (this.state !== "dropped") this.state = "live";
    } else if (this.state === "live") {
      if (this._silentSince === null) this._silentSince = now;
      else if (now - this._silentSince >= this._silenceMs) this.state = "silent";
    }
    if (this.state !== prevState || Math.abs(this.level - prevLevel) > 0.02) this._emit();
  }
  /** Stop the source tracks and close the context. Idempotent. */
  dispose() {
    this._disposed = true;
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
    if (this.track && typeof this.track.removeEventListener === "function") {
      try {
        this.track.removeEventListener("ended", this._onTrackEnded);
      } catch (e) {
      }
    }
    if (this.sourceStream && typeof this.sourceStream.getTracks === "function") {
      this.sourceStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch (e) {
        }
      });
    }
    if (this.ctx && typeof this.ctx.close === "function") {
      try {
        const p = this.ctx.close();
        if (p && typeof p.catch === "function") p.catch(() => {
        });
      } catch (e) {
      }
    }
    this.ctx = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.analyser = null;
    this.destination = null;
    this.highPassNodes = null;
    this.gateNode = null;
    this.compressorNode = null;
    this.gateAnalyser = null;
    this.cleanupActive = false;
    this.cleanupFallback = false;
    this.sourceStream = null;
    this.track = null;
    this.state = "off";
    this.level = 0;
    this._silentSince = null;
    this._gateLastLoud = 0;
  }
};

// src/core/programRecorder.js
var RECORDING_WIDTH = 1280;
var RECORDING_HEIGHT = 720;
var RECORDING_SEGMENT_MS = 30 * 60 * 1e3;
var RECORDING_SEGMENT_MAX_BYTES = 512 * 1024 * 1024;
var PAINT_INTERVAL_MS = 33;
var ProgramRecorder = class {
  static recorder = null;
  static stream = null;
  static chunks = [];
  static startedAt = 0;
  static onStateChange = null;
  static _listeners = /* @__PURE__ */ new Set();
  static _finished = true;
  static _iframe = null;
  static _canvas = null;
  static _ctx = null;
  static _paintTimer = null;
  /** Which capture is running: 'program' (full Program — video +
   *  slides) | 'live' (slides only) | 'screen' (full screen) |
   *  null. The views show it in the REC readout. */
  static mode = null;
  /** Full Program mode only: true once any program-video frame
   *  had to be skipped because the browser would not let this page
   *  read that feed's pixels (cross-origin, no CORS grant). The
   *  recording still holds the slides + overlays for those frames;
   *  this flag keeps the limitation visible instead of silent. */
  static videoSkipped = false;
  /** Taint verdicts for surface video elements, keyed by element
   *  (the verdict is re-tested when the element's src changes). */
  static _pvPaintable = /* @__PURE__ */ new WeakMap();
  /** Segment state: completed segments delivered so far, the bytes
   *  buffered in the current segment, the rollover timer, the
   *  in-flight rollover guard, and the session's file-name stamp
   *  (taken at start so every part of one service shares it). */
  static _segmentIndex = 0;
  static _segmentBytes = 0;
  static _segmentTimer = null;
  static _rollingOver = false;
  static _fileStamp = null;
  /** Audio state (2026-12-07 — see the header's AUDIO note).
   *  audioIncluded: the running recording's stream carries an
   *  audio track. audioChoice: the source the operator chose
   *  ('system' | 'microphone' | 'off' | null). audioState mirrors
   *  the capture monitor: 'off' | 'live' | 'silent' | 'dropped' |
   *  'unavailable' (chosen but could not be opened — recording is
   *  video-only and audioNotice says why, in plain words).
   *  audioLevel is the post-gain level 0..1 for the meter beside
   *  the Record controls. audioDroppedParts lists the segment
   *  numbers that lost their sound mid-recording. */
  static audioIncluded = false;
  static audioChoice = null;
  static audioState = "off";
  static audioLevel = 0;
  static audioNotice = null;
  static audioDropped = false;
  static audioDroppedParts = [];
  /** Sound cleanup (2026-12-07): the operator's remembered
   *  preference lives in settings (recordAudioCleanup, default
   *  on). audioCleanupFallback mirrors the live monitor: cleanup
   *  was wanted but this device could not build the stage, so the
   *  sound is being recorded as it comes — the audio menu's status
   *  line and a start toast say so. _audioMonitorCleanup records
   *  the preference the running monitor was built with, so the
   *  menu can rebuild the chain when the toggle flips. */
  static audioCleanupFallback = false;
  static _audioMonitorCleanup = null;
  /** The live capture monitor (preview or recording), the choice
   *  it serves, and whether it is only a menu preview for now. */
  static _audio = null;
  static _audioMonitorChoice = null;
  static _audioPreviewing = false;
  static _audioDropNoted = false;
  static _audioListeners = /* @__PURE__ */ new Set();
  /** The Studio mixer's mute for the microphone, pushed in by the
   *  Studio view (setMixerMuted) and applied to the mic capture. */
  static _mixerMuted = false;
  static get isRecording() {
    return !!this.recorder && this.recorder.state === "recording";
  }
  /** Human label for the running mode, for REC readouts. */
  static modeLabel() {
    if (this.mode === "screen") return "Full Screen";
    if (this.mode === "live") return "Slides Only";
    return "Full Program";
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
  /* ---------------------------------------------------------------- */
  /* Record audio: choice, capture, preview, honesty state.           */
  /* ---------------------------------------------------------------- */
  /** Audio-state subscription for the meter + marker beside the
   *  Record controls (and the audio menu's own live meter).
   *  Listeners receive (audioState, audioLevel). */
  static addAudioListener(fn) {
    this._audioListeners.add(fn);
    return () => this._audioListeners.delete(fn);
  }
  static _emitAudio() {
    this._audioListeners.forEach((fn) => {
      try {
        fn(this.audioState, this.audioLevel);
      } catch (e) {
      }
    });
  }
  /** The default Record audio choice: the operator's selected
   *  listening source (Settings → Audio) — 'system' (this
   *  computer's sound) when they listen that way, else the mic. */
  static defaultAudioChoice() {
    try {
      return appStore.getState().settings?.audioSource === "system" ? "system" : "microphone";
    } catch (e) {
      return "microphone";
    }
  }
  /** The operator's remembered Sound cleanup preference
   *  (Settings-backed, default on). When off, the capture chain
   *  and the microphone request are the pre-cleanup ones. */
  static cleanupEnabled() {
    try {
      return appStore.getState().settings?.recordAudioCleanup !== false;
    } catch (e) {
      return true;
    }
  }
  /** Plain-words label for a choice, for toasts and readouts. */
  static audioSourceLabel(choice = this.audioChoice) {
    if (choice === "system") return "this computer's sound";
    if (choice === "microphone") return "the microphone";
    return "";
  }
  /**
   * The Studio mixer's mute, pushed in by the Studio view when the
   * operator toggles the Master / Pulpit mutes. It applies to the
   * MICROPHONE capture only — the pulpit mic is the mixer's ch1;
   * this computer's sound never passes through the mixer, so its
   * mute must not silence a system-sound recording.
   */
  static setMixerMuted(muted) {
    this._mixerMuted = !!muted;
    if (this._audio && this._audioMonitorChoice === "microphone") {
      this._audio.setMuted(this._mixerMuted);
    }
  }
  /**
   * Acquire the raw stream for a choice. Returns a MediaStream
   * with an audio track, or null when the source cannot be opened
   * (denied, missing, unsupported) — never throws; the caller
   * records video-only and says so.
   * - 'microphone': getUserMedia on the device picked in Settings
   *   → Audio (falling back to the default device), the same rule
   *   the AI listener uses. When Sound cleanup is on, the request
   *   also asks the platform for its own noise suppression, echo
   *   cancellation and automatic gain — the browser's cleanup in
   *   front of ours. When cleanup is off the request is the
   *   original one, untouched.
   * - 'system': in the desktop app, the shell's loopback capture
   *   (DesktopBridge.getSystemSoundStream). On the web, the
   *   browser's display capture — the operator shares the screen
   *   or tab playing the sound and only its audio track is kept;
   *   the video track is stopped on the spot.
   */
  static async _acquireAudioStream(choice) {
    try {
      if (choice === "microphone") {
        if (!navigator.mediaDevices?.getUserMedia) return null;
        let deviceId = "";
        try {
          deviceId = appStore.getState().settings?.audioInputDeviceId || "";
        } catch (e) {
        }
        const platformCleanup = this.cleanupEnabled() ? { noiseSuppression: true, echoCancellation: true, autoGainControl: true } : {};
        if (deviceId) {
          try {
            return await navigator.mediaDevices.getUserMedia({ audio: { ...platformCleanup, deviceId: { exact: deviceId } } });
          } catch (e) {
          }
        }
        if (this.cleanupEnabled()) {
          return await navigator.mediaDevices.getUserMedia({ audio: { ...platformCleanup } });
        }
        return await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      if (choice === "system") {
        if (DesktopBridge.isDesktop()) {
          return await DesktopBridge.getSystemSoundStream();
        }
        if (!navigator.mediaDevices?.getDisplayMedia) return null;
        const shared = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        shared.getVideoTracks().forEach((t) => {
          try {
            t.stop();
          } catch (e) {
          }
        });
        const audioTracks = shared.getAudioTracks();
        if (!audioTracks.length) return null;
        return new MediaStream(audioTracks);
      }
    } catch (e) {
      return null;
    }
    return null;
  }
  /** Mirror the monitor into the public audio state, and handle
   *  the mid-recording drop exactly once per recording: flag the
   *  part being written and tell the operator, by toast, while the
   *  picture keeps recording. */
  static _syncAudioFromMonitor() {
    if (!this._audio) return;
    this.audioState = this._audio.state;
    this.audioLevel = this._audio.level;
    this.audioCleanupFallback = !!this._audio.cleanupFallback;
    if (this._audio.state === "dropped" && this.isRecording && !this._audioDropNoted) {
      this._audioDropNoted = true;
      this.audioDropped = true;
      const part = this._segmentIndex + 1;
      if (!this.audioDroppedParts.includes(part)) this.audioDroppedParts.push(part);
      eventBus.emit("toast:notify", {
        type: "warning",
        title: "Recording Audio Lost",
        message: `The sound source stopped, so part ${part} of this recording will have no sound. The picture is still recording.`
      });
    }
    this._emitAudio();
  }
  /** Acquire + build the capture monitor for a choice. Returns the
   *  monitor, or null when the source could not be opened/built. */
  static async _startAudioMonitor(choice) {
    const stream = await this._acquireAudioStream(choice);
    if (!stream) return null;
    const cleanup = this.cleanupEnabled();
    const monitor = new RecordAudioMonitor({ cleanup });
    if (!monitor.attach(stream)) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch (e) {
        }
      });
      return null;
    }
    if (choice === "microphone" && this._mixerMuted) monitor.setMuted(true);
    monitor.onChange(() => this._syncAudioFromMonitor());
    this._audio = monitor;
    this._audioMonitorChoice = choice;
    this._audioMonitorCleanup = cleanup;
    this._syncAudioFromMonitor();
    return monitor;
  }
  static _disposeAudio() {
    if (this._audio) {
      try {
        this._audio.dispose();
      } catch (e) {
      }
      this._audio = null;
    }
    this._audioMonitorChoice = null;
    this._audioMonitorCleanup = null;
    this._audioPreviewing = false;
  }
  /**
   * Live preview for the Record audio menu: run the chosen source
   * through the capture chain so the operator sees its level
   * BEFORE recording starts. start() adopts a preview monitor
   * whose choice matches, so the sound never blips between the
   * menu and the recording. Resolves true when sound is flowing
   * into the chain (check audioState for 'silent').
   */
  static async previewAudio(choice) {
    if (this.isRecording) return false;
    if (choice === "off") {
      this._disposeAudio();
      this.audioChoice = "off";
      this.audioState = "off";
      this.audioLevel = 0;
      this.audioCleanupFallback = false;
      this._emitAudio();
      return true;
    }
    if (this._audio && this._audioMonitorChoice === choice && this._audioMonitorCleanup === this.cleanupEnabled()) {
      this.audioChoice = choice;
      this._audioPreviewing = true;
      this._syncAudioFromMonitor();
      return true;
    }
    this._disposeAudio();
    this.audioChoice = choice;
    this._audioPreviewing = true;
    const monitor = await this._startAudioMonitor(choice);
    if (!monitor) {
      this.audioState = "unavailable";
      this.audioLevel = 0;
      this.audioCleanupFallback = false;
      this._emitAudio();
      return false;
    }
    return true;
  }
  /** Release a menu preview the operator abandoned. */
  static stopAudioPreview() {
    if (this.isRecording) return;
    this._disposeAudio();
    this.audioChoice = null;
    this.audioState = "off";
    this.audioLevel = 0;
    this.audioCleanupFallback = false;
    this._emitAudio();
  }
  /**
   * Fit a Record menu card fully inside the viewport. The menus
   * open above the Record button with a GUESSED card height; the
   * audio menu's real height (long copy, the cleanup toggle, the
   * meter and status, then Start + Cancel at its foot) is far
   * taller than the guess, so on a 1080px screen the card ran past
   * the bottom edge and "● Start recording" landed off-screen,
   * unreachable by mouse (QA sweep, 2026-12-08: Start measured at
   * y=1116 in a 1080px viewport). Once the card is in the DOM its
   * height is real — measure it and clamp the top so the whole
   * card fits; the card's own max-height + scroll (set in its
   * inline style) covers a viewport shorter than the card itself.
   */
  static _fitCardToViewport(card, top) {
    const maxTop = Math.max(8, window.innerHeight - card.offsetHeight - 8);
    card.style.top = `${Math.max(8, Math.min(top, maxTop))}px`;
  }
  /**
   * The Record audio menu (2026-12-07): a small flat menu in the
   * same visual language as promptMode, shown after the mode is
   * chosen (Program paths only). The operator picks the sound
   * source — this computer's sound, the microphone, or no audio —
   * flips the Sound cleanup toggle (remembered in settings;
   * flipping it rebuilds the preview chain so the meter always
   * shows the chain that will record), and SEES the chosen
   * source's live level in the menu before committing. Resolves
   * 'system' | 'microphone' | 'off', or null when dismissed (any
   * preview is released).
   */
  static promptAudio(anchorRect, initialChoice) {
    return new Promise((resolve) => {
      const prev = document.querySelector("#scrinus-rec-audio-menu");
      if (prev) prev.remove();
      let choice = initialChoice === "system" || initialChoice === "off" ? initialChoice : "microphone";
      let settled = false;
      const wrap = document.createElement("div");
      wrap.id = "scrinus-rec-audio-menu";
      wrap.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.45);";
      const card = document.createElement("div");
      const width = 320;
      const left = anchorRect ? Math.max(8, Math.min(anchorRect.left, window.innerWidth - width - 8)) : Math.round(window.innerWidth / 2 - width / 2);
      const top = anchorRect ? Math.max(8, anchorRect.top - 392) : Math.round(window.innerHeight / 2 - 196);
      card.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${width}px;max-height:calc(100vh - 16px);overflow-y:auto;background:#252529;border:1px solid #3a3a40;border-radius:8px;box-shadow:0 18px 50px rgba(0,0,0,0.6);padding:12px;color:#f2f4f7;font-family:inherit;box-sizing:border-box;`;
      card.innerHTML = `
        <div style="font-size:12px;font-weight:800;letter-spacing:0.06em;color:#c9ced4;margin:2px 4px 10px;">RECORD AUDIO FROM?</div>
        <button type="button" data-audio-choice="system" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">This computer's sound</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Everything this computer plays \u2014 sermon videos, music, the works \u2014 captured clean, not through the air.${DesktopBridge.isDesktop() ? "" : " In the browser you will be asked to share the screen or tab playing the sound; only its sound is recorded."}</span>
        </button>
        <button type="button" data-audio-choice="microphone" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">Microphone</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">The microphone picked in Settings \u2192 Audio \u2014 the preacher's mic, as the room hears it.</span>
        </button>
        <button type="button" data-audio-choice="off" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">No audio</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Picture only, like before.</span>
        </button>
        <button type="button" data-audio-cleanup="1" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:10px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">Sound cleanup \u2014 <span id="scrinus-rec-audio-cleanup-state" style="color:#53c8e8;">On</span></span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Takes the fan hum and room noise out from under the voice, quiets the silences between words, and steadies loud and soft voices. Turn it off to record the sound exactly as it comes.</span>
        </button>
        <div style="margin:2px 4px 10px;">
          <div style="height:8px;background:#1e1e22;border:1px solid #3a3a40;border-radius:4px;overflow:hidden;">
            <div id="scrinus-rec-audio-meter-fill" style="height:100%;width:0%;background:#4ade80;transition:width 120ms linear;"></div>
          </div>
          <div id="scrinus-rec-audio-status" style="font-size:11.5px;color:#a1a1aa;margin-top:6px;min-height:15px;">Getting the sound ready\u2026</div>
        </div>
        <button type="button" data-audio-start="1" style="display:block;width:100%;background:#7f1d2d;border:1px solid #b91c1c;border-radius:6px;padding:10px 12px;cursor:pointer;color:#fff;font-size:13.5px;font-weight:700;">\u25CF Start recording</button>
        <button type="button" data-audio-cancel="1" style="display:block;width:100%;background:transparent;border:none;padding:7px;cursor:pointer;color:#8a8f98;font-size:12px;">Cancel</button>
      `;
      wrap.appendChild(card);
      document.body.appendChild(wrap);
      this._fitCardToViewport(card, top);
      const fill = card.querySelector("#scrinus-rec-audio-meter-fill");
      const status = card.querySelector("#scrinus-rec-audio-status");
      const paintSelection = () => {
        card.querySelectorAll("[data-audio-choice]").forEach((btn) => {
          const active = btn.dataset.audioChoice === choice;
          btn.style.borderColor = active ? "#53c8e8" : "#3a3a40";
          btn.style.background = active ? "#26262c" : "#1e1e22";
        });
      };
      const paintStatus = () => {
        if (!fill || !status) return;
        if (choice === "off") {
          fill.style.width = "0%";
          status.textContent = "No audio \u2014 this recording will be picture only.";
          return;
        }
        fill.style.width = `${Math.round((this.audioLevel || 0) * 100)}%`;
        fill.style.background = this.audioState === "live" ? "#4ade80" : "#f59e0b";
        if (this.audioState === "live") status.textContent = "Sound is coming through \u2014 the bar moves with the sound that will be recorded.";
        else if (this.audioState === "silent") status.textContent = "No sound heard from this source yet \u2014 check that it is playing and not muted.";
        else if (this.audioState === "unavailable") status.textContent = "This source could not be opened. You can still record \u2014 the picture will have no sound.";
        else if (this.audioState === "dropped") status.textContent = "This source stopped. You can still record \u2014 the picture will have no sound.";
        else status.textContent = "Getting the sound ready\u2026";
        if (this.audioCleanupFallback && (this.audioState === "live" || this.audioState === "silent")) {
          status.textContent += " Sound cleanup could not start on this device, so the sound is recorded as it comes.";
        }
        this._fitCardToViewport(card, parseFloat(card.style.top) || top);
      };
      const cleanupStateEl = card.querySelector("#scrinus-rec-audio-cleanup-state");
      const cleanupBtn = card.querySelector("[data-audio-cleanup]");
      const paintCleanup = () => {
        const on = this.cleanupEnabled();
        if (cleanupStateEl) cleanupStateEl.textContent = on ? "On" : "Off";
        if (cleanupBtn) {
          cleanupBtn.style.borderColor = on ? "#53c8e8" : "#3a3a40";
          cleanupBtn.style.background = on ? "#26262c" : "#1e1e22";
        }
      };
      const unsub = this.addAudioListener(() => paintStatus());
      const done = (val) => {
        if (settled) return;
        settled = true;
        unsub();
        wrap.remove();
        if (val === null) this.stopAudioPreview();
        resolve(val);
      };
      wrap.addEventListener("click", (e) => {
        if (e.target === wrap) done(null);
      });
      card.querySelectorAll("[data-audio-choice]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          choice = btn.dataset.audioChoice;
          paintSelection();
          paintStatus();
          await this.previewAudio(choice);
          paintStatus();
        });
      });
      cleanupBtn?.addEventListener("click", async () => {
        try {
          appStore.setSettings({ recordAudioCleanup: !this.cleanupEnabled() });
        } catch (e) {
        }
        paintCleanup();
        if (choice !== "off") {
          await this.previewAudio(choice);
          paintStatus();
        }
      });
      card.querySelector("[data-audio-start]")?.addEventListener("click", () => done(choice));
      card.querySelector("[data-audio-cancel]")?.addEventListener("click", () => done(null));
      paintSelection();
      paintCleanup();
      paintStatus();
      this.previewAudio(choice).then(() => paintStatus());
    });
  }
  /**
   * The in-app mode choice (owner, 2026-12-06; Full Program added
   * 2026-12-07): a small flat menu at the Record button — "Record
   * full Program" (the default: camera video + slides, no picker),
   * "Record slides only" (the lighter presentation-layer path) or
   * "Record full screen" (the browser picker opens).
   * Resolves 'program' | 'live' | 'screen' | null (dismissed).
   * Styled inline so Studio and Stream present the identical menu.
   */
  static promptMode(anchorRect) {
    return new Promise((resolve) => {
      const prev = document.querySelector("#scrinus-rec-mode-menu");
      if (prev) prev.remove();
      const wrap = document.createElement("div");
      wrap.id = "scrinus-rec-mode-menu";
      wrap.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.45);";
      const card = document.createElement("div");
      const width = 320;
      const left = anchorRect ? Math.max(8, Math.min(anchorRect.left, window.innerWidth - width - 8)) : Math.round(window.innerWidth / 2 - width / 2);
      const top = anchorRect ? Math.max(8, anchorRect.top - 252) : Math.round(window.innerHeight / 2 - 126);
      card.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${width}px;max-height:calc(100vh - 16px);overflow-y:auto;background:#252529;border:1px solid #3a3a40;border-radius:8px;box-shadow:0 18px 50px rgba(0,0,0,0.6);padding:12px;color:#f2f4f7;font-family:inherit;box-sizing:border-box;`;
      card.innerHTML = `
        <div style="font-size:12px;font-weight:800;letter-spacing:0.06em;color:#c9ced4;margin:2px 4px 10px;">RECORD WHAT?</div>
        <button type="button" data-rec-mode="program" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">\u25CF Record full Program</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Everything on the Program output \u2014 camera video and slides together, exactly what the congregation sees. No picker. You choose the sound next. Long recordings save in 30-minute parts.</span>
        </button>
        <button type="button" data-rec-mode="live" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">Record slides only</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Just the presentation layer \u2014 scriptures, songs, slides, ticker and alerts, without the camera picture. Lighter on a slow computer. You choose the sound next.</span>
        </button>
        <button type="button" data-rec-mode="screen" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">Record full screen</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Your whole screen \u2014 the browser will ask which screen or window to share.</span>
        </button>
        <button type="button" data-rec-mode="" style="display:block;width:100%;background:transparent;border:none;padding:7px;cursor:pointer;color:#8a8f98;font-size:12px;">Cancel</button>
      `;
      wrap.appendChild(card);
      document.body.appendChild(wrap);
      this._fitCardToViewport(card, top);
      const done = (val) => {
        wrap.remove();
        resolve(val);
      };
      wrap.addEventListener("click", (e) => {
        if (e.target === wrap) done(null);
      });
      card.querySelectorAll("[data-rec-mode]").forEach((btn) => {
        btn.addEventListener("click", () => done(btn.dataset.recMode || null));
      });
    });
  }
  /**
   * Build the capture surface: the audience output document in a
   * hidden iframe (laid out at full output size, parked offscreen)
   * + the canvas it is painted onto. In Full Program mode the
   * surface document's program-video receiver is live and the
   * surface window is registered with the ProgramVideoBridge, so
   * the bridge pumps the same frames here that it pumps to the
   * real output windows.
   */
  static _buildSurface(programSurface = false) {
    this._teardownSurface();
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute("title", "SCRINUS Program recording surface");
    iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${RECORDING_WIDTH}px;height:${RECORDING_HEIGHT}px;border:0;pointer-events:none;`;
    document.body.appendChild(iframe);
    iframe.srcdoc = buildOutputDocumentHTML(liveStore.getState(), { programSurface });
    this._iframe = iframe;
    if (programSurface && iframe.contentWindow) {
      ProgramVideoBridge.registerOutputWindow(iframe.contentWindow, "recorder");
    }
    this._canvas = document.createElement("canvas");
    this._canvas.width = RECORDING_WIDTH;
    this._canvas.height = RECORDING_HEIGHT;
    this._ctx = this._canvas.getContext("2d");
    this._ctx.fillStyle = "#000";
    this._ctx.fillRect(0, 0, RECORDING_WIDTH, RECORDING_HEIGHT);
    const paint = () => {
      if (!this._iframe) return;
      this._paintFrame();
      this._paintTimer = setTimeout(paint, PAINT_INTERVAL_MS);
    };
    iframe.addEventListener("load", () => {
      this._paintFrame();
      paint();
    }, { once: true });
    this._paintTimer = setTimeout(paint, 600);
  }
  /**
   * Paint one frame from the capture surface's LIVE document: every
   * colour, gradient, font size, position and string is read from
   * the output document's own computed styles and geometry at paint
   * time, so the recording follows the output exactly (theme
   * changes included). A failed frame is skipped — the stream holds
   * the last good one.
   */
  static _paintFrame() {
    try {
      const doc = this._iframe?.contentDocument;
      const win = this._iframe?.contentWindow;
      const ctx = this._ctx;
      if (!doc || !win || !ctx) return;
      const W = RECORDING_WIDTH;
      const H = RECORDING_HEIGHT;
      const cs = (el) => win.getComputedStyle(el);
      ctx.fillStyle = cs(doc.body).backgroundColor || "#0d1417";
      ctx.fillRect(0, 0, W, H);
      const box = doc.querySelector("#slide-box");
      if (box && box.classList.contains("blackout")) return;
      const pvPainted = this.mode === "program" && this._paintProgramVideo(ctx, cs, doc);
      if (!pvPainted) {
        const stage = doc.querySelector("#screen-stage .verse-stage");
        if (stage && doc.body.classList.contains("scripture-mode")) {
          this._paintStage(ctx, cs, stage);
        } else {
          this._paintTitleText(ctx, cs, doc);
        }
      }
      this._paintTicker(ctx, cs, doc);
      this._paintAlert(ctx, cs, doc);
    } catch (e) {
    }
  }
  /**
   * Full Program mode: paint the capture surface's program-video
   * layer (the layer the bridge feeds: #pv-canvas for local
   * compositions, #pv-img / #pv-video for direct feeds) at its own
   * geometry, honouring its object-fit and filter. Returns true
   * when a video layer was active and painted. A direct-feed
   * element whose pixels this page may not read (cross-origin, no
   * CORS grant) fails the scratch-canvas taint test and is skipped
   * — the caller then paints the slide layer for that frame, as
   * the pre-Full-Program recorder always did, and `videoSkipped`
   * records that it happened.
   */
  static _paintProgramVideo(ctx, cs, doc) {
    const candidates = [
      doc.querySelector("#pv-canvas"),
      doc.querySelector("#pv-img"),
      doc.querySelector("#pv-video")
    ];
    for (const el of candidates) {
      if (!el) continue;
      const style = cs(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (el.tagName === "IMG" && (!el.complete || !el.naturalWidth)) continue;
      if (el.tagName === "VIDEO" && el.readyState < 2) continue;
      if (el.tagName !== "CANVAS" && !this._pvElementPaintable(el)) {
        this.videoSkipped = true;
        return false;
      }
      ctx.save();
      try {
        if (style.filter && style.filter !== "none") ctx.filter = style.filter;
      } catch (e) {
      }
      const painted = this._drawFitted(ctx, el, rect, style.objectFit || "contain");
      ctx.restore();
      return painted;
    }
    return false;
  }
  /** Taint test for a surface feed element: draw it once onto a
   *  scratch canvas and try to read a pixel back. A cross-origin
   *  feed without a CORS grant makes the read throw — that element
   *  can never be painted into the recording. Verdicts are cached
   *  per element + src. */
  static _pvElementPaintable(el) {
    const src = el.currentSrc || el.src || "";
    const cached = this._pvPaintable.get(el);
    if (cached && cached.src === src) return cached.ok;
    let ok = false;
    try {
      const scratch = document.createElement("canvas");
      scratch.width = 4;
      scratch.height = 4;
      const sctx = scratch.getContext("2d");
      sctx.drawImage(el, 0, 0, 4, 4);
      sctx.getImageData(0, 0, 1, 1);
      ok = true;
    } catch (e) {
      ok = false;
    }
    this._pvPaintable.set(el, { src, ok });
    return ok;
  }
  /** Draw an image-like element into rect honouring object-fit
   *  (cover / contain / fill), the same fit maths the Program
   *  video bridge applies to the Studio surface. */
  static _drawFitted(ctx, el, rect, fit) {
    let sw = 0, sh = 0;
    if (el.tagName === "VIDEO") {
      sw = el.videoWidth;
      sh = el.videoHeight;
    } else if (el.tagName === "IMG") {
      sw = el.naturalWidth;
      sh = el.naturalHeight;
    } else if (el.tagName === "CANVAS") {
      sw = el.width;
      sh = el.height;
    }
    if (!sw || !sh) return false;
    if (fit === "cover" || fit === "contain") {
      const scale = fit === "cover" ? Math.max(rect.width / sw, rect.height / sh) : Math.min(rect.width / sw, rect.height / sh);
      const cw = rect.width / scale, ch = rect.height / scale;
      ctx.drawImage(el, (sw - cw) / 2, (sh - ch) / 2, cw, ch, rect.left, rect.top, rect.width, rect.height);
    } else {
      ctx.drawImage(el, 0, 0, sw, sh, rect.left, rect.top, rect.width, rect.height);
    }
    return true;
  }
  /** Build a CanvasGradient from a computed background-image value
   *  (linear/radial with colour stops), or null when it is not a
   *  single gradient. Colours arrive as rgb()/rgba() strings, which
   *  canvas accepts verbatim — the stops are the theme's own. */
  static _gradientFrom(ctx, bgImage, rect) {
    if (!bgImage || bgImage === "none") return null;
    const stops = [];
    const stopRe = /(rgba?\([^)]+\)|#[0-9a-fA-F]{3,8})\s+(-?[\d.]+)%/g;
    let m;
    while ((m = stopRe.exec(bgImage)) !== null) stops.push({ color: m[1], pos: Math.max(0, Math.min(1, Number(m[2]) / 100)) });
    if (!stops.length) return null;
    let grad = null;
    if (bgImage.startsWith("radial-gradient")) {
      const at = bgImage.match(/at\s+([\d.]+)%\s+([\d.]+)%/);
      const cx = rect.left + rect.width * ((at ? Number(at[1]) : 50) / 100);
      const cy = rect.top + rect.height * ((at ? Number(at[2]) : 50) / 100);
      const sizeM = bgImage.match(/([\d.]+)%\s+([\d.]+)%\s+at/);
      const rx = sizeM ? rect.width * Number(sizeM[1]) / 100 : rect.width;
      const ry = sizeM ? rect.height * Number(sizeM[2]) / 100 : rect.height;
      grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    } else if (bgImage.startsWith("linear-gradient")) {
      const angM = bgImage.match(/linear-gradient\(\s*(-?[\d.]+)deg/);
      const ang = ((angM ? Number(angM[1]) : 180) - 90) * Math.PI / 180;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const len = Math.abs(rect.width * Math.cos(ang)) + Math.abs(rect.height * Math.sin(ang));
      grad = ctx.createLinearGradient(cx - Math.cos(ang) * len / 2, cy - Math.sin(ang) * len / 2, cx + Math.cos(ang) * len / 2, cy + Math.sin(ang) * len / 2);
    }
    if (!grad) return null;
    for (const s of stops) {
      try {
        grad.addColorStop(s.pos, s.color);
      } catch (e) {
      }
    }
    return grad;
  }
  static _fontOf(style) {
    return `${style.fontStyle === "normal" ? "" : style.fontStyle + " "}${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  }
  /** Word-wrap `text` to `maxWidth` under the current ctx font. */
  static _wrapLines(ctx, text, maxWidth) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const w of words) {
      const trial = line ? line + " " + w : w;
      if (ctx.measureText(trial).width > maxWidth && line) {
        lines.push(line);
        line = w;
      } else line = trial;
    }
    if (line) lines.push(line);
    return lines;
  }
  /** Draw an element's text inside its own CONTENT box (border box
   *  minus border + padding — so the lower-third's accent bar and
   *  padding are honoured), with its computed font, colour,
   *  letter-spacing, alignment and line-height. */
  static _paintTextEl(ctx, cs, el) {
    if (!el) return;
    const style = cs(el);
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const text = (el.textContent || "").trim();
    if (!text) return;
    const left = rect.left + (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.paddingLeft) || 0);
    const right = rect.right - (parseFloat(style.borderRightWidth) || 0) - (parseFloat(style.paddingRight) || 0);
    const top = rect.top + (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.paddingTop) || 0);
    const height = rect.height - (parseFloat(style.borderTopWidth) || 0) - (parseFloat(style.borderBottomWidth) || 0) - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
    const width = right - left;
    if (width <= 0 || height <= 0) return;
    let shown = text;
    if (style.textTransform === "uppercase") shown = shown.toUpperCase();
    else if (style.textTransform === "lowercase") shown = shown.toLowerCase();
    ctx.save();
    ctx.font = this._fontOf(style);
    try {
      ctx.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
    } catch (e) {
    }
    ctx.fillStyle = style.color;
    const align = style.textAlign;
    ctx.textAlign = align === "left" ? "left" : align === "right" ? "right" : "center";
    ctx.textBaseline = "top";
    const fontSize = parseFloat(style.fontSize) || 16;
    const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.4;
    const lines = this._wrapLines(ctx, shown, width);
    const totalH = lines.length * lineHeight;
    let y = top + Math.max(0, (height - totalH) / 2);
    const x = ctx.textAlign === "left" ? left : ctx.textAlign === "right" ? right : left + width / 2;
    for (const ln of lines) {
      ctx.fillText(ln, x, y);
      y += lineHeight;
    }
    ctx.restore();
  }
  static _paintStage(ctx, cs, stage) {
    const rect = stage.getBoundingClientRect();
    const style = cs(stage);
    const grad = this._gradientFrom(ctx, style.backgroundImage, rect);
    ctx.fillStyle = grad || style.backgroundColor || "#050b1a";
    ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
    const inner = stage.querySelector(".verse-stage-inner");
    if (inner) {
      const ig = this._gradientFrom(ctx, cs(inner).backgroundImage, rect);
      if (ig) {
        ctx.fillStyle = ig;
        ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
      }
    }
    const refRow = stage.querySelector(".verse-stage-ref");
    if (refRow) {
      refRow.querySelectorAll(".verse-stage-rule").forEach((rule) => {
        const rr = rule.getBoundingClientRect();
        if (rr.width > 0) {
          ctx.fillStyle = cs(rule).backgroundColor;
          ctx.globalAlpha = Number(cs(rule).opacity || 1);
          ctx.fillRect(rr.left, rr.top, rr.width, Math.max(1, rr.height));
          ctx.globalAlpha = 1;
        }
      });
      this._paintTextEl(ctx, cs, refRow.querySelector(".verse-stage-ref-text"));
    }
    const textEl = stage.querySelector(".verse-stage-text");
    if (textEl) {
      const ts = cs(textEl);
      const bw = parseFloat(ts.borderLeftWidth) || 0;
      if (bw > 0 && ts.borderLeftStyle !== "none") {
        const tr = textEl.getBoundingClientRect();
        ctx.fillStyle = ts.borderLeftColor;
        ctx.fillRect(tr.left, tr.top, bw, tr.height);
      }
      this._paintTextEl(ctx, cs, textEl);
    }
    this._paintTextEl(ctx, cs, stage.querySelector(".verse-stage-version"));
  }
  static _paintTitleText(ctx, cs, doc) {
    const eyebrow = doc.querySelector("#screen-eyebrow");
    if (eyebrow && cs(eyebrow).display !== "none") this._paintTextEl(ctx, cs, eyebrow);
    this._paintTextEl(ctx, cs, doc.querySelector("#screen-title"));
    this._paintTextEl(ctx, cs, doc.querySelector("#screen-text"));
  }
  static _paintTicker(ctx, cs, doc) {
    const bar = doc.querySelector("#ticker-bar");
    if (!bar || cs(bar).display === "none") return;
    const rect = bar.getBoundingClientRect();
    const style = cs(bar);
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
    const bt = parseFloat(style.borderTopWidth) || 0;
    if (bt > 0) {
      ctx.fillStyle = style.borderTopColor;
      ctx.fillRect(rect.left, rect.top, rect.width, bt);
    }
    bar.querySelectorAll(".ticker-chunk").forEach((chunk) => {
      const cr = chunk.getBoundingClientRect();
      if (cr.right < 0 || cr.left > RECORDING_WIDTH) return;
      const st = cs(chunk);
      ctx.save();
      ctx.font = this._fontOf(st);
      ctx.fillStyle = st.color;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(chunk.textContent || "", cr.left, cr.top + cr.height / 2);
      ctx.restore();
    });
  }
  static _paintAlert(ctx, cs, doc) {
    const el = doc.querySelector("#alert-overlay");
    if (!el || cs(el).display === "none") return;
    const style = cs(el);
    const rect = el.getBoundingClientRect();
    ctx.save();
    ctx.fillStyle = style.backgroundColor;
    const radius = parseFloat(style.borderTopLeftRadius) || 0;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(rect.left, rect.top, rect.width, rect.height, radius);
    else ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.fill();
    const bw = parseFloat(style.borderTopWidth) || 0;
    if (bw > 0) {
      ctx.strokeStyle = style.borderTopColor;
      ctx.lineWidth = bw;
      ctx.stroke();
    }
    ctx.restore();
    this._paintTextEl(ctx, cs, el.querySelector(".alert-badge"));
    this._paintTextEl(ctx, cs, el.querySelector("#alert-text"));
  }
  static _teardownSurface() {
    if (this._paintTimer) {
      clearTimeout(this._paintTimer);
      this._paintTimer = null;
    }
    if (this._iframe) {
      try {
        ProgramVideoBridge.unregisterOutputWindow("recorder");
      } catch (e) {
      }
      try {
        this._iframe.remove();
      } catch (e) {
      }
      this._iframe = null;
    }
    this._canvas = null;
    this._ctx = null;
  }
  /**
   * Start recording in the given mode ('program' | 'live' |
   * 'screen'). Callers that must not interrupt the operator
   * (auto-record on stream) pass 'program' directly — the full
   * Program output, no picker.
   *
   * audioChoice ('system' | 'microphone' | 'off') applies to the
   * Program paths: undefined means the default (the operator's
   * selected listening source). A menu preview monitor for the
   * same choice is adopted, so the sound never blips between the
   * menu and the recording. Audio failure NEVER fails the start:
   * the recording proceeds with the picture, audioIncluded stays
   * false and audioNotice says why, in plain words.
   */
  static async start(mode = "program", audioChoice = void 0) {
    if (this.isRecording) return true;
    if (!PlanService.hasFeature("studio_record")) {
      throw new Error(PlanService.upgradeMessage("studio_record"));
    }
    if (typeof MediaRecorder === "undefined") {
      throw new Error("This browser cannot record (no MediaRecorder support).");
    }
    this.mode = mode === "screen" ? "screen" : mode === "live" ? "live" : "program";
    this.videoSkipped = false;
    this.audioIncluded = false;
    this.audioCleanupFallback = false;
    this.audioNotice = null;
    this.audioDropped = false;
    this.audioDroppedParts = [];
    this._audioDropNoted = false;
    if (this.mode === "screen") {
      if (DesktopBridge.isDesktop()) {
        this.stream = await DesktopBridge.getScreenShareStream();
        if (!this.stream) {
          this.mode = null;
          throw new Error("No screen or window was chosen to record.");
        }
      } else if (!navigator.mediaDevices?.getDisplayMedia) {
        this.mode = null;
        throw new Error("This browser cannot capture the screen (no display capture support).");
      } else {
        this.stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      }
      const track = this.stream.getVideoTracks()[0];
      if (track) track.addEventListener("ended", () => {
        if (this.isRecording) this.stop();
      });
      this.audioChoice = null;
      this.audioIncluded = this.stream.getAudioTracks().length > 0;
      this.audioState = this.audioIncluded ? "live" : "off";
      this._emitAudio();
    } else {
      if (typeof HTMLCanvasElement === "undefined" || !HTMLCanvasElement.prototype.captureStream) {
        this.mode = null;
        throw new Error("This browser cannot record the Program output (no canvas capture support).");
      }
      this._buildSurface(this.mode === "program");
      await new Promise((r) => setTimeout(r, 120));
      const videoStream = this._canvas.captureStream(30);
      const choice = audioChoice === void 0 ? this.defaultAudioChoice() : audioChoice;
      this.audioChoice = choice;
      let audioTrack = null;
      if (choice !== "off") {
        let monitor = null;
        if (this._audio && this._audioMonitorChoice === choice) {
          monitor = this._audio;
          this._audioPreviewing = false;
        } else {
          if (this._audio) this._disposeAudio();
          monitor = await this._startAudioMonitor(choice);
        }
        if (monitor && monitor.outputStream) {
          audioTrack = monitor.outputStream.getAudioTracks()[0] || null;
        }
        if (audioTrack) {
          this.audioIncluded = true;
          this._syncAudioFromMonitor();
          if (monitor.cleanupFallback) {
            eventBus.emit("toast:notify", {
              type: "warning",
              title: "Sound Cleanup Could Not Start",
              message: "Sound cleanup could not run on this device, so this recording\u2019s sound is just as it comes \u2014 the fan and room noise stay in it."
            });
          }
        } else {
          this.audioIncluded = false;
          this.audioState = "unavailable";
          this.audioLevel = 0;
          this.audioCleanupFallback = false;
          this.audioNotice = choice === "system" ? "Recording without sound: this computer's sound could not be captured." : "Recording without sound: the microphone could not be opened.";
          this._emitAudio();
        }
      } else {
        if (this._audio) this._disposeAudio();
        this.audioState = "off";
        this.audioLevel = 0;
        this.audioCleanupFallback = false;
        this._emitAudio();
      }
      const tracks = [...videoStream.getVideoTracks()];
      if (audioTrack) tracks.push(audioTrack);
      this.stream = new MediaStream(tracks);
    }
    this.chunks = [];
    this._segmentIndex = 0;
    this._segmentBytes = 0;
    this._rollingOver = false;
    this._fileStamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
    try {
      this._startRecorderOnStream();
    } catch (e) {
      this.stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch (err) {
        }
      });
      this.stream = null;
      this._teardownSurface();
      this._disposeAudio();
      this.audioIncluded = false;
      this.audioState = "off";
      this.audioLevel = 0;
      this.audioCleanupFallback = false;
      this.mode = null;
      throw e;
    }
    this.startedAt = Date.now();
    this._finished = false;
    this._armSegmentTimer();
    this._emitState(true);
    return true;
  }
  /** Create + start the MediaRecorder on the already-live stream.
   *  Used by start() and again at every segment rollover. */
  static _startRecorderOnStream() {
    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"].find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch (e) {
        return false;
      }
    }) || "";
    this.recorder = new MediaRecorder(this.stream, mime ? { mimeType: mime } : void 0);
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) {
        this.chunks.push(e.data);
        this._segmentBytes += e.data.size;
        if (this._segmentBytes >= RECORDING_SEGMENT_MAX_BYTES) this._rolloverSegment();
      }
    };
    this.recorder.onstop = () => this._finish();
    this.recorder.start(1e3);
  }
  static _armSegmentTimer() {
    this._clearSegmentTimer();
    this._segmentTimer = setTimeout(() => this._rolloverSegment(), RECORDING_SEGMENT_MS);
  }
  static _clearSegmentTimer() {
    if (this._segmentTimer) {
      clearTimeout(this._segmentTimer);
      this._segmentTimer = null;
    }
  }
  /**
   * Roll the running recorder over into its next segment: the
   * finished segment is delivered as its own complete file and a
   * fresh recorder continues on the same stream — the capture
   * surface/stream are untouched and recording state never emits
   * off, so the operator's only sign is another file arriving. If a
   * real stop wins the race it owns the chunks (via _finish) and
   * the rollover aborts without saving or restarting anything.
   */
  static _rolloverSegment() {
    if (!this.isRecording || this._rollingOver || this._finished) return;
    this._rollingOver = true;
    this._clearSegmentTimer();
    const rec = this.recorder;
    rec.onstop = () => {
      this._rollingOver = false;
      if (this._finished) return;
      const segmentChunks = this.chunks;
      const segmentType = rec.mimeType || "video/webm";
      this.chunks = [];
      this._segmentBytes = 0;
      this._segmentIndex++;
      try {
        this._startRecorderOnStream();
        this._armSegmentTimer();
      } catch (e) {
        this.chunks = segmentChunks;
        this._finish();
        return;
      }
      this._deliver(segmentChunks, segmentType, this._segmentIndex);
    };
    try {
      rec.stop();
    } catch (e) {
      this._rollingOver = false;
      this._armSegmentTimer();
    }
  }
  /** Deliver chunks as one file — named …-partNN when it is one
   *  segment of a longer recording (partNumber 0 = single file,
   *  the original name). Desktop saves through the native dialog;
   *  the web downloads silently. */
  static _deliver(chunks, type, partNumber) {
    if (!chunks.length) return;
    const ext = type.includes("mp4") ? "mp4" : "webm";
    const part = partNumber ? `-part${String(partNumber).padStart(2, "0")}` : "";
    const blob = new Blob(chunks, { type });
    const fileName = `scrinus-recording-${this._fileStamp}${part}.${ext}`;
    if (DesktopBridge.isDesktop()) {
      this._saveToDisk(blob, fileName);
    } else {
      this._downloadBlob(blob, fileName);
    }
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
    this._clearSegmentTimer();
    const wasRecording = !!this.recorder;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this._teardownSurface();
    this._disposeAudio();
    this.audioIncluded = false;
    this.audioState = "off";
    this.audioLevel = 0;
    this.audioChoice = null;
    this._emitAudio();
    if (wasRecording && this.chunks.length) {
      const type = this.recorder.mimeType || "video/webm";
      this._deliver(this.chunks, type, this._segmentIndex > 0 ? this._segmentIndex + 1 : 0);
    }
    this.recorder = null;
    this.chunks = [];
    this._segmentBytes = 0;
    this._segmentIndex = 0;
    this._fileStamp = null;
    this.mode = null;
    this._emitState(false);
  }
  /** The web delivery: an ordinary browser download of the file. */
  static _downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4e3);
  }
  /**
   * The desktop delivery (fire-and-forget from _finish, which stays
   * synchronous): hand the bytes to the shell's native save dialog.
   * Saved → the operator is told the real path. Cancelled/failed →
   * the browser download runs instead, so the take survives either
   * way.
   */
  static async _saveToDisk(blob, fileName) {
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const res = await DesktopBridge.saveRecordingFile(fileName, bytes);
      if (res.saved) {
        eventBus.emit("toast:notify", {
          type: "success",
          title: "Recording Saved",
          message: `Saved to ${res.path}`
        });
        return;
      }
    } catch (e) {
    }
    this._downloadBlob(blob, fileName);
  }
};

export {
  ProgramRecorder
};

/**
 * SCRINUS Record Audio — the capture path that gives Program
 * recordings a sound track (owner directive, 2026-12-07: "Add the
 * program audio stream"; sound cleanup added the same day: "Also
 * add a noise reduction and filter").
 *
 * Until now the Program paths were video-only because there was no
 * program audio mix to tap: the Studio mixer is a state surface
 * (faders and mutes are values, not a WebAudio graph). This module
 * does NOT rebuild the mixer. It is a capture path: it takes ONE
 * source the operator chose — this computer's sound (the loopback /
 * display-audio capture) or the microphone — and runs it through a
 * small, fixed chain. With SOUND CLEANUP on (the default), the
 * chain is:
 *
 *     source → high-pass ×2 → gate → compressor → gain → analyser
 *            → MediaStreamDestination
 *
 * - The HIGH-PASS pair (two cascaded biquads at 80 Hz, 24 dB/oct)
 *   takes out what lives under a voice: fan rumble, desk thumps,
 *   mains hum. 80 Hz is the speech default — a preacher's voice
 *   keeps everything that makes it warm and loses the room's floor.
 * - The NOISE GATE watches the signal AFTER the high-pass (a
 *   follower on the tick, below) and pulls the gain down to
 *   GATE_FLOOR whenever the room falls under the close threshold,
 *   so the silences between sentences are actually quiet — hiss,
 *   fan and crowd-murmur floor drop ~26 dB instead of printing
 *   through the whole recording. It opens fast on speech and
 *   holds briefly through word gaps so it never chops a sentence.
 * - The COMPRESSOR is light (2.2:1 over a soft knee): it steadies
 *   the distance between a shouted "amen" and a soft prayer and
 *   takes the harsh edge off peaks. It is not a loudness maximiser.
 * - The GAIN after it is conservative (RECORD_AUDIO_GAIN) so a hot
 *   source does not slam the recording into clipping, and the
 *   Studio mixer's mute for the microphone (Pulpit / Master) can
 *   drive it to zero — see ProgramRecorder.setMixerMuted.
 * - The ANALYSER sits AFTER everything, so the level the operator
 *   sees is the level actually being recorded (post-cleanup,
 *   post-gain, post-mute).
 *
 * With cleanup OFF the chain is exactly the original one —
 * source → gain → analyser → destination — no nodes in between,
 * nothing re-voiced: the sound is recorded as it comes.
 *
 * CLEANUP FAILURE DISCIPLINE: if any cleanup node cannot be built
 * in the running environment, the monitor falls back to the plain
 * chain and sets `cleanupFallback` — capture never breaks for the
 * sake of cleanup, and ProgramRecorder tells the operator in the
 * audio menu's status line (and a toast at record start) that the
 * sound is being recorded as it comes.
 *
 * State machine (the honesty contract): 'live' (signal present),
 * 'silent' (a track exists but no signal above the floor for
 * SILENCE_MS — a muted desk, a paused video, a dead cable),
 * 'dropped' (the track ended mid-recording — device unplugged,
 * share stopped). There is no state in which the recording quietly
 * has no sound: ProgramRecorder surfaces every one of these to the
 * operator at record start and while recording.
 *
 * SILENCE IS JUDGED BEFORE THE GATE. With cleanup on, the state
 * machine reads the tap taken after the high-pass but BEFORE the
 * gate — so a gate holding a quiet room down can never make the
 * app cry AUDIO SILENT: a room whose own noise sits between the
 * gate's close threshold and the silence floor reads 'live' with a
 * resting meter (live, but quiet — the cleanup is doing its job),
 * and 'silent' is reserved for a source that is genuinely
 * producing nothing recordable. With cleanup off there is no gate
 * to fool anything and the judgement reads the main analyser,
 * exactly as the original chain did. (While the Studio mixer
 * mutes the microphone the judgement also reads the recorded
 * signal in both modes — a muted mic records nothing, whatever
 * the room is doing, and the marker keeps saying so.)
 *
 * The class is dependency-injected at exactly the platform seams
 * (AudioContext factory, clock) so the smoke suite can drive the
 * state machine in Node with fakes; in the app it uses the real
 * window.AudioContext. Nothing here knows about the DOM UI.
 */

export const RECORD_AUDIO_GAIN = 0.8;
/** RMS below this (on the post-gain signal) counts as silence. */
export const RECORD_AUDIO_SILENCE_RMS = 0.004;
/** RMS below this on the RAW tap (pre-gate, post-high-pass, cleanup
 *  on) counts as silence — the post-gain floor re-based to the raw
 *  signal (0.004 / 0.8). Judging pre-gate is what keeps a gated
 *  quiet room reading 'live'; see the header. */
export const RECORD_AUDIO_RAW_SILENCE_RMS = 0.005;
/** How long the signal must stay under the floor before the state
 *  flips to 'silent' — long enough that a pause between sentences
 *  or songs never trips it. */
export const RECORD_AUDIO_SILENCE_MS = 3000;
/** Sound cleanup: high-pass corner. Two cascaded biquads at this
 *  corner give 24 dB/octave under the voice. */
export const RECORD_AUDIO_CLEANUP_HIGHPASS_HZ = 80;
/** Gate thresholds, RMS on the post-high-pass tap. Speech at a
 *  pulpit mic sits far above these; a room's hiss/fan floor sits
 *  below the close line. Hysteresis (open > close) plus the hold
 *  keep the gate from chattering inside a word. */
export const RECORD_AUDIO_GATE_OPEN_RMS = 0.014;
export const RECORD_AUDIO_GATE_CLOSE_RMS = 0.009;
/** Where the gate rests when closed — pulled down, not slammed
 *  shut (≈ −26 dB), so a soft voice that trips it is ducked, never
 *  deleted, and the gate's own motion stays inaudible. */
export const RECORD_AUDIO_GATE_FLOOR = 0.05;
/** How long the signal may stay under the close threshold before
 *  the gate rests — covers the gaps inside a sentence. */
export const RECORD_AUDIO_GATE_HOLD_MS = 200;
const TICK_MS = 125;

export class RecordAudioMonitor {
  constructor(opts = {}) {
    this._createContext = typeof opts.createContext === 'function' ? opts.createContext : null;
    this._silenceMs = typeof opts.silenceMs === 'number' ? opts.silenceMs : RECORD_AUDIO_SILENCE_MS;
    this._silenceRms = typeof opts.silenceRms === 'number' ? opts.silenceRms : RECORD_AUDIO_SILENCE_RMS;
    this._now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    /** Sound cleanup requested for this monitor (the operator's
     *  remembered preference, passed in by ProgramRecorder). */
    this.cleanupRequested = opts.cleanup !== false;
    /** Cleanup actually in the chain, and the fallback flag the
     *  recorder surfaces when it was requested but could not be
     *  built in this environment. */
    this.cleanupActive = false;
    this.cleanupFallback = false;
    this.ctx = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.analyser = null;
    this.destination = null;
    /** Cleanup-stage nodes (null when cleanup is off/fell back). */
    this.highPassNodes = null;
    this.gateNode = null;
    this.compressorNode = null;
    this.gateAnalyser = null;
    this.sourceStream = null;
    this.track = null;
    /** 'off' | 'live' | 'silent' | 'dropped' */
    this.state = 'off';
    /** Display level 0..1 (post-everything RMS, scaled for the meter). */
    this.level = 0;
    this.muted = false;
    this._silentSince = null;
    this._gateLastLoud = 0;
    this._timer = null;
    this._listeners = new Set();
    this._disposed = false;
    this._onTrackEnded = () => this._markDropped();
  }

  /** Subscribe to state/level changes. Returns an unsubscribe fn. */
  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    this._listeners.forEach((fn) => { try { fn(this); } catch (e) { /* listener errors must not break capture */ } });
  }

  _defaultContext() {
    const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!AC) return null;
    try { return new AC(); } catch (e) { return null; }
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
    if (!sourceStream || typeof sourceStream.getAudioTracks !== 'function') return false;
    const track = sourceStream.getAudioTracks()[0];
    if (!track) return false;
    const ctx = this._createContext ? this._createContext() : this._defaultContext();
    if (!ctx) return false;
    try {
      this.ctx = ctx;
      if (typeof ctx.resume === 'function' && ctx.state === 'suspended') { ctx.resume().catch(() => {}); }
      this.sourceStream = sourceStream;
      this.track = track;
      this.sourceNode = ctx.createMediaStreamSource(sourceStream);
      this.gainNode = ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : RECORD_AUDIO_GAIN;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.destination = ctx.createMediaStreamDestination();
      // The node feeding the gain stage: the source itself, or the
      // cleanup chain when it built. Cleanup is attempted as one
      // piece — any failure discards the whole stage (see header).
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
      if (typeof track.addEventListener === 'function') {
        track.addEventListener('ended', this._onTrackEnded);
      }
      this.state = track.readyState === 'ended' ? 'dropped' : 'live';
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
      if (typeof ctx.createBiquadFilter !== 'function' || typeof ctx.createDynamicsCompressor !== 'function') {
        return null;
      }
      const hp1 = ctx.createBiquadFilter();
      hp1.type = 'highpass';
      hp1.frequency.value = RECORD_AUDIO_CLEANUP_HIGHPASS_HZ;
      hp1.Q.value = 0.7071;
      const hp2 = ctx.createBiquadFilter();
      hp2.type = 'highpass';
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
      // Best-effort: unhook any partial stage so the plain chain
      // the caller builds next is the only path to the gain.
      try { this.sourceNode.disconnect(); } catch (err) { /* nothing connected yet */ }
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
      if (this.gainNode.gain && typeof this.gainNode.gain.setTargetAtTime === 'function') {
        this.gainNode.gain.setTargetAtTime(target, this.ctx.currentTime || 0, 0.03);
      } else if (this.gainNode.gain) {
        this.gainNode.gain.value = target;
      }
    } catch (e) { /* a stuck gain is a stuck gain; capture continues */ }
    this._emit();
  }

  /** Move the gate toward a target with the given time constant —
   *  fast in (speech onsets survive), slow out (no chatter). */
  _setGate(target, tau) {
    if (!this.gateNode || !this.ctx) return;
    const param = this.gateNode.gain;
    if (!param) return;
    if (Math.abs((param.value || 0) - target) < 0.001) return;
    try {
      if (typeof param.setTargetAtTime === 'function') {
        param.setTargetAtTime(target, this.ctx.currentTime || 0, tau);
      } else {
        param.value = target;
      }
    } catch (e) { /* a stuck gate is a stuck gate; capture continues */ }
  }

  _markDropped() {
    if (this._disposed || this.state === 'dropped') return;
    this.state = 'dropped';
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
    } catch (e) { return 0; }
  }

  _tick() {
    if (this._disposed || !this.analyser) return;
    if (this.track && this.track.readyState === 'ended') { this._markDropped(); return; }
    const now = this._now();
    // The meter always reads the PROCESSED signal — what is
    // actually being recorded, cleanup, gain and mute included.
    const outRms = this._rmsOf(this.analyser);
    const prevLevel = this.level;
    const prevState = this.state;
    this.level = Math.max(0, Math.min(1, outRms * 3));
    // The gate follower runs on the post-high-pass tap (when
    // cleanup is in the chain): open fast on real sound, rest at
    // the floor once the room has stayed under the close line past
    // the hold. Rumble the filters already removed cannot hold
    // the gate open.
    const tapRms = this.cleanupActive && this.gateAnalyser ? this._rmsOf(this.gateAnalyser) : null;
    if (tapRms !== null) {
      if (tapRms >= RECORD_AUDIO_GATE_OPEN_RMS) {
        this._gateLastLoud = now;
        this._setGate(1, 0.008);
      } else if (tapRms < RECORD_AUDIO_GATE_CLOSE_RMS && now - this._gateLastLoud >= RECORD_AUDIO_GATE_HOLD_MS) {
        this._setGate(RECORD_AUDIO_GATE_FLOOR, 0.15);
      }
    }
    // Silence is judged pre-gate (see header): on the raw tap when
    // cleanup is in the chain, else on the main analyser as the
    // original chain judged it. The one exception is the mixer
    // mute: a muted microphone records nothing whatever the room
    // is doing, so while muted the judgement reads the recorded
    // (post-gain) signal, exactly as it did before cleanup.
    const judgeOnTap = tapRms !== null && !this.muted;
    const judgeRms = judgeOnTap ? tapRms : outRms;
    const judgeFloor = judgeOnTap ? RECORD_AUDIO_RAW_SILENCE_RMS : this._silenceRms;
    if (judgeRms >= judgeFloor) {
      this._silentSince = null;
      if (this.state !== 'dropped') this.state = 'live';
    } else if (this.state === 'live') {
      if (this._silentSince === null) this._silentSince = now;
      else if (now - this._silentSince >= this._silenceMs) this.state = 'silent';
    }
    if (this.state !== prevState || Math.abs(this.level - prevLevel) > 0.02) this._emit();
  }

  /** Stop the source tracks and close the context. Idempotent. */
  dispose() {
    this._disposed = true;
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    if (this.track && typeof this.track.removeEventListener === 'function') {
      try { this.track.removeEventListener('ended', this._onTrackEnded); } catch (e) { /* already gone */ }
    }
    if (this.sourceStream && typeof this.sourceStream.getTracks === 'function') {
      this.sourceStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* already ended */ } });
    }
    if (this.ctx && typeof this.ctx.close === 'function') {
      try { const p = this.ctx.close(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch (e) { /* already closed */ }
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
    this.state = 'off';
    this.level = 0;
    this._silentSince = null;
    this._gateLastLoud = 0;
  }
}

/**
 * SCRINUS Record Audio — the capture path that gives Program
 * recordings a sound track (owner directive, 2026-12-07: "Add the
 * program audio stream").
 *
 * Until now the Program paths were video-only because there was no
 * program audio mix to tap: the Studio mixer is a state surface
 * (faders and mutes are values, not a WebAudio graph). This module
 * does NOT rebuild the mixer. It is a capture path: it takes ONE
 * source the operator chose — this computer's sound (the loopback /
 * display-audio capture) or the microphone — and runs it through a
 * small, fixed chain:
 *
 *     source stream → GainNode → AnalyserNode → MediaStreamDestination
 *
 * - The GAIN is conservative (RECORD_AUDIO_GAIN) so a hot source
 *   does not slam the recording into clipping, and the Studio
 *   mixer's mute for the microphone (Pulpit / Master) can drive it
 *   to zero — see ProgramRecorder.setMixerMuted.
 * - The ANALYSER sits AFTER the gain, so the level the operator
 *   sees is the level actually being recorded (post-gain,
 *   post-mute), and silence is judged on the recorded signal, not
 *   on the raw source.
 * - The DESTINATION's stream is the audio half of the recording's
 *   combined MediaStream.
 *
 * State machine (the honesty contract): 'live' (signal present),
 * 'silent' (a track exists but no signal above the floor for
 * SILENCE_MS — a muted desk, a paused video, a dead cable),
 * 'dropped' (the track ended mid-recording — device unplugged,
 * share stopped). There is no state in which the recording quietly
 * has no sound: ProgramRecorder surfaces every one of these to the
 * operator at record start and while recording.
 *
 * The class is dependency-injected at exactly the platform seams
 * (AudioContext factory, clock) so the smoke suite can drive the
 * state machine in Node with fakes; in the app it uses the real
 * window.AudioContext. Nothing here knows about the DOM UI.
 */

export const RECORD_AUDIO_GAIN = 0.8;
/** RMS below this (on the post-gain signal) counts as silence. */
export const RECORD_AUDIO_SILENCE_RMS = 0.004;
/** How long the signal must stay under the floor before the state
 *  flips to 'silent' — long enough that a pause between sentences
 *  or songs never trips it. */
export const RECORD_AUDIO_SILENCE_MS = 3000;
const TICK_MS = 125;

export class RecordAudioMonitor {
  constructor(opts = {}) {
    this._createContext = typeof opts.createContext === 'function' ? opts.createContext : null;
    this._silenceMs = typeof opts.silenceMs === 'number' ? opts.silenceMs : RECORD_AUDIO_SILENCE_MS;
    this._silenceRms = typeof opts.silenceRms === 'number' ? opts.silenceRms : RECORD_AUDIO_SILENCE_RMS;
    this._now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    this.ctx = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.analyser = null;
    this.destination = null;
    this.sourceStream = null;
    this.track = null;
    /** 'off' | 'live' | 'silent' | 'dropped' */
    this.state = 'off';
    /** Display level 0..1 (post-gain RMS, scaled for the meter). */
    this.level = 0;
    this.muted = false;
    this._silentSince = null;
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
   * — the caller then records video-only and says so.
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
      this.sourceNode.connect(this.gainNode);
      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.destination);
      if (typeof track.addEventListener === 'function') {
        track.addEventListener('ended', this._onTrackEnded);
      }
      this.state = track.readyState === 'ended' ? 'dropped' : 'live';
      this._silentSince = null;
      this._timer = setInterval(() => this._tick(), TICK_MS);
      this._emit();
      return true;
    } catch (e) {
      this.dispose();
      return false;
    }
  }

  /** The audio-only stream to merge into the recording. */
  get outputStream() {
    return this.destination ? this.destination.stream : null;
  }

  /** Drive the record gain from the Studio mixer's mute (the
   *  microphone path only — ProgramRecorder decides when this
   *  applies). Ramps instead of steps so a mid-recording mute does
   *  not click. */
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

  _markDropped() {
    if (this._disposed || this.state === 'dropped') return;
    this.state = 'dropped';
    this.level = 0;
    this._emit();
  }

  _tick() {
    if (this._disposed || !this.analyser) return;
    if (this.track && this.track.readyState === 'ended') { this._markDropped(); return; }
    let rms = 0;
    try {
      const arr = new Uint8Array(this.analyser.fftSize);
      this.analyser.getByteTimeDomainData(arr);
      let sum = 0;
      for (let i = 0; i < arr.length; i++) {
        const v = (arr[i] - 128) / 128;
        sum += v * v;
      }
      rms = Math.sqrt(sum / arr.length);
    } catch (e) { /* an unreadable analyser reads as silence */ }
    const prevLevel = this.level;
    const prevState = this.state;
    this.level = Math.max(0, Math.min(1, rms * 3));
    const now = this._now();
    if (rms >= this._silenceRms) {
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
    this.sourceStream = null;
    this.track = null;
    this.state = 'off';
    this.level = 0;
    this._silentSince = null;
  }
}

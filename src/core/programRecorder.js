/**
 * SCRINUS Program Recorder — the operator CHOOSES what Record
 * captures (owner directive, 2026-12-06; Full Program added
 * 2026-12-07). Clicking Record first asks, in-app (promptMode
 * below — a small flat menu at the Record button, never a browser
 * prompt):
 *
 *   • "Record full Program" (the default) — the FULL PROGRAM
 *     OUTPUT: camera/media video AND the presentation layer,
 *     composited exactly as the congregation sees them. The
 *     capture surface is the same audience output document as the
 *     slides-only path, built with its program-video receiver
 *     LIVE (PV_SURFACE) and registered with the ProgramVideoBridge
 *     as a frame target, so the surface holds the same picture
 *     the real output window holds; the painter draws the video
 *     layer between the slide layer and the ticker/alert overlays,
 *     mirroring the output document's own stacking. A video
 *     element whose pixels the browser will not let this page
 *     read (a cross-origin feed with no CORS grant — the phone
 *     feed in the split web deployment) is skipped frame by frame
 *     behind a scratch-canvas taint test, never painted: the
 *     recording keeps the slides and overlays for those frames
 *     and `videoSkipped` says so. In the desktop app the feed is
 *     same-origin and paints like everything else.
 *
 *   • "Record slides only" — the presentation layer alone (the
 *     pre-2026-12-07 "live screen"): verse stage / slide, ticker,
 *     alerts, blackouts, no camera picture. The lighter path, kept
 *     for modest machines. A hidden capture surface holds the
 *     AUDIENCE OUTPUT DOCUMENT itself (buildOutputDocumentHTML —
 *     the exact document openMainWindow writes for the
 *     congregation's screen). It syncs through the same
 *     'scrinus_display_bus' LIVE_STATE broadcasts the live store
 *     posts, so it always shows what is on air. Frames are painted
 *     to a canvas at the output resolution (1280x720) and
 *     canvas.captureStream feeds MediaRecorder. NO browser picker
 *     on this path, ever. (Painting reads the live document's own
 *     computed styles, geometry and text — colours, sizes and
 *     content can never drift from the output, because they ARE
 *     the output's. The browser's DOM-screenshot route, SVG
 *     foreignObject, taints any canvas it touches, so
 *     computed-style painting is the only in-page way to record
 *     this composition.)
 *
 *   • "Record full screen" — the operator's whole screen via the
 *     browser's display-capture picker. The picker is expected
 *     here: the operator chose this mode knowing it opens.
 *
 * AUDIO (owner directive, 2026-12-07: "Add the program audio
 * stream"): the Program paths now record SOUND as well as picture.
 * There is still no program audio MIX to tap — the Studio mixer is
 * a state surface, not a WebAudio graph — so the recording takes
 * the one source the operator chooses in the Record audio menu
 * (promptAudio below): THIS COMPUTER'S SOUND (the same loopback /
 * display-audio family the AI listener uses) or the MICROPHONE
 * (the device picked in Settings → Audio). The menu's default is
 * the operator's selected listening source (settings.audioSource).
 * The chosen source runs through the fixed capture chain in
 * recordAudio.js (conservative gain → analyser → destination) and
 * its track is merged with the canvas stream into ONE
 * MediaRecorder stream, so segment rollover carries sound and
 * picture together, unchanged. The audio menu runs a LIVE PREVIEW
 * of the chosen source — the operator sees the level move before
 * recording starts, and the same meter + state stay beside the
 * Record controls while recording.
 *
 * SOUND CLEANUP (owner directive, 2026-12-07: "Also add a noise
 * reduction and filter"): the audio menu carries one more choice —
 * Sound cleanup, on by default and remembered in settings
 * (recordAudioCleanup). On, the capture chain in recordAudio.js
 * first runs the source through a high-pass pair (fan rumble, desk
 * thumps, mains hum), a noise gate (the room's hiss floor drops
 * out of the silences) and a light compressor (loud and soft
 * voices steadied), and the microphone is additionally asked for
 * the platform's own noise suppression / echo cancellation /
 * automatic gain when it is opened. Off, the chain and the
 * microphone request are exactly the pre-cleanup ones — the sound
 * is recorded as it comes. If the cleanup stage cannot be built on
 * a device, the recording still happens without it and says so:
 * the menu's status line names it before the start, and a toast
 * names it at the start.
 *
 * The honesty contract: if the chosen source cannot be opened
 * (permission refused, no device, capture unsupported), or it
 * yields a silent track, or it stops mid-recording, the recording
 * proceeds with the picture and SAYS SO — audioNotice at start, a
 * persistent marker beside the Record controls while recording,
 * and a toast naming the part when a source drops mid-recording.
 * Nothing about a recording's sound is ever a silent surprise on
 * playback. The full-screen path still asks the browser for audio
 * with the capture, as it always has.
 *
 * SEGMENTS (endurance fix, 2026-12-06): a recording does NOT buffer
 * the whole service in memory any more. Every SEGMENT_MS (30 min) —
 * or sooner if the buffered segment passes SEGMENT_MAX_BYTES — the
 * running recorder is rolled over: the finished segment is delivered
 * as its own complete file (…-part01, …-part02, …) and a fresh
 * recorder continues on the same stream with no state-off blip, so
 * the REC readout never flickers. A crash or a flat battery can now
 * cost at most the current segment, never the whole service, and the
 * memory a recording holds is bounded by one segment. A recording
 * that never reaches a rollover keeps the original single-file name.
 * On the web each part is an ordinary silent download; in the
 * Windows app each part goes through the same save route as a
 * finished recording (the native dialog, pre-pointed at the Scrinus
 * Recordings folder) while the next segment is already recording.
 *
 * The finished file downloads to this device when stopped. Nothing
 * is uploaded anywhere. In the Windows desktop app the full-screen
 * source is picked in-app (the shell has no browser picker) and the
 * finished file saves through the native save dialog to a real
 * folder, with the browser download kept as the fallback if the
 * dialog is cancelled (PRD v1 §5.3). (History: the Record buttons once only ran
 * a timer and claimed a file had been saved — not true; the first
 * real version always opened the screen picker, which is what the
 * owner's choice menu now governs.)
 */
import { liveStore } from '../stores/liveStore.js';
import { appStore } from '../stores/appStore.js';
import { buildOutputDocumentHTML } from '../features/outputs/outputsView.js';
import { DesktopBridge } from './desktopBridge.js';
import { eventBus } from './eventBus.js';
import { PlanService } from './plans.js';
import { ProgramVideoBridge } from './programVideoBridge.js';
import { RecordAudioMonitor } from './recordAudio.js';

export const RECORDING_WIDTH = 1280;
export const RECORDING_HEIGHT = 720;
/** Segment rollover for long recordings — see the header note. */
export const RECORDING_SEGMENT_MS = 30 * 60 * 1000;
export const RECORDING_SEGMENT_MAX_BYTES = 512 * 1024 * 1024;
/** Paint cadence for the live-screen capture surface (its
 *  captureStream runs at 30fps and holds the last painted frame). */
const PAINT_INTERVAL_MS = 33;

export class ProgramRecorder {
  static recorder = null;
  static stream = null;
  static chunks = [];
  static startedAt = 0;
  static onStateChange = null;
  static _listeners = new Set();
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
  static _pvPaintable = new WeakMap();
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
  static audioState = 'off';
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
  static _audioListeners = new Set();
  /** The Studio mixer's mute for the microphone, pushed in by the
   *  Studio view (setMixerMuted) and applied to the mic capture. */
  static _mixerMuted = false;

  static get isRecording() {
    return !!this.recorder && this.recorder.state === 'recording';
  }

  /** Human label for the running mode, for REC readouts. */
  static modeLabel() {
    if (this.mode === 'screen') return 'Full Screen';
    if (this.mode === 'live') return 'Slides Only';
    return 'Full Program';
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
    this._audioListeners.forEach((fn) => { try { fn(this.audioState, this.audioLevel); } catch (e) { /* as above */ } });
  }

  /** The default Record audio choice: the operator's selected
   *  listening source (Settings → Audio) — 'system' (this
   *  computer's sound) when they listen that way, else the mic. */
  static defaultAudioChoice() {
    try {
      return appStore.getState().settings?.audioSource === 'system' ? 'system' : 'microphone';
    } catch (e) {
      return 'microphone';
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
    if (choice === 'system') return "this computer's sound";
    if (choice === 'microphone') return 'the microphone';
    return '';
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
    if (this._audio && this._audioMonitorChoice === 'microphone') {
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
      if (choice === 'microphone') {
        if (!navigator.mediaDevices?.getUserMedia) return null;
        let deviceId = '';
        try { deviceId = appStore.getState().settings?.audioInputDeviceId || ''; } catch (e) { /* default device */ }
        const platformCleanup = this.cleanupEnabled()
          ? { noiseSuppression: true, echoCancellation: true, autoGainControl: true }
          : {};
        if (deviceId) {
          try {
            return await navigator.mediaDevices.getUserMedia({ audio: { ...platformCleanup, deviceId: { exact: deviceId } } });
          } catch (e) { /* saved device unavailable — fall through to default */ }
        }
        if (this.cleanupEnabled()) {
          return await navigator.mediaDevices.getUserMedia({ audio: { ...platformCleanup } });
        }
        return await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      if (choice === 'system') {
        if (DesktopBridge.isDesktop()) {
          return await DesktopBridge.getSystemSoundStream();
        }
        if (!navigator.mediaDevices?.getDisplayMedia) return null;
        const shared = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        shared.getVideoTracks().forEach((t) => { try { t.stop(); } catch (e) { /* already ended */ } });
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
    if (this._audio.state === 'dropped' && this.isRecording && !this._audioDropNoted) {
      this._audioDropNoted = true;
      this.audioDropped = true;
      const part = this._segmentIndex + 1;
      if (!this.audioDroppedParts.includes(part)) this.audioDroppedParts.push(part);
      eventBus.emit('toast:notify', {
        type: 'warning',
        title: 'Recording Audio Lost',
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
      stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* already ended */ } });
      return null;
    }
    if (choice === 'microphone' && this._mixerMuted) monitor.setMuted(true);
    monitor.onChange(() => this._syncAudioFromMonitor());
    this._audio = monitor;
    this._audioMonitorChoice = choice;
    this._audioMonitorCleanup = cleanup;
    this._syncAudioFromMonitor();
    return monitor;
  }

  static _disposeAudio() {
    if (this._audio) {
      try { this._audio.dispose(); } catch (e) { /* already gone */ }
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
    if (choice === 'off') {
      this._disposeAudio();
      this.audioChoice = 'off';
      this.audioState = 'off';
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
      this.audioState = 'unavailable';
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
    this.audioState = 'off';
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
      const prev = document.querySelector('#scrinus-rec-audio-menu');
      if (prev) prev.remove();
      let choice = initialChoice === 'system' || initialChoice === 'off' ? initialChoice : 'microphone';
      let settled = false;
      const wrap = document.createElement('div');
      wrap.id = 'scrinus-rec-audio-menu';
      wrap.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.45);';
      const card = document.createElement('div');
      const width = 320;
      const left = anchorRect
        ? Math.max(8, Math.min(anchorRect.left, window.innerWidth - width - 8))
        : Math.round(window.innerWidth / 2 - width / 2);
      const top = anchorRect
        ? Math.max(8, anchorRect.top - 392)
        : Math.round(window.innerHeight / 2 - 196);
      card.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${width}px;max-height:calc(100vh - 16px);overflow-y:auto;background:#252529;border:1px solid #3a3a40;border-radius:8px;box-shadow:0 18px 50px rgba(0,0,0,0.6);padding:12px;color:#f2f4f7;font-family:inherit;box-sizing:border-box;`;
      card.innerHTML = `
        <div style="font-size:12px;font-weight:800;letter-spacing:0.06em;color:#c9ced4;margin:2px 4px 10px;">RECORD AUDIO FROM?</div>
        <button type="button" data-audio-choice="system" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">This computer's sound</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Everything this computer plays — sermon videos, music, the works — captured clean, not through the air.${DesktopBridge.isDesktop() ? '' : ' In the browser you will be asked to share the screen or tab playing the sound; only its sound is recorded.'}</span>
        </button>
        <button type="button" data-audio-choice="microphone" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">Microphone</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">The microphone picked in Settings → Audio — the preacher's mic, as the room hears it.</span>
        </button>
        <button type="button" data-audio-choice="off" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">No audio</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Picture only, like before.</span>
        </button>
        <button type="button" data-audio-cleanup="1" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:10px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">Sound cleanup — <span id="scrinus-rec-audio-cleanup-state" style="color:#53c8e8;">On</span></span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Takes the fan hum and room noise out from under the voice, quiets the silences between words, and steadies loud and soft voices. Turn it off to record the sound exactly as it comes.</span>
        </button>
        <div style="margin:2px 4px 10px;">
          <div style="height:8px;background:#1e1e22;border:1px solid #3a3a40;border-radius:4px;overflow:hidden;">
            <div id="scrinus-rec-audio-meter-fill" style="height:100%;width:0%;background:#4ade80;transition:width 120ms linear;"></div>
          </div>
          <div id="scrinus-rec-audio-status" style="font-size:11.5px;color:#a1a1aa;margin-top:6px;min-height:15px;">Getting the sound ready…</div>
        </div>
        <button type="button" data-audio-start="1" style="display:block;width:100%;background:#7f1d2d;border:1px solid #b91c1c;border-radius:6px;padding:10px 12px;cursor:pointer;color:#fff;font-size:13.5px;font-weight:700;">● Start recording</button>
        <button type="button" data-audio-cancel="1" style="display:block;width:100%;background:transparent;border:none;padding:7px;cursor:pointer;color:#8a8f98;font-size:12px;">Cancel</button>
      `;
      wrap.appendChild(card);
      document.body.appendChild(wrap);
      this._fitCardToViewport(card, top);
      const fill = card.querySelector('#scrinus-rec-audio-meter-fill');
      const status = card.querySelector('#scrinus-rec-audio-status');
      const paintSelection = () => {
        card.querySelectorAll('[data-audio-choice]').forEach((btn) => {
          const active = btn.dataset.audioChoice === choice;
          btn.style.borderColor = active ? '#53c8e8' : '#3a3a40';
          btn.style.background = active ? '#26262c' : '#1e1e22';
        });
      };
      const paintStatus = () => {
        if (!fill || !status) return;
        if (choice === 'off') {
          fill.style.width = '0%';
          status.textContent = 'No audio — this recording will be picture only.';
          return;
        }
        fill.style.width = `${Math.round((this.audioLevel || 0) * 100)}%`;
        fill.style.background = this.audioState === 'live' ? '#4ade80' : '#f59e0b';
        if (this.audioState === 'live') status.textContent = 'Sound is coming through — the bar moves with the sound that will be recorded.';
        else if (this.audioState === 'silent') status.textContent = 'No sound heard from this source yet — check that it is playing and not muted.';
        else if (this.audioState === 'unavailable') status.textContent = 'This source could not be opened. You can still record — the picture will have no sound.';
        else if (this.audioState === 'dropped') status.textContent = 'This source stopped. You can still record — the picture will have no sound.';
        else status.textContent = 'Getting the sound ready…';
        if (this.audioCleanupFallback && (this.audioState === 'live' || this.audioState === 'silent')) {
          status.textContent += ' Sound cleanup could not start on this device, so the sound is recorded as it comes.';
        }
        // The status text is the one part of this card that can
        // still GROW after the initial fit (it wraps to more lines
        // as the preview settles) — re-fit on every paint so the
        // card's foot can never creep back off-screen.
        this._fitCardToViewport(card, parseFloat(card.style.top) || top);
      };
      const cleanupStateEl = card.querySelector('#scrinus-rec-audio-cleanup-state');
      const cleanupBtn = card.querySelector('[data-audio-cleanup]');
      const paintCleanup = () => {
        const on = this.cleanupEnabled();
        if (cleanupStateEl) cleanupStateEl.textContent = on ? 'On' : 'Off';
        if (cleanupBtn) {
          cleanupBtn.style.borderColor = on ? '#53c8e8' : '#3a3a40';
          cleanupBtn.style.background = on ? '#26262c' : '#1e1e22';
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
      wrap.addEventListener('click', (e) => { if (e.target === wrap) done(null); });
      card.querySelectorAll('[data-audio-choice]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          choice = btn.dataset.audioChoice;
          paintSelection();
          paintStatus();
          await this.previewAudio(choice);
          paintStatus();
        });
      });
      cleanupBtn?.addEventListener('click', async () => {
        // Flip the remembered preference, then re-run the preview:
        // previewAudio rebuilds the capture chain whenever the
        // running monitor was built with the other setting, so the
        // meter the operator is watching is the chain that will
        // record.
        try { appStore.setSettings({ recordAudioCleanup: !this.cleanupEnabled() }); } catch (e) { /* preference stays as it was */ }
        paintCleanup();
        if (choice !== 'off') {
          await this.previewAudio(choice);
          paintStatus();
        }
      });
      card.querySelector('[data-audio-start]')?.addEventListener('click', () => done(choice));
      card.querySelector('[data-audio-cancel]')?.addEventListener('click', () => done(null));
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
      const prev = document.querySelector('#scrinus-rec-mode-menu');
      if (prev) prev.remove();
      const wrap = document.createElement('div');
      wrap.id = 'scrinus-rec-mode-menu';
      wrap.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.45);';
      const card = document.createElement('div');
      const width = 320;
      const left = anchorRect
        ? Math.max(8, Math.min(anchorRect.left, window.innerWidth - width - 8))
        : Math.round(window.innerWidth / 2 - width / 2);
      const top = anchorRect
        ? Math.max(8, anchorRect.top - 252)
        : Math.round(window.innerHeight / 2 - 126);
      card.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${width}px;max-height:calc(100vh - 16px);overflow-y:auto;background:#252529;border:1px solid #3a3a40;border-radius:8px;box-shadow:0 18px 50px rgba(0,0,0,0.6);padding:12px;color:#f2f4f7;font-family:inherit;box-sizing:border-box;`;
      card.innerHTML = `
        <div style="font-size:12px;font-weight:800;letter-spacing:0.06em;color:#c9ced4;margin:2px 4px 10px;">RECORD WHAT?</div>
        <button type="button" data-rec-mode="program" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">● Record full Program</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Everything on the Program output — camera video and slides together, exactly what the congregation sees. No picker. You choose the sound next. Long recordings save in 30-minute parts.</span>
        </button>
        <button type="button" data-rec-mode="live" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">Record slides only</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Just the presentation layer — scriptures, songs, slides, ticker and alerts, without the camera picture. Lighter on a slow computer. You choose the sound next.</span>
        </button>
        <button type="button" data-rec-mode="screen" style="display:block;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:10px 12px;cursor:pointer;color:#f2f4f7;">
          <span style="display:block;font-size:13.5px;font-weight:700;">Record full screen</span>
          <span style="display:block;font-size:11.5px;color:#a1a1aa;margin-top:2px;">Your whole screen — the browser will ask which screen or window to share.</span>
        </button>
        <button type="button" data-rec-mode="" style="display:block;width:100%;background:transparent;border:none;padding:7px;cursor:pointer;color:#8a8f98;font-size:12px;">Cancel</button>
      `;
      wrap.appendChild(card);
      document.body.appendChild(wrap);
      this._fitCardToViewport(card, top);
      const done = (val) => { wrap.remove(); resolve(val); };
      wrap.addEventListener('click', (e) => { if (e.target === wrap) done(null); });
      card.querySelectorAll('[data-rec-mode]').forEach((btn) => {
        btn.addEventListener('click', () => done(btn.dataset.recMode || null));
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
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('title', 'SCRINUS Program recording surface');
    iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${RECORDING_WIDTH}px;height:${RECORDING_HEIGHT}px;border:0;pointer-events:none;`;
    document.body.appendChild(iframe);
    iframe.srcdoc = buildOutputDocumentHTML(liveStore.getState(), { programSurface });
    this._iframe = iframe;
    if (programSurface && iframe.contentWindow) {
      ProgramVideoBridge.registerOutputWindow(iframe.contentWindow, 'recorder');
    }

    this._canvas = document.createElement('canvas');
    this._canvas.width = RECORDING_WIDTH;
    this._canvas.height = RECORDING_HEIGHT;
    this._ctx = this._canvas.getContext('2d');
    this._ctx.fillStyle = '#000';
    this._ctx.fillRect(0, 0, RECORDING_WIDTH, RECORDING_HEIGHT);

    const paint = () => {
      if (!this._iframe) return;
      this._paintFrame();
      this._paintTimer = setTimeout(paint, PAINT_INTERVAL_MS);
    };
    iframe.addEventListener('load', () => { this._paintFrame(); paint(); }, { once: true });
    // Fallback: if the load event raced us, start painting anyway.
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

      // Ground: the output document's body background.
      ctx.fillStyle = cs(doc.body).backgroundColor || '#0d1417';
      ctx.fillRect(0, 0, W, H);

      const box = doc.querySelector('#slide-box');
      if (box && box.classList.contains('blackout')) return; // blackout: the congregation sees black

      // Full Program mode: when the surface's program-video layer
      // is active it REPLACES the slide layer in the real output
      // (the document hides the slide box itself), so paint the
      // video layer instead of the slides — then the ticker and
      // alert overlays on top, exactly as the output stacks them.
      const pvPainted = this.mode === 'program' && this._paintProgramVideo(ctx, cs, doc);
      if (!pvPainted) {
        const stage = doc.querySelector('#screen-stage .verse-stage');
        if (stage && doc.body.classList.contains('scripture-mode')) {
          this._paintStage(ctx, cs, stage);
        } else {
          this._paintTitleText(ctx, cs, doc);
        }
      }
      this._paintTicker(ctx, cs, doc);
      this._paintAlert(ctx, cs, doc);
    } catch (e) { /* skip frame */ }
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
      doc.querySelector('#pv-canvas'),
      doc.querySelector('#pv-img'),
      doc.querySelector('#pv-video')
    ];
    for (const el of candidates) {
      if (!el) continue;
      const style = cs(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      // Readiness: an unloaded img / metadata-less video paints
      // nothing this frame — treat as inactive so the slide layer
      // shows until the feed has real pixels.
      if (el.tagName === 'IMG' && (!el.complete || !el.naturalWidth)) continue;
      if (el.tagName === 'VIDEO' && el.readyState < 2) continue;
      if (el.tagName !== 'CANVAS' && !this._pvElementPaintable(el)) {
        this.videoSkipped = true;
        return false;
      }
      ctx.save();
      try { if (style.filter && style.filter !== 'none') ctx.filter = style.filter; } catch (e) { /* older engines */ }
      const painted = this._drawFitted(ctx, el, rect, style.objectFit || 'contain');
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
    const src = el.currentSrc || el.src || '';
    const cached = this._pvPaintable.get(el);
    if (cached && cached.src === src) return cached.ok;
    let ok = false;
    try {
      const scratch = document.createElement('canvas');
      scratch.width = 4;
      scratch.height = 4;
      const sctx = scratch.getContext('2d');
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
    if (el.tagName === 'VIDEO') { sw = el.videoWidth; sh = el.videoHeight; }
    else if (el.tagName === 'IMG') { sw = el.naturalWidth; sh = el.naturalHeight; }
    else if (el.tagName === 'CANVAS') { sw = el.width; sh = el.height; }
    if (!sw || !sh) return false;
    if (fit === 'cover' || fit === 'contain') {
      const scale = fit === 'cover' ? Math.max(rect.width / sw, rect.height / sh) : Math.min(rect.width / sw, rect.height / sh);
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
    if (!bgImage || bgImage === 'none') return null;
    const stops = [];
    const stopRe = /(rgba?\([^)]+\)|#[0-9a-fA-F]{3,8})\s+(-?[\d.]+)%/g;
    let m;
    while ((m = stopRe.exec(bgImage)) !== null) stops.push({ color: m[1], pos: Math.max(0, Math.min(1, Number(m[2]) / 100)) });
    if (!stops.length) return null;
    let grad = null;
    if (bgImage.startsWith('radial-gradient')) {
      const at = bgImage.match(/at\s+([\d.]+)%\s+([\d.]+)%/);
      const cx = rect.left + rect.width * ((at ? Number(at[1]) : 50) / 100);
      const cy = rect.top + rect.height * ((at ? Number(at[2]) : 50) / 100);
      const sizeM = bgImage.match(/([\d.]+)%\s+([\d.]+)%\s+at/);
      const rx = sizeM ? rect.width * Number(sizeM[1]) / 100 : rect.width;
      const ry = sizeM ? rect.height * Number(sizeM[2]) / 100 : rect.height;
      grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    } else if (bgImage.startsWith('linear-gradient')) {
      const angM = bgImage.match(/linear-gradient\(\s*(-?[\d.]+)deg/);
      const ang = ((angM ? Number(angM[1]) : 180) - 90) * Math.PI / 180;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const len = Math.abs(rect.width * Math.cos(ang)) + Math.abs(rect.height * Math.sin(ang));
      grad = ctx.createLinearGradient(cx - Math.cos(ang) * len / 2, cy - Math.sin(ang) * len / 2, cx + Math.cos(ang) * len / 2, cy + Math.sin(ang) * len / 2);
    }
    if (!grad) return null;
    for (const s of stops) { try { grad.addColorStop(s.pos, s.color); } catch (e) { /* skip bad stop */ } }
    return grad;
  }

  static _fontOf(style) {
    return `${style.fontStyle === 'normal' ? '' : style.fontStyle + ' '}${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  }

  /** Word-wrap `text` to `maxWidth` under the current ctx font. */
  static _wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const w of words) {
      const trial = line ? line + ' ' + w : w;
      if (ctx.measureText(trial).width > maxWidth && line) { lines.push(line); line = w; }
      else line = trial;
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
    const text = (el.textContent || '').trim();
    if (!text) return;
    const left = rect.left + (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.paddingLeft) || 0);
    const right = rect.right - (parseFloat(style.borderRightWidth) || 0) - (parseFloat(style.paddingRight) || 0);
    const top = rect.top + (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.paddingTop) || 0);
    const height = rect.height - (parseFloat(style.borderTopWidth) || 0) - (parseFloat(style.borderBottomWidth) || 0)
      - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
    const width = right - left;
    if (width <= 0 || height <= 0) return;
    let shown = text;
    if (style.textTransform === 'uppercase') shown = shown.toUpperCase();
    else if (style.textTransform === 'lowercase') shown = shown.toLowerCase();
    ctx.save();
    ctx.font = this._fontOf(style);
    try { ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing; } catch (e) { /* older engines */ }
    ctx.fillStyle = style.color;
    const align = style.textAlign;
    ctx.textAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center';
    ctx.textBaseline = 'top';
    const fontSize = parseFloat(style.fontSize) || 16;
    const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.4;
    const lines = this._wrapLines(ctx, shown, width);
    const totalH = lines.length * lineHeight;
    let y = top + Math.max(0, (height - totalH) / 2);
    const x = ctx.textAlign === 'left' ? left : ctx.textAlign === 'right' ? right : left + width / 2;
    for (const ln of lines) { ctx.fillText(ln, x, y); y += lineHeight; }
    ctx.restore();
  }

  static _paintStage(ctx, cs, stage) {
    const rect = stage.getBoundingClientRect();
    const style = cs(stage);
    // Lower-third scrim lives on the inner wrapper; stage ground first.
    const grad = this._gradientFrom(ctx, style.backgroundImage, rect);
    ctx.fillStyle = grad || style.backgroundColor || '#050b1a';
    ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
    const inner = stage.querySelector('.verse-stage-inner');
    if (inner) {
      const ig = this._gradientFrom(ctx, cs(inner).backgroundImage, rect);
      if (ig) { ctx.fillStyle = ig; ctx.fillRect(rect.left, rect.top, rect.width, rect.height); }
    }
    // Reference plate: hairline rules + letterspaced reference.
    const refRow = stage.querySelector('.verse-stage-ref');
    if (refRow) {
      refRow.querySelectorAll('.verse-stage-rule').forEach((rule) => {
        const rr = rule.getBoundingClientRect();
        if (rr.width > 0) { ctx.fillStyle = cs(rule).backgroundColor; ctx.globalAlpha = Number(cs(rule).opacity || 1); ctx.fillRect(rr.left, rr.top, rr.width, Math.max(1, rr.height)); ctx.globalAlpha = 1; }
      });
      this._paintTextEl(ctx, cs, refRow.querySelector('.verse-stage-ref-text'));
    }
    // Lower-third accent bar (border-left on the verse text).
    const textEl = stage.querySelector('.verse-stage-text');
    if (textEl) {
      const ts = cs(textEl);
      const bw = parseFloat(ts.borderLeftWidth) || 0;
      if (bw > 0 && ts.borderLeftStyle !== 'none') {
        const tr = textEl.getBoundingClientRect();
        ctx.fillStyle = ts.borderLeftColor;
        ctx.fillRect(tr.left, tr.top, bw, tr.height);
      }
      this._paintTextEl(ctx, cs, textEl);
    }
    this._paintTextEl(ctx, cs, stage.querySelector('.verse-stage-version'));
  }

  static _paintTitleText(ctx, cs, doc) {
    const eyebrow = doc.querySelector('#screen-eyebrow');
    if (eyebrow && cs(eyebrow).display !== 'none') this._paintTextEl(ctx, cs, eyebrow);
    this._paintTextEl(ctx, cs, doc.querySelector('#screen-title'));
    this._paintTextEl(ctx, cs, doc.querySelector('#screen-text'));
  }

  static _paintTicker(ctx, cs, doc) {
    const bar = doc.querySelector('#ticker-bar');
    if (!bar || cs(bar).display === 'none') return;
    const rect = bar.getBoundingClientRect();
    const style = cs(bar);
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
    const bt = parseFloat(style.borderTopWidth) || 0;
    if (bt > 0) { ctx.fillStyle = style.borderTopColor; ctx.fillRect(rect.left, rect.top, rect.width, bt); }
    // The chunks' own rects already carry the crawl animation's
    // current position — paint each where it truly is.
    bar.querySelectorAll('.ticker-chunk').forEach((chunk) => {
      const cr = chunk.getBoundingClientRect();
      if (cr.right < 0 || cr.left > RECORDING_WIDTH) return;
      const st = cs(chunk);
      ctx.save();
      ctx.font = this._fontOf(st);
      ctx.fillStyle = st.color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(chunk.textContent || '', cr.left, cr.top + cr.height / 2);
      ctx.restore();
    });
  }

  static _paintAlert(ctx, cs, doc) {
    const el = doc.querySelector('#alert-overlay');
    if (!el || cs(el).display === 'none') return;
    const style = cs(el);
    const rect = el.getBoundingClientRect();
    ctx.save();
    ctx.fillStyle = style.backgroundColor;
    const radius = parseFloat(style.borderTopLeftRadius) || 0;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(rect.left, rect.top, rect.width, rect.height, radius);
    else ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.fill();
    const bw = parseFloat(style.borderTopWidth) || 0;
    if (bw > 0) { ctx.strokeStyle = style.borderTopColor; ctx.lineWidth = bw; ctx.stroke(); }
    ctx.restore();
    this._paintTextEl(ctx, cs, el.querySelector('.alert-badge'));
    this._paintTextEl(ctx, cs, el.querySelector('#alert-text'));
  }

  static _teardownSurface() {
    if (this._paintTimer) { clearTimeout(this._paintTimer); this._paintTimer = null; }
    if (this._iframe) {
      // Stop the bridge pumping frames into a surface that is gone.
      try { ProgramVideoBridge.unregisterOutputWindow('recorder'); } catch (e) { /* bridge inert */ }
      try { this._iframe.remove(); } catch (e) { /* already gone */ }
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
  static async start(mode = 'program', audioChoice = undefined) {
    if (this.isRecording) return true;
    // PLAN GATE (2026-12-06): recording is a Standard action. Throwing
    // the upgrade message lets every caller surface it through its own
    // existing error toast ("Recording not started: …"). Stopping a
    // recording in progress is never gated.
    if (!PlanService.hasFeature('studio_record')) {
      throw new Error(PlanService.upgradeMessage('studio_record'));
    }
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('This browser cannot record (no MediaRecorder support).');
    }
    this.mode = mode === 'screen' ? 'screen' : mode === 'live' ? 'live' : 'program';
    this.videoSkipped = false;
    this.audioIncluded = false;
    this.audioCleanupFallback = false;
    this.audioNotice = null;
    this.audioDropped = false;
    this.audioDroppedParts = [];
    this._audioDropNoted = false;
    if (this.mode === 'screen') {
      if (DesktopBridge.isDesktop()) {
        // The Windows app has no browser picker: the shell lists the
        // screens/windows and the operator picks one in-app
        // (desktopBridge), then the shell answers the capture request
        // with that source. Same choice, our own menu.
        this.stream = await DesktopBridge.getScreenShareStream();
        if (!this.stream) {
          this.mode = null;
          throw new Error('No screen or window was chosen to record.');
        }
      } else if (!navigator.mediaDevices?.getDisplayMedia) {
        this.mode = null;
        throw new Error('This browser cannot capture the screen (no display capture support).');
      } else {
        this.stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      }
      // If the operator stops sharing from the browser's own UI, stop cleanly.
      const track = this.stream.getVideoTracks()[0];
      if (track) track.addEventListener('ended', () => { if (this.isRecording) this.stop(); });
      // Full-screen keeps its own audio story (whatever the share
      // carried); the state still reports it honestly.
      this.audioChoice = null;
      this.audioIncluded = this.stream.getAudioTracks().length > 0;
      this.audioState = this.audioIncluded ? 'live' : 'off';
      this._emitAudio();
    } else {
      if (typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) {
        this.mode = null;
        throw new Error('This browser cannot record the Program output (no canvas capture support).');
      }
      this._buildSurface(this.mode === 'program');
      // Give the surface a first paint before the stream starts moving.
      await new Promise((r) => setTimeout(r, 120));
      const videoStream = this._canvas.captureStream(30);
      // Merge the chosen sound source into the SAME stream, so one
      // MediaRecorder (and the segment rollover on it) carries
      // picture and sound together.
      const choice = audioChoice === undefined ? this.defaultAudioChoice() : audioChoice;
      this.audioChoice = choice;
      let audioTrack = null;
      if (choice !== 'off') {
        let monitor = null;
        if (this._audio && this._audioMonitorChoice === choice) {
          monitor = this._audio; // adopt the menu preview — no blip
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
            eventBus.emit('toast:notify', {
              type: 'warning',
              title: 'Sound Cleanup Could Not Start',
              message: 'Sound cleanup could not run on this device, so this recording’s sound is just as it comes — the fan and room noise stay in it.'
            });
          }
        } else {
          this.audioIncluded = false;
          this.audioState = 'unavailable';
          this.audioLevel = 0;
          this.audioCleanupFallback = false;
          this.audioNotice = choice === 'system'
            ? "Recording without sound: this computer's sound could not be captured."
            : 'Recording without sound: the microphone could not be opened.';
          this._emitAudio();
        }
      } else {
        if (this._audio) this._disposeAudio();
        this.audioState = 'off';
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
    this._fileStamp = new Date().toISOString().replace(/[:.]/g, '-');
    try {
      this._startRecorderOnStream();
    } catch (e) {
      this.stream.getTracks().forEach((t) => { try { t.stop(); } catch (err) {} });
      this.stream = null;
      this._teardownSurface();
      this._disposeAudio();
      this.audioIncluded = false;
      this.audioState = 'off';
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
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
      .find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
    this.recorder = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) {
        this.chunks.push(e.data);
        this._segmentBytes += e.data.size;
        if (this._segmentBytes >= RECORDING_SEGMENT_MAX_BYTES) this._rolloverSegment();
      }
    };
    this.recorder.onstop = () => this._finish();
    this.recorder.start(1000);
  }

  static _armSegmentTimer() {
    this._clearSegmentTimer();
    this._segmentTimer = setTimeout(() => this._rolloverSegment(), RECORDING_SEGMENT_MS);
  }

  static _clearSegmentTimer() {
    if (this._segmentTimer) { clearTimeout(this._segmentTimer); this._segmentTimer = null; }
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
      const segmentType = rec.mimeType || 'video/webm';
      this.chunks = [];
      this._segmentBytes = 0;
      this._segmentIndex++;
      try {
        this._startRecorderOnStream();
        this._armSegmentTimer();
      } catch (e) {
        // The stream died under us: fall back to a full finish so
        // everything captured is still delivered as the last file.
        this.chunks = segmentChunks;
        this._finish();
        return;
      }
      this._deliver(segmentChunks, segmentType, this._segmentIndex);
    };
    try { rec.stop(); } catch (e) { this._rollingOver = false; this._armSegmentTimer(); }
  }

  /** Deliver chunks as one file — named …-partNN when it is one
   *  segment of a longer recording (partNumber 0 = single file,
   *  the original name). Desktop saves through the native dialog;
   *  the web downloads silently. */
  static _deliver(chunks, type, partNumber) {
    if (!chunks.length) return;
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const part = partNumber ? `-part${String(partNumber).padStart(2, '0')}` : '';
    const blob = new Blob(chunks, { type });
    const fileName = `scrinus-recording-${this._fileStamp}${part}.${ext}`;
    if (DesktopBridge.isDesktop()) {
      this._saveToDisk(blob, fileName);
    } else {
      this._downloadBlob(blob, fileName);
    }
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
    this._clearSegmentTimer();
    const wasRecording = !!this.recorder;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this._teardownSurface();
    // Release the sound source (its own tracks + context) and put
    // the audio state back to rest — the marker beside the Record
    // controls clears with the recording state.
    this._disposeAudio();
    this.audioIncluded = false;
    this.audioState = 'off';
    this.audioLevel = 0;
    this.audioChoice = null;
    this._emitAudio();
    if (wasRecording && this.chunks.length) {
      // The final segment: numbered like the earlier parts when a
      // rollover already delivered some, otherwise the original
      // single-file name. Desktop delivery goes through the native
      // save dialog (PRD v1 §5.3) with the browser download as the
      // cancel fallback — both handled inside _deliver.
      const type = this.recorder.mimeType || 'video/webm';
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
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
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
        eventBus.emit('toast:notify', {
          type: 'success',
          title: 'Recording Saved',
          message: `Saved to ${res.path}`
        });
        return;
      }
    } catch (e) { /* fall through to the download */ }
    this._downloadBlob(blob, fileName);
  }
}

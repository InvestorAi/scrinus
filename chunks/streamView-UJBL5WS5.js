import {
  ProgramRecorder
} from "./chunk-IHNAI5A7.js";
import "./chunk-2KMYLTKZ.js";
import "./chunk-RE6PNPWJ.js";
import "./chunk-GN2YEQ5W.js";
import "./chunk-JDSGMSIZ.js";
import "./chunk-PLL5OKKW.js";
import {
  esc
} from "./chunk-BNP2EWNS.js";
import {
  liveStore
} from "./chunk-XON4BNHD.js";
import {
  appStore,
  eventBus
} from "./chunk-UYJ7FYTL.js";
import "./chunk-W4JU6VT4.js";
import "./chunk-KNBZO42H.js";

// src/features/streaming/streamView.js
var StreamView = class _StreamView {
  static render() {
    const { church } = appStore.getState();
    const liveState = liveStore.getState();
    return `
      <section class="page stream-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">BROADCAST PRODUCTION STUDIO</span>
            <h1>Livestream Overlays</h1>
            <p class="subheading">Lower-third graphics on a transparent feed for OBS and vMix, plus local recording. Your streaming software captures the camera and switches scenes \u2014 SCRINUS supplies this graphics layer.</p>
          </div>
          <div class="heading-actions">
            <button class="primary-button danger-btn" id="stream-btn-rec-toggle">
              <span>\u25CF</span> <strong id="stream-rec-label">Start Local Recording</strong>
            </button>
            <span class="rec-audio-note" id="stream-rec-audio-note"></span>
          </div>
        </div>

        <!-- Broadcast Telemetry Strip -->
        <div class="stream-telemetry-bar panel">
          <div class="telemetry-item">
            <span class="tele-label">OVERLAY OUTPUT</span>
            <strong>Browser alpha feed \u2014 capture it in OBS / vMix</strong>
          </div>
          <div class="telemetry-item">
            <span class="tele-label">RTMP STREAMING</span>
            <strong>Sent by your encoder, not the browser</strong>
          </div>
          <div class="telemetry-item">
            <span class="tele-label">DESTINATION KEYS</span>
            <strong>Managed in Admin</strong>
          </div>
          <div class="telemetry-item">
            <span class="tele-label">RECORDING TIME</span>
            <strong id="stream-rec-timer">00:00:00</strong>
          </div>
        </div>

        <div class="stream-studio-grid">
          <!-- Left Column: Overlay Output Preview (the real lower third,
               over transparency \u2014 checkerboard is the alpha convention) -->
          <div class="stream-scenes-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">OVERLAY OUTPUT</span>
                <h3>Overlay Preview</h3>
              </div>
              <span class="offline-label"><i></i> Alpha Feed</span>
            </div>

            <div class="stream-monitor-preview">
              <div class="stream-screen-feed alpha-checkerboard" id="stream-screen-feed">
                <div class="stream-feed-content">
                  <div class="feed-placeholder">
                    <span>\u25A6</span>
                    <strong>Transparent overlay feed</strong>
                    <small style="display:block; margin-top:4px; font-weight:400;">Your camera picture shows through here in OBS / vMix.<br/>Project a lower third and it appears below, exactly as your audience sees it.</small>
                  </div>
                </div>

                <!-- Lower Third Overlay Rendered Over Feed -->
                <div class="stream-lower-third-overlay ${liveState.activeLowerThird ? "visible" : ""}" id="stream-live-overlay">
                  <div class="lower-third-bar">
                    <div class="lower-third-accent"></div>
                    <div class="lower-third-text">
                      <strong id="lt-title">${liveState.activeLowerThird ? esc(liveState.activeLowerThird.title) : `Pastor ${esc(church.pastor)}`}</strong>
                      <span id="lt-sub">${liveState.activeLowerThird ? esc(liveState.activeLowerThird.subtitle) : `${esc(church.name)} \xB7 Senior Pastor`}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <p style="margin:12px 2px 0 2px; font-size:12px; color:var(--text-secondary); line-height:1.6;">
              There is no scene switcher in this page on purpose: scenes and camera angles are switched in your
              streaming software, where the camera actually lives. For cameras inside SCRINUS itself, use the
              Church Studio's real device cameras.
            </p>
          </div>

          <!-- Right Column: Lower Thirds Overlay Controller -->
          <div class="stream-overlays-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">BROADCAST GRAPHICS</span>
                <h3>Lower-Thirds Matrix</h3>
              </div>
              <button class="secondary-button small" id="stream-btn-clear-lt">Clear Overlays</button>
            </div>

            <div class="lower-third-cards-list">
              <!-- Speaker Lower Third Card -->
              <div class="lt-card panel">
                <div class="lt-card-top">
                  <span class="lt-badge">SPEAKER IDENTIFIER</span>
                  <button class="primary-button small btn-cue-lt" data-title="Pastor ${esc(church.pastor)}" data-sub="${esc(church.name)} \xB7 Senior Pastor">Project <span>\u2192</span></button>
                </div>
                <strong>Pastor ${esc(church.pastor)}</strong>
                <small>${esc(church.name)} \xB7 Senior Pastor</small>
              </div>

              <!-- Scripture Lower Third Card -->
              <div class="lt-card panel">
                <div class="lt-card-top">
                  <span class="lt-badge">SCRIPTURE OVERLAY</span>
                  <button class="primary-button small btn-cue-lt" data-title="Romans 8:28 (WEB)" data-sub="All things work together for good to those who love God">Project <span>\u2192</span></button>
                </div>
                <strong>Romans 8:28 (WEB)</strong>
                <small>\u201CAll things work together for good to those who love God...\u201D</small>
              </div>

              <!-- Offering / Giving Lower Third Card -->
              <div class="lt-card panel">
                <div class="lt-card-top">
                  <span class="lt-badge">GIVING & FELLOWSHIP</span>
                  <button class="primary-button small btn-cue-lt" data-title="Tithes & Ministry Giving" data-sub="Give securely via church app or online at ${esc(church.website || "your church app")}">Project <span>\u2192</span></button>
                </div>
                <strong>Tithes & Ministry Giving</strong>
                <small>Give securely via mobile app or ${esc(church.website || "your church app")}</small>
              </div>

              <!-- Social Lower Third Card -->
              <div class="lt-card panel">
                <div class="lt-card-top">
                  <span class="lt-badge">CONNECT & COMMUNITY</span>
                  <button class="primary-button small btn-cue-lt" data-title="Stay Connected With Us" data-sub="Follow @${esc(church.name.replace(/\s+/g, "").toLowerCase())} on all platforms">Project <span>\u2192</span></button>
                </div>
                <strong>Stay Connected With Us</strong>
                <small>Follow ${esc(church.name)} on all platforms</small>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }
  static attachEvents(container) {
    const recBtn = container.querySelector("#stream-btn-rec-toggle");
    const recLabel = container.querySelector("#stream-rec-label");
    const recTimer = container.querySelector("#stream-rec-timer");
    const overlayEl = container.querySelector("#stream-live-overlay");
    const ltTitle = container.querySelector("#lt-title");
    const ltSub = container.querySelector("#lt-sub");
    let isRecording = false;
    let recSeconds = 0;
    let recInterval = null;
    const setRecUi = (on) => {
      isRecording = on;
      if (recLabel) recLabel.textContent = on ? `Stop Recording \u25CF ${ProgramRecorder.modeLabel()}` : "Start Local Recording";
      recBtn?.classList.toggle("recording-pulsing", on);
      if (on) {
        recSeconds = 0;
        clearInterval(recInterval);
        recInterval = setInterval(() => {
          recSeconds++;
          const h = Math.floor(recSeconds / 3600).toString().padStart(2, "0");
          const m = Math.floor(recSeconds % 3600 / 60).toString().padStart(2, "0");
          const sec = (recSeconds % 60).toString().padStart(2, "0");
          if (recTimer) recTimer.textContent = `${h}:${m}:${sec}`;
        }, 1e3);
      } else {
        clearInterval(recInterval);
      }
    };
    if (_StreamView._recUnsub) _StreamView._recUnsub();
    _StreamView._recUnsub = ProgramRecorder.addStateListener((on) => {
      if (on !== isRecording) setRecUi(on);
    });
    const recAudioNote = container.querySelector("#stream-rec-audio-note");
    const paintRecAudioNote = () => {
      if (!recAudioNote) return;
      let text = "";
      let bad = false;
      if (ProgramRecorder.isRecording && ProgramRecorder.mode !== "screen") {
        const state = ProgramRecorder.audioState;
        if (!ProgramRecorder.audioIncluded && state === "unavailable") {
          text = "NO AUDIO";
          bad = true;
        } else if (ProgramRecorder.audioIncluded && state === "silent") text = "AUDIO SILENT";
        else if (ProgramRecorder.audioIncluded && state === "dropped") {
          text = "AUDIO LOST";
          bad = true;
        }
      }
      recAudioNote.textContent = text;
      recAudioNote.classList.toggle("bad", bad);
    };
    if (_StreamView._recAudioUnsub) _StreamView._recAudioUnsub();
    _StreamView._recAudioUnsub = ProgramRecorder.addAudioListener(() => paintRecAudioNote());
    recBtn?.addEventListener("click", async () => {
      if (isRecording) {
        ProgramRecorder.stop();
        eventBus.emit("toast:notify", { type: "info", title: "Recording Stopped", message: "The recording file is downloading to this device now." });
        return;
      }
      const mode = await ProgramRecorder.promptMode(recBtn?.getBoundingClientRect());
      if (!mode) return;
      let audioChoice;
      if (mode !== "screen") {
        audioChoice = await ProgramRecorder.promptAudio(recBtn?.getBoundingClientRect(), ProgramRecorder.defaultAudioChoice());
        if (audioChoice === null) return;
      }
      try {
        await ProgramRecorder.start(mode, audioChoice);
        setRecUi(true);
        paintRecAudioNote();
        if (mode === "screen") {
          eventBus.emit("toast:notify", { type: "success", title: "Recording Started", message: "Recording your full screen. Stop to save the file to this device." });
        } else if (ProgramRecorder.audioIncluded) {
          eventBus.emit("toast:notify", { type: "success", title: "Recording Started", message: `Recording the Program output, exactly what the congregation sees, with sound from ${ProgramRecorder.audioSourceLabel()}. Stop to save the file to this device.` });
        } else if (audioChoice === "off") {
          eventBus.emit("toast:notify", { type: "success", title: "Recording Started", message: "Recording the Program output without sound, as you chose. Stop to save the file to this device." });
        } else {
          eventBus.emit("toast:notify", { type: "warning", title: "Recording Started Without Sound", message: `${ProgramRecorder.audioNotice || "The sound source could not be opened."} The picture is recording. Stop to save the file to this device.` });
        }
      } catch (err) {
        eventBus.emit("toast:notify", { type: "warning", title: "Recording Not Started", message: err.message || "The capture could not start." });
      }
    });
    container.querySelectorAll(".btn-cue-lt").forEach((btn) => {
      btn.addEventListener("click", () => {
        const title = btn.dataset.title;
        const sub = btn.dataset.sub;
        if (ltTitle) ltTitle.textContent = title;
        if (ltSub) ltSub.textContent = sub;
        if (overlayEl) overlayEl.classList.add("visible");
        liveStore.setLowerThird({ title, subtitle: sub });
        eventBus.emit("toast:notify", { type: "success", title: "Lower Third Active", message: title });
      });
    });
    container.querySelector("#stream-btn-clear-lt")?.addEventListener("click", () => {
      if (overlayEl) overlayEl.classList.remove("visible");
      liveStore.clearLowerThird();
      eventBus.emit("toast:notify", { type: "info", title: "Lower Thirds Cleared", message: "Broadcast overlay removed." });
    });
  }
};
export {
  StreamView
};

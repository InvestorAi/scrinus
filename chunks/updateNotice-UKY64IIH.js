import {
  DesktopBridge
} from "./chunk-JDSGMSIZ.js";

// src/app/updateNotice.js
var BAR_ID = "scrinus-update-notice";
function compareVersions(a, b) {
  const parts = (v) => String(v || "").split(".").map((p) => parseInt(p, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}
var state = {
  phase: "hidden",
  // hidden | available | downloading | ready | installing | updated
  version: null,
  // version being offered / downloaded / installed
  runningVersion: null,
  percent: 0,
  downloaded: false,
  downloadFailed: false,
  // last download attempt failed — the available state says so
  stashedAvailable: null
  // an even newer offer that arrived while "Updated" was showing
};
var bar = null;
var textEl = null;
var buttonEl = null;
function ensureBar() {
  if (bar && document.body.contains(bar)) return bar;
  bar = document.createElement("div");
  bar.id = BAR_ID;
  bar.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:10002;display:flex;align-items:center;justify-content:center;gap:14px;padding:9px 16px;background:#252529;border-bottom:1px solid #3a3a40;box-shadow:0 6px 18px rgba(0,0,0,0.45);color:#f2f4f7;font-family:inherit;font-size:13.5px;box-sizing:border-box;";
  textEl = document.createElement("span");
  textEl.style.cssText = "line-height:1.45;";
  buttonEl = document.createElement("button");
  buttonEl.type = "button";
  buttonEl.style.cssText = "background:#2f7fe0;border:1px solid #2f7fe0;border-radius:7px;padding:6px 16px;cursor:pointer;color:#fff;font-size:13px;font-weight:700;font-family:inherit;white-space:nowrap;";
  buttonEl.addEventListener("click", onNoticeButton);
  bar.appendChild(textEl);
  bar.appendChild(buttonEl);
  document.body.appendChild(bar);
  return bar;
}
function removeBar() {
  if (bar) bar.remove();
  bar = null;
  textEl = null;
  buttonEl = null;
}
function render() {
  if (state.phase === "hidden") {
    removeBar();
    return;
  }
  ensureBar();
  const v = state.version ? `v${state.version}` : "\u2014";
  buttonEl.disabled = false;
  buttonEl.style.opacity = "1";
  buttonEl.style.cursor = "pointer";
  if (state.phase === "available") {
    textEl.innerHTML = state.downloadFailed ? `<strong>Update available.</strong> The download of Scrinus (${v}) didn't finish \u2014 check the connection, then try again.` : `<strong>Update available.</strong> A new version of Scrinus (${v}) is ready to download for this computer.`;
    buttonEl.textContent = "Update";
    buttonEl.style.display = "";
  } else if (state.phase === "downloading") {
    textEl.innerHTML = `<strong>Downloading update\u2026</strong> Scrinus ${v} \u2014 ${state.percent}% \u2014 keep working as normal; nothing restarts until you say so.`;
    buttonEl.textContent = "Downloading\u2026";
    buttonEl.disabled = true;
    buttonEl.style.opacity = "0.65";
    buttonEl.style.cursor = "default";
    buttonEl.style.display = "";
  } else if (state.phase === "ready") {
    textEl.innerHTML = `<strong>Updated \u2014 ready to restart.</strong> Scrinus ${v} has finished downloading. Restart to apply it \u2014 it will wait here until you click.`;
    buttonEl.textContent = "Restart";
    buttonEl.style.display = "";
  } else if (state.phase === "installing") {
    textEl.innerHTML = `<strong>Updating Scrinus\u2026</strong> The app is restarting into version ${v}.`;
    buttonEl.style.display = "none";
  } else if (state.phase === "updated") {
    textEl.innerHTML = `<strong>\u2713 Updated.</strong> You're now running Scrinus ${state.runningVersion ? `v${state.runningVersion}` : ""} \u2014 the update finished successfully.`;
    buttonEl.textContent = "Done";
    buttonEl.style.display = "";
  }
}
async function installNow() {
  state.phase = "installing";
  render();
  const ok = await DesktopBridge.installUpdate();
  if (!ok) {
    state.phase = "ready";
    render();
  }
}
async function startDownload() {
  if (state.version) await DesktopBridge.markUpdateRequested(state.version);
  state.phase = "downloading";
  state.percent = 0;
  state.downloadFailed = false;
  render();
  const ok = await DesktopBridge.downloadUpdate();
  if (!ok && state.phase === "downloading") {
    state.phase = "available";
    state.downloadFailed = true;
    render();
  }
}
async function onNoticeButton() {
  if (state.phase === "updated") {
    await DesktopBridge.clearUpdatePending();
    const stashed = state.stashedAvailable;
    state.phase = "hidden";
    state.downloaded = false;
    state.stashedAvailable = null;
    render();
    if (stashed) {
      state.version = stashed;
      state.phase = "available";
      render();
    }
    return;
  }
  if (state.phase === "available") {
    startDownload();
    return;
  }
  if (state.phase === "ready") {
    if (state.version) await DesktopBridge.markUpdateRequested(state.version);
    installNow();
  }
}
async function initUpdateNotice() {
  const info = await DesktopBridge.getLaunchInfo();
  if (!info.isDesktop) return false;
  state.runningVersion = info.version;
  if (info.pendingUpdateVersion && info.version && compareVersions(info.version, info.pendingUpdateVersion) >= 0) {
    state.phase = "updated";
    state.version = info.pendingUpdateVersion;
    render();
  }
  DesktopBridge.onUpdateAvailable(({ version }) => {
    if (!version) return;
    if (state.phase === "updated") {
      if (!state.runningVersion || compareVersions(version, state.runningVersion) > 0) {
        state.stashedAvailable = version;
      }
      return;
    }
    if (state.phase === "downloading" || state.phase === "ready" || state.phase === "installing") return;
    if (state.phase === "available" && state.version && compareVersions(version, state.version) <= 0) return;
    state.version = version;
    state.downloadFailed = false;
    state.phase = "available";
    render();
  });
  DesktopBridge.onUpdateProgress(({ percent }) => {
    if (state.phase !== "downloading") return;
    if (typeof percent === "number") state.percent = percent;
    render();
  });
  DesktopBridge.onUpdateReady(({ version }) => {
    if (version) state.version = version;
    state.downloaded = true;
    if (state.phase === "updated" || state.phase === "installing") return;
    state.phase = "ready";
    render();
  });
  DesktopBridge.onUpdateError(() => {
    if (state.phase !== "downloading") return;
    state.phase = "available";
    state.downloadFailed = true;
    render();
  });
  return true;
}
export {
  initUpdateNotice
};

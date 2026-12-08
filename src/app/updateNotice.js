/**
 * Desktop update notice (owner requests, 2026-12-08).
 *
 * When the Windows shell finds a new Scrinus version, the operator
 * must not have to hear about it from a toast that fades away — and
 * the app must NEVER quit, restart or install on its own while
 * they work. This module pins a slim bar across the top of the
 * app — over the very first screen the app opens on (sign-in /
 * registration) and every screen after it — and walks the exact
 * sequence the owner specified, one operator click per step:
 *
 *   available   "Update available. A new version of Scrinus
 *               (vX.Y.Z) is ready to download…"   [ Update ]
 *               (sticks until clicked; nothing has downloaded yet)
 *   downloading "Downloading update… Scrinus vX.Y.Z — NN% —
 *               keep working as normal; nothing restarts until
 *               you say so."   (button disabled; live percentage)
 *   ready       "Updated — ready to restart. Scrinus vX.Y.Z has
 *               finished downloading…"   [ Restart ]
 *               (waits here indefinitely — NO auto-install, no
 *               auto-restart; if the operator quits the app by
 *               hand, the next launch re-offers this same state)
 *   installing  "Updating Scrinus — the app is restarting into
 *               version vX.Y.Z."   (only ever from the Restart
 *               click, via the shell's quitAndInstall)
 *   updated     (next launch, once the new build is really
 *               running) "✓ Updated. You're now running Scrinus
 *               vX.Y.Z."   [ Done ]
 *
 * There is deliberately NO dismiss/close on the pre-update states:
 * the notice sticks until the update is taken. The shell backs
 * this up: it checks for updates on its own but downloads only
 * when this notice asks (the Update click) and never installs on
 * quit (autoInstallOnAppQuit is off) — the Restart click above is
 * the only road to an install. The "Updated" state is the one
 * acknowledgement: the operator's Update click is recorded by the
 * shell (markUpdateRequested, re-recorded at the Restart click),
 * and a launch only shows the confirmation when the RUNNING
 * version really is that version or newer, so the app never
 * claims an update it did not land.
 *
 * On the web this module is a complete no-op: the shell bridge is
 * absent, getLaunchInfo reports not-desktop, nothing renders, ever.
 */

import { DesktopBridge } from '../core/desktopBridge.js';

const BAR_ID = 'scrinus-update-notice';

/** Numeric dotted-version compare: 1 if a > b, -1 if a < b, 0 if equal. */
function compareVersions(a, b) {
  const parts = (v) => String(v || '').split('.').map((p) => parseInt(p, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

const state = {
  phase: 'hidden', // hidden | available | downloading | ready | installing | updated
  version: null, // version being offered / downloaded / installed
  runningVersion: null,
  percent: 0,
  downloaded: false,
  downloadFailed: false, // last download attempt failed — the available state says so
  stashedAvailable: null // an even newer offer that arrived while "Updated" was showing
};

let bar = null;
let textEl = null;
let buttonEl = null;

function ensureBar() {
  if (bar && document.body.contains(bar)) return bar;
  bar = document.createElement('div');
  bar.id = BAR_ID;
  bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:10002;display:flex;align-items:center;justify-content:center;gap:14px;padding:9px 16px;background:#252529;border-bottom:1px solid #3a3a40;box-shadow:0 6px 18px rgba(0,0,0,0.45);color:#f2f4f7;font-family:inherit;font-size:13.5px;box-sizing:border-box;';
  textEl = document.createElement('span');
  textEl.style.cssText = 'line-height:1.45;';
  buttonEl = document.createElement('button');
  buttonEl.type = 'button';
  buttonEl.style.cssText = 'background:#2f7fe0;border:1px solid #2f7fe0;border-radius:7px;padding:6px 16px;cursor:pointer;color:#fff;font-size:13px;font-weight:700;font-family:inherit;white-space:nowrap;';
  buttonEl.addEventListener('click', onNoticeButton);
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
  if (state.phase === 'hidden') {
    removeBar();
    return;
  }
  ensureBar();
  const v = state.version ? `v${state.version}` : '—';
  buttonEl.disabled = false;
  buttonEl.style.opacity = '1';
  buttonEl.style.cursor = 'pointer';
  if (state.phase === 'available') {
    textEl.innerHTML = state.downloadFailed
      ? `<strong>Update available.</strong> The download of Scrinus (${v}) didn't finish — check the connection, then try again.`
      : `<strong>Update available.</strong> A new version of Scrinus (${v}) is ready to download for this computer.`;
    buttonEl.textContent = 'Update';
    buttonEl.style.display = '';
  } else if (state.phase === 'downloading') {
    textEl.innerHTML = `<strong>Downloading update…</strong> Scrinus ${v} — ${state.percent}% — keep working as normal; nothing restarts until you say so.`;
    buttonEl.textContent = 'Downloading…';
    buttonEl.disabled = true;
    buttonEl.style.opacity = '0.65';
    buttonEl.style.cursor = 'default';
    buttonEl.style.display = '';
  } else if (state.phase === 'ready') {
    textEl.innerHTML = `<strong>Updated — ready to restart.</strong> Scrinus ${v} has finished downloading. Restart to apply it — it will wait here until you click.`;
    buttonEl.textContent = 'Restart';
    buttonEl.style.display = '';
  } else if (state.phase === 'installing') {
    textEl.innerHTML = `<strong>Updating Scrinus…</strong> The app is restarting into version ${v}.`;
    buttonEl.style.display = 'none';
  } else if (state.phase === 'updated') {
    textEl.innerHTML = `<strong>✓ Updated.</strong> You're now running Scrinus ${state.runningVersion ? `v${state.runningVersion}` : ''} — the update finished successfully.`;
    buttonEl.textContent = 'Done';
    buttonEl.style.display = '';
  }
}

async function installNow() {
  state.phase = 'installing';
  render();
  const ok = await DesktopBridge.installUpdate();
  if (!ok) {
    // The shell refused (should not happen once an update is
    // downloaded) — fall back to the ready state so the operator
    // can try the Restart click again rather than staring at a
    // dead bar.
    state.phase = 'ready';
    render();
  }
}

async function startDownload() {
  // Record the intent BEFORE anything else: this is what lets a
  // later launch prove the update landed and show "Updated".
  if (state.version) await DesktopBridge.markUpdateRequested(state.version);
  state.phase = 'downloading';
  state.percent = 0;
  state.downloadFailed = false;
  render();
  const ok = await DesktopBridge.downloadUpdate();
  // The download promise resolves once the update is downloaded —
  // by then the ready signal has normally already moved the bar.
  // Only a failure while STILL in the downloading phase falls back
  // to offering Update again.
  if (!ok && state.phase === 'downloading') {
    state.phase = 'available';
    state.downloadFailed = true;
    render();
  }
}

async function onNoticeButton() {
  if (state.phase === 'updated') {
    // The one acknowledgement: the update already landed, so the
    // confirmation may be put away — and the shell marker cleared.
    await DesktopBridge.clearUpdatePending();
    const stashed = state.stashedAvailable;
    state.phase = 'hidden';
    state.downloaded = false;
    state.stashedAvailable = null;
    render();
    if (stashed) {
      state.version = stashed;
      state.phase = 'available';
      render();
    }
    return;
  }
  if (state.phase === 'available') {
    startDownload();
    return;
  }
  if (state.phase === 'ready') {
    // The ONLY road to an install: this Restart click. Refresh the
    // shell's pending marker for this exact version first, then
    // hand over to the shell's quit-and-install.
    if (state.version) await DesktopBridge.markUpdateRequested(state.version);
    installNow();
  }
}

/**
 * Wire the pinned update notice. Desktop only; resolves true when
 * the notice system is armed (whether or not an update exists).
 */
export async function initUpdateNotice() {
  const info = await DesktopBridge.getLaunchInfo();
  if (!info.isDesktop) return false;
  state.runningVersion = info.version;

  // Post-update confirmation: a previous session's Update/Restart
  // clicks left the pending marker with the shell. Only believe it
  // when the running version really is that version or newer —
  // otherwise the update did not land (e.g. the operator quit by
  // hand at the ready state) and the bar below will offer it again.
  if (info.pendingUpdateVersion && info.version
      && compareVersions(info.version, info.pendingUpdateVersion) >= 0) {
    state.phase = 'updated';
    state.version = info.pendingUpdateVersion;
    render();
  }

  DesktopBridge.onUpdateAvailable(({ version }) => {
    if (!version) return;
    if (state.phase === 'updated') {
      // Don't bury the confirmation the operator hasn't seen yet;
      // surface this newer offer the moment they acknowledge it.
      if (!state.runningVersion || compareVersions(version, state.runningVersion) > 0) {
        state.stashedAvailable = version;
      }
      return;
    }
    // Mid-flight states govern themselves: a (re-)check while a
    // download is running or a downloaded update is waiting for its
    // Restart click must not clobber the bar or its version.
    if (state.phase === 'downloading' || state.phase === 'ready' || state.phase === 'installing') return;
    if (state.phase === 'available' && state.version
        && compareVersions(version, state.version) <= 0) return;
    state.version = version;
    state.downloadFailed = false;
    state.phase = 'available';
    render();
  });

  DesktopBridge.onUpdateProgress(({ percent }) => {
    // Progress only ever follows the operator's Update click (the
    // shell does not download on its own). A stray progress signal
    // in any other phase changes nothing on screen.
    if (state.phase !== 'downloading') return;
    if (typeof percent === 'number') state.percent = percent;
    render();
  });

  DesktopBridge.onUpdateReady(({ version }) => {
    if (version) state.version = version;
    state.downloaded = true;
    if (state.phase === 'updated' || state.phase === 'installing') return;
    // The download has finished — the bar now WAITS at the
    // "Updated — ready to restart" state for the operator's
    // Restart click. Never install from here: an earlier build
    // auto-installed at exactly this moment when an Update click
    // was on record, and the app quit on the operator mid-work.
    state.phase = 'ready';
    render();
  });

  DesktopBridge.onUpdateError(() => {
    // A failed download returns the bar to the Update offer with
    // the failure stated; errors at any other time (e.g. an
    // offline check at boot) are not the operator's problem.
    if (state.phase !== 'downloading') return;
    state.phase = 'available';
    state.downloadFailed = true;
    render();
  });

  return true;
}

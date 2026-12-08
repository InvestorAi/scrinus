/**
 * Desktop update notice (owner request, 2026-12-08).
 *
 * When the Windows shell finds a new Scrinus version, the operator
 * must not have to hear about it from a toast that fades away. This
 * module pins a slim bar across the top of the app — over the very
 * first screen the app opens on (sign-in / registration) and every
 * screen after it — from the moment the update is known about until
 * the operator acts on it:
 *
 *   available   "A new version of Scrinus (vX.Y.Z) is available."
 *               [ Update ]
 *   downloading (only after the click; the shell downloads in the
 *               background either way) "Downloading Scrinus vX.Y.Z…"
 *   ready       "Scrinus vX.Y.Z has downloaded and is ready."
 *               [ Update — Restart Now ]
 *   installing  "Updating Scrinus — the app is restarting…"
 *   updated     (next launch, once the new build is really running)
 *               "✓ Updated — you're now running Scrinus vX.Y.Z."
 *               [ Done ]
 *
 * There is deliberately NO dismiss/close on the pre-update states:
 * the notice sticks until the update is taken. If the app restarts
 * without the update landing, the shell re-offers it and the bar
 * returns. The "Updated" state is the one acknowledgement — the
 * operator's Update click in the previous session is recorded by
 * the shell (markUpdateRequested), and this launch only shows the
 * confirmation when the RUNNING version really is that version or
 * newer, so the app never claims an update it did not land.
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
  version: null, // version being offered / installed
  runningVersion: null,
  percent: 0,
  downloaded: false,
  installRequested: false,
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
    textEl.innerHTML = `<strong>Scrinus update available.</strong> A new version of Scrinus (${v}) is ready for this computer.`;
    buttonEl.textContent = 'Update';
    buttonEl.style.display = '';
  } else if (state.phase === 'downloading') {
    textEl.innerHTML = `<strong>Updating Scrinus…</strong> Downloading version ${v} — ${state.percent}% — the app will restart by itself to finish.`;
    buttonEl.textContent = 'Downloading…';
    buttonEl.disabled = true;
    buttonEl.style.opacity = '0.65';
    buttonEl.style.cursor = 'default';
    buttonEl.style.display = '';
  } else if (state.phase === 'ready') {
    textEl.innerHTML = `<strong>Scrinus ${v} has downloaded</strong> and is ready to install. Restarting applies it — pick your moment, nothing is forced.`;
    buttonEl.textContent = 'Update — Restart Now';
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
    // can try the click again rather than staring at a dead bar.
    state.phase = 'ready';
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
    state.installRequested = false;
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
  if (state.phase !== 'available' && state.phase !== 'ready') return;
  // Record the intent BEFORE anything else: this is what lets the
  // next launch prove the update landed and show "Updated".
  if (state.version) await DesktopBridge.markUpdateRequested(state.version);
  state.installRequested = true;
  if (state.downloaded) {
    installNow();
  } else {
    state.phase = 'downloading';
    state.percent = 0;
    render();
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

  // Post-update confirmation: a previous session's Update click left
  // the pending marker with the shell. Only believe it when the
  // running version really is that version or newer — otherwise the
  // update did not land and the bar below will offer it again.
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
    if (state.phase === 'installing') return;
    state.version = version;
    if (state.phase === 'hidden') state.phase = 'available';
    render();
  });

  DesktopBridge.onUpdateProgress(({ percent }) => {
    if (typeof percent === 'number') state.percent = percent;
    if (state.installRequested && !state.downloaded) {
      state.phase = 'downloading';
      render();
    }
  });

  DesktopBridge.onUpdateReady(({ version }) => {
    if (version) state.version = version;
    state.downloaded = true;
    if (state.phase === 'updated' || state.phase === 'installing') return;
    if (state.installRequested) {
      installNow();
    } else {
      state.phase = 'ready';
      render();
    }
  });

  return true;
}

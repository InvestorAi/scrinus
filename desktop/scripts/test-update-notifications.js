#!/usr/bin/env node
/**
 * Functional test for the desktop shell's update notifications
 * (owner request, 2026-12-08: "the new update will send a
 * notification to the desktop itself").
 *
 * Loads the REAL desktop/main.js with stubbed 'electron',
 * 'electron-updater' and './server' modules, boots it, and drives
 * the updater through the owner's sequence:
 *
 *   check fires (launch timer) -> update-available -> toast #1
 *   (deduped per version, even across the 6-hourly re-check)
 *   -> toast click only raises the window -> update-downloaded
 *   -> toast #2 (deduped) -> click raises the window again.
 *
 * At no point may a notification (or its click) call
 * downloadUpdate / quitAndInstall — downloads start only at the
 * in-app Update click and installs only at the Restart click
 * (the 2.3.3 click-only rule).
 *
 * Zero dependencies. Usage: node desktop/scripts/test-update-notifications.js
 * Exit 0 + "ALL PASS" on success.
 */
'use strict';

const Module = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -- ${detail || ''}`}`);
}

/* ------------------------- fake timers ------------------------- */
// main.js schedules the launch check with setTimeout(8000) and the
// re-check with setInterval(6h). Capture both instead of waiting.
const timeouts = [];
const intervals = [];
const realSetTimeout = global.setTimeout;
global.setTimeout = (cb, ms, ...args) => { timeouts.push({ cb, ms, args }); return timeouts.length; };
global.setInterval = (cb, ms, ...args) => { intervals.push({ cb, ms, args }); return intervals.length; };

/* ------------------------- fake electron ------------------------ */
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scrinus-notif-test-'));
process.resourcesPath = path.join(userDataDir, 'resources');

const sentToRenderer = [];
const focusCalls = { restore: 0, show: 0, focus: 0 };
let windowMinimized = false;
let windowVisible = true;

class FakeWebContents {
  send(channel, payload) { sentToRenderer.push({ channel, payload }); }
  once() {}
  on() {}
  setWindowOpenHandler() {}
  executeJavaScript() { return Promise.resolve({}); }
}
class FakeBrowserWindow {
  constructor(options) { this.options = options; this.webContents = new FakeWebContents(); }
  once() {}
  on() {}
  loadURL() {}
  isDestroyed() { return false; }
  isMinimized() { return windowMinimized; }
  isVisible() { return windowVisible; }
  restore() { focusCalls.restore++; windowMinimized = false; }
  show() { focusCalls.show++; windowVisible = true; }
  focus() { focusCalls.focus++; }
  static getAllWindows() { return []; }
}

const notifications = [];
class FakeNotification {
  constructor({ title, body }) {
    this.title = title;
    this.body = body;
    this.handlers = {};
    this.shown = false;
    notifications.push(this);
  }
  on(event, cb) { this.handlers[event] = cb; }
  show() { this.shown = true; }
  click() { if (this.handlers.click) this.handlers.click(); }
  static isSupported() { return true; }
}

const appHandlers = {};
const fakeApp = {
  isPackaged: true,
  getVersion: () => '2.3.5',
  getPath: () => userDataDir,
  setPath: () => {},
  setAppUserModelId: (id) => { fakeApp._aumid = id; },
  requestSingleInstanceLock: () => true,
  whenReady: () => Promise.resolve(),
  on: (event, cb) => { appHandlers[event] = cb; },
  quit: () => {},
  exit: () => {},
};

const fakeElectron = {
  app: fakeApp,
  BrowserWindow: FakeBrowserWindow,
  session: { defaultSession: { setDisplayMediaRequestHandler: () => {} } },
  desktopCapturer: { getSources: () => Promise.resolve([]) },
  ipcMain: { handle: () => {}, on: () => {} },
  dialog: { showSaveDialog: () => Promise.resolve({ canceled: true }) },
  screen: {
    getPrimaryDisplay: () => ({ id: 1, bounds: { x: 0, y: 0 } }),
    getAllDisplays: () => [{ id: 1, bounds: { x: 0, y: 0 } }],
  },
  nativeImage: { createFromBitmap: () => ({ isEmpty: () => true, toJPEG: () => Buffer.alloc(0) }) },
  Notification: FakeNotification,
};

/* ---------------------- fake electron-updater -------------------- */
const updaterHandlers = {};
const updaterCalls = { checkForUpdates: 0, downloadUpdate: 0, quitAndInstall: 0 };
const fakeAutoUpdater = {
  autoDownload: true,
  autoInstallOnAppQuit: true,
  on: (event, cb) => { updaterHandlers[event] = cb; },
  checkForUpdates: () => { updaterCalls.checkForUpdates++; return Promise.resolve(); },
  downloadUpdate: () => { updaterCalls.downloadUpdate++; return Promise.resolve(); },
  quitAndInstall: () => { updaterCalls.quitAndInstall++; },
};

/* --------------------------- module stubs ------------------------ */
const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return fakeElectron;
  if (request === 'electron-updater') return { autoUpdater: fakeAutoUpdater };
  if (request === './server' && parent && parent.filename.endsWith(path.join('desktop', 'main.js'))) {
    return { startEmbeddedServer: async () => ({ url: 'http://127.0.0.1:0', close: () => {} }) };
  }
  return realLoad.apply(this, arguments);
};

async function main() {
  require(path.join(__dirname, '..', 'main.js'));
  // Let the whenReady boot chain settle (installIpc -> server ->
  // createMainWindow -> initAutoUpdate).
  for (let i = 0; i < 20; i++) await new Promise((r) => realSetTimeout(r, 5));

  check('updater wired: check scheduled ~8s after launch and every 6h',
    timeouts.some((t) => t.ms === 8000) && intervals.some((t) => t.ms === 6 * 60 * 60 * 1000),
    `timeouts=${timeouts.map((t) => t.ms)} intervals=${intervals.map((t) => t.ms)}`);
  check('click-only policy intact: autoDownload and autoInstallOnAppQuit are false',
    fakeAutoUpdater.autoDownload === false && fakeAutoUpdater.autoInstallOnAppQuit === false);
  check('Windows toast attribution set from build.appId',
    process.platform !== 'win32' || fakeApp._aumid === 'com.brandavox.scrinus',
    `aumid=${fakeApp._aumid}`);

  const launchCheck = timeouts.find((t) => t.ms === 8000);
  launchCheck.cb();
  check('launch check calls checkForUpdates exactly once', updaterCalls.checkForUpdates === 1,
    `calls=${updaterCalls.checkForUpdates}`);

  /* ---- update found -> toast #1 ---- */
  updaterHandlers['update-available']({ version: '2.3.6' });
  check('renderer still receives update-available with the version',
    sentToRenderer.some((m) => m.channel === 'scrinus:update-available' && m.payload.version === '2.3.6'));
  check('update found -> exactly one system notification, shown',
    notifications.length === 1 && notifications[0].shown === true,
    `count=${notifications.length}`);
  check('notification names the new version and points at the in-app Update click',
    notifications[0] && notifications[0].title === 'Scrinus update available' &&
    notifications[0].body.includes('2.3.6') && notifications[0].body.includes('click Update'),
    notifications[0] && `${notifications[0].title} / ${notifications[0].body}`);

  /* ---- dedupe: same version again (incl. via the 6h re-check) ---- */
  updaterHandlers['update-available']({ version: '2.3.6' });
  intervals.find((t) => t.ms === 6 * 60 * 60 * 1000).cb();
  updaterHandlers['update-available']({ version: '2.3.6' });
  check('same version never re-notifies (dedupe across re-checks)',
    notifications.length === 1, `count=${notifications.length}`);

  /* ---- a different version DOES notify ---- */
  updaterHandlers['update-available']({ version: '2.3.7' });
  check('a newer version notifies again', notifications.length === 2, `count=${notifications.length}`);

  /* ---- toast click: raise the window, nothing else ---- */
  windowMinimized = true;
  windowVisible = false;
  notifications[0].click();
  check('notification click restores + shows + focuses the window',
    focusCalls.restore === 1 && focusCalls.show === 1 && focusCalls.focus === 1,
    JSON.stringify(focusCalls));
  check('notification click never downloads or installs',
    updaterCalls.downloadUpdate === 0 && updaterCalls.quitAndInstall === 0,
    JSON.stringify(updaterCalls));

  /* ---- download complete -> toast #2 ---- */
  updaterHandlers['update-downloaded']({ version: '2.3.6' });
  check('renderer still receives update-ready with the version',
    sentToRenderer.some((m) => m.channel === 'scrinus:update-ready' && m.payload.version === '2.3.6'));
  check('download complete -> ready notification, naming the Restart click',
    notifications.length === 3 && notifications[2].title === 'Scrinus update ready' &&
    notifications[2].body.includes('2.3.6') && notifications[2].body.includes('click Restart'),
    notifications[2] && `${notifications[2].title} / ${notifications[2].body}`);
  updaterHandlers['update-downloaded']({ version: '2.3.6' });
  check('ready state also dedupes per version', notifications.length === 3, `count=${notifications.length}`);

  notifications[2].click();
  check('ready-notification click raises the window and still installs nothing',
    focusCalls.focus === 2 && updaterCalls.downloadUpdate === 0 && updaterCalls.quitAndInstall === 0,
    `focus=${focusCalls.focus} calls=${JSON.stringify(updaterCalls)}`);

  const failed = results.filter((r) => !r.ok);
  console.log(failed.length === 0 ? 'ALL PASS' : `${failed.length} FAILED`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('HARNESS ERROR', err);
  process.exit(2);
});

/**
 * SCRINUS Desktop — Electron main process (PRD v1, Phase 1).
 *
 * A thin, honest shell around the real Scrinus web build:
 *
 *  - Serves the packaged dist/ from an embedded local server on
 *    127.0.0.1 (ephemeral port) and loads /app.html from it, so the
 *    installed app IS the web app, byte for byte (§4.2, §5.1).
 *  - Answers the app's display-media requests itself: the AI
 *    listener's "This computer's sound" source is armed by the app
 *    and answered with the screen + WASAPI loopback audio of the
 *    default output device (§5.2); full-screen recording sources are
 *    chosen in-app from the shell's source list. There is no OS
 *    picker in an installed app — the choice is ours (§5.3).
 *  - Output windows (the audience/stage screens the app opens with
 *    window.open) go fullscreen on a second display when one is
 *    connected (§5.3).
 *  - Recordings save through the native dialog to a real folder.
 *  - Updates come from GitHub Releases via electron-updater: checked
 *    after launch, downloaded in the background, applied only on
 *    the operator's restart — never forced, never mid-service (§5.6).
 *
 * The shell holds NO church data and NO provider keys. The app's
 * data lives in its own storage (its cloud account syncs it; local
 * data moves via the .scrinus file, §5.5).
 */

const { app, BrowserWindow, session, desktopCapturer, ipcMain, dialog, screen, nativeImage, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { startEmbeddedServer } = require('./server');

// Windows toast notifications (update announcements) are attributed
// through the AppUserModelID — it must match the shortcut AUMID
// electron-builder stamps from build.appId, or toasts from a
// packaged install can silently never appear.
if (process.platform === 'win32') {
  try { app.setAppUserModelId('com.brandavox.scrinus'); } catch (e) { /* attribution falls back to the shortcut */ }
}

// Self-test runs get an isolated, throwaway profile so the boot
// check never touches the operator's real data.
if (process.env.SCRINUS_DESKTOP_SELFTEST === '1') {
  try {
    app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scrinus-selftest-')));
  } catch (e) { /* default profile is acceptable for the check */ }
}

let mainWindow = null;
let embedded = null;

// IPC trust boundary (security audit 2026-12-13, M5): bridge calls are
// honoured only from the embedded app's own origin. A page that somehow
// navigates elsewhere inherits no desktop powers.
function isTrustedSender(event) {
  try {
    const url = event && event.senderFrame && event.senderFrame.url;
    return !!embedded && !!url && url.startsWith(embedded.url + '/');
  } catch (e) { return false; }
}
function handleTrusted(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) return null;
    return fn(event, ...args);
  });
}

/* ------------------------------------------------------------------ */
/* Small state file (welcome marker only — never app data)            */
/* ------------------------------------------------------------------ */

function stateFilePath() {
  return path.join(app.getPath('userData'), 'scrinus-desktop-state.json');
}
function readState() {
  try { return JSON.parse(fs.readFileSync(stateFilePath(), 'utf8')); } catch (e) { return {}; }
}
function writeState(patch) {
  const next = { ...readState(), ...patch };
  try {
    fs.mkdirSync(path.dirname(stateFilePath()), { recursive: true });
    fs.writeFileSync(stateFilePath(), JSON.stringify(next));
  } catch (e) { /* a failed marker write only re-offers the welcome */ }
  return next;
}

/* ------------------------------------------------------------------ */
/* Display-media answers (loopback + chosen sources)                  */
/* ------------------------------------------------------------------ */

let loopbackArmedUntil = 0;
let selectedSourceId = null;
let selectedAt = 0;

function installDisplayMediaHandler() {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      if (!sources.length) { callback({}); return; }

      // AI listening source: the app armed loopback just before
      // calling getDisplayMedia — answer with the primary screen's
      // video (discarded by the app immediately) + the system sound
      // of the default output device (WASAPI loopback).
      if (Date.now() < loopbackArmedUntil) {
        loopbackArmedUntil = 0;
        const screenSource = sources.find((s) => s.id.startsWith('screen:')) || sources[0];
        callback({ video: screenSource, audio: 'loopback' });
        return;
      }

      // Full-screen recording: the source the operator picked in the
      // app's own picker, with the system sound included — the same
      // capture the web flow asks the browser picker for.
      if (selectedSourceId && Date.now() - selectedAt < 20000) {
        const chosen = sources.find((s) => s.id === selectedSourceId);
        selectedSourceId = null;
        if (chosen) { callback({ video: chosen, audio: 'loopback' }); return; }
      }

      // Anything unarmed and unchosen is refused — no silent capture.
      callback({});
    } catch (e) {
      callback({});
    }
  });
}

/* ------------------------------------------------------------------ */
/* IPC                                                                */
/* ------------------------------------------------------------------ */

function installIpc() {
  ipcMain.handle('scrinus:get-launch-info', () => ({
    firstRun: !readState().welcomed,
    version: app.getVersion(),
    // The version the operator chose to install in a previous session
    // (set when they click Update in the pinned notice). The app
    // compares it against the running version at boot to show the
    // "Updated" confirmation once the new build is actually running.
    pendingUpdateVersion: readState().pendingUpdateVersion || null
  }));

  ipcMain.handle('scrinus:mark-update-requested', (event, version) => {
    const v = typeof version === 'string' && version.trim() ? version.trim() : null;
    if (!v) return false;
    writeState({ pendingUpdateVersion: v, pendingUpdateAt: new Date().toISOString() });
    return true;
  });

  ipcMain.handle('scrinus:clear-update-pending', () => {
    writeState({ pendingUpdateVersion: null, pendingUpdateAt: null });
    return true;
  });

  ipcMain.handle('scrinus:mark-welcomed', () => {
    writeState({ welcomed: true, welcomedAt: new Date().toISOString() });
    return true;
  });

  handleTrusted('scrinus:arm-loopback', () => {
    loopbackArmedUntil = Date.now() + 8000;
    return true;
  });

  handleTrusted('scrinus:list-sources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 288, height: 176 }
    });
    return sources.map((s) => ({
      id: s.id,
      name: s.name || (s.id.startsWith('screen:') ? 'Screen' : 'Window'),
      thumbnail: (() => { try { return s.thumbnail.toDataURL(); } catch (e) { return ''; } })()
    }));
  });

  handleTrusted('scrinus:select-source', (event, sourceId) => {
    selectedSourceId = typeof sourceId === 'string' ? sourceId : null;
    selectedAt = Date.now();
    return !!selectedSourceId;
  });

  handleTrusted('scrinus:save-recording', async (event, payload) => {
    const rawName = (payload && payload.name) || 'scrinus-recording.webm';
    const safeName = path.basename(String(rawName)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-');
    const recordingsDir = path.join(app.getPath('videos'), 'Scrinus Recordings');
    try { fs.mkdirSync(recordingsDir, { recursive: true }); } catch (e) { /* dialog still defaults sensibly */ }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Scrinus recording',
      defaultPath: path.join(recordingsDir, safeName),
      filters: [{ name: 'Video recording', extensions: ['webm', 'mp4'] }]
    });
    if (result.canceled || !result.filePath) return { saved: false, reason: 'cancelled' };
    const bytes = payload && payload.bytes;
    if (!bytes) return { saved: false, reason: 'empty' };
    fs.writeFileSync(result.filePath, Buffer.from(bytes));
    return { saved: true, path: result.filePath };
  });

  handleTrusted('scrinus:install-update', () => {
    try {
      const { autoUpdater } = require('electron-updater');
      autoUpdater.quitAndInstall();
      return true;
    } catch (e) {
      return false;
    }
  });

  // The ONLY way a download starts: the operator clicked Update in
  // the pinned notice (autoDownload is off — see initAutoUpdate).
  // Resolves true once the update is downloaded (the renderer also
  // gets the 'update-downloaded' signal); false when there is
  // nothing to download or the download failed.
  handleTrusted('scrinus:download-update', async () => {
    try {
      const { autoUpdater } = require('electron-updater');
      await autoUpdater.downloadUpdate();
      return true;
    } catch (e) {
      return false;
    }
  });

  installNdiIpc();
}

/* ------------------------------------------------------------------ */
/* NDI (2026-12-07)                                                    */
/*                                                                     */
/* The service (ndi/service.js) owns the runtime binding; this is    */
/* the shell's side of the wire: BGRA <-> JPEG conversion through    */
/* nativeImage (whose bitmap layout is BGRA on every platform the    */
/* app ships on — little-endian N32) and the IPC surface the app's   */
/* DesktopBridge speaks. The service is created lazily on the first  */
/* NDI call, so a machine without the NDI runtime never pays for it. */
/* ------------------------------------------------------------------ */

let ndiService = null;
let ndiSendBusy = false;

function encodeNdiFrameJpeg(bgra, width, height, stride) {
  let buf = bgra;
  if (stride !== width * 4) {
    // nativeImage wants tightly packed rows — repack from the
    // frame's own stride.
    buf = Buffer.alloc(width * 4 * height);
    for (let y = 0; y < height; y++) {
      bgra.copy(buf, y * width * 4, y * stride, y * stride + width * 4);
    }
  }
  const img = nativeImage.createFromBitmap(buf, { width, height, scaleFactor: 1 });
  if (img.isEmpty()) return null;
  return img.toJPEG(68);
}

function getNdiService() {
  if (ndiService) return ndiService;
  const { loadNdi } = require('./ndi/libndi');
  const { NdiService } = require('./ndi/service');
  ndiService = new NdiService({ binding: loadNdi(), encodeJpeg: encodeNdiFrameJpeg });
  return ndiService;
}

function installNdiIpc() {
  handleTrusted('scrinus:ndi-status', () => {
    try { return getNdiService().status(); } catch (e) { return { available: false, reason: 'error', version: null }; }
  });

  handleTrusted('scrinus:ndi-list-sources', () => {
    try { return getNdiService().listSources(); } catch (e) { return []; }
  });

  handleTrusted('scrinus:ndi-start-receive', (event, payload) => {
    const key = payload && payload.key;
    const sourceName = payload && payload.sourceName;
    if (!key || !sourceName) return false;
    try {
      return getNdiService().startReceiver(key, sourceName, ({ key: k, jpeg }) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('scrinus:ndi-frame', { key: k, bytes: jpeg });
        }
      }, () => { /* a dead receiver simply stops painting */ });
    } catch (e) {
      return false;
    }
  });

  handleTrusted('scrinus:ndi-stop-receive', (event, payload) => {
    const key = payload && payload.key;
    if (!key) return false;
    try { return getNdiService().stopReceiver(key); } catch (e) { return false; }
  });

  handleTrusted('scrinus:ndi-set-send', (event, payload) => {
    try { return getNdiService().setSendEnabled(!!(payload && payload.enabled)); } catch (e) { return false; }
  });

  ipcMain.on('scrinus:ndi-send-frame', (event, payload) => {
    if (!isTrustedSender(event)) return;
    // One frame at a time: a slow decode drops the frame, exactly
    // like the renderer's pump drops ticks.
    if (ndiSendBusy || !payload || !payload.bytes) return;
    ndiSendBusy = true;
    try {
      const img = nativeImage.createFromBuffer(Buffer.from(payload.bytes));
      if (img.isEmpty()) return;
      const size = img.getSize();
      const bgra = img.toBitmap();
      getNdiService().sendFrame({ data: Buffer.from(bgra), width: size.width, height: size.height, stride: size.width * 4 });
    } catch (e) {
      /* a dropped frame is a dropped frame */
    } finally {
      ndiSendBusy = false;
    }
  });
}

/* ------------------------------------------------------------------ */
/* Windows                                                            */
/* ------------------------------------------------------------------ */

function distDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'dist')
    : path.join(__dirname, '..', 'dist');
}

function appIconPath() {
  const ico = path.join(__dirname, 'build', 'icon.ico');
  const png = path.join(__dirname, 'build', 'icon.png');
  if (process.platform === 'win32' && fs.existsSync(ico)) return ico;
  return fs.existsSync(png) ? png : undefined;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1100,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0e0e10',
    icon: appIconPath(),
    title: 'Scrinus',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });

  // The app's own output windows: the main auditorium screen and
  // the stage display are opened with window.open under fixed
  // names. In the shell they go fullscreen on the SECOND display
  // when one is connected; on a single display they open as normal
  // windows, exactly as on the web.
  // Navigation guard (M5): the main window only ever shows the
  // embedded app. Anything else opens in the system browser.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (embedded && url.startsWith(embedded.url + '/')) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
  });

  mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
    const isOutputWindow = frameName === 'ScrinusMainAuditoriumScreen' || frameName === 'ScrinusStageDisplay';
    const isEmbedded = !!embedded && typeof url === 'string' && url.startsWith(embedded.url + '/');
    // M5: only the embedded app's own pages may open as shell windows
    // (with the preload bridge). External links go to the system
    // browser WITHOUT the bridge; everything else is denied.
    if (!isEmbedded) {
      if (/^https?:\/\//i.test(url || '')) shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    }
    const options = {
      width: 1280,
      height: 720,
      autoHideMenuBar: true,
      backgroundColor: '#000000',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    };
    if (isOutputWindow) {
      const primary = screen.getPrimaryDisplay();
      const secondary = screen.getAllDisplays().find((d) => d.id !== primary.id);
      if (secondary) {
        options.x = secondary.bounds.x;
        options.y = secondary.bounds.y;
        options.fullscreen = true;
      }
    }
    return { action: 'allow', overrideBrowserWindowOptions: options };
  });

  mainWindow.loadURL(`${embedded.url}/app.html`);
}

/* ------------------------------------------------------------------ */
/* Auto-update (GitHub Releases; inert in development)                */
/* ------------------------------------------------------------------ */

function initAutoUpdate() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (e) {
    return;
  }
  // The operator drives every step from the pinned notice (owner
  // rule, 2026-12-08): the shell only CHECKS on its own. Nothing
  // downloads until the operator clicks Update, and nothing
  // installs until they click Restart in the notice — the app must
  // never quit, restart or install on its own while they work.
  // (autoDownload/autoInstallOnAppQuit were both true up to 2.3.2:
  // a background-downloaded update installed itself — and
  // relaunched the app — whenever the app happened to quit, which
  // is what closed the app on the operator mid sign-in during the
  // 2.3.2 rollout.)
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  // The app pins an update notice on its opening screen from the
  // moment an update is known about until the operator takes it
  // (owner request, 2026-12-08), so every stage is forwarded to the
  // renderer with the version attached — not just the finish.
  const sendUpdate = (channel, payload) => {
    if (mainWindow) mainWindow.webContents.send(channel, payload);
  };
  // The update also announces itself at the OS level (owner
  // request, 2026-12-08): a Windows toast when an update is FOUND
  // and another when it is DOWNLOADED and waiting — the in-app
  // pinned notice is easy to miss when the window sits minimized
  // or behind the service. The toast only ever RAISES the app: it
  // never downloads, installs or restarts anything (the click-only
  // rule above is unchanged — those stay on the notice's own
  // Update / Restart buttons). One toast per state per version, so
  // the 6-hourly re-check never nags twice about the same update.
  const focusMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  };
  const notifiedUpdateStates = { available: null, ready: null };
  const notifyUpdate = (state, version, title, body) => {
    const key = version || '(unknown)';
    if (notifiedUpdateStates[state] === key) return;
    notifiedUpdateStates[state] = key;
    try {
      if (!Notification.isSupported()) return;
      const toast = new Notification({ title, body });
      toast.on('click', focusMainWindow);
      toast.show();
    } catch (e) { /* a failed toast must never disturb the service */ }
  };
  autoUpdater.on('update-available', (info) => {
    const version = (info && info.version) || null;
    sendUpdate('scrinus:update-available', { version });
    notifyUpdate('available', version, 'Scrinus update available',
      version
        ? `Scrinus ${version} is ready to download. Open Scrinus and click Update in the notice to get it.`
        : 'A new Scrinus version is ready to download. Open Scrinus and click Update in the notice to get it.');
  });
  autoUpdater.on('download-progress', (progress) => {
    const raw = (progress && progress.percent) || 0;
    sendUpdate('scrinus:update-progress', { percent: Math.max(0, Math.min(100, Math.round(raw))) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    const version = (info && info.version) || null;
    sendUpdate('scrinus:update-ready', { version });
    notifyUpdate('ready', version, 'Scrinus update ready',
      version
        ? `Scrinus ${version} has been downloaded and is waiting. Open Scrinus and click Restart in the notice to install it.`
        : 'Your Scrinus update has been downloaded and is waiting. Open Scrinus and click Restart in the notice to install it.');
  });
  autoUpdater.on('error', (err) => {
    // Offline or no release published yet: stay silent in the app;
    // the service must never be interrupted by an update check.
    // The notice only reacts to an error while a download it
    // started is in flight (it falls back to offering Update).
    console.warn('[SCRINUS Desktop] Update check failed:', err && err.message);
    sendUpdate('scrinus:update-error', { message: (err && err.message) || null });
  });
  const check = () => { autoUpdater.checkForUpdates().catch(() => {}); };
  setTimeout(check, 8000);
  setInterval(check, 6 * 60 * 60 * 1000);
}

/* ------------------------------------------------------------------ */
/* Self-test (SCRINUS_DESKTOP_SELFTEST=1): proves the packaged-shape  */
/* boot in CI/sandbox — bridge present, app rendered, server live.    */
/* ------------------------------------------------------------------ */

function runSelfTest() {
  const finish = (code, extra) => {
    console.log(`[SELFTEST] done code=${code} ${extra || ''}`);
    app.exit(code);
  };
  const deadline = setTimeout(() => finish(2, 'timeout'), 45000);
  mainWindow.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      try {
        const probe = await mainWindow.webContents.executeJavaScript(`(async () => {
          const out = { href: location.href, title: document.title };
          out.bridge = !!(window.scrinusDesktop && window.scrinusDesktop.isDesktopApp);
          out.launchInfo = out.bridge ? await window.scrinusDesktop.getLaunchInfo() : null;
          out.appChildren = document.getElementById('app') ? document.getElementById('app').childElementCount : -1;
          out.welcomeShown = !!document.querySelector('#scrinus-desktop-welcome');
          const r = await fetch('/bundle.js', { method: 'HEAD' });
          out.bundleStatus = r.status;
          out.audioSourceOptions = !!document.querySelector('#set-audio-source') || 'settings-not-open';
          return out;
        })()`);
        console.log('[SELFTEST] probe ' + JSON.stringify(probe));
        clearTimeout(deadline);
        const ok = probe.bridge === true && probe.bundleStatus === 200 && probe.appChildren > 0 &&
          probe.launchInfo && probe.launchInfo.firstRun === true && probe.welcomeShown === true;
        finish(ok ? 0 : 1, JSON.stringify(probe));
      } catch (e) {
        clearTimeout(deadline);
        finish(1, 'probe-error ' + (e && e.message));
      }
    }, 3500);
  });
}

/* ------------------------------------------------------------------ */
/* Boot                                                               */
/* ------------------------------------------------------------------ */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    installDisplayMediaHandler();
    installIpc();
    embedded = await startEmbeddedServer(distDir());
    console.log(`[SCRINUS Desktop] Serving ${distDir()} at ${embedded.url}`);
    createMainWindow();
    initAutoUpdate();
    if (process.env.SCRINUS_DESKTOP_SELFTEST === '1') runSelfTest();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  }).catch((err) => {
    console.error('[SCRINUS Desktop] Boot failed:', err);
    app.exit(1);
  });

  app.on('before-quit', () => {
    if (ndiService) {
      try { ndiService.shutdown(); } catch (e) { /* shutting down anyway */ }
      ndiService = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

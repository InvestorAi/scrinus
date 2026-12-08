/**
 * SCRINUS Desktop — preload bridge.
 *
 * Exposes exactly one small, explicit API to the app:
 * window.scrinusDesktop. The renderer-side facade is
 * src/core/desktopBridge.js; nothing else in the app touches IPC.
 * No node access is given to the page — every capability is a
 * named, single-purpose call into the main process.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('scrinusDesktop', {
  /** Marker the renderer checks before offering desktop features. */
  isDesktopApp: true,

  /** { firstRun, version, pendingUpdateVersion } — drives the one-time welcome/import and the post-update "Updated" confirmation. */
  getLaunchInfo: () => ipcRenderer.invoke('scrinus:get-launch-info'),

  /** Record that the first-run welcome has been shown. */
  markWelcomed: () => ipcRenderer.invoke('scrinus:mark-welcomed'),

  /** Record the version the operator clicked Update for, so the next launch can prove the update landed. */
  markUpdateRequested: (version) => ipcRenderer.invoke('scrinus:mark-update-requested', version),

  /** Clear the pending-update marker once the "Updated" confirmation has been acknowledged. */
  clearUpdatePending: () => ipcRenderer.invoke('scrinus:clear-update-pending'),

  /**
   * Arm the one-shot loopback answer: the NEXT display-media request
   * from this app is answered with the screen source + system
   * (WASAPI loopback) audio. Short-lived; used by the AI listener's
   * "This computer's sound" source.
   */
  armLoopback: () => ipcRenderer.invoke('scrinus:arm-loopback'),

  /** Screen/window sources (with thumbnails) for the in-app picker. */
  listSources: () => ipcRenderer.invoke('scrinus:list-sources'),

  /** Tell the shell which source the operator picked. */
  selectSource: (sourceId) => ipcRenderer.invoke('scrinus:select-source', sourceId),

  /**
   * Native save dialog + write for a finished recording.
   * Resolves { saved: true, path } | { saved: false, reason }.
   */
  saveRecording: (name, bytes) => ipcRenderer.invoke('scrinus:save-recording', { name, bytes }),

  /**
   * Update lifecycle signals for the pinned update notice. Each
   * callback receives a small payload ({ version } / { percent }).
   * Each returns an unsubscribe function. Every step is the
   * operator's click: downloadUpdate starts the download (nothing
   * downloads on its own), installUpdate restarts into a downloaded
   * update. Nothing is ever forced.
   */
  onUpdateAvailable: (callback) => {
    const handler = (event, payload) => callback(payload || {});
    ipcRenderer.on('scrinus:update-available', handler);
    return () => ipcRenderer.removeListener('scrinus:update-available', handler);
  },

  onUpdateProgress: (callback) => {
    const handler = (event, payload) => callback(payload || {});
    ipcRenderer.on('scrinus:update-progress', handler);
    return () => ipcRenderer.removeListener('scrinus:update-progress', handler);
  },

  /** Fires when an auto-update has downloaded and is ready to install. */
  onUpdateReady: (callback) => {
    const handler = (event, payload) => callback(payload || {});
    ipcRenderer.on('scrinus:update-ready', handler);
    return () => ipcRenderer.removeListener('scrinus:update-ready', handler);
  },

  /** Fires when an update check/download errors (the notice only reacts mid-download). */
  onUpdateError: (callback) => {
    const handler = (event, payload) => callback(payload || {});
    ipcRenderer.on('scrinus:update-error', handler);
    return () => ipcRenderer.removeListener('scrinus:update-error', handler);
  },

  /** Start downloading the offered update (operator clicked Update). Resolves true once downloaded. */
  downloadUpdate: () => ipcRenderer.invoke('scrinus:download-update'),

  /** Restart into the downloaded update (operator clicked Restart in the notice). */
  installUpdate: () => ipcRenderer.invoke('scrinus:install-update'),

  /* --- NDI (2026-12-07) -------------------------------------------
   * The shell's main process hosts the network side (discovery,
   * receivers, the "Scrinus Program" sender) — see ndi/service.js.
   * Frames cross as JPEG bytes in both directions. */

  /** { available, reason, version } for NDI on this machine. */
  ndiStatus: () => ipcRenderer.invoke('scrinus:ndi-status'),

  /** [{ name, url }] — NDI sources visible on the local network. */
  ndiListSources: () => ipcRenderer.invoke('scrinus:ndi-list-sources'),

  /** Start receiving a source for a Studio input id. */
  ndiStartReceive: (key, sourceName) => ipcRenderer.invoke('scrinus:ndi-start-receive', { key, sourceName }),

  /** Stop the receiver keyed by a Studio input id. */
  ndiStopReceive: (key) => ipcRenderer.invoke('scrinus:ndi-stop-receive', { key }),

  /**
   * Received NDI frames: callback({ key, bytes }) with JPEG bytes.
   * Returns an unsubscribe function.
   */
  onNdiFrame: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on('scrinus:ndi-frame', handler);
    return () => ipcRenderer.removeListener('scrinus:ndi-frame', handler);
  },

  /** Turn the "Scrinus Program" NDI network source on or off. */
  ndiSetSend: (enabled) => ipcRenderer.invoke('scrinus:ndi-set-send', { enabled }),

  /** One Program frame (JPEG bytes) for the NDI send. Fire-and-forget. */
  ndiSendFrame: (bytes, width, height) => ipcRenderer.send('scrinus:ndi-send-frame', { bytes, width, height })
});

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

  /** { firstRun, version } — drives the one-time welcome/import. */
  getLaunchInfo: () => ipcRenderer.invoke('scrinus:get-launch-info'),

  /** Record that the first-run welcome has been shown. */
  markWelcomed: () => ipcRenderer.invoke('scrinus:mark-welcomed'),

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
   * Fires when an auto-update has downloaded and is ready. Returns
   * an unsubscribe function. Installing is always the operator's
   * choice (installUpdate), never forced.
   */
  onUpdateReady: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('scrinus:update-ready', handler);
    return () => ipcRenderer.removeListener('scrinus:update-ready', handler);
  },

  /** Restart into the downloaded update (operator-initiated). */
  installUpdate: () => ipcRenderer.invoke('scrinus:install-update')
});

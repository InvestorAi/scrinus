// src/core/desktopBridge.js
function shell() {
  try {
    return typeof window !== "undefined" && window.scrinusDesktop ? window.scrinusDesktop : null;
  } catch (e) {
    return null;
  }
}
var DesktopBridge = {
  /** True only inside the installed Windows app. */
  isDesktop() {
    const s = shell();
    return !!(s && s.isDesktopApp);
  },
  /**
   * Launch facts from the shell: { isDesktop, firstRun, version,
   * pendingUpdateVersion }. On the web: isDesktop false, rest null.
   */
  async getLaunchInfo() {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.getLaunchInfo !== "function") {
      return { isDesktop: false, firstRun: false, version: null, pendingUpdateVersion: null };
    }
    try {
      const info = await s.getLaunchInfo();
      return {
        isDesktop: true,
        firstRun: !!(info && info.firstRun),
        version: info && info.version || null,
        pendingUpdateVersion: info && info.pendingUpdateVersion || null
      };
    } catch (e) {
      return { isDesktop: true, firstRun: false, version: null, pendingUpdateVersion: null };
    }
  },
  /**
   * Accounts server base URL provided by the shell itself, if it
   * exposes one as a synchronous preload property (`accountsBaseUrl`).
   * The Phase 1 shell does not — this returns null there, and the
   * accounts resolver falls back to its bridge-presence rule
   * (bridge present ⇒ production accounts server). A future shell
   * can steer accounts by setting the property, no app change needed.
   */
  getAccountsBaseUrl() {
    const s = shell();
    if (!s || !s.isDesktopApp) return null;
    const v = typeof s.accountsBaseUrl === "string" ? s.accountsBaseUrl.trim().replace(/\/+$/, "") : "";
    return v || null;
  },
  /** Tell the shell the first-run welcome has been shown (once). */
  async markWelcomed() {
    const s = shell();
    if (!s || typeof s.markWelcomed !== "function") return false;
    try {
      await s.markWelcomed();
      return true;
    } catch (e) {
      return false;
    }
  },
  /**
   * Record the version the operator clicked Update for. The shell
   * keeps it across the restart the install causes, so the next
   * launch can show the "Updated" confirmation (see updateNotice).
   */
  async markUpdateRequested(version) {
    const s = shell();
    if (!s || typeof s.markUpdateRequested !== "function" || !version) return false;
    try {
      await s.markUpdateRequested(version);
      return true;
    } catch (e) {
      return false;
    }
  },
  /** Clear the pending-update marker (Updated notice acknowledged). */
  async clearUpdatePending() {
    const s = shell();
    if (!s || typeof s.clearUpdatePending !== "function") return false;
    try {
      await s.clearUpdatePending();
      return true;
    } catch (e) {
      return false;
    }
  },
  /**
   * Capture this computer's sound (system/loopback audio) as a
   * MediaStream with a single audio track. Desktop only.
   * Returns the stream, or null when unavailable/denied — callers
   * fall back to the microphone and say so.
   */
  async getSystemSoundStream() {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.armLoopback !== "function") return null;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return null;
    try {
      await s.armLoopback();
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      stream.getVideoTracks().forEach((t) => {
        try {
          t.stop();
        } catch (e) {
        }
      });
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) return null;
      return new MediaStream(audioTracks);
    } catch (e) {
      return null;
    }
  },
  /**
   * Full-screen recording source on desktop: ask the shell for the
   * screen/window sources, let the operator pick one in-app (flat
   * menu, same visual language as the Record mode menu), then run
   * the capture the shell has been told to expect. Desktop only;
   * returns a MediaStream or null (web / cancelled / denied).
   */
  async getScreenShareStream() {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.listSources !== "function" || typeof s.selectSource !== "function") return null;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return null;
    let sources;
    try {
      sources = await s.listSources();
    } catch (e) {
      return null;
    }
    if (!Array.isArray(sources) || !sources.length) return null;
    const chosen = await pickSourceInApp(sources);
    if (!chosen) return null;
    try {
      await s.selectSource(chosen);
      return await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    } catch (e) {
      return null;
    }
  },
  /**
   * Save a finished recording through the native dialog (desktop).
   * Returns { saved: true, path } | { saved: false, reason } — on
   * 'cancelled' the caller falls back to the browser download so a
   * recording is never lost. Web: always { saved: false }.
   * @param {string} suggestedName
   * @param {Uint8Array} bytes
   */
  async saveRecordingFile(suggestedName, bytes) {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.saveRecording !== "function") {
      return { saved: false, reason: "not-desktop" };
    }
    try {
      const res = await s.saveRecording(suggestedName, bytes);
      if (res && res.saved && res.path) return { saved: true, path: res.path };
      return { saved: false, reason: res && res.reason || "cancelled" };
    } catch (e) {
      return { saved: false, reason: "error" };
    }
  },
  /**
   * Subscribe to the auto-update lifecycle for the pinned update
   * notice: "available" (a new version exists; nothing downloads
   * until the operator clicks Update), "progress" (download
   * percentage, only ever after that click), "ready" (downloaded;
   * the notice then waits for the operator's Restart click —
   * installing is never automatic) and "error" (a check/download
   * failed). Callbacks receive { version } / { percent } payloads.
   * On the web all four are inert.
   */
  onUpdateAvailable(callback) {
    const s = shell();
    if (!s || typeof s.onUpdateAvailable !== "function") return () => {
    };
    try {
      return s.onUpdateAvailable((payload) => {
        try {
          callback(payload || {});
        } catch (e) {
        }
      }) || (() => {
      });
    } catch (e) {
      return () => {
      };
    }
  },
  onUpdateProgress(callback) {
    const s = shell();
    if (!s || typeof s.onUpdateProgress !== "function") return () => {
    };
    try {
      return s.onUpdateProgress((payload) => {
        try {
          callback(payload || {});
        } catch (e) {
        }
      }) || (() => {
      });
    } catch (e) {
      return () => {
      };
    }
  },
  /**
   * Subscribe to "an update has downloaded and is ready to install".
   * The callback receives { version } and fires at most once per
   * session; installing is always the operator's Restart click.
   */
  onUpdateReady(callback) {
    const s = shell();
    if (!s || typeof s.onUpdateReady !== "function") return () => {
    };
    try {
      return s.onUpdateReady((payload) => {
        try {
          callback(payload || {});
        } catch (e) {
        }
      }) || (() => {
      });
    } catch (e) {
      return () => {
      };
    }
  },
  /** Subscribe to update errors; the notice only reacts mid-download. */
  onUpdateError(callback) {
    const s = shell();
    if (!s || typeof s.onUpdateError !== "function") return () => {
    };
    try {
      return s.onUpdateError((payload) => {
        try {
          callback(payload || {});
        } catch (e) {
        }
      }) || (() => {
      });
    } catch (e) {
      return () => {
      };
    }
  },
  /**
   * Start downloading the offered update (the operator clicked
   * Update in the pinned notice — the shell never downloads on its
   * own). Resolves true once the update is downloaded, false when
   * there is nothing to download or the download failed.
   */
  async downloadUpdate() {
    const s = shell();
    if (!s || typeof s.downloadUpdate !== "function") return false;
    try {
      return !!await s.downloadUpdate();
    } catch (e) {
      return false;
    }
  },
  /** Restart into the downloaded update (operator's Restart click only). */
  async installUpdate() {
    const s = shell();
    if (!s || typeof s.installUpdate !== "function") return false;
    try {
      await s.installUpdate();
      return true;
    } catch (e) {
      return false;
    }
  },
  /* ---------------------------------------------------------------- */
  /* NDI (desktop app only, 2026-12-07). The shell's main process     */
  /* hosts the network side: it discovers NDI sources on the local    */
  /* network, receives the ones the Studio asks for (forwarding the   */
  /* picture here as JPEG frames), and publishes the Program output   */
  /* as the "Scrinus Program" NDI source from frames this side sends. */
  /* On the web every call is inert: status reports unavailable,      */
  /* lists are empty, starts fail — the Studio shows its desktop      */
  /* wording instead of dead controls.                                */
  /* ---------------------------------------------------------------- */
  /**
   * NDI availability on this machine:
   * { available, reason, version } — reason is 'not-desktop' on the
   * web, 'runtime-missing' when the shell cannot load the NDI
   * runtime, 'error' for anything else.
   */
  async ndiStatus() {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.ndiStatus !== "function") {
      return { available: false, reason: "not-desktop", version: null };
    }
    try {
      const st = await s.ndiStatus();
      return {
        available: !!(st && st.available),
        reason: st && st.reason || "error",
        version: st && st.version || null
      };
    } catch (e) {
      return { available: false, reason: "error", version: null };
    }
  },
  /** NDI sources currently visible on the local network:
   *  [{ name, url }] — empty on the web / when unavailable. */
  async ndiListSources() {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.ndiListSources !== "function") return [];
    try {
      const list = await s.ndiListSources();
      return Array.isArray(list) ? list.filter((x) => x && typeof x.name === "string") : [];
    } catch (e) {
      return [];
    }
  },
  /** Start receiving an NDI source for a Studio input. The shell
   *  keys the receiver by the input id; frames arrive through
   *  onNdiFrame with the same key. Resolves true when receiving. */
  async ndiStartReceive(inputId, sourceName) {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.ndiStartReceive !== "function") return false;
    try {
      return !!await s.ndiStartReceive(inputId, sourceName);
    } catch (e) {
      return false;
    }
  },
  /** Stop receiving the source keyed by a Studio input id. */
  async ndiStopReceive(inputId) {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.ndiStopReceive !== "function") return false;
    try {
      return !!await s.ndiStopReceive(inputId);
    } catch (e) {
      return false;
    }
  },
  /** Subscribe to received NDI frames: callback({ key, bytes })
   *  where bytes is a Uint8Array of JPEG data. Returns an
   *  unsubscribe function. Inert on the web. */
  onNdiFrame(callback) {
    const s = shell();
    if (!s || typeof s.onNdiFrame !== "function") return () => {
    };
    try {
      return s.onNdiFrame((frame) => {
        try {
          callback(frame);
        } catch (e) {
        }
      }) || (() => {
      });
    } catch (e) {
      return () => {
      };
    }
  },
  /** Turn the "Scrinus Program" NDI network source on or off in
   *  the shell. Resolves the shell's resulting state. */
  async ndiSetSend(enabled) {
    const s = shell();
    if (!s || !s.isDesktopApp || typeof s.ndiSetSend !== "function") return false;
    try {
      return !!await s.ndiSetSend(!!enabled);
    } catch (e) {
      return false;
    }
  },
  /** Hand one Program frame (JPEG bytes) to the shell for the NDI
   *  send. Fire-and-forget: the send pump drops ticks rather than
   *  queue when a frame is still in flight. */
  ndiSendFrame(bytes, width, height) {
    const s = shell();
    if (!s || typeof s.ndiSendFrame !== "function") return;
    try {
      s.ndiSendFrame(bytes, width, height);
    } catch (e) {
    }
  }
};
function pickSourceInApp(sources) {
  return new Promise((resolve) => {
    const prev = document.querySelector("#scrinus-share-source-menu");
    if (prev) prev.remove();
    const wrap = document.createElement("div");
    wrap.id = "scrinus-share-source-menu";
    wrap.style.cssText = "position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;";
    const card = document.createElement("div");
    card.style.cssText = "width:340px;max-height:80vh;overflow:auto;background:#252529;border:1px solid #3a3a40;border-radius:8px;box-shadow:0 18px 50px rgba(0,0,0,0.6);padding:12px;color:#f2f4f7;font-family:inherit;box-sizing:border-box;";
    const title = document.createElement("div");
    title.style.cssText = "font-size:12px;font-weight:800;letter-spacing:0.06em;color:#c9ced4;margin:2px 4px 10px;";
    title.textContent = "SHARE WHICH SCREEN OR WINDOW?";
    card.appendChild(title);
    const done = (val) => {
      wrap.remove();
      resolve(val);
    };
    sources.forEach((src) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.style.cssText = "display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:#1e1e22;border:1px solid #3a3a40;border-radius:6px;padding:8px 10px;margin-bottom:8px;cursor:pointer;color:#f2f4f7;";
      if (src.thumbnail) {
        const img = document.createElement("img");
        img.src = src.thumbnail;
        img.alt = "";
        img.style.cssText = "width:72px;height:44px;object-fit:cover;border-radius:4px;flex:none;background:#000;";
        btn.appendChild(img);
      }
      const label = document.createElement("span");
      label.style.cssText = "font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
      label.textContent = src.name || "Screen";
      btn.appendChild(label);
      btn.addEventListener("click", () => done(src.id));
      card.appendChild(btn);
    });
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.style.cssText = "display:block;width:100%;background:transparent;border:none;padding:7px;cursor:pointer;color:#8a8f98;font-size:12px;";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => done(null));
    card.appendChild(cancel);
    wrap.appendChild(card);
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) done(null);
    });
    document.body.appendChild(wrap);
  });
}

export {
  DesktopBridge
};

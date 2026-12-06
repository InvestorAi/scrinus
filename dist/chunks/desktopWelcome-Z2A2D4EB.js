import {
  importDataBackup,
  parseDataBackup
} from "./chunk-FLNEGO4W.js";
import "./chunk-R535TOEY.js";
import {
  DesktopBridge
} from "./chunk-P5OTCUQH.js";
import {
  eventBus
} from "./chunk-C2MLPW4X.js";
import "./chunk-B6N4K7NU.js";
import "./chunk-KNBZO42H.js";

// src/app/desktopWelcome.js
async function maybeShowDesktopWelcome() {
  const info = await DesktopBridge.getLaunchInfo();
  if (!info.isDesktop || !info.firstRun) return false;
  if (document.querySelector("#scrinus-desktop-welcome")) return true;
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.id = "scrinus-desktop-welcome";
    wrap.style.cssText = "position:fixed;inset:0;z-index:10001;background:rgba(4,6,10,0.72);display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;";
    wrap.innerHTML = `
      <div style="width:440px;max-width:94vw;background:#252529;border:1px solid #3a3a40;border-radius:12px;box-shadow:0 24px 60px rgba(0,0,0,0.65);padding:26px 26px 20px;color:#f2f4f7;font-family:inherit;box-sizing:border-box;text-align:center;">
        <img src="/assets/scrinus-lockup-white.png" alt="SCRINUS" style="width:min(230px,70%);height:auto;margin-bottom:14px;" />
        <h2 style="margin:0 0 8px;font-size:19px;font-weight:800;">Welcome to Scrinus on this computer</h2>
        <p style="margin:0 0 18px;font-size:13.5px;line-height:1.6;color:#b9bec7;">This installed app starts with its own local library. If this church already uses Scrinus in a browser, bring its songs, custom scriptures, announcements, decks and settings across with the data file exported from <strong style="color:#e7eaee;">Admin \u2192 Data</strong> there. Your account's cloud data returns when you sign in. Provider keys are never in the file \u2014 they are re-entered once here, by you.</p>
        <button type="button" data-welcome="import" style="display:block;width:100%;background:#2f7fe0;border:1px solid #2f7fe0;border-radius:7px;padding:11px 14px;margin-bottom:9px;cursor:pointer;color:#fff;font-size:14px;font-weight:700;">Import from a Scrinus backup (.scrinus)</button>
        <button type="button" data-welcome="signin" style="display:block;width:100%;background:#1e1e22;border:1px solid #3a3a40;border-radius:7px;padding:11px 14px;margin-bottom:9px;cursor:pointer;color:#f2f4f7;font-size:14px;font-weight:600;">Sign in to my church account</button>
        <button type="button" data-welcome="fresh" style="display:block;width:100%;background:transparent;border:none;padding:8px;cursor:pointer;color:#9ba1ab;font-size:13px;">Start fresh on this computer</button>
        <input type="file" accept=".scrinus" style="display:none;" />
      </div>
    `;
    document.body.appendChild(wrap);
    const fileInput = wrap.querySelector('input[type="file"]');
    const finish = async (shown) => {
      await DesktopBridge.markWelcomed();
      wrap.remove();
      resolve(shown);
    };
    wrap.querySelector('[data-welcome="import"]').addEventListener("click", () => fileInput.click());
    wrap.querySelector('[data-welcome="signin"]').addEventListener("click", () => finish(true));
    wrap.querySelector('[data-welcome="fresh"]').addEventListener("click", () => finish(true));
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const summary = await importDataBackup(parseDataBackup(text));
        const landed = Object.values(summary.tables).reduce((a, b) => a + b, 0);
        eventBus.emit("toast:notify", {
          type: "success",
          title: "Backup Imported",
          message: `${landed} items restored${summary.settingsApplied ? " and settings applied" : ""}. Reloading Scrinus\u2026`
        });
        await DesktopBridge.markWelcomed();
        setTimeout(() => location.reload(), 900);
        wrap.remove();
        resolve(true);
      } catch (err) {
        eventBus.emit("toast:notify", {
          type: "danger",
          title: "Import Failed",
          message: err.message || "That file could not be imported."
        });
      }
    });
  });
}
export {
  maybeShowDesktopWelcome
};

/**
 * SCRINUS Main Bootstrapper
 * Initializes offline database engine and launches AppRouter.
 */

import { db } from '../database/db.js';
import { DemoPurgeMigration } from '../database/demoPurgeMigration.js';
import { AppRouter } from './router.js';
import { AccountSync } from '../features/accounts/syncEngine.js';
import { toastManager } from '../components/toast.js';
import { SafeBoundary } from '../core/errors.js';
import { liveStore } from '../stores/liveStore.js';
import { presentationStore } from '../stores/presentationStore.js';
import { appStore } from '../stores/appStore.js';
import { aiStore } from '../stores/aiStore.js';
import { PermissionsEngine } from '../core/permissions.js';
import { eventBus } from '../core/eventBus.js';
import { startBootIntro } from './bootIntro.js';

// Boot intro (owner, 2026-12-05): the animated logo show goes up
// FIRST, before any boot work, and plays over the app while it
// loads underneath. It can never block or break the boot
// (self-contained, skippable, hard-capped — see bootIntro.js).
startBootIntro();

async function bootstrap() {
  console.log('[SCRINUS] Bootstrapping Church Presentation & Ministry OS...');

  // 0. Apply saved console preferences (theme, density, transitions)
  try {
    appStore.applyConsoleSettings();
    // Only for operators allowed to configure AI — a saved preference must
    // never trigger a permission-denied toast during boot.
    if (PermissionsEngine.hasPermission(appStore.getState().currentUser, 'can_manage_ai')) {
      if (appStore.settings?.aiAutopilot) aiStore.setAutopilotMode(appStore.settings.aiAutopilot);
      if (appStore.settings?.aiAutoThreshold) aiStore.setAutoApproveThreshold(appStore.settings.aiAutoThreshold);
    }
  } catch (err) { /* preferences must never block boot */ }

  // 0b. Account identity (accounts phase): with a saved session, the
  // workspace/church and the current user come from the church account —
  // applied synchronously from the cached session so the very first render
  // already carries the right identity. Validation + library sync happen
  // in the background below; neither may block the boot.
  try {
    AccountSync.applyIdentity();
  } catch (err) { /* identity must never block boot */ }

  // 1. Initialize main application router IMMEDIATELY so the entire workspace renders
  try {
    AppRouter.init();
    console.log('[SCRINUS Router] Shell and navigation mounted.');
  } catch (err) {
    console.error('[SCRINUS Router Error]:', err);
  }

  // 2. Initialize offline-first relational database and seed foundational assets in background
  try {
    await db.init();
    console.log('[SCRINUS DB] Relational storage ready (Bibles, Songs, Outputs, Services).');
    // 2a. One-time demo purge (design pass WS1): installs created before
    // the production cleanup still hold the old seed records in stored
    // data. Remove exactly those (seed id + fingerprint matched — user
    // records always survive) before library views read them. Idempotent;
    // version-flagged; a failed purge retries on the next boot.
    try {
      const purgeReport = await DemoPurgeMigration.run(db, { blankChurch: appStore.getState().church });
      if (!purgeReport.skipped && (purgeReport.total > 0 || purgeReport.mirrorsScrubbed > 0 || purgeReport.profilesScrubbed > 0)) {
        console.info('[SCRINUS] Demo seed purge complete:', purgeReport);
      }
    } catch (purgeErr) {
      console.warn('[SCRINUS] Demo seed purge failed (will retry next boot):', purgeErr);
    }
    // Restore the operator's saved presentation deck (decks persist to
    // IndexedDB — a reload no longer resets the editor to a blank deck).
    await presentationStore.loadPersistedDeck();
    // Load the FULL bundled Bible (KJV + WEB data assets) in the
    // background: fetches the separate data files, seeds IndexedDB and
    // feeds the AI scripture index. Fire-and-forget — the shell is
    // already up, and Bible views trigger the same load on demand.
    import('../features/bible/bibleData.js').then(({ BibleData }) => BibleData.ensureLoaded()).catch(() => {});
  } catch (err) {
    console.warn('[SCRINUS DB] Storage initialized with warnings:', err);
  }

  // 2b. Account sync — validates the saved session against the accounts
  // server, pulls the church's synced stores, then keeps them in step in
  // the background. Fully optional: no session, no sync; offline, the app
  // runs on local data exactly as before.
  // Fire-and-forget: a slow accounts server must never delay the boot.
  // After the first cycle resolves, re-run the raw demo purge once: a
  // pull from a stale server copy could resurrect seed rows, and the next
  // push must upload the cleaned store instead.
  AccountSync.start()
    .then(() => DemoPurgeMigration.recheck(db))
    .then((recheck) => {
      if (recheck && recheck.total > 0) console.info('[SCRINUS] Post-sync demo purge recheck removed:', recheck.removed);
    })
    .catch((err) => {
      console.warn('[SCRINUS Accounts] Sync unavailable at boot:', err);
    });

  // 3. Control API console — activates only when served by the SCRINUS
  // broadcast server (it probes /api/v1/health and stays inert elsewhere).
  // Optional infrastructure: it must never block or break the boot.
  try {
    const { initControlClient } = await import('../features/remote/controlClient.js');
    await initControlClient();
  } catch (err) {
    console.warn('[SCRINUS API] Control API console unavailable:', err);
  }

  // 3c. Program video bridge: carries the Studio Program picture
  // (camera / media inputs) to the Output Window and Stage Display,
  // which otherwise only ever receive slides over the display bus.
  // Inert until an output window opens; must never block the boot.
  try {
    const { ProgramVideoBridge } = await import('../core/programVideoBridge.js');
    ProgramVideoBridge.start();
  } catch (err) {
    console.warn('[SCRINUS Outputs] Program video bridge unavailable:', err);
  }

  // 3b. Desktop first-run welcome (Windows app only, PRD v1 §5.5):
  // on the installed app's first launch, offer the .scrinus backup
  // import / sign-in / start-fresh choice exactly once. The bridge
  // is absent on the web, where this is a complete no-op. Also wire
  // the auto-update "ready" signal here: a downloaded update is
  // offered, never forced (and never mid-service — installing is
  // the operator's click, on their timing).
  try {
    const { maybeShowDesktopWelcome } = await import('./desktopWelcome.js');
    await maybeShowDesktopWelcome();
    const { DesktopBridge } = await import('../core/desktopBridge.js');
    DesktopBridge.onUpdateReady(() => {
      eventBus.emit('toast:notify', {
        type: 'info',
        title: 'Scrinus Update Ready',
        message: 'A new version of Scrinus has downloaded. Restart the app when ready to apply it — nothing is forced.'
      });
    });
  } catch (err) {
    console.warn('[SCRINUS Desktop] Desktop shell extras unavailable:', err);
  }

  // 4. Session recovery notice + live undo shortcut (2026-12-03).
  // If the app reloaded mid-service, liveStore already restored the exact
  // live output from its recovery snapshot — tell the operator it happened
  // so the recovery is trusted, not surprising.
  if (liveStore.recoveredSessionAt) {
    eventBus.emit('toast:notify', {
      type: 'info',
      title: 'Session Recovered',
      message: 'Your live output was restored exactly as it was before the interruption.'
    });
  }
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
      if (liveStore.canUndo()) {
        e.preventDefault();
        liveStore.undo();
      }
    }
  });

  console.log('[SCRINUS] System operational. Control room online.');
}

const init = () => {
  SafeBoundary.runSafeAsync('System Bootstrap', bootstrap);
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}


/**
 * SCRINUS Main Bootstrapper
 * Initializes offline database engine and launches AppRouter.
 */

import { db } from '../database/db.js';
import { AppRouter } from './router.js';
import { toastManager } from '../components/toast.js';
import { SafeBoundary } from '../core/errors.js';
import { liveStore } from '../stores/liveStore.js';
import { appStore } from '../stores/appStore.js';
import { aiStore } from '../stores/aiStore.js';
import { PermissionsEngine } from '../core/permissions.js';
import { eventBus } from '../core/eventBus.js';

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
  } catch (err) {
    console.warn('[SCRINUS DB] Storage initialized with warnings:', err);
  }

  // 3. Control API console — activates only when served by the SCRINUS
  // broadcast server (it probes /api/v1/health and stays inert elsewhere).
  // Optional infrastructure: it must never block or break the boot.
  try {
    const { initControlClient } = await import('../features/remote/controlClient.js');
    await initControlClient();
  } catch (err) {
    console.warn('[SCRINUS API] Control API console unavailable:', err);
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


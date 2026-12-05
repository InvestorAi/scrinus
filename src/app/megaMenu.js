/**
 * SCRINUS Mega Menu System
 * 14-category broadcast menu routing to real application actions and views.
 *
 * REMOVED FROM THE SHELL (owner directive, 2026-12-05): the bar no longer
 * renders in Church Studio (it only ever rendered there). Removal audit —
 * every action it held, and where that action lives now:
 *  - FILE (New Presentation/Service/Song/Scripture, Save, Backup/Restore):
 *    sidebar views Present/Service/Songs/Scriptures; Save is the global
 *    Ctrl+S handler (keyboardShortcuts.js) over an auto-saving workspace;
 *    Backup/Restore are the Admin view (sidebar, permission-gated).
 *  - EDIT (Duplicate/Delete Slide, Preferences): the Present view's own
 *    slide toolbar; Preferences is the Settings view (sidebar).
 *  - VIEW (all views, Full Screen): the sidebar; Full Screen is the
 *    Studio's own Fullscreen button (same document-fullscreen toggle).
 *  - PRESENT (Go Live, Next/Prev, Black/Clear/Logo/Freeze, Emergency):
 *    global keys + the Present live bar; in Studio: Quick Play/Cut, the
 *    Program footer buttons (Blackout/Clear/Freeze/Logo) and the bottom
 *    EMERGENCY button.
 *  - MEDIA / BIBLE / SONGS / SERVICE / STREAM / WINDOW: pure navigation —
 *    every target is a sidebar item (Bible also has the Studio's own
 *    "Scrinus Bible" quick action; the AI Scripture Detector is the AI
 *    Center, sidebar, and the Studio AI Studio Tools).
 *  - AI (AI Center, Toggle Speech Recognition, Autopilot modes): sidebar
 *    AI Center (which holds the full Autopilot selector); speech toggle
 *    is the Studio's "Speech AI Cues" button (same aiStore.toggleListening).
 *  - OUTPUT (Outputs view, Stage window, Main window): sidebar Outputs;
 *    the Studio's Stage Display and Output Window buttons call the same
 *    OutputsView.openStageWindow()/openMainWindow().
 *  - TOOLS (Pre-flight, Shortcuts reference): pre-flight is the top-bar
 *    bell button + command palette; the shortcuts reference lives in the
 *    Studio Help dialog, which also opens the full cheat sheet.
 *  - HELP (About SCRINUS): rehomed into the Studio Help dialog.
 * The module is retained (unrendered) so the config stays the record of
 * that audit; MegaMenuController.attachEvents is null-safe in the router.
 */

import { appStore } from '../stores/appStore.js';
import { PermissionsEngine, requirePermission } from '../core/permissions.js';
import { liveStore } from '../stores/liveStore.js';
import { presentationStore } from '../stores/presentationStore.js';
import { aiStore } from '../stores/aiStore.js';
import { eventBus } from '../core/eventBus.js';
import { Modal } from '../components/modal.js';

export const MENU_CONFIG = {
  FILE: [
    { label: 'New Presentation', shortcut: 'Ctrl+N', action: () => { appStore.setActiveView('Present'); presentationStore.addSlide('title'); } },
    { label: 'New Service', action: () => appStore.setActiveView('Service') },
    { label: 'New Song', action: () => appStore.setActiveView('Songs') },
    { label: 'New Scripture', action: () => appStore.setActiveView('CustomScripture') },
    { label: 'Save', shortcut: 'Ctrl+S', action: () => eventBus.emit('toast:notify', { type: 'success', title: 'Saved', message: 'Your workspace saves automatically on this device — everything is already stored.' }) },
    { label: 'Backup Church Workspace', action: () => { if (requirePermission('can_access_admin', 'open Admin')) appStore.setActiveView('Admin'); } },
    { label: 'Restore from Backup', action: () => { if (requirePermission('can_access_admin', 'open Admin')) appStore.setActiveView('Admin'); } }
  ],
  EDIT: [
    { label: 'Duplicate Slide', shortcut: 'Ctrl+D', action: () => presentationStore.duplicateSlide(presentationStore.activeSlideIndex) },
    { label: 'Delete Slide', shortcut: 'Del', action: () => presentationStore.deleteSlide(presentationStore.activeSlideIndex) },
    { label: 'Preferences', action: () => appStore.setActiveView('Settings') }
  ],
  VIEW: [
    { label: '🎛 Church Studio Console', action: () => appStore.setActiveView('Studio') },
    { label: 'Dashboard', action: () => appStore.setActiveView('Dashboard') },
    { label: 'Presentation Workspace', action: () => appStore.setActiveView('Present') },
    { label: 'Service Timeline', action: () => appStore.setActiveView('Service') },
    { label: 'Bible Engine', action: () => appStore.setActiveView('Bible') },
    { label: 'Custom Scriptures', action: () => appStore.setActiveView('CustomScripture') },
    { label: 'Song Library', action: () => appStore.setActiveView('Songs') },
    { label: 'Media Library', action: () => appStore.setActiveView('Media') },
    { label: 'AI Center', action: () => appStore.setActiveView('AI Center') },
    { label: 'Multi-Screen Outputs', action: () => appStore.setActiveView('Outputs') },
    { label: 'Full Screen', shortcut: 'F11', action: () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } }
  ],
  PRESENT: [
    { label: 'Go Live', shortcut: 'Enter', action: () => liveStore.goLive() },
    { label: 'Next Slide', shortcut: 'Space', action: () => presentationStore.nextSlide() },
    { label: 'Previous Slide', shortcut: 'Shift+Space', action: () => presentationStore.previousSlide() },
    { label: 'Black Screen', shortcut: 'B', action: () => liveStore.toggleBlackout() },
    { label: 'Clear Screen', shortcut: 'C', action: () => liveStore.toggleClear() },
    { label: 'Logo Screen', shortcut: 'L', action: () => liveStore.toggleLogo() },
    { label: 'Freeze Live Screen', shortcut: 'F', action: () => liveStore.toggleFreeze() },
    { label: 'EMERGENCY OVERRIDE', shortcut: 'Esc', action: () => liveStore.triggerEmergency(), danger: true }
  ],
  MEDIA: [
    { label: 'Media Library', action: () => appStore.setActiveView('Media') },
    { label: 'Import Media', action: () => appStore.setActiveView('Media') },
    { label: 'Backgrounds', action: () => appStore.setActiveView('Media') }
  ],
  BIBLE: [
    { label: 'Open Bible', action: () => appStore.setActiveView('Bible') },
    { label: 'Custom Scriptures', action: () => appStore.setActiveView('CustomScripture') },
    { label: 'Compare Translations', action: () => appStore.setActiveView('Bible') },
    { label: 'AI Scripture Detector', action: () => appStore.setActiveView('AI Center') }
  ],
  SONGS: [
    { label: 'Song Library', action: () => appStore.setActiveView('Songs') },
    { label: 'Add New Song', action: () => appStore.setActiveView('Songs') },
    { label: 'Worship Setlists', action: () => appStore.setActiveView('Songs') }
  ],
  SERVICE: [
    { label: 'Service Planner', action: () => appStore.setActiveView('Service') },
  ],
  AI: [
    { label: 'AI Center & Speech-to-Text', action: () => appStore.setActiveView('AI Center') },
    { label: 'Toggle Speech Recognition', action: () => aiStore.toggleListening() },
    { label: 'Autopilot: Manual', action: () => aiStore.setAutopilotMode('Manual') },
    { label: 'Autopilot: Assisted', action: () => aiStore.setAutopilotMode('Assisted') },
    { label: 'Autopilot: Automatic', action: () => aiStore.setAutopilotMode('Automatic') }
  ],
  OUTPUT: [
    { label: 'Output Display Manager', action: () => appStore.setActiveView('Outputs') },
    { label: 'Launch Stage Display Window', action: async () => { const { OutputsView } = await import('../features/outputs/outputsView.js'); OutputsView.openStageWindow(); } },
    { label: 'Launch Main Screen Window', action: async () => { const { OutputsView } = await import('../features/outputs/outputsView.js'); OutputsView.openMainWindow(); } }
  ],
  STREAM: [
    { label: 'Stream Controls & NDI', action: () => appStore.setActiveView('Stream') },
    { label: 'Lower Thirds Configuration', action: () => appStore.setActiveView('Outputs') }
  ],
  TOOLS: [
    { label: 'Pre-flight Diagnostics', action: () => eventBus.emit('preflight:open') },
    { label: 'Keyboard Shortcuts Reference', action: () => eventBus.emit('shortcuts:open') }
  ],
  WINDOW: [
    { label: 'Dashboard', action: () => appStore.setActiveView('Dashboard') },
    { label: 'Service', action: () => appStore.setActiveView('Service') },
    { label: 'Present', action: () => appStore.setActiveView('Present') },
    { label: 'Bible', action: () => appStore.setActiveView('Bible') },
    { label: 'AI Center', action: () => appStore.setActiveView('AI Center') }
  ],
  HELP: [
    {
      label: 'About SCRINUS',
      action: () => {
        Modal.open({
          title: 'About SCRINUS',
          content: `
            <div style="line-height:1.6; font-size:13px;">
              <strong style="font-size:16px; display:block; margin-bottom:8px;">SCRINUS — AI Church Presentation & Ministry OS</strong>
              <p>“Run the service. Capture the message. Amplify the ministry.”</p>
              <div style="margin:12px 0; padding:10px; background:#10171b; border-radius:4px; color:#a2b2b5; font-family:'DM Mono', monospace; font-size:11px;">
                Version: 2.0.0 (Production Release)<br/>
                Engine: Offline-First Relational Core<br/>
                Presentation Layer: Isolated State Machine<br/>
                AI Copilot: Provider-Agnostic Speech & Scripture Pipeline
              </div>
              <p style="color:#778588; font-size:11px;">“AI assists the church, but the church remains in control.”</p>
            </div>
          `,
          confirmText: 'Done',
          cancelText: null
        });
      }
    }
  ]
};

export class MegaMenuController {
  static renderBar() {
    const keys = Object.keys(MENU_CONFIG);
    return `
      <div class="scrinus-mega-menu-bar" id="mega-menu-bar">
        ${keys
          .map(
            (key) => `
          <div class="mega-menu-item" data-menu="${key}">
            <button class="mega-menu-trigger" aria-haspopup="true" aria-expanded="false">${key}</button>
            <div class="mega-dropdown" role="menu">
              <div class="mega-dropdown-header">${key} Actions</div>
              <div class="mega-dropdown-list">
                ${MENU_CONFIG[key]
                  .map(
                    (item, idx) => `
                  <button class="mega-dropdown-item ${item.danger ? 'danger-item' : ''}" data-menu-action="${key}:${idx}" role="menuitem">
                    <span class="item-label">${item.label}</span>
                    ${item.shortcut ? `<kbd class="item-kbd">${item.shortcut}</kbd>` : ''}
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  static attachEvents(container) {
    let closeTimer = null;

    const closeAll = () => {
      container.querySelectorAll('.mega-menu-item.open').forEach((el) => {
        el.classList.remove('open');
        const trigger = el.querySelector('.mega-menu-trigger');
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
      });
    };

    const openItem = (menuItem) => {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      closeAll();
      menuItem.classList.add('open');
      const trigger = menuItem.querySelector('.mega-menu-trigger');
      if (trigger) trigger.setAttribute('aria-expanded', 'true');
    };

    // Hover activation with debounce grace period
    container.querySelectorAll('.mega-menu-item').forEach((menuItem) => {
      menuItem.addEventListener('mouseenter', () => {
        openItem(menuItem);
      });

      menuItem.addEventListener('mouseleave', () => {
        closeTimer = setTimeout(() => {
          closeAll();
        }, 120);
      });
    });

    // Action button clicks
    container.querySelectorAll('[data-menu-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const [key, idx] = btn.dataset.menuAction.split(':');
        const item = MENU_CONFIG[key][parseInt(idx, 10)];
        if (item && item.action) {
          item.action();
        }
        closeAll();
      });
    });

    // Click trigger fallback
    container.querySelectorAll('.mega-menu-trigger').forEach((trigger) => {
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const parent = trigger.closest('.mega-menu-item');
        const wasOpen = parent.classList.contains('open');
        closeAll();
        if (!wasOpen) {
          openItem(parent);
        }
      });
    });

    // Exactly ONE document-level outside-click handler, bound to the most
    // recent attach: an anonymous listener was previously added on every
    // Studio render and never removed, stacking dead handlers (each pinning
    // a detached menu bar) for the whole session (audit 2026-12-04).
    if (MegaMenuController._docClickHandler) {
      document.removeEventListener('click', MegaMenuController._docClickHandler);
    }
    MegaMenuController._docClickHandler = (e) => {
      if (!e.target.closest('#mega-menu-bar')) {
        closeAll();
      }
    };
    document.addEventListener('click', MegaMenuController._docClickHandler);
  }
}


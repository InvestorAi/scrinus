/**
 * SCRINUS Application Router & Shell Coordinator
 * Orchestrates mega menu, sidebar navigation, view rendering, and broadcast controller bar.
 * Expanded with V2 features: Stream Studio, Analytics, Super Admin, and AI Copilot.
 */

import { appStore } from '../stores/appStore.js';
import { liveStore } from '../stores/liveStore.js';
import { aiStore } from '../stores/aiStore.js';
import { eventBus } from '../core/eventBus.js';
import { MegaMenuController } from './megaMenu.js';
import { CommandPalette } from './commandPalette.js';
import { KeyboardShortcuts } from './keyboardShortcuts.js';
import { PreflightDiagnostics } from './preflight.js';
import { PreviewLiveBar } from '../features/preview-live/previewLiveBar.js';
import { toastManager } from '../components/toast.js';
import { Modal } from '../components/modal.js';
import { DEFAULT_ROLES } from '../database/schema.js';
import { AICopilot } from '../features/ai/aiCopilot.js';
import { timerWidget } from '../features/tools/timerWidget.js';

// Feature Views
import { DashboardView } from '../features/dashboard/dashboardView.js';
import { ServiceView } from '../features/service/serviceView.js';
import { PresentationView } from '../features/presentation/presentationView.js';
import { BibleView } from '../features/bible/bibleView.js';
import { CustomScriptureView } from '../features/custom-scripture/customScriptureView.js';
import { SongsView } from '../features/songs/songsView.js';
import { MediaView } from '../features/media/mediaView.js';
import { SermonsView } from '../features/sermons/sermonsView.js';
import { AICenterView } from '../features/ai/aiCenterView.js';
import { OutputsView } from '../features/outputs/outputsView.js';
import { StreamView } from '../features/streaming/streamView.js';
import { AnalyticsView } from '../features/analytics/analyticsView.js';
import { SuperAdminView } from '../features/admin/superAdminView.js';
import { PermissionsEngine, requirePermission } from '../core/permissions.js';
import { ChurchView } from '../features/church/churchView.js';
import { SettingsView } from '../features/settings/settingsView.js';
import { RemoteView } from '../features/remote/remoteView.js';
import { StudioView } from '../features/studio/studioView.js';
import { AuthView } from '../features/auth/authView.js';
import { AccountsClient } from '../features/accounts/accountsClient.js';
import { AccountGateView } from '../features/accounts/accountGateView.js';

export class AppRouter {
  static init() {
    KeyboardShortcuts.init();
    PreflightDiagnostics.init();

    // Re-render on app state change, live change, or explicit refresh
    eventBus.on('app:changed', () => this.render());
    eventBus.on('live:changed', () => this.updateBroadcastBar());
    eventBus.on('view:navigate', () => this.render());
    eventBus.on('view:refresh', () => this.render());

    // Support browser back/forward and direct hash navigation (e.g. #Studio, #Dashboard, #ai, #settings)
    window.addEventListener('hashchange', () => {
      let hash = window.location.hash.replace('#', '').trim();
      if (hash.startsWith('/')) hash = hash.slice(1);
      const view = AppRouter.normalizeViewName(hash);
      if (view && view !== appStore.getState().activeView) {
        appStore.setActiveView(view);
      }
    });

    // Handle initial hash on boot
    let initialHash = window.location.hash.replace('#', '').trim();
    if (initialHash.startsWith('/')) initialHash = initialHash.slice(1);
    if (initialHash) {
      const view = AppRouter.normalizeViewName(initialHash);
      if (view) {
        appStore.activeView = view;
      }
    }

    this.render();
  }

  static normalizeViewName(raw) {
    if (!raw) return 'Dashboard';
    const clean = raw.toLowerCase().replace(/[-_/]/g, '');
    const map = {
      'dashboard': 'Dashboard',
      'studio': 'Studio',
      'service': 'Service',
      'present': 'Present',
      'bible': 'Bible',
      'bibleshow': 'Bible',
      'customscripture': 'CustomScripture',
      'scriptures': 'CustomScripture',
      'songs': 'Songs',
      'media': 'Media',
      'sermons': 'Sermons',
      'ai': 'AI Center',
      'aicenter': 'AI Center',
      'stream': 'Stream',
      'outputs': 'Outputs',
      'remote': 'Remote',
      'analytics': 'Analytics',
      'superadmin': 'SuperAdmin',
      'admin': 'SuperAdmin',
      'church': 'Church',
      'settings': 'Settings'
    };
    return map[clean] || raw;
  }

  static render() {
    const root = document.querySelector('#app');
    if (!root) return;

    try {
      const state = appStore.getState() || {};
      const church = state.church || { name: '' };
      const currentUser = state.currentUser || { name: 'Godswill Johnson', role: 'role_owner', title: 'Senior Pastor & System Overseer' };
      let activeView = state.activeView || 'Dashboard';
      // SUPER ADMIN ROUTE GUARD: the Super Admin area is owner-only. A
      // non-owner who navigates here directly (hash, palette, stale state)
      // is refused by the RBAC engine — denied toast + audit log entry —
      // and lands on the Dashboard instead. The nav item is also hidden
      // for non-owners below; this guard is the enforcement, not the hiding.
      if (activeView === 'SuperAdmin' && !PermissionsEngine.hasPermission(currentUser, 'can_access_super_admin')) {
        requirePermission('can_access_super_admin', 'open Super Admin');
        activeView = 'Dashboard';
      }
      const liveState = liveStore.getState() || {};

      const userName = currentUser.name || 'Godswill Johnson';
      const userInitials = (userName.slice(0, 2) || 'GJ').toUpperCase();

      // ACCOUNT GATE (accounts phase, 2026-12-04): the hosted app opens
      // account-first. With no account session — and no device-only choice
      // on record — the sign-in / create-account screen comes before
      // everything, including first-run onboarding. Device-only mode and
      // signed-in sessions pass straight through.
      if (AccountsClient.needsGate()) {
        root.innerHTML = AccountGateView.render();
        AccountGateView.attachEvents(root);
        return;
      }

      // If church has not been setup, show onboarding
      if (!church || !church.name) {
        root.innerHTML = AuthView.renderOnboarding();
        AuthView.attachEvents(root);
        return;
      }

      // PHASE 7 SHELL NAVIGATION — one sidebar for the whole product.
      // Pages map onto the existing views; views that are not top-level
      // pages sit as sub-items under their nearest page. Every view stays
      // reachable; nothing was removed. Super Admin appears only for the
      // owner role (and the route guard above enforces it regardless).
      const canSuperAdmin = PermissionsEngine.hasPermission(currentUser, 'can_access_super_admin');
      const navGroups = [
        { title: 'MAIN', items: [
          { id: 'Dashboard', icon: '▦', label: 'Dashboard' },
          { id: 'Analytics', icon: '◒', label: 'Analytics', sub: true },
        ]},
        { title: 'PRODUCTION', items: [
          { id: 'Studio', icon: '🎛', label: 'Church Studio', badge: 'LIVE' },
          { id: 'AI Center', icon: '✳', label: 'AI Center', sub: true, ...(aiStore.detectedScriptures?.length ? { badge: aiStore.detectedScriptures.length } : {}) },
          { id: 'Service', icon: '◫', label: 'Service' },
          { id: 'Present', icon: '▶', label: 'Present' },
          { id: 'Bible', icon: '📖', label: 'Bible Show', sub: true },
          { id: 'CustomScripture', icon: '✎', label: 'Scriptures', sub: true },
          { id: 'Outputs', icon: '🖥', label: 'Outputs', sub: true },
          { id: 'Stream', icon: '◉', label: 'Stream', sub: true },
        ]},
        { title: 'MEETINGS', items: [
          { id: 'Remote', icon: '📱', label: 'Meetings' },
        ]},
        { title: 'LIBRARY', items: [
          { id: 'Songs', icon: '♫', label: 'Songs' },
          { id: 'Media', icon: '▣', label: 'Media' },
          { id: 'Sermons', icon: '▤', label: 'Sermons' },
        ]},
        { title: 'SYSTEM', items: [
          { id: 'Settings', icon: '⚙', label: 'Settings' },
          { id: 'Church', icon: '⌂', label: 'Church Profile', sub: true },
          ...(canSuperAdmin ? [{ id: 'SuperAdmin', icon: '🛡', label: 'Super Admin' }] : []),
        ]},
      ];

      root.innerHTML = `
        <div class="scrinus-desktop-root ${activeView === 'Studio' ? 'is-studio-mode' : ''}">
          <div class="scrinus-window-frame">
            <!-- Top bar: the full professional menu bar lives ONLY inside
                 Church Studio (Phase 7). Every other view gets the slim
                 shell bar: workspace name, live status, current user. -->
            <header class="scrinus-top-menu-strip ${activeView === 'Studio' ? 'is-studio-bar' : 'is-slim-bar'}">
              <div class="brand-badge-mini">
                <img class="brand-mark-mini" src="/assets/scrinus-mark-transparent.png" alt="SCRINUS logo" />
                <strong>SCRINUS</strong>
              </div>
              ${activeView === 'Studio' ? MegaMenuController.renderBar() : `
              <div class="slim-workspace-name" title="Active Church Workspace">
                <span class="slim-ws-label">Workspace</span>
                <strong>${church.name || 'Your Church'}</strong>
              </div>
              <div class="slim-live-status ${liveState.currentLive && liveState.currentLive.type !== 'standby' ? 'is-onair' : 'is-standby'}" title="Output status">
                <span class="slim-live-dot"></span>
                ${liveState.currentLive && liveState.currentLive.type !== 'standby' ? 'ON AIR' : 'STANDBY'}
              </div>`}

              <!-- Center Search Pill (Matching Reference) -->
              <div class="header-center-search-pill" id="top-header-search-box" title="Search SCRINUS (Ctrl+K)">
                <span class="header-search-ico">🔍</span>
                <span class="header-search-placeholder">Search SCRINUS...</span>
                <kbd>⌘K</kbd>
              </div>

              <div class="top-menu-actions">
                <!-- Active Countdown Timer Chip if running -->
                ${
                  liveState.activeCountdown
                    ? `<div class="top-timer-chip"><span>⏱</span> ${liveState.activeCountdown.formatted || '05:00'}</div>`
                    : ''
                }

                ${activeView === 'Studio' ? `
                <button class="topbar-pill-btn studio-flagship-btn active-studio-top" id="top-btn-studio" title="Exit Church Studio Console">
                  <span class="studio-pulse">🎛</span> Exit Studio
                </button>` : ''}

                <!-- AI Copilot Trigger Button -->
                <button class="topbar-pill-btn copilot-top-btn" id="top-btn-copilot" title="Ask SCRINUS AI Copilot">
                  <span class="copilot-sparkle">✳</span> Copilot
                </button>

                <button class="topbar-icon-pill-btn" id="top-btn-preflight" title="Pre-Flight Diagnostics">
                  <span>🔔</span>
                  <span class="topbar-dot"></span>
                </button>

                <!-- User Profile Avatar Circle (Matching Reference) -->
                <div class="topbar-avatar-btn" id="top-btn-user-avatar" title="Switch Operator Role: ${userName}">
                  <span>${userInitials}</span>
                  <span class="avatar-online-dot"></span>
                </div>
              </div>
            </header>

            <!-- Main Body: Sidebar + Dynamic Workspace View -->
            <div class="scrinus-workspace-body ${activeView === 'Studio' ? 'studio-active-mode' : ''}">
              <!-- Primary Navigation Sidebar (Frosted Glass Aesthetic) -->
              <aside class="sidebar aeux-sidebar ${activeView === 'Studio' ? 'studio-collapsed-sidebar' : ''}">
                <!-- Workspace Pill Switcher -->
                <div class="aeux-workspace-pill" id="sidebar-workspace-switcher" title="Active Church Workspace">
                  <div class="ws-icon-box">✦</div>
                  <div class="ws-info">
                    <small>Church Workspace</small>
                    <strong title="${church.name || 'Your Church'}">${church.name || 'Your Church'}</strong>
                  </div>
                  <span class="ws-chevron">▾</span>
                </div>

                <!-- Navigation Items (Phase 7 grouped shell navigation) -->
                <nav class="primary-nav aeux-nav-list">
                  ${navGroups.map((group) => `
                    <span class="aeux-nav-section-title">${group.title}</span>
                    ${group.items.map((item) => `
                    <button class="nav-item aeux-nav-item ${item.sub ? 'aeux-nav-subitem' : ''} ${activeView === item.id ? 'active' : ''} ${item.id === 'Studio' ? 'studio-nav-highlight' : ''}" data-nav-target="${item.id}">
                      <span class="nav-icon">${item.icon}</span>
                      <span class="nav-text">${item.label}</span>
                      ${item.badge ? `<span class="aeux-nav-badge ${item.id === 'Studio' ? 'badge-live' : 'badge-count'}">${item.badge}</span>` : ''}
                    </button>`).join('')}
                  `).join('')}
                </nav>

                <!-- Recent Cues Section (Matching Reference Recent Chats) -->
                <div class="sidebar-recent-section">
                  <div class="recent-section-header">
                    <span>Recent Services</span>
                    <span class="sparkle-ico">✦</span>
                  </div>
                  <div class="recent-items-list">
                    <div class="recent-cue-item" style="cursor:default;">
                      <strong>No recent activity yet</strong>
                      <small>Services you run will appear here</small>
                    </div>
                  </div>
                </div>

                <!-- User Account Footer Lockup -->
                <div class="aeux-user-section">
                  <div class="aeux-user-card" id="sidebar-role-btn" title="Click to switch operator role">
                    <div class="aeux-avatar-wrapper">
                      <span class="aeux-avatar-initials">${userInitials}</span>
                      <span class="aeux-status-ring"></span>
                    </div>
                    <div class="aeux-user-meta">
                      <strong class="aeux-user-name">${userName}</strong>
                      <small class="aeux-user-handle">#${currentUser.role || 'owner'}</small>
                    </div>
                    <button class="aeux-more-btn">⋮</button>
                  </div>
                </div>
              </aside>

              <!-- Main Dynamic Content Workspace -->
              <main class="main-content-viewport ${activeView === 'Studio' ? 'studio-viewport-fill' : ''}" id="main-content-viewport">
                <div class="view-content-wrapper ${activeView === 'Studio' ? 'studio-viewport-fill' : ''}" id="view-content-wrapper">
                  ${this.renderActiveViewContent(activeView)}
                </div>

                <!-- Bottom Broadcast Controller Bar — Included inside layout flow (No more hanging fixed bar!) -->
                ${
                  activeView !== 'Studio'
                    ? `<div class="scrinus-integrated-dock-container">
                        <footer class="scrinus-bottom-broadcast-strip" id="scrinus-bottom-broadcast-strip">
                          ${PreviewLiveBar.render()}
                        </footer>
                      </div>`
                    : ''
                }
              </main>
            </div>
          </div>
        </div>
      `;

      this.attachShellEvents(root, activeView);
    } catch (renderError) {
      console.error('[SCRINUS AppRouter Render Failure]:', renderError);
      root.innerHTML = `
        <div style="background:#0d1417; color:#fff; padding:40px; font-family:sans-serif; min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center;">
          <div style="background:rgba(223,101,78,0.15); border:1px solid #df654e; border-radius:12px; padding:32px; max-width:600px;">
            <h2 style="color:#df654e; margin-bottom:12px;">SCRINUS Workspace Recovery</h2>
            <p style="color:#a0b0b8; margin-bottom:20px;">An error occurred while rendering the workspace: ${renderError.message}</p>
            <button onclick="localStorage.clear(); window.location.reload();" style="background:#df654e; color:#fff; border:none; padding:12px 24px; border-radius:8px; font-weight:bold; cursor:pointer;">Reset Local Storage &amp; Reload</button>
          </div>
        </div>
      `;
    }
  }

  static renderActiveViewContent(activeView) {
    try {
      switch (activeView) {
        case 'Studio':
          return StudioView.render();
        case 'Dashboard':
          return DashboardView.render();
        case 'Service':
          return ServiceView.render();
        case 'Present':
          return PresentationView.render();
        case 'Bible':
          return BibleView.render();
        case 'CustomScripture':
          return CustomScriptureView.render();
        case 'Songs':
          return SongsView.render();
        case 'Media':
          return MediaView.render();
        case 'Sermons':
          return SermonsView.render();
        case 'AI Center':
          return AICenterView.render();
        case 'Stream':
          return StreamView.render();
        case 'Outputs':
          return OutputsView.render();
        case 'Remote':
          return RemoteView.render();
        case 'Analytics':
          return AnalyticsView.render();
        case 'SuperAdmin':
          return SuperAdminView.render();
        case 'Church':
          return ChurchView.render();
        case 'Settings':
          return SettingsView.render();
        default:
          return DashboardView.render();
      }
    } catch (e) {
      console.error(`[SCRINUS View Render Error in ${activeView}]:`, e);
      return `
        <div style="padding:40px; text-align:center; color:#df654e;">
          <h3>Failed to load view: ${activeView}</h3>
          <p>${e.message}</p>
          <button onclick="window.location.hash='#Dashboard'; location.reload();" style="padding:8px 16px; margin-top:12px; cursor:pointer; background:#df654e; color:white; border:none; border-radius:6px;">Return to Dashboard</button>
        </div>
      `;
    }
  }

  static attachShellEvents(root, activeView) {
    // Mega Menu events
    const menuBar = root.querySelector('#mega-menu-bar');
    if (menuBar) MegaMenuController.attachEvents(menuBar);

    // Sidebar navigation clicks
    root.querySelectorAll('[data-nav-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.navTarget;
        appStore.setActiveView(view);
      });
    });

    // Delegated data-view clicks inside any page
    root.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appStore.setActiveView(btn.dataset.view);
      });
    });

    // Top action buttons
    root.querySelector('.brand-badge-mini')?.addEventListener('click', () => {
      appStore.setActiveView('Dashboard');
    });

    root.querySelector('#top-btn-studio')?.addEventListener('click', () => {
      const current = appStore.getState().activeView;
      appStore.setActiveView(current === 'Studio' ? 'Dashboard' : 'Studio');
    });

    root.querySelector('#top-btn-copilot')?.addEventListener('click', () => AICopilot.open());
    root.querySelector('#top-btn-cmd')?.addEventListener('click', () => CommandPalette.open());
    root.querySelector('#top-header-search-box')?.addEventListener('click', () => CommandPalette.open());
    root.querySelector('#top-btn-preflight')?.addEventListener('click', () => eventBus.emit('preflight:open'));
    root.querySelector('#top-btn-shortcuts')?.addEventListener('click', () => eventBus.emit('shortcuts:open'));
    root.querySelector('#top-btn-user-avatar')?.addEventListener('click', () => {
      root.querySelector('#sidebar-role-btn')?.click();
    });

    // Workspace pill opens the church workspace profile
    root.querySelector('#sidebar-workspace-switcher')?.addEventListener('click', () => {
      appStore.setActiveView('Church');
    });

    // Operator Role Switcher Modal
    root.querySelector('#sidebar-role-btn')?.addEventListener('click', () => {
      const current = appStore.getState().currentUser;
      Modal.open({
        title: 'Switch Operator Role (RBAC)',
        content: `
          <div class="role-switcher-modal-content">
            <p>Test presentation, live broadcast, and AI permissions across various church media roles:</p>
            <div class="roles-choice-list">
              ${DEFAULT_ROLES.map(
                (r) => `
                <div class="role-choice-card ${current.role === r.id ? 'active-role' : ''}" data-role-id="${r.id}">
                  <strong>${r.name}</strong>
                  <small>${r.description}</small>
                </div>
              `
              ).join('')}
            </div>
          </div>
        `,
        confirmText: 'Done',
        cancelText: null
      });

      document.querySelectorAll('.role-choice-card').forEach((card) => {
        card.addEventListener('click', () => {
          const roleId = card.dataset.roleId;
          const roleDef = DEFAULT_ROLES.find((r) => r.id === roleId);
          appStore.setCurrentUser({
            ...current,
            role: roleId,
            title: roleDef.name
          });
          document.querySelector('.scrinus-modal-backdrop')?.remove();
          this.render();
        });
      });
    });

    // Attach broadcast bar events
    const broadcastBar = root.querySelector('#scrinus-bottom-broadcast-strip');
    if (broadcastBar) PreviewLiveBar.attachEvents(broadcastBar);

    // Attach active feature view events
    const viewContainer = root.querySelector('#view-content-wrapper');
    if (viewContainer) {
      switch (activeView) {
        case 'Studio':
          StudioView.attachEvents(viewContainer);
          break;
        case 'Dashboard':
          DashboardView.attachEvents(viewContainer);
          break;
        case 'Service':
          ServiceView.attachEvents(viewContainer);
          break;
        case 'Present':
          PresentationView.attachEvents(viewContainer);
          break;
        case 'Bible':
          BibleView.attachEvents(viewContainer);
          break;
        case 'CustomScripture':
          CustomScriptureView.attachEvents(viewContainer);
          break;
        case 'Songs':
          SongsView.attachEvents(viewContainer);
          break;
        case 'Media':
          MediaView.attachEvents(viewContainer);
          break;
        case 'Sermons':
          SermonsView.attachEvents(viewContainer);
          break;
        case 'AI Center':
          AICenterView.attachEvents(viewContainer);
          break;
        case 'Stream':
          StreamView.attachEvents(viewContainer);
          break;
        case 'Outputs':
          OutputsView.attachEvents(viewContainer);
          break;
        case 'Remote':
          RemoteView.attachEvents(viewContainer);
          break;
        case 'Analytics':
          AnalyticsView.attachEvents(viewContainer);
          break;
        case 'SuperAdmin':
          SuperAdminView.attachEvents(viewContainer);
          break;
        case 'Church':
          ChurchView.attachEvents(viewContainer);
          break;
        case 'Settings':
          SettingsView.attachEvents(viewContainer);
          break;
      }
    }
  }

  static updateBroadcastBar() {
    const strip = document.querySelector('#scrinus-bottom-broadcast-strip');
    if (strip) {
      strip.innerHTML = PreviewLiveBar.render();
      PreviewLiveBar.attachEvents(strip);
    }
  }
}

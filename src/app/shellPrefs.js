/**
 * Shell preferences (2026-12-04) — small UI choices for the app shell that
 * persist on this device, following the app's existing `scrinus.*`
 * localStorage pattern (same shape as MeetingSettings / landing theme).
 *
 * Today: whether the left navigation bar is collapsed to its icon rail.
 * The choice is read synchronously at render time so the shell paints in
 * the right state with no flash, and it survives reloads. On narrow
 * screens (<= 900px) the stylesheet rails the sidebar regardless — the
 * stored choice only governs wide screens.
 */

const SIDEBAR_COLLAPSED_KEY = 'scrinus.shell.sidebarCollapsed';

export const ShellPrefs = {
  isSidebarCollapsed() {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch (err) {
      return false;
    }
  },

  setSidebarCollapsed(collapsed) {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch (err) { /* storage unavailable — the toggle just won't persist */ }
  }
};

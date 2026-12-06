/**
 * Pre-Flight panel markup builders (design pass WS2).
 *
 * Pure functions, kept free of store/db imports so the smoke suite can
 * render the exact markup the panel uses and assert content appears.
 * The panel itself (preflight.js) opens instantly with the loading
 * markup, then swaps in the results markup when the checks complete.
 *
 * Check shape: { name, status, ok, neutral? } — the same shape
 * PreflightDiagnostics.computeChecks() produces.
 */
import { esc } from '../core/html.js';

export function buildPreflightLoadingHtml() {
  return `
    <div class="preflight-modal-content">
      <div class="preflight-status-banner">
        <div class="preflight-badge"><span>RUNNING CHECKS…</span></div>
        <p>Testing the local database, library, microphone, transcription and network on this workstation. Results appear here as soon as the checks finish.</p>
      </div>
      <div class="preflight-checklist">
        <div class="preflight-row">
          <span class="preflight-check-icon">…</span>
          <div class="preflight-check-info">
            <strong>Working</strong>
            <small>Please wait — this panel fills in automatically.</small>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function buildPreflightChecksHtml(checks) {
  const failures = checks.filter((c) => !c.ok).length;
  const banner = failures === 0
    ? { title: '✓ READY', text: 'Everything SCRINUS can verify on this workstation checks out. Display windows are launched from the Outputs view.' }
    : { title: '⚠ READY WITH NOTES', text: `${failures} item(s) below need attention before the service.` };
  return `
    <div class="preflight-modal-content">
      <div class="preflight-status-banner">
        <div class="preflight-badge"><span>${banner.title}</span></div>
        <p>${banner.text}</p>
      </div>
      <div class="preflight-checklist">
        ${checks.map((c) => `
          <div class="preflight-row">
            <span class="preflight-check-icon ${c.ok ? 'ok' : 'warn'}">${c.ok ? '✓' : '⚠'}</span>
            <div class="preflight-check-info">
              <strong>${esc(c.name)}</strong>
              <small>${esc(c.status)}</small>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

export function buildPreflightErrorHtml(message) {
  return `
    <div class="preflight-modal-content">
      <div class="preflight-status-banner">
        <div class="preflight-badge"><span>⚠ CHECKS INTERRUPTED</span></div>
        <p>${esc(message || 'The checks could not finish.')} Close this panel and try again — the rest of the app is unaffected.</p>
      </div>
    </div>
  `;
}

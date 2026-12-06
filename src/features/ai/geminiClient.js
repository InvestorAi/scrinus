/**
 * SCRINUS Cloud AI generation client — relay-only (sweep, 2026-12-06).
 *
 * The AI suite (sermon synthesis, translation, the Copilot) used to
 * call the generation provider straight from the browser with a key
 * the church pasted into its own Admin. Under the owner's platform
 * rule, ALL integration keys live only in the Super Admin: generation
 * now goes through the Scrinus server relay (POST /api/v1/ai/generate)
 * with the church account session, and the server supplies the
 * platform key and model. This client holds no key, names no provider
 * and stores nothing.
 *
 * Designed offline-first: when the platform has not switched the AI
 * features on, or the network is down, generateText returns null and
 * every caller falls back to the local deterministic engine, exactly
 * as before.
 */

import { eventBus } from '../../core/eventBus.js';
import { recordDiagnostic } from '../../core/diagnostics.js';
import { AccountsClient, resolveAccountsBaseUrl } from '../accounts/accountsClient.js';

export class GeminiClient {
  // Availability cache, refreshed from the platform status route:
  // true/false once known, null while unknown. generateText always
  // makes the real attempt when a session exists — the cache only
  // drives the "is the cloud on" indicators.
  static _available = null;

  static async refreshAvailability() {
    try {
      const status = await AccountsClient.request('/ai/integrations/status');
      this._available = !!(status?.configured?.generate);
    } catch (e) { /* unreachable: the next generate attempt decides */ }
    return this._available;
  }

  static isAvailable() {
    return this._available !== false && typeof navigator !== 'undefined' && navigator.onLine;
  }

  /**
   * Ask the platform relay for a generated answer.
   * @param {string} prompt
   * @param {object} [options] temperature, maxTokens, systemInstruction
   * @returns {Promise<string|null>} the generated text, or null when
   *   the cloud could not answer (callers fall back locally).
   */
  static async generateText(prompt, options = {}) {
    const session = AccountsClient.getSession();
    if (!session?.token) {
      return null;
    }
    const temperature = options.temperature ?? 0.7;
    const maxTokens = options.maxTokens ?? 2048;
    const systemInstruction = options.systemInstruction;

    try {
      const response = await fetch(`${resolveAccountsBaseUrl()}/api/v1/ai/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`
        },
        body: JSON.stringify({ prompt, systemInstruction, temperature, maxTokens })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (errorData.error === 'missing_generation_key') {
          // The platform has not switched the AI features on: a quiet,
          // expected state — fall back locally with no alarm.
          this._available = false;
          return null;
        }
        recordDiagnostic('ai-cloud', 'Live AI request failed', `Relay answered HTTP ${response.status} (${errorData.error || 'unknown'}).`);
        eventBus.emit('toast:notify', {
          type: 'warning',
          title: 'Live AI Notice',
          message: 'The live AI service could not answer just now. Using the local engine instead.'
        });
        return null;
      }

      this._available = true;
      const data = await response.json();
      const candidate = data.candidates?.[0];
      // Join every text part: multi-part responses were truncated to
      // the first part (audit 2026-12-04).
      const text = (candidate?.content?.parts || [])
        .map((part) => part?.text || '')
        .join('');
      return text || null;
    } catch (err) {
      recordDiagnostic('ai-cloud', 'Live AI request failed (network)', `${(err && err.message) || err}`);
      return null;
    }
  }
}

/**
 * SCRINUS Google Gemini AI Cloud Client
 * Connects directly to Google Gemini 2.5 Flash / 1.5 Flash API for live production ministry intelligence:
 * - Real sermon synthesis and theological summary
 * - Live dynamic sermon slide deck generation
 * - Multilingual translation across 50+ languages
 * - Natural-language copilot and tool execution
 *
 * Designed offline-first: seamlessly falls back to local deterministic engine if no API key or network is offline.
 */

import { appStore } from '../../stores/appStore.js';
import { eventBus } from '../../core/eventBus.js';
import { recordDiagnostic } from '../../core/diagnostics.js';

const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiClient {
  static getApiKey() {
    return localStorage.getItem('scrinus.gemini.apiKey') || localStorage.getItem('keryx.gemini.apiKey') || appStore.getState().geminiApiKey || '';
  }

  static setApiKey(key) {
    const cleanKey = (key || '').trim();
    localStorage.setItem('scrinus.gemini.apiKey', cleanKey);
    // The key lives in localStorage only — it is never written into the
    // app store (whose settings sync to the account) or anywhere else.
    eventBus.emit('gemini:key_changed', cleanKey);
  }

  static getModel() {
    return localStorage.getItem('scrinus.gemini.model') || localStorage.getItem('keryx.gemini.model') || appStore.getState().aiModel || 'gemini-2.5-flash';
  }

  static setModel(model) {
    localStorage.setItem('scrinus.gemini.model', model);
  }

  static isAvailable() {
    const key = this.getApiKey();
    return Boolean(key && key.length > 10 && navigator.onLine);
  }

  /**
   * Send a prompt to Google Gemini API
   * @param {string} prompt
   * @param {object} [options]
   * @returns {Promise<string|null>}
   */
  static async generateText(prompt, options = {}) {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      return null;
    }

    const model = options.model || this.getModel();
    const temperature = options.temperature ?? 0.7;
    const maxTokens = options.maxTokens ?? 2048;
    const systemInstruction = options.systemInstruction;

    const payload = {
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }]
        }
      ],
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens
      }
    };

    if (systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: systemInstruction }]
      };
    }

    try {
      const url = `${GEMINI_API_URL}/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const message = errorData.error?.message || `HTTP ${response.status}: ${response.statusText}`;
        console.warn('[SCRINUS Gemini API Notice]:', message);
        // Provider name + upstream text are ADMIN-ONLY detail (E8).
        recordDiagnostic('ai-cloud', 'Live AI request failed', `Provider=Gemini; model=${model}; ${message}`);
        eventBus.emit('toast:notify', {
          type: 'warning',
          title: 'Live AI Notice',
          message: 'The live AI service could not answer just now. Using the local engine instead.'
        });
        return null;
      }

      const data = await response.json();
      const candidate = data.candidates?.[0];
      // Join every text part: multi-part responses were truncated to the
      // first part (audit 2026-12-04).
      const text = (candidate?.content?.parts || [])
        .map((part) => part?.text || '')
        .join('');
      return text || null;
    } catch (err) {
      console.warn('[SCRINUS Gemini Network Error]:', err);
      recordDiagnostic('ai-cloud', 'Live AI request failed (network)', `Provider=Gemini; model=${model}; ${(err && err.message) || err}`);
      return null;
    }
  }

  /**
   * Validate an API key by making a lightweight test call
   */
  static async testConnection(keyToTest = null) {
    const key = keyToTest || this.getApiKey();
    if (!key) {
      return { ok: false, message: 'No API key provided.' };
    }

    try {
      const url = `${GEMINI_API_URL}/gemini-2.5-flash:generateContent?key=${key}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Respond with the single word: READY' }] }],
          generationConfig: { maxOutputTokens: 10 }
        })
      });

      if (response.ok) {
        recordDiagnostic('ai-cloud', 'Live AI connection test succeeded', 'Provider=Gemini; model=gemini-2.5-flash; test call answered OK.');
        return { ok: true, message: 'Connected to the live AI service.' };
      }

      const err = await response.json().catch(() => ({}));
      const detail = err.error?.message || `HTTP error ${response.status}`;
      recordDiagnostic('ai-cloud', 'Live AI connection test failed', `Provider=Gemini; ${detail}`);
      return { ok: false, message: 'The live AI service could not be reached \u2014 check the key and your connection.', diagnostic: `Gemini connection test: ${detail}` };
    } catch (e) {
      recordDiagnostic('ai-cloud', 'Live AI connection test failed (network)', `Provider=Gemini; ${(e && e.message) || e}`);
      return { ok: false, message: 'The live AI service could not be reached \u2014 check the key and your connection.', diagnostic: `Gemini connection test: ${(e && e.message) || 'Network unreachable'}` };
    }
  }
}


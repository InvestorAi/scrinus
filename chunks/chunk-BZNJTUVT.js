import {
  recordDiagnostic
} from "./chunk-Z2HQC5F6.js";
import {
  AccountsClient,
  resolveAccountsBaseUrl
} from "./chunk-SLZQVVNK.js";
import {
  eventBus
} from "./chunk-DHMUA4WE.js";

// src/features/ai/geminiClient.js
var GeminiClient = class {
  // Availability cache, refreshed from the platform status route:
  // true/false once known, null while unknown. generateText always
  // makes the real attempt when a session exists — the cache only
  // drives the "is the cloud on" indicators.
  static _available = null;
  static async refreshAvailability() {
    try {
      const status = await AccountsClient.request("/ai/integrations/status");
      this._available = !!status?.configured?.generate;
    } catch (e) {
    }
    return this._available;
  }
  static isAvailable() {
    return this._available !== false && typeof navigator !== "undefined" && navigator.onLine;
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
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`
        },
        body: JSON.stringify({ prompt, systemInstruction, temperature, maxTokens })
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (errorData.error === "missing_generation_key") {
          this._available = false;
          return null;
        }
        recordDiagnostic("ai-cloud", "Live AI request failed", `Relay answered HTTP ${response.status} (${errorData.error || "unknown"}).`);
        eventBus.emit("toast:notify", {
          type: "warning",
          title: "Live AI Notice",
          message: "The live AI service could not answer just now. Using the local engine instead."
        });
        return null;
      }
      this._available = true;
      const data = await response.json();
      const candidate = data.candidates?.[0];
      const text = (candidate?.content?.parts || []).map((part) => part?.text || "").join("");
      return text || null;
    } catch (err) {
      recordDiagnostic("ai-cloud", "Live AI request failed (network)", `${err && err.message || err}`);
      return null;
    }
  }
};

export {
  GeminiClient
};

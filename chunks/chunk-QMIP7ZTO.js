import {
  recordDiagnostic
} from "./chunk-Z2HQC5F6.js";

// src/features/ai/ocrEngine.js
var GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
var GROQ_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";
var OCRSPACE_URL = "https://api.ocr.space/parse/image";
var OCRSPACE_KEY_KEY = "scrinus.ocrspace.apiKey";
var LEGACY_OCRSPACE_KEY_KEY = "keryx.ocrspace.apiKey";
var TRANSCRIBE_PROMPT = [
  "Transcribe exactly the text written in this image \u2014 printed or handwritten.",
  "Return ONLY the transcribed text, preserving line breaks and paragraph breaks.",
  "Do not add commentary, headings, corrections or explanations.",
  "If the image contains no readable text at all, return an empty response."
].join(" ");
var OcrSettings = class {
  static getOcrSpaceKey() {
    try {
      return (localStorage.getItem(OCRSPACE_KEY_KEY) || localStorage.getItem(LEGACY_OCRSPACE_KEY_KEY) || "").trim();
    } catch (e) {
      return "";
    }
  }
  static setOcrSpaceKey(key) {
    try {
      localStorage.setItem(OCRSPACE_KEY_KEY, (key || "").trim());
    } catch (e) {
    }
  }
  static hasOcrSpaceKey() {
    return this.getOcrSpaceKey().length > 5;
  }
  static getGroqKey() {
    try {
      return (localStorage.getItem("scrinus.groq.apiKey") || localStorage.getItem("keryx.groq.apiKey") || "").trim();
    } catch (e) {
      return "";
    }
  }
  /** Which provider an extraction would use right now: 'groq' | 'ocrspace' | null */
  static activeProvider() {
    if (this.getGroqKey().length > 10) return "groq";
    if (this.hasOcrSpaceKey()) return "ocrspace";
    return null;
  }
};
var OcrEngine = class {
  /** Build the exact fetch arguments for one Groq vision request. */
  static buildGroqRequest(dataUrl, apiKey) {
    return {
      url: GROQ_CHAT_URL,
      options: {
        method: "POST",
        headers: {
          Authorization: `Bearer ${(apiKey || "").trim()}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: GROQ_VISION_MODEL,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: TRANSCRIBE_PROMPT },
                { type: "image_url", image_url: { url: dataUrl } }
              ]
            }
          ],
          temperature: 0,
          max_tokens: 2048
        })
      }
    };
  }
  /** Parse a Groq chat-completions response into plain text. */
  static parseGroqResponse(json) {
    const content = json?.choices?.[0]?.message?.content;
    return typeof content === "string" ? content.trim() : "";
  }
  /** Build the exact fetch arguments for one OCR.Space request. */
  static buildOcrSpaceRequest(dataUrl, apiKey) {
    const form = new URLSearchParams();
    form.set("base64Image", dataUrl);
    form.set("OCREngine", "2");
    form.set("scale", "true");
    form.set("detectOrientation", "true");
    return {
      url: OCRSPACE_URL,
      options: {
        method: "POST",
        headers: { apikey: (apiKey || "").trim() },
        body: form
      }
    };
  }
  /** Parse an OCR.Space response into { text } or { error, diagnostic }. */
  static parseOcrSpaceResponse(json) {
    if (!json || typeof json !== "object") return { text: "", error: "Photo text could not be read \u2014 check your connection and try again.", diagnostic: "provider=ocrspace returned an unreadable response." };
    if (json.IsErroredOnProcessing) {
      const msg = Array.isArray(json.ErrorMessage) ? json.ErrorMessage.join(" ") : json.ErrorMessage;
      return { text: "", error: "Photo text could not be read \u2014 check your connection and try again.", diagnostic: `provider=ocrspace could not read this image: ${msg || "unknown error"}` };
    }
    const text = json.ParsedResults?.[0]?.ParsedText;
    return { text: typeof text === "string" ? text.replace(/\r\n/g, "\n").trim() : "", error: "" };
  }
  /**
   * Extract the text from an image data URL.
   *
   * @param {object} options
   * @param {string} options.dataUrl the image as a data URL
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {string} [options.groqKey] override the saved Groq key
   * @param {string} [options.ocrSpaceKey] override the saved OCR.Space key
   * @returns {Promise<{ok:boolean, code?:string, provider?:string, text?:string, empty?:boolean, message?:string, diagnostic?:string}>}
   *   `message` is neutral operator wording; provider/upstream detail is in `diagnostic` (Admin only).
   */
  static async extractText(options = {}) {
    const { dataUrl } = options;
    if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
      return { ok: false, code: "BAD_IMAGE", message: "Text extraction needs an image." };
    }
    const fetchImpl = options.fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    if (!fetchImpl) return { ok: false, code: "NO_FETCH", message: "This browser cannot reach the text-extraction service." };
    const groqKey = (options.groqKey !== void 0 ? options.groqKey : OcrSettings.getGroqKey()).trim();
    const ocrSpaceKey = (options.ocrSpaceKey !== void 0 ? options.ocrSpaceKey : OcrSettings.getOcrSpaceKey()).trim();
    let groqFailure = null;
    if (groqKey.length > 10) {
      const req = this.buildGroqRequest(dataUrl, groqKey);
      try {
        const res = await fetchImpl(req.url, req.options);
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          const detail = json?.error?.message || `answered with HTTP ${res.status}`;
          groqFailure = { ok: false, code: "PROVIDER_ERROR", provider: "groq", message: "Photo text could not be read \u2014 check your connection and try again.", diagnostic: `provider=groq (vision) could not read this image: ${detail}` };
        } else {
          const text = this.parseGroqResponse(json);
          return { ok: true, provider: "groq", text, empty: text.length === 0 };
        }
      } catch (err) {
        groqFailure = { ok: false, code: "PROVIDER_ERROR", provider: "groq", message: "Photo text could not be read \u2014 check your connection and try again.", diagnostic: `provider=groq (vision) could not be reached (${err.message}). Text extraction needs internet.` };
      }
    }
    if (ocrSpaceKey.length > 5) {
      const req = this.buildOcrSpaceRequest(dataUrl, ocrSpaceKey);
      try {
        const res = await fetchImpl(req.url, req.options);
        const json = await res.json().catch(() => null);
        const prior = groqFailure ? `${groqFailure.diagnostic} ` : "";
        if (!res.ok) {
          const d = `${prior}provider=ocrspace answered with HTTP ${res.status}.`;
          recordDiagnostic("ocr", "Photo text extraction failed", d);
          return { ok: false, code: "PROVIDER_ERROR", provider: "ocrspace", message: "Photo text could not be read \u2014 check your connection and try again.", diagnostic: d };
        }
        const parsed = this.parseOcrSpaceResponse(json);
        if (parsed.error) {
          const d = `${prior}${parsed.diagnostic || parsed.error}`;
          recordDiagnostic("ocr", "Photo text extraction failed", d);
          return { ok: false, code: "PROVIDER_ERROR", provider: "ocrspace", message: parsed.error, diagnostic: d };
        }
        return { ok: true, provider: "ocrspace", text: parsed.text, empty: parsed.text.length === 0 };
      } catch (err) {
        const d = `${groqFailure ? `${groqFailure.diagnostic} ` : ""}provider=ocrspace could not be reached (${err.message}). Text extraction needs internet.`;
        recordDiagnostic("ocr", "Photo text extraction failed", d);
        return { ok: false, code: "PROVIDER_ERROR", provider: "ocrspace", message: "Photo text could not be read \u2014 check your connection and try again.", diagnostic: d };
      }
    }
    if (groqFailure) {
      recordDiagnostic("ocr", "Photo text extraction failed", groqFailure.diagnostic);
      return groqFailure;
    }
    recordDiagnostic("ocr", "Photo text extraction has no key configured", "OCR: no provider key configured (neither the Groq vision key nor the OCR.Space fallback key), so no network call was made.");
    return {
      ok: false,
      code: "NO_KEY",
      message: "Photo text could not be read \u2014 ask your admin to add a key in the AI settings, or type the text in by hand.",
      diagnostic: "OCR: no provider key configured (neither the Groq vision key nor the OCR.Space fallback key), so no network call was made."
    };
  }
};

export {
  OcrSettings,
  OcrEngine
};

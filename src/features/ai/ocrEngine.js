/**
 * SCRINUS Photo-to-Text (OCR) Engine — Phone Intake, relay client
 * (sweep, 2026-12-06).
 *
 * Reads the writing in a picture (a photographed announcement, song
 * sheet or lyric page) and returns the text for the operator to check,
 * edit and file. Extraction runs through the Scrinus server relay
 * (POST /api/v1/ai/ocr) with the church account session: the reading
 * services' keys are the PLATFORM's, held only in the Super Admin —
 * this client holds no key, names no provider and stores nothing.
 * (Before the sweep, the engine read keys the church kept in its own
 * browser and called the providers directly; those reads are gone.)
 *
 * Honesty rules for this module:
 * - Platform not switched on -> refuses cleanly (code NO_KEY) and the
 *   intake editor surfaces the notice; the operator can always type
 *   or paste the text by hand.
 * - Relay / network failure -> a typed error result (code
 *   PROVIDER_ERROR) whose `message` is neutral operator wording only.
 * - An image with no readable writing -> { ok: true, text: '', empty:
 *   true }. This module NEVER invents text that is not in the picture.
 * - Extraction needs internet (the reading services are cloud APIs).
 *   File transfer into the Intake does not — it stays on the local
 *   network.
 *
 * This module stays dependency-light (the accounts client only) so it
 * can be unit-tested in Node with fetch stubbed.
 */

import { recordDiagnostic } from '../../core/diagnostics.js';
import { AccountsClient, resolveAccountsBaseUrl } from '../accounts/accountsClient.js';

export class OcrEngine {
  /**
   * Extract the text from an image data URL via the platform relay.
   *
   * @param {object} options
   * @param {string} options.dataUrl the image as a data URL
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @returns {Promise<{ok:boolean, code?:string, text?:string, empty?:boolean, message?:string}>}
   *   `message` is neutral operator wording; nothing provider-shaped
   *   is ever returned.
   */
  static async extractText(options = {}) {
    const { dataUrl } = options;
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return { ok: false, code: 'BAD_IMAGE', message: 'Text extraction needs an image.' };
    }
    const fetchImpl = options.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) return { ok: false, code: 'NO_FETCH', message: 'This browser cannot reach the text-extraction service.' };

    let session = null;
    try { session = AccountsClient.getSession(); } catch (e) { /* treated as signed out */ }
    if (!session?.token) {
      recordDiagnostic('ocr', 'Photo text extraction needs a signed-in account', 'OCR relay: no church account session, so no network call was made.');
      return {
        ok: false,
        code: 'NO_SESSION',
        message: 'Photo text needs you to be signed in to your church account — or type the text in by hand.'
      };
    }

    let res;
    try {
      res = await fetchImpl(`${resolveAccountsBaseUrl()}/api/v1/ai/ocr`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`
        },
        body: JSON.stringify({ dataUrl })
      });
    } catch (err) {
      recordDiagnostic('ocr', 'Photo text extraction failed (network)', `OCR relay unreachable (${err.message}). Text extraction needs internet.`);
      return { ok: false, code: 'PROVIDER_ERROR', message: 'Photo text could not be read — check your connection and try again.' };
    }

    const json = await res.json().catch(() => null);
    if (res.ok && json && json.ok) {
      const text = typeof json.text === 'string' ? json.text.trim() : '';
      return { ok: true, text, empty: text.length === 0 };
    }
    if (json && json.error === 'missing_ocr_key') {
      recordDiagnostic('ocr', 'Photo text extraction is not switched on for this platform', 'OCR relay answered missing_ocr_key; no network call to any reading service was made.');
      return {
        ok: false,
        code: 'NO_KEY',
        message: 'Photo-to-text is not switched on for this platform yet — type the text in by hand.'
      };
    }
    if (json && json.error === 'image_too_large') {
      return { ok: false, code: 'PROVIDER_ERROR', message: 'That picture is too large to read — try a smaller photo, or type the text in by hand.' };
    }
    recordDiagnostic('ocr', 'Photo text extraction failed', `OCR relay answered HTTP ${res.status} (${(json && json.error) || 'unknown'}).`);
    return { ok: false, code: 'PROVIDER_ERROR', message: 'Photo text could not be read — check your connection and try again.' };
  }
}

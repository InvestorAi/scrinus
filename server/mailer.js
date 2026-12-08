/**
 * SCRINUS Mailer — transactional email through Strasend, the owner's
 * own email platform (added 2026-12-08, owner instruction: "our other
 * products that are yet to use Strasend, add them to Strasend").
 *
 * Scrinus sends no email today by design (no email invites, no email
 * password reset — the admin and sign-in screens say so plainly). This
 * module is the one central door future mail leaves through, wired the
 * same way Strimecut's mailer is:
 *
 *   POST {STRASEND_API_URL}/send        (default https://strasend.onrender.com)
 *   Header: X-Api-Key: <STRASEND_API_KEY>  (the scrinus product's key,
 *                                          issued in the Strasend
 *                                          admin console)
 *   Sender: STRASEND_FROM_EMAIL          (default the scrinus platform
 *                                          identity on Strasend's
 *                                          verified platform domain:
 *                                          scrinus@strasend.brandavox.com)
 *
 * When STRASEND_API_KEY is not set, the mailer is UNCONFIGURED:
 * sendMail reports { sent: false, reason: 'not_configured' } and
 * nothing is sent — exactly Scrinus's current behaviour, so deploying
 * this module changes nothing until the owner sets the env vars on
 * the Scrinus server (Render):
 *
 *   STRASEND_API_KEY    (required — the scrinus product API key)
 *   STRASEND_FROM_EMAIL (optional — default scrinus@strasend.brandavox.com)
 *   STRASEND_API_URL    (optional — default https://strasend.onrender.com)
 *
 * Invariants (mirroring Strimecut's mailer):
 * - The API key lives only in server env. It is never logged, never
 *   returned by any route; status surfaces report a boolean only.
 * - sendMail NEVER throws: a mail problem must not break the flow
 *   that asked for the send. It reports a plain reason instead.
 * - `sent: true` only when Strasend answers HTTP 2xx.
 */

const DEFAULT_API_URL = 'https://strasend.onrender.com';
const DEFAULT_FROM_EMAIL = 'scrinus@strasend.brandavox.com';
const FROM_NAME = 'Scrinus';

function resolveMailerConfig(env = process.env) {
  const apiKey = String(env.STRASEND_API_KEY || '').trim();
  if (!apiKey) return null;
  const apiUrl = String(env.STRASEND_API_URL || '').trim().replace(/\/+$/, '');
  const fromEmail = String(env.STRASEND_FROM_EMAIL || '').trim();
  return {
    apiKey,
    apiUrl: apiUrl || DEFAULT_API_URL,
    fromEmail: fromEmail || DEFAULT_FROM_EMAIL,
    fromName: FROM_NAME,
  };
}

/** Boolean only — the key itself never leaves this module. */
function mailerConfigured(env = process.env) {
  return resolveMailerConfig(env) !== null;
}

/**
 * Sends one email through Strasend. Returns a plain result object:
 *   { sent: true, id }                       — Strasend accepted it
 *   { sent: false, reason: 'not_configured' } — no STRASEND_API_KEY set
 *   { sent: false, reason: 'provider_refused', status } — Strasend said no
 *   { sent: false, reason: 'network_error' }  — Strasend unreachable
 */
async function sendMail(message, opts = {}) {
  const cfg = resolveMailerConfig(opts.env || process.env);
  if (!cfg) return { sent: false, reason: 'not_configured' };
  const to = String(message?.to || '').trim();
  const subject = String(message?.subject || '').trim();
  if (!to || !subject) return { sent: false, reason: 'invalid_message' };
  const fetchFn = opts.fetchImpl || fetch;
  try {
    const res = await fetchFn(`${cfg.apiUrl}/send`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Api-Key': cfg.apiKey,
      },
      body: JSON.stringify({
        from: `${cfg.fromName} <${cfg.fromEmail}>`,
        to,
        subject,
        html: message.html || undefined,
        text: message.text || undefined,
        ...(message.replyTo ? { replyTo: String(message.replyTo).trim() } : {}),
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
    if (res.ok) {
      let id = null;
      try {
        const body = await res.json();
        id = body?.id || body?.message_id || null;
      } catch { /* an accepted send with an unparseable body still counts */ }
      return { sent: true, id };
    }
    // Never log the response body verbatim (it can echo addresses);
    // the status is enough to diagnose with.
    console.error(`[SCRINUS Mailer] Strasend refused a send (HTTP ${res.status}).`);
    return { sent: false, reason: 'provider_refused', status: res.status };
  } catch (err) {
    console.error('[SCRINUS Mailer] Send failed:', err?.message || err);
    return { sent: false, reason: 'network_error' };
  }
}

module.exports = {
  sendMail,
  mailerConfigured,
  resolveMailerConfig,
  DEFAULT_API_URL,
  DEFAULT_FROM_EMAIL,
};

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

/**
 * Scrinus-branded email shell.
 *
 * Tokens from Scrinus's own surfaces (web/landing.html): deep violet
 * ground #080710, panel #12101F, the blue → violet → purple brand
 * gradient (#38B6FF → #7C5CFF → #B45CFF), Plus Jakarta Sans display
 * type with Inter body fallbacks, and the "Present • Meet • Worship"
 * tagline. Table layout + inline CSS only. The header carries the
 * REAL Scrinus lockup artwork — the official white lockup served by
 * the Scrinus web app itself (web/public/assets, live at
 * scrinus.brandavox.com/assets/scrinus-lockup-white.png) — never a text
 * substitute; the artwork already carries the "Present • Meet •
 * Worship" line, and its styled alt text is the images-blocked
 * fallback.
 */
function scrinusEmailHtml({ title, bodyHtml }) {
  const fontDisplay = `'Plus Jakarta Sans','Avenir Next','Segoe UI',system-ui,-apple-system,sans-serif`;
  const fontBody = `'Inter','Segoe UI',system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif`;
  const titleHtml = title
    ? `<div style="font-family:${fontDisplay};font-size:19px;font-weight:800;margin:0 0 14px;color:#F1F0FB">${title}</div>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"></head><body style="margin:0;padding:0;background:#080710">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#080710;padding:24px 0">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#12101F;border:1px solid #26224A;border-radius:16px;overflow:hidden">
<tr><td style="height:4px;background:linear-gradient(90deg,#38B6FF,#7C5CFF,#B45CFF);font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:20px 28px">
<img src="https://scrinus.brandavox.com/assets/scrinus-lockup-white.png" width="170" height="50" alt="Scrinus" style="display:block;border:0;outline:none;text-decoration:none;width:170px;height:50px;font-family:${fontDisplay};font-size:21px;font-weight:800;letter-spacing:2.5px;color:#ffffff">
</td></tr>
<tr><td style="padding:28px;font-family:${fontBody};color:#F1F0FB;font-size:15px;line-height:1.65">
${titleHtml}${bodyHtml}
</td></tr>
<tr><td style="padding:16px 28px;background:#0C0A1C;font-family:${fontBody};font-size:12.5px;color:#A9A4C8">
Scrinus — Present • Meet • Worship
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

/** The mailer test email (subject/text unchanged; HTML wears the brand). */
function buildTestEmail() {
  return {
    subject: 'Scrinus email is connected',
    text:
      'This is a test email from Scrinus, sent through Strasend. ' +
      'If you are reading this in your inbox, Scrinus email sending works.',
    html: scrinusEmailHtml({
      title: 'Email is connected',
      bodyHtml:
        '<p>This is a test email from Scrinus, sent through Strasend.</p>' +
        '<p>If you are reading this in your inbox, Scrinus email sending works.</p>',
    }),
  };
}

module.exports = {
  sendMail,
  mailerConfigured,
  resolveMailerConfig,
  scrinusEmailHtml,
  buildTestEmail,
  DEFAULT_API_URL,
  DEFAULT_FROM_EMAIL,
};

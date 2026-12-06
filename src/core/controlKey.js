/**
 * SCRINUS console-channel authentication (client side).
 *
 * Sweep (2026-12-06, owner directive): the HTTP Control API key lives
 * ONLY with the platform owner — set in the Super Admin console (or
 * the server environment) and enforced by the server. The app console
 * NEVER stores or presents that key. Instead it authenticates to the
 * console channel (console stream, state/event posts, pairing start)
 * with its church account session, which the server accepts for
 * exactly those routes; the stream-token mint accepts the session too.
 * External tools (Stream Deck, companion apps) still present the
 * control key itself — that is their credential, not the console's.
 *
 * In device-only mode there is no session: on an open server (no
 * control key in force) everything works exactly as before; on a
 * key-protected server the console channel honestly stays off until
 * the operator signs in — the app never asks anyone to type the
 * platform's key into a church screen.
 *
 * Transport rule (audit S1, 2026-12-06) still holds: no secret ever
 * goes in a URL. EventSource cannot set headers, so the SSE streams
 * carry a short-lived, single-purpose stream token, minted by
 * exchanging the session (or the key, for external tools) at
 * POST /api/v1/control/stream-token.
 */

import { AccountsClient } from '../features/accounts/accountsClient.js';

/**
 * The console channel's auth headers: the church account session as a
 * Bearer token, or nothing when signed out (open-mode servers need
 * nothing; key-protected ones refuse, honestly).
 */
export function consoleAuthHeaders() {
  try {
    const session = AccountsClient.getSession();
    return session && session.token ? { Authorization: `Bearer ${session.token}` } : {};
  } catch (e) {
    return {};
  }
}

/**
 * Exchange the console credential (session, or the control key for
 * external tools) for a short-lived stream token. `baseUrl` is the
 * resolved Scrinus server base (no trailing path). Returns
 * { token, expiresInSeconds } or null when no token could be minted —
 * callers may still try the stream without a token, which is exactly
 * right for an open-mode or older server.
 */
export async function mintStreamToken(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/api/v1/control/stream-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...consoleAuthHeaders() },
      body: '{}'
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.stream_token) return null;
    return { token: data.stream_token, expiresInSeconds: Number(data.expires_in_seconds) || 600 };
  } catch (e) {
    return null;
  }
}

/** Append a stream token (never a master key) as a query parameter, for EventSource. */
export function withStreamToken(url, token) {
  if (!token) return url;
  return url + (url.includes('?') ? '&' : '?') + 'stream_token=' + encodeURIComponent(token);
}

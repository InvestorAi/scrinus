/**
 * SCRINUS Control API key (client side).
 *
 * When the operator sets SCRINUS_CONTROL_KEY on the SCRINUS server, the
 * server requires that key on the console channel, the control relay and
 * pairing start (see server.js). The console keeps its copy here — set in
 * Admin → HTTP Control API — and presents it in the
 * x-scrinus-control-key HEADER on those calls. When the server has no
 * key configured (the original trusted-LAN setup), nothing is sent and
 * everything works exactly as before.
 *
 * Transport rule (audit S1, 2026-12-06): the master key NEVER goes in a
 * URL — URLs land in server/proxy logs and browser history. EventSource
 * cannot set headers, so the SSE streams instead carry a short-lived,
 * single-purpose stream token, minted by exchanging the header key at
 * POST /api/v1/control/stream-token (see mintStreamToken below).
 */

const CONTROL_KEY_STORAGE = 'scrinus.control.apiKey';

export function getControlKey() {
  try {
    return (localStorage.getItem(CONTROL_KEY_STORAGE) || '').trim();
  } catch (e) {
    return '';
  }
}

export function setControlKey(value) {
  try {
    localStorage.setItem(CONTROL_KEY_STORAGE, (value || '').trim());
  } catch (e) { /* storage unavailable — the key just won't persist */ }
}

export function controlKeyHeaders() {
  const key = getControlKey();
  return key ? { 'x-scrinus-control-key': key } : {};
}

/**
 * Exchange the control key (header) for a short-lived stream token.
 * `baseUrl` is the resolved Scrinus server base (no trailing path).
 * Returns { token, expiresInSeconds } or null when no token could be
 * minted (open-mode servers also mint, so null means the call failed —
 * callers may still try the stream without a token, which is exactly
 * right for an open-mode or older server).
 */
export async function mintStreamToken(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/api/v1/control/stream-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...controlKeyHeaders() },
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

/** Append a stream token (never the master key) as a query parameter, for EventSource. */
export function withStreamToken(url, token) {
  if (!token) return url;
  return url + (url.includes('?') ? '&' : '?') + 'stream_token=' + encodeURIComponent(token);
}

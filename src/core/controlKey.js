/**
 * SCRINUS Control API key (client side).
 *
 * When the operator sets SCRINUS_CONTROL_KEY on the SCRINUS server, the
 * server requires that key on the console channel, the control relay and
 * pairing start (see server.js). The console keeps its copy here — set in
 * Admin → HTTP Control API — and presents it on those calls. When the
 * server has no key configured (the original trusted-LAN setup), nothing
 * is sent and everything works exactly as before.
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

/** Append the key as a query parameter (for EventSource, which cannot set headers). */
export function withControlKey(url) {
  const key = getControlKey();
  if (!key) return url;
  return url + (url.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(key);
}

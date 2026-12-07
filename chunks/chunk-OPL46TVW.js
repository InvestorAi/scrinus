import {
  AccountsClient
} from "./chunk-3PDVLWXV.js";

// src/core/controlKey.js
function consoleAuthHeaders() {
  try {
    const session = AccountsClient.getSession();
    return session && session.token ? { Authorization: `Bearer ${session.token}` } : {};
  } catch (e) {
    return {};
  }
}
async function mintStreamToken(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/api/v1/control/stream-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...consoleAuthHeaders() },
      body: "{}"
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.stream_token) return null;
    return { token: data.stream_token, expiresInSeconds: Number(data.expires_in_seconds) || 600 };
  } catch (e) {
    return null;
  }
}
function withStreamToken(url, token) {
  if (!token) return url;
  return url + (url.includes("?") ? "&" : "?") + "stream_token=" + encodeURIComponent(token);
}

export {
  consoleAuthHeaders,
  mintStreamToken,
  withStreamToken
};

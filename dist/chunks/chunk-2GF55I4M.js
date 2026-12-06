// src/core/controlKey.js
var CONTROL_KEY_STORAGE = "scrinus.control.apiKey";
function getControlKey() {
  try {
    return (localStorage.getItem(CONTROL_KEY_STORAGE) || "").trim();
  } catch (e) {
    return "";
  }
}
function setControlKey(value) {
  try {
    localStorage.setItem(CONTROL_KEY_STORAGE, (value || "").trim());
  } catch (e) {
  }
}
function controlKeyHeaders() {
  const key = getControlKey();
  return key ? { "x-scrinus-control-key": key } : {};
}
async function mintStreamToken(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/api/v1/control/stream-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...controlKeyHeaders() },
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
  getControlKey,
  setControlKey,
  controlKeyHeaders,
  mintStreamToken,
  withStreamToken
};

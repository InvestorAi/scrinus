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
function withControlKey(url) {
  const key = getControlKey();
  if (!key) return url;
  return url + (url.includes("?") ? "&" : "?") + "key=" + encodeURIComponent(key);
}

export {
  getControlKey,
  setControlKey,
  controlKeyHeaders,
  withControlKey
};

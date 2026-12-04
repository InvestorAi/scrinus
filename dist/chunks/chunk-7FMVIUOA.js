// src/features/remote/meetingSettings.js
var PUBLIC_URL_KEY = "scrinus.meetings.publicUrl";
var TURN_URL_KEY = "scrinus.turn.url";
var TURN_USERNAME_KEY = "scrinus.turn.username";
var TURN_CREDENTIAL_KEY = "scrinus.turn.credential";
function read(key) {
  try {
    let value = localStorage.getItem(key);
    if ((value === null || value === void 0 || value === "") && key.indexOf("scrinus.") === 0) {
      value = localStorage.getItem("keryx." + key.slice("scrinus.".length));
    }
    return (value || "").trim();
  } catch (e) {
    return "";
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, (value || "").trim());
  } catch (e) {
  }
}
function normaliseBaseUrl(url) {
  return (url || "").trim().replace(/\/+$/, "");
}
var MeetingSettings = class {
  /** @returns {string} the public meetings server base URL ('' = unset) */
  static getPublicUrl() {
    return normaliseBaseUrl(read(PUBLIC_URL_KEY));
  }
  static setPublicUrl(url) {
    write(PUBLIC_URL_KEY, normaliseBaseUrl(url));
  }
  static hasPublicUrl() {
    return this.getPublicUrl().length > 0;
  }
  /** @returns {{url: string, username: string, credential: string}} */
  static getTurn() {
    return {
      url: read(TURN_URL_KEY),
      username: read(TURN_USERNAME_KEY),
      credential: read(TURN_CREDENTIAL_KEY)
    };
  }
  static setTurn({ url, username, credential } = {}) {
    write(TURN_URL_KEY, url);
    write(TURN_USERNAME_KEY, username);
    write(TURN_CREDENTIAL_KEY, credential);
  }
  static hasTurn() {
    return this.getTurn().url.length > 0;
  }
};

export {
  MeetingSettings
};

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

// src/features/accounts/accountsClient.js
var SESSION_KEY = "scrinus.accounts.session";
var MODE_KEY = "scrinus.accounts.mode";
var SERVER_URL_KEY = "scrinus.accounts.serverUrl";
var PRODUCTION_ACCOUNTS_SERVER = "https://scrinus.onrender.com";
var ACCOUNT_ROLE_TO_APP_ROLE = {
  owner: "role_owner",
  admin: "role_admin",
  operator: "role_presentation_operator",
  viewer: "role_volunteer"
};
function resolveAccountsBaseUrl() {
  try {
    const override = (localStorage.getItem(SERVER_URL_KEY) || "").trim().replace(/\/+$/, "");
    if (override) return override;
  } catch (e) {
  }
  try {
    const host = window.location.hostname || "";
    if (host === "scrinus.vercel.app" || host.endsWith(".vercel.app")) {
      return PRODUCTION_ACCOUNTS_SERVER;
    }
  } catch (e) {
  }
  const meetingsUrl = MeetingSettings.getPublicUrl();
  if (meetingsUrl) return meetingsUrl;
  return "";
}
function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || !parsed.token) return null;
    const expiresMs = typeof parsed.expiresAt === "number" ? parsed.expiresAt : Date.parse(parsed.expiresAt || "");
    if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
      try {
        localStorage.removeItem(SESSION_KEY);
      } catch (e) {
      }
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}
function writeSession(session) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch (e) {
  }
}
var AccountsClient = class {
  static getSession() {
    return readSession();
  }
  static getMode() {
    try {
      return localStorage.getItem(MODE_KEY) || "";
    } catch (e) {
      return "";
    }
  }
  static setMode(mode) {
    try {
      if (mode) localStorage.setItem(MODE_KEY, mode);
      else localStorage.removeItem(MODE_KEY);
    } catch (e) {
    }
  }
  /** True when the router should show the account gate before the app. */
  static needsGate() {
    if (typeof window !== "undefined" && window.location.hash.replace("#", "").trim() === "account") {
      return !readSession();
    }
    if (this.getMode() === "device") return false;
    return !readSession();
  }
  static activeMembership() {
    const session = readSession();
    if (!session || !Array.isArray(session.memberships) || !session.memberships.length) return null;
    return session.memberships.find((m) => m.account && m.account.id === session.activeAccountId) || session.memberships[0];
  }
  static async request(path, { method = "GET", body = null, auth = true } = {}) {
    const session = readSession();
    const headers = { "Content-Type": "application/json" };
    if (auth && session?.token) headers.Authorization = `Bearer ${session.token}`;
    let res;
    try {
      res = await fetch(`${resolveAccountsBaseUrl()}/api/v1${path}`, {
        method,
        headers,
        body: body === null ? void 0 : JSON.stringify(body)
      });
    } catch (e) {
      const err = new Error("Could not reach the SCRINUS accounts server. Check your connection and try again.");
      err.code = "network_error";
      throw err;
    }
    let data = {};
    try {
      data = await res.json();
    } catch (e) {
    }
    if (!res.ok) {
      const err = new Error(data.message || data.error || `Request failed (${res.status})`);
      err.code = data.error || `http_${res.status}`;
      err.status = res.status;
      if (res.status === 401 && auth) {
        writeSession(null);
      }
      throw err;
    }
    return data;
  }
  /** Probe: is the accounts API configured on the resolved server? */
  static async status() {
    try {
      const data = await this.request("/accounts/status", { auth: false });
      return data;
    } catch (e) {
      return { configured: false, error: e.code || "unreachable" };
    }
  }
  static async signup({ churchName, name, email, password }) {
    const data = await this.request("/accounts/signup", {
      method: "POST",
      auth: false,
      body: { churchName, name, email, password }
    });
    this.adoptSession(data);
    return data;
  }
  static async login({ email, password }) {
    const data = await this.request("/accounts/login", {
      method: "POST",
      auth: false,
      body: { email, password }
    });
    this.adoptSession(data);
    return data;
  }
  static adoptSession(data) {
    if (!data?.session?.token) return;
    const memberships = Array.isArray(data.memberships) ? data.memberships : [];
    writeSession({
      token: data.session.token,
      expiresAt: data.session.expiresAt || null,
      user: data.user || null,
      memberships,
      activeAccountId: memberships[0]?.account?.id || null
    });
    this.setMode("account");
  }
  static async refreshMe() {
    const data = await this.request("/accounts/me");
    const session = readSession();
    if (session && data?.user) {
      session.user = data.user;
      session.memberships = Array.isArray(data.memberships) ? data.memberships : [];
      if (!session.memberships.some((m) => m.account?.id === session.activeAccountId)) {
        session.activeAccountId = session.memberships[0]?.account?.id || null;
      }
      writeSession(session);
    }
    return data;
  }
  static async switchAccount(accountId) {
    const data = await this.request("/accounts/switch", { method: "POST", body: { accountId } });
    const session = readSession();
    if (session) {
      session.activeAccountId = accountId;
      writeSession(session);
    }
    return data;
  }
  static async logout() {
    try {
      await this.request("/accounts/logout", { method: "POST", body: {} });
    } catch (e) {
    }
    writeSession(null);
    this.setMode("");
  }
  // ---- Team (church owner/admin; enforced again server-side) ----
  static async listTeam(accountId) {
    return this.request(`/accounts/team?accountId=${encodeURIComponent(accountId)}`);
  }
  static async addTeamMember(accountId, member) {
    return this.request("/accounts/team", { method: "POST", body: { accountId, ...member } });
  }
  static async setTeamMemberRole(accountId, userId, role) {
    return this.request(`/accounts/team/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: { accountId, role }
    });
  }
  static async removeTeamMember(accountId, userId) {
    return this.request(`/accounts/team/${encodeURIComponent(userId)}?accountId=${encodeURIComponent(accountId)}`, {
      method: "DELETE"
    });
  }
  // ---- Sync ----
  static async syncPull(accountId, sinceIso) {
    const since = sinceIso ? `&since=${encodeURIComponent(sinceIso)}` : "";
    return this.request(`/accounts/sync?accountId=${encodeURIComponent(accountId)}${since}`);
  }
  static async syncPush(accountId, storeKey, payload, updatedAtIso) {
    return this.request("/accounts/sync", {
      method: "PUT",
      body: { accountId, storeKey, payload, updatedAt: updatedAtIso }
    });
  }
};

export {
  MeetingSettings,
  ACCOUNT_ROLE_TO_APP_ROLE,
  resolveAccountsBaseUrl,
  AccountsClient
};

import {
  DesktopBridge
} from "./chunk-JDSGMSIZ.js";
import {
  eventBus
} from "./chunk-UYJ7FYTL.js";

// src/features/remote/meetingSettings.js
var PUBLIC_URL_KEY = "scrinus.meetings.publicUrl";
var PRODUCTION_MEETINGS_SERVER = "https://scrinus-investorai.fly.dev";
var PRODUCTION_GUEST_URL = "https://scrinus.brandavox.com";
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
function isPrivateHost(host) {
  const h = String(host || "").toLowerCase();
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".internal")) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
  const m = h.match(/^172\.(\d{1,3})\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  return false;
}
function normaliseBaseUrl(url) {
  return (url || "").trim().replace(/\/+$/, "");
}
function defaultPublicUrl(locationLike) {
  try {
    const loc = locationLike || (typeof window !== "undefined" ? window.location : null);
    if (!loc) return "";
    const host = String(loc.hostname || "").toLowerCase();
    if (host === "scrinus.vercel.app" || host.endsWith(".vercel.app") || host === "brandavox.com" || host.endsWith(".brandavox.com")) {
      return PRODUCTION_MEETINGS_SERVER;
    }
    if (loc.protocol === "https:" && !isPrivateHost(host)) {
      return normaliseBaseUrl(loc.origin || `https://${host}`);
    }
    return "";
  } catch (e) {
    return "";
  }
}
var MeetingSettings = class {
  /** Explicit operator override saved in this browser ('' = none). */
  static getOverrideUrl() {
    return normaliseBaseUrl(read(PUBLIC_URL_KEY));
  }
  /** Effective public meetings server base URL ('' = local only). */
  static getPublicUrl() {
    return this.getOverrideUrl() || defaultPublicUrl();
  }
  /** Guest-facing base for join link/QR. Production rooms open on
   *  scrinus.brandavox.com even though the meeting server is Fly;
   *  a church-run override server keeps its own guest address. */
  static getGuestUrl() {
    const override = this.getOverrideUrl();
    if (override) return override;
    const server = defaultPublicUrl();
    if (!server) return "";
    if (server === PRODUCTION_MEETINGS_SERVER) return PRODUCTION_GUEST_URL;
    return server;
  }
  static setPublicUrl(url) {
    const value = normaliseBaseUrl(url);
    try {
      if (value) localStorage.setItem(PUBLIC_URL_KEY, value);
      else {
        localStorage.removeItem(PUBLIC_URL_KEY);
        localStorage.removeItem("keryx.meetings.publicUrl");
      }
    } catch (e) {
    }
  }
  static hasPublicUrl() {
    return this.getPublicUrl().length > 0;
  }
};

// src/features/accounts/accountsClient.js
var SESSION_KEY = "scrinus.accounts.session";
var MODE_KEY = "scrinus.accounts.mode";
var SERVER_URL_KEY = "scrinus.accounts.serverUrl";
var PRODUCTION_ACCOUNTS_SERVER = "https://scrinus-investorai.fly.dev";
var SECONDARY_ACCOUNTS_SERVER = "https://scrinus.onrender.com";
var FALLBACK_TTL_MS = 60 * 1e3;
var fallbackUntil = 0;
var ACCOUNT_ROLE_TO_APP_ROLE = {
  owner: "role_owner",
  admin: "role_admin",
  operator: "role_presentation_operator",
  viewer: "role_volunteer"
};
function getCustomAccountsServerHost() {
  try {
    const override = (localStorage.getItem(SERVER_URL_KEY) || "").trim().replace(/\/+$/, "");
    if (!override || override === PRODUCTION_ACCOUNTS_SERVER || override === SECONDARY_ACCOUNTS_SERVER) return null;
    try {
      return new URL(override).host || null;
    } catch (e) {
      return override.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split("/")[0] || null;
    }
  } catch (e) {
    return null;
  }
}
function productionBaseUrl() {
  if (Date.now() < fallbackUntil) return SECONDARY_ACCOUNTS_SERVER;
  return PRODUCTION_ACCOUNTS_SERVER;
}
function resolveAccountsBaseUrl() {
  try {
    const override = (localStorage.getItem(SERVER_URL_KEY) || "").trim().replace(/\/+$/, "");
    if (override) return override;
  } catch (e) {
  }
  if (DesktopBridge.isDesktop()) {
    return DesktopBridge.getAccountsBaseUrl() || productionBaseUrl();
  }
  try {
    const host = window.location.hostname || "";
    if (host === "scrinus.vercel.app" || host.endsWith(".vercel.app") || host === "brandavox.com" || host.endsWith(".brandavox.com")) {
      return productionBaseUrl();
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
    if (typeof window !== "undefined" && window.location.hash.startsWith("#reset=")) return true;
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
    const primaryBase = resolveAccountsBaseUrl();
    const init = {
      method,
      headers,
      body: body === null ? void 0 : JSON.stringify(body)
    };
    let res;
    let primaryErr = null;
    try {
      res = await fetch(`${primaryBase}/api/v1${path}`, init);
    } catch (e) {
      primaryErr = e;
    }
    const gatewayDown = res && (res.status === 502 || res.status === 503 || res.status === 504);
    if ((primaryErr || gatewayDown) && primaryBase === PRODUCTION_ACCOUNTS_SERVER) {
      try {
        const secondaryRes = await fetch(`${SECONDARY_ACCOUNTS_SERVER}/api/v1${path}`, init);
        if (secondaryRes.status !== 502 && secondaryRes.status !== 503 && secondaryRes.status !== 504) {
          fallbackUntil = Date.now() + FALLBACK_TTL_MS;
          res = secondaryRes;
          primaryErr = null;
        } else if (!res) {
          res = secondaryRes;
        }
      } catch (e) {
        if (!res && !primaryErr) primaryErr = e;
      }
    }
    if (!res) {
      const err = new Error("Could not connect. Check your connection and try again.");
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
      err.data = data;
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
  static async signup({ churchName, name, email, password, phone, pin, securityQuestion, securityAnswer }) {
    const data = await this.request("/accounts/signup", {
      method: "POST",
      auth: false,
      body: { churchName, name, email, password, phone, pin, securityQuestion, securityAnswer }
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
  static async loginPhone({ phone, pin }) {
    const data = await this.request("/accounts/login-phone", {
      method: "POST",
      auth: false,
      body: { phone, pin }
    });
    this.adoptSession(data);
    return data;
  }
  /** Confirm the emailed 6-digit code; success earns the session. */
  static async verifyEmailCode(email, code) {
    const data = await this.request("/accounts/verify-email-code", {
      method: "POST",
      auth: false,
      body: { email, code }
    });
    this.adoptSession(data);
    return data;
  }
  /** Resend the confirmation code (server: one a minute, five an hour). */
  static async resendConfirmation(email) {
    return this.request("/accounts/resend-confirmation", {
      method: "POST",
      auth: false,
      body: { email }
    });
  }
  static async recoverQuestion(email) {
    return this.request("/accounts/recover/question", {
      method: "POST",
      auth: false,
      body: { email }
    });
  }
  static async recoverAnswer({ email, answer, password }) {
    return this.request("/accounts/recover/answer", {
      method: "POST",
      auth: false,
      body: { email, answer, password }
    });
  }
  static async requestPasswordReset(email) {
    return this.request("/accounts/password-reset/request", {
      method: "POST",
      auth: false,
      body: { email }
    });
  }
  static async confirmPasswordReset(token, password) {
    return this.request("/accounts/password-reset/confirm", {
      method: "POST",
      auth: false,
      body: { token, password }
    });
  }
  static async changePassword(currentPassword, newPassword) {
    return this.request("/accounts/password/change", {
      method: "POST",
      body: { currentPassword, newPassword }
    });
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
  // ---- Stream keys (church owner/admin; enforced again server-side) ----
  // The church's own broadcast destination keys, held on the server.
  // Reads return configured state only — a saved key value is never
  // sent back to any client, including this one.
  static async getStreamKeys(accountId) {
    return this.request(`/accounts/stream-keys?accountId=${encodeURIComponent(accountId)}`);
  }
  static async updateStreamKeys(accountId, body) {
    return this.request("/accounts/stream-keys", { method: "PATCH", body: { accountId, ...body } });
  }
  /** The Studio-facing read: configured state + ingest URLs, no keys. */
  static async getStreamDestinations(accountId) {
    return this.request(`/accounts/stream-destinations?accountId=${encodeURIComponent(accountId)}`);
  }
  // ---- Developer API keys (church owner/admin; enforced again server-side) ----
  // The church's own keys for the public developer API. The secret is
  // returned once at creation and never again; lists carry the name,
  // prefix, scopes and last-used time only.
  static async listApiKeys(accountId) {
    return this.request(`/accounts/api-keys?accountId=${encodeURIComponent(accountId)}`);
  }
  static async createApiKey(accountId, { name, scopes }) {
    return this.request("/accounts/api-keys", { method: "POST", body: { accountId, name, scopes } });
  }
  static async revokeApiKey(accountId, keyId) {
    return this.request(`/accounts/api-keys/${encodeURIComponent(keyId)}?accountId=${encodeURIComponent(accountId)}`, {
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

// src/core/plans.js
var FREE_MEETING_CAP_MINUTES = 60;
var FREE_STUDIO_INPUT_LIMIT = 1;
var CAPTURE_INPUT_TYPES = ["camera", "phone-camera", "ndi-camera"];
function isCaptureInput(input) {
  if (!input) return false;
  return CAPTURE_INPUT_TYPES.includes(input.type) || input.mediaType === "camera";
}
var PLANS = {
  free: {
    id: "free",
    name: "Free",
    rank: 0,
    priceNgn: { monthly: 0, yearly: 0 },
    priceUsd: { yearly: 0 },
    blurb: "Everything a small church needs to present well on a Sunday.",
    features: [
      "The full Bible, built in and working offline",
      "Quick Jump scripture presenting",
      "Songs and lyrics library",
      "Service planner",
      "Announcements with the footer ticker",
      "One screen output",
      "Church Studio \u2014 one camera input; scriptures, songs, announcements and slides unlimited",
      `ScrinusMeet meetings up to ${FREE_MEETING_CAP_MINUTES} minutes, up to 50 people per room`,
      "No watermark, ever"
    ]
  },
  standard: {
    id: "standard",
    name: "Standard",
    rank: 1,
    priceNgn: { monthly: 1e4, yearly: 1e5 },
    priceUsd: { yearly: 120 },
    blurb: "The full production desk: Studio, stage display and ScrinusMeet rooms up to 2 hours each.",
    features: [
      "Everything in Free",
      "Full Studio \u2014 multiple camera inputs, overlays and on-screen alerts",
      "Streaming ready \u2014 send to YouTube, Facebook and more with your streaming software (OBS and similar); Scrinus prepares the destinations and keys",
      "Record the service on your device (Program feed or full screen)",
      "Stage / confidence display",
      "Phone companion, clicker and phone camera",
      "CCLI song-usage report with CSV export",
      "ScrinusMeet rooms up to 2 hours each, up to 50 people per room \u2014 open a new room to continue"
    ]
  },
  pro: {
    id: "pro",
    name: "Pro",
    rank: 2,
    priceNgn: { monthly: 25e3, yearly: 25e4 },
    priceUsd: { yearly: 300 },
    blurb: "The AI church desk: SCRINUS listens, detects and takes notes.",
    features: [
      "Everything in Standard",
      "AI listening with automatic scripture detection (being finished and tested)",
      "Live captions and translation",
      "AI sermon notes, written from the live transcript",
      "The full AI suite (Copilot and AI tools)"
    ]
  },
  pro_founding: {
    id: "pro_founding",
    name: "Pro \u2014 Founding",
    rank: 2,
    launchOffer: true,
    priceNgn: { firstYear: 2e5, yearly: 25e4 },
    priceUsd: {},
    blurb: "Pro at the founding price for your first year \u2014 a launch offer for the first cohort of churches.",
    features: [
      "Everything in Pro",
      "\u20A6200,000 covers the whole first year",
      "Renews afterwards at the normal Pro price (\u20A6250,000/year or \u20A625,000/month)",
      "First-cohort founding churches only"
    ]
  },
  // LEGACY ONLY — Lifetime was removed as an option on 2026-12-15.
  // This entry is never offered for sale (not in PLAN_ORDER, no transfer
  // option, not assignable to a new church); it exists so churches
  // already on it keep every Pro feature they were promised.
  pro_lifetime: {
    id: "pro_lifetime",
    name: "Pro \u2014 Founding Lifetime (legacy)",
    rank: 2,
    legacy: true,
    priceNgn: {},
    priceUsd: {},
    blurb: "Legacy plan for founding churches already on it. No longer offered.",
    features: [
      "Everything in Pro"
    ]
  }
};
var PLAN_ORDER = ["free", "standard", "pro", "pro_founding"];
var FEATURES = {
  studio_multi_input: { label: "Multiple camera inputs", minPlan: "standard" },
  studio_overlays: { label: "Studio overlays", minPlan: "standard" },
  studio_alerts: { label: "On-screen audience alerts", minPlan: "standard" },
  studio_record: { label: "Recording", minPlan: "standard" },
  streaming: { label: "Streaming ready (hand off to your streaming software)", minPlan: "standard" },
  stage_display: { label: "Stage / confidence display", minPlan: "standard" },
  phone_companion: { label: "Phone companion, clicker and phone camera", minPlan: "standard" },
  ccli_export: { label: "CCLI usage report export", minPlan: "standard" },
  meetings_unlimited: { label: "ScrinusMeet rooms up to 2 hours each", minPlan: "standard" },
  ai_listening: { label: "AI listening and scripture detection", minPlan: "pro" },
  ai_suite: { label: "The AI suite", minPlan: "pro" }
};
function normalisePlanId(raw) {
  const value = String(raw || "").trim().toLowerCase();
  if (value === "premium") return "pro";
  return PLANS[value] ? value : "free";
}
function formatNgn(amount) {
  return `\u20A6${Number(amount || 0).toLocaleString("en-NG")}`;
}
var PlanService = class {
  /** The signed-in session, or null in device-only mode. Never throws. */
  static session() {
    try {
      return AccountsClient.getSession();
    } catch (e) {
      return null;
    }
  }
  static isPlatformAdmin() {
    const session = this.session();
    return !!(session && session.user && session.user.isPlatformAdmin);
  }
  /**
   * The active church account's plan id, or null when there is no
   * account session (device-only mode — no plan exists to gate by).
   */
  static currentPlanId() {
    const session = this.session();
    if (!session) return null;
    if (session.user && session.user.isPlatformAdmin) return "pro";
    const membership = AccountsClient.activeMembership();
    return normalisePlanId(membership?.account?.plan);
  }
  static currentPlan() {
    const id = this.currentPlanId();
    return id ? PLANS[id] : null;
  }
  /** Gates apply only in account mode, and never to the platform admin. */
  static gatingApplies() {
    return !!this.session() && !this.isPlatformAdmin();
  }
  static requiredPlan(featureId) {
    const feature = FEATURES[featureId];
    return feature ? PLANS[feature.minPlan] : PLANS.free;
  }
  static hasFeature(featureId) {
    if (!this.gatingApplies()) return true;
    const feature = FEATURES[featureId];
    if (!feature) return true;
    const current = this.currentPlan();
    return (current?.rank ?? 0) >= PLANS[feature.minPlan].rank;
  }
  /** The honest sentence shown when a gated action is attempted. */
  static upgradeMessage(featureId) {
    const feature = FEATURES[featureId];
    const required = this.requiredPlan(featureId);
    const current = this.currentPlan();
    const featureLabel = feature ? feature.label : "This feature";
    return `${featureLabel} is part of the ${required.name} plan. Your church is on the ${current ? current.name : "Free"} plan \u2014 open Plans & Pricing in the sidebar to compare plans.`;
  }
  /**
   * Guard for a user-triggered premium action, mirroring
   * requirePermission: returns true when the church's plan includes the
   * feature; otherwise tells the operator plainly via toast and returns
   * false so the caller can simply `if (!requireFeature(...)) return;`.
   */
  static requireFeature(featureId, actionLabel) {
    if (this.hasFeature(featureId)) return true;
    eventBus.emit("toast:notify", {
      type: "warning",
      title: `Upgrade to ${this.requiredPlan(featureId).name}`,
      message: this.upgradeMessage(featureId)
    });
    return false;
  }
  /**
   * The plan badge rendered beside a gated control: empty when the
   * church already has the feature (or nothing is gated), otherwise
   * the name of the plan that unlocks it. The control itself always
   * stays visible — that is the soft-gate rule.
   */
  static badgeHtml(featureId) {
    if (this.hasFeature(featureId)) return "";
    return `<span class="plan-feature-badge" title="Part of the ${this.requiredPlan(featureId).name} plan">${this.requiredPlan(featureId).name.toUpperCase()}</span>`;
  }
  /**
   * Studio CAPTURE-input limit for the current plan (Infinity when
   * not capped). Content inputs are never limited — see
   * FREE_STUDIO_INPUT_LIMIT and isCaptureInput.
   */
  static captureInputLimit() {
    if (this.gatingApplies() && !this.hasFeature("studio_multi_input")) return FREE_STUDIO_INPUT_LIMIT;
    return Infinity;
  }
  /**
   * Would adding `item` to a dock already holding `currentInputs`
   * cross this plan's capture-input limit? Content inputs never
   * cross it, and neither does a capture input while the dock holds
   * fewer capture inputs than the limit.
   */
  static captureLimitReached(item, currentInputs) {
    if (!isCaptureInput(item)) return false;
    const limit = this.captureInputLimit();
    if (!Number.isFinite(limit)) return false;
    return (currentInputs || []).filter((i) => isCaptureInput(i)).length >= limit;
  }
  /** Meeting length cap in minutes for the current plan (null = no cap). */
  static meetingCapMinutes() {
    if (this.gatingApplies() && !this.hasFeature("meetings_unlimited")) return FREE_MEETING_CAP_MINUTES;
    return null;
  }
};

export {
  MeetingSettings,
  ACCOUNT_ROLE_TO_APP_ROLE,
  getCustomAccountsServerHost,
  resolveAccountsBaseUrl,
  AccountsClient,
  isCaptureInput,
  PLANS,
  PLAN_ORDER,
  formatNgn,
  PlanService
};

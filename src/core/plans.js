/**
 * SCRINUS Plans — the single source of truth for pricing tiers.
 *
 * Owner-approved pricing (2026-12-06; Founding revised 2026-12-15;
 * Free meeting length set to 60 minutes 2026-12-27):
 * per church, never per seat, naira
 * first. The gates (PlanService.requireFeature) and the Plans & Pricing
 * surface both read THIS file — prices, feature→tier mapping and limits
 * are changed here and only here.
 *
 *   FREE              ₦0
 *   STANDARD          ₦10,000/mo or ₦100,000/yr   (USD mirror $120/yr)
 *   PRO               ₦25,000/mo or ₦250,000/yr   (USD mirror $300/yr)
 *   FOUNDING          ₦200,000 for the first year — Pro, first cohort;
 *                     renews afterwards at the normal Pro price.
 *                     (Lifetime was removed as an option 2026-12-15;
 *                     'pro_lifetime' stays below ONLY as a legacy
 *                     entitlement for churches already on it.)
 *
 * Extra locations of the same church are half price. Yearly billing is
 * ten months (two months free). NO checkout exists yet: paid plans are
 * activated by hand from the platform console (server/accounts.js PATCH
 * /api/v1/admin/accounts/:id), and the plans surface says so plainly.
 *
 * Plan ids on the server were 'free' | 'premium' before this pass;
 * 'premium' is the legacy name of the paid tier and normalises to 'pro'
 * everywhere in the app (see normalisePlanId). The server's CHECK
 * constraint now also accepts 'standard', 'pro', 'pro_founding' and
 * legacy 'pro_lifetime'.
 *
 * Gating model (soft gates):
 * - Gates bind to the church ACCOUNT's plan (the session's active
 *   membership). Device-only mode has no account and therefore no plan —
 *   nothing is gated there, the same precedent as account suspension
 *   ("everything on this device keeps working").
 * - The platform admin (the platform owner's own account) is NEVER
 *   gated.
 * - A gated feature stays VISIBLE with its plan badge; using it shows
 *   an upgrade notice. Nothing is hidden and no church data is ever
 *   locked away or deleted by a gate — gates apply to premium ACTIONS
 *   (starting AI listening, recording, adding a second camera input,
 *   starting a stream, opening the stage display, exporting the CCLI
 *   report, running a meeting past the Free cap, …), never to reading
 *   existing data.
 */

import { AccountsClient } from '../features/accounts/accountsClient.js';
import { eventBus } from './eventBus.js';

/** The ONE place the Free meeting length is set (minutes). */
export const FREE_MEETING_CAP_MINUTES = 60;

/**
 * The ONE place the Free Studio CAPTURE-input limit is set (owner
 * ruling, 2026-12-06): on the Free plan a church may run ONE
 * camera-class input at a time. Content inputs — scriptures, songs,
 * announcements, slides, titles, media files — stack without limit
 * on every plan and are never counted here.
 */
export const FREE_STUDIO_INPUT_LIMIT = 1;

/**
 * Capture-input classification (owner ruling, 2026-12-06), judged by
 * the Studio dock model's own type fields: an input is a CAPTURE
 * input when it carries a live camera-class feed — type 'camera'
 * (USB / built-in device cameras via CameraManager), type
 * 'phone-camera' (the paired phone's live frame feed), or mediaType
 * 'camera' (the media kind both of those carry). Everything else in
 * the dock — scripture, worship, slides, titles, AI cards,
 * announcements, image/video/audio files — is a content input.
 */
export const CAPTURE_INPUT_TYPES = ['camera', 'phone-camera', 'ndi-camera'];

export function isCaptureInput(input) {
  if (!input) return false;
  return CAPTURE_INPUT_TYPES.includes(input.type) || input.mediaType === 'camera';
}

export const PLANS = {
  free: {
    id: 'free',
    name: 'Free',
    rank: 0,
    priceNgn: { monthly: 0, yearly: 0 },
    priceUsd: { yearly: 0 },
    blurb: 'Everything a small church needs to present well on a Sunday.',
    features: [
      'The full Bible, built in and working offline',
      'Quick Jump scripture presenting',
      'Songs and lyrics library',
      'Service planner',
      'Announcements with the footer ticker',
      'One screen output',
      'Church Studio — one camera input; scriptures, songs, announcements and slides unlimited',
      `ScrinusMeet meetings up to ${FREE_MEETING_CAP_MINUTES} minutes, up to 50 people per room`,
      'No watermark, ever'
    ]
  },
  standard: {
    id: 'standard',
    name: 'Standard',
    rank: 1,
    priceNgn: { monthly: 10000, yearly: 100000 },
    priceUsd: { yearly: 120 },
    blurb: 'The full production desk: Studio, stage display and ScrinusMeet rooms up to 2 hours each.',
    features: [
      'Everything in Free',
      'Full Studio — multiple camera inputs, overlays and on-screen alerts',
      'Streaming ready — send to YouTube, Facebook and more with your streaming software (OBS and similar); Scrinus prepares the destinations and keys',
      'Record the service on your device (Program feed or full screen)',
      'Stage / confidence display',
      'Phone companion, clicker and phone camera',
      'CCLI song-usage report with CSV export',
      'ScrinusMeet rooms up to 2 hours each, up to 50 people per room — open a new room to continue'
    ]
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    rank: 2,
    priceNgn: { monthly: 25000, yearly: 250000 },
    priceUsd: { yearly: 300 },
    blurb: 'The AI church desk: SCRINUS listens, detects and takes notes.',
    features: [
      'Everything in Standard',
      'AI listening with automatic scripture detection (being finished and tested)',
      'Live captions and translation',
      'AI sermon notes, written from the live transcript',
      'The full AI suite (Copilot and AI tools)'
    ]
  },
  pro_founding: {
    id: 'pro_founding',
    name: 'Pro — Founding',
    rank: 2,
    launchOffer: true,
    priceNgn: { firstYear: 200000, yearly: 250000 },
    priceUsd: {},
    blurb: 'Pro at the founding price for your first year — a launch offer for the first cohort of churches.',
    features: [
      'Everything in Pro',
      '₦200,000 covers the whole first year',
      'Renews afterwards at the normal Pro price (₦250,000/year or ₦25,000/month)',
      'First-cohort founding churches only'
    ]
  },
  // LEGACY ONLY — Lifetime was removed as an option on 2026-12-15.
  // This entry is never offered for sale (not in PLAN_ORDER, no transfer
  // option, not assignable to a new church); it exists so churches
  // already on it keep every Pro feature they were promised.
  pro_lifetime: {
    id: 'pro_lifetime',
    name: 'Pro — Founding Lifetime (legacy)',
    rank: 2,
    legacy: true,
    priceNgn: {},
    priceUsd: {},
    blurb: 'Legacy plan for founding churches already on it. No longer offered.',
    features: [
      'Everything in Pro'
    ]
  }
};

export const PLAN_ORDER = ['free', 'standard', 'pro', 'pro_founding'];

/**
 * Feature → the lowest plan that includes it. Features not listed here
 * (Bible, Quick Jump, songs, planner, announcements + ticker, the single
 * output, capped meetings) are Free and are never gated.
 */
export const FEATURES = {
  studio_multi_input: { label: 'Multiple camera inputs', minPlan: 'standard' },
  studio_overlays: { label: 'Studio overlays', minPlan: 'standard' },
  studio_alerts: { label: 'On-screen audience alerts', minPlan: 'standard' },
  studio_record: { label: 'Recording', minPlan: 'standard' },
  streaming: { label: 'Streaming ready (hand off to your streaming software)', minPlan: 'standard' },
  stage_display: { label: 'Stage / confidence display', minPlan: 'standard' },
  phone_companion: { label: 'Phone companion, clicker and phone camera', minPlan: 'standard' },
  ccli_export: { label: 'CCLI usage report export', minPlan: 'standard' },
  meetings_unlimited: { label: 'ScrinusMeet rooms up to 2 hours each', minPlan: 'standard' },
  ai_listening: { label: 'AI listening and scripture detection', minPlan: 'pro' },
  ai_suite: { label: 'The AI suite', minPlan: 'pro' }
};

/** Server plan value → app plan id ('premium' is the pre-2026-12-06 name of the paid tier). */
export function normalisePlanId(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'premium') return 'pro';
  return PLANS[value] ? value : 'free';
}

export function formatNgn(amount) {
  return `₦${Number(amount || 0).toLocaleString('en-NG')}`;
}

export class PlanService {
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
    if (session.user && session.user.isPlatformAdmin) return 'pro';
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
    const featureLabel = feature ? feature.label : 'This feature';
    return `${featureLabel} is part of the ${required.name} plan. Your church is on the ${current ? current.name : 'Free'} plan — open Plans & Pricing in the sidebar to compare plans.`;
  }

  /**
   * Guard for a user-triggered premium action, mirroring
   * requirePermission: returns true when the church's plan includes the
   * feature; otherwise tells the operator plainly via toast and returns
   * false so the caller can simply `if (!requireFeature(...)) return;`.
   */
  static requireFeature(featureId, actionLabel) {
    if (this.hasFeature(featureId)) return true;
    eventBus.emit('toast:notify', {
      type: 'warning',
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
    if (this.hasFeature(featureId)) return '';
    return `<span class="plan-feature-badge" title="Part of the ${this.requiredPlan(featureId).name} plan">${this.requiredPlan(featureId).name.toUpperCase()}</span>`;
  }

  /**
   * Studio CAPTURE-input limit for the current plan (Infinity when
   * not capped). Content inputs are never limited — see
   * FREE_STUDIO_INPUT_LIMIT and isCaptureInput.
   */
  static captureInputLimit() {
    if (this.gatingApplies() && !this.hasFeature('studio_multi_input')) return FREE_STUDIO_INPUT_LIMIT;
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
    if (this.gatingApplies() && !this.hasFeature('meetings_unlimited')) return FREE_MEETING_CAP_MINUTES;
    return null;
  }
}

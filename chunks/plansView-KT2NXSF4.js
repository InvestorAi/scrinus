import {
  AccountsClient,
  PLANS,
  PLAN_ORDER,
  PlanService,
  formatNgn,
  resolveAccountsBaseUrl
} from "./chunk-GN2YEQ5W.js";
import "./chunk-JDSGMSIZ.js";
import {
  esc
} from "./chunk-BNP2EWNS.js";
import {
  appStore
} from "./chunk-UYJ7FYTL.js";
import "./chunk-KNBZO42H.js";

// src/features/plans/plansView.js
function transferOptions() {
  const options = [];
  for (const id of ["standard", "pro"]) {
    const plan = PLANS[id];
    options.push({ value: `${id}-monthly`, label: `${plan.name} \u2014 monthly`, amount: plan.priceNgn.monthly });
    options.push({ value: `${id}-yearly`, label: `${plan.name} \u2014 yearly`, amount: plan.priceNgn.yearly });
  }
  options.push({ value: "pro_founding-first-year", label: `${PLANS.pro_founding.name} \u2014 first year`, amount: PLANS.pro_founding.priceNgn.firstYear });
  return options;
}
var TRANSFER_METHOD_LABELS = { opay: "OPay", moniepoint: "Moniepoint", bank: "Bank transfer" };
function priceLines(plan) {
  const lines = [];
  if (plan.priceNgn.firstYear) {
    lines.push(`<div class="plan-price-main">${formatNgn(plan.priceNgn.firstYear)} <span>first year</span></div>`);
    lines.push(`<div class="plan-price-alt">then renews at the normal Pro price \u2014 ${formatNgn(plan.priceNgn.yearly)} / year or ${formatNgn(PLANS.pro.priceNgn.monthly)} / month</div>`);
  } else if (plan.priceNgn.monthly) {
    lines.push(`<div class="plan-price-main">${formatNgn(plan.priceNgn.monthly)} <span>/ month</span></div>`);
    lines.push(`<div class="plan-price-alt">or ${formatNgn(plan.priceNgn.yearly)} / year \u2014 two months free</div>`);
  } else {
    lines.push(`<div class="plan-price-main">${formatNgn(0)} <span>forever</span></div>`);
  }
  if (plan.priceUsd.yearly) {
    lines.push(`<div class="plan-price-alt">Outside Nigeria: $${plan.priceUsd.yearly} / year</div>`);
  }
  return lines.join("");
}
var PlansView = class {
  static render() {
    const { church } = appStore.getState();
    const session = PlanService.session();
    const isPlatformAdmin = PlanService.isPlatformAdmin();
    const currentId = PlanService.currentPlanId();
    const membership = session ? AccountsClient.activeMembership() : null;
    const accountName = membership?.account?.name || church?.name || "Your church";
    const currentBanner = isPlatformAdmin ? `<div class="plan-current-banner"><strong>Platform Admin.</strong> Your account runs the platform, so every plan feature is open on this device \u2014 plan gates never apply to you.</div>` : session ? `<div class="plan-current-banner"><strong>${esc(accountName)}</strong> is on the <strong>${esc(PLANS[currentId].name)}</strong> plan.</div>` : `<div class="plan-current-banner"><strong>Device-only mode.</strong> Plans belong to a church account, and this device is not signed in to one \u2014 everything on this device works. Sign in (Admin \u2192 Account &amp; Team) to see your church's plan.</div>`;
    const cards = PLAN_ORDER.map((id) => {
      const plan = PLANS[id];
      const isCurrent = session && !isPlatformAdmin && currentId === id;
      return `
        <article class="plan-card ${isCurrent ? "is-current" : ""} ${plan.launchOffer ? "is-launch-offer" : ""}">
          ${plan.launchOffer ? '<span class="plan-offer-tag">LAUNCH OFFER \u2014 FIRST COHORT</span>' : ""}
          <h3>${esc(plan.name)}</h3>
          <p class="plan-blurb">${esc(plan.blurb)}</p>
          ${priceLines(plan)}
          <ul class="plan-features">
            ${plan.features.map((f) => `<li>${esc(f)}</li>`).join("")}
          </ul>
          ${isCurrent ? '<span class="plan-current-tag">YOUR CURRENT PLAN</span>' : plan.id === "free" ? '<span class="plan-current-tag muted">Every church account starts here</span>' : `<button class="primary-button plan-choose-btn" type="button" data-plan-id="${plan.id}">Choose ${esc(plan.name)}</button>`}
        </article>`;
    }).join("");
    return `
      <section class="page plans-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">PLANS &amp; PRICING</span>
            <h1>\u25C6 Plans &amp; Pricing</h1>
            <p class="subheading">One price per church \u2014 never per seat, never per computer. Every plan includes the full Bible offline and carries no watermark.</p>
          </div>
        </div>

        ${currentBanner}

        <div class="plans-grid">${cards}</div>

        <div class="panel plan-transfer-panel">
          <h3>Pay by bank transfer</h3>
          <p>Bank transfer is a first-class way to pay \u2014 OPay, Moniepoint or a regular bank transfer all work the same way:</p>
          <ol class="plan-transfer-steps">
            <li>Pick the plan you are paying for:
              <select id="plan-transfer-choice">
                ${transferOptions().map((o) => `<option value="${o.value}">${esc(o.label)} \u2014 ${formatNgn(o.amount)}</option>`).join("")}
              </select>
              <strong id="plan-transfer-amount"></strong>
            </li>
            <li>Send the exact amount to any of the accounts below.</li>
            <li><strong>Use your church name \u2014 \u201C${esc(accountName)}\u201D \u2014 as the transfer reference / narration</strong>, so the payment can be matched to your church.</li>
            <li>Tell the SCRINUS team your church name and the plan you paid for. When receipt is confirmed, your plan is switched on from the platform console \u2014 usually the same day \u2014 and the new features open on your next sign-in.</li>
          </ol>
          <div id="plan-transfer-methods"><p>Checking the transfer details\u2026</p></div>
        </div>

        <div class="panel plan-notes-panel">
          <h3>How plans work</h3>
          <p><strong>Per church, not per person.</strong> Your whole media team uses the plan on the church's account \u2014 there are no seat charges. A second location of the same church is half price.</p>
          <p><strong>Yearly means ten months.</strong> Pay for a year and two months are free, on every paid plan.</p>
          <p><strong>Activation is personal for now.</strong> SCRINUS does not take card payments inside the app yet. To move to a paid plan, contact the SCRINUS team \u2014 you pay the team directly, and your church's plan is switched on from the platform console, usually the same day. Nothing about your songs, services or settings changes when your plan changes, and dropping back to Free never deletes anything: the paid actions simply wait until the plan returns.</p>
          <p id="plan-activation-note" class="plan-activation-note" hidden></p>
        </div>
      </section>
    `;
  }
  static attachEvents(container) {
    const choice = container.querySelector("#plan-transfer-choice");
    const amountEl = container.querySelector("#plan-transfer-amount");
    const syncAmount = () => {
      const picked = transferOptions().find((o) => o.value === choice?.value) || transferOptions()[0];
      if (amountEl && picked) amountEl.textContent = `Amount to send: ${formatNgn(picked.amount)}`;
    };
    choice?.addEventListener("change", syncAmount);
    syncAmount();
    const methodsEl = container.querySelector("#plan-transfer-methods");
    if (methodsEl) {
      const showOnRequest = () => {
        methodsEl.innerHTML = '<p class="plan-transfer-on-request">Transfer details are available on request \u2014 contact the SCRINUS team and we will send you the account to pay into.</p>';
      };
      fetch(`${resolveAccountsBaseUrl()}/api/v1/accounts/payment-details`).then((res) => res.ok ? res.json() : null).then((data) => {
        if (!data || !data.configured || !Array.isArray(data.methods) || !data.methods.length) {
          showOnRequest();
          return;
        }
        methodsEl.innerHTML = data.methods.map((m) => `
            <div class="plan-transfer-method">
              <strong>${esc(m.method === "bank" ? m.bankName || "Bank" : TRANSFER_METHOD_LABELS[m.method] || m.method)}</strong>
              <span>Account number: <strong>${esc(m.accountNumber || "")}</strong></span>
              <span>Account name: ${esc(m.accountName || "")}</span>
            </div>`).join("");
      }).catch(() => showOnRequest());
    }
    container.querySelectorAll(".plan-choose-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const plan = PLANS[btn.dataset.planId];
        const note = container.querySelector("#plan-activation-note");
        if (!plan || !note) return;
        note.hidden = false;
        note.textContent = `To activate ${plan.name}: pay by bank transfer using the \u201CPay by bank transfer\u201D panel on this page (OPay, Moniepoint or bank) with your church name as the reference \u2014 online card payment inside the app is not wired up yet. Once receipt is confirmed, your church's plan is switched on from the platform console and every ${plan.name} feature opens on your next sign-in. Nothing is charged automatically.`;
        note.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }
};
export {
  PlansView
};

/**
 * SCRINUS Account Gate — the account-first front door of the hosted app.
 *
 * Shown by the router whenever there is no account session and the device
 * has not chosen device-only mode. Two honest paths in:
 *   1. Sign in / create a free church account (hosted; library syncs to
 *      the church's other computers).
 *   2. "Continue on this device only" — the long-standing local mode,
 *      clearly labelled: everything stays on this computer, nothing syncs.
 *
 * Password reset (2026-12-13, security audit M4): "Forgot your
 * password?" emails a single-use, one-hour reset link through the
 * platform mailer; the link lands back here (#reset=<token>) with a
 * new-password form. Confirming revokes every existing session.
 */

import { AccountsClient, getCustomAccountsServerHost } from './accountsClient.js';
import { esc } from '../../core/html.js';
import { AccountSync } from './syncEngine.js';
import { eventBus } from '../../core/eventBus.js';

export class AccountGateView {
  static render() {
    const customServerHost = getCustomAccountsServerHost();
    return `
      <div class="onboarding-container account-gate">
        <aside class="onboarding-aside">
          <div class="brand-lockup light">
            <img class="brand-mark" src="/assets/scrinus-mark-transparent.png" width="42" height="42" alt="SCRINUS logo" />
            <div>
              <strong>SCRINUS</strong>
              <span>MINISTRY OS</span>
            </div>
          </div>

          <div class="onboarding-message">
            <span class="eyebrow">ONE CHURCH · EVERY SCREEN</span>
            <h1>Your church,<br /><em>on every computer</em><br />your team touches.</h1>
            <p>Sign in with your church account and your songs, services and settings are simply there — on the media desk, the pastor's laptop, and the backup machine. Mid-service, everything still runs fully offline.</p>
          </div>

          <div class="quote">
            “AI assists. Humans control. The presentation never fails.”
            <span>SCRINUS Operating Principle</span>
          </div>
        </aside>

        <main class="onboarding-form">
          <div class="form-body">
            ${customServerHost ? `<p class="account-gate-status is-warn account-gate-custom-server" role="note">This app is set to use a custom server: ${esc(customServerHost)}</p>` : ''}
            <div class="account-gate-tabs" role="tablist">
              <button type="button" class="account-gate-tab active" id="gate-tab-signin">Sign in</button>
              <button type="button" class="account-gate-tab" id="gate-tab-signup">Create free account</button>
            </div>

            <p class="account-gate-status" id="gate-status">Connecting…</p>

            <div class="gate-method-tabs" role="tablist" aria-label="Sign-in method">
              <button type="button" class="gate-method-tab active" id="gate-method-email">Email + password</button>
              <button type="button" class="gate-method-tab" id="gate-method-phone">Phone + PIN</button>
            </div>
            <form class="gate-phone-panel account-gate-form" id="gate-phone-panel" hidden>
              <span class="eyebrow">PHONE + PIN</span>
              <h2>Sign in with your phone</h2>
              <label>Phone number<input name="phone" type="tel" required autocomplete="tel" placeholder="+234 ..." /></label>
              <label>PIN (4–6 digits)<input name="pin" type="password" inputmode="numeric" required autocomplete="current-password" placeholder="Your PIN" /></label>
              <p class="account-gate-error" id="gate-phone-error"></p>
              <button class="primary-button" type="submit">Sign in <span>→</span></button>
              <p class="account-gate-note">Only works if you set a phone number and PIN when you created your account. Your PIN is stored hashed, never in plain text.</p>
            </form>

            <form id="gate-signin-form" class="account-gate-form">
              <span class="eyebrow">WELCOME BACK</span>
              <h2>Sign in to your church</h2>
              <label>Email
                <input name="email" type="email" required autocomplete="username" placeholder="you@yourchurch.org" />
              </label>
              <label>Password
                <span class="password-field">
                  <input name="password" type="password" required autocomplete="current-password" placeholder="Your password" />
                  <button type="button" class="password-reveal-btn" data-password-reveal aria-label="Show password" aria-pressed="false" title="Show password"><svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-closed" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg></button>
                </span>
              </label>
              <p class="account-gate-error" id="gate-signin-error"></p>
              <button class="primary-button" type="submit">Sign in <span>→</span></button>
              <p class="account-gate-note">Forgot your password? <button type="button" id="gate-forgot-btn" class="account-gate-link">Email me a reset link</button> — it goes to the email address above and works for one hour.</p>
              <p class="account-gate-note">Set a security question at signup? <button type="button" id="gate-recover-btn" class="account-gate-link">Recover with my security answer</button></p>
              <p class="account-gate-note">Just registered? <button type="button" id="gate-confirm-open" class="account-gate-link">Enter your confirmation code</button></p>
              <div id="gate-recover-box" hidden>
                <p class="account-gate-note" id="gate-recover-question"></p>
                <label>Your answer<input id="gate-recover-answer" autocomplete="off" placeholder="Your security answer" /></label>
                <label>New password (8+ characters)<input id="gate-recover-password" type="password" autocomplete="new-password" placeholder="Choose a new password" /></label>
                <button type="button" class="primary-button" id="gate-recover-submit">Reset password <span>→</span></button>
              </div>
            </form>

            <form id="gate-signup-form" class="account-gate-form" hidden>
              <span class="eyebrow">FREE TO START</span>
              <h2>Create your church account</h2>
              <label>Church name
                <input name="churchName" required placeholder="e.g. Grace Community Church" />
              </label>
              <label>Your name
                <input name="name" required autocomplete="name" placeholder="Your full name" />
              </label>
              <label>Your email
                <input name="email" type="email" required autocomplete="email" placeholder="you@yourchurch.org" />
              </label>
              <label>Password (8+ characters)
                <span class="password-field">
                  <input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="Choose a password" />
                  <button type="button" class="password-reveal-btn" data-password-reveal aria-label="Show password" aria-pressed="false" title="Show password"><svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-closed" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg></button>
                </span>
              </label>
              <label>Phone number (optional, for PIN sign-in)
                <input name="phone" type="tel" autocomplete="tel" placeholder="+234 ..." />
              </label>
              <label>PIN (optional, 4–6 digits)
                <input name="pin" type="password" inputmode="numeric" autocomplete="new-password" placeholder="Choose a PIN" />
              </label>
              <label>Security question (optional, for recovery)
                <input name="securityQuestion" placeholder="e.g. What town were you born in?" />
              </label>
              <label>Security answer
                <input name="securityAnswer" autocomplete="off" placeholder="Your answer (stored hashed)" />
              </label>
              <p class="account-gate-error" id="gate-signup-error"></p>
              <button class="primary-button" type="submit">Create free account <span>→</span></button>
              <p class="account-gate-note">You become the Admin (Owner) of this church account and can invite your media team afterwards from Admin → Account &amp; Team. Premium plans are activated for your church after payment is confirmed — no payment is taken on this screen.</p>
            </form>

            <form id="gate-confirm-form" class="account-gate-form gate-confirm" hidden>
              <span class="eyebrow">CONFIRM YOUR EMAIL</span>
              <h2>Enter your confirmation code</h2>
              <p class="account-gate-note" id="gate-confirm-copy">Enter the 6-digit code from your email to confirm your account and open your church workspace. The code expires after about one hour and only the newest code works. If it is not in your inbox within a few minutes, check spam or promotions before resending.</p>
              <label>Your email
                <input name="email" type="email" required autocomplete="email" placeholder="you@yourchurch.org" />
              </label>
              <label>Confirmation code
                <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="000000" class="gate-confirm-code" />
              </label>
              <p class="account-gate-error" id="gate-confirm-error"></p>
              <button class="primary-button" type="submit">Confirm code &amp; open workspace <span>→</span></button>
              <p class="account-gate-note"><button type="button" id="gate-confirm-resend" class="account-gate-link">Resend code</button></p>
            </form>

            <form id="gate-reset-form" class="account-gate-form" hidden>
              <span class="eyebrow">PASSWORD RESET</span>
              <h2>Choose a new password</h2>
              <label>New password (8+ characters)
                <input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="Choose a new password" />
              </label>
              <p class="account-gate-error" id="gate-reset-error"></p>
              <button class="primary-button" type="submit">Set new password <span>→</span></button>
              <p class="account-gate-note">Setting a new password signs out every other device.</p>
            </form>

            <div class="account-gate-device">
              <button type="button" class="account-gate-device-btn" id="gate-device-btn">Continue on this device only →</button>
              <p class="account-gate-note">Device-only mode: SCRINUS works fully on this computer, but nothing syncs and there is no team sign-in. You can switch to an account later.</p>
            </div>
          </div>
        </main>
      </div>
    `;
  }

  static attachEvents(container) {
    const signinForm = container.querySelector('#gate-signin-form');
    const signupForm = container.querySelector('#gate-signup-form');
    const tabSignin = container.querySelector('#gate-tab-signin');
    const tabSignup = container.querySelector('#gate-tab-signup');
    const status = container.querySelector('#gate-status');

    const showTab = (which) => {
      const signin = which === 'signin';
      signinForm.hidden = !signin;
      signupForm.hidden = signin;
      tabSignin.classList.toggle('active', signin);
      tabSignup.classList.toggle('active', !signin);
      const mt = container.querySelector('.gate-method-tabs');
      if (mt) mt.hidden = !signin;
      const pp = container.querySelector('#gate-phone-panel');
      if (pp && !signin) pp.hidden = true;
    };
    const methodEmail = container.querySelector('#gate-method-email');
    const methodPhone = container.querySelector('#gate-method-phone');
    const phonePanel = container.querySelector('#gate-phone-panel');
    const showMethod = (phone) => {
      if (phonePanel) phonePanel.hidden = !phone;
      if (signinForm) signinForm.hidden = phone;
      methodEmail?.classList.toggle('active', !phone);
      methodPhone?.classList.toggle('active', phone);
    };
    methodEmail?.addEventListener('click', () => showMethod(false));
    methodPhone?.addEventListener('click', () => showMethod(true));
    tabSignin?.addEventListener('click', () => { showTab('signin'); showMethod(false); });
    tabSignup?.addEventListener('click', () => showTab('signup'));

    // Password reveal toggles (both forms): flip the sibling input between
    // password/text. type="button" so it never submits; validation and
    // autocomplete attributes on the input are untouched.
    container.querySelectorAll('[data-password-reveal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = btn.closest('.password-field')?.querySelector('input');
        if (!input) return;
        const showing = input.type === 'password';
        input.type = showing ? 'text' : 'password';
        btn.classList.toggle('is-showing', showing);
        btn.setAttribute('aria-pressed', String(showing));
        btn.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
        btn.title = showing ? 'Hide password' : 'Show password';
        input.focus();
      });
    });

    // Honest server probe, with three distinct outcomes — the banner
    // must never confuse them:
    //   1. configured        → the server answered and accounts are on.
    //   2. answered "off"    → the server answered configured:false;
    //      only THIS earns the "not switched on" wording.
    //   3. unreachable       → the probe itself failed (network error,
    //      HTTP error, cold-starting host). The hosted server sleeps
    //      when idle and can take the better part of a minute to wake,
    //      so this gets a connection message and automatic retries —
    //      an earlier build showed outcome 2's wording for outcome 3,
    //      telling operators accounts were off when the server was
    //      simply still waking (owner's church laptop, 2026-12-08).
    const PROBE_RETRY_DELAYS_MS = [4000, 8000, 15000, 30000, 60000];
    const probeAccountsServer = (attempt) => {
      AccountsClient.status().then((s) => {
        if (!status) return;
        if (s.configured) {
          status.textContent = 'Connected. Your library will sync to this church account.';
          status.classList.add('is-ok');
          status.classList.remove('is-warn');
        } else if (s.error) {
          status.classList.add('is-warn');
          if (attempt < PROBE_RETRY_DELAYS_MS.length) {
            status.textContent = 'Connecting… this can take a moment on a slow connection. You can still run everything on this device below.';
            setTimeout(() => probeAccountsServer(attempt + 1), PROBE_RETRY_DELAYS_MS[attempt]);
          } else {
            status.textContent = 'Could not connect — check this computer\'s internet connection. You can still run everything on this device below.';
          }
        } else {
          status.textContent = 'Sign-in is unavailable right now. You can still run everything on this device below.';
          status.classList.add('is-warn');
        }
      });
    };
    probeAccountsServer(0);

    const finishSignIn = async () => {
      AccountSync.applyIdentity();
      await AccountSync.start();
      eventBus.emit('toast:notify', {
        type: 'success',
        title: 'Signed in',
        message: 'Your church workspace is ready. Your library is syncing in the background.'
      });
      eventBus.emit('view:refresh');
    };

    const wire = (form, errorEl, action) => {
      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        errorEl.textContent = '';
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const data = await action(new FormData(form));
          if (data && data.confirmation) {
            showConfirm(data.user?.email || data.email || '', data.message);
            if (submitBtn) submitBtn.disabled = false;
            return;
          }
          await finishSignIn();
        } catch (err) {
          if (err && err.code === 'email_not_confirmed') {
            showConfirm(err.data?.email || '', err.data?.message || err.message);
            if (submitBtn) submitBtn.disabled = false;
            return;
          }
          errorEl.textContent = friendlyError(err);
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    };

    
    // Confirmation-code screen (owner, 2026-12-14): registration
    // success and unconfirmed sign-in land here; the workspace opens
    // only after the emailed code verifies. Resend counts down 60s.
    const confirmForm = container.querySelector('#gate-confirm-form');
    let confirmCooldown = 0;
    let confirmTimer = null;
    const paintResend = () => {
      const btn = container.querySelector('#gate-confirm-resend');
      if (!btn) return;
      btn.disabled = confirmCooldown > 0;
      btn.textContent = confirmCooldown > 0 ? `Resend code in ${confirmCooldown}s` : 'Resend code';
    };
    const startCooldown = (seconds) => {
      confirmCooldown = seconds || 60;
      paintResend();
      if (confirmTimer) clearInterval(confirmTimer);
      confirmTimer = setInterval(() => {
        confirmCooldown -= 1;
        if (confirmCooldown <= 0) { clearInterval(confirmTimer); confirmCooldown = 0; }
        paintResend();
      }, 1000);
    };
    const showConfirm = (email, message) => {
      if (signinForm) signinForm.hidden = true;
      if (signupForm) signupForm.hidden = true;
      const pp = container.querySelector('#gate-phone-panel');
      if (pp) pp.hidden = true;
      const mt = container.querySelector('.gate-method-tabs');
      if (mt) mt.hidden = true;
      if (confirmForm) {
        confirmForm.hidden = false;
        const emailInput = confirmForm.querySelector('input[name="email"]');
        if (emailInput && email) emailInput.value = email;
        const copy = container.querySelector('#gate-confirm-copy');
        if (copy && message) copy.textContent = message;
        confirmForm.querySelector('input[name="code"]')?.focus();
      }
      startCooldown(60);
    };
    container.querySelector('#gate-confirm-open')?.addEventListener('click', () => {
      const email = String(signinForm?.querySelector('input[name="email"]')?.value || '').trim();
      showConfirm(email, null);
    });
    confirmForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorEl = container.querySelector('#gate-confirm-error');
      if (errorEl) errorEl.textContent = '';
      const fd = new FormData(confirmForm);
      try {
        await AccountsClient.verifyEmailCode(String(fd.get('email') || '').trim(), String(fd.get('code') || '').trim());
        confirmForm.classList.add('is-confirmed');
        await finishSignIn();
      } catch (err) {
        if (errorEl) errorEl.textContent = friendlyError(err);
      }
    });
    container.querySelector('#gate-confirm-resend')?.addEventListener('click', async () => {
      if (confirmCooldown > 0) return;
      const errorEl = container.querySelector('#gate-confirm-error');
      const email = String(confirmForm?.querySelector('input[name="email"]')?.value || '').trim();
      if (!email) { if (errorEl) errorEl.textContent = 'Type your email address above first.'; return; }
      try {
        const data = await AccountsClient.resendConfirmation(email);
        const copy = container.querySelector('#gate-confirm-copy');
        if (copy && data.message) copy.textContent = data.message;
        startCooldown(data.resend_after_seconds || 60);
      } catch (err) {
        if (errorEl) errorEl.textContent = friendlyError(err);
        if (err && err.data && err.data.resend_after_seconds) startCooldown(err.data.resend_after_seconds);
      }
    });

    wire(signinForm, container.querySelector('#gate-signin-error'), async (fd) => {
      return AccountsClient.login({ email: fd.get('email'), password: fd.get('password') });
    });
    wire(signupForm, container.querySelector('#gate-signup-error'), async (fd) => {
      return AccountsClient.signup({
        churchName: fd.get('churchName'),
        name: fd.get('name'),
        email: fd.get('email'),
        password: fd.get('password'),
        phone: fd.get('phone'),
        pin: fd.get('pin'),
        securityQuestion: fd.get('securityQuestion'),
        securityAnswer: fd.get('securityAnswer')
      });
    });
    wire(container.querySelector('#gate-phone-panel'), container.querySelector('#gate-phone-error'), async (fd) => {
      return AccountsClient.loginPhone({ phone: fd.get('phone'), pin: fd.get('pin') });
    });

    // Security-question recovery: fetch the question for the email
    // above, then answer + new password. Server throttles and hashes.
    container.querySelector('#gate-recover-btn')?.addEventListener('click', async () => {
      const email = String(signinForm?.querySelector('input[name="email"]')?.value || '').trim();
      const errorEl = container.querySelector('#gate-signin-error');
      const box = container.querySelector('#gate-recover-box');
      const qEl = container.querySelector('#gate-recover-question');
      if (!email) { if (errorEl) errorEl.textContent = 'Type your email address above first.'; return; }
      try {
        const data = await AccountsClient.recoverQuestion(email);
        if (!data.question) {
          if (errorEl) errorEl.textContent = 'No security question is set for that email. Use the email reset link instead.';
          return;
        }
        if (qEl) qEl.textContent = data.question;
        if (box) box.hidden = false;
      } catch (err) { if (errorEl) errorEl.textContent = friendlyError(err); }
    });
    container.querySelector('#gate-recover-submit')?.addEventListener('click', async () => {
      const email = String(signinForm?.querySelector('input[name="email"]')?.value || '').trim();
      const answer = container.querySelector('#gate-recover-answer')?.value || '';
      const password = container.querySelector('#gate-recover-password')?.value || '';
      const errorEl = container.querySelector('#gate-signin-error');
      try {
        const data = await AccountsClient.recoverAnswer({ email, answer, password });
        if (errorEl) errorEl.textContent = data.message || 'Your password has been reset. Sign in with your new password.';
        const box = container.querySelector('#gate-recover-box');
        if (box) box.hidden = true;
      } catch (err) { if (errorEl) errorEl.textContent = friendlyError(err); }
    });

    // Forgot password: ask the server to email a reset link. The
    // answer is deliberately the same whether or not the email has an
    // account, and the screen repeats it verbatim.
    container.querySelector('#gate-forgot-btn')?.addEventListener('click', async () => {
      const emailInput = signinForm?.querySelector('input[name="email"]');
      const errorEl = container.querySelector('#gate-signin-error');
      const email = String(emailInput?.value || '').trim();
      if (!email) {
        if (errorEl) errorEl.textContent = 'Type your email address above first, then tap “Email me a reset link”.';
        emailInput?.focus();
        return;
      }
      try {
        const data = await AccountsClient.requestPasswordReset(email);
        if (errorEl) errorEl.textContent = data.message || 'If that email has a Scrinus account, a password reset link is on its way.';
      } catch (err) {
        if (errorEl) errorEl.textContent = friendlyError(err);
      }
    });

    // Reset link landing (#reset=<token>): show the new-password form
    // instead of sign-in/sign-up.
    const resetMatch = typeof window !== 'undefined' && window.location.hash.match(/^#reset=(.+)$/);
    if (resetMatch) {
      const resetForm = container.querySelector('#gate-reset-form');
      if (signinForm) signinForm.hidden = true;
      if (signupForm) signupForm.hidden = true;
      if (resetForm) resetForm.hidden = false;
      resetForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errorEl = container.querySelector('#gate-reset-error');
        const fd = new FormData(resetForm);
        try {
          await AccountsClient.confirmPasswordReset(decodeURIComponent(resetMatch[1]), fd.get('password'));
          try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (err) { /* ignore */ }
          if (resetForm) resetForm.hidden = true;
          showTab('signin');
          const signinError = container.querySelector('#gate-signin-error');
          if (signinError) signinError.textContent = 'Your password has been reset. Sign in with your new password.';
        } catch (err) {
          if (errorEl) errorEl.textContent = friendlyError(err);
        }
      });
    }

    container.querySelector('#gate-device-btn')?.addEventListener('click', () => {
      AccountsClient.setMode('device');
      // Clear a stale #account deep-link before refreshing: needsGate()
      // lets that hash outrank the device-only choice, so leaving it in
      // place would bounce this very click straight back to the gate
      // (the trap the onboarding "Back to sign in" round trip exposed,
      // 2026-12-06). replaceState swaps the URL silently — no history
      // entry, no hashchange storm; the refresh below does the render.
      try {
        if (window.location.hash.replace('#', '').trim() === 'account') {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      } catch (e) { /* ignore */ }
      eventBus.emit('view:refresh');
    });
  }
}

function friendlyError(err) {
  switch (err?.code) {
    case 'invalid_credentials':
      return 'That email and password do not match. Check them and try again.';
    case 'email_already_registered':
      return 'That email already has a SCRINUS account. Sign in instead.';
    case 'accounts_not_configured':
      return 'Sign-in is unavailable right now. Please use “Continue on this device only” below.';
    case 'network_error':
      return 'Could not connect. Check your connection and try again — or continue on this device only.';
    case 'password_too_short':
      return 'Please use a password of at least 8 characters.';
    case 'code_incorrect_or_expired':
      return err?.message || 'That code is incorrect or has expired. Check the newest email, or resend a new code.';
    case 'email_not_confirmed':
      return err?.message || 'Please confirm your email address first.';
    case 'too_many_attempts':
      return 'Too many attempts in a short time. Wait a few minutes and try again.';
    default:
      // Assigned via textContent by the caller, so the raw message is safe.
      return err?.message || 'Something went wrong. Please try again.';
  }
}

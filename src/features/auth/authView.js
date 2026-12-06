/**
 * SCRINUS Onboarding & Church Setup View
 * Initial church creation, role switching, and offline workspace authentication.
 */

import { appStore } from '../../stores/appStore.js';
import { DEFAULT_ROLES } from '../../database/schema.js';
import { eventBus } from '../../core/eventBus.js';
import { AccountsClient } from '../accounts/accountsClient.js';

export class AuthView {
  static renderOnboarding() {
    return `
      <div class="onboarding-container">
        <!-- Left Brand Story Column -->
        <aside class="onboarding-aside">
          <div class="brand-lockup light">
            <img class="brand-mark" src="/assets/scrinus-mark-transparent.png" width="42" height="42" alt="SCRINUS logo" />
            <div>
              <strong>SCRINUS</strong>
              <span>MINISTRY OS</span>
            </div>
          </div>

          <div class="onboarding-message">
            <span class="eyebrow">THE SERVICE, REMEMBERED</span>
            <h1>Run the service.<br /><em>Capture the message.</em><br />Amplify the ministry.</h1>
            <p>A calm, intelligent control room for every moment before, during, and after church.</p>
          </div>

          <div class="quote">
            “AI assists. Humans control. The presentation never fails.”
            <span>SCRINUS Operating Principle</span>
          </div>
        </aside>

        <!-- Right Registration Form Column -->
        <main class="onboarding-form">
          <div class="form-meta">
            <span>SETUP 01 / 01</span>
            <span>OFFLINE WORKSPACE INITIALIZATION</span>
            <button type="button" class="onboarding-back-btn" id="onboarding-back-to-signin">← Back to sign in</button>
          </div>

          <div class="form-body">
            <span class="eyebrow">CREATE YOUR CHURCH</span>
            <h2>Let’s make space<br />for your ministry.</h2>
            <p class="form-intro">Start with your primary church details. All slides, scriptures, and media operate locally without cloud lock-in.</p>

            <form id="onboarding-church-form">
              <label>Your Full Name
                <input name="operatorName" required placeholder="The person setting up this workspace" />
              </label>
              <p class="form-intro" style="margin: 2px 0 10px;">You become this workspace's Admin (Owner) — your name, your church, your admin area. Nothing here is pre-filled with anyone else's identity.</p>

              <label>Church Ministry Name
                <input name="name" required placeholder="e.g. Grace Community Church" />
              </label>

              <div class="form-grid">
                <label>Church Email
                  <input name="email" type="email" required placeholder="media@yourchurch.org" />
                </label>
                <label>Senior Pastor
                  <input name="pastor" required placeholder="Pastor's Full Name" />
                </label>
              </div>

              <div class="form-grid">
                <label>City
                  <input name="city" placeholder="City" />
                </label>
                <label>Country
                  <select name="country">
                    <option selected>Nigeria</option>
                    <option>United States</option>
                    <option>United Kingdom</option>
                    <option>Ghana</option>
                    <option>South Africa</option>
                    <option>Kenya</option>
                    <option>Canada</option>
                  </select>
                </label>
              </div>

              <div class="form-grid">
                <label>Primary Language
                  <select name="language">
                    <option selected>English</option>
                    <option>French</option>
                    <option>Portuguese</option>
                    <option>Spanish</option>
                    <option>Yoruba</option>
                    <option>Igbo</option>
                    <option>Hausa</option>
                    <option>Swahili</option>
                  </select>
                </label>
                <label>Default Timezone
                  <select name="timezone">
                    <option selected>West Africa Time (WAT)</option>
                    <option>Greenwich Mean Time (GMT)</option>
                    <option>Eastern Time (ET)</option>
                  </select>
                </label>
              </div>

              <button class="primary-button" type="submit">
                Initialize Church Workspace <span>→</span>
              </button>
            </form>

          </div>
        </main>
      </div>
    `;
  }

  static attachEvents(container) {
    // Back to the first page (sign in / sign up). This is the same route
    // the Admin "Sign in / Create account" action uses: clear the
    // device-only choice, point at the account gate, and let the router
    // render it. Nothing else is touched — a saved account session (if
    // one exists) and all local data stay exactly as they are; only the
    // device-only detour is undone. (Owner request, 2026-12-06.)
    container.querySelector('#onboarding-back-to-signin')?.addEventListener('click', () => {
      AccountsClient.setMode('');
      try { window.location.hash = '#account'; } catch (e) { /* ignore */ }
      eventBus.emit('view:refresh');
    });

    const form = container.querySelector('#onboarding-church-form');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const formData = new FormData(form);
      appStore.setChurch({
        name: formData.get('name'),
        email: formData.get('email'),
        pastor: formData.get('pastor'),
        city: formData.get('city'),
        country: formData.get('country'),
        language: formData.get('language'),
        timezone: formData.get('timezone')
      });
      // First-run identity: the person setting up this device becomes
      // the workspace owner under their OWN name (never a shipped
      // default). Account sign-ups do the same via the account session.
      const operatorName = String(formData.get('operatorName') || '').trim();
      if (operatorName) {
        appStore.setCurrentUser({
          id: 'user_local_owner',
          name: operatorName,
          email: '',
          role: 'role_owner',
          title: 'Workspace Owner'
        });
      }
      appStore.setActiveView('Dashboard');
      eventBus.emit('view:refresh');
    });

  }
}


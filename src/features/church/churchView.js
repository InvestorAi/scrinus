/**
 * SCRINUS Church Profile & Multi-Campus View
 * Church administration, branding colors, campus management, and organizational settings.
 */

import { appStore } from '../../stores/appStore.js';
import { esc } from '../../core/html.js';
import { eventBus } from '../../core/eventBus.js';
import { Modal } from '../../components/modal.js';
import { ChurchLogo } from '../../core/churchLogo.js';
import { liveStore } from '../../stores/liveStore.js';

export class ChurchView {
  static render() {
    const { church } = appStore.getState();

    return `
      <section class="page church-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">ORGANIZATION WORKSPACE</span>
            <h1>Church & Campus Management</h1>
            <p class="subheading">Configure your church identity, leadership profile, multi-campus locations, and visual branding tokens.</p>
          </div>
          <div class="heading-actions">
            <button class="primary-button" id="church-btn-save">
              Save Church Profile <span>✓</span>
            </button>
          </div>
        </div>

        <div class="church-grid">
          <!-- Left Column: Church Profile Form -->
          <div class="church-form-panel panel">
            <div class="panel-header">
              <span class="eyebrow">CHURCH PROFILE</span>
              <h3>General Information</h3>
            </div>

            <div class="church-form-content">
              <div class="form-grid">
                <label>Church Legal / Ministry Name
                  <input id="ch-name" value="${esc(church.name || '')}" />
                </label>
                <label>Senior Pastor / Primary Leader
                  <input id="ch-pastor" value="${esc(church.pastor || '')}" />
                </label>
              </div>

              <div class="form-grid">
                <label>Official Email
                  <input id="ch-email" type="email" value="${esc(church.email || '')}" />
                </label>
                <label>Phone Number
                  <input id="ch-phone" value="${esc(church.phone || '')}" />
                </label>
              </div>

              <div class="form-grid">
                <label>City & State
                  <input id="ch-city" value="${esc(church.city || '')}" />
                </label>
                <label>Country
                  <input id="ch-country" value="${esc(church.country || '')}" />
                </label>
              </div>

              <div class="form-grid">
                <label>Website
                  <input id="ch-website" value="${esc(church.website || '')}" />
                </label>
                <label>Default Timezone
                  <select id="ch-timezone">
                    <option selected>${esc(church.timezone || '')}</option>
                    <option>West Africa Time (WAT)</option>
                    <option>Greenwich Mean Time (GMT)</option>
                    <option>Eastern Time (ET)</option>
                    <option>Central Time (CT)</option>
                  </select>
                </label>
              </div>

              <div class="form-grid">
                <label>Primary Language
                  <select id="ch-language">
                    <option selected>${esc(church.language || '')}</option>
                    <option>English</option>
                    <option>French</option>
                    <option>Portuguese</option>
                    <option>Spanish</option>
                  </select>
                </label>
                <label>Default Bible Translation
                  <select id="ch-translation">
                    <option selected>${esc(church.bibleTranslation || '')}</option>
                    <option>World English Bible (WEB)</option>
                    <option>King James Version (KJV)</option>
                  </select>
                </label>
              </div>
            </div>
          </div>

          <!-- Right Column: Multi-Campus & Branding Tokens -->
          <div class="church-sidebar-panel">
            <!-- Campuses Panel -->
            <div class="panel campuses-panel">
              <div class="panel-header">
                <div>
                  <span class="eyebrow">MULTI-CAMPUS SITES</span>
                  <h3>Campuses (${church.campuses.length})</h3>
                </div>
                <button class="primary-button small" id="ch-btn-add-campus"><span>＋</span> Add Campus</button>
              </div>

              <div class="campuses-list" id="campuses-list">
                ${church.campuses
                  .map(
                    (c, idx) => `
                  <div class="campus-card">
                    <div class="campus-icon">🏛</div>
                    <div class="campus-info">
                      <strong>${esc(c.name || '')}</strong>
                      <small>${esc(c.address || '')}</small>
                    </div>
                    ${idx === 0 ? '<span class="status-pill online">Primary</span>' : ''}
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>

            <!-- Branding Tokens -->
            <div class="panel branding-panel">
              <div class="panel-header">
                <span class="eyebrow">VISUAL IDENTITY</span>
                <h3>Brand Colors</h3>
              </div>
              <div class="branding-swatches">
                <label>Primary Accent
                  <div class="color-picker-row">
                    <input type="color" id="brand-color-primary" value="${esc(church.branding.primaryColor || '#000000')}" />
                    <span>${esc(church.branding.primaryColor || '')}</span>
                  </div>
                </label>
                <label>Broadcast Dark Base
                  <div class="color-picker-row">
                    <input type="color" id="brand-color-sec" value="${esc(church.branding.secondaryColor || '#000000')}" />
                    <span>${esc(church.branding.secondaryColor || '')}</span>
                  </div>
                </label>
                <label>Screen Watermark / Lower Third Prefix
                  <input id="brand-watermark" value="${esc(church.branding.watermark || '')}" />
                </label>
              </div>

              <!-- Church Logo: the artwork the Studio's ◆ Logo switch
                   puts in the corner of the live screen. Applied the
                   moment it is picked (like the campus list), not
                   held for the profile Save button. -->
              <div class="brand-logo-block">
                <span class="eyebrow">CHURCH LOGO</span>
                <div class="brand-logo-preview">
                  ${church.branding.logoDataUrl
                    ? `<img src="${esc(church.branding.logoDataUrl)}" alt="Church logo" />`
                    : '<span class="brand-logo-empty">No logo set yet</span>'}
                </div>
                <p class="brand-logo-hint">Shown on the live screen while the Studio's ◆ Logo switch is on. A PNG with a transparent background works best.</p>
                <div class="brand-logo-actions">
                  <label class="secondary-button small brand-logo-upload">
                    ${church.branding.logoDataUrl ? 'Replace Logo' : 'Upload Logo'}
                    <input type="file" id="brand-logo-file" accept="image/png,image/jpeg,image/svg+xml" hidden />
                  </label>
                  ${church.branding.logoDataUrl ? '<button class="secondary-button small" id="brand-logo-remove">Remove</button>' : ''}
                </div>
                ${church.branding.logoDataUrl ? `
                <div class="brand-logo-place">
                  <span class="eyebrow">LOGO POSITION &amp; SIZE</span>
                  <div class="brand-logo-stage" id="brand-logo-stage" title="Drag the logo to place it freely">
                    <img id="brand-logo-stage-img" src="${esc(church.branding.logoDataUrl)}" alt="" style="${ChurchLogo.domCssText()}" />
                  </div>
                  <p class="brand-logo-hint">Drag the logo on the preview to place it anywhere, or pick a corner.</p>
                  <div class="brand-logo-controls">
                    <label>Position
                      <select id="brand-logo-pos">
                        ${['top-right', 'top-left', 'bottom-right', 'bottom-left', 'free'].map(p => `<option value="${p}" ${ChurchLogo.settings().pos === p ? 'selected' : ''}>${{ 'top-right': 'Top Right', 'top-left': 'Top Left', 'bottom-right': 'Bottom Right', 'bottom-left': 'Bottom Left', 'free': 'Free (drag / X-Y)' }[p]}</option>`).join('')}
                      </select>
                    </label>
                    <label>Size — <span id="brand-logo-size-val">${ChurchLogo.settings().size}%</span>
                      <input type="range" id="brand-logo-size" min="40" max="250" step="5" value="${ChurchLogo.settings().size}" />
                    </label>
                    <label>Edge Padding — <span id="brand-logo-pad-val">${ChurchLogo.settings().pad}%</span>
                      <input type="range" id="brand-logo-pad" min="0" max="15" step="0.5" value="${ChurchLogo.settings().pad}" />
                    </label>
                    <label>Free X %
                      <input type="number" id="brand-logo-x" min="0" max="100" step="1" value="${ChurchLogo.settings().x}" />
                    </label>
                    <label>Free Y %
                      <input type="number" id="brand-logo-y" min="0" max="100" step="1" value="${ChurchLogo.settings().y}" />
                    </label>
                  </div>
                </div>` : ''}
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  static attachEvents(container) {
    container.querySelector('#church-btn-save')?.addEventListener('click', () => {
      const name = container.querySelector('#ch-name').value;
      const pastor = container.querySelector('#ch-pastor').value;
      const email = container.querySelector('#ch-email').value;
      const phone = container.querySelector('#ch-phone').value;
      const city = container.querySelector('#ch-city').value;
      const country = container.querySelector('#ch-country').value;
      const website = container.querySelector('#ch-website').value;
      const timezone = container.querySelector('#ch-timezone').value;
      const language = container.querySelector('#ch-language').value;
      const bibleTranslation = container.querySelector('#ch-translation').value;
      const primaryColor = container.querySelector('#brand-color-primary').value;
      const secondaryColor = container.querySelector('#brand-color-sec').value;
      const watermark = container.querySelector('#brand-watermark').value;

      appStore.setChurch({
        name,
        pastor,
        email,
        phone,
        city,
        country,
        website,
        timezone,
        language,
        bibleTranslation,
        branding: {
          // Merge over the existing branding: font and showWatermark live
          // here too (edited in Settings) and were silently deleted by
          // every Church Profile save (audit 2026-12-04).
          ...(appStore.getState().church.branding || {}),
          primaryColor,
          secondaryColor,
          watermark
        }
      });
    });

    // Church logo upload / remove: applies immediately (the campus
    // list pattern), merging over the current branding so the other
    // tokens edited in this form are never disturbed.
    container.querySelector('#brand-logo-file')?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const result = await ChurchLogo.processFile(file);
      if (result.error) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'Logo Not Saved', message: result.error });
        return;
      }
      const current = appStore.getState().church;
      appStore.setChurch({ branding: { ...(current.branding || {}), logoDataUrl: result.dataUrl } });
      eventBus.emit('view:refresh');
    });

    container.querySelector('#brand-logo-remove')?.addEventListener('click', () => {
      const current = appStore.getState().church;
      appStore.setChurch({ branding: { ...(current.branding || {}), logoDataUrl: '' } });
      eventBus.emit('view:refresh');
    });

    // Logo placement controls (position / size / padding / free
    // X-Y + drag on the position preview): apply immediately like
    // the upload, merging over the current branding; the preview
    // image is repositioned in place — no full view refresh, so a
    // slider or drag never loses its grip mid-gesture.
    {
      const saveLogoSettings = (patch) => {
        const current = appStore.getState().church;
        appStore.setChurch({ branding: { ...(current.branding || {}), ...patch } });
        // The placement rides the LIVE_STATE payload — rebroadcast
        // so open output windows move the bug immediately.
        try { liveStore.notify(); } catch (e) { /* outputs refresh on the next live change */ }
      };
      const stage = container.querySelector('#brand-logo-stage');
      const stageImg = container.querySelector('#brand-logo-stage-img');
      const posSelect = container.querySelector('#brand-logo-pos');
      const applyStagePreview = () => { if (stageImg) stageImg.style.cssText = ChurchLogo.domCssText(); };

      posSelect?.addEventListener('change', () => {
        saveLogoSettings({ logoPos: posSelect.value });
        applyStagePreview();
      });

      const sizeInput = container.querySelector('#brand-logo-size');
      sizeInput?.addEventListener('input', () => {
        saveLogoSettings({ logoSize: Number(sizeInput.value) });
        const val = container.querySelector('#brand-logo-size-val');
        if (val) val.textContent = `${sizeInput.value}%`;
        applyStagePreview();
      });

      const padInput = container.querySelector('#brand-logo-pad');
      padInput?.addEventListener('input', () => {
        saveLogoSettings({ logoPad: Number(padInput.value) });
        const val = container.querySelector('#brand-logo-pad-val');
        if (val) val.textContent = `${padInput.value}%`;
        applyStagePreview();
      });

      const xInput = container.querySelector('#brand-logo-x');
      const yInput = container.querySelector('#brand-logo-y');
      const applyXY = () => {
        saveLogoSettings({
          logoPos: 'free',
          logoX: Math.min(100, Math.max(0, Number(xInput?.value) || 0)),
          logoY: Math.min(100, Math.max(0, Number(yInput?.value) || 0))
        });
        if (posSelect) posSelect.value = 'free';
        applyStagePreview();
      };
      xInput?.addEventListener('change', applyXY);
      yInput?.addEventListener('change', applyXY);

      if (stage && stageImg) {
        let dragging = false;
        const moveTo = (clientX, clientY) => {
          const rect = stage.getBoundingClientRect();
          if (!rect.width || !rect.height) return null;
          const px = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
          const py = Math.min(100, Math.max(0, ((clientY - rect.top) / rect.height) * 100));
          stageImg.style.left = `${px}%`;
          stageImg.style.top = `${py}%`;
          stageImg.style.right = 'auto';
          stageImg.style.bottom = 'auto';
          stageImg.style.transform = 'translate(-50%,-50%)';
          return { x: Math.round(px), y: Math.round(py) };
        };
        stage.addEventListener('pointerdown', (e) => {
          dragging = true;
          try { stage.setPointerCapture(e.pointerId); } catch (err) {}
          moveTo(e.clientX, e.clientY);
          e.preventDefault();
        });
        stage.addEventListener('pointermove', (e) => {
          if (dragging) moveTo(e.clientX, e.clientY);
        });
        stage.addEventListener('pointerup', (e) => {
          if (!dragging) return;
          dragging = false;
          const point = moveTo(e.clientX, e.clientY);
          if (point) {
            saveLogoSettings({ logoPos: 'free', logoX: point.x, logoY: point.y });
            if (posSelect) posSelect.value = 'free';
            if (xInput) xInput.value = point.x;
            if (yInput) yInput.value = point.y;
            applyStagePreview();
          }
        });
      }
    }

    container.querySelector('#ch-btn-add-campus')?.addEventListener('click', () => {
      Modal.open({
        title: 'Add New Campus',
        content: `
          <div class="form-grid">
            <label>Campus Name
              <input id="modal-campus-name" placeholder="e.g. North Campus / Satellite" required />
            </label>
            <label>Location / Address
              <input id="modal-campus-addr" placeholder="City or Street Address" required />
            </label>
          </div>
        `,
        confirmText: 'Add Campus',
        onConfirm: () => {
          const cName = document.getElementById('modal-campus-name')?.value?.trim();
          const cAddr = document.getElementById('modal-campus-addr')?.value?.trim();
          if (!cName) return;

          const current = appStore.getState().church;
          const updated = [...current.campuses, { id: 'campus_' + Date.now(), name: cName, address: cAddr || 'Satellite' }];
          appStore.setChurch({ campuses: updated });
          eventBus.emit('view:refresh');
        }
      });
    });
  }
}


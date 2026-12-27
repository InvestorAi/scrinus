/**
 * SCRINUS System Settings View
 * Operational control room and ministry preferences. Account, access and
 * data tooling lives in the owner/admin-only Admin area; platform service
 * configuration is managed centrally by the platform owner.
 */

import { appStore } from '../../stores/appStore.js';
import { esc } from '../../core/html.js';
import { liveStore } from '../../stores/liveStore.js';
import { aiStore } from '../../stores/aiStore.js';
import { presentationStore } from '../../stores/presentationStore.js';
import { eventBus } from '../../core/eventBus.js';

export class SettingsView {
  static render() {
    const { church, currentUser, offlineMode, settings } = appStore.getState();
    const { autopilotMode, autoApproveThreshold, reviewThreshold } = aiStore.getState();

    return `
      <section class="page settings-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">CONTROL ROOM CONFIGURATION</span>
            <h1>Settings & Preferences</h1>
            <p class="subheading">Fine-tune presentation resolutions, display routing, AI thresholds, audio levels, and offline backup storage.</p>
          </div>
          <div class="heading-actions">
            <button class="primary-button" id="settings-btn-save">
              Save Settings <span>✓</span>
            </button>
          </div>
        </div>

        <div class="settings-layout-grid">
          <!-- Navigation Sidebar -->
          <div class="settings-category-nav panel">
            <button class="settings-nav-btn active" data-tab="general">⚙ General</button>
            <button class="settings-nav-btn" data-tab="appearance">🎨 Appearance & Themes</button>
            <button class="settings-nav-btn" data-tab="branding">✦ Branding & Styles</button>
            <button class="settings-nav-btn" data-tab="bible">📖 Bible & Scriptures</button>
            <button class="settings-nav-btn" data-tab="presentation">🖥 Presentation & Aspect</button>
            <button class="settings-nav-btn" data-tab="outputs">📡 Display Outputs</button>
            <button class="settings-nav-btn" data-tab="audio">🎙 Audio & Input</button>
            <button class="settings-nav-btn" data-tab="ai">✳ AI & Scripture Detector</button>
            <button class="settings-nav-btn" data-tab="streaming">🔴 Streaming & Recording</button>
            <button class="settings-nav-btn" data-tab="keyboard">⌨ Keyboard Shortcuts</button>
          </div>

          <!-- Main Configuration Content Area -->
          <div class="settings-content-area panel">

            <!-- 1. GENERAL PANE -->
            <div class="settings-pane active" id="pane-general">
              <span class="eyebrow">GENERAL PREFERENCES</span>
              <h3>Church Workspace Identity</h3>
              <p>Primary ministry identification used across projections, reports, live broadcasts, and media exports.</p>

              <div class="settings-form-grid">
                <label>Church Name
                  <input id="set-church-name" value="${esc(church.name || '')}" placeholder="e.g. Grace Community Church" />
                </label>
                <label>Senior Pastor / Overseer
                  <input id="set-pastor-name" value="${esc(church.pastor || '')}" placeholder="Senior Pastor / Overseer" />
                </label>
                <label>Ministry Email Address
                  <input id="set-church-email" type="email" value="${esc(church.email || '')}" placeholder="media@yourchurch.org" />
                </label>
                <label>Church Phone Number
                  <input id="set-church-phone" value="${esc(church.phone || '')}" placeholder="Church phone number" />
                </label>
                <label>City & Country
                  <input id="set-church-city" value="${esc(church.city || '')}, ${esc(church.country || '')}" placeholder="Lagos, Nigeria" />
                </label>
                <label>System Timezone
                  <select id="set-timezone">
                    <option ${church.timezone?.includes('WAT') ? 'selected' : ''}>West Africa Time (WAT) - UTC+1</option>
                    <option ${church.timezone?.includes('GMT') ? 'selected' : ''}>Greenwich Mean Time (GMT) - UTC+0</option>
                    <option ${church.timezone?.includes('Eastern') ? 'selected' : ''}>Eastern Time (ET) - UTC-5</option>
                    <option ${church.timezone?.includes('Central') ? 'selected' : ''}>Central Time (CT) - UTC-6</option>
                    <option ${church.timezone?.includes('Pacific') ? 'selected' : ''}>Pacific Time (PT) - UTC-8</option>
                  </select>
                </label>
              </div>

              <div class="setting-toggle-row">
                <div>
                  <strong>Offline-First Production Engine</strong>
                  <small>Presentation, the offline Bible, lyrics, and media operate 100% offline without internet dependency.</small>
                </div>
                <button class="toggle-switch ${offlineMode ? 'on' : ''}" id="set-toggle-offline" title="Toggle Offline Production Mode">
                  <i></i>
                </button>
              </div>
            </div>

            <!-- 2. APPEARANCE PANE -->
            <div class="settings-pane" id="pane-appearance" style="display:none;">
              <span class="eyebrow">DISPLAY THEME & INTERFACE</span>
              <h3>Control Room Visuals</h3>
              <p>Customize the operator console aesthetic for low-light control rooms or high-contrast rehearsal stages.</p>

              <div class="settings-form-grid">
                <label>Console Theme
                  <select id="set-theme-mode">
                    <option value="slate" ${settings.consoleTheme === 'slate' ? 'selected' : ''}>Slate Pro (Standard Control Room)</option>
                    <option value="obsidian" ${settings.consoleTheme === 'obsidian' ? 'selected' : ''}>Obsidian (Ultra Low Light)</option>
                    <option value="contrast" ${settings.consoleTheme === 'contrast' ? 'selected' : ''}>High Contrast (Bright Rooms)</option>
                  </select>
                </label>
                <label>Operator UI Density
                  <select id="set-ui-density">
                    <option value="comfortable" ${settings.consoleDensity === 'comfortable' ? 'selected' : ''}>Comfortable (Recommended for 1080p & 4K Displays)</option>
                    <option value="compact" ${settings.consoleDensity === 'compact' ? 'selected' : ''}>Compact (High-Density Multi-Monitor Rigs)</option>
                  </select>
                </label>
                <label>Accent Glow Intensity
                  <select id="set-glow-level">
                    <option value="standard" ${settings.glowLevel === 'standard' ? 'selected' : ''}>Standard</option>
                    <option value="subtle" ${settings.glowLevel === 'subtle' ? 'selected' : ''}>Subtle / Minimal Distraction</option>
                    <option value="high" ${settings.glowLevel === 'high' ? 'selected' : ''}>High (Stage View)</option>
                  </select>
                </label>
                <label>Glass Frosting Effect (Blur)
                  <select id="set-glass-blur">
                    <option value="full" ${settings.glassBlur === 'full' ? 'selected' : ''}>Full (24px Gaussian Blur)</option>
                    <option value="performance" ${settings.glassBlur === 'performance' ? 'selected' : ''}>Performance Mode (Low Blur / Lower GPU Load)</option>
                  </select>
                </label>
              </div>

            </div>

            <!-- 3. BRANDING PANE -->
            <div class="settings-pane" id="pane-branding" style="display:none;">
              <span class="eyebrow">VISUAL IDENTITY</span>
              <h3>Church Branding & Stage Aesthetics</h3>
              <p>Set custom colors, typography, and projection watermarks applied across slide templates and lower-thirds.</p>

              <div class="settings-form-grid">
                <label>Projection Watermark / Bug Text
                  <input id="set-brand-watermark" value="${esc(church.branding?.watermark || '')}" placeholder="e.g. Your Church Name" />
                </label>
                <label>Default Projection Font
                  <select id="set-brand-font">
                    <option value="Manrope" ${church.branding?.font === 'Manrope' ? 'selected' : ''}>Manrope (Clean Modern Sans)</option>
                    <option value="Inter" ${church.branding?.font === 'Inter' ? 'selected' : ''}>Inter (High Legibility)</option>
                    <option value="Montserrat" ${church.branding?.font === 'Montserrat' ? 'selected' : ''}>Montserrat (Bold Architectural)</option>
                    <option value="Outfit" ${church.branding?.font === 'Outfit' ? 'selected' : ''}>Outfit (Contemporary Rounded)</option>
                    <option value="Playfair Display" ${church.branding?.font === 'Playfair Display' ? 'selected' : ''}>Playfair Display (Traditional Serif)</option>
                  </select>
                </label>
                <label>Primary Brand Hue
                  <input type="color" id="set-brand-primary" value="${esc(church.branding?.primaryColor || '#8b5cf6')}" style="height: 42px; cursor: pointer;" />
                </label>
                <label>Secondary Accent Hue
                  <input type="color" id="set-brand-secondary" value="${esc(church.branding?.secondaryColor || '#6366f1')}" style="height: 42px; cursor: pointer;" />
                </label>
              </div>

              <div class="setting-toggle-row">
                <div>
                  <strong>Show Watermark on Output Projections</strong>
                  <small>Renders a subtle, non-intrusive church watermark in the lower corner of live screen feeds.</small>
                </div>
                <button class="toggle-switch ${church.branding?.showWatermark === false ? '' : 'on'}" id="set-toggle-watermark"><i></i></button>
              </div>
            </div>

            <!-- 4. BIBLE PANE -->
            <div class="settings-pane" id="pane-bible" style="display:none;">
              <span class="eyebrow">SCRIPTURE ENGINE</span>
              <h3>Bible Databases & Formatting</h3>
              <p>Configure offline Bible translations, verse font sizing, and automated Scripture layout rules.</p>

              <div class="settings-form-grid">
                <label>Default Church Translation
                  <select id="set-bible-translation">
                    <option value="WEB" ${!church.bibleTranslation || church.bibleTranslation.includes('WEB') ? 'selected' : ''}>World English Bible (WEB) · Modern Offline</option>
                    <option value="KJV" ${church.bibleTranslation && church.bibleTranslation.includes('KJV') ? 'selected' : ''}>King James Version (KJV) · Classic Authorized</option>
                  </select>
                </label>
                <label>Scripture Slide Layout Mode
                  <select id="set-bible-layout">
                    <option value="hero" ${settings.bibleLayout === 'hero' ? 'selected' : ''}>Full-Screen Verse Stage (Centred, Designed Theme)</option>
                    <option value="lower-third" ${settings.bibleLayout === 'lower-third' ? 'selected' : ''}>Lower-Third Verse Stage (Bottom Band over Video)</option>
                  </select>
                </label>
                <label>Reference Tag Position
                  <select id="set-bible-ref-pos">
                    <option value="top-right" ${settings.bibleRefPos === 'top-right' ? 'selected' : ''}>Reference Plate Above the Verse</option>
                    <option value="bottom" ${settings.bibleRefPos === 'bottom' ? 'selected' : ''}>Reference Plate Below the Verse</option>
                  </select>
                </label>
              </div>

            </div>

            <!-- 5. PRESENTATION PANE -->
            <div class="settings-pane" id="pane-presentation" style="display:none;">
              <span class="eyebrow">SLIDE ENGINE</span>
              <h3>Presentation Geometry & Transitions</h3>
              <p>Control aspect ratios for modern LED stage walls, projectors, and vertical social display outputs.</p>

              <div class="settings-form-grid">
                <label>Master Screen Aspect Ratio
                  <select id="set-pres-aspect">
                    <option value="16:9" ${presentationStore.aspectRatio === '16:9' ? 'selected' : ''}>16:9 Widescreen (1920×1080 / 4K UHD) · Recommended</option>
                    <option value="4:3" ${presentationStore.aspectRatio === '4:3' ? 'selected' : ''}>4:3 Legacy Projector (1024×768)</option>
                    <option value="9:16" ${presentationStore.aspectRatio === '9:16' ? 'selected' : ''}>9:16 Vertical Mobile & Social Feed (1080×1920)</option>
                    <option value="21:9" ${presentationStore.aspectRatio === '21:9' ? 'selected' : ''}>21:9 Ultra-Wide Stage Panoramic LED Wall</option>
                  </select>
                </label>
                <label>Default Transition Style
                  <select id="set-pres-transition">
                    <option value="fade" ${settings.transitionStyle === 'fade' ? 'selected' : ''}>Smooth Cross-Fade (Cinematic)</option>
                    <option value="cut" ${settings.transitionStyle === 'cut' ? 'selected' : ''}>Instant Cut (0ms Direct Switch)</option>
                    <option value="merge" ${settings.transitionStyle === 'merge' ? 'selected' : ''}>Smart Merge Motion</option>
                    <option value="wipe" ${settings.transitionStyle === 'wipe' ? 'selected' : ''}>Broadcast Wipe</option>
                    <option value="fly" ${settings.transitionStyle === 'fly' ? 'selected' : ''}>Zoom Fly Motion</option>
                  </select>
                </label>
                <label>Default Transition Speed
                  <select id="set-pres-speed">
                    <option value="300" ${settings.transitionSpeed === '300' ? 'selected' : ''}>Fast (300 ms)</option>
                    <option value="500" ${settings.transitionSpeed === '500' ? 'selected' : ''}>Standard Smooth (500 ms)</option>
                    <option value="800" ${settings.transitionSpeed === '800' ? 'selected' : ''}>Gentle Worship Fade (800 ms)</option>
                    <option value="1200" ${settings.transitionSpeed === '1200' ? 'selected' : ''}>Slow Ambient Morph (1200 ms)</option>
                  </select>
                </label>
              </div>

            </div>

            <!-- 6. OUTPUTS & NDI PANE -->
            <div class="settings-pane" id="pane-outputs" style="display:none;">
              <span class="eyebrow">HARDWARE & NETWORK PROJECTION</span>
              <h3>Display Outputs</h3>
              <p>Configure dedicated graphic outputs for auditorium projectors and stage foldback displays.</p>

              <p style="color:#94a3b8; font-size:13px; line-height:1.55;">SCRINUS runs in the browser, so it cannot detect which physical displays are plugged in — display routing lives in the Outputs view, where you launch the real stage and auditorium windows. Use the calibration patterns below to check any open output window.</p>
              <div style="margin-bottom: 14px;">
                <button class="secondary-button small" id="settings-btn-open-outputs" type="button">Open Outputs View →</button>
              </div>
              </div>

              <div style="margin-top: 18px;">
                <h4 style="color: #ffffff; font-size: 14px; margin-bottom: 10px;">Calibration Test Patterns</h4>
                <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                  <button class="secondary-button small" id="btn-test-colorbars">Color Bars (SMPTE)</button>
                  <button class="secondary-button small" id="btn-test-grid">Grid Alignment (16:9)</button>
                  <button class="secondary-button small" id="btn-test-white">White Balance Screen</button>
                  <button class="secondary-button small" id="btn-test-black">Full Blackout</button>
                </div>
              </div>
            </div>

            <!-- 7. AUDIO PANE -->
            <div class="settings-pane" id="pane-audio" style="display:none;">
              <span class="eyebrow">SOUND & INPUT ROUTING</span>
              <h3>Audio Channels & Sound Engine</h3>
              <p>Configure hardware audio input interfaces, sample rates, noise gating, and speech detection microphones.</p>

              <div class="settings-form-grid">
                <label>AI Listening Source
                  <select id="set-audio-source">
                    <option value="microphone" ${settings.audioSource !== 'system' ? 'selected' : ''}>Microphone (the preacher's mic)</option>
                    <option value="system" ${settings.audioSource === 'system' ? 'selected' : ''}>This computer's sound (Windows app)</option>
                  </select>
                </label>
                <label>Speech Input Microphone
                  <select id="set-audio-device">
                    <option value="">Default microphone</option>
                  </select>
                </label>
              </div>
              <p style="color:#94a3b8; font-size:13px; line-height:1.55; margin-top:14px;">The microphone list is read from this device when you open this pane (the browser may ask for microphone permission to show device names). The AI listener uses the device you pick here. Live mixing levels are controlled in the Studio's audio mixer.</p>
              <p style="color:#94a3b8; font-size:13px; line-height:1.55; margin-top:10px;"><strong style="color:#cbd5e1;">This computer's sound</strong> lets the AI listener hear what this computer plays — a sermon video, a media file — from its own clean audio instead of through the microphone. It captures everything the computer plays through its default speakers, so play only the sermon on this machine while listening. Available in the Scrinus Windows app; on the web the listener falls back to the microphone and says so. It works with the Scrinus listening service — no keys or provider settings are needed here.</p>
            </div>

            <!-- 8. AI PANE -->
            <div class="settings-pane" id="pane-ai" style="display:none;">
              <span class="eyebrow">AI & CONFIDENCE THRESHOLDS</span>
              <h3>Speech Recognition & Automation</h3>
              <p>Configure sensitivity thresholds for automated scripture detection and live sermon transcription.</p>

              <div class="settings-form-grid">
                <label>Auto-Approval Confidence Threshold
                  <select id="set-ai-auto-threshold">
                    <option value="95" ${autoApproveThreshold === 95 ? 'selected' : ''}>95% Confidence (Recommended for Live)</option>
                    <option value="98" ${autoApproveThreshold === 98 ? 'selected' : ''}>98% Strict Accuracy (Zero False Positives)</option>
                    <option value="90" ${autoApproveThreshold === 90 ? 'selected' : ''}>90% Lenient (High Speed Triggering)</option>
                  </select>
                </label>
                <label>Default Autopilot Mode
                  <select id="set-ai-autopilot">
                    <option value="Assisted" ${autopilotMode === 'Assisted' ? 'selected' : ''}>Assisted (Operator 1-Click Approval)</option>
                    <option value="Automatic" ${autopilotMode === 'Automatic' ? 'selected' : ''}>Automatic (Auto-Send to Preview 95%+)</option>
                    <option value="Manual" ${autopilotMode === 'Manual' ? 'selected' : ''}>Manual (AI suggestions disabled)</option>
                  </select>
                </label>
              </div>

              <p style="color:#94a3b8; font-size:13px; line-height:1.55; margin-top:20px; padding:12px 14px; background:rgba(0,0,0,0.25); border-radius:8px;">Offline-First Graceful Fallback is always on: when offline or without an API key, SCRINUS continues using local matching and the offline Bibles. Provider keys live in Admin.</p>
            </div>

            <!-- 9. STREAMING & RECORDING PANE -->
            <div class="settings-pane" id="pane-streaming" style="display:none;">
              <span class="eyebrow">BROADCAST TRANSMISSION</span>
              <h3>Streaming-Ready Destinations & Local Recording</h3>
              <p>Prepare your YouTube, Facebook, TikTok and Twitch destinations and keys for your streaming software — Scrinus does not send the stream itself — and record locally on this device.</p>

              <div class="settings-form-grid">
                <label>Broadcast Resolution Preference
                  <select id="set-stream-res">
                    <option value="1080p60" ${settings.streamRes === '1080p60' ? 'selected' : ''}>1080p 60 fps (1920×1080) · High Quality</option>
                    <option value="1080p30" ${settings.streamRes === '1080p30' ? 'selected' : ''}>1080p 30 fps (1920×1080) · Bandwidth Saver</option>
                    <option value="720p60" ${settings.streamRes === '720p60' ? 'selected' : ''}>720p 60 fps (1280×720)</option>
                  </select>
                </label>
                <label>Local Recording Format
                  <select id="set-rec-format">
                    <option value="webm" ${settings.recFormat === 'webm' ? 'selected' : ''}>WebM (browser recorder default)</option>
                    <option value="mp4" ${settings.recFormat === 'mp4' ? 'selected' : ''}>MP4 (where the browser supports it)</option>
                  </select>
                </label>
              </div>

              <div class="setting-toggle-row">
                <div>
                  <strong>Auto-Record on Stream Start</strong>
                  <small>When the Studio stream-ready state is switched on, also start a local recording (you will be asked to pick the screen to record).</small>
                </div>
                <button class="toggle-switch ${settings.autoRecordOnStream ? 'on' : ''}" id="set-toggle-autorecord" title="Toggle Auto-Record"><i></i></button>
              </div>

            </div>

            <!-- 12. KEYBOARD SHORTCUTS TAB -->
            <div class="settings-pane" id="pane-keyboard" style="display:none;">
              <span class="eyebrow">BROADCAST CONTROLS</span>
              <h3>Keyboard Shortcuts</h3>
              <p>Master keyboard shortcuts designed for rapid zero-latency operator control during live worship services.</p>
              <div class="shortcuts-cheat-grid">
                <div class="shortcut-row"><kbd>Space</kbd><span>Advance Next Slide</span></div>
                <div class="shortcut-row"><kbd>Shift + Space</kbd><span>Return to Previous Slide</span></div>
                <div class="shortcut-row"><kbd>Enter</kbd><span>Send Current Preview to LIVE</span></div>
                <div class="shortcut-row"><kbd>B</kbd><span>Toggle Black Screen</span></div>
                <div class="shortcut-row"><kbd>C</kbd><span>Toggle Clear Screen</span></div>
                <div class="shortcut-row"><kbd>F</kbd><span>Toggle Freeze Output</span></div>
                <div class="shortcut-row"><kbd>1</kbd><span>Trigger Lower-Third Title (Overlay 1)</span></div>
                <div class="shortcut-row"><kbd>2</kbd><span>Trigger Picture-in-Picture (Overlay 2)</span></div>
                <div class="shortcut-row"><kbd>3</kbd><span>Trigger Scripture Pill (Overlay 3)</span></div>
                <div class="shortcut-row"><kbd>Ctrl + K</kbd><span>Open Global Command Palette</span></div>
                <div class="shortcut-row"><kbd>Ctrl + S</kbd><span>Save Church Workspace</span></div>
                <div class="shortcut-row"><kbd>F11</kbd><span>Toggle Fullscreen Projector</span></div>
              </div>
            </div>

          </div>
        </div>
      </section>
    `;
  }

  static attachEvents(container) {
    if (!container) return;

    // 1. Tab Navigation: Click any link to switch pane immediately
    container.querySelectorAll('.settings-nav-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const tabId = btn.dataset.tab;

        // Set active button
        container.querySelectorAll('.settings-nav-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');

        // Hide all panes
        container.querySelectorAll('.settings-pane').forEach((p) => {
          p.style.display = 'none';
        });

        // Show target pane
        const target = container.querySelector(`#pane-${tabId}`);
        if (target) {
          target.style.display = 'block';
        }
      });
    });

    // 2. Save Settings: Read all inputs and persist to appStore
    container.querySelector('#settings-btn-save')?.addEventListener('click', () => {
      const name = container.querySelector('#set-church-name')?.value?.trim();
      const pastor = container.querySelector('#set-pastor-name')?.value?.trim();
      const email = container.querySelector('#set-church-email')?.value?.trim();
      const phone = container.querySelector('#set-church-phone')?.value?.trim();
      // City & Country is one combined field ("City, Country"); it was
      // rendered but never read, so edits were silently discarded while the
      // toast said "Settings Saved" (audit 2026-12-04).
      const cityCountry = container.querySelector('#set-church-city')?.value?.trim();
      let city = null;
      let country = null;
      if (cityCountry) {
        const cut = cityCountry.lastIndexOf(',');
        if (cut >= 0) {
          city = cityCountry.slice(0, cut).trim();
          country = cityCountry.slice(cut + 1).trim();
        } else {
          city = cityCountry;
        }
      }
      const tz = container.querySelector('#set-timezone')?.value;
      const watermark = container.querySelector('#set-brand-watermark')?.value;
      const font = container.querySelector('#set-brand-font')?.value;
      const primaryColor = container.querySelector('#set-brand-primary')?.value;
      const secondaryColor = container.querySelector('#set-brand-secondary')?.value;
      const bibleTranslation = container.querySelector('#set-bible-translation')?.value;

      const current = appStore.getState().church;
      const updatedChurch = {
        ...current,
        name: name || current.name,
        pastor: pastor || current.pastor,
        email: email || current.email,
        phone: phone || current.phone,
        city: city !== null ? city : current.city,
        country: country !== null ? country : current.country,
        timezone: tz || current.timezone,
        bibleTranslation: bibleTranslation || current.bibleTranslation,
        branding: {
          ...current.branding,
          watermark: watermark || current.branding?.watermark,
          font: font || current.branding?.font,
          primaryColor: primaryColor || current.branding?.primaryColor,
          secondaryColor: secondaryColor || current.branding?.secondaryColor,
          showWatermark: container.querySelector('#set-toggle-watermark')
            ? container.querySelector('#set-toggle-watermark').classList.contains('on')
            : current.branding?.showWatermark
        }
      };

      appStore.setChurch(updatedChurch);

      // AI behaviour (live consumers in aiStore; its setters enforce RBAC)
      const autopilot = container.querySelector('#set-ai-autopilot')?.value;
      if (autopilot) aiStore.setAutopilotMode(autopilot);
      const autoThreshold = container.querySelector('#set-ai-auto-threshold')?.value;
      if (autoThreshold) aiStore.setAutoApproveThreshold(autoThreshold);

      // Presentation geometry (live consumer in presentationStore)
      const presAspect = container.querySelector('#set-pres-aspect')?.value;
      if (presAspect) presentationStore.setAspectRatio(presAspect);

      // Operator preferences (persisted in app state; applied via
      // appStore.applyConsoleSettings + the scripture/transition consumers)
      appStore.setSettings({
        consoleTheme: container.querySelector('#set-theme-mode')?.value || 'slate',
        consoleDensity: container.querySelector('#set-ui-density')?.value || 'comfortable',
        glowLevel: container.querySelector('#set-glow-level')?.value || 'standard',
        glassBlur: container.querySelector('#set-glass-blur')?.value || 'full',
        bibleLayout: container.querySelector('#set-bible-layout')?.value || 'hero',
        bibleRefPos: container.querySelector('#set-bible-ref-pos')?.value || 'top-right',
        transitionStyle: container.querySelector('#set-pres-transition')?.value || 'fade',
        transitionSpeed: container.querySelector('#set-pres-speed')?.value || '500',
        streamRes: container.querySelector('#set-stream-res')?.value || '1080p60',
        recFormat: container.querySelector('#set-rec-format')?.value || 'webm',
        audioSource: container.querySelector('#set-audio-source')?.value || 'microphone',
        audioInputDeviceId: container.querySelector('#set-audio-device')?.value || '',
        aiAutopilot: autopilot || 'Assisted',
        aiAutoThreshold: Number(autoThreshold) || 95
      });
      eventBus.emit('toast:notify', {
        type: 'success',
        title: 'Settings Saved ✓',
        message: 'All control room preferences and branding updated.'
      });
    });

    // 5. Toggle offline mode
    container.querySelector('#set-toggle-offline')?.addEventListener('click', (e) => {
      appStore.toggleOfflineMode();
      e.currentTarget.classList.toggle('on', appStore.offlineMode);
      eventBus.emit('toast:notify', {
        type: 'info',
        title: appStore.offlineMode ? 'Offline Mode Active' : 'Online Mode Enabled',
        message: appStore.offlineMode ? 'Running 100% on local storage and indexed database.' : 'Online network sync enabled.'
      });
    });

    // Auto-record preference toggle (persisted immediately)
    container.querySelector('#set-toggle-autorecord')?.addEventListener('click', (e) => {
      const next = !appStore.getState().settings?.autoRecordOnStream;
      appStore.setSettings({ autoRecordOnStream: next });
      e.currentTarget.classList.toggle('on', next);
    });

    // Open Outputs view from the Outputs pane
    container.querySelector('#settings-btn-open-outputs')?.addEventListener('click', () => {
      appStore.setActiveView('Outputs');
      eventBus.emit('view:refresh');
    });

    // The microphone picker only matters for the microphone source;
    // keep it disabled (with the reason visible in the pane copy)
    // while "This computer's sound" is the chosen source.
    const sourceSel = container.querySelector('#set-audio-source');
    const deviceSel = container.querySelector('#set-audio-device');
    const syncDeviceDisabled = () => {
      if (deviceSel) deviceSel.disabled = sourceSel?.value === 'system';
    };
    sourceSel?.addEventListener('change', syncDeviceDisabled);
    syncDeviceDisabled();

    // Populate the microphone list with REAL devices from this machine
    (async () => {
      const sel = container.querySelector('#set-audio-device');
      if (!sel || !navigator.mediaDevices?.enumerateDevices) return;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const mics = devices.filter((d) => d.kind === 'audioinput');
        const saved = appStore.getState().settings?.audioInputDeviceId || '';
        mics.forEach((d, i) => {
          const opt = document.createElement('option');
          opt.value = d.deviceId;
          opt.textContent = d.label || `Microphone ${i + 1}`;
          if (d.deviceId === saved) opt.selected = true;
          sel.appendChild(opt);
        });
      } catch (err) { /* device list unavailable — default mic still works */ }
    })();

    // 6. Generic interactive toggle switches
    container.querySelectorAll('.toggle-switch:not(#set-toggle-offline):not(#set-toggle-autorecord)').forEach((sw) => {
      sw.addEventListener('click', () => {
        sw.classList.toggle('on');
      });
    });

    // 7. Output test patterns — really flashed to any open output windows
    const pattern = (kind, label) => () => {
      const sent = liveStore.flashTestPattern(kind);
      eventBus.emit('toast:notify', {
        type: 'info',
        title: 'Test Pattern',
        message: sent ? `${label} flashed on open output windows for a moment.` : 'Could not reach the display bus in this browser.'
      });
    };
    container.querySelector('#btn-test-colorbars')?.addEventListener('click', pattern('colorbars', 'SMPTE Color Bars'));
    container.querySelector('#btn-test-grid')?.addEventListener('click', pattern('grid', '16:9 Grid Alignment'));
    container.querySelector('#btn-test-white')?.addEventListener('click', pattern('white', 'White Balance'));
    container.querySelector('#btn-test-black')?.addEventListener('click', pattern('black', 'Full Black'));
  }
}



/**
 * SCRINUS Service Planner View
 * Drag-ready service timeline, moment structuring, template loading, and rehearsal execution.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { eventBus } from '../../core/eventBus.js';
import { Modal } from '../../components/modal.js';
import { liveStore } from '../../stores/liveStore.js';
import { esc } from '../../core/html.js';

// The templates the picker offers. Loading one writes these moments into
// the service timeline (SERVICE_ITEMS) for real — the picker used to list
// them and do nothing (audit §4.7, 2026-12-04).
const SERVICE_TEMPLATES = {
  sunday: [
    { title: 'Pre-Service Countdown', time: '09:45', type: 'Countdown', duration: '15m', notes: '' },
    { title: 'Opening Prayer', time: '10:00', type: 'Service moment', duration: '5m', notes: '' },
    { title: 'Praise & Worship', time: '10:05', type: 'Songs', duration: '25m', notes: '' },
    { title: 'Welcome & Announcements', time: '10:30', type: 'Presentation', duration: '10m', notes: '' },
    { title: 'Intercessory Prayer', time: '10:40', type: 'Service moment', duration: '10m', notes: '' },
    { title: 'Sermon', time: '10:50', type: 'Presentation', duration: '40m', notes: '' },
    { title: 'Altar Call', time: '11:30', type: 'Service moment', duration: '10m', notes: '' },
    { title: 'Closing & Benediction', time: '11:40', type: 'Service moment', duration: '5m', notes: '' }
  ],
  wednesday: [
    { title: 'Opening Praise', time: '18:00', type: 'Songs', duration: '15m', notes: '' },
    { title: 'In-depth Scripture Study', time: '18:15', type: 'Presentation', duration: '45m', notes: '' },
    { title: 'Q&A', time: '19:00', type: 'Service moment', duration: '15m', notes: '' },
    { title: 'Offering', time: '19:15', type: 'Service moment', duration: '10m', notes: '' },
    { title: 'Benediction', time: '19:25', type: 'Service moment', duration: '5m', notes: '' }
  ],
  youth: [
    { title: 'High-energy Praise', time: '16:00', type: 'Songs', duration: '20m', notes: '' },
    { title: 'Icebreaker', time: '16:20', type: 'Media', duration: '10m', notes: '' },
    { title: 'Relevant Teaching', time: '16:30', type: 'Presentation', duration: '30m', notes: '' },
    { title: 'Group Prayer', time: '17:00', type: 'Service moment', duration: '15m', notes: '' }
  ]
};

export class ServiceView {
  // Rehearsal mode: while ON, every "Live" action in this view stages to
  // Preview instead — the auditorium output is never touched.
  static rehearsalMode = false;
  static serviceRunning = false;

  static render() {
    return `
      <section class="page service-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">SERVICE TIMELINE · SUNDAY MAIN AUDITORIUM</span>
            <h1>Service Planner</h1>
            <p class="subheading">Structure every moment from pre-service countdown to final benediction. Connect presentations, scriptures, and worship sets.</p>
          </div>
          <div class="heading-actions">
            <button class="secondary-button" id="svc-btn-templates">
              <span>📋</span> Service Templates
            </button>
            <button class="secondary-button" id="svc-btn-rehearse" aria-pressed="false">
              <span>◉</span> Rehearsal Mode
            </button>
            <button class="primary-button" id="svc-btn-start">
              Start Service <span>▶</span>
            </button>
            <span class="rehearsal-pill" id="svc-rehearsal-pill" hidden>REHEARSAL — Live buttons stage to Preview only</span>
          </div>
        </div>

        <!-- Service Info Summary Strip -->
        <div class="service-meta-strip panel">
          <div class="service-meta-item">
            <span class="meta-label">TARGET DURATION</span>
            <strong>2h 15m (135 mins)</strong>
          </div>
          <div class="service-meta-item">
            <span class="meta-label">SERVICE MOMENTS</span>
            <strong id="svc-item-count">0 Items</strong>
          </div>
          <div class="service-meta-item">
            <span class="meta-label">LEAD PREACHER</span>
            <strong>Senior Pastor</strong>
          </div>
          <div class="service-meta-item">
            <span class="meta-label">WORSHIP LEADER</span>
            <strong>Worship Team</strong>
          </div>
          <div class="service-meta-item" style="margin-left:auto;">
            <span class="offline-label"><i></i> Saved in Local DB</span>
          </div>
        </div>

        <!-- Timeline Items List -->
        <div class="timeline-container panel">
          <div class="timeline-header">
            <h3>Order of Service</h3>
            <button class="primary-button small" id="svc-btn-add-item"><span>＋</span> Add Moment</button>
          </div>

          <div class="service-timeline-list" id="service-timeline-list">
            <div class="loading-state">Loading timeline...</div>
          </div>
        </div>
      </section>
    `;
  }

  static async attachEvents(container) {
    const list = container.querySelector('#service-timeline-list');
    const countEl = container.querySelector('#svc-item-count');

    let items = await db.getAll(TABLE_NAMES.SERVICE_ITEMS);
    // Honour the persisted display order (rows saved before ordering
    // existed have no `order` and keep their stored sequence).
    items = items
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => ((a.item.order ?? a.idx) - (b.item.order ?? b.idx)) || (a.idx - b.idx))
      .map(({ item }) => item);

    const renderTimeline = () => {
      countEl.textContent = `${items.length} Items`;
      if (items.length === 0) {
        list.innerHTML = '<div class="empty-state-notice">Timeline is empty. Add a service moment or load a template.</div>';
        return;
      }

      list.innerHTML = items
        .map(
          (item, idx) => `
        <div class="service-timeline-row" data-idx="${idx}">
          <div class="timeline-time-col">
            <strong>${esc(item.time)}</strong>
            <small>${esc(item.duration || '10m')}</small>
          </div>
          <div class="timeline-dot-col">
            <div class="timeline-circle ${idx === 0 ? 'first' : ''}"></div>
            <div class="timeline-line"></div>
          </div>
          <div class="timeline-card-col panel">
            <div class="timeline-card-type-icon ${esc(String(item.type || '').toLowerCase())}">
              ${item.type === 'Songs' ? '♫' : item.type === 'Media' ? '▣' : item.type === 'Presentation' ? '◫' : item.type === 'Countdown' ? '⏱' : '◌'}
            </div>
            <div class="timeline-card-info">
              <strong>${esc(item.title)}</strong>
              <div class="timeline-tags">
                <span class="type-pill">${esc(item.type)}</span>
                ${item.notes ? `<span class="notes-preview">📝 ${esc(item.notes)}</span>` : ''}
              </div>
            </div>
            <div class="timeline-card-actions">
              <button class="secondary-button small row-btn-preview" data-idx="${idx}">Preview</button>
              <button class="primary-button small row-btn-live" data-idx="${idx}">Live</button>
              <div class="row-ordering-btns">
                <button class="icon-button row-btn-up" data-idx="${idx}" title="Move Up" ${idx === 0 ? 'disabled' : ''}>▲</button>
                <button class="icon-button row-btn-down" data-idx="${idx}" title="Move Down" ${idx === items.length - 1 ? 'disabled' : ''}>▼</button>
              </div>
              <button class="icon-button row-btn-delete" data-idx="${idx}" title="Delete moment">✕</button>
            </div>
          </div>
        </div>
      `
        )
        .join('');

      list.querySelectorAll('.row-btn-preview').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = items[parseInt(btn.dataset.idx, 10)];
          if (item) {
            liveStore.setPreview({
              type: 'service_moment',
              title: item.title,
              subtitle: `${item.type} · ${item.time}`,
              text: `${item.title}\n${item.notes || ''}`,
              speakerNotes: item.notes || ''
            }, 'Service Planner');
          }
        });
      });

      list.querySelectorAll('.row-btn-live').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = items[parseInt(btn.dataset.idx, 10)];
          if (!item) return;
          const payload = {
            type: 'service_moment',
            title: item.title,
            subtitle: `${item.type} · ${item.time}`,
            text: `${item.title}\n${item.notes || ''}`,
            speakerNotes: item.notes || ''
          };
          if (ServiceView.rehearsalMode) {
            // Rehearsal: rehearse the cut on Preview — the live output
            // is deliberately NOT touched.
            liveStore.setPreview(payload, 'Service Planner (Rehearsal)');
            eventBus.emit('toast:notify', {
              type: 'info',
              title: 'Rehearsal Mode',
              message: `"${item.title}" staged to Preview only — nothing went live.`
            });
            return;
          }
          liveStore.goLive(payload, 'Service Planner');
        });
      });

      list.querySelectorAll('.row-btn-up').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = parseInt(btn.dataset.idx, 10);
          if (idx > 0) {
            const [moved] = items.splice(idx, 1);
            items.splice(idx - 1, 0, moved);
            await persistOrder();
            renderTimeline();
          }
        });
      });

      list.querySelectorAll('.row-btn-down').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = parseInt(btn.dataset.idx, 10);
          if (idx < items.length - 1) {
            const [moved] = items.splice(idx, 1);
            items.splice(idx + 1, 0, moved);
            await persistOrder();
            renderTimeline();
          }
        });
      });

      list.querySelectorAll('.row-btn-delete').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = parseInt(btn.dataset.idx, 10);
          const target = items[idx];
          if (target) {
            await db.delete(TABLE_NAMES.SERVICE_ITEMS, target.id);
            items.splice(idx, 1);
            renderTimeline();
          }
        });
      });
    };

    const persistOrder = async () => {
      // Stamp the display order onto each row before saving: the rows were
      // previously rewritten unchanged, so up/down reordering silently
      // reverted on the next load (audit 2026-12-04).
      items.forEach((item, idx) => { item.order = idx; });
      for (const item of items) {
        await db.set(TABLE_NAMES.SERVICE_ITEMS, item);
      }
    };

    container.querySelector('#svc-btn-add-item')?.addEventListener('click', () => {
      Modal.open({
        title: 'Add Service Moment',
        content: `
          <div class="service-moment-form">
            <div class="form-grid">
              <label>Moment Title
                <input id="modal-item-title" placeholder="e.g. Communion & Altar Call" required />
              </label>
              <label>Scheduled Start Time
                <input id="modal-item-time" placeholder="10:30" />
              </label>
            </div>
            <div class="form-grid">
              <label>Category Type
                <select id="modal-item-type">
                  <option>Songs</option>
                  <option>Presentation</option>
                  <option>Media</option>
                  <option>Countdown</option>
                  <option>Service moment</option>
                  <option>Production</option>
                </select>
              </label>
              <label>Estimated Duration
                <input id="modal-item-dur" placeholder="15m" />
              </label>
            </div>
            <label>Director & Preacher Notes
              <textarea id="modal-item-notes" rows="3" placeholder="Lower third instructions, media triggers, or pastor notes..." style="width:100%; border:1px solid #d1d9d7; border-radius:4px; padding:10px; font-family:inherit;"></textarea>
            </label>
          </div>
        `,
        confirmText: 'Add to Timeline',
        onConfirm: async () => {
          const title = document.getElementById('modal-item-title')?.value?.trim();
          const time = document.getElementById('modal-item-time')?.value?.trim() || '10:00';
          const type = document.getElementById('modal-item-type')?.value || 'Service moment';
          const duration = document.getElementById('modal-item-dur')?.value?.trim() || '10m';
          const notes = document.getElementById('modal-item-notes')?.value?.trim() || '';

          if (!title) {
            eventBus.emit('toast:notify', { type: 'warning', title: 'Title Required', message: 'Please provide a title for the service moment.' });
            return;
          }

          const newItem = {
            id: 'item_' + Date.now(),
            title,
            time,
            type,
            duration,
            notes,
            status: 'Ready'
          };

          await db.set(TABLE_NAMES.SERVICE_ITEMS, newItem);
          items.push(newItem);
          renderTimeline();
          eventBus.emit('toast:notify', { type: 'success', title: 'Moment Added', message: `${title} added to service timeline.` });
        }
      });
    });

    container.querySelector('#svc-btn-templates')?.addEventListener('click', () => {
      Modal.open({
        title: 'Service Templates',
        content: `
          <div class="templates-picker-list">
            <div class="template-choice" data-tpl="sunday" role="button" tabindex="0">
              <strong>Sunday Main Service Template</strong>
              <small>Countdown, Opening Prayer, Worship, Announcements, Prayer, Sermon, Altar Call, Benediction (8 items) — click to load</small>
            </div>
            <div class="template-choice" data-tpl="wednesday" role="button" tabindex="0">
              <strong>Wednesday Midweek Bible Study</strong>
              <small>Opening Praise, In-depth Scripture Study, Q&A, Offering, Benediction (5 items) — click to load</small>
            </div>
            <div class="template-choice" data-tpl="youth" role="button" tabindex="0">
              <strong>Youth & Young Adults Service</strong>
              <small>High-energy Praise, Icebreaker, Relevant Teaching, Group Prayer (4 items) — click to load</small>
            </div>
          </div>
        `,
        confirmText: 'Done',
        cancelText: null
      });

      // Clicking a template LOADS it: its moments are written to the
      // timeline (appended after any existing moments, order preserved).
      document.querySelectorAll('.template-choice').forEach((choice) => {
        choice.addEventListener('click', async () => {
          const moments = SERVICE_TEMPLATES[choice.dataset.tpl] || [];
          if (moments.length === 0) return;
          const base = items.length;
          for (let i = 0; i < moments.length; i++) {
            const m = moments[i];
            const newItem = {
              id: 'item_' + Date.now() + '_' + i,
              title: m.title,
              time: m.time,
              type: m.type,
              duration: m.duration,
              notes: m.notes,
              status: 'Ready',
              order: base + i
            };
            await db.set(TABLE_NAMES.SERVICE_ITEMS, newItem);
            items.push(newItem);
          }
          Modal.close();
          renderTimeline();
          eventBus.emit('toast:notify', {
            type: 'success',
            title: 'Template Loaded',
            message: `${moments.length} moments added to your service timeline.`
          });
        });
      });
    });

    const rehearseBtn = container.querySelector('#svc-btn-rehearse');
    const rehearsePill = container.querySelector('#svc-rehearsal-pill');
    const syncRehearsalUi = () => {
      if (rehearseBtn) {
        rehearseBtn.setAttribute('aria-pressed', String(ServiceView.rehearsalMode));
        rehearseBtn.classList.toggle('danger-btn', ServiceView.rehearsalMode);
      }
      if (rehearsePill) rehearsePill.hidden = !ServiceView.rehearsalMode;
    };
    syncRehearsalUi();
    rehearseBtn?.addEventListener('click', () => {
      ServiceView.rehearsalMode = !ServiceView.rehearsalMode;
      syncRehearsalUi();
      eventBus.emit('toast:notify', {
        type: 'info',
        title: ServiceView.rehearsalMode ? 'Rehearsal Mode On' : 'Rehearsal Mode Off',
        message: ServiceView.rehearsalMode
          ? 'Live buttons now stage to Preview only — the auditorium output will not change.'
          : 'Live buttons send to the auditorium output again.'
      });
    });

    const startBtn = container.querySelector('#svc-btn-start');
    const syncStartUi = () => {
      if (!startBtn) return;
      startBtn.innerHTML = ServiceView.serviceRunning ? 'End Service <span>■</span>' : 'Start Service <span>▶</span>';
      startBtn.classList.toggle('danger-btn', ServiceView.serviceRunning);
    };
    syncStartUi();
    startBtn?.addEventListener('click', () => {
      if (ServiceView.serviceRunning) {
        // End: return the auditorium output to standby for real.
        liveStore.goLive({ type: 'standby', title: '', subtitle: '', text: '', speakerNotes: '' }, 'Service Planner');
        ServiceView.serviceRunning = false;
        syncStartUi();
        eventBus.emit('toast:notify', { type: 'info', title: 'Service Ended', message: 'The auditorium output is back on standby.' });
        return;
      }
      if (items.length === 0) {
        eventBus.emit('toast:notify', {
          type: 'warning',
          title: 'Nothing to Start',
          message: 'Add a service moment or load a template first — there is no timeline to run yet.'
        });
        return;
      }
      const first = items[0];
      const payload = {
        type: 'service_moment',
        title: first.title,
        subtitle: `${first.type} · ${first.time}`,
        text: `${first.title}\n${first.notes || ''}`,
        speakerNotes: first.notes || ''
      };
      if (ServiceView.rehearsalMode) {
        liveStore.setPreview(payload, 'Service Planner (Rehearsal)');
        eventBus.emit('toast:notify', {
          type: 'info',
          title: 'Rehearsal Mode',
          message: `Service start rehearsed: "${first.title}" is on Preview only. Turn Rehearsal Mode off to start for real.`
        });
        return;
      }
      liveStore.goLive(payload, 'Service Planner');
      ServiceView.serviceRunning = true;
      syncStartUi();
      eventBus.emit('toast:notify', {
        type: 'success',
        title: 'Service Started',
        message: `"${first.title}" is live on the auditorium output.`
      });
    });

    renderTimeline();
  }
}


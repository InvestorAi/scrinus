/**
 * SCRINUS Announcements Library View
 * Create / edit / delete the church's announcements, show them as slides
 * on the congregation output, and choose which ones feed the scrolling
 * footer ticker. The ticker itself is switched on/off (with speed) in
 * the Studio Program footer — one control home, no duplicates.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { liveStore } from '../../stores/liveStore.js';
import { eventBus } from '../../core/eventBus.js';
import { Modal } from '../../components/modal.js';
import { esc } from '../../core/html.js';
import { loadAnnouncements, syncTickerText, announcementSlide } from './announcementService.js';

export class AnnouncementsView {
  static render() {
    return `
      <section class="page announcements-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">CHURCH COMMUNICATIONS</span>
            <h1>Announcements</h1>
            <p class="subheading">Notices your church writes itself. Show any announcement as a full slide on the congregation screen, and tick the ones that should scroll in the footer ticker.</p>
          </div>
          <div class="heading-actions">
            <button class="primary-button" id="btn-create-announcement">
              <span>＋</span> Add Announcement
            </button>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <span class="eyebrow">ANNOUNCEMENT LIBRARY</span>
              <h3>Your Announcements</h3>
            </div>
            <span class="offline-label"><i></i> Stored on this device</span>
          </div>
          <div id="announcements-list">
            <div class="loading-state">Loading announcements...</div>
          </div>
        </div>

        <div class="panel" style="margin-top:12px;">
          <div class="panel-header">
            <div>
              <span class="eyebrow">FOOTER TICKER</span>
              <h3>How the scrolling ticker works</h3>
            </div>
          </div>
          <p style="margin:0; color:#94a3b8; font-size:12.5px; line-height:1.55;">
            The ticker scrolls along the footer of the congregation output window. It is switched on and off —
            and its speed is set — in the <strong style="color:#e2e8f0;">Studio</strong>, in the Program
            monitor's footer (<strong style="color:#e2e8f0;">Ticker</strong> button). It only ever shows the
            announcements you ticked <em>“Include in footer ticker”</em> below — nothing is added automatically.
          </p>
          <p id="announcements-ticker-preview" style="margin:8px 0 0; font-size:12.5px; color:#e2e8f0;"></p>
        </div>
      </section>
    `;
  }

  static async attachEvents(container) {
    const listEl = container.querySelector('#announcements-list');
    const tickerPreviewEl = container.querySelector('#announcements-ticker-preview');
    let announcements = await loadAnnouncements();

    const renderTickerPreview = async () => {
      const text = await syncTickerText();
      if (tickerPreviewEl) {
        tickerPreviewEl.textContent = text
          ? `Ticker will scroll: “${text}”`
          : 'Ticker is empty right now: no announcement is ticked for the ticker yet.';
      }
    };

    const renderList = () => {
      if (!announcements.length) {
        listEl.innerHTML = '<div class="empty-state-notice">No announcements yet — add the first notice your church wants on screen. Nothing appears here until you write it.</div>';
        return;
      }
      listEl.innerHTML = announcements.map((a) => `
        <div class="announcement-row" data-id="${esc(a.id)}">
          <div class="announcement-main">
            <strong>${esc(a.title)}</strong>
            ${a.body ? `<p>${esc(a.body)}</p>` : ''}
            <small>${a.inTicker ? '<span class="announcement-ticker-badge">In footer ticker</span>' : '<span class="announcement-noticker-badge">Not in ticker</span>'} · Updated ${a.updatedAt ? esc(new Date(a.updatedAt).toLocaleString()) : '—'}</small>
          </div>
          <div class="announcement-actions">
            <button class="secondary-button small ann-btn-preview">Preview</button>
            <button class="primary-button small ann-btn-live">Show on Screen</button>
            <button class="secondary-button small ann-btn-edit">Edit</button>
            <button class="secondary-button small ann-btn-delete">Delete</button>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('.announcement-row').forEach((row) => {
        const item = announcements.find((a) => a.id === row.dataset.id);
        if (!item) return;
        row.querySelector('.ann-btn-preview')?.addEventListener('click', () => {
          liveStore.setPreview(announcementSlide(item), 'Announcements');
          eventBus.emit('toast:notify', { type: 'info', title: 'Staged in Preview', message: `“${item.title}” is in Preview — cut it live from the Studio or Present.` });
        });
        row.querySelector('.ann-btn-live')?.addEventListener('click', () => {
          liveStore.goLive(announcementSlide(item), 'Announcements');
        });
        row.querySelector('.ann-btn-edit')?.addEventListener('click', () => openForm(item));
        row.querySelector('.ann-btn-delete')?.addEventListener('click', () => {
          Modal.open({
            title: 'Delete Announcement',
            content: `<p>Delete “${esc(item.title)}”? It will also leave the footer ticker. This cannot be undone.</p>`,
            confirmText: 'Delete',
            onConfirm: async () => {
              await db.delete(TABLE_NAMES.ANNOUNCEMENTS, item.id);
              announcements = announcements.filter((a) => a.id !== item.id);
              renderList();
              await renderTickerPreview();
              eventBus.emit('toast:notify', { type: 'info', title: 'Deleted', message: `“${item.title}” was removed.` });
            }
          });
        });
      });
    };

    const openForm = (existing = null) => {
      Modal.open({
        title: existing ? 'Edit Announcement' : 'Add Announcement',
        content: `
          <div class="announcement-form">
            <label>Title
              <input id="modal-ann-title" placeholder="e.g. Youth meeting this Friday" value="${existing ? esc(existing.title) : ''}" />
            </label>
            <label>Message
              <textarea id="modal-ann-body" rows="3" placeholder="The full notice, exactly as the congregation should read it..." style="width:100%;">${existing ? esc(existing.body || '') : ''}</textarea>
            </label>
            <label style="display:flex; gap:10px; align-items:center; cursor:pointer;">
              <input type="checkbox" id="modal-ann-ticker" ${existing && existing.inTicker ? 'checked' : ''} />
              <span>Include in footer ticker (scrolls on the congregation output)</span>
            </label>
          </div>
        `,
        confirmText: existing ? 'Save Changes' : 'Save Announcement',
        onConfirm: async () => {
          const title = document.getElementById('modal-ann-title')?.value?.trim();
          const body = document.getElementById('modal-ann-body')?.value?.trim() || '';
          const inTicker = !!document.getElementById('modal-ann-ticker')?.checked;
          if (!title) {
            eventBus.emit('toast:notify', { type: 'warning', title: 'Title Required', message: 'Give the announcement a title.' });
            return;
          }
          const now = new Date().toISOString();
          const record = existing
            ? { ...existing, title, body, inTicker, updatedAt: now }
            : { id: 'ann_' + Date.now(), title, body, inTicker, createdAt: now, updatedAt: now };
          await db.set(TABLE_NAMES.ANNOUNCEMENTS, record);
          announcements = await loadAnnouncements();
          renderList();
          await renderTickerPreview();
          eventBus.emit('toast:notify', { type: 'success', title: existing ? 'Announcement Updated' : 'Announcement Added', message: `“${title}” is saved in your library.` });
        }
      });
    };

    container.querySelector('#btn-create-announcement')?.addEventListener('click', () => openForm(null));

    renderList();
    await renderTickerPreview();
  }
}

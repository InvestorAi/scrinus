/**
 * SCRINUS Media Asset Library View
 * Management of motion graphics, video loops, images, and presentation backgrounds.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { liveStore } from '../../stores/liveStore.js';
import { eventBus } from '../../core/eventBus.js';
import { esc } from '../../core/html.js';
import { mediaBlobStore } from './mediaBlobStore.js';

/**
 * Measure a file's REAL metadata — never invent it. Images report their
 * true pixel size; videos/audio report their true duration (and videos
 * their true frame size). Anything that can't be measured is simply left
 * out of the record (the old import fabricated "1920x1080" for every file
 * and threw the file itself away — audit §4.3, 2026-12-04).
 */
export async function probeMediaMetadata(file, type) {
  const url = URL.createObjectURL(file);
  try {
    if (type === 'image') {
      const bmp = await createImageBitmap(file);
      const meta = { resolution: `${bmp.width}x${bmp.height}` };
      bmp.close();
      return meta;
    }
    const el = document.createElement(type === 'video' ? 'video' : 'audio');
    el.preload = 'metadata';
    el.src = url;
    await new Promise((resolve, reject) => {
      el.onloadedmetadata = resolve;
      el.onerror = reject;
    });
    const meta = {};
    if (type === 'video' && el.videoWidth && el.videoHeight) {
      meta.resolution = `${el.videoWidth}x${el.videoHeight}`;
    }
    if (Number.isFinite(el.duration)) {
      const total = Math.round(el.duration);
      meta.duration = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    }
    el.removeAttribute('src');
    el.load();
    return meta;
  } catch (e) {
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}

export class MediaView {
  static render() {
    return `
      <section class="page media-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">BROADCAST ASSET REPOSITORY</span>
            <h1>Media Library</h1>
            <p class="subheading">Manage motion backgrounds, countdown videos, lower third graphics, and church branding assets.</p>
          </div>
          <div class="heading-actions">
            <label class="primary-button file-upload-button" style="cursor:pointer;">
              <span>＋</span> Import Media File
              <input type="file" id="media-file-input" multiple accept="image/*,video/*,audio/*" style="display:none;" />
            </label>
          </div>
        </div>

        <!-- Filter Category Tabs -->
        <div class="media-tabs-bar panel">
          <div class="media-category-tabs" id="media-category-tabs">
            <button class="media-tab active" data-cat="all">All Media</button>
            <button class="media-tab" data-cat="Backgrounds">Backgrounds</button>
            <button class="media-tab" data-cat="Motion Graphics">Motion Graphics</button>
            <button class="media-tab" data-cat="Videos">Videos</button>
            <button class="media-tab" data-cat="Logos">Logos</button>
            <button class="media-tab" data-cat="Audio">Audio</button>
          </div>
          <div class="media-search-wrap">
            <input type="text" id="media-search-input" placeholder="Search assets..." />
          </div>
        </div>

        <!-- Media Grid -->
        <div class="media-assets-grid" id="media-assets-container">
          <!-- Populated dynamically -->
        </div>
      </section>
    `;
  }

  static async attachEvents(container) {
    const grid = container.querySelector('#media-assets-container');
    const searchInput = container.querySelector('#media-search-input');
    const fileInput = container.querySelector('#media-file-input');

    // The library holds only media the church imported itself — a fresh
    // install is empty and the grid below says so honestly.
    let allMedia = await db.getAll(TABLE_NAMES.MEDIA_ASSETS);

    let activeCategory = 'all';

    // Thumbnail object URLs for the current grid render. Each
    // render used to mint a fresh URL per stored asset and never
    // revoke the old ones — every visit to this view pinned another
    // copy of every file for the rest of the session. A render now
    // releases the previous batch first (endurance fix, 2026-12-06).
    let thumbUrls = [];

    const renderGrid = () => {
      for (const u of thumbUrls) URL.revokeObjectURL(u);
      thumbUrls = [];
      const q = (searchInput ? searchInput.value : '').toLowerCase();
      const filtered = allMedia.filter((m) => {
        const matchesCat = activeCategory === 'all' || m.category === activeCategory;
        const matchesQ = String(m.name || '').toLowerCase().includes(q) || String(m.type || '').toLowerCase().includes(q);
        return matchesCat && matchesQ;
      });

      if (filtered.length === 0) {
        grid.innerHTML = allMedia.length === 0
          ? '<div class="empty-state-notice"><strong>No media yet.</strong><br/>Your library is empty — use <strong>Import Media File</strong> above to add your first background, video or audio file.</div>'
          : '<div class="empty-state-notice">No media assets found in this category.</div>';
        return;
      }

      grid.innerHTML = filtered
        .map(
          (m) => `
        <div class="media-asset-card panel" data-id="${m.id}">
          <div class="media-thumbnail" style="background: ${esc(m.color || '#1b2428')};">
            <span class="media-type-badge">${esc((m.type || 'file').toUpperCase())}</span>
            <span class="media-icon">${m.type === 'video' ? '🎬' : m.type === 'audio' ? '🔊' : '🖼'}</span>
          </div>
          <div class="media-meta">
            <strong>${esc(m.name)}</strong>
            <small>${esc([m.resolution, m.duration, m.size].filter(Boolean).join(' · '))}</small>
          </div>
          <div class="media-card-actions">
            <button class="secondary-button small media-btn-preview">Preview</button>
            <button class="primary-button small media-btn-live">Go Live</button>
            <button class="ghost-button small media-btn-delete" title="Remove this asset and its stored file">Delete</button>
          </div>
        </div>
      `
        )
        .join('');

      // Real thumbnails for assets whose file is stored on this device.
      grid.querySelectorAll('.media-asset-card').forEach(async (card) => {
        const id = card.dataset.id;
        const asset = allMedia.find((a) => a.id === id);
        if (!asset || !asset.hasBlob || asset.type === 'audio') return;
        try {
          const blob = await mediaBlobStore.get(id);
          if (!blob) return;
          const thumb = card.querySelector('.media-thumbnail');
          if (!thumb) return;
          const url = URL.createObjectURL(blob);
          thumbUrls.push(url);
          thumb.innerHTML = asset.type === 'video'
            ? `<span class="media-type-badge">${esc((asset.type || 'file').toUpperCase())}</span><video src="${url}" muted loop playsinline autoplay class="media-thumb-media"></video>`
            : `<span class="media-type-badge">${esc((asset.type || 'file').toUpperCase())}</span><img src="${url}" alt="${esc(asset.name)}" class="media-thumb-media" />`;
        } catch (e) { /* thumbnail is decorative — the icon stands */ }
      });

      grid.querySelectorAll('.media-asset-card').forEach((card) => {
        const id = card.dataset.id;
        const asset = allMedia.find((a) => a.id === id);
        if (!asset) return;

        // Preview / Go Live present the actual file: it is staged into the
        // Church Studio as a real input (the surface that renders media),
        // and mirrored into the live store for the output windows.
        const present = async (toLive) => {
          let mediaUrl = null;
          if (asset.hasBlob) {
            try {
              const blob = await mediaBlobStore.get(asset.id);
              if (blob) mediaUrl = URL.createObjectURL(blob);
            } catch (e) { /* fall through — handled below */ }
          }
          if (asset.hasBlob && !mediaUrl) {
            eventBus.emit('toast:notify', {
              type: 'warning',
              title: 'File Not On This Device',
              message: `"${asset.name}" was imported on another device — its file lives there. Import it here to present it.`
            });
            return;
          }
          const payload = {
            type: 'media',
            mediaType: asset.type,
            title: asset.name,
            subtitle: `${asset.category} · ${asset.type}`,
            text: `Media Asset: ${asset.name}`,
            bgColor: asset.color,
            ...(asset.type === 'image' ? { imageUrl: mediaUrl } : {}),
            ...(asset.type === 'video' ? { videoUrl: mediaUrl } : {})
          };
          if (toLive) liveStore.goLive(payload, 'Media Library');
          else liveStore.setPreview(payload, 'Media Library');
          if (mediaUrl && asset.type !== 'audio') {
            eventBus.emit('media:stage-to-studio', {
              toLive,
              input: {
                type: asset.type,
                category: 'media',
                mediaType: asset.type,
                title: asset.name,
                sub: [asset.resolution, asset.duration].filter(Boolean).join(' · ') || asset.type,
                imageUrl: asset.type === 'image' ? mediaUrl : null,
                videoUrl: asset.type === 'video' ? mediaUrl : null,
                url: mediaUrl,
                loop: asset.type === 'video'
              }
            });
          }
        };

        card.querySelector('.media-btn-preview')?.addEventListener('click', () => present(false));
        card.querySelector('.media-btn-live')?.addEventListener('click', () => present(true));

        card.querySelector('.media-btn-delete')?.addEventListener('click', async () => {
          await db.delete(TABLE_NAMES.MEDIA_ASSETS, asset.id);
          if (asset.hasBlob) {
            try { await mediaBlobStore.delete(asset.id); } catch (e) { /* already gone */ }
          }
          allMedia = allMedia.filter((a) => a.id !== asset.id);
          eventBus.emit('toast:notify', { type: 'info', title: 'Media Removed', message: `"${asset.name}" and its stored file were removed.` });
          renderGrid();
        });
      });
    };

    container.querySelectorAll('.media-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        container.querySelectorAll('.media-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        activeCategory = tab.dataset.cat;
        renderGrid();
      });
    });

    searchInput?.addEventListener('input', () => renderGrid());

    fileInput?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files);
      let imported = 0;
      for (const file of files) {
        const type = file.type.startsWith('video') ? 'video' : file.type.startsWith('audio') ? 'audio' : 'image';
        const id = 'med_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
        // The file itself is stored FIRST. If it can't be saved on this
        // device, the asset is not imported at all — a library entry whose
        // file doesn't exist is exactly the fake this fixes.
        try {
          await mediaBlobStore.put(id, file);
        } catch (err) {
          eventBus.emit('toast:notify', {
            type: 'error',
            title: 'Import Failed',
            message: `"${file.name}" could not be saved on this device, so it was not imported.`
          });
          continue;
        }
        const meta = await probeMediaMetadata(file, type);
        const newAsset = {
          id,
          name: file.name,
          type,
          category: type === 'video' ? 'Motion Graphics' : 'Backgrounds',
          size: (file.size / (1024 * 1024)).toFixed(1) + ' MB',
          mime: file.type,
          ...meta,
          hasBlob: true,
          color: '#1a272e'
        };
        await db.set(TABLE_NAMES.MEDIA_ASSETS, newAsset);
        allMedia.unshift(newAsset);
        imported++;
      }
      if (imported > 0) {
        eventBus.emit('toast:notify', { type: 'success', title: 'Media Imported', message: `Imported ${imported} asset(s) — the files are saved on this device and can be presented.` });
      }
      renderGrid();
      e.target.value = '';
    });

    renderGrid();
  }
}


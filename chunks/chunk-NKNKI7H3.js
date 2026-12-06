import {
  liveStore
} from "./chunk-U5ROA3TM.js";
import {
  esc
} from "./chunk-BNP2EWNS.js";
import {
  eventBus
} from "./chunk-YVOVRRP2.js";
import {
  db
} from "./chunk-W4JU6VT4.js";
import {
  TABLE_NAMES
} from "./chunk-KNBZO42H.js";

// src/features/media/mediaBlobStore.js
var DB_NAME = "scrinus_media_blobs";
var STORE_NAME = "blobs";
var dbPromise = null;
function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function getDb() {
  if (!dbPromise) dbPromise = openDb();
  return dbPromise;
}
var mediaBlobStore = {
  available() {
    return typeof indexedDB !== "undefined";
  },
  async put(id, blob) {
    const db2 = await getDb();
    return new Promise((resolve, reject) => {
      const tx = db2.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(blob, id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  },
  async get(id) {
    const db2 = await getDb();
    return new Promise((resolve, reject) => {
      const request = db2.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  },
  async delete(id) {
    const db2 = await getDb();
    return new Promise((resolve, reject) => {
      const tx = db2.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
};

// src/features/media/mediaView.js
async function probeMediaMetadata(file, type) {
  const url = URL.createObjectURL(file);
  try {
    if (type === "image") {
      const bmp = await createImageBitmap(file);
      const meta2 = { resolution: `${bmp.width}x${bmp.height}` };
      bmp.close();
      return meta2;
    }
    const el = document.createElement(type === "video" ? "video" : "audio");
    el.preload = "metadata";
    el.src = url;
    await new Promise((resolve, reject) => {
      el.onloadedmetadata = resolve;
      el.onerror = reject;
    });
    const meta = {};
    if (type === "video" && el.videoWidth && el.videoHeight) {
      meta.resolution = `${el.videoWidth}x${el.videoHeight}`;
    }
    if (Number.isFinite(el.duration)) {
      const total = Math.round(el.duration);
      meta.duration = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
    }
    el.removeAttribute("src");
    el.load();
    return meta;
  } catch (e) {
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}
var MediaView = class {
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
              <span>\uFF0B</span> Import Media File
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
    const grid = container.querySelector("#media-assets-container");
    const searchInput = container.querySelector("#media-search-input");
    const fileInput = container.querySelector("#media-file-input");
    let allMedia = await db.getAll(TABLE_NAMES.MEDIA_ASSETS);
    let activeCategory = "all";
    let thumbUrls = [];
    const renderGrid = () => {
      for (const u of thumbUrls) URL.revokeObjectURL(u);
      thumbUrls = [];
      const q = (searchInput ? searchInput.value : "").toLowerCase();
      const filtered = allMedia.filter((m) => {
        const matchesCat = activeCategory === "all" || m.category === activeCategory;
        const matchesQ = String(m.name || "").toLowerCase().includes(q) || String(m.type || "").toLowerCase().includes(q);
        return matchesCat && matchesQ;
      });
      if (filtered.length === 0) {
        grid.innerHTML = allMedia.length === 0 ? '<div class="empty-state-notice"><strong>No media yet.</strong><br/>Your library is empty \u2014 use <strong>Import Media File</strong> above to add your first background, video or audio file.</div>' : '<div class="empty-state-notice">No media assets found in this category.</div>';
        return;
      }
      grid.innerHTML = filtered.map(
        (m) => `
        <div class="media-asset-card panel" data-id="${m.id}">
          <div class="media-thumbnail" style="background: ${esc(m.color || "#1b2428")};">
            <span class="media-type-badge">${esc((m.type || "file").toUpperCase())}</span>
            <span class="media-icon">${m.type === "video" ? "\u{1F3AC}" : m.type === "audio" ? "\u{1F50A}" : "\u{1F5BC}"}</span>
          </div>
          <div class="media-meta">
            <strong>${esc(m.name)}</strong>
            <small>${esc([m.resolution, m.duration, m.size].filter(Boolean).join(" \xB7 "))}</small>
          </div>
          <div class="media-card-actions">
            <button class="secondary-button small media-btn-preview">Preview</button>
            <button class="primary-button small media-btn-live">Go Live</button>
            <button class="ghost-button small media-btn-delete" title="Remove this asset and its stored file">Delete</button>
          </div>
        </div>
      `
      ).join("");
      grid.querySelectorAll(".media-asset-card").forEach(async (card) => {
        const id = card.dataset.id;
        const asset = allMedia.find((a) => a.id === id);
        if (!asset || !asset.hasBlob || asset.type === "audio") return;
        try {
          const blob = await mediaBlobStore.get(id);
          if (!blob) return;
          const thumb = card.querySelector(".media-thumbnail");
          if (!thumb) return;
          const url = URL.createObjectURL(blob);
          thumbUrls.push(url);
          thumb.innerHTML = asset.type === "video" ? `<span class="media-type-badge">${esc((asset.type || "file").toUpperCase())}</span><video src="${url}" muted loop playsinline autoplay class="media-thumb-media"></video>` : `<span class="media-type-badge">${esc((asset.type || "file").toUpperCase())}</span><img src="${url}" alt="${esc(asset.name)}" class="media-thumb-media" />`;
        } catch (e) {
        }
      });
      grid.querySelectorAll(".media-asset-card").forEach((card) => {
        const id = card.dataset.id;
        const asset = allMedia.find((a) => a.id === id);
        if (!asset) return;
        const present = async (toLive) => {
          let mediaUrl = null;
          if (asset.hasBlob) {
            try {
              const blob = await mediaBlobStore.get(asset.id);
              if (blob) mediaUrl = URL.createObjectURL(blob);
            } catch (e) {
            }
          }
          if (asset.hasBlob && !mediaUrl) {
            eventBus.emit("toast:notify", {
              type: "warning",
              title: "File Not On This Device",
              message: `"${asset.name}" was imported on another device \u2014 its file lives there. Import it here to present it.`
            });
            return;
          }
          const payload = {
            type: "media",
            mediaType: asset.type,
            title: asset.name,
            subtitle: `${asset.category} \xB7 ${asset.type}`,
            text: `Media Asset: ${asset.name}`,
            bgColor: asset.color,
            ...asset.type === "image" ? { imageUrl: mediaUrl } : {},
            ...asset.type === "video" ? { videoUrl: mediaUrl } : {}
          };
          if (toLive) liveStore.goLive(payload, "Media Library");
          else liveStore.setPreview(payload, "Media Library");
          if (mediaUrl && asset.type !== "audio") {
            eventBus.emit("media:stage-to-studio", {
              toLive,
              input: {
                type: asset.type,
                category: "media",
                mediaType: asset.type,
                title: asset.name,
                sub: [asset.resolution, asset.duration].filter(Boolean).join(" \xB7 ") || asset.type,
                imageUrl: asset.type === "image" ? mediaUrl : null,
                videoUrl: asset.type === "video" ? mediaUrl : null,
                url: mediaUrl,
                loop: asset.type === "video"
              }
            });
          }
        };
        card.querySelector(".media-btn-preview")?.addEventListener("click", () => present(false));
        card.querySelector(".media-btn-live")?.addEventListener("click", () => present(true));
        card.querySelector(".media-btn-delete")?.addEventListener("click", async () => {
          await db.delete(TABLE_NAMES.MEDIA_ASSETS, asset.id);
          if (asset.hasBlob) {
            try {
              await mediaBlobStore.delete(asset.id);
            } catch (e) {
            }
          }
          allMedia = allMedia.filter((a) => a.id !== asset.id);
          eventBus.emit("toast:notify", { type: "info", title: "Media Removed", message: `"${asset.name}" and its stored file were removed.` });
          renderGrid();
        });
      });
    };
    container.querySelectorAll(".media-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        container.querySelectorAll(".media-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        activeCategory = tab.dataset.cat;
        renderGrid();
      });
    });
    searchInput?.addEventListener("input", () => renderGrid());
    fileInput?.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files);
      let imported = 0;
      for (const file of files) {
        const type = file.type.startsWith("video") ? "video" : file.type.startsWith("audio") ? "audio" : "image";
        const id = "med_" + Date.now() + "_" + Math.random().toString(36).substr(2, 4);
        try {
          await mediaBlobStore.put(id, file);
        } catch (err) {
          eventBus.emit("toast:notify", {
            type: "error",
            title: "Import Failed",
            message: `"${file.name}" could not be saved on this device, so it was not imported.`
          });
          continue;
        }
        const meta = await probeMediaMetadata(file, type);
        const newAsset = {
          id,
          name: file.name,
          type,
          category: type === "video" ? "Motion Graphics" : "Backgrounds",
          size: (file.size / (1024 * 1024)).toFixed(1) + " MB",
          mime: file.type,
          ...meta,
          hasBlob: true,
          color: "#1a272e"
        };
        await db.set(TABLE_NAMES.MEDIA_ASSETS, newAsset);
        allMedia.unshift(newAsset);
        imported++;
      }
      if (imported > 0) {
        eventBus.emit("toast:notify", { type: "success", title: "Media Imported", message: `Imported ${imported} asset(s) \u2014 the files are saved on this device and can be presented.` });
      }
      renderGrid();
      e.target.value = "";
    });
    renderGrid();
  }
};

export {
  probeMediaMetadata,
  MediaView
};

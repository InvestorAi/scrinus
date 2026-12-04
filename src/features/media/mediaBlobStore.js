/**
 * SCRINUS Media Blob Store
 * The actual bytes of imported media files, kept in a dedicated IndexedDB
 * database. It is deliberately separate from the main app database:
 * metadata rows live in MEDIA_ASSETS, where they are mirrored to
 * localStorage and synced between the church's devices — neither of which
 * can or should carry file bytes. Blobs stay on the device that imported
 * them, keyed by the asset's id.
 *
 * Before this existed, Media Library import stored metadata only and
 * invented a "1920x1080" resolution: the file itself was discarded and
 * could never be presented (audit §4.3, 2026-12-04).
 */

const DB_NAME = 'scrinus_media_blobs';
const STORE_NAME = 'blobs';

let dbPromise = null;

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

export const mediaBlobStore = {
  available() {
    return typeof indexedDB !== 'undefined';
  },

  async put(id, blob) {
    const db = await getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  },

  async get(id) {
    const db = await getDb();
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  },

  async delete(id) {
    const db = await getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
};

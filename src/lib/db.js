// Tiny IndexedDB wrapper.
// Stores: tracks (song info + cover), audio (downloaded song files), streamcache (songs kept
// automatically as you play them, so they replay instantly and offline), playlists, meta (key/value).
const DB_NAME = 'mantify';
const VERSION = 3;
const STORES = ['tracks', 'audio', 'streamcache', 'playlists'];

let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
  });
}

export const getAll = (store) => run(store, 'readonly', (s) => s.getAll());
export const getAllKeys = (store) => run(store, 'readonly', (s) => s.getAllKeys());
export const get = (store, id) => run(store, 'readonly', (s) => s.get(id));
export const put = (store, value) => run(store, 'readwrite', (s) => s.put(value));
export const del = (store, id) => run(store, 'readwrite', (s) => s.delete(id));
export const clear = (store) => run(store, 'readwrite', (s) => s.clear());

/** Several puts in one transaction (much faster for big syncs). */
export const putMany = (store, values) =>
  run(store, 'readwrite', (s) => {
    for (const v of values) s.put(v);
    return null;
  });

// key/value store for small things (sync state, schema version)
export const getMeta = (key) => run('meta', 'readonly', (s) => s.get(key));
export const setMeta = (key, value) => run('meta', 'readwrite', (s) => s.put(value, key));

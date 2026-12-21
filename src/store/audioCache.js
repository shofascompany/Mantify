// Automatic audio cache (like Spotify's): a song you play is kept on this device, so playing it again
// starts instantly and works offline. The cache is size-limited; the least recently played songs are
// dropped first. It fills itself from the songs you play and the ones loaded ahead - nothing to manage.
// Downloaded songs (the Download button) are separate and are never dropped.
import * as db from '../lib/db.js';
import { settings } from './settings.js';

const STORE = 'streamcache';
const INDEX_KEY = 'streamCacheIndex'; // [{ id, size, at }] kept in meta, so we never load blobs to tidy up
const MIN_BYTES = 20000; // ignore tiny/empty responses
const DEFAULT_CAP = 1024 * 1024 * 1024; // 1 GB

const cap = () => Math.max(100 * 1024 * 1024, (settings.audioCacheMB || 1024) * 1024 * 1024) || DEFAULT_CAP;

let idx = null; // id -> { size, at }
let saveTimer = null;

async function load() {
  if (idx) return idx;
  const saved = await db.getMeta(INDEX_KEY).catch(() => null);
  idx = new Map(Array.isArray(saved) ? saved.filter((e) => e && e.id).map((e) => [e.id, { size: e.size || 0, at: e.at || 0 }]) : []);
  return idx;
}
function writeIndex() {
  if (!idx) return;
  db.setMeta(INDEX_KEY, [...idx].map(([id, v]) => ({ id, size: v.size, at: v.at }))).catch(() => {});
}
function persistIndex() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeIndex, 1200);
}
// Save the list now when the app is backgrounded or closed, so a restart finds the kept songs.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.hidden && writeIndex());
  window.addEventListener('pagehide', writeIndex);
}
function total() {
  let s = 0;
  for (const v of idx.values()) s += v.size;
  return s;
}

/** The cached audio for a stream id, or null. Marks it as just used (so it stays longer). */
export async function getCached(id) {
  if (!id) return null;
  await load();
  if (!idx.has(id)) return null;
  const rec = await db.get(STORE, id).catch(() => null);
  if (!rec?.blob) {
    idx.delete(id);
    persistIndex();
    return null;
  }
  idx.get(id).at = Date.now();
  persistIndex();
  return rec.blob;
}

export async function isCached(id) {
  if (!id) return false;
  await load();
  return idx.has(id);
}

/** Keeps a song's audio on this device, dropping the least recently played ones to stay under the cap. */
export async function putCached(id, blob) {
  if (!id || !blob || blob.size < MIN_BYTES) return;
  await load();
  try {
    await db.put(STORE, { id, blob, size: blob.size, at: Date.now() });
    idx.set(id, { size: blob.size, at: Date.now() });
    let t = total();
    const limit = cap();
    if (t > limit) {
      for (const [vid] of [...idx.entries()].sort((a, b) => a[1].at - b[1].at)) {
        if (t <= limit) break;
        if (vid === id) continue; // never drop the one we just added
        t -= idx.get(vid).size;
        idx.delete(vid);
        db.del(STORE, vid).catch(() => {});
      }
    }
    persistIndex();
  } catch {
    // Out of space or storage blocked: not fatal, the song just won't be cached.
  }
}

/** How big the cache is now, in bytes. */
export async function cacheSize() {
  await load();
  return total();
}

/** How many songs are cached. */
export async function cacheCount() {
  await load();
  return idx.size;
}

/** Empties the automatic cache (downloaded songs are untouched). */
export async function clearCache() {
  await db.clear(STORE).catch(() => {});
  idx = new Map();
  await db.setMeta(INDEX_KEY, []).catch(() => {});
}

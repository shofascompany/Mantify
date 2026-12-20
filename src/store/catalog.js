// The music catalog: search (songs, videos, playlists), suggestions, song details and playlists,
// all through the Mantify server. Names are shown exactly as the catalog labels them.
import { reactive } from 'vue';
import { api, apiUrl } from './net.js';
import { rememberSearch } from './settings.js';

export const catalog = reactive({ meta: {} }); // videoId -> details from any result

const cache = new Map(); // `${type}:${query}` -> { t, results }
const inflight = new Map();

/** type: songs | videos | playlists */
export function searchCatalog(type, q) {
  q = String(q || '').trim();
  if (!q) return Promise.resolve([]);
  const key = `${type}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 20 * 60e3) return Promise.resolve(hit.results);
  if (inflight.has(key)) return inflight.get(key);
  const p = api(`/api/search?type=${type}&q=${encodeURIComponent(q)}`, { timeout: 45000 })
    .then((data) => {
      for (const r of data.results) if (r.kind !== 'playlist') catalog.meta[r.id] = { ...catalog.meta[r.id], ...r };
      cache.set(key, { t: Date.now(), results: data.results });
      return data.results;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// ---------- the Search page (kept while you move around the app) ----------
const blank = () => ({ results: [], loading: false, error: '' });
export const searchState = reactive({ query: '', songs: blank(), videos: blank(), playlists: blank() });
let token = 0;

export function runSearch(q) {
  q = String(q || '').trim();
  if (!q) return;
  if (q === searchState.query && !['songs', 'videos', 'playlists'].some((k) => searchState[k].error)) return;
  searchState.query = q;
  rememberSearch(q);
  const mine = ++token;
  for (const type of ['songs', 'videos', 'playlists']) {
    const s = searchState[type];
    Object.assign(s, { loading: true, error: '' });
    searchCatalog(type, q)
      .then((results) => {
        if (mine === token) s.results = results;
      })
      .catch((e) => {
        if (mine !== token) return;
        s.results = [];
        s.error = e.message;
      })
      .finally(() => {
        if (mine === token) s.loading = false;
      });
  }
}

export function retrySearch() {
  const q = searchState.query;
  for (const type of ['songs', 'videos', 'playlists']) cache.delete(`${type}:${q.toLowerCase()}`);
  searchState.query = '';
  runSearch(q);
}

// ---------- suggestions while typing ----------
const suggestCache = new Map();
let suggestAbort = null;
export async function getSuggestions(q) {
  q = q.trim();
  if (q.length < 2) return [];
  const key = q.toLowerCase();
  if (suggestCache.has(key)) return suggestCache.get(key);
  if (suggestAbort) suggestAbort.abort();
  suggestAbort = new AbortController();
  try {
    const res = await fetch(apiUrl(`/api/suggest?q=${encodeURIComponent(q)}`), { signal: suggestAbort.signal });
    const list = res.ok ? await res.json() : [];
    suggestCache.set(key, list);
    return list;
  } catch {
    return [];
  }
}

// ---------- details ----------
export async function getVideoMeta(id) {
  if (catalog.meta[id]?.title) return catalog.meta[id];
  const data = await api(`/api/info?id=${encodeURIComponent(id)}`);
  catalog.meta[id] = { ...catalog.meta[id], ...data };
  return catalog.meta[id];
}

const playlistCache = new Map();
/** A catalog playlist with all its songs: { id, title, owner, description, thumbnail, items } */
export async function getRemotePlaylist(listId) {
  if (playlistCache.has(listId)) return playlistCache.get(listId);
  const data = await api(`/api/playlist?id=${encodeURIComponent(listId)}`, { timeout: 130000 });
  for (const r of data.items) catalog.meta[r.id] = { ...r, ...catalog.meta[r.id] };
  playlistCache.set(listId, data);
  return data;
}

export const thumbUrl = (id, quality = 'mqdefault') => `https://i.ytimg.com/vi/${id}/${quality}.jpg`;

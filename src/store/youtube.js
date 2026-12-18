// YouTube / YouTube Music search, suggestions and video details (through the Mantify server).
import { reactive } from 'vue';
import { settings, rememberSearch } from './settings.js';
import { api, apiUrl } from './net.js';

const blank = () => ({ query: '', results: [], loading: false, error: '' });

export const yt = reactive({
  query: '',
  songs: blank(), // YouTube Music songs: exact title / artist / album
  videos: blank(), // YouTube videos
  meta: {}, // videoId -> details (filled from any search result)
});

export { checkServer, server } from './net.js';
export { api };

const cache = new Map(); // `${type}:${query}` -> results
const tokens = { songs: 0, videos: 0 };

async function load(type, q) {
  const state = yt[type];
  const key = `${type}:${q.toLowerCase()}`;
  if (cache.has(key)) {
    Object.assign(state, { query: q, results: cache.get(key), loading: false, error: '' });
    return;
  }
  const token = ++tokens[type];
  Object.assign(state, { query: q, loading: true, error: '' });
  try {
    const data = await api(`/api/search?type=${type}&q=${encodeURIComponent(q)}`, { timeout: 45000 });
    if (token !== tokens[type]) return;
    for (const r of data.results) yt.meta[r.id] = { ...yt.meta[r.id], ...r };
    cache.set(key, data.results);
    state.results = data.results;
  } catch (e) {
    if (token !== tokens[type]) return;
    state.results = [];
    state.error = e.message;
  } finally {
    if (token === tokens[type]) state.loading = false;
  }
}

/** Searches the chosen tab first, then quietly loads the other tab so switching is instant. */
export async function searchYouTube(q, type = settings.searchType) {
  q = String(q || '').trim();
  if (!q) return;
  yt.query = q;
  rememberSearch(q);
  const other = type === 'songs' ? 'videos' : 'songs';
  await load(type, q);
  if (yt.query === q) load(other, q);
}

export function retrySearch(type) {
  const q = yt[type].query || yt.query;
  cache.delete(`${type}:${q.toLowerCase()}`);
  return load(type, q);
}

// ----- suggestions while typing -----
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

export async function getVideoMeta(id) {
  if (yt.meta[id]?.title) return yt.meta[id];
  const data = await api(`/api/info?url=${encodeURIComponent(id)}`);
  yt.meta[id] = { ...yt.meta[id], ...data };
  return yt.meta[id];
}

export async function getPlaylist(url) {
  const data = await api(`/api/playlist?url=${encodeURIComponent(url)}`, { timeout: 100000 });
  for (const r of data.items) yt.meta[r.id] = { ...r, ...yt.meta[r.id] };
  return data;
}

export const thumbUrl = (id, quality = 'mqdefault') => `https://i.ytimg.com/vi/${id}/${quality}.jpg`;

// The music catalog: search (everything, songs, videos, albums, artists, playlists), suggestions,
// artists, albums, playlists and similar songs, all through the Mantify server. Names are shown
// exactly as the catalog labels them.
import { reactive } from 'vue';
import { api, apiUrl } from './net.js';
import { rememberSearch } from './settings.js';

export const catalog = reactive({ meta: {} }); // videoId -> details from any result

const remember = (items) => {
  for (const r of items || []) if (r && (r.kind === 'song' || r.kind === 'video')) catalog.meta[r.id] = { ...catalog.meta[r.id], ...r };
};

const cache = new Map(); // `${type}:${query}` -> { t, data }
const inflight = new Map();

/** type: all | songs | videos | albums | artists | playlists -> { results, top } */
export function searchCatalogFull(type, q) {
  q = String(q || '').trim();
  if (!q) return Promise.resolve({ results: [], top: null });
  const key = `${type}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 20 * 60e3) return Promise.resolve(hit.data);
  if (inflight.has(key)) return inflight.get(key);
  const p = api(`/api/search?type=${type}&q=${encodeURIComponent(q)}`, { timeout: 45000 })
    .then((data) => {
      const out = { results: data.results || [], top: data.top || null };
      remember(out.results);
      remember([out.top]);
      cache.set(key, { t: Date.now(), data: out });
      return out;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** The results of a search as a list. */
export const searchCatalog = (type, q) => searchCatalogFull(type, q).then((d) => d.results);

// ---------- the Search page (kept while you move around the app) ----------
export const SEARCH_TABS = ['all', 'songs', 'videos', 'albums', 'artists', 'playlists'];
const blank = () => ({ results: [], top: null, loading: false, error: '', q: '' });
export const searchState = reactive({ query: '', ...Object.fromEntries(SEARCH_TABS.map((t) => [t, blank()])) });
let token = 0;

/** Loads one tab of results for the current search (each tab loads when it is first shown). */
export function loadSearchTab(type) {
  const q = searchState.query;
  const s = searchState[type];
  if (!q || !s || (s.q === q && (s.loading || !s.error))) return;
  const mine = token;
  Object.assign(s, { loading: true, error: '', q });
  searchCatalogFull(type, q)
    .then((data) => {
      if (mine !== token) return;
      s.results = data.results;
      s.top = data.top;
    })
    .catch((e) => {
      if (mine !== token) return;
      Object.assign(s, { results: [], top: null, error: e.message });
    })
    .finally(() => {
      if (mine === token) s.loading = false;
    });
}

export function runSearch(q, tab = 'all') {
  q = String(q || '').trim();
  if (!q) return;
  if (q !== searchState.query) {
    searchState.query = q;
    rememberSearch(q);
    token++;
    for (const t of SEARCH_TABS) Object.assign(searchState[t], blank());
  }
  loadSearchTab(tab);
}

export function retrySearch(tab = 'all') {
  const q = searchState.query;
  for (const type of SEARCH_TABS) cache.delete(`${type}:${q.toLowerCase()}`);
  searchState.query = '';
  runSearch(q, tab);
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

// Pages that are opened again often (artists, albums, playlists, similar songs) are kept a while.
const pages = new Map();
function page(key, path, ttl, timeout = 30000) {
  const hit = pages.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = api(path, { timeout });
  pages.set(key, { t: Date.now(), p });
  p.catch(() => pages.delete(key));
  if (pages.size > 200) pages.delete(pages.keys().next().value);
  return p;
}

/** The catalog's genres and moods: [{ id, title, group: 'genre' | 'mood' }] */
export const getGenres = () => page('genres', '/api/genres', 6 * 3600e3);
/** One genre or mood: { id, title, shelves: [{ title, items (playlists, albums) }] } */
export const getGenre = (id) => page(`genre:${id}`, `/api/genre?id=${encodeURIComponent(id)}`, 30 * 60e3);

/** A catalog playlist with all its songs: { id, title, owner, description, thumbnail, items } */
export async function getRemotePlaylist(listId) {
  const data = await page(`list:${listId}`, `/api/playlist?id=${encodeURIComponent(listId)}`, 30 * 60e3, 130000);
  for (const r of data.items) catalog.meta[r.id] = { ...r, ...catalog.meta[r.id] };
  return data;
}

/** An artist: { id, name, audience, picture, topSongs, albums, singles, videos, playlists, related, description } */
export async function getArtistPage(id) {
  const data = await page(`artist:${id}`, `/api/artist/${encodeURIComponent(id)}`, 10 * 60e3);
  remember(data.topSongs);
  remember(data.videos);
  return data;
}

/** An album, single or EP: { id, label, title, artist, artists, year, info, cover, playlistId, items, more } */
export async function getAlbumPage(id) {
  const data = await page(`album:${id}`, `/api/album/${encodeURIComponent(id)}`, 60 * 60e3);
  remember(data.items);
  return data;
}

/** Songs like this one (most similar first). */
export async function getSimilar(videoId) {
  const data = await page(`radio:${videoId}`, `/api/radio/${encodeURIComponent(videoId)}`, 20 * 60e3, 30000);
  remember(data.items);
  return data.items;
}

export const thumbUrl = (id, quality = 'mqdefault') => `https://i.ytimg.com/vi/${id}/${quality}.jpg`;

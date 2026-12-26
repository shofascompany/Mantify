// The genre of a song ("Afrobeats", "Hip-Hop/Rap", "R&B/Soul"...), shown next to its title and used
// by Wrapped. Songs on the phone use the genre in their tags. Other songs are looked up once in
// Apple's public music catalog by artist and title (only those two words are sent), then the answer
// is kept on this device, so each song is looked up at most once and works offline afterwards.
// Lookups go one at a time, a few seconds apart, newest first (the songs on screen right now).
import { reactive } from 'vue';

const KEY = 'mantify.genres';
const MAX_KEPT = 4000;
const GAP_MS = 3200; // Apple allows about 20 lookups a minute
const MAX_WAITING = 80;

function load() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}
/** song key -> genre ('' when the catalog has none) */
const known = reactive(load());

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    let keys = Object.keys(known);
    if (keys.length > MAX_KEPT) for (const k of keys.slice(0, keys.length - MAX_KEPT)) delete known[k];
    try {
      localStorage.setItem(KEY, JSON.stringify(known));
    } catch {}
  }, 1500);
}

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*[([{].*?[)\]}]/g, ' ')
    .replace(/\s+(ft|feat|featuring)\.?\s.*$/, '')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The main artist and the bare song title, from a saved track or a catalog item. */
export function songParts(t) {
  if (!t) return null;
  let artist = (Array.isArray(t.artists) && t.artists[0]?.name) || String(t.artist || t.channel || '').split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|•)\s*/i)[0];
  let title = String(t.title || t.name || '');
  artist = artist.replace(/\s*-\s*topic$/i, '').replace(/\s*VEVO$/i, '');
  // Videos are often named "Artist - Song (Official Video)".
  const noArtist = !artist || /^unknown( artist)?$|^<unknown>$/i.test(artist.trim());
  if (t.kind === 'video' || noArtist) {
    const m = title.match(/^(.+?)\s+[-–—|]\s+(.+)$/);
    if (m) [, artist, title] = m;
    else if (t.kind === 'video' || noArtist) return null;
  }
  title = title.replace(/\s+[-|]\s+.*(official|lyric|audio|video|visuali[sz]er).*$/i, '');
  const a = norm(artist);
  const s = norm(title);
  return a && s ? { a, s, key: `${a}|${s}` } : null;
}

const tidyGenre = (g) => {
  const v = String(g || '').trim();
  if (!v || /^(other|unknown|music|genre|none|\d+)$/i.test(v)) return '';
  return v.length > 24 ? v.slice(0, 24).trim() : v;
};

/** The genre of a song if it is known already ('' if not, or if it has none). Reactive. */
export function genreOf(t) {
  if (!t) return '';
  if (t.genre) return tidyGenre(t.genre);
  const p = songParts(t);
  return p ? known[p.key] || '' : '';
}

/** True once the song has been looked up (even when no genre was found). */
export function genreLooked(t) {
  if (t?.genre) return true;
  const p = songParts(t);
  return Boolean(p && p.key in known);
}

// ---------- looking songs up ----------
const waiting = []; // { key, a, s } newest last
const asked = new Set();
let timer = null;
let pausedUntil = 0;

/** Asks for a song's genre to be looked up (when it isn't known yet). */
export function wantGenre(t) {
  if (!t || t.genre || t.source === 'device') return;
  const p = songParts(t);
  if (!p || p.key in known || asked.has(p.key)) return;
  const i = waiting.findIndex((w) => w.key === p.key);
  if (i >= 0) waiting.splice(i, 1);
  waiting.push(p);
  if (waiting.length > MAX_WAITING) waiting.shift();
  pump();
}

function pump() {
  if (timer || !waiting.length) return;
  const wait = Math.max(0, pausedUntil - Date.now());
  timer = setTimeout(async () => {
    timer = null;
    if (!navigator.onLine) {
      pausedUntil = Date.now() + 30000;
      window.addEventListener('online', () => ((pausedUntil = 0), pump()), { once: true });
      return;
    }
    const p = waiting.pop();
    if (p) await lookUp(p);
    pausedUntil = Math.max(pausedUntil, Date.now() + GAP_MS);
    pump();
  }, wait);
}

async function lookUp(p) {
  asked.add(p.key);
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    const res = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=8&term=${encodeURIComponent(`${p.a} ${p.s}`)}`, {
      signal: ctrl.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    clearTimeout(t);
    if (res.status === 403 || res.status === 429) {
      asked.delete(p.key);
      waiting.unshift(p); // try it again after a pause
      pausedUntil = Date.now() + 90000;
      return;
    }
    if (!res.ok) throw new Error(String(res.status));
    const { results = [] } = await res.json();
    const sameArtist = results.filter((r) => {
      const ra = norm(r.artistName);
      return ra && (ra === p.a || ra.includes(p.a) || p.a.includes(ra));
    });
    const sameSong = sameArtist.find((r) => {
      const rs = norm(r.trackName);
      return rs === p.s || rs.startsWith(p.s) || p.s.startsWith(rs);
    });
    known[p.key] = tidyGenre((sameSong || sameArtist[0])?.primaryGenreName);
    save();
  } catch {
    asked.delete(p.key); // no answer (offline, timed out): it can be asked again later
  }
}

// ---------- shared "is it on screen" watcher for the genre tags ----------
const watched = new Map();
let observer = null;
/** Looks the song up once its element scrolls into view. Returns a function that stops watching. */
export function lookUpWhenSeen(el, getTrack) {
  if (!el) return () => {};
  if (!('IntersectionObserver' in window)) {
    wantGenre(getTrack());
    return () => {};
  }
  observer ||= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const get = watched.get(e.target);
        if (get) wantGenre(get());
      }
    },
    { rootMargin: '120px 0px' },
  );
  watched.set(el, getTrack);
  observer.observe(el);
  return () => {
    watched.delete(el);
    observer?.unobserve(el);
  };
}

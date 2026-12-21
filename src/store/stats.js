// Listening stats for Mantify Wrapped: how long you listened, to which songs and artists, on which
// days and at what times, kept per account and per year on this device (they work offline too).
// A song counts as played after 30 seconds, like the play counts in big music apps.
import { reactive, watch } from 'vue';
import * as db from '../lib/db.js';
import { account } from './account.js';
import { history, library } from './library.js';
import { genreOf } from './genres.js';

const COUNT_AFTER = 30; // seconds of listening before a song counts as played
const SAVE_EVERY = 15000;

export const stats = reactive({ owner: '', loaded: {} }); // loaded: year -> data (for the owner)

const ownerKey = () => (account.user?.email ? `u:${String(account.user.email).toLowerCase()}` : 'guest');
const metaKey = (owner, year) => `stats:${owner}:${year}`;

function blank(year) {
  return { year, ms: 0, plays: 0, firstAt: null, lastAt: null, songs: {}, artists: {}, days: {}, hours: Array(24).fill(0), months: Array(12).fill(0), seeded: false };
}

const cache = new Map(); // 'owner:year' -> data
async function read(owner, year) {
  const k = `${owner}:${year}`;
  if (cache.has(k)) return cache.get(k);
  let data = null;
  try {
    data = await db.getMeta(metaKey(owner, year));
  } catch {}
  data = data && typeof data === 'object' ? { ...blank(year), ...data } : blank(year);
  cache.set(k, data);
  return data;
}

const dirty = new Set();
let saveTimer = null;
function markDirty(owner, year) {
  dirty.add(`${owner}:${year}`);
  if (!saveTimer) saveTimer = setTimeout(flush, SAVE_EVERY);
}
export async function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  for (const k of [...dirty]) {
    dirty.delete(k);
    const i = k.lastIndexOf(':');
    const data = cache.get(k);
    if (data) await db.setMeta(metaKey(k.slice(0, i), Number(k.slice(i + 1))), JSON.parse(JSON.stringify(data))).catch(() => {});
  }
}
document.addEventListener('visibilitychange', () => document.hidden && flush());
window.addEventListener('pagehide', () => flush());

/** The years this account has listening for (newest first). */
export async function yearsWithListening() {
  const owner = ownerKey();
  const now = new Date().getFullYear();
  const out = [];
  for (let y = now; y >= now - 10; y--) {
    const d = await read(owner, y);
    if (d.ms > 0 || d.plays > 0) out.push(y);
  }
  return out;
}

/** This account's stats for a year (loaded on first use). */
export async function statsFor(year) {
  const owner = ownerKey();
  const d = await read(owner, year);
  if (year === new Date().getFullYear() && !d.seeded) seedFromLibrary(d, owner);
  stats.owner = owner;
  stats.loaded[year] = d;
  return d;
}

// ---------- counting ----------
const songInfo = (t) => ({
  t: t.title || 'Untitled',
  a: t.artist || '',
  art: t.artUrl || null,
  yt: t.youtubeId || null,
  src: t.source || 'web',
  mid: t.mediaId || null,
  d: t.duration || null,
  k: t.kind || 'song',
});

function addListening(d, t, ms, countPlay, when = new Date()) {
  if (!t?.id) return;
  const s = (d.songs[t.id] ||= { ...songInfo(t), ms: 0, n: 0, first: when.getTime() });
  Object.assign(s, songInfo(t), { ms: s.ms + ms, n: s.n + (countPlay ? 1 : 0), last: when.getTime() });
  const g = genreOf(t);
  if (g) s.g = g;
  const names = t.artists?.length ? t.artists.map((a) => a.name).filter(Boolean) : String(t.artist || '').split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|•)\s*/i).filter(Boolean);
  names.slice(0, 3).forEach((name, i) => {
    const clean = name.replace(/\s*-\s*topic$/i, '').trim();
    if (!clean || /^unknown/i.test(clean)) return;
    const a = (d.artists[clean] ||= { ms: 0, n: 0, first: when.getTime(), pic: null, id: null });
    a.ms += i === 0 ? ms : ms / 2; // featured artists get half
    if (countPlay) a.n++;
    const art = t.artists?.[i];
    if (art?.id) a.id = art.id;
  });
  d.ms += ms;
  if (countPlay) d.plays++;
  const day = `${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
  d.days[day] = (d.days[day] || 0) + ms;
  d.hours[when.getHours()] += ms;
  d.months[when.getMonth()] += ms;
  d.firstAt ||= when.getTime();
  d.lastAt = when.getTime();
}

// Called by the player on every time update.
let cur = { id: null, last: 0, heard: 0, counted: false };
let pending = 0;
let pendingTrack = null;
let lastFlushToData = 0;

export function trackListening(t, time, playing) {
  if (!t) return;
  if (cur.id !== t.id || time + 1.5 < cur.last) {
    // A new song, or the same one started over (repeat): its play is counted again.
    if (cur.id !== t.id) commit();
    cur = { id: t.id, last: time, heard: 0, counted: false };
    return;
  }
  const step = time - cur.last;
  cur.last = time;
  if (!playing || step <= 0 || step > 2) return; // paused, or a jump (seek)
  cur.heard += step;
  pending += step * 1000;
  pendingTrack = t;
  if (!cur.counted && cur.heard >= COUNT_AFTER) {
    cur.counted = true;
    commit(true);
  } else if (Date.now() - lastFlushToData > 10000) commit();
}

function commit(countPlay = false) {
  const t = pendingTrack;
  if (!t || (!pending && !countPlay)) return;
  const ms = Math.round(pending);
  pending = 0;
  lastFlushToData = Date.now();
  const when = new Date();
  const owner = ownerKey();
  const year = when.getFullYear();
  const k = `${owner}:${year}`;
  const apply = (d) => {
    addListening(d, t, ms, countPlay, when);
    markDirty(owner, year);
  };
  if (cache.has(k)) apply(cache.get(k));
  else read(owner, year).then(apply);
}

// ---------- the first year: what this device already knows ----------
// Stats start the day this version is installed. So that the first Wrapped is not empty, the
// current year starts from the songs already played this year (play counts and recently played).
function seedFromLibrary(d, owner) {
  d.seeded = true;
  const year = d.year;
  const inYear = (ms) => ms && new Date(ms).getFullYear() === year;
  const seen = new Set(Object.keys(d.songs));
  for (const t of library.tracks) {
    if (seen.has(t.id) || !t.playCount || !inYear(t.lastPlayedAt)) continue;
    seen.add(t.id);
    const when = new Date(t.lastPlayedAt);
    const each = Math.round(Math.min(t.duration || 180, 600) * 1000 * 0.8);
    for (let i = 0; i < Math.min(t.playCount, 200); i++) addListening(d, t, each, true, when);
  }
  for (const h of history.items) {
    if (seen.has(h.id) || !inYear(h.at)) continue;
    seen.add(h.id);
    addListening(d, h, Math.round(Math.min(h.duration || 180, 600) * 1000 * 0.8), true, new Date(h.at));
  }
  markDirty(owner, year);
}

// When someone signs in on this device for the first time, what they listened to as a guest becomes theirs.
watch(
  () => account.user?.email || '',
  async (email, before) => {
    commit();
    if (!email || before) return;
    const owner = ownerKey();
    const year = new Date().getFullYear();
    const guest = await read('guest', year);
    if (!guest.ms && !guest.plays) return;
    const mine = await read(owner, year);
    mergeInto(mine, guest);
    cache.set(`guest:${year}`, blank(year));
    markDirty(owner, year);
    markDirty('guest', year);
  },
);

function mergeInto(a, b) {
  a.ms += b.ms;
  a.plays += b.plays;
  a.firstAt = Math.min(a.firstAt || Infinity, b.firstAt || Infinity) === Infinity ? null : Math.min(a.firstAt || Infinity, b.firstAt || Infinity);
  a.lastAt = Math.max(a.lastAt || 0, b.lastAt || 0) || null;
  for (const [id, s] of Object.entries(b.songs)) {
    const m = a.songs[id];
    a.songs[id] = m ? { ...s, ...m, ms: m.ms + s.ms, n: m.n + s.n, first: Math.min(m.first || Infinity, s.first || Infinity) } : s;
  }
  for (const [name, x] of Object.entries(b.artists)) {
    const m = a.artists[name];
    a.artists[name] = m ? { ...x, ...m, ms: m.ms + x.ms, n: m.n + x.n, first: Math.min(m.first || Infinity, x.first || Infinity) } : x;
  }
  for (const [day, ms] of Object.entries(b.days)) a.days[day] = (a.days[day] || 0) + ms;
  b.hours.forEach((ms, i) => (a.hours[i] += ms));
  b.months.forEach((ms, i) => (a.months[i] += ms));
}

// ---------- the Wrapped itself ----------
export const WRAPPED_MIN_MINUTES = 20;

/** Wrapped for the year comes out on 1 December; past years are always there. */
export function wrappedOpen(year, now = new Date()) {
  const y = now.getFullYear();
  return year < y || (year === y && now.getMonth() === 11);
}

const PERSONALITIES = [
  { from: 5, to: 11, name: 'The Early Bird', line: 'Your music gets going with the sunrise. Most of your listening happened in the morning.' },
  { from: 11, to: 17, name: 'The Daytime Groover', line: 'You keep the afternoons moving. Midday was your prime listening time.' },
  { from: 17, to: 22, name: 'The Evening Unwinder', line: 'When the day winds down, your music turns up. Evenings were yours.' },
  { from: 22, to: 29, name: 'The Night Owl', line: 'The later it got, the more you pressed play. Your best listening was after dark.' },
];

/** Everything the Wrapped story shows, worked out from a year's stats. */
export function buildWrapped(d, previous = null) {
  const minutes = Math.round(d.ms / 60000);
  const songs = Object.entries(d.songs)
    .map(([id, s]) => ({ id, ...s }))
    .filter((s) => s.n > 0 || s.ms > 60000)
    .sort((a, b) => b.n - a.n || b.ms - a.ms);
  const artists = Object.entries(d.artists)
    .map(([name, a]) => ({ name, ...a }))
    .sort((a, b) => b.ms - a.ms);
  // Genres: weighted by listening time, from the songs whose genre is known.
  const g = {};
  for (const s of songs) {
    const genre = s.g || genreOf({ title: s.t, artist: s.a, kind: s.k });
    if (genre) g[genre] = (g[genre] || 0) + s.ms;
  }
  const genres = Object.entries(g)
    .sort((a, b) => b[1] - a[1])
    .map(([name, ms]) => ({ name, ms }));
  const genreTotal = genres.reduce((s, x) => s + x.ms, 0) || 1;
  genres.forEach((x) => (x.share = Math.round((x.ms / genreTotal) * 100)));

  const knownBefore = new Set(Object.keys(previous?.artists || {}));
  const newArtists = previous ? artists.filter((a) => !knownBefore.has(a.name)) : artists.filter((a) => a.first && new Date(a.first).getFullYear() === d.year);
  const bigDay = Object.entries(d.days).sort((a, b) => b[1] - a[1])[0] || null;
  const activeDays = Object.keys(d.days).length;

  // Listening personality from the hours of the day.
  const hourMs = (h) => d.hours[h % 24] || 0;
  const best = PERSONALITIES.map((p) => {
    let ms = 0;
    for (let h = p.from; h < p.to; h++) ms += hourMs(h);
    return { ...p, ms };
  }).sort((a, b) => b.ms - a.ms)[0];
  const peakHour = d.hours.reduce((bi, ms, i, arr) => (ms > arr[bi] ? i : bi), 0);
  const bigMonth = d.months.reduce((bi, ms, i, arr) => (ms > arr[bi] ? i : bi), 0);

  return {
    year: d.year,
    minutes,
    plays: d.plays,
    songCount: songs.length,
    artistCount: artists.length,
    topSongs: songs.slice(0, 5),
    topArtists: artists.slice(0, 5),
    genres: genres.slice(0, 5),
    genreCount: genres.length,
    newArtists: newArtists.length,
    newArtistsTop: newArtists.slice(0, 3),
    bigDay: bigDay ? { date: new Date(d.year, Number(bigDay[0].slice(0, 2)) - 1, Number(bigDay[0].slice(3))), minutes: Math.round(bigDay[1] / 60000) } : null,
    activeDays,
    personality: best,
    peakHour,
    bigMonth,
    allSongs: songs,
  };
}

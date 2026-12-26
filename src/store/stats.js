// Listening stats for Mantify Wrapped: how long you listened, to which songs and artists, on which
// days and at what times, kept per account and per year on this device (they work offline too).
// A song counts as played after 30 seconds, like the play counts in big music apps.
// One Wrapped for all your devices: each device sends its own year to your account (the "listening"
// table on Supabase, one row per device), and Wrapped adds up every device logged in to the account.
// What the other devices played is kept here too, so Wrapped works offline as well.
import { ref, reactive, computed, watch } from 'vue';
import * as db from '../lib/db.js';
import { account } from './account.js';
import { history, library, getTrack } from './library.js';
import { genreOf } from './genres.js';
import { supabase, accountsReady } from '../lib/supabase.js';

const COUNT_AFTER = 30; // seconds of listening before a song counts as played
const SAVE_EVERY = 15000;
const SEND_EVERY = 120000; // how often this device's listening goes to the account (and when the app is hidden)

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
  if (owner !== 'guest') willSend(owner, year);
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
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  flush();
  sendNow();
});
window.addEventListener('pagehide', () => flush());

// ---------- one Wrapped for all your devices ----------
let deviceId = null;
/** This device's name in the account's listening (random, made once). */
export async function thisDevice() {
  if (deviceId) return deviceId;
  let id = localStorage.getItem('mantify.device') || (await db.getMeta('device').catch(() => null));
  if (!/^[\w-]{8,64}$/.test(id || '')) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  localStorage.setItem('mantify.device', id);
  await db.setMeta('device', id).catch(() => {});
  return (deviceId = id);
}

const toSend = new Set(); // 'owner|year' changed since they were last sent
let sendTimer = null;
function willSend(owner, year) {
  toSend.add(`${owner}|${year}`);
  if (!sendTimer) sendTimer = setTimeout(sendNow, SEND_EVERY);
}

/** Sends this device's changed years to the account (kept for later when offline). */
let sending = null;
export function sendNow() {
  clearTimeout(sendTimer);
  sendTimer = null;
  if (sending) return sending;
  sending = (async () => {
    const me = account.user;
    if (!me || !accountsReady || !navigator.onLine || !toSend.size) return;
    const owner = ownerKey();
    try {
      const sb = await supabase();
      const device = await thisDevice();
      for (const k of [...toSend]) {
        const i = k.lastIndexOf('|');
        if (k.slice(0, i) !== owner) continue; // another account's: sent when it logs in again
        const year = Number(k.slice(i + 1));
        const d = await read(owner, year);
        const { error } = await sb.from('listening').upsert({ user_id: me.id, year, device, data: JSON.parse(JSON.stringify(d)), updated_at: new Date().toISOString() });
        if (error || account.user?.id !== me.id) break; // try again later
        toSend.delete(k);
      }
    } catch {}
  })().finally(() => {
    sending = null;
    if (toSend.size && account.user && !sendTimer) sendTimer = setTimeout(sendNow, SEND_EVERY);
  });
  return sending;
}
window.addEventListener('online', () => account.user && toSend.size && sendNow());

const othersKey = (owner, year) => `stats-others:${owner}:${year}`;

/** What the account's other devices played in a year (from the account; the last copy when offline). */
async function otherDevices(owner, year) {
  if (owner === 'guest' || !account.user || !accountsReady) return [];
  const saved = await db.getMeta(othersKey(owner, year)).catch(() => null);
  if (!navigator.onLine) return Array.isArray(saved) ? saved : [];
  try {
    const sb = await supabase();
    const device = await thisDevice();
    const { data, error } = await sb.from('listening').select('data').eq('user_id', account.user.id).eq('year', year).neq('device', device);
    if (error) throw error;
    const rows = data.map((r) => r.data).filter((x) => x && typeof x === 'object');
    await db.setMeta(othersKey(owner, year), rows).catch(() => {});
    return rows;
  } catch {
    return Array.isArray(saved) ? saved : [];
  }
}

/** The years the account's other devices have listening for. */
async function otherYears(owner) {
  if (owner === 'guest' || !account.user || !accountsReady) return [];
  const saved = await db.getMeta(`stats-years:${owner}`).catch(() => null);
  if (!navigator.onLine) return Array.isArray(saved) ? saved : [];
  try {
    const sb = await supabase();
    const { data, error } = await sb.from('listening').select('year').eq('user_id', account.user.id);
    if (error) throw error;
    const years = [...new Set(data.map((r) => Number(r.year)).filter(Number.isFinite))];
    await db.setMeta(`stats-years:${owner}`, years).catch(() => {});
    return years;
  } catch {
    return Array.isArray(saved) ? saved : [];
  }
}

/** A copy of a year's stats with what other devices sent added in (never saved: each device keeps its own). */
function combined(mine, others, year) {
  if (!others.length) return mine;
  const out = JSON.parse(JSON.stringify(mine));
  for (const o of others) {
    const d = { ...blank(year), ...o, year };
    if (!Array.isArray(d.hours) || d.hours.length !== 24) d.hours = Array(24).fill(0);
    if (!Array.isArray(d.months) || d.months.length !== 12) d.months = Array(12).fill(0);
    for (const k of ['songs', 'artists', 'days']) if (!d[k] || typeof d[k] !== 'object') d[k] = {};
    mergeInto(out, d);
  }
  return out;
}

/** The years this account has listening for, on any of its devices (newest first). */
export async function yearsWithListening() {
  const owner = ownerKey();
  const now = new Date().getFullYear();
  const out = new Set();
  for (let y = now; y >= now - 10; y--) {
    const d = await read(owner, y);
    if (d.ms > 0 || d.plays > 0) out.add(y);
  }
  for (const y of await otherYears(owner)) if (y <= now && y >= now - 10) out.add(y);
  return [...out].sort((a, b) => b - a);
}

/** This account's stats for a year, all its devices together (loaded on first use). */
export async function statsFor(year) {
  const owner = ownerKey();
  const d = await read(owner, year);
  if (year === new Date().getFullYear() && !d.seeded) seedFromLibrary(d, owner);
  const all = combined(d, await otherDevices(owner, year), year);
  stats.owner = owner;
  stats.loaded[year] = all;
  return all;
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
    // Keep the live total up to date, so the Wrapped links appear the moment there's enough.
    if (stats.owner === owner && stats.loaded[year]) {
      stats.loaded[year] = { ...stats.loaded[year], ms: (stats.loaded[year].ms || 0) + ms, plays: (stats.loaded[year].plays || 0) + (countPlay ? 1 : 0) };
    }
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

/** Queues every year this device has for the logged-in account, to be sent to the account. */
async function sendAllYears() {
  if (!account.user) return;
  const owner = ownerKey();
  const now = new Date().getFullYear();
  for (let y = now; y >= now - 10; y--) {
    const d = await read(owner, y);
    if (d.ms > 0 || d.plays > 0) toSend.add(`${owner}|${y}`);
  }
  return sendNow();
}

// Logging in on this device: what was played here as a guest becomes the account's (the first time),
// and this device's listening goes to the account, so every device's Wrapped includes it.
watch(
  () => account.user?.email || '',
  async (email, before) => {
    commit();
    if (!email) return;
    if (!before) {
      const owner = ownerKey();
      const year = new Date().getFullYear();
      const guest = await read('guest', year);
      if (guest.ms || guest.plays) {
        const mine = await read(owner, year);
        mergeInto(mine, guest);
        cache.set(`guest:${year}`, blank(year));
        markDirty(owner, year);
        markDirty('guest', year);
        await flush();
      }
    }
    sendAllYears();
  },
);
// Already logged in when the app starts: send what may not have gone out last time.
if (account.user) setTimeout(sendAllYears, 15000);

function mergeInto(a, b) {
  a.ms += b.ms;
  a.plays += b.plays;
  a.firstAt = Math.min(a.firstAt || Infinity, b.firstAt || Infinity) === Infinity ? null : Math.min(a.firstAt || Infinity, b.firstAt || Infinity);
  a.lastAt = Math.max(a.lastAt || 0, b.lastAt || 0) || null;
  for (const [id, s] of Object.entries(b.songs)) {
    const m = a.songs[id];
    a.songs[id] = m ? { ...s, ...m, ms: m.ms + s.ms, n: m.n + s.n, first: Math.min(m.first || Infinity, s.first || Infinity), last: Math.max(m.last || 0, s.last || 0) || undefined } : s;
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

const clock = ref(Date.now()); // so that Wrapped appears (and goes) on time in an app that stays open
setInterval(() => (clock.value = Date.now()), 20000);

/** ready: Wrapped's first song is on this device, so its music starts with it (store/songStore.js sets it). */
export const wrappedMusic = reactive({ ready: false });

const enoughThisYear = () => (stats.loaded[new Date().getFullYear()]?.ms || 0) >= WRAPPED_MIN_MINUTES * 60000;

/** True while Wrapped is out. */
export const wrappedSeason = computed(() => wrappedOpen(new Date(clock.value).getFullYear(), new Date(clock.value)));

/** True when Wrapped should be offered: it is out, this account has listened enough this year (on all
 *  its devices together), and its music is ready to play. Every link to Wrapped uses this. */
export const canMakeWrapped = computed(() => wrappedSeason.value && enoughThisYear() && wrappedMusic.ready);

/** The songs heard behind Wrapped, in the order they're needed: the opening one first. */
export function wrappedSongs(w) {
  const top = w.allSongs.slice(0, 15).filter(canSound);
  const artist = w.topArtists[0]?.name.toLowerCase();
  const theirs = artist && w.allSongs.find((s) => s.a.toLowerCase().includes(artist));
  const list = [top[1], top[0], w.first, theirs, ...top].filter((s) => s && canSound(s));
  return [...new Map(list.map((s) => [s.id, s])).values()];
}
export const canSound = (s) => Boolean(s && (s.yt || (s.src === 'phone' && s.mid) || getTrack(s.id)?.downloaded));

/** This year's Wrapped songs, from the day it starts being put together until it closes; otherwise none. */
export function wrappedSongsToLoad() {
  const now = new Date();
  const year = now.getFullYear();
  if (now < wrappedOpensOn(year) - WRAPPED_PREPARE_MS || !enoughThisYear()) return [];
  return wrappedSongs(buildWrapped(stats.loaded[year]));
}

/** Loads this year's totals at startup and after logging in or out, so canMakeWrapped is right. */
export function initStats() {
  const read = () => statsFor(new Date().getFullYear()).catch(() => {});
  read();
  watch(
    () => account.user?.email,
    () => {
      stats.loaded = {};
      setTimeout(read, 1500); // what was played before logging in is added to the account first
    },
  );
}

// Wrapped opens on the first Wednesday after American Thanksgiving, at 12:00 UTC (7 in the morning in
// New York), and closes when the year ends. That is the day the big yearly recaps have come out every
// year since 2021: 2024: 4 December, 2025: 3 December, 2026: 2 December, 2027: 1 December.
const WRAPPED_HOUR_UTC = 12;
const WRAPPED_PREPARE_MS = 17 * 864e5; // its songs are loaded from the middle of November

/** The moment a year's Wrapped opens. */
export function wrappedOpensOn(year) {
  const firstThursday = 1 + ((4 - new Date(Date.UTC(year, 10, 1)).getUTCDay() + 7) % 7);
  return new Date(Date.UTC(year, 10, firstThursday + 21 + 6, WRAPPED_HOUR_UTC));
}

/** True while a year's Wrapped can be opened: only from its opening day to the end of December. */
export function wrappedOpen(year, now = new Date()) {
  const y = now.getFullYear();
  return year <= y && now >= wrappedOpensOn(y);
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

  // Days in a row with music, and the days of the week.
  const dates = Object.keys(d.days)
    .filter((k) => d.days[k] > 0)
    .map((k) => new Date(d.year, Number(k.slice(0, 2)) - 1, Number(k.slice(3))))
    .sort((a, b) => a - b);
  let streak = { days: 0, from: null, to: null };
  let from = 0;
  dates.forEach((date, i) => {
    if (i && Math.round((date - dates[i - 1]) / 864e5) !== 1) from = i;
    if (i - from + 1 > streak.days) streak = { days: i - from + 1, from: dates[from], to: date };
  });
  const week = Array(7).fill(0); // from Sunday
  for (const [k, ms] of Object.entries(d.days)) week[new Date(d.year, Number(k.slice(0, 2)) - 1, Number(k.slice(3))).getDay()] += ms;
  const top = (list) => list.reduce((bi, v, i) => (v > list[bi] ? i : bi), 0);
  const first = songs.filter((s) => s.first).sort((a, b) => a.first - b.first)[0] || null;

  return {
    year: d.year,
    minutes,
    minutesBefore: Math.round((previous?.ms || 0) / 60000),
    streak,
    week,
    bigWeekday: top(week),
    months: d.months,
    hours: d.hours,
    first,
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

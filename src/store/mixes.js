// Made for you: playlists Mantify puts together from what you listen to.
// - Daily Mix 1-4: each one built around one of your favourite artists: some of your own songs by
//   them and by similar artists, mixed with recommended songs. New every day.
// - Discover Weekly: 30 songs you haven't played, mostly by artists new to you. New every Monday.
// - Playlists for you: catalog playlists featuring the artists you play most. New every day.
// Your taste comes from this device: how often you play songs, and what you like, download and follow.
import { reactive, computed, watch } from 'vue';
import { library, history, findPlaylistByOrigin, createPlaylist } from './library.js';
import { getSimilar, getArtistPage } from './catalog.js';
import { canReachServer } from './net.js';
import { toast } from './ui.js';
import { artistNames, songKey, diversify } from './radio.js';

const KEY = 'mantify.mixes';
const DAILY_COLORS = ['#e8115b', '#1e9b4f', '#2d6ee0', '#d97a0b', '#af2896', '#148a8a'];
const MIX_SIZE = 30;

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s && typeof s === 'object' ? s : {};
  } catch {
    return {};
  }
}
const saved = load();
export const mixes = reactive({
  day: saved.day || '', // the day the daily ones were made (YYYY-MM-DD)
  week: saved.week || '', // the Monday of the week Discover Weekly was made
  daily: Array.isArray(saved.daily) ? saved.daily : [],
  discover: saved.discover || null,
  playlists: Array.isArray(saved.playlists) ? saved.playlists : [],
  building: false,
});
function persist() {
  try {
    const { day, week, daily, discover, playlists } = mixes;
    localStorage.setItem(KEY, JSON.stringify({ day, week, daily, discover, playlists }));
  } catch {}
}

const dayString = (d = new Date()) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
function mondayString() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayString(d);
}

/** All the made-for-you playlists, in the order Home shows them. */
export const madeForYou = computed(() => [...mixes.daily, mixes.discover].filter(Boolean));
export const mixById = (id) => madeForYou.value.find((m) => m.id === id) || null;

// ---------- your taste ----------
/** A track of yours as a catalog item (what the mixes keep, so they still play if the track goes). */
function asItem(t) {
  const art = t.artUrl && /^https?:/.test(t.artUrl) ? t.artUrl : null;
  return {
    id: t.youtubeId,
    kind: t.kind === 'video' ? 'video' : 'song',
    title: t.title,
    artist: t.artist,
    channel: t.kind === 'video' ? t.artist : undefined,
    artists: t.artists || null,
    album: t.album || '',
    albumId: t.albumId || null,
    duration: t.duration || null,
    explicit: Boolean(t.explicit),
    cover: art,
    thumbnail: art || `https://i.ytimg.com/vi/${t.youtubeId}/mqdefault.jpg`,
  };
}

function displayName(t, i, key) {
  if (t.artists?.[i]?.name) return t.artists[i].name;
  const parts = String(t.artist || '').split(/\s*(?:,|&|\+|\bx\b|\bfeat\.?|\bft\.?|\bwith\b|•)\s*/i);
  return parts[i]?.replace(/\s*-\s*topic$/i, '').trim() || key;
}

/** Your favourite artists, best first: { key, name, id, picture, score, songs (yours, best first) }. */
function taste() {
  const now = Date.now();
  const artists = new Map();
  const artistFor = (key, name) => {
    let a = artists.get(key);
    if (!a) artists.set(key, (a = { key, name, id: null, picture: null, score: 0, songs: new Map() }));
    return a;
  };
  const add = (t, w) => {
    if (!t || w <= 0) return;
    artistNames(t).forEach((key, i) => {
      const a = artistFor(key, displayName(t, i, key));
      a.score += i ? w / 2 : w; // the main artist counts most
      if (!a.id && t.artists?.[i]?.id?.startsWith('UC')) a.id = t.artists[i].id;
      if (t.youtubeId) {
        const s = a.songs.get(t.youtubeId);
        a.songs.set(t.youtubeId, { t: s?.t || t, w: (s?.w || 0) + w });
      }
    });
  };
  for (const t of library.tracks) {
    const days = t.lastPlayedAt ? (now - t.lastPlayedAt) / 864e5 : Infinity;
    // The songs kept on your phone say something about your taste too (a little each).
    const onPhone = t.source === 'phone' && t.artist !== 'Unknown artist' ? 0.4 : 0;
    add(t, (t.playCount || 0) * 1.5 + (t.liked ? 4 : 0) + (t.downloaded ? 2 : 0) + (days < 14 ? 3 : days < 60 ? 1 : 0) + onPhone);
  }
  history.items.forEach((h, i) => add(h, 3 * (1 - i / 50)));
  for (const f of library.artists) {
    const key = artistNames({ artist: f.name })[0];
    if (!key) continue;
    const a = artistFor(key, f.name);
    a.score += 6;
    a.id = a.id || f.id;
    a.picture = f.picture || a.picture;
  }
  return [...artists.values()]
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((a) => ({ ...a, songs: [...a.songs.values()].sort((x, y) => y.w - x.w).map((s) => s.t) }));
}

/** How much Mantify knows about your taste (mixes start once there is a little to go on). */
const tasteSize = () =>
  library.tracks.filter((t) => t.playCount > 0 || t.liked || t.downloaded || t.source === 'phone').length + history.items.length + library.artists.length * 3;

function knownSongs() {
  const all = [...library.tracks, ...history.items].filter((t) => t.youtubeId);
  return { ids: all.map((t) => t.youtubeId), keys: all.map(songKey) };
}

const coverOf = (x) => (x ? x.cover || (x.artUrl && /^https?:/.test(x.artUrl) ? x.artUrl : null) || x.thumbnail || null : null);

// ---------- building the mixes ----------
let radios = new Map(); // one build's recommendations, by seed song
const radioFor = (id) => {
  if (!radios.has(id)) radios.set(id, getSimilar(id).catch(() => []));
  return radios.get(id);
};

async function topSongOf(a) {
  if (!a.id) return null;
  try {
    const page = await getArtistPage(a.id);
    a.picture = a.picture || page.picture || null;
    return page.topSongs?.[0] || null;
  } catch {
    return null;
  }
}

/** The musicians a mix is mostly made of, its own artist first. */
function mainArtists(items, first) {
  const count = new Map();
  for (const x of items) {
    const name = x.artists?.[0]?.name || String(x.artist || x.channel || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0];
    if (name && name.toLowerCase() !== first.toLowerCase()) count.set(name, (count.get(name) || 0) + 1);
  }
  return [first, ...[...count].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n)];
}

function dailyMix(a, seedId, rec, n, top, day) {
  // Your songs by this artist, and by the similar artists this mix brings in.
  const recArtists = new Set(rec.flatMap(artistNames));
  const yours = a.songs.slice(0, 6);
  const alsoYours = top.filter((b) => b.key !== a.key && recArtists.has(b.key)).flatMap((b) => b.songs.slice(0, 2));
  const familiar = [];
  for (const t of [...yours, ...alsoYours]) if (familiar.length < 10 && !familiar.some((f) => f.youtubeId === t.youtubeId)) familiar.push(t);
  const fresh = diversify(rec, {
    avoidIds: familiar.map((t) => t.youtubeId),
    avoidSongs: familiar.map(songKey),
    max: MIX_SIZE - familiar.length,
  });
  // Every third song is one of yours.
  const items = [];
  let f = 0;
  let r = 0;
  while (items.length < MIX_SIZE && (f < familiar.length || r < fresh.length)) {
    if ((items.length % 3 === 0 && f < familiar.length) || r >= fresh.length) items.push(asItem(familiar[f++]));
    else items.push(fresh[r++]);
  }
  const names = mainArtists(items, a.name);
  return {
    id: `daily-${n + 1}`,
    title: `Daily Mix ${n + 1}`,
    description: `${names.join(', ')} and more`,
    color: DAILY_COLORS[n % DAILY_COLORS.length],
    picture: a.picture || coverOf(rec.find((x) => x.id === seedId)) || coverOf(rec[0]),
    artistKeys: names.map((x) => artistNames({ artist: x })[0]).filter(Boolean),
    made: day,
    items,
  };
}

async function buildDaily(top, day) {
  const daily = [];
  for (const a of top.slice(0, 10)) {
    if (daily.length >= 4) break;
    // An artist who is already a big part of another mix doesn't get a mix of their own.
    if (daily.some((m) => m.artistKeys.includes(a.key))) continue;
    const seed = a.songs[0] || (await topSongOf(a));
    const seedId = seed?.youtubeId || seed?.id;
    if (!seedId) continue;
    const rec = await radioFor(seedId);
    if (rec.length < 10) continue;
    daily.push(dailyMix(a, seedId, rec, daily.length, top, day));
  }
  return daily;
}

async function buildDiscover(top, week) {
  const seeds = [];
  for (const a of top.slice(0, 8)) if (a.songs[0] && seeds.length < 5) seeds.push(a.songs[0].youtubeId);
  if (!seeds.length) return null;
  const lists = await Promise.all(seeds.map(radioFor));
  // Take from every seed's recommendations in turn (skipping the seed song itself).
  const pool = [];
  for (let i = 1; i < 50; i++) for (const l of lists) if (l[i]) pool.push(l[i]);
  const known = knownSongs();
  const items = diversify(pool, { avoidArtists: top.slice(0, 15).map((a) => a.key), avoidIds: known.ids, avoidSongs: known.keys, max: MIX_SIZE });
  if (items.length < 10) return null;
  return {
    id: 'discover',
    title: 'Discover Weekly',
    description: 'Your weekly mixtape of fresh music: new songs and deep cuts picked for you. Updates every Monday.',
    color: '#4b37c8',
    picture: coverOf(items[0]),
    artistKeys: [],
    made: week,
    items,
  };
}

async function buildPlaylists(top) {
  const out = [];
  for (const a of top.filter((x) => x.id).slice(0, 5)) {
    if (out.length >= 12) break;
    try {
      const page = await getArtistPage(a.id);
      for (const p of page.playlists || []) if (!out.some((o) => o.id === p.id)) out.push({ ...p, kind: 'playlist', reason: a.name });
    } catch {}
  }
  return out.slice(0, 12);
}

/** Makes (or remakes) the playlists that are due: the daily ones once a day, Discover Weekly weekly. */
export async function buildMixes({ force = false } = {}) {
  if (mixes.building || !canReachServer.value || tasteSize() < 3) return;
  const day = dayString();
  const week = mondayString();
  const needDaily = force || mixes.day !== day || !mixes.daily.length;
  const needWeekly = force || mixes.week !== week || !mixes.discover;
  if (!needDaily && !needWeekly) return;
  const top = taste();
  if (!top.length) return;
  mixes.building = true;
  radios = new Map();
  try {
    if (needDaily) {
      const daily = await buildDaily(top, day);
      if (daily.length) {
        mixes.daily = daily;
        mixes.day = day;
      }
      const playlists = await buildPlaylists(top);
      if (playlists.length) mixes.playlists = playlists;
    }
    if (needWeekly) {
      const discover = await buildDiscover(top, week);
      if (discover) {
        mixes.discover = discover;
        mixes.week = week;
      }
    }
    persist();
  } finally {
    mixes.building = false;
    radios = new Map();
  }
}

// ---------- saving a mix ----------
const originOf = (mix) => `mix:${mix.id}:${mix.made}`;
export const savedMix = (mix) => (mix ? findPlaylistByOrigin(originOf(mix)) : null);

/** Keeps today's version of a mix in Your Library as a playlist of your own. */
export async function saveMix(mix) {
  if (savedMix(mix)) return savedMix(mix);
  const name = mix.id === 'discover' ? `Discover Weekly (${mix.made})` : `${mix.title} (${mix.made})`;
  const pl = await createPlaylist(name, mix.items, { owner: 'Mantify', origin: { type: 'mix', id: originOf(mix) }, description: mix.description });
  toast(`Added “${name}” to Your Library`);
  return pl;
}

// ---------- when to build ----------
let started = false;
export function initMixes() {
  if (started) return;
  started = true;
  let timer = null;
  const soon = (ms = 5000) => {
    clearTimeout(timer);
    timer = setTimeout(() => buildMixes().catch(() => {}), ms);
  };
  watch(canReachServer, (ok) => ok && soon(), { immediate: true });
  // The first mixes appear once you've played, liked or followed a few things.
  watch(
    () => !mixes.daily.length && tasteSize() >= 3,
    (ready) => ready && soon(15000),
  );
  // A new day (the app left open overnight).
  setInterval(() => soon(1000), 30 * 60e3);
}

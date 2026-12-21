// Made for you: playlists Mantify puts together from what you listen to.
// - Three new mixes every day, each named after what is in it: the style most of its songs share
//   ("Afrobeats Mix", "Smooth R&B", "Gospel Mix"...), else its main artist ("Burna Boy Mix"). Two are
//   built around favourite artists (different ones from day to day) and one around a song you played
//   lately. Each mixes some of your own songs with recommended ones. The mixes of the last 7 days
//   stay (Home shows them under "Earlier mixes"), so three are added every day.
// - Discover Weekly: 30 songs you haven't played, mostly by artists new to you. New every Monday.
// - Playlists for you: catalog playlists featuring the artists you play most. New every day.
// Your taste comes from this device: how often you play songs, and what you like, download and follow.
import { reactive, computed, watch } from 'vue';
import { library, history, findPlaylistByOrigin, createPlaylist } from './library.js';
import { getSimilar, getArtistPage } from './catalog.js';
import { canReachServer } from './net.js';
import { toast } from './ui.js';
import { artistNames, songKey, diversify } from './radio.js';
import { genreOf, wantGenre } from './genres.js';

const KEY = 'mantify.mixes';
const COLORS = ['#e8115b', '#1e9b4f', '#2d6ee0', '#d97a0b', '#af2896', '#148a8a', '#8d67ab', '#e1118c', '#477d95'];
const MIX_SIZE = 30;
const PER_DAY = 3; // new mixes a day
const KEEP_DAYS = 7; // how long a day's mixes stay
const MIX_ID = /^mix-\d{4}-\d{2}-\d{2}-\d+$/;

// ---------- days ----------
const dayString = (d = new Date()) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
const dayNumber = (day) => Math.round(Date.parse(`${day}T12:00:00Z`) / 864e5);
const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);
function mondayString() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayString(d);
}
/** "Today", "Yesterday", or the weekday a mix was made. */
export function mixDayLabel(day) {
  const ago = daysBetween(day, dayString());
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
}

// ---------- kept on this device ----------
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s && typeof s === 'object' ? s : {};
  } catch {
    return {};
  }
}
/** The daily mixes still worth keeping (the old "Daily Mix 1-4" ones go). Newest first. */
const keepDaily = (list, today = dayString()) =>
  (Array.isArray(list) ? list : []).filter((m) => m && MIX_ID.test(m.id) && Array.isArray(m.items) && daysBetween(m.made, today) < KEEP_DAYS);

const saved = load();
export const mixes = reactive({
  week: saved.week || '', // the Monday of the week Discover Weekly was made
  daily: keepDaily(saved.daily), // every day's mixes, newest first
  discover: saved.discover || null,
  playlists: Array.isArray(saved.playlists) ? saved.playlists : [],
  building: false,
});
function persist() {
  try {
    const { week, daily, discover, playlists } = mixes;
    localStorage.setItem(KEY, JSON.stringify({ week, daily, discover, playlists }));
  } catch {}
}

/** The newest day's mixes. */
export const todaysMixes = computed(() => {
  const day = mixes.daily[0]?.made;
  return day ? mixes.daily.filter((m) => m.made === day) : [];
});
/** The "Made for you" row: the newest mixes, then Discover Weekly. */
export const madeForYou = computed(() => [...todaysMixes.value, mixes.discover].filter(Boolean));
/** The mixes of the days before, newest first. */
export const earlierMixes = computed(() => mixes.daily.filter((m) => !todaysMixes.value.includes(m)));
export const mixById = (id) => [...mixes.daily, mixes.discover].find((m) => m?.id === id) || null;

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

// ---------- names from what is inside ----------
// A style (from the songs' genres) and the names a mix of that style can get.
const STYLES = [
  { re: /amapiano/i, names: ['Amapiano Mix', 'Amapiano Groove'] },
  { re: /bongo/i, names: ['Bongo Flava Mix', 'Bongo Flava Vibes'] },
  { re: /afro|highlife|naija/i, names: ['Afrobeats Mix', 'Afro Vibes', 'Afrobeats Heat'] },
  { re: /african/i, names: ['African Mix', 'African Vibes'] },
  { re: /k-?pop/i, names: ['K-Pop Mix', 'K-Pop Hits'] },
  { re: /hip.?hop|rap|trap|drill|grime/i, names: ['Hip-Hop Mix', 'Rap Heat', 'Hip-Hop Bangers'] },
  { re: /r&b|rnb|soul|funk/i, names: ['R&B Mix', 'Smooth R&B', 'R&B Feels'] },
  { re: /reggae|dancehall/i, names: ['Dancehall Mix', 'Reggae Vibes'] },
  { re: /gospel|christian|worship|praise|inspirational/i, names: ['Gospel Mix', 'Praise & Worship'] },
  { re: /latin|reggaeton|urbano|salsa|bachata/i, names: ['Latin Mix', 'Reggaeton Vibes'] },
  { re: /dance|electronic|house|edm|techno|trance/i, names: ['Dance Mix', 'Dance Floor'] },
  { re: /metal|punk/i, names: ['Heavy Rock Mix', 'Heavy Hitters'] },
  { re: /alternative|indie/i, names: ['Indie Mix', 'Alternative Mix'] },
  { re: /rock/i, names: ['Rock Mix', 'Rock Anthems'] },
  { re: /country/i, names: ['Country Mix', 'Country Roads'] },
  { re: /jazz/i, names: ['Jazz Mix', 'Late Night Jazz'] },
  { re: /blues/i, names: ['Blues Mix'] },
  { re: /classical|piano|orchestral/i, names: ['Classical Mix', 'Classical Calm'] },
  { re: /soundtrack|anime|film|game/i, names: ['Soundtrack Mix'] },
  { re: /folk|acoustic|singer.?songwriter/i, names: ['Acoustic Mix', 'Folk & Acoustic'] },
  { re: /pop/i, names: ['Pop Mix', 'Pop Hits', 'Feel-Good Pop'] },
];
const styleOf = (genre) => (genre ? STYLES.find((s) => s.re.test(genre)) || null : null);

/** artist key -> the genre their songs are known to have (the most common one). */
function artistGenres() {
  const count = new Map();
  for (const t of [...library.tracks, ...history.items]) {
    const g = genreOf(t);
    const key = artistNames(t)[0];
    if (!g || !key) continue;
    const m = count.get(key) || new Map();
    m.set(g, (m.get(g) || 0) + 1);
    count.set(key, m);
  }
  return new Map([...count].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
}

/** The style most of a mix's songs share (else its lead artist's), or null. */
function styleOfMix(items, leadKey, byArtist) {
  const count = new Map();
  let known = 0;
  for (const x of items) {
    const style = styleOf(genreOf(x) || byArtist.get(artistNames(x)[0]));
    if (!style) continue;
    known++;
    count.set(style, (count.get(style) || 0) + 1);
  }
  const [best] = [...count].sort((a, b) => b[1] - a[1]);
  if (best && best[1] >= 3 && best[1] / known >= 0.4) return best[0];
  return styleOf(byArtist.get(leadKey));
}

/**
 * A mix's name. Each style names one mix a day; the next mix of the same style is named after its
 * artist. Names used the last two days are avoided, so the same name doesn't come back every day.
 */
function nameFor({ style, lead, second, n, dayNo, today, lately }) {
  const options = [];
  if (style && !today.styles.has(style)) {
    const k = (dayNo + n) % style.names.length;
    options.push(...style.names.slice(k), ...style.names.slice(0, k));
  }
  options.push(`${lead} Mix`);
  if (second) options.push(`${lead} & ${second}`);
  options.push(`${lead} Radio`);
  const free = (o) => !today.names.has(o.toLowerCase());
  return options.find((o) => free(o) && !lately.has(o.toLowerCase())) || options.find(free) || `${lead} Mix ${n + 1}`;
}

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

/** One mix around artist `a`: their recommendations (`rec`, from `seed`) with every third song yours. */
function makeMix({ a, seed, rec, n, top, day, dayNo, byArtist, today, lately }) {
  const seedId = seed.youtubeId || seed.id;
  // Your songs by this artist, and by the similar artists this mix brings in.
  const recArtists = new Set(rec.flatMap(artistNames));
  const yours = [...(seed.youtubeId ? [seed] : []), ...a.songs].filter((t, i, all) => all.findIndex((x) => x.youtubeId === t.youtubeId) === i).slice(0, 6);
  const alsoYours = top.filter((b) => b.key !== a.key && recArtists.has(b.key)).flatMap((b) => b.songs.slice(0, 2));
  const familiar = [];
  for (const t of [...yours, ...alsoYours]) if (familiar.length < 10 && !familiar.some((f) => f.youtubeId === t.youtubeId)) familiar.push(t);
  const fresh = diversify(rec, {
    avoidIds: familiar.map((t) => t.youtubeId),
    avoidSongs: familiar.map(songKey),
    max: MIX_SIZE - familiar.length,
  });
  const items = [];
  let f = 0;
  let r = 0;
  while (items.length < MIX_SIZE && (f < familiar.length || r < fresh.length)) {
    if ((items.length % 3 === 0 && f < familiar.length) || r >= fresh.length) items.push(asItem(familiar[f++]));
    else items.push(fresh[r++]);
  }
  const names = mainArtists(items, a.name);
  const style = styleOfMix(items, a.key, byArtist);
  const title = nameFor({ style, lead: a.name, second: names[1], n, dayNo, today, lately });
  today.names.add(title.toLowerCase());
  if (style && style.names.includes(title)) today.styles.add(style);
  // Ask for the genres of a few of its songs, so later mixes are named better.
  items.filter((x) => !genreOf(x)).slice(0, 3).forEach(wantGenre);
  return {
    id: `mix-${day}-${n + 1}`,
    title,
    description: `${names.join(', ')} and more`,
    color: COLORS[(dayNo * PER_DAY + n) % COLORS.length],
    picture: a.picture || coverOf(seed) || coverOf(rec.find((x) => x.id === seedId)) || coverOf(rec[0]),
    artistKeys: names.map((x) => artistNames({ artist: x })[0]).filter(Boolean),
    seedKey: a.key,
    made: day,
    items,
  };
}

/** The artist of a song you played lately, as a mix's lead (with that song as the seed). */
function recentLead(top, skip) {
  for (const h of history.items.slice(0, 20)) {
    const key = artistNames(h)[0];
    if (!key || !h.youtubeId || skip.has(key)) continue;
    const a = top.find((x) => x.key === key) || { key, name: displayName(h, 0, key), id: h.artists?.[0]?.id || null, picture: null, songs: [h] };
    return { a, seed: h };
  }
  return null;
}

/** Today's three mixes: two favourite artists (not the ones of the last two days), then a song played lately. */
async function buildToday(top, day) {
  const dayNo = dayNumber(day);
  const lately = mixes.daily.filter((m) => m.made !== day && daysBetween(m.made, day) <= 2);
  const usedLately = new Set(lately.map((m) => m.seedKey).filter(Boolean));
  const favourites = top.slice(0, 12);
  const fresh = favourites.filter((a) => !usedLately.has(a.key));
  const stale = favourites.filter((a) => usedLately.has(a.key));
  const recent = recentLead(top, new Set([...usedLately, ...fresh.slice(0, 2).map((a) => a.key)]));
  const queue = [...fresh.slice(0, 2).map((a) => ({ a })), ...(recent ? [recent] : []), ...fresh.slice(2).map((a) => ({ a })), ...stale.map((a) => ({ a }))];

  const byArtist = artistGenres();
  const today = { names: new Set(['discover weekly']), styles: new Set() };
  const latelyNames = new Set(lately.map((m) => m.title.toLowerCase()));
  const made = [];
  for (const c of queue) {
    if (made.length >= PER_DAY) break;
    // An artist who is already a big part of another mix doesn't lead one of their own.
    if (made.some((m) => m.artistKeys.includes(c.a.key))) continue;
    // A different one of their songs from day to day, so the mix is different too.
    const pool = c.a.songs.slice(0, 4);
    const seed = c.seed || (pool.length ? pool[dayNo % pool.length] : await topSongOf(c.a));
    const seedId = seed?.youtubeId || seed?.id;
    if (!seedId) continue;
    const rec = await radioFor(seedId);
    if (rec.length < 10) continue;
    made.push(makeMix({ a: c.a, seed, rec, n: made.length, top, day, dayNo, byArtist, today, lately: latelyNames }));
  }
  return made;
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

/** Makes the playlists that are due: three new mixes a day, Discover Weekly every week. */
export async function buildMixes({ force = false } = {}) {
  if (mixes.building || !canReachServer.value || tasteSize() < 3) return;
  const day = dayString();
  const week = mondayString();
  const needDaily = force || !mixes.daily.some((m) => m.made === day);
  const needWeekly = force || mixes.week !== week || !mixes.discover;
  if (!needDaily && !needWeekly) return;
  const top = taste();
  if (!top.length) return;
  mixes.building = true;
  radios = new Map();
  try {
    if (needDaily) {
      const made = await buildToday(top, day);
      if (made.length) mixes.daily = [...made, ...keepDaily(mixes.daily.filter((m) => m.made !== day), day)];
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

/** Keeps a mix in Your Library as a playlist of your own. */
export async function saveMix(mix) {
  if (savedMix(mix)) return savedMix(mix);
  const name = `${mix.title} (${mix.made})`;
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
  // A new day (the app left open overnight): three new mixes.
  setInterval(() => soon(1000), 30 * 60e3);
}

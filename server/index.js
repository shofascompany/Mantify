// Mantify server: search, streaming (audio + 360p video), MP3 conversion, accounts,
// HTTPS for phones, and the built Vue app.
import express from 'express';
import https from 'node:https';
import { Readable } from 'node:stream';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, HOME, spawn, resolveTools, runYtDlp, runYtDlpFast, runYtDlpLines, friendlyError, isBotCheck, finalError, quickAllowed, quickFailed } from './tools.js';
import {
  searchSongs,
  searchVideos,
  searchPlaylists,
  searchAll,
  searchAlbums,
  searchArtists,
  getArtist,
  getAlbum,
  getPlaylistSongs,
  getRadio,
  getMoods,
  getMood,
  suggest,
  oembed,
  warmUp,
} from './youtube.js';
import { convertToMp3 } from './convert.js';
import { ensureCerts, lanAddresses } from './certs.js';
import { phonePage } from './phone-page.js';
import { createAccounts } from './accounts.js';

// Settings from mantify/.env (e.g. GOOGLE_CLIENT_ID=...). Values already set in the environment win.
try {
  process.loadEnvFile(path.join(HOME, '.env'));
} catch (e) {
  if (e.code !== 'ENOENT') console.warn('[mantify] could not read .env:', e.message);
}

const PORT = Number(process.env.PORT) || 5000;
const HOST = process.env.HOST || '0.0.0.0'; // (the Windows app only answers this computer)
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 5443;
// The Android app is built and published by the GitHub workflow (.github/workflows/android.yml).
const APK_URL = 'https://github.com/shofascompany/Mantify/releases/latest/download/Mantify.apk';
const USE_HTTPS = process.env.HTTPS !== '0';
const DIST = path.join(ROOT, 'dist');
const TMP = process.env.MANTIFY_HOME ? path.join(HOME, 'tmp') : path.join(os.tmpdir(), 'mantify');
const MAX_ACTIVE = 2; // conversions at the same time (all devices together)
const FILE_TTL = 30 * 60 * 1000; // converted files are kept 30 minutes
const BITRATE = 320; // every download is a 320 kbps MP3 (the best MP3 quality)
const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const LIST_RE = /^[\w-]{10,64}$/;
const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const tools = await resolveTools();
console.log(`[mantify] downloader ${tools.ytdlpVersion}`);
if (!tools.ffmpeg) console.warn('[mantify] WARNING: ffmpeg not found. MP3 conversion will fail until it is installed.');
warmUp();

let tls = null;
if (USE_HTTPS) {
  try {
    tls = ensureCerts(path.join(HOME, 'certs'));
  } catch (e) {
    console.warn('[mantify] HTTPS disabled:', e.message);
  }
}

const accounts = createAccounts(HOME, { googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim() });
const app = express();
app.disable('x-powered-by');

// ---------- helpers ----------
function extractId(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (ID_RE.test(s)) return s;
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else id = (u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/) || [])[1];
  }
  return id && ID_RE.test(id) ? id : null;
}

function extractPlaylist(input) {
  const s = String(input || '').trim();
  if (LIST_RE.test(s)) return s;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const list = u.searchParams.get('list');
    return list && LIST_RE.test(list) ? list : null;
  } catch {
    return null;
  }
}

const safeName = (s) =>
  String(s || 'track').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'track';

function urls() {
  const ips = HOST === '127.0.0.1' ? [] : lanAddresses();
  return {
    http: [`http://localhost:${PORT}`, ...ips.map((ip) => `http://${ip}:${PORT}`)],
    https: tls ? ips.map((ip) => `https://${ip}:${HTTPS_PORT}`) : [],
  };
}

// The app may be opened from another address on the home network (e.g. after the PC's IP changed).
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[\w-]+\.local)(:\d+)?$/i;
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && LOCAL_ORIGIN.test(origin)) {
    res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Disposition' });
    if (req.method === 'OPTIONS') {
      res.set({
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range',
        'Access-Control-Allow-Private-Network': 'true',
      });
      return res.sendStatus(204);
    }
  }
  next();
});

// The music service's own name never reaches the app: catalog answers (names, playlist owners,
// album notes, descriptions) are cleaned here. Your own account data is never touched.
const CATALOG_ROUTES = /^\/(search|suggest|info|playlist|artist|album|radio|releases|genres|genre)\b/;
const BRAND_LINE = /^.*\b(provided to youtube|auto-generated by youtube)\b.*$/gim;
function scrubText(s) {
  if (!/youtube/i.test(s) || s.includes('://')) return s;
  return s.replace(BRAND_LINE, '').replace(/youtube music/gi, 'Mantify').replace(/youtube/gi, 'Mantify').replace(/\n{3,}/g, '\n\n').trim();
}
function scrub(v, depth = 0) {
  if (typeof v === 'string') return scrubText(v);
  if (!v || typeof v !== 'object' || depth > 10) return v;
  if (Array.isArray(v)) return v.map((x) => scrub(x, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = k === 'id' || k === 'url' || k === 'urls' ? x : scrub(x, depth + 1);
  return out;
}
app.use('/api', (req, res, next) => {
  if (CATALOG_ROUTES.test(req.path)) {
    const send = res.json.bind(res);
    res.json = (body) => send(scrub(body));
  }
  next();
});

// ---------- API ----------
app.get('/api/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, app: 'mantify', ffmpeg: Boolean(tools.ffmpeg), urls: urls(), secure: req.secure });
});

app.use('/api/account', accounts.router);

// Small time-limited caches for catalog pages (the same artist or album is often opened again).
function cached(map, key, ttl, max, fn) {
  const hit = map.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = fn();
  map.set(key, { t: Date.now(), p });
  p.catch(() => map.delete(key));
  if (map.size > max) map.delete(map.keys().next().value);
  return p;
}

const searchCache = new Map();
const SEARCHERS = { all: searchAll, songs: searchSongs, videos: searchVideos, albums: searchAlbums, artists: searchArtists, playlists: searchPlaylists };
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 200);
  const type = SEARCHERS[req.query.type] ? req.query.type : 'songs';
  if (!q) return res.status(400).json({ error: 'Type something to search for.' });
  const key = `${type}:${q.toLowerCase()}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.t < 30 * 60 * 1000) return res.json(hit.data);
  try {
    const found = await SEARCHERS[type](q);
    let results = Array.isArray(found) ? found : found.results;
    if (!results.length && type === 'videos') results = await searchWithYtDlp(q);
    const data = { query: q, type, results, top: Array.isArray(found) ? null : found.top };
    searchCache.set(key, { t: Date.now(), data });
    if (searchCache.size > 400) searchCache.delete(searchCache.keys().next().value);
    res.json(data);
  } catch (err) {
    console.error('[search]', type, err.message);
    if (type !== 'songs' && type !== 'videos') return res.status(502).json({ error: friendlyError(err.message) });
    // Backup: yt-dlp's search is slower but very robust.
    try {
      const results = await searchWithYtDlp(q);
      return res.json({ query: q, type: 'videos', results, fallback: true });
    } catch (e2) {
      res.status(502).json({ error: friendlyError(e2.message) });
    }
  }
});

async function searchWithYtDlp(q) {
  const out = await runYtDlpFast(tools, ['--flat-playlist', '-J', `ytsearch20:${q}`], { timeout: 45000 });
  return (JSON.parse(out).entries || [])
    .filter((e) => e && ID_RE.test(e.id) && e.duration)
    .map((e) => ({
      id: e.id,
      kind: 'video',
      title: e.title || 'Untitled',
      channel: e.channel || e.uploader || '',
      duration: e.duration,
      views: e.view_count ?? null,
      thumbnail: `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`,
    }));
}

const suggestCache = new Map();
app.get('/api/suggest', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json([]);
  const key = q.toLowerCase();
  if (suggestCache.has(key)) return res.json(suggestCache.get(key));
  try {
    const list = await suggest(q);
    suggestCache.set(key, list);
    if (suggestCache.size > 500) suggestCache.delete(suggestCache.keys().next().value);
    res.json(list);
  } catch {
    res.json([]);
  }
});

app.get('/api/info', async (req, res) => {
  const id = extractId(req.query.id || req.query.url);
  if (!id) return res.status(400).json({ error: 'Song not found.' });
  const base = { id, kind: 'video', duration: null, thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
  try {
    return res.json({ ...base, ...(await oembed(id)) });
  } catch {}
  try {
    const j = JSON.parse(await runYtDlpFast(tools, ['-J', '--no-playlist', '--skip-download', '--', watchUrl(id)], { timeout: 60000 }));
    res.json({ ...base, title: j.title, channel: j.channel || j.uploader || '', duration: j.duration ?? null });
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});

// ---------- artists, albums, similar songs, new releases ----------
const ARTIST_RE = /^UC[\w-]{22}$/;
const ALBUM_RE = /^MPREb_[\w-]{5,40}$/;
const artistCache = new Map();
const albumCache = new Map();
const radioCache = new Map();
const artistPage = (id) => cached(artistCache, id, 30 * 60e3, 300, () => getArtist(id));

app.get('/api/artist/:id', async (req, res) => {
  if (!ARTIST_RE.test(req.params.id)) return res.status(400).json({ error: 'Artist not found.' });
  try {
    res.json(await artistPage(req.params.id));
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});

app.get('/api/album/:id', async (req, res) => {
  if (!ALBUM_RE.test(req.params.id)) return res.status(400).json({ error: 'Album not found.' });
  try {
    res.json(await cached(albumCache, req.params.id, 6 * 3600e3, 300, () => getAlbum(req.params.id)));
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});

// Genres & moods (Search's "Browse all" and its Genres & Moods filter), and one genre's shelves of playlists.
const moodCache = new Map();
app.get('/api/genres', async (req, res) => {
  try {
    res.json(await cached(moodCache, 'all', 12 * 3600e3, 100, () => getMoods()));
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});
app.get('/api/genre', async (req, res) => {
  const id = String(req.query.id || '');
  if (!/^[\w%=+/-]{8,200}$/.test(id)) return res.status(400).json({ error: 'Genre not found.' });
  try {
    res.json(await cached(moodCache, id, 3600e3, 100, () => getMood(id)));
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});

// Songs like this one (for "similar songs" queues, Autoplay and Smart Shuffle).
app.get('/api/radio/:id', async (req, res) => {
  if (!ID_RE.test(req.params.id)) return res.status(400).json({ error: 'Song not found.' });
  try {
    res.json({ items: await cached(radioCache, req.params.id, 30 * 60e3, 500, () => getRadio(req.params.id)) });
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});

// The latest albums and singles of the artists you follow (the app spots the new ones).
app.get('/api/releases', async (req, res) => {
  const ids = [...new Set(String(req.query.ids || '').split(','))].filter((id) => ARTIST_RE.test(id)).slice(0, 60);
  const out = {};
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        const a = await artistPage(id);
        out[id] = { name: a.name, picture: a.picture, releases: [...a.singles, ...a.albums].map(({ id: rid, label, title, artist, year, thumbnail, cover }) => ({ id: rid, kind: 'album', label, title, artist, year, thumbnail, cover })) };
      } catch {}
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  res.set('Cache-Control', 'no-store');
  res.json({ artists: out });
});

// All the songs of a playlist (for "add playlist" without downloading anything).
const playlistCache = new Map();
app.get('/api/playlist', async (req, res) => {
  const list = extractPlaylist(req.query.id || req.query.url);
  if (!list) return res.status(400).json({ error: 'Playlist not found.' });
  const hit = playlistCache.get(list);
  if (hit && Date.now() - hit.t < 30 * 60 * 1000) return res.json(hit.data);
  // Quick way first: the music catalog's own playlist page (real song names, under a second).
  try {
    const data = await getPlaylistSongs(list);
    if (data.items.length) {
      playlistCache.set(list, { t: Date.now(), data });
      if (playlistCache.size > 100) playlistCache.delete(playlistCache.keys().next().value);
      return res.json(data);
    }
  } catch {}
  try {
    const out = await runYtDlpFast(tools, ['--flat-playlist', '-J', '--playlist-end', '300', '--', `https://www.youtube.com/playlist?list=${list}`], { timeout: 120000 });
    const j = JSON.parse(out);
    const items = (j.entries || [])
      .filter((e) => e && ID_RE.test(e.id) && !/^\[(private|deleted)/i.test(e.title || ''))
      .map((e) => ({
        id: e.id,
        kind: 'video',
        title: e.title || 'Untitled',
        channel: e.channel || e.uploader || '',
        duration: e.duration ?? null,
        thumbnail: `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`,
      }));
    const data = {
      id: list,
      title: j.title || 'Playlist',
      owner: j.channel || j.uploader || '',
      description: String(j.description || '').slice(0, 300),
      thumbnail: items[0] ? `https://i.ytimg.com/vi/${items[0].id}/hqdefault.jpg` : null,
      items,
    };
    playlistCache.set(list, { t: Date.now(), data });
    if (playlistCache.size > 100) playlistCache.delete(playlistCache.keys().next().value);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});

// ---------- streaming: play in Mantify's own player before (or without) downloading ----------
// yt-dlp finds the direct media link once (cached until it expires); the server then relays it
// to the app with seeking (HTTP Range) support. Audio for songs, a 360p MP4 for videos.
// The quick lookup (no JavaScript check) takes a few seconds; if the service refuses it or the link it
// gives is refused, that song is looked up the full way from then on.
// At most two lookups run at once (more only slow each other down). A song someone is waiting to
// hear goes to the front; songs looked up ahead of time wait their turn.
const lookups = { active: 0, max: 2, queue: [] };
function pumpLookups() {
  while (lookups.active < lookups.max && lookups.queue.length) {
    const job = lookups.queue.shift();
    job.started = true;
    lookups.active++;
    job
      .fn()
      .then(job.resolve, job.reject)
      .finally(() => {
        lookups.active--;
        pumpLookups();
      });
  }
}
function queueLookup(fn, urgent) {
  const job = { fn, started: false };
  job.promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
  if (urgent) lookups.queue.unshift(job);
  else lookups.queue.push(job);
  pumpLookups();
  return job;
}
function hurryLookup(job) {
  const i = lookups.queue.indexOf(job);
  if (i > 0) lookups.queue.unshift(...lookups.queue.splice(i, 1));
}

// Found links are kept in data/streams.json too, so a restart of the server does not mean looking
// every song up again (links stay valid for a few hours).
const STREAMS_FILE = path.join(HOME, 'data', 'streams.json');
const resolvers = {};
let streamsTimer = null;
function saveStreamsSoon() {
  clearTimeout(streamsTimer);
  streamsTimer = setTimeout(() => {
    const out = {};
    for (const [name, r] of Object.entries(resolvers)) out[name] = r.dump();
    fs.promises.mkdir(path.dirname(STREAMS_FILE), { recursive: true })
      .then(() => fs.promises.writeFile(STREAMS_FILE, JSON.stringify(out)))
      .catch(() => {});
  }, 3000);
}
function loadStreams() {
  try {
    const saved = JSON.parse(fs.readFileSync(STREAMS_FILE, 'utf8'));
    for (const [name, list] of Object.entries(saved)) resolvers[name]?.load(list);
  } catch {}
}

function makeResolver(name, format, typeOf, { quickFirst = true } = {}) {
  const cache = new Map();
  const pending = new Map(); // id -> { promise, job, urgent } (a batch shares one job)
  const needsFull = new Set();
  const toEntry = (j) => {
    if (!j.url) throw new Error('Nothing to play was found for this song.');
    if (j.is_live) throw new Error('Live streams cannot be played here.');
    const expireParam = Number(new URL(j.url).searchParams.get('expire')) * 1000;
    return {
      url: j.url,
      headers: j.http_headers || {},
      type: typeOf(j),
      http: String(j.protocol || 'https').startsWith('http'),
      expires: (expireParam || Date.now() + 3 * 3600e3) - 10 * 60e3,
    };
  };
  const remember = (id, entry) => {
    cache.delete(id);
    cache.set(id, entry);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    saveStreamsSoon();
    return entry;
  };
  const fresh = (id) => (cache.get(id)?.expires || 0) > Date.now();
  // ahead: looked up in advance (waits behind songs someone is about to hear).
  const resolve = (id, { full = false, ahead = false } = {}) => {
    if (fresh(id)) return Promise.resolve(cache.get(id));
    const waiting = pending.get(id);
    if (waiting) {
      if (!ahead) {
        waiting.urgent = true;
        hurryLookup(waiting.job);
      }
      return waiting.promise;
    }
    const args = ['-j', '--no-playlist', '-f', format, '--', watchUrl(id)];
    const quick = quickFirst && !full && !needsFull.has(id);
    const first = () => (quick ? runYtDlpFast(tools, args, { timeout: 90000 }) : runYtDlp(tools, args, { timeout: 90000, js: true }));
    // The service's bot check comes and goes (it answers bursts of lookups with it): one more try
    // the full way after a short pause usually gets through.
    const lookup = () =>
      first().catch(async (e) => {
        if (!isBotCheck(e.message)) throw e;
        await new Promise((r) => setTimeout(r, 2000));
        return runYtDlp(tools, args, { timeout: 90000, js: true });
      });
    const job = queueLookup(lookup, !ahead);
    const entry = { job, urgent: !ahead };
    entry.promise = job.promise
      .then((out) => remember(id, toEntry(JSON.parse(out))))
      .finally(() => pending.get(id) === entry && pending.delete(id));
    pending.set(id, entry);
    return entry.promise;
  };

  // Several songs in one yt-dlp run (the next songs in the queue, the top search results). Each song
  // is ready the moment yt-dlp prints it; songs the run could not get are then looked up one by one.
  resolve.many = (ids, { ahead = true } = {}) => {
    const todo = [...new Set(ids)].filter((id) => !fresh(id) && !pending.has(id)).slice(0, 6);
    const batch = todo.filter((id) => !needsFull.has(id));
    // Songs whose quick link was refused before go the full way, one by one (as does a lone song).
    for (const id of batch.length < 2 ? todo : todo.filter((id) => needsFull.has(id))) resolve(id, { ahead }).catch(() => {});
    if (batch.length < 2) return;
    const quick = quickFirst && quickAllowed(tools);
    const waiters = new Map(); // id -> { resolve, reject }
    const job = queueLookup(async () => {
      const err = await runYtDlpLines(tools, ['-j', '--no-playlist', '-f', format, '--', ...batch.map(watchUrl)], {
        js: !quick,
        timeout: (quick ? 30000 : 50000) + batch.length * 20000,
        onLine: (line) => {
          let j;
          try {
            j = JSON.parse(line);
          } catch {
            return;
          }
          const w = waiters.get(j.id);
          if (!w) return;
          waiters.delete(j.id);
          try {
            w.resolve(remember(j.id, toEntry(j)));
          } catch (e) {
            w.reject(e);
          }
        },
      });
      if (quick) quickFailed(err);
      return err;
    }, !ahead);
    const entries = new Map();
    for (const id of batch) {
      const entry = { job, urgent: !ahead };
      entry.promise = new Promise((res, rej) => waiters.set(id, { resolve: res, reject: rej }));
      entry.promise.catch(() => {}).finally(() => pending.get(id) === entry && pending.delete(id));
      pending.set(id, entry);
      entries.set(id, entry);
    }
    const leftovers = (err) => {
      const again = [];
      for (const [id, w] of waiters) {
        const said = new RegExp(`^ERROR: \\[youtube\\] ${id}: (.*)$`, 'm').exec(err || '');
        if (said && finalError(said[1])) w.reject(new Error(said[1]));
        else again.push(id);
        const entry = entries.get(id);
        if (pending.get(id) === entry) pending.delete(id);
      }
      // The quick way was answered with the bot check: the rest go the full way, still in one run.
      if (quick && !quickAllowed(tools) && again.length > 1) resolve.many(again, { ahead: !again.some((id) => entries.get(id).urgent) });
      for (const id of again) waiters.get(id).resolve(resolve(id, { ahead: !entries.get(id).urgent }));
      waiters.clear();
    };
    job.promise.then(leftovers, (e) => leftovers(e?.message));
  };

  resolve.forget = (id) => cache.delete(id);
  // The link from the quick lookup was refused: use the full lookup for this song from now on.
  resolve.refused = (id) => {
    cache.delete(id);
    needsFull.add(id);
    if (needsFull.size > 2000) needsFull.delete(needsFull.values().next().value);
  };
  resolve.dump = () => [...cache].filter(([, e]) => e.expires > Date.now());
  resolve.load = (list) => {
    for (const [id, e] of Array.isArray(list) ? list : []) if (ID_RE.test(id) && e?.url && e.expires > Date.now()) cache.set(id, e);
  };
  resolvers[name] = resolve;
  return resolve;
}

const resolveAudio = makeResolver('audio', 'ba[ext=m4a][protocol^=http]/ba[protocol^=http]/ba', (j) =>
  j.ext === 'm4a' || String(j.acodec).startsWith('mp4a') ? 'audio/mp4' : j.ext === 'webm' ? 'audio/webm' : 'audio/mpeg',
);
// Format 18 is the 360p MP4 with picture and sound in one file: it plays and seeks in any browser.
// The service only offers it after the JavaScript check, so videos skip the quick lookup.
const resolveVideo = makeResolver('video', '18/b[ext=mp4][height<=480][protocol^=http]/b[protocol^=http]/b', (j) => (j.ext === 'webm' ? 'video/webm' : 'video/mp4'), {
  quickFirst: false,
});
loadStreams();

async function relay(req, res, id, resolver, fallback) {
  if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad song id' });
  const abort = new AbortController();
  res.on('close', () => abort.abort());

  for (let attempt = 0; attempt < 2; attempt++) {
    let s;
    try {
      s = await resolver(id);
    } catch (err) {
      return res.status(502).json({ error: friendlyError(err.message) });
    }
    if (!s.http) return fallback(id, res, abort);
    // Always ask the media server for a byte range: a request without one is held to about
    // playback speed, while a ranged one comes at full speed (the app's look-ahead needs that).
    const wantRange = req.headers.range;
    let up;
    try {
      up = await fetch(s.url, { headers: { ...s.headers, Range: wantRange || 'bytes=0-' }, signal: abort.signal });
    } catch {
      if (abort.signal.aborted) return;
      resolver.forget(id);
      continue;
    }
    if (up.status === 403 || up.status === 404 || up.status === 410) {
      // The link expired or was refused: get a fresh one (the full way) and try again.
      resolver.refused(id);
      up.body?.cancel().catch(() => {});
      continue;
    }
    // The app asked for the whole file: answer as a normal (200) whole-file reply.
    const whole = !wantRange && up.status === 206;
    res.status(whole ? 200 : up.status);
    res.set({ 'Content-Type': s.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    for (const h of whole ? ['content-length'] : ['content-length', 'content-range']) {
      const v = up.headers.get(h);
      if (v) res.set(h, v);
    }
    if (!up.body) return res.end();
    return Readable.fromWeb(up.body)
      .on('error', () => res.destroy())
      .pipe(res);
  }
  if (!res.headersSent) res.status(502).json({ error: 'This song could not be streamed right now. Try again, or download it.' });
}

// Warm-up: the app looks songs up before they're played so they start at once: the next songs in
// the queue, the top search results, and a song you're pointing at or pressing (now=1: at the
// front of the line). /api/prepare?ids=a,b,c looks several up in one go.
function prepare(req, res) {
  const ids = (req.params.id ? [req.params.id] : String(req.query.ids || '').split(',')).filter((id) => ID_RE.test(id)).slice(0, 6);
  if (!ids.length) return res.status(400).end();
  (req.query.video === '1' ? resolveVideo : resolveAudio).many(ids, { ahead: req.query.now !== '1' });
  res.status(202).end();
}
app.get('/api/prepare', prepare);
app.get('/api/prepare/:id', prepare);

app.get('/api/stream/:id', (req, res) => relay(req, res, req.params.id, resolveAudio, streamTranscoded));
app.get('/api/video/:id', (req, res) => relay(req, res, req.params.id, resolveVideo, videoRemuxed));

function pipeline(args, ffArgs, res, abort, type) {
  res.set({ 'Content-Type': type, 'Cache-Control': 'no-store' });
  const yt = spawn(tools.ytdlp, [...tools.baseArgs, ...tools.jsArgs, '--no-playlist', '-q', ...args], { windowsHide: true });
  const ff = spawn(tools.ffmpegBin, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', ...ffArgs, 'pipe:1'], { windowsHide: true });
  yt.stdout.on('error', () => {});
  ff.stdin.on('error', () => {});
  yt.stdout.pipe(ff.stdin);
  ff.stdout.pipe(res);
  const stop = () => {
    for (const c of [yt, ff]) if (c.exitCode === null) c.kill();
  };
  abort.signal.addEventListener('abort', stop);
  ff.on('close', () => res.end());
}

// Rare fallbacks when only a segmented stream is offered (no seeking in these).
function streamTranscoded(id, res, abort) {
  pipeline(['-f', 'ba/b', '-o', '-', '--', watchUrl(id)], ['-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3'], res, abort, 'audio/mpeg');
}
function videoRemuxed(id, res, abort) {
  pipeline(['-f', 'b[height<=480]/b', '-o', '-', '--', watchUrl(id)], ['-c', 'copy', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4'], res, abort, 'video/mp4');
}

// Same-origin copy of the cover picture, so the app can store it and read its colours.
app.get('/api/thumb/:id', async (req, res) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return res.status(400).end();
  for (const name of ['maxresdefault', 'hq720', 'hqdefault', 'mqdefault']) {
    try {
      const r = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
      return res.send(Buffer.from(await r.arrayBuffer()));
    } catch {}
  }
  res.status(404).end();
});

// Same-origin copy of any cover art URL from the music service (for colours / offline covers).
app.get('/api/art', async (req, res) => {
  const url = String(req.query.u || '');
  if (!/^https:\/\/(i\.ytimg\.com|yt3\.googleusercontent\.com|lh3\.googleusercontent\.com|yt3\.ggpht\.com)\//.test(url)) return res.status(400).end();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return res.status(404).end();
    res.set({ 'Content-Type': r.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    res.status(404).end();
  }
});

// Slot limiter so several devices converting at once don't overload the computer.
let active = 0;
const waiters = [];
const acquire = () => (active < MAX_ACTIVE ? (active++, Promise.resolve()) : new Promise((resolve) => waiters.push(resolve)));
const release = () => {
  const next = waiters.shift();
  if (next) next();
  else active--;
};

const files = new Map(); // fileId -> { path, name, tags, timer }
const converted = new Map(); // videoId -> fileId (re-downloads are instant)

function registerFile(fileId, filePath, name, tags, cacheKey) {
  const timer = setTimeout(() => {
    fs.rmSync(filePath, { force: true });
    files.delete(fileId);
    if (converted.get(cacheKey) === fileId) converted.delete(cacheKey);
  }, FILE_TTL);
  files.set(fileId, { path: filePath, name, tags, timer });
  converted.set(cacheKey, fileId);
}

// Server-Sent Events: streams progress while the song downloads and converts.
app.get('/api/convert', async (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event, data) => !res.writableEnded && res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const fail = (error) => {
    send('fail', { error });
    res.end();
  };

  const id = extractId(req.query.id || req.query.url);
  if (!id) return fail('Song not found.');
  if (!tools.ffmpeg) return fail('ffmpeg is not installed on the server, so MP3 conversion is not possible.');
  const q = req.query;
  const hints = {
    kind: q.kind === 'song' ? 'song' : 'video',
    title: String(q.title || '').slice(0, 300),
    artist: String(q.artist || '').slice(0, 200),
    channel: String(q.channel || '').slice(0, 200),
    album: String(q.album || '').slice(0, 200),
    cover: String(q.cover || ''),
    duration: Number(q.duration) || null,
  };
  // Logged-in users also get a copy saved in their account.
  const keep = (mp3) => (q.t && q.key ? accounts.keepFile(String(q.t), String(q.key), mp3) : false);

  const cachedId = converted.get(id);
  const cached = cachedId && files.get(cachedId);
  if (cached && fs.existsSync(cached.path)) {
    const cloud = keep(cached.path);
    send('done', { fileId: cachedId, name: cached.name, size: fs.statSync(cached.path).size, meta: { id, ...cached.tags, duration: hints.duration, bitrate: BITRATE }, cloud, cached: true });
    return res.end();
  }

  let closed = false;
  const children = new Set();
  const ping = setInterval(() => !res.writableEnded && res.write(': ping\n\n'), 15000);
  res.on('close', () => {
    closed = true;
    clearInterval(ping);
    for (const c of children) if (c.exitCode === null) c.kill();
  });

  send('progress', { phase: 'queued' });
  await acquire();
  if (closed) return release();
  send('progress', { phase: 'preparing' });

  if (!hints.title) {
    try {
      const o = await oembed(id);
      hints.title = o.title;
      hints.channel = o.channel;
    } catch {}
  }

  const fileId = crypto.randomUUID();
  const t0 = Date.now();
  try {
    const { path: mp3, tags } = await convertToMp3({
      tools,
      id,
      bitrate: BITRATE,
      outBase: path.join(TMP, fileId),
      hints,
      send,
      track: (c) => children.add(c),
    });
    if (closed) return fs.rmSync(mp3, { force: true });
    const name = `${safeName(`${tags.artist} - ${tags.title}`)}.mp3`;
    registerFile(fileId, mp3, name, tags, id);
    const cloud = keep(mp3);
    console.log(`[convert] ${id} "${tags.artist} - ${tags.title}" ${BITRATE}k in ${((Date.now() - t0) / 1000).toFixed(1)}s${cloud ? ' (saved to account)' : ''}`);
    send('done', { fileId, name, size: fs.statSync(mp3).size, meta: { id, ...tags, duration: hints.duration, bitrate: BITRATE }, cloud });
    res.end();
  } catch (err) {
    if (!closed) {
      console.error('[convert]', id, err.message);
      fail(err.message);
    }
  } finally {
    release();
  }
});

app.get('/api/file/:fileId', (req, res) => {
  const f = files.get(req.params.fileId);
  if (!f || !fs.existsSync(f.path)) return res.status(404).json({ error: 'This file has expired. Download the song again.' });
  res.download(f.path, f.name);
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ---------- phone setup (HTTPS certificate) ----------
app.get('/mantify-ca.crt', (req, res) => {
  if (!tls) return res.status(404).send('HTTPS is turned off.');
  res.set({ 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="mantify-ca.crt"' });
  res.send(tls.caDer);
});
app.get('/phone', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.send(phonePage({ secure: req.secure, urls: urls(), httpsEnabled: Boolean(tls), httpsPort: HTTPS_PORT, apkUrl: APK_URL, appAddresses: lanAddresses().map((ip) => `${ip}:${PORT}`) }));
});

// ---------- Vue app ----------
if (fs.existsSync(DIST)) {
  app.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(DIST, { index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST, 'index.html'));
  });
} else {
  app.get('/', (req, res) => res.send('Mantify API is running. Build the app with <code>npm run build</code>, or use <code>npm run dev</code>.'));
}

const listening = app.listen(PORT, HOST, (e) => {
  if (e) return;
  process.send?.('ready'); // the Windows app waits for this
  const u = urls();
  console.log('\n  Mantify is running');
  console.log(`    On this computer:          http://localhost:${PORT}`);
  if (u.https.length) {
    console.log('    On your phone (works offline, recommended):');
    for (const x of u.https) console.log(`                               ${x}`);
    console.log(`    First time on a phone? Open http://${lanAddresses()[0] || 'YOUR-PC-IP'}:${PORT}/phone for the 1-minute setup.`);
  } else {
    for (const x of u.http.slice(1)) console.log(`    On your phone (same Wi-Fi): ${x}`);
  }
  const lan = HOST === '127.0.0.1' ? [] : lanAddresses();
  if (lan.length) {
    console.log(`    Android app (same Wi-Fi):   server address ${lan.map((ip) => `${ip}:${PORT}`).join('  or  ')}`);
    console.log(`    Get the Android app:        ${APK_URL}`);
  }
  console.log('');
});

if (process.env.MANTIFY_HOME) {
  // Inside the Windows app: the address is taken (98), and it ends together with the app.
  listening.on('error', (e) => process.exit(e.code === 'EADDRINUSE' ? 98 : 1));
  process.on('disconnect', () => process.exit());
}

if (tls) {
  https
    .createServer({ key: tls.key, cert: tls.cert }, app)
    .on('error', (e) => console.warn('[mantify] HTTPS server error:', e.message))
    .listen(HTTPS_PORT, '0.0.0.0');
}

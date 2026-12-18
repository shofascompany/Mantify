// Mantify server: YouTube search, MP3 conversion, HTTPS for phones, and the built Vue app.
import express from 'express';
import https from 'node:https';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, resolveTools, runYtDlp, friendlyError } from './tools.js';
import { searchSongs, searchVideos, suggest, oembed, warmUp } from './youtube.js';
import { convertToMp3 } from './convert.js';
import { ensureCerts, lanAddresses } from './certs.js';
import { phonePage } from './phone-page.js';

const PORT = Number(process.env.PORT) || 5000;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 5443;
const USE_HTTPS = process.env.HTTPS !== '0';
const DIST = path.join(ROOT, 'dist');
const TMP = path.join(os.tmpdir(), 'mantify');
const MAX_ACTIVE = 2; // conversions at the same time (all devices together)
const FILE_TTL = 30 * 60 * 1000; // converted files are kept 30 minutes
const BITRATES = [128, 192, 256, 320];
const ID_RE = /^[A-Za-z0-9_-]{11}$/;

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const tools = await resolveTools();
console.log(`[mantify] yt-dlp ${tools.ytdlpVersion}`);
if (!tools.ffmpeg) console.warn('[mantify] WARNING: ffmpeg not found. MP3 conversion will fail until it is installed.');
warmUp();

let tls = null;
if (USE_HTTPS) {
  try {
    tls = ensureCerts(path.join(ROOT, 'certs'));
  } catch (e) {
    console.warn('[mantify] HTTPS disabled:', e.message);
  }
}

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
  try {
    const u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    if (!/(^|\.)youtube\.com$|^youtu\.be$/.test(u.hostname)) return null;
    const list = u.searchParams.get('list');
    return list && /^[\w-]{10,}$/.test(list) ? list : null;
  } catch {
    return null;
  }
}

const safeName = (s) =>
  String(s || 'track').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'track';

function urls() {
  const ips = lanAddresses();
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
    res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Expose-Headers': 'Content-Length, Content-Disposition' });
    if (req.method === 'OPTIONS') {
      res.set({ 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Private-Network': 'true' });
      return res.sendStatus(204);
    }
  }
  next();
});

// ---------- API ----------
app.get('/api/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, ytdlp: tools.ytdlpVersion, ffmpeg: Boolean(tools.ffmpeg), urls: urls(), secure: req.secure });
});

const searchCache = new Map();
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 200);
  const type = req.query.type === 'videos' ? 'videos' : 'songs';
  if (!q) return res.status(400).json({ error: 'Type something to search for.' });
  const key = `${type}:${q.toLowerCase()}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.t < 30 * 60 * 1000) return res.json(hit.data);
  try {
    let results = type === 'songs' ? await searchSongs(q) : await searchVideos(q);
    if (!results.length && type === 'videos') results = await searchWithYtDlp(q);
    const data = { query: q, type, results };
    searchCache.set(key, { t: Date.now(), data });
    if (searchCache.size > 300) searchCache.delete(searchCache.keys().next().value);
    res.json(data);
  } catch (err) {
    console.error('[search]', type, err.message);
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
  const out = await runYtDlp(tools, ['--flat-playlist', '-J', `ytsearch20:${q}`], { timeout: 45000 });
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
  const id = extractId(req.query.url);
  if (!id) return res.status(400).json({ error: "That doesn't look like a YouTube link." });
  const base = { id, kind: 'video', duration: null, thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
  try {
    return res.json({ ...base, ...(await oembed(id)) });
  } catch {}
  try {
    const j = JSON.parse(await runYtDlp(tools, ['-J', '--no-playlist', '--skip-download', '--', `https://www.youtube.com/watch?v=${id}`], { timeout: 60000 }));
    res.json({ ...base, title: j.title, channel: j.channel || j.uploader || '', duration: j.duration ?? null });
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});

// Expands a playlist / album link into its songs.
app.get('/api/playlist', async (req, res) => {
  const list = extractPlaylist(String(req.query.url || ''));
  if (!list) return res.status(400).json({ error: "That doesn't look like a YouTube playlist link." });
  try {
    const out = await runYtDlp(tools, ['--flat-playlist', '-J', '--playlist-end', '200', '--', `https://www.youtube.com/playlist?list=${list}`], { timeout: 90000 });
    const j = JSON.parse(out);
    const items = (j.entries || [])
      .filter((e) => e && ID_RE.test(e.id))
      .map((e) => ({
        id: e.id,
        kind: 'video',
        title: e.title || 'Untitled',
        channel: e.channel || e.uploader || '',
        duration: e.duration ?? null,
        thumbnail: `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`,
      }));
    res.json({ title: j.title || 'Playlist', items });
  } catch (err) {
    res.status(502).json({ error: friendlyError(err.message) });
  }
});

// ---------- streaming: listen in Mantify's own player before (or without) downloading ----------
// yt-dlp finds the audio's direct link once (cached until YouTube expires it); the server then
// relays the audio to the app with seeking (HTTP Range) support.
const streams = new Map(); // videoId -> { url, headers, type, expires, http }
const resolving = new Map();

function resolveStream(id) {
  const hit = streams.get(id);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit);
  if (resolving.has(id)) return resolving.get(id);
  const p = runYtDlp(tools, ['-j', '--no-playlist', '-f', 'ba[ext=m4a][protocol^=http]/ba[protocol^=http]/ba', '--', `https://www.youtube.com/watch?v=${id}`], { timeout: 60000 })
    .then((out) => {
      const j = JSON.parse(out);
      if (!j.url) throw new Error('No audio found for this video.');
      if (j.is_live) throw new Error('Live streams cannot be played here.');
      const expireParam = Number(new URL(j.url).searchParams.get('expire')) * 1000;
      const entry = {
        url: j.url,
        headers: j.http_headers || {},
        type: j.ext === 'm4a' || String(j.acodec).startsWith('mp4a') ? 'audio/mp4' : j.ext === 'webm' ? 'audio/webm' : 'audio/mpeg',
        http: String(j.protocol || 'https').startsWith('http'),
        expires: (expireParam || Date.now() + 3 * 3600e3) - 10 * 60e3,
      };
      streams.set(id, entry);
      if (streams.size > 300) streams.delete(streams.keys().next().value);
      return entry;
    })
    .finally(() => resolving.delete(id));
  resolving.set(id, p);
  return p;
}

// Warm-up: lets the app prepare the next song in the queue so it starts instantly.
app.get('/api/prepare/:id', (req, res) => {
  if (!ID_RE.test(req.params.id)) return res.status(400).end();
  resolveStream(req.params.id).catch(() => {});
  res.status(202).end();
});

app.get('/api/stream/:id', async (req, res) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad video id' });
  const abort = new AbortController();
  res.on('close', () => abort.abort());

  for (let attempt = 0; attempt < 2; attempt++) {
    let s;
    try {
      s = await resolveStream(id);
    } catch (err) {
      return res.status(502).json({ error: friendlyError(err.message) });
    }
    if (!s.http) return streamTranscoded(id, res, abort);
    let up;
    try {
      up = await fetch(s.url, { headers: { ...s.headers, ...(req.headers.range ? { Range: req.headers.range } : {}) }, signal: abort.signal });
    } catch {
      if (abort.signal.aborted) return;
      streams.delete(id);
      continue;
    }
    if (up.status === 403 || up.status === 404 || up.status === 410) {
      // The link expired or was refused: get a fresh one and try again.
      streams.delete(id);
      up.body?.cancel().catch(() => {});
      continue;
    }
    res.status(up.status);
    res.set({
      'Content-Type': s.type,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    });
    for (const h of ['content-length', 'content-range']) {
      const v = up.headers.get(h);
      if (v) res.set(h, v);
    }
    if (!up.body) return res.end();
    return Readable.fromWeb(up.body)
      .on('error', () => res.destroy())
      .pipe(res);
  }
  if (!res.headersSent) res.status(502).json({ error: 'YouTube refused to stream this song. Try downloading it instead.' });
});

// Rare fallback when YouTube only offers a segmented stream: convert to MP3 on the fly (no seeking).
function streamTranscoded(id, res, abort) {
  res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' });
  const yt = spawn(tools.ytdlp, [...tools.baseArgs, '--no-playlist', '-q', '-f', 'ba/b', '-o', '-', '--', `https://www.youtube.com/watch?v=${id}`], { windowsHide: true });
  const ff = spawn(tools.ffmpegBin, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', 'pipe:1'], { windowsHide: true });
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

// Same-origin copy of the YouTube thumbnail, so the app can store it as cover art.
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
const converted = new Map(); // `${videoId}:${bitrate}` -> fileId (re-downloads are instant)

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

  const id = extractId(req.query.url);
  if (!id) return fail("That doesn't look like a YouTube link.");
  if (!tools.ffmpeg) return fail('ffmpeg is not installed on the server, so MP3 conversion is not possible.');
  const bitrate = BITRATES.includes(Number(req.query.bitrate)) ? Number(req.query.bitrate) : 320;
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

  const cacheKey = `${id}:${bitrate}`;
  const cachedId = converted.get(cacheKey);
  const cached = cachedId && files.get(cachedId);
  if (cached && fs.existsSync(cached.path)) {
    send('done', { fileId: cachedId, name: cached.name, size: fs.statSync(cached.path).size, meta: { id, ...cached.tags, duration: hints.duration, bitrate }, cached: true });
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
      bitrate,
      outBase: path.join(TMP, fileId),
      hints,
      send,
      track: (c) => children.add(c),
    });
    if (closed) return fs.rmSync(mp3, { force: true });
    const name = `${safeName(`${tags.artist} - ${tags.title}`)}.mp3`;
    registerFile(fileId, mp3, name, tags, cacheKey);
    console.log(`[convert] ${id} "${tags.artist} - ${tags.title}" ${bitrate}k in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    send('done', { fileId, name, size: fs.statSync(mp3).size, meta: { id, ...tags, duration: hints.duration, bitrate } });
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
  if (!f || !fs.existsSync(f.path)) return res.status(404).json({ error: 'This file has expired. Convert it again.' });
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
  res.send(phonePage({ secure: req.secure, urls: urls(), httpsEnabled: Boolean(tls), httpsPort: HTTPS_PORT }));
});

// ---------- Vue app ----------
if (fs.existsSync(DIST)) {
  app.get('/sw.js', (req, res) => {
    res.set({ 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });
    res.sendFile(path.join(DIST, 'sw.js'));
  });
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

app.listen(PORT, '0.0.0.0', () => {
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
  console.log('');
});

if (tls) {
  https
    .createServer({ key: tls.key, cert: tls.cert }, app)
    .on('error', (e) => console.warn('[mantify] HTTPS server error:', e.message))
    .listen(HTTPS_PORT, '0.0.0.0');
}

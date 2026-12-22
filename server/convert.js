// Song -> MP3. yt-dlp streams the audio straight into ffmpeg, so downloading and
// converting happen at the same time. A final quick pass writes clean tags + square cover art.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { lastError, friendlyError, finalError, quickAllowed, quickFailed } from './tools.js';

const LIVE_ERROR = 'This is a live stream or has no audio, so it cannot be converted.';
const DL_TEMPLATE =
  'download:@@DL %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s';

// ---------- titles ----------
const NOISE =
  /\s*[([](?:official\s*)?(?:music\s*|lyrics?\s*|audio\s*|hd\s*|4k\s*|hq\s*|visuali[sz]er\s*|video\s*|clip\s*|explicit\s*|remastered\s*|\d{4}\s*)+[)\]]\s*/gi;
export const cleanArtist = (s) => String(s || '').replace(/\s+-\s+Topic$/i, '').replace(/VEVO$/i, '').trim();
export function cleanTitle(title) {
  return String(title || '')
    .replace(NOISE, ' ')
    .replace(/\s*\|\s*official.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}
export function splitArtistTitle(rawTitle, fallbackArtist) {
  const t = cleanTitle(rawTitle);
  const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: fallbackArtist || 'Unknown artist', title: t || rawTitle || 'Untitled' };
}

/**
 * The tags written into the file, exactly as the catalog labels the song:
 * the exact title, and the artist (songs) or channel name (videos), unchanged.
 */
export function tagsFor(hints) {
  const one = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  const artist = hints.kind === 'song' ? hints.artist || hints.channel : hints.channel || hints.artist;
  return { title: one(hints.title) || 'Untitled', artist: one(artist) || 'Unknown artist', album: one(hints.album) };
}

// ---------- helpers ----------
function onLines(stream, fn) {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (d) => {
    buf += d;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    lines.forEach(fn);
  });
}

function run(cmd, args, track) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true });
    track(child);
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => resolve({ code: -1, err: e.message }));
    child.on('close', (code) => resolve({ code, err }));
  });
}

const fileOk = (p, min = 8000) => {
  try {
    return fs.statSync(p).size >= min;
  } catch {
    return false;
  }
};

/** Progress parser shared by both download modes. */
function progressReporter(send, duration) {
  let last = 0;
  let dlPct = 0;
  let encPct = 0;
  const emit = (force, extra = {}) => {
    const now = Date.now();
    if (!force && now - last < 300) return;
    last = now;
    send('progress', { phase: 'downloading', pct: Math.max(dlPct, encPct), ...extra });
  };
  return {
    ytLine(line) {
      if (!line.startsWith('@@DL ')) return false;
      const [done, total, estimate, speed, eta] = line
        .slice(5)
        .split(' ')
        .map((v) => (v === 'NA' || v === 'None' ? null : Number(v)));
      const size = total || estimate;
      if (size) dlPct = Math.min(1, done / size);
      emit(dlPct >= 1, { speed, eta });
      return true;
    },
    ffLine(line) {
      // ffmpeg -progress output: out_time_us=12345678
      const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
      if (m && duration) {
        encPct = Math.min(1, Number(m[1]) / 1e6 / duration);
        emit(false);
      }
    },
  };
}

function encodeArgs(input, bitrate, out) {
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    ...(input === 'pipe:0' ? [] : ['-nostdin']),
    '-i', input,
    '-vn', '-map_metadata', '-1',
    '-c:a', 'libmp3lame', '-b:a', `${bitrate}k`,
    '-progress', 'pipe:1',
    '-f', 'mp3', out,
  ];
}

// js: let yt-dlp solve the site's JavaScript check too (slower; only when the quick way is refused).
const ytArgs = (tools, js) => [...tools.baseArgs, ...(js ? tools.jsArgs : [])];

// Mode 1 (fast): yt-dlp -> stdout -> ffmpeg stdin.
function pipeMode({ tools, url, bitrate, raw, reporter, track, js }) {
  return new Promise((resolve) => {
    const yt = spawn(
      tools.ytdlp,
      [...ytArgs(tools, js), '--no-playlist', '--newline', '--concurrent-fragments', '5', '-f', 'ba/b', '--match-filter', '!is_live', '--progress-template', DL_TEMPLATE, '-o', '-', '--', url],
      { windowsHide: true },
    );
    const ff = spawn(tools.ffmpegBin, encodeArgs('pipe:0', bitrate, raw), { windowsHide: true });
    track(yt);
    track(ff);
    yt.stdout.on('error', () => {});
    ff.stdin.on('error', () => {}); // EPIPE if ffmpeg stops early
    yt.stdout.pipe(ff.stdin);

    let ytErr = '';
    let ffErr = '';
    onLines(yt.stderr, (l) => {
      if (!reporter.ytLine(l)) ytErr += `${l}\n`;
    });
    onLines(ff.stdout, (l) => reporter.ffLine(l));
    ff.stderr.on('data', (d) => (ffErr += d));

    let ytCode;
    let ffCode;
    const finish = () => {
      if (ytCode === undefined || ffCode === undefined) return;
      if (ytCode === 0 && ffCode === 0 && fileOk(raw)) return resolve({ ok: true });
      if (/does not pass filter/i.test(ytErr)) return resolve({ ok: false, retry: false, error: LIVE_ERROR });
      const ytError = lastError(ytErr);
      if (ytError) return resolve({ ok: false, retry: false, error: ytError }); // YouTube-side problem: retrying won't help
      if (ffCode !== 0 || ytCode !== 0) return resolve({ ok: false, retry: true, error: ffErr.trim().split('\n').pop() || 'Conversion failed' });
      resolve({ ok: false, retry: false, error: LIVE_ERROR });
    };
    yt.on('error', (e) => {
      ytCode = -1;
      ytErr += e.message;
      ff.stdin.end();
      finish();
    });
    ff.on('error', (e) => {
      ffCode = -1;
      ffErr += e.message;
      finish();
    });
    yt.on('close', (c) => {
      ytCode ??= c;
      finish();
    });
    ff.on('close', (c) => {
      ffCode ??= c;
      if (c !== 0 && yt.exitCode === null) yt.kill();
      finish();
    });
  });
}

// Mode 2 (fallback): download the audio file first, then convert it.
async function fileMode({ tools, url, bitrate, outBase, raw, reporter, track, js }) {
  const dir = path.dirname(outBase);
  const prefix = `${path.basename(outBase)}.src.`;
  const dl = await new Promise((resolve) => {
    const yt = spawn(
      tools.ytdlp,
      [...ytArgs(tools, js), '--no-playlist', '--newline', '--no-part', '--concurrent-fragments', '5', '-f', 'ba/b', '--match-filter', '!is_live', '--progress-template', DL_TEMPLATE, '-o', `${outBase}.src.%(ext)s`, '--', url],
      { windowsHide: true },
    );
    track(yt);
    let err = '';
    onLines(yt.stdout, (l) => reporter.ytLine(l));
    onLines(yt.stderr, (l) => {
      if (!reporter.ytLine(l)) err += `${l}\n`;
    });
    yt.on('error', (e) => resolve({ code: -1, err: e.message }));
    yt.on('close', (code) => resolve({ code, err }));
  });
  const src = fs.readdirSync(dir).find((f) => f.startsWith(prefix));
  if (/does not pass filter/i.test(dl.err)) return { ok: false, error: LIVE_ERROR };
  if (dl.code !== 0 || !src) return { ok: false, error: lastError(dl.err) || 'Download failed' };
  const srcPath = path.join(dir, src);
  const enc = await new Promise((resolve) => {
    const ff = spawn(tools.ffmpegBin, encodeArgs(srcPath, bitrate, raw), { windowsHide: true });
    track(ff);
    let err = '';
    onLines(ff.stdout, (l) => reporter.ffLine(l));
    ff.stderr.on('data', (d) => (err += d));
    ff.on('error', (e) => resolve({ code: -1, err: e.message }));
    ff.on('close', (code) => resolve({ code, err }));
  });
  fs.rmSync(srcPath, { force: true });
  if (enc.code !== 0 || !fileOk(raw)) return { ok: false, error: enc.err.trim().split('\n').pop() || 'Conversion failed' };
  return { ok: true };
}

/** Downloads the best cover: YouTube Music square art first, then the video thumbnail. */
export async function fetchCover(id, hintUrl, dest) {
  const list = [];
  if (hintUrl && /^https:\/\/(yt3|lh3)\.googleusercontent\.com\//.test(hintUrl)) list.push({ url: hintUrl, letterbox: false });
  for (const name of ['maxresdefault', 'hq720']) list.push({ url: `https://i.ytimg.com/vi/${id}/${name}.jpg`, letterbox: false });
  for (const name of ['sddefault', 'hqdefault']) list.push({ url: `https://i.ytimg.com/vi/${id}/${name}.jpg`, letterbox: true });
  for (const c of list) {
    try {
      const r = await fetch(c.url, { headers: { accept: 'image/jpeg,image/*' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 2000) continue;
      fs.writeFileSync(dest, buf);
      return { path: dest, letterbox: c.letterbox };
    } catch {}
  }
  return null;
}

/** Writes title/artist/album and a square cover into the MP3 (audio is copied, not re-encoded). */
export async function writeTags(ffmpegBin, raw, cover, out, tags, track) {
  const base = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
  const meta = ['-metadata', `title=${tags.title}`, '-metadata', `artist=${tags.artist}`, '-metadata', `album=${tags.album || ''}`, '-metadata', 'comment=Mantify'];
  if (cover) {
    const square = "crop='min(iw,ih)':'min(iw,ih)',scale='min(600,iw)':'min(600,ih)'";
    const vf = cover.letterbox ? `crop=iw:iw*9/16,${square}` : square;
    const r = await run(
      ffmpegBin,
      [
        ...base, '-i', raw, '-i', cover.path,
        '-map', '0:a', '-map', '1:v',
        '-c:a', 'copy', '-c:v', 'mjpeg', '-q:v', '2', '-vf', vf,
        '-disposition:v:0', 'attached_pic', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)',
        '-id3v2_version', '3', ...meta, out,
      ],
      track,
    );
    if (r.code === 0 && fileOk(out)) return true;
  }
  const r = await run(ffmpegBin, [...base, '-i', raw, '-map', '0:a', '-c:a', 'copy', '-id3v2_version', '3', ...meta, out], track);
  if (r.code === 0 && fileOk(out)) return true;
  fs.copyFileSync(raw, out);
  return false;
}

/**
 * Full conversion. Returns { path, tags } or throws an Error with a friendly message.
 * hints: { kind: 'song'|'video', title, artist, channel, album, cover, duration }
 */
export async function convertToMp3({ tools, id, bitrate, outBase, hints, send, track }) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const raw = `${outBase}.raw.mp3`;
  const out = `${outBase}.mp3`;
  const coverPromise = fetchCover(id, hints.cover, `${outBase}.jpg`);
  const reporter = progressReporter(send, hints.duration);

  // Quick way first (starts in a few seconds); the full way only if the service refuses it.
  let js = !quickAllowed(tools);
  let result = await pipeMode({ tools, url, bitrate, raw, reporter, track, js });
  if (!result.ok && !js && result.error !== LIVE_ERROR && !finalError(result.error)) {
    console.warn('[convert] quick download refused, retrying the full way:', result.error);
    quickFailed(result.error);
    send('progress', { phase: 'preparing' });
    fs.rmSync(raw, { force: true });
    js = true;
    result = await pipeMode({ tools, url, bitrate, raw, reporter, track, js });
  }
  if (!result.ok && result.retry) {
    console.warn('[convert] pipe mode failed, retrying with file mode:', result.error);
    send('progress', { phase: 'preparing' });
    fs.rmSync(raw, { force: true });
    result = await fileMode({ tools, url, bitrate, outBase, raw, reporter, track, js });
  }
  if (!result.ok) {
    fs.rmSync(raw, { force: true });
    throw new Error(friendlyError(result.error));
  }

  send('progress', { phase: 'tagging' });
  const tags = tagsFor(hints);
  const cover = await coverPromise;
  await writeTags(tools.ffmpegBin, raw, cover, out, tags, track);
  fs.rmSync(raw, { force: true });
  if (cover) fs.rmSync(cover.path, { force: true });
  return { path: out, tags };
}

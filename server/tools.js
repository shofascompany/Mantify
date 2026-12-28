// Locates (or downloads) the yt-dlp and ffmpeg programs the server needs.
import { spawn as start, spawnSync } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Where Mantify keeps its own files. In the Windows app (desktop/) the program's folder can't be written to. */
export const HOME = process.env.MANTIFY_HOME || ROOT;
export const BIN_DIR = path.join(HOME, 'bin');

const isWin = process.platform === 'win32';
const LOCAL_YTDLP = path.join(BIN_DIR, isWin ? 'yt-dlp.exe' : 'yt-dlp');
// Windows: the "folder" build starts in ~1 s; the single-file build unpacks itself on every run
// (5-15 s on many PCs), which made every song wait.
// Each release goes in its own folder (bin/yt-dlp_win-<version>), because this build cannot update
// itself and its files cannot be replaced while a song is using them.
const WIN_DIR_RE = /^yt-dlp_win-(\d+(?:\.\d+)*)$/;
const WIN_CHECK_STAMP = path.join(BIN_DIR, '.yt-dlp_win-checked');
const verParts = (v) => String(v).split('.').map(Number);
const newer = (a, b) => {
  const x = verParts(a), y = verParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

/** Installed folder builds, newest first: [{ version, exe, dir }]. */
function winDirBuilds() {
  let names = [];
  try { names = fs.readdirSync(BIN_DIR); } catch {}
  return names
    .map((n) => ({ m: WIN_DIR_RE.exec(n), dir: path.join(BIN_DIR, n) }))
    .filter((b) => b.m && fs.existsSync(path.join(b.dir, 'yt-dlp.exe')))
    .map((b) => ({ version: b.m[1], dir: b.dir, exe: path.join(b.dir, 'yt-dlp.exe') }))
    .sort((a, b) => (newer(a.version, b.version) ? -1 : newer(b.version, a.version) ? 1 : 0));
}

/** Older folder builds are removed once nothing runs from them (a failure just means "next time"). */
function removeOldWinDirs(keepExe) {
  for (const b of winDirBuilds()) {
    if (b.exe === keepExe) continue;
    try { fs.rmSync(b.dir, { recursive: true, force: true }); } catch {}
  }
}

/** Downloads the fast Windows folder build (or a newer release of it), then switches tools over to it. */
async function installWinDir(tools, log, quiet = false) {
  const stamp = Date.now();
  const zip = path.join(BIN_DIR, `yt-dlp_win-${stamp}.zip.part`);
  const tmp = path.join(BIN_DIR, `yt-dlp_win.tmp-${stamp}`);
  try {
    if (!quiet) log('[mantify] Getting the faster downloader build (one time, in the background)...');
    const res = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_win.zip', { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    fs.mkdirSync(tmp, { recursive: true });
    const r = spawnSync('tar', ['-xf', zip, '-C', tmp], { windowsHide: true, timeout: 120000 });
    const exe = path.join(tmp, 'yt-dlp.exe');
    if (r.status !== 0 || !fs.existsSync(exe)) throw new Error('could not unpack it');
    const v = version(exe);
    if (!v || !/^\d+(\.\d+)*$/.test(v)) throw new Error('it would not start');
    const dir = path.join(BIN_DIR, `yt-dlp_win-${v}`);
    if (!fs.existsSync(path.join(dir, 'yt-dlp.exe'))) fs.renameSync(tmp, dir);
    if (tools.ytdlpVersion !== v) {
      tools.ytdlp = path.join(dir, 'yt-dlp.exe');
      tools.ytdlpVersion = v;
      log(`[mantify] ${quiet ? 'Downloader updated' : 'Faster downloader ready'} (${v}).`);
    }
    removeOldWinDirs(tools.ytdlp);
  } catch (e) {
    log(`[mantify] Could not get the ${quiet ? 'downloader update' : 'faster downloader build'} (${e.message}).`);
  } finally {
    fs.rmSync(zip, { force: true });
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}

/** Every 2 days, look for a newer release of the folder build (in the background). */
async function updateWinDirIfStale(tools, log) {
  try {
    if (Date.now() - fs.statSync(WIN_CHECK_STAMP).mtimeMs < 2 * 24 * 3600 * 1000) return;
  } catch {}
  try { fs.writeFileSync(WIN_CHECK_STAMP, new Date().toISOString()); } catch {}
  try {
    // The "latest" page redirects to /tag/<version>; no API key or account needed.
    const res = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest', { redirect: 'manual' });
    const tag = (res.headers.get('location') || '').split('/tag/')[1];
    if (tag && newer(tag, tools.ytdlpVersion)) await installWinDir(tools, log, true);
  } catch {}
}

function version(cmd, args = ['--version']) {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 30000, windowsHide: true });
    return r.status === 0 ? (r.stdout || '').trim().split('\n')[0] : null;
  } catch {
    return null;
  }
}

function ytdlpAsset() {
  if (isWin) return 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

export async function downloadYtDlp(log = console.log) {
  fs.mkdirSync(BIN_DIR, { recursive: true });
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${ytdlpAsset()}`;
  log(`[mantify] Downloading yt-dlp (one time) from ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`yt-dlp download failed: HTTP ${res.status}`);
  const tmp = LOCAL_YTDLP + '.part';
  fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  if (!isWin) fs.chmodSync(tmp, 0o755);
  fs.renameSync(tmp, LOCAL_YTDLP);
  log('[mantify] yt-dlp downloaded.');
  return LOCAL_YTDLP;
}

// YouTube changes often, so keep our own copy of yt-dlp fresh (at most once every 2 days).
function updateIfStale(bin, log) {
  try {
    const age = Date.now() - fs.statSync(bin).mtimeMs;
    if (age < 2 * 24 * 3600 * 1000) return;
  } catch {
    return;
  }
  log('[mantify] Checking for a yt-dlp update...');
  const r = spawnSync(bin, ['-U'], { encoding: 'utf8', timeout: 90000, windowsHide: true });
  const msg = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').pop();
  if (msg) log(`[mantify] ${msg}`);
  try {
    const now = new Date();
    fs.utimesSync(bin, now, now);
  } catch {}
}

export async function resolveTools(log = console.log) {
  let ytdlp = process.env.YTDLP_PATH;
  let wantWinDir = false;
  let usingWinDir = false;
  let ytdlpVersion = null; // (asked once: starting it takes a second or more)
  if (!ytdlp) {
    const winBuild = isWin ? winDirBuilds().find((b) => (ytdlpVersion = version(b.exe))) : null;
    if (winBuild) {
      ytdlp = winBuild.exe;
      usingWinDir = true;
      removeOldWinDirs(ytdlp);
    } else if (fs.existsSync(LOCAL_YTDLP)) {
      wantWinDir = isWin;
      ytdlp = LOCAL_YTDLP;
      updateIfStale(ytdlp, log);
    } else if (version('yt-dlp')) {
      ytdlp = 'yt-dlp';
    } else {
      ytdlp = await downloadYtDlp(log);
      wantWinDir = isWin;
    }
  }
  ytdlpVersion ||= version(ytdlp);
  if (!ytdlpVersion) throw new Error(`yt-dlp could not be started (${ytdlp}).`);

  let ffmpeg = process.env.FFMPEG_PATH || null;
  if (!ffmpeg && version('ffmpeg', ['-version'])) ffmpeg = 'ffmpeg';
  const ffmpegVersion = ffmpeg ? version(ffmpeg, ['-version']) : null;

  // Recent yt-dlp builds need a JavaScript runtime for YouTube; Node itself works.
  const takesRuntime = ytdlpVersion >= '2025.11.12' || (spawnSync(ytdlp, ['--help'], { encoding: 'utf8', timeout: 30000, windowsHide: true }).stdout || '').includes('--js-runtimes');
  const jsRuntimeArgs = takesRuntime ? ['--js-runtimes', `node:${process.execPath}`] : [];

  const cookies = path.join(HOME, 'cookies.txt');
  const cookieArgs = fs.existsSync(cookies) ? ['--cookies', cookies] : [];

  const tools = {
    ytdlp,
    ytdlpVersion,
    ffmpeg,
    ffmpegBin: ffmpeg || 'ffmpeg',
    ffmpegVersion,
    baseArgs: ['--no-warnings', ...cookieArgs, ...(ffmpeg && ffmpeg !== 'ffmpeg' ? ['--ffmpeg-location', ffmpeg] : [])],
    // Solving the site's JavaScript check with Node works for every song but adds 10-20 s, so it is
    // only used when the quick way is refused (see runYtDlpFast).
    jsArgs: jsRuntimeArgs,
  };
  if (wantWinDir) installWinDir(tools, log);
  else if (usingWinDir) updateWinDirIfStale(tools, log);
  return tools;
}

/** Starts a helper program that lets everything else go first, so music playing on this computer never stops for it. */
export function spawn(cmd, args, options) {
  const child = start(cmd, args, options);
  try {
    if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // it has ended already, or the system doesn't allow it
  }
  return child;
}

// Runs yt-dlp and resolves with its stdout. Rejects with the last ERROR line.
// js: also let yt-dlp solve the site's JavaScript check (slower, but needed for some songs).
export function runYtDlp(tools, args, { timeout = 60000, js = true } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(tools.ytdlp, [...tools.baseArgs, ...(js ? tools.jsArgs : []), ...args], { windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('The music service took too long to answer. Please try again.'));
    }, timeout);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(lastError(err) || `yt-dlp exited with code ${code}`));
    });
  });
}

/**
 * Runs yt-dlp once for several links: yt-dlp's start-up (several seconds on a slow PC) is paid once
 * instead of once per song. onLine gets each line of output the moment yt-dlp prints it (with -j,
 * one song's details per line). Resolves with what yt-dlp wrote to stderr once it ends, even when
 * some links failed.
 */
export function runYtDlpLines(tools, args, { timeout = 60000, js = true, onLine } = {}) {
  return new Promise((resolve) => {
    const child = spawn(tools.ytdlp, [...tools.baseArgs, ...(js ? tools.jsArgs : []), ...args], { windowsHide: true });
    let buf = '';
    let err = '';
    let ended = false;
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onLine(line);
      }
    });
    child.stderr.on('data', (d) => (err += d));
    const end = (extra = '') => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      if (buf.trim()) onLine(buf.trim());
      resolve(err + extra);
    };
    child.on('error', (e) => end(`\nERROR: ${e.message}`));
    child.on('close', () => end());
  });
}

/** Errors where trying again the slow way cannot help. */
export const finalError = (message) => /\bprivate\b|video unavailable|has been removed|copyright|not available in your country|does not pass filter|is_live/i.test(String(message));

export const isBotCheck = (message) => /confirm you.?re not a bot|sign in to confirm/i.test(String(message));
// When the service answers the quick way with its bot check, it does so for a while: go straight
// to the full way for 15 minutes instead of losing a few seconds on every song.
let quickPausedUntil = 0;
/** Whether to try the quick way now (also used by the MP3 converter, which runs yt-dlp itself). */
export const quickAllowed = (tools) => tools.jsArgs.length > 0 && Date.now() >= quickPausedUntil;
/** Tell the quick-way logic why a quick attempt failed. */
export function quickFailed(message) {
  if (isBotCheck(message)) quickPausedUntil = Date.now() + 15 * 60 * 1000;
}

/** The quick way first (a few seconds); the full way (JavaScript check) only if that is refused. */
export async function runYtDlpFast(tools, args, { timeout = 60000 } = {}) {
  if (!tools.jsArgs.length) return runYtDlp(tools, args, { timeout, js: false });
  if (!quickAllowed(tools)) return runYtDlp(tools, args, { timeout, js: true });
  try {
    return await runYtDlp(tools, args, { timeout: Math.min(timeout, 45000), js: false });
  } catch (e) {
    if (finalError(e.message)) throw e;
    quickFailed(e.message);
    return runYtDlp(tools, args, { timeout, js: true });
  }
}

export function lastError(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.startsWith('ERROR:'));
  return lines.length ? lines[lines.length - 1].replace(/^ERROR:\s*/, '') : '';
}

export function friendlyError(message) {
  const m = String(message || '');
  if (isBotCheck(m))
    return 'The music service is asking this server to sign in (bot check). Put a cookies.txt file in the mantify folder and restart. See README.';
  if (/age/i.test(m) && /sign in|restricted/i.test(m)) return 'This song is age-restricted, so the server needs a cookies.txt file to get it.';
  if (/\bprivate\b/i.test(m)) return 'This song is private.';
  if (/video unavailable|not available/i.test(m)) return 'This song is unavailable.';
  if (/ffmpeg|ffprobe/i.test(m)) return 'ffmpeg is missing or broken. Install ffmpeg and restart Mantify.';
  if (/getaddrinfo|network|timed out|connection/i.test(m)) return 'Network problem: the server could not reach the music service.';
  return (
    m
      .replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, '')
      .replace(/youtube music|youtube/gi, 'the music service') || 'Something went wrong.'
  );
}

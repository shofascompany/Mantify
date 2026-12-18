// Locates (or downloads) the yt-dlp and ffmpeg programs the server needs.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BIN_DIR = path.join(ROOT, 'bin');

const isWin = process.platform === 'win32';
const LOCAL_YTDLP = path.join(BIN_DIR, isWin ? 'yt-dlp.exe' : 'yt-dlp');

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
  if (!ytdlp) {
    if (fs.existsSync(LOCAL_YTDLP)) {
      ytdlp = LOCAL_YTDLP;
      updateIfStale(ytdlp, log);
    } else if (version('yt-dlp')) {
      ytdlp = 'yt-dlp';
    } else {
      ytdlp = await downloadYtDlp(log);
    }
  }
  const ytdlpVersion = version(ytdlp);
  if (!ytdlpVersion) throw new Error(`yt-dlp could not be started (${ytdlp}).`);

  let ffmpeg = process.env.FFMPEG_PATH || null;
  if (!ffmpeg && version('ffmpeg', ['-version'])) ffmpeg = 'ffmpeg';
  const ffmpegVersion = ffmpeg ? version(ffmpeg, ['-version']) : null;

  // Recent yt-dlp builds need a JavaScript runtime for YouTube; Node itself works.
  const help = spawnSync(ytdlp, ['--help'], { encoding: 'utf8', timeout: 30000, windowsHide: true }).stdout || '';
  const jsRuntimeArgs = help.includes('--js-runtimes') ? ['--js-runtimes', `node:${process.execPath}`] : [];

  const cookies = path.join(ROOT, 'cookies.txt');
  const cookieArgs = fs.existsSync(cookies) ? ['--cookies', cookies] : [];

  return {
    ytdlp,
    ytdlpVersion,
    ffmpeg,
    ffmpegBin: ffmpeg || 'ffmpeg',
    ffmpegVersion,
    baseArgs: [
      '--no-warnings',
      ...jsRuntimeArgs,
      ...cookieArgs,
      ...(ffmpeg && ffmpeg !== 'ffmpeg' ? ['--ffmpeg-location', ffmpeg] : []),
    ],
  };
}

// Runs yt-dlp and resolves with its stdout. Rejects with the last ERROR line.
export function runYtDlp(tools, args, { timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(tools.ytdlp, [...tools.baseArgs, ...args], { windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('YouTube took too long to answer. Please try again.'));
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

export function lastError(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.startsWith('ERROR:'));
  return lines.length ? lines[lines.length - 1].replace(/^ERROR:\s*/, '') : '';
}

export function friendlyError(message) {
  const m = String(message || '');
  if (/confirm you.?re not a bot|sign in to confirm/i.test(m))
    return 'YouTube is asking this server to sign in (bot check). Put a cookies.txt file in the mantify folder and restart. See README.';
  if (/age/i.test(m) && /sign in|restricted/i.test(m)) return 'This video is age-restricted, so it cannot be converted without cookies.';
  if (/\bprivate\b/i.test(m)) return 'This video is private.';
  if (/video unavailable|not available/i.test(m)) return 'This video is unavailable.';
  if (/ffmpeg|ffprobe/i.test(m)) return 'ffmpeg is missing or broken. Install ffmpeg and restart Mantify.';
  if (/getaddrinfo|network|timed out|connection/i.test(m)) return 'Network problem: the server could not reach YouTube.';
  return m.replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, '') || 'Something went wrong.';
}

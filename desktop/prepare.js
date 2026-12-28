// Gets everything together for the Windows app: the built web app and the server (app/), and the programs the
// server uses, the downloader and ffmpeg (programs/), so nothing else has to be installed.
// Run `npm run build` in the main folder first.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { path7za } from '7zip-bin';

const HERE = import.meta.dirname;
const ROOT = path.join(HERE, '..');
const APP = path.join(HERE, 'app');
const PROGRAMS = path.join(HERE, 'programs');
const FFMPEG = {
  url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.7z',
  sha256: '835b9a733445ba7a56a37a26cf7bde84e2f3ce7da2a8ec984276bb2abb1b922c',
};
const YTDLP = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';

async function get(url) {
  for (let n = 1; ; n++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (n === 3) throw new Error(`${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 3000 * n));
    }
  }
}
function check(data, sha256, name) {
  if (crypto.createHash('sha256').update(data).digest('hex') !== sha256) throw new Error(`${name} is not the file it should be.`);
}
function unpack(data, name, ...only) {
  const tmp = path.join(PROGRAMS, `tmp-${name}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const file = path.join(tmp, name);
  fs.writeFileSync(file, data);
  execFileSync(path7za, ['x', '-y', `-o${tmp}`, file, ...only], { stdio: 'ignore' });
  fs.rmSync(file);
  return tmp;
}

if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) throw new Error('Run "npm run build" in the main folder first.');
fs.rmSync(APP, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'dist'), path.join(APP, 'dist'), { recursive: true });
fs.cpSync(path.join(ROOT, 'server'), path.join(APP, 'server'), { recursive: true });
fs.mkdirSync(PROGRAMS, { recursive: true });

const ffmpeg = path.join(PROGRAMS, 'ffmpeg.exe');
if (!fs.existsSync(ffmpeg)) {
  console.log('Getting ffmpeg...');
  const data = await get(FFMPEG.url);
  check(data, FFMPEG.sha256, 'ffmpeg');
  const tmp = unpack(data, 'ffmpeg.7z');
  const dir = path.join(tmp, fs.readdirSync(tmp)[0]);
  fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(PROGRAMS, 'ffmpeg-LICENSE.txt'));
  fs.renameSync(path.join(dir, 'bin', 'ffmpeg.exe'), ffmpeg);
  fs.rmSync(tmp, { recursive: true });
}
if (!fs.readdirSync(PROGRAMS).some((n) => /^yt-dlp_win-\d/.test(n))) {
  console.log('Getting yt-dlp...');
  const [data, sums] = await Promise.all([get(`${YTDLP}yt-dlp_win.zip`), get(`${YTDLP}SHA2-256SUMS`)]);
  check(data, /^([0-9a-f]{64})\s+\*?yt-dlp_win\.zip$/m.exec(sums.toString())?.[1], 'yt-dlp');
  const tmp = unpack(data, 'yt-dlp.zip');
  const version = execFileSync(path.join(tmp, 'yt-dlp.exe'), ['--version'], { encoding: 'utf8' }).trim();
  fs.renameSync(tmp, path.join(PROGRAMS, `yt-dlp_win-${version}`));
}
console.log('Ready:', fs.readdirSync(PROGRAMS).join(', '));

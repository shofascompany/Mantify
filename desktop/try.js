// Opens the finished app with an empty folder of its own and checks that it really works:
//   node try.js out/win-unpacked/Mantify.exe [--song]
// --song also searches and plays a real song (left out on GitHub: the music service may refuse its computers).
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const exe = path.resolve(process.argv[2]);
const song = process.argv.includes('--song');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mantify-try-'));
const DEBUG = 47631;
const PORT = 47630;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, MANTIFY_USER_DATA: home, MANTIFY_DOWNLOADS: home, MANTIFY_PORT: String(PORT) };
delete env.ELECTRON_RUN_AS_NODE;

const t0 = Date.now();
const took = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
const app = spawn(exe, [`--remote-debugging-port=${DEBUG}`], { env, stdio: 'ignore' });
let failed = 0;
const check = (name, ok, more = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${more}`), ok || failed++);

async function until(fn, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(300)) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
  }
  return null;
}
try {
  const target = await until(async () => (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith(`http://127.0.0.1:${PORT}`)), 150e3);
  check('the window opens Mantify', target, took());
  if (!target) throw new Error('no window');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  let id = 0;
  const jobs = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    jobs.get(m.id)?.(m.result);
    jobs.delete(m.id);
  };
  const send = (method, params = {}) => new Promise((r) => (jobs.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  const run = async (code) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  check('the page is there', await until(() => run(`return document.querySelector('#app')?.children.length > 0`), 30e3), took());
  const health = await run(`return (await fetch('/api/health')).json()`);
  check('the server answers, with ffmpeg', health.ok && health.ffmpeg);
  check('the app knows it is the Windows app', (await run(`return window.mantifyDesktop?.version`)) !== '', await run(`return window.mantifyDesktop?.version`));
  check('the database works', await run(`return new Promise((r) => { const q = indexedDB.open('try'); q.onsuccess = () => r(true); q.onerror = () => r(false); })`));
  check('the DJ sound engine loads', await run(`const c = new AudioContext(); await c.audioWorklet.addModule('/dj-deck.js'); await c.close(); return true`));
  if (song) {
    const found = await run(`return (await (await fetch('/api/search?type=songs&q=amapiano')).json()).results?.slice(0, 3).map((s) => ({ id: s.id, title: s.title }))`);
    check('search', found?.length, found?.[0]?.title);
    const t = Date.now();
    const played = await run(`const a = new Audio('/api/stream/${found[0].id}'); await a.play(); await new Promise((r) => setTimeout(r, 3000)); const at = a.currentTime; a.currentTime = 60; await new Promise((r) => (a.onseeked = r)); const o = [at, a.currentTime, a.duration]; a.pause(); return o;`);
    check('a song plays and jumps', played[0] > 1 && played[1] >= 59, `${played.map((x) => x.toFixed(1))} after ${((Date.now() - t) / 1000).toFixed(1)} s`);
    const mp3 = await run(`return new Promise((r) => { const e = new EventSource('/api/convert?kind=song&title=Try&artist=Mantify&id=${found[1].id}'); e.addEventListener('done', (x) => (e.close(), r(JSON.parse(x.data)))); e.addEventListener('fail', (x) => (e.close(), r(JSON.parse(x.data)))); })`);
    check('a song becomes an MP3', mp3.size > 1e6, mp3.error || mp3.name);
    await run(`const b = await (await fetch('/api/file/${mp3.fileId}')).blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'Try.mp3'; a.click(); return 1`);
    check('it is saved to a folder', await until(() => fs.existsSync(path.join(home, 'Try.mp3')) && fs.statSync(path.join(home, 'Try.mp3')).size === mp3.size, 15e3));
  }
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  await send('Page.close').catch(() => {});
  check('it closes completely', await until(() => app.exitCode != null, 15e3));
  check('nothing keeps running', await until(() => fetch(`http://127.0.0.1:${PORT}/api/health`).then(() => false, () => true), 8e3));
} catch (e) {
  check('no surprises', false, e.message);
} finally {
  if (failed) {
    const log = path.join(home, 'server', 'server.log');
    console.log(fs.existsSync(log) ? fs.readFileSync(log, 'utf8').slice(-3000) : '(no server log)');
  }
  if (app.exitCode == null) {
    try {
      execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // it had just closed
    }
  }
  await wait(1000);
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exit(failed ? 1 : 0);

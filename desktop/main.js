// Mantify for Windows: a window of its own around the web app, with the Mantify server running inside it.
// Everything it keeps (the server's files, the downloader and its updates) is in %APPDATA%\Mantify.
import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, screen, session, shell } from 'electron';
import updater from 'electron-updater';
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { keepUpToDate } from './updates.js';

const HERE = import.meta.dirname;
const PORT = Number(process.env.MANTIFY_PORT) || 47620; // always the same: the browser part keeps your library by address
const ORIGIN = `http://127.0.0.1:${PORT}`;
const LINKS = ['com.mantify.app', 'mantify-playlists']; // a browser sends a login back with these
if (process.env.MANTIFY_USER_DATA) app.setPath('userData', process.env.MANTIFY_USER_DATA); // (for tests)
// A phone that is a DJ controller connects straight to this computer: it has to be told the real address on the Wi-Fi.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
const HOME = path.join(app.getPath('userData'), 'server');
const LOG = path.join(HOME, 'server.log');
const PROGRAMS = app.isPackaged ? path.join(process.resourcesPath, 'programs') : path.join(HERE, 'programs');

const linkIn = (argv) => argv.find((a) => LINKS.some((l) => a.startsWith(`${l}://`))) || '';
let launchUrl = linkIn(process.argv);
let win = null;
let server = null;
let ready = false;
let heard = false; // the page is listening for links
let quitting = false;

// ---------- the server ----------
/** The downloader that came with the app, unless there is one already (it updates itself there). */
function bringDownloader() {
  const bin = path.join(HOME, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const builds = (dir) => fs.readdirSync(dir).filter((n) => /^yt-dlp_win-\d+(\.\d+)*$/.test(n) && fs.existsSync(path.join(dir, n, 'yt-dlp.exe')));
  if (builds(bin).length) return;
  for (const n of builds(PROGRAMS)) {
    const half = path.join(bin, `new-${n}`);
    fs.rmSync(half, { recursive: true, force: true });
    fs.cpSync(path.join(PROGRAMS, n), half, { recursive: true });
    fs.renameSync(half, path.join(bin, n));
  }
}
/** Starts the server. -> resolves when it answers, rejects with why it ended. */
function startServer() {
  return new Promise((ok, no) => {
    bringDownloader();
    const out = fs.openSync(LOG, 'w');
    const child = fork(path.join(HERE, 'app', 'server', 'index.js'), [], {
      cwd: HOME,
      execPath: process.execPath,
      stdio: ['ignore', out, out, 'ipc'],
      windowsHide: true,
      // ELECTRON_RUN_AS_NODE: this program is Node too, for the server and for the downloader.
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MANTIFY_HOME: HOME, HOST: '127.0.0.1', PORT: String(PORT), HTTPS: '0', FFMPEG_PATH: path.join(PROGRAMS, 'ffmpeg.exe') },
    });
    fs.closeSync(out);
    server = child;
    child.on('message', (m) => m === 'ready' && ((ready = true), ok()));
    child.on('error', no);
    child.on('exit', (code) => {
      const was = ready;
      if (server === child) [server, ready] = [null, false];
      if (quitting) return;
      if (was) setTimeout(keepServer, 500); // it broke down while you listened: on again
      else no(new Error(code === 98 ? 'busy' : 'ended'));
    });
  });
}
async function keepServer() {
  for (let n = 1; !quitting; n++) {
    try {
      return await startServer();
    } catch (e) {
      if (quitting) return;
      if (n < 3 && e.message !== 'busy') continue; // (a virus scanner looking at new files makes the first start slow)
      const { response } = await dialog.showMessageBox({
        type: 'error',
        title: 'Mantify',
        message: "Mantify couldn't start its music engine",
        detail: e.message === 'busy' ? `Another program on this computer uses the connection Mantify needs (port ${PORT}). Close it, or restart the computer, and try again.` : 'Try again. If it keeps happening, restart the computer or install Mantify again.',
        buttons: ['Try again', 'Show the log', 'Close Mantify'],
        cancelId: 2,
        noLink: true,
      });
      if (response === 1) shell.openPath(LOG);
      if (response === 2) return app.quit();
      n = 0;
    }
  }
}

// ---------- the window ----------
const PLACE = path.join(app.getPath('userData'), 'window.json');
function place() {
  try {
    const p = JSON.parse(fs.readFileSync(PLACE, 'utf8'));
    // (not on a screen that is gone)
    const on = screen.getAllDisplays().some(({ workArea: a }) => p.x < a.x + a.width - 80 && p.x + p.width > a.x + 80 && p.y >= a.y - 20 && p.y < a.y + a.height - 80);
    if (on) return p;
  } catch {
    // the first time
  }
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return { width: Math.min(1360, Math.round(width * 0.92)), height: Math.min(860, Math.round(height * 0.94)) };
}
const ours = (url) => URL.canParse(url) && new URL(url).origin === ORIGIN;
const outside = (url) => /^https?:\/\//i.test(url) && !ours(url);

function openWindow() {
  const p = place();
  win = new BrowserWindow({
    ...{ width: p.width, height: p.height, x: p.x, y: p.y },
    minWidth: 420,
    minHeight: 560,
    backgroundColor: '#000000',
    title: 'Mantify',
    icon: path.join(HERE, 'app', 'dist', 'icon-512.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(HERE, 'preload.cjs'),
      additionalArguments: [`--mantify-version=${app.getVersion()}`],
      backgroundThrottling: false, // the music and the DJ go on behind other windows
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false,
    },
  });
  if (p.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', () => {
    session.defaultSession.flushStorageData(); // what was kept in the last seconds too
    try {
      fs.writeFileSync(PLACE, JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() }));
    } catch {
      // then it opens in the middle next time
    }
  });
  win.on('closed', () => (win = null));

  const page = win.webContents;
  // Links to other sites open in your browser, never inside Mantify.
  page.setWindowOpenHandler(({ url }) => {
    if (outside(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  page.on('will-navigate', (e) => {
    if (ours(e.url)) return;
    e.preventDefault();
    if (outside(e.url)) shell.openExternal(e.url);
  });
  page.on('did-start-navigation', (e) => e.isMainFrame && !e.isSameDocument && (heard = false));
  page.on('render-process-gone', (_, { reason }) => reason !== 'clean-exit' && !quitting && page.reload());
  page.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown') return;
    const ctrl = k.control && !k.alt;
    const run =
      k.key === 'F11' ? () => win.setFullScreen(!win.isFullScreen())
      : k.key === 'F5' || (ctrl && k.key.toLowerCase() === 'r') ? () => ready && page.reload()
      : ctrl && (k.key === '+' || k.key === '=') ? () => page.setZoomLevel(Math.min(3, page.getZoomLevel() + 0.5))
      : ctrl && k.key === '-' ? () => page.setZoomLevel(Math.max(-3, page.getZoomLevel() - 0.5))
      : ctrl && k.key === '0' ? () => page.setZoomLevel(0)
      : null;
    if (!run) return;
    e.preventDefault();
    run();
  });
  page.on('context-menu', (_, c) => {
    if (c.isEditable) Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]).popup({ window: win });
  });
  win.loadFile(path.join(HERE, 'loading.html'));
}

function comeBack(argv) {
  const url = linkIn(argv);
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  if (!url) return;
  if (win && heard) win.webContents.send('return', url);
  else launchUrl = url;
}

function rules() {
  // Only Mantify's own page may use these (choosing a speaker for a DJ deck asks for the microphone's names).
  const may = new Set(['media', 'speaker-selection', 'fullscreen', 'clipboard-sanitized-write', 'persistent-storage', 'screen-wake-lock', 'notifications']);
  session.defaultSession.setPermissionRequestHandler((_, what, done, d) => done(may.has(what) && ours(d.requestingUrl)));
  session.defaultSession.setPermissionCheckHandler((_, what, from) => may.has(what) && ours(from));
  // Songs you save go straight to the Downloads folder, without a question for each.
  session.defaultSession.on('will-download', (_, item) => {
    const dir = process.env.MANTIFY_DOWNLOADS || app.getPath('downloads');
    const { name, ext } = path.parse(item.getFilename());
    let file = path.join(dir, name + ext);
    for (let n = 1; fs.existsSync(file); n++) file = path.join(dir, `${name} (${n})${ext}`);
    item.setSavePath(file);
  });
  ipcMain.handle('open-browser', (_, url) => {
    if (!/^https:\/\//i.test(String(url))) throw new Error('Not a web page.');
    return shell.openExternal(url);
  });
  ipcMain.handle('launch-url', () => {
    heard = true;
    const url = launchUrl;
    launchUrl = '';
    return url;
  });
}

/** Newer versions come by themselves; the page says when one is ready (not while testing). */
function updates() {
  const on = app.isPackaged && !process.env.MANTIFY_USER_DATA;
  const u = on ? keepUpToDate(updater.autoUpdater, (s) => win?.webContents.send('update', s)) : null;
  const none = { status: 'none', version: '', progress: 0 };
  ipcMain.handle('update-state', () => u?.state() || none);
  ipcMain.handle('update-look', () => u?.look() || none);
  ipcMain.handle('update-install', () => void u?.install());
}

async function open() {
  app.setAppUserModelId('com.mantify.desktop');
  nativeTheme.themeSource = 'dark';
  Menu.setApplicationMenu(null);
  app.on('second-instance', (_, argv) => comeBack(argv));
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => (quitting = true));
  app.on('will-quit', () => server?.kill());
  await app.whenReady();
  if (app.isPackaged && !process.env.MANTIFY_USER_DATA) for (const l of LINKS) app.setAsDefaultProtocolClient(l);
  rules();
  updates();
  openWindow();
  await keepServer();
  if (win) win.loadURL(ORIGIN);
}

// (not awaited: Electron is only ready after this file has run)
if (app.requestSingleInstanceLock()) open();
else app.quit();

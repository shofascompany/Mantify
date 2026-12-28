// "A new version is here" in the Windows and Android apps (components/UpdateCard.vue, and Settings).
// Windows: desktop/updates.js fetches it by itself; "Update" restarts into it.
// Android: UpdatePlugin.java finds it; "Update" fetches it and hands it to Android to install.
// In a browser there is nothing to update.
import { reactive } from 'vue';
import { desktop, isNative, MantifyUpdate } from '../lib/native.js';
import { toast, toastError } from './ui.js';

const EVERY = 3600e3;

export const update = reactive({
  supported: isNative || Boolean(desktop?.updates),
  current: desktop?.version || '',
  // none | available (Android: not fetched yet) | downloading | ready (Windows: fetched) | installing
  status: 'none',
  version: '',
  progress: 0,
  asked: false, // you pressed Update: the card shows how far it is
  later: '', // the version you said "Later" to (asked again the next time Mantify opens)
  checking: false,
});

async function look() {
  if (desktop) return Object.assign(update, await desktop.updates.look());
  if (['downloading', 'installing'].includes(update.status)) return;
  const r = await MantifyUpdate.check();
  update.current = r.current;
  Object.assign(update, r.available ? { status: 'available', version: r.version } : { status: 'none', version: '' });
}

/** The button in Settings. */
export async function checkNow() {
  if (update.checking) return;
  update.checking = true;
  try {
    await look();
    update.later = '';
    if (update.status === 'none') toast('You have the newest version');
  } catch {
    toastError("Couldn't look for a new version. Check your connection and try again.");
  } finally {
    update.checking = false;
  }
}

export async function installUpdate() {
  if (desktop) {
    if (update.status !== 'ready') return;
    update.status = 'installing';
    setTimeout(() => (update.status = 'ready'), 30e3); // still here: it didn't work, so it can be tried again
    return desktop.updates.install();
  }
  if (update.status !== 'available') return;
  Object.assign(update, { asked: true, status: 'downloading', progress: 0 });
  try {
    // Ends only when it didn't work out: a finished update closes the app.
    await MantifyUpdate.install({ version: update.version });
  } catch (e) {
    if (e.code !== 'CANCELLED') toastError(e.message || "The update didn't work. Try again.");
  }
  Object.assign(update, { asked: false, status: 'available', progress: 0 });
}

export const updateLater = () => (update.later = update.version);

export function initUpdates() {
  if (!update.supported) return;
  if (desktop) {
    desktop.updates.onState((s) => update.status !== 'installing' && Object.assign(update, s));
    desktop.updates.state().then((s) => Object.assign(update, s)).catch(() => {});
    return;
  }
  MantifyUpdate.addListener('progress', ({ value }) => {
    if (update.status === 'downloading') update.progress = value;
  });
  MantifyUpdate.addListener('installing', () => update.asked && (update.status = 'installing'));
  let last = 0;
  const quietly = () => {
    if (document.hidden || !navigator.onLine || Date.now() - last < EVERY) return;
    last = Date.now();
    look().catch(() => (last = 0));
  };
  setTimeout(quietly, 4000);
  setInterval(quietly, 5 * 60e3);
  document.addEventListener('visibilitychange', quietly);
  window.addEventListener('online', quietly);
}

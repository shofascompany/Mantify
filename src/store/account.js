// Your Mantify account: sign in with just your email (no password; the first time creates the
// account) or with Google. You can listen without signing in; downloading needs an account.
// - On a computer, the account lives on the Mantify server: the library is synced with it, and
//   downloaded songs are saved in the account too, so other devices get them without converting.
// - In the Android app there is no server (it works with the computer off), so the account lives
//   on the phone: your name, photo, downloads and Wrapped belong to it. It is not synced.
import { reactive, computed, watch } from 'vue';
import { api, apiUrl, auth, setToken, canReachServer, server, onPhone } from './net.js';
import { library, snapshot, libraryDiffers, mergeRemote, onLibraryChange, getAudio } from './library.js';
import { toast } from './ui.js';

const USER_KEY = 'mantify.user';
const EMAIL_KEY = 'mantify.lastEmail';
const PROFILES_KEY = 'mantify.profiles'; // phone accounts: email -> { name, picture, createdAt }
const LOCAL_TOKEN = 'local';
const COLORS = ['#1ed760', '#f59b23', '#e8115b', '#509bf5', '#af2896', '#ff6437', '#4b917d', '#8d67ab'];

function savedUser() {
  try {
    return auth.token ? JSON.parse(localStorage.getItem(USER_KEY) || 'null') : null;
  } catch {
    return null;
  }
}

export const account = reactive({
  user: savedUser(), // { id, email, name, picture, color, google }
  status: 'idle', // idle | syncing | offline | error
  error: '',
  lastSync: null,
  cloud: {}, // song id -> true when its file is saved in the account
  uploading: 0, // songs from this device still being copied to the account
  googleClientId: '', // set in mantify/.env; empty = no Google button
  lastEmail: localStorage.getItem(EMAIL_KEY) || '',
});

export const isLoggedIn = computed(() => Boolean(auth.token && account.user));
/** True for an account kept on this phone (the Android app): nothing to sync. */
export const isPhoneAccount = computed(() => Boolean(account.user?.local));
const remote = () => Boolean(auth.token && auth.token !== LOCAL_TOKEN && !account.user?.local);
export const inCloud = (id) => Boolean(isLoggedIn.value && account.cloud[id]);
export const cloudAudioUrl = (id) => apiUrl(`/api/account/audio/${encodeURIComponent(id)}`, { withAuth: true });

function setUser(user) {
  account.user = user;
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

// ---------- sign in ----------
async function startSession({ token, user, created }) {
  setToken(token);
  setUser(user);
  account.cloud = {};
  account.lastEmail = user.email || '';
  localStorage.setItem(EMAIL_KEY, account.lastEmail);
  toast(created ? `Welcome to Mantify, ${user.name}! Your account is ready.` : `Signed in as ${user.name}`);
  // Songs and playlists already on this device are added to the account.
  sync();
  return user;
}

// ---------- accounts kept on the phone ----------
function profiles() {
  try {
    return JSON.parse(localStorage.getItem(PROFILES_KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function saveProfile(user) {
  const all = profiles();
  all[user.email] = { name: user.name, picture: user.picture || null, createdAt: user.createdAt || Date.now() };
  localStorage.setItem(PROFILES_KEY, JSON.stringify(all));
}
function nameFromEmail(email) {
  const n = email.split('@')[0].replace(/[._+-]+/g, ' ').replace(/\d+/g, ' ').trim();
  return n ? n.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Me';
}
function phoneSignIn(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new Error('Enter a valid email address.');
  const known = profiles()[e];
  let h = 0;
  for (const c of e) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const user = {
    id: `local:${e}`,
    email: e,
    name: known?.name || nameFromEmail(e),
    picture: known?.picture || null,
    color: COLORS[h % COLORS.length],
    createdAt: known?.createdAt || Date.now(),
    local: true,
  };
  saveProfile(user);
  return { token: LOCAL_TOKEN, user, created: !known };
}

/** Signs in with just an email: creates the account the first time, signs in after that. */
export async function signInWithEmail(email) {
  if (onPhone()) return startSession(phoneSignIn(email));
  return startSession(await api('/api/account/email', { method: 'POST', body: { email: String(email || '').trim() } }));
}

/** Signs in with the credential from Google's button (same account as the same email). */
export async function signInWithGoogle(credential) {
  return startSession(await api('/api/account/google', { method: 'POST', body: { credential } }));
}

/** Reads the Google client ID from the server (.env). */
let configLoaded = null;
export function loadAccountConfig() {
  if (onPhone()) return Promise.resolve(); // Google's button doesn't work inside an app
  configLoaded ||= api('/api/account/config', { timeout: 8000 })
    .then((c) => (account.googleClientId = c.googleClientId || ''))
    .catch(() => (configLoaded = null));
  return configLoaded;
}

/** Forgets the account on this device (the library itself is cleared by actions.logout). */
export async function endSession() {
  if (remote()) api('/api/account/logout', { method: 'POST', auth: true, timeout: 5000 }).catch(() => {});
  setToken('');
  setUser(null);
  account.cloud = {};
  account.status = 'idle';
  account.lastSync = null;
}

/** Changes your name and/or profile photo (picture: a small image data URL, or null to remove it). */
export async function updateProfile(patch) {
  if (account.user?.local) {
    const user = { ...account.user, ...patch };
    saveProfile(user);
    return setUser(user);
  }
  const r = await api('/api/account/me', { method: 'PATCH', body: patch, auth: true });
  setUser(r.user);
}
export const renameAccount = (name) => updateProfile({ name });

function expired() {
  setToken('');
  setUser(null);
  account.cloud = {};
  toast('Please sign in to your account again.');
}

// ---------- sync ----------
let running = null;
let again = false;

/** Merges this device's library with the account (newest change wins), then saves the result. */
export function sync() {
  if (!remote()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again && auth.token);
  })().finally(() => (running = null));
  return running;
}

async function syncOnce() {
  if (!library.ready) return;
  if (!canReachServer.value) {
    account.status = 'offline';
    return;
  }
  account.status = 'syncing';
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const remote = await api('/api/account/library', { auth: true, timeout: 30000 });
      await mergeRemote(remote.library);
      const mine = snapshot();
      if (!libraryDiffers(mine, remote.library)) break;
      try {
        await api('/api/account/library', { method: 'PUT', body: { library: mine, baseRev: remote.rev }, auth: true, timeout: 60000 });
        break;
      } catch (e) {
        if (e.status !== 409) throw e; // another device saved in between: merge again
      }
    }
    await refreshCloud();
    account.status = 'idle';
    account.error = '';
    account.lastSync = Date.now();
    uploadMissing();
  } catch (e) {
    if (e.status === 401) return expired();
    account.status = navigator.onLine && server.ok ? 'error' : 'offline';
    account.error = e.message;
  }
}

async function refreshCloud() {
  const { keys } = await api('/api/account/files', { auth: true });
  account.cloud = Object.fromEntries(keys.map((k) => [k, true]));
}

/** Copies songs that are only on this device (imported or downloaded while logged out) to the account. */
let uploading = false;
async function uploadMissing() {
  if (uploading || !auth.token) return;
  uploading = true;
  try {
    const todo = () => library.tracks.filter((t) => t.downloaded && t.inDownloads && !account.cloud[t.id]);
    account.uploading = todo().length;
    for (const t of todo()) {
      if (!auth.token || !canReachServer.value) break;
      const blob = await getAudio(t.id);
      if (!blob) continue;
      const res = await fetch(apiUrl(`/api/account/audio/${encodeURIComponent(t.id)}`), {
        method: 'PUT',
        headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': blob.type || 'audio/mpeg' },
        body: blob,
      }).catch(() => null);
      if (!res || !res.ok) break;
      account.cloud[t.id] = true;
      account.uploading = Math.max(0, account.uploading - 1);
    }
  } finally {
    uploading = false;
    account.uploading = 0;
  }
}

/** Deletes a song's file from the account (when it is removed from Downloads). */
export async function deleteFromCloud(id) {
  if (!auth.token || !account.cloud[id]) return;
  delete account.cloud[id];
  await api(`/api/account/audio/${encodeURIComponent(id)}`, { method: 'DELETE', auth: true }).catch(() => {});
}

export const markInCloud = (id) => {
  if (auth.token) account.cloud[id] = true;
};

// Sync shortly after every change, when coming back online, and every couple of minutes.
let debounce = null;
onLibraryChange(() => {
  if (!auth.token) return;
  clearTimeout(debounce);
  debounce = setTimeout(sync, 1500);
});
watch(canReachServer, (ok) => ok && auth.token && sync());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && auth.token) sync();
});
setInterval(() => {
  if (!document.hidden && auth.token) sync();
}, 120000);

/** Called once the library is loaded: checks the saved login and syncs. */
export async function initAccount() {
  loadAccountConfig();
  if (!remote()) return; // signed out, or an account kept on this phone
  try {
    const { user } = await api('/api/account/me', { auth: true, timeout: 8000 });
    setUser(user);
  } catch (e) {
    if (e.status === 401) return expired();
  }
  sync();
}

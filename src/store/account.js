// Your Mantify account: email and password, or Continue with Google. One account
// works on every device, the phone and the computer alike, even with the computer off: it lives on
// Supabase (src/lib/supabase.js), which keeps your profile (name, photo), your library (playlists,
// Liked Songs, the Downloads list, followed artists) and your listening for Wrapped (store/stats.js).
// You can listen without an account; downloading needs one.
// Song files stay on each device: another device logged in to the same account gets the same
// Downloads list and downloads those songs itself.
import { reactive, computed } from 'vue';
import { App as NativeApp } from '@capacitor/app';
import { onPhone, setToken } from './net.js';
import { library, snapshot, libraryDiffers, mergeRemote, onLibraryChange } from './library.js';
import { toast, toastError } from './ui.js';
import { supabase, accountsReady, authSettings, friendly } from '../lib/supabase.js';
import { isNative, MantifyDevice } from '../lib/native.js';

export { accountsReady };

const USER_KEY = 'mantify.user';
const EMAIL_KEY = 'mantify.lastEmail';
const SESSION_KEY = 'mantify.session'; // where Supabase keeps the login (src/lib/supabase.js)
const LEGACY_KEY = 'mantify.legacyProfiles'; // name/photo of accounts from before, by email
const OLD_PHONE_PROFILES = 'mantify.profiles'; // accounts that were kept on the phone
const COLORS = ['#1ed760', '#f59b23', '#e8115b', '#509bf5', '#af2896', '#ff6437', '#4b917d', '#8d67ab'];

let legacyNotice = false;

// ---------- accounts from before (kept on the phone, or on a computer's Mantify server) ----------
function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}
function rememberLegacy(u) {
  const all = readJson(LEGACY_KEY) || {};
  all[String(u.email).toLowerCase()] = { name: u.name || '', picture: u.picture || null, color: u.color || null };
  localStorage.setItem(LEGACY_KEY, JSON.stringify(all));
}
function legacyProfile(email) {
  return (readJson(LEGACY_KEY) || {})[email] || (readJson(OLD_PHONE_PROFILES) || {})[email] || null;
}

function savedUser() {
  const u = readJson(USER_KEY);
  if (!u) return null;
  if (u.v === 2 && accountsReady && localStorage.getItem(SESSION_KEY)) return u;
  // Logged in to an account from before accounts went online: log in again (name and photo are kept).
  if (u.v !== 2 && u.email) {
    rememberLegacy(u);
    legacyNotice = true;
  }
  localStorage.removeItem(USER_KEY);
  setToken('');
  return null;
}

export const account = reactive({
  user: savedUser(), // { v: 2, id, email, name, picture, color, createdAt }
  status: 'idle', // idle | syncing | offline | error
  error: '',
  lastSync: null,
  lastEmail: localStorage.getItem(EMAIL_KEY) || '',
});

export const isLoggedIn = computed(() => Boolean(account.user));

function setUser(user) {
  account.user = user;
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

function colorFor(email) {
  let h = 0;
  for (const c of email) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}
function nameFromEmail(email) {
  const n = email.split('@')[0].replace(/[._+-]+/g, ' ').replace(/\d+/g, ' ').trim();
  return n ? n.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Me';
}
const cleanEmail = (email) => String(email || '').trim().toLowerCase();
const toUser = (id, email, p) => ({
  v: 2,
  id,
  email,
  name: p.name || nameFromEmail(email),
  picture: p.picture || null,
  color: p.color || colorFor(email),
  createdAt: Date.parse(p.created_at) || Date.now(),
});

// ---------- the profile (name, photo) ----------
const PROFILE_COLS = 'name, picture, color, created_at';

async function fetchProfile(sb, id) {
  const { data, error } = await sb.from('profiles').select(PROFILE_COLS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

/** The account's profile; made the first time the account logs in anywhere. */
async function ensureProfile(sb, u) {
  const found = await fetchProfile(sb, u.id);
  if (found) return { profile: found, created: false };
  const email = cleanEmail(u.email);
  const old = legacyProfile(email);
  const meta = u.user_metadata || {};
  const row = {
    id: u.id,
    name: String(meta.name || old?.name || meta.full_name || nameFromEmail(email)).trim().slice(0, 60) || 'Me',
    picture: old?.picture || (/^https:\/\//.test(meta.avatar_url || '') ? meta.avatar_url : null),
    color: /^#[0-9a-f]{6}$/i.test(old?.color || '') ? old.color : colorFor(email),
  };
  let { data, error } = await sb.from('profiles').insert(row).select(PROFILE_COLS).single();
  if (error?.code === '23514' && row.picture) {
    // An old photo the account storage won't take: start without one.
    ({ data, error } = await sb.from('profiles').insert({ ...row, picture: null }).select(PROFILE_COLS).single());
  }
  if (error?.code === '23505') return { profile: await fetchProfile(sb, u.id), created: false }; // another device just made it
  if (error) throw error;
  return { profile: data, created: true };
}

/** Changes your name and/or profile photo (picture: a small image data URL, or null to remove it). */
export async function updateProfile(patch) {
  const me = account.user;
  if (!me) return;
  const row = {};
  if ('name' in patch) {
    row.name = String(patch.name || '').trim().slice(0, 60);
    if (!row.name) throw new Error('Enter a name for your profile.');
  }
  if ('picture' in patch) row.picture = patch.picture || null;
  const sb = await supabase();
  const { data, error } = await sb.from('profiles').update({ ...row, updated_at: new Date().toISOString() }).eq('id', me.id).select(PROFILE_COLS);
  if (error) throw error.code === '23514' && 'picture' in row ? friendly({ code: 'photo_rejected' }) : friendly(error);
  if (!data?.length) throw new Error('Your profile could not be saved. Log out and log in again.');
  if (account.user?.id === me.id) setUser(toUser(me.id, me.email, data[0]));
}
export const renameAccount = (name) => updateProfile({ name });

// ---------- logging in ----------
let watching = false;
let leaving = false; // logging out on purpose (not "your login expired")

function watchAuth(sb) {
  if (watching) return;
  watching = true;
  sb.auth.onAuthStateChange((event) => {
    // The login was ended elsewhere (password changed, account removed...): ask to log in again.
    if (event === 'SIGNED_OUT' && account.user && !leaving) setTimeout(expired, 0);
  });
}

async function startSession(sb, u) {
  let result;
  try {
    result = await ensureProfile(sb, u);
  } catch (e) {
    leaving = true;
    await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    leaving = false;
    throw friendly(e);
  }
  watchAuth(sb);
  const email = cleanEmail(u.email);
  setUser(toUser(u.id, email, result.profile));
  account.lastEmail = email;
  localStorage.setItem(EMAIL_KEY, email);
  account.status = 'idle';
  account.error = '';
  toast(result.created ? `Welcome to Mantify, ${account.user.name}!` : `Logged in as ${account.user.name}`);
  // Songs and playlists already on this device are added to the account.
  sync();
  return account.user;
}

/** Logs in with email and password. */
export async function logIn(email, password) {
  const sb = await supabase();
  const { data, error } = await sb.auth.signInWithPassword({ email: cleanEmail(email), password });
  if (error) throw friendly(error);
  return startSession(sb, data.user);
}

/** Makes a new account and logs straight in (no confirmation email). */
export async function signUp(email, password, name) {
  const sb = await supabase();
  const { data, error } = await sb.auth.signUp({ email: cleanEmail(email), password, options: { data: { name: String(name || '').trim().slice(0, 60) } } });
  // "Can't email this address" on sign-up only happens while the project asks for email confirmation.
  if (error) throw friendly(error.code === 'email_address_not_authorized' ? { code: 'confirm_on' } : error);
  // With email confirmation on, Supabase answers an address that already has an account this way.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw friendly({ code: 'user_already_exists' });
  if (data.session) return startSession(sb, data.user);
  // No login came back: the project still asks for email confirmation. Try logging in anyway.
  const again = await sb.auth.signInWithPassword({ email: cleanEmail(email), password });
  if (again.error) throw friendly(again.error.code === 'email_not_confirmed' ? { code: 'confirm_on' } : again.error);
  return startSession(sb, again.data.user);
}

// ---------- Continue with Google ----------
// Google's own page, through Supabase: on a computer the page itself goes there and comes back to
// /account; in the Android app the phone's browser opens it (Google doesn't allow its login inside
// apps) and comes back to the app through com.mantify.app://login-callback.
const PHONE_RETURN = 'com.mantify.app://login-callback';
const AFTER_KEY = 'mantify.afterLogin';

export async function continueWithGoogle(next = '/') {
  const settings = await authSettings();
  if (settings && !settings.external?.google) throw friendly({ code: 'provider_disabled' });
  const sb = await supabase();
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: onPhone() ? PHONE_RETURN : `${location.origin}/account`,
      skipBrowserRedirect: true,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) throw friendly(error);
  localStorage.setItem(AFTER_KEY, next);
  if (onPhone()) await MantifyDevice.openBrowser({ url: data.url });
  else location.assign(data.url);
}

/** True for the address Google's login comes back to (with ?code=..., or an error). */
export function isGoogleReturn(href) {
  try {
    const u = new URL(href);
    const p = new URLSearchParams(u.search);
    const back = href.startsWith(PHONE_RETURN) || u.pathname === '/account';
    return back && (p.has('code') || p.has('error_description') || new URLSearchParams(u.hash.slice(1)).has('error_description'));
  } catch {
    return false;
  }
}

/** Finishes "Continue with Google": trades the code for the login. -> the page to go to next. */
let finishing = null;
export function finishGoogleLogin(href) {
  finishing ||= (async () => {
    const u = new URL(href);
    const p = new URLSearchParams(u.search);
    const h = new URLSearchParams(u.hash.slice(1));
    const problem = p.get('error_description') || h.get('error_description');
    if (problem) throw friendly({ code: p.get('error_code') || h.get('error_code') || p.get('error') || h.get('error') || '', message: problem });
    const sb = await supabase();
    const { data, error } = await sb.auth.exchangeCodeForSession(p.get('code') || '');
    if (error) throw friendly(error);
    await startSession(sb, data.user);
    const next = localStorage.getItem(AFTER_KEY) || '/';
    localStorage.removeItem(AFTER_KEY);
    return next.startsWith('/') && !next.startsWith('//') ? next : '/';
  })().finally(() => (finishing = null));
  return finishing;
}

// In the Android app, the phone's browser hands the login back to the app. Android can hand the
// same link over again (as the app starts, or when it is reopened from recent apps), and a code
// works only once, so a link already used is skipped.
const USED_KEY = 'mantify.googleReturnUsed';
async function phoneReturned(url) {
  if (!url || !isGoogleReturn(url) || localStorage.getItem(USED_KEY) === url) return;
  localStorage.setItem(USED_KEY, url);
  try {
    const next = await finishGoogleLogin(url);
    const { router } = await import('../router.js');
    router.replace(next);
  } catch (e) {
    if (!account.user) toastError(e.message);
  }
}
if (isNative) {
  NativeApp.addListener('appUrlOpen', ({ url }) => phoneReturned(url));
  NativeApp.getLaunchUrl()
    .then((r) => phoneReturned(r?.url))
    .catch(() => {});
}

/** Emails a code for choosing a new password. */
export async function sendResetCode(email) {
  const sb = await supabase();
  const { error } = await sb.auth.resetPasswordForEmail(cleanEmail(email));
  if (error) throw friendly(error);
}

/** Checks the emailed code, sets the new password and logs in. */
export async function resetWithCode(email, code, password) {
  const sb = await supabase();
  const { data, error } = await sb.auth.verifyOtp({ email: cleanEmail(email), token: String(code || '').replace(/\s+/g, ''), type: 'recovery' });
  if (error) throw friendly(error);
  const up = await sb.auth.updateUser({ password });
  // "Same as the old password" still means they know it: just log in.
  if (up.error && up.error.code !== 'same_password') {
    leaving = true;
    await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    leaving = false;
    throw friendly(up.error);
  }
  return startSession(sb, up.data?.user || data.user);
}

/** Sets a new password for the account you're logged in to. */
export async function changePassword(password) {
  const sb = await supabase();
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw friendly(error);
}

/** Logs out on this device only (the library itself is cleared by actions.logout). */
export async function endSession() {
  leaving = true;
  try {
    if (accountsReady) await (await supabase()).auth.signOut({ scope: 'local' });
  } catch {
  } finally {
    leaving = false;
  }
  setUser(null);
  account.status = 'idle';
  account.error = '';
  account.lastSync = null;
}

function expired() {
  if (!account.user) return;
  setUser(null);
  account.status = 'idle';
  account.lastSync = null;
  toast('You were logged out. Please log in again.');
}

// ---------- sync ----------
const emptyLibrary = () => ({ tracks: {}, playlists: {}, artists: {}, tombstones: {} });

async function readLibrary(sb, uid) {
  const { data, error } = await sb.from('libraries').select('rev, data').eq('user_id', uid).maybeSingle();
  if (error) throw error;
  if (!data) return { rev: 0, library: emptyLibrary() };
  const d = data.data && typeof data.data === 'object' && !Array.isArray(data.data) ? data.data : {};
  return { rev: data.rev, library: { ...emptyLibrary(), ...d } };
}

/** Saves the library if nobody else saved since baseRev; false when another device got there first. */
async function writeLibrary(sb, uid, lib, baseRev) {
  const row = { data: lib, updated_at: new Date().toISOString() };
  if (!baseRev) {
    const { error } = await sb.from('libraries').insert({ user_id: uid, rev: 1, ...row });
    if (error?.code === '23505') return false;
    if (error) throw error;
    return true;
  }
  const { data, error } = await sb.from('libraries').update({ rev: baseRev + 1, ...row }).eq('user_id', uid).eq('rev', baseRev).select('rev');
  if (error) throw error;
  return data.length > 0;
}

let running = null;
let again = false;

/** Merges this device's library with the account (newest change wins), then saves the result. */
export function sync() {
  if (!account.user || !accountsReady) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again && account.user);
  })().finally(() => (running = null));
  return running;
}

async function syncOnce() {
  const me = account.user;
  if (!me) return;
  if (!library.ready) {
    setTimeout(sync, 1000); // logged in while the app was still opening
    return;
  }
  if (!navigator.onLine) {
    account.status = 'offline';
    return;
  }
  account.status = 'syncing';
  const still = () => account.user?.id === me.id;
  try {
    const sb = await supabase();
    watchAuth(sb);
    const { data: s, error: se } = await sb.auth.getSession();
    if (se) throw se;
    if (!s.session) return expired();
    for (let attempt = 0; attempt < 5; attempt++) {
      const remote = await readLibrary(sb, me.id);
      if (!still()) return;
      await mergeRemote(remote.library);
      const mine = snapshot();
      if (!libraryDiffers(mine, remote.library)) break;
      if (await writeLibrary(sb, me.id, mine, remote.rev)) break; // else: another device saved in between, merge again
    }
    // A new name or photo from another device.
    const p = await fetchProfile(sb, me.id);
    if (p && still()) setUser(toUser(me.id, me.email, p));
    if (!still()) return;
    account.status = 'idle';
    account.error = '';
    account.lastSync = Date.now();
  } catch (e) {
    if (!still()) return;
    const f = friendly(e);
    if (f.code === 'session_not_found' || f.code === 'refresh_token_not_found') return expired();
    account.status = f.network ? 'offline' : 'error';
    account.error = f.message;
  }
}

// Sync shortly after every change, when coming back online or to the app, and every couple of minutes.
let debounce = null;
onLibraryChange(() => {
  if (!account.user) return;
  clearTimeout(debounce);
  debounce = setTimeout(sync, 1500);
});
window.addEventListener('online', () => account.user && sync());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && account.user) sync();
});
setInterval(() => {
  if (!document.hidden && account.user) sync();
}, 120000);

/** Called once the library is loaded: checks the saved login and syncs. */
export async function initAccount() {
  if (legacyNotice && accountsReady) {
    legacyNotice = false;
    toast('Your Mantify account now works on all your devices. Log in again to keep your music in sync.', {
      timeout: 9000,
      action: { label: 'Log in', run: () => import('../router.js').then(({ router }) => router.push('/account')) },
    });
  }
  if (!account.user) return;
  try {
    const sb = await supabase();
    watchAuth(sb);
    const { data, error } = await sb.auth.getSession();
    if (!error && !data?.session) return expired();
  } catch {}
  sync();
}

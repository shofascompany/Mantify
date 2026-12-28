// Spotify's Web API, only for one thing: reading the names and songs of the playlists you made there,
// so they can be copied into Mantify (its name is never shown in the app) (store/spotify.js). No music comes from Spotify.
import { returnsToApp, openBrowser } from './native.js';
import { SPOTIFY_CLIENT_ID } from './spotify.config.js';

const CLIENT_ID = String(import.meta.env.VITE_SPOTIFY_CLIENT_ID || SPOTIFY_CLIENT_ID || '').trim();
export const spotifyReady = /^[0-9a-f]{32}$/i.test(CLIENT_ID);

const KEY = 'mantify.spotify'; // { access, refresh, until, owner }
const LOGIN_KEY = 'mantify.spotifyLogin'; // { state, verifier } while Spotify's page is open
const PHONE_RETURN = 'mantify-playlists://callback';
const SCOPES = 'playlist-read-private playlist-read-collaborative';

const read = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k) || 'null');
  } catch {
    return null;
  }
};
export const spotifyLogin = () => read(KEY);
export const forgetSpotify = () => localStorage.removeItem(KEY);

const random = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
async function challengeOf(verifier) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Spotify doesn't accept "localhost", only the same computer written as 127.0.0.1.
const returnAddress = () => (returnsToApp ? PHONE_RETURN : `${location.origin.replace('//localhost', '//127.0.0.1')}/my-playlists`);
/** Spotify's login needs the app, this computer, or a real https address (not 192.168.x.x). */
export const spotifyAllowedHere = returnsToApp || location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);

/** Opens Spotify's login page (in the phone's browser in the app). */
export async function openSpotifyLogin() {
  const verifier = random(48);
  // "l": this page is on localhost, so the answer has to be carried back there from 127.0.0.1.
  const state = `${random(12)}${location.hostname === 'localhost' && !returnsToApp ? 'l' : 'x'}`;
  localStorage.setItem(LOGIN_KEY, JSON.stringify({ state, verifier }));
  const q = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: returnAddress(),
    scope: SCOPES,
    state,
    code_challenge_method: 'S256',
    code_challenge: await challengeOf(verifier),
  });
  const url = `https://accounts.spotify.com/authorize?${q}`;
  if (returnsToApp) await openBrowser(url);
  else location.assign(url);
}

/** True for the address Spotify's login comes back to. */
export function isSpotifyReturn(href) {
  try {
    const u = new URL(href);
    return (href.startsWith(PHONE_RETURN) || u.pathname === '/my-playlists') && u.searchParams.has('state') && (u.searchParams.has('code') || u.searchParams.has('error'));
  } catch {
    return false;
  }
}

/** Trades the code for the login. Returns false when the page is moving back to localhost first. */
export async function finishSpotifyLogin(href, owner) {
  const u = new URL(href);
  const state = u.searchParams.get('state');
  if (!returnsToApp && location.hostname === '127.0.0.1' && state.endsWith('l')) {
    location.replace(`${location.origin.replace('//127.0.0.1', '//localhost')}/my-playlists${u.search}`);
    return false;
  }
  const login = read(LOGIN_KEY);
  localStorage.removeItem(LOGIN_KEY);
  if (u.searchParams.get('error')) throw new Error('Connecting was cancelled.');
  if (!login || login.state !== state) throw new Error('That took too long. Tap Connect and try again.');
  await token({ grant_type: 'authorization_code', code: u.searchParams.get('code'), redirect_uri: returnAddress(), code_verifier: login.verifier }, owner);
  return true;
}

export class SpotifyLoggedOut extends Error {}

async function token(fields, owner) {
  const res = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ client_id: CLIENT_ID, ...fields }) });
  const d = await res.json().catch(() => ({}));
  if (d.error === 'invalid_grant') {
    forgetSpotify();
    throw new SpotifyLoggedOut('Your playlists are no longer connected. Connect again to keep adding new playlists.');
  }
  if (!res.ok || !d.access_token) throw new Error("The other music app didn't answer. Try again in a moment.");
  const next = { access: d.access_token, refresh: d.refresh_token || fields.refresh_token, until: Date.now() + (d.expires_in || 3600) * 1000 - 60000, owner };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

async function api(url) {
  let login = spotifyLogin();
  if (!login) throw new SpotifyLoggedOut('Connect your other music app first.');
  if (login.until < Date.now()) login = await token({ grant_type: 'refresh_token', refresh_token: login.refresh }, login.owner);
  const res = await fetch(url.startsWith('https://') ? url : `https://api.spotify.com/v1${url}`, { headers: { Authorization: `Bearer ${login.access}` } });
  if (res.ok) return res.json();
  const e = new Error(
    res.status === 403
      ? "This account isn't allowed to connect yet. Ask the person who set up Mantify to add it."
      : res.status === 429
        ? 'Too many requests at once. Mantify carries on by itself later.'
        : `The other music app didn't answer (${res.status}). Try again in a moment.`,
  );
  e.status = res.status;
  if (res.status === 401) {
    forgetSpotify();
    throw new SpotifyLoggedOut('Your playlists are no longer connected. Connect again.');
  }
  throw e;
}

async function all(url) {
  const out = [];
  for (let next = url; next; ) {
    const page = await api(next);
    out.push(...(page.items || []));
    next = page.next;
  }
  return out;
}

/** The playlists you made: [{ id, name, description, version }]. Ones by other people can't be read. */
export async function myPlaylists() {
  const me = await api('/me');
  const list = await all('/me/playlists?limit=50');
  return list.filter((p) => p?.id && p.owner?.id === me.id).map((p) => ({ id: p.id, name: p.name || 'Playlist', description: p.description || '', version: p.snapshot_id || '' }));
}

/** A playlist's songs, in order: [{ id, title, artist, seconds }]. Podcasts and local files are left out. */
export async function playlistSongs(id) {
  const rows = await all(`/playlists/${encodeURIComponent(id)}/items?limit=100`);
  return rows
    .map((r) => r?.item || r?.track)
    .filter((t) => t?.id && t.type === 'track' && t.name)
    .map((t) => ({ id: t.id, title: t.name, artist: t.artists?.[0]?.name || '', seconds: Math.round((t.duration_ms || 0) / 1000) }));
}

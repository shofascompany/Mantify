// Your own Spotify playlists, copied into Your Library. Once connected, playlists you make on Spotify
// later, and songs you add to them, arrive by themselves. Each song is looked up in Mantify's catalog
// by title and artist, one at a time. It only ever adds: nothing is removed here or changed on Spotify.
// What was already copied is noted in the playlist itself (origin.seen), so it syncs with your account:
// your other devices don't copy it again, and a song you remove here doesn't come back.
import { reactive, watch } from 'vue';
import { App as NativeApp } from '@capacitor/app';
import * as db from '../lib/db.js';
import { isNative } from '../lib/native.js';
import { spotifyReady, spotifyLogin, forgetSpotify, isSpotifyReturn, finishSpotifyLogin, myPlaylists, playlistSongs, SpotifyLoggedOut } from '../lib/spotify.js';
import { readPlaylistFiles } from '../lib/playlistFile.js';
import { library, createPlaylist, addToPlaylist, updatePlaylist, getPlaylist, findPlaylistByOrigin } from './library.js';
import { searchCatalog } from './catalog.js';
import { canReachServer } from './net.js';
import { account, sync } from './account.js';
import { toast, toastError } from './ui.js';
import { plural } from '../lib/format.js';

const GAP_MS = 1200; // between two songs looked up
const EVERY_MS = 30 * 60e3;
const SAVE_EVERY = 10; // songs
const WAITING = 'playlistsWaiting'; // playlists from a file still being added: [{ owner, id, name, description, songs }]
const KNOWN = 'spotifyKnown'; // playlists copied at some time (one you deleted here stays deleted)

const owner = () => account.user?.email || '';
const connected = () => Boolean(owner() && spotifyLogin()?.owner === owner());

export const spotify = reactive({ connected: false, busy: false, now: '', done: 0, total: 0, lastAt: null, error: '' });

// ---------- finding a song in the catalog ----------
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*[([{].*?[)\]}]/g, ' ')
    .replace(/\s+-\s+.*(remaster|version|edit|mono|stereo|live|mix).*$/, ' ')
    .replace(/\s+(ft|feat|featuring)\.?\s.*$/, '')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The catalog's version of a song, or null: same title and artist, the closest length first. */
export function bestMatch(song, results) {
  const title = norm(song.title);
  const artist = norm(song.artist);
  const fits = (results || []).filter((r) => {
    if (r.kind !== 'song' || !title) return false;
    const t = norm(r.title);
    const names = [r.artist, ...(r.artists || []).map((a) => a.name)].map(norm).filter(Boolean);
    return (t === title || t.startsWith(`${title} `) || title.startsWith(`${t} `)) && (!artist || names.some((n) => n.includes(artist) || artist.includes(n)));
  });
  const off = (r) => (song.seconds && r.duration ? Math.abs(r.duration - song.seconds) : 5);
  return fits.sort((a, b) => Number(norm(b.title) === title) - Number(norm(a.title) === title) || off(a) - off(b))[0] || null;
}

// ---------- copying ----------
const originId = (id) => `spotify:${id}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** p: { id, name, description, version, songs? } (songs: already known, from a file). */
async function copy(p, going) {
  let pl = findPlaylistByOrigin(originId(p.id));
  if (pl?.origin.version && pl.origin.version === p.version) return 0;
  const seen = new Set(pl?.origin.seen || []);
  let missing = pl?.origin.missing || 0;
  const songs = (p.songs || (await playlistSongs(p.id))).filter((s) => !seen.has(s.id));
  const isNew = !pl;
  if (isNew) pl = await createPlaylist(p.name, [], { description: p.description, origin: { type: 'spotify', id: originId(p.id), seen: [], missing: 0, version: '' } });
  const id = pl.id;
  spotify.now = p.name;
  spotify.done = 0;
  spotify.total = songs.length;
  let found = [];
  let added = 0;
  const save = async (version = '') => {
    if (!getPlaylist(id)) return;
    added += await addToPlaylist(id, found);
    found = [];
    await updatePlaylist(id, { origin: { type: 'spotify', id: originId(p.id), seen: [...seen], missing, version } });
  };
  try {
    for (const s of songs) {
      if (!going() || !getPlaylist(id)) break;
      const hit = bestMatch(s, await searchCatalog('songs', `${s.artist} ${s.title}`));
      if (hit) found.push(hit);
      else missing++;
      seen.add(s.id);
      spotify.done++;
      if (spotify.done % SAVE_EVERY === 0) await save();
      await sleep(GAP_MS);
    }
  } finally {
    // Finished: this version doesn't have to be read again. Stopped halfway: it carries on from here.
    await save(songs.every((s) => seen.has(s.id)) ? p.version : '');
  }
  return isNew || added ? 1 : 0;
}

/** Copies what is new on Spotify. manual: you asked for it, so problems are shown. */
export async function syncSpotify({ manual = false } = {}) {
  spotify.connected = connected();
  if (!spotify.connected || spotify.busy) return;
  if (!canReachServer.value) return manual ? toastError("You're offline. Connect to the internet and try again.") : undefined;
  const who = owner();
  const going = () => connected() && owner() === who && canReachServer.value;
  spotify.busy = true;
  spotify.error = '';
  let changed = 0;
  try {
    await sync(); // playlists another device copied already must be here first
    const known = new Set((await db.getMeta(KNOWN).catch(() => null)) || []);
    for (const p of await myPlaylists()) {
      if (!going()) break;
      if (known.has(`${who}|${p.id}`) && !findPlaylistByOrigin(originId(p.id))) continue; // you deleted it here
      changed += await copy(p, going);
      known.add(`${who}|${p.id}`);
      await db.setMeta(KNOWN, [...known]).catch(() => {});
    }
    spotify.lastAt = Date.now();
    if (changed) toast(`${plural(changed, 'playlist')} updated`);
    else if (manual) toast('Your playlists are up to date');
  } catch (e) {
    spotify.error = e instanceof TypeError ? "Couldn't reach your other music app. It tries again by itself." : e.message;
    if (manual || e instanceof SpotifyLoggedOut) toastError(spotify.error);
  } finally {
    Object.assign(spotify, { busy: false, now: '', done: 0, total: 0, connected: connected() });
  }
}

/** Adds the playlists of files from another music app (see lib/playlistFile.js). */
export async function addPlaylistFiles(files) {
  const lists = await readPlaylistFiles(files);
  const waiting = (await db.getMeta(WAITING).catch(() => null)) || [];
  for (const p of lists) waiting.push({ ...p, owner: owner(), id: `file:${p.name.trim().toLowerCase()}` });
  await db.setMeta(WAITING, waiting);
  toast(`Adding ${plural(lists.length, 'playlist')}. You can keep using Mantify.`);
  addWaiting();
}

/** Works through the waiting playlists; what is left carries on the next time the app opens. */
async function addWaiting() {
  if (spotify.busy || !canReachServer.value) return;
  const who = owner();
  const going = () => owner() === who && canReachServer.value;
  const left = async () => (await db.getMeta(WAITING).catch(() => null)) || [];
  let next = (await left()).find((p) => p.owner === who);
  if (!next || spotify.busy) return;
  spotify.busy = true;
  spotify.error = '';
  let changed = 0;
  try {
    await sync();
    for (; next && going(); next = (await left()).find((p) => p.owner === who)) {
      const { id } = next;
      changed += await copy({ ...next, version: '' }, going);
      if (going()) await db.setMeta(WAITING, (await left()).filter((p) => p.owner !== who || p.id !== id));
    }
    if (changed) toast(`${plural(changed, 'playlist')} added to Your Library`);
  } catch {
    spotify.error = "The rest of your playlists couldn't be added right now. Mantify tries again by itself.";
    setTimeout(addWaiting, 5 * 60e3);
  } finally {
    Object.assign(spotify, { busy: false, now: '', done: 0, total: 0 });
  }
}

/** Songs of your Spotify playlists that the catalog doesn't have. */
export const missingSongs = () => library.playlists.reduce((n, p) => n + (p.origin?.type === 'spotify' ? p.origin.missing || 0 : 0), 0);

export function disconnectSpotify() {
  forgetSpotify();
  Object.assign(spotify, { connected: false, error: '', lastAt: null });
}

/** Back from Spotify's page: finishes connecting and starts copying. */
export async function spotifyReturned(href) {
  if (!isSpotifyReturn(href)) return;
  if (!(await finishSpotifyLogin(href, owner()))) return;
  spotify.connected = connected();
  toast('Connected. Your playlists are on their way.');
  syncSpotify();
}

let used = '';
async function phoneReturned(url) {
  if (!url || url === used || !isSpotifyReturn(url)) return;
  used = url;
  const { router } = await import('../router.js');
  router.push('/my-playlists');
  spotifyReturned(url).catch((e) => !connected() && toastError(e.message));
}

export function initSpotify() {
  setTimeout(addWaiting, 25000);
  watch([canReachServer, owner], () => setTimeout(addWaiting, 5000));
  if (!spotifyReady) return;
  if (isNative) {
    NativeApp.addListener('appUrlOpen', ({ url }) => phoneReturned(url));
    NativeApp.getLaunchUrl().then((r) => phoneReturned(r?.url)).catch(() => {});
  }
  spotify.connected = connected();
  setTimeout(syncSpotify, 30000); // after the app has opened and synced with the account
  setInterval(() => syncSpotify(), EVERY_MS);
  // Logged out of Mantify, or another account: that connection was not theirs.
  watch(owner, () => {
    if (spotifyLogin() && !connected()) disconnectSpotify();
  });
}

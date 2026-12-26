// Your song store: the songs that are yours (Liked Songs, your playlists, what you play most) are
// loaded onto this device by themselves, so they start at once and play without internet, before you
// ever tap them. They go into the same place as the songs kept from playing (store/audioCache.js).
//  - One song at a time, a few seconds apart: the music service answers bursts with a bot check.
//  - Only on Wi-Fi (or a cable), never on mobile data or with Data Saver on.
//  - It steps aside while a song is starting or being downloaded, so it never slows those down.
//  - It stops when its space is full, and never drops a song you played to make room.
import { reactive, watch } from 'vue';
import { library, likedTracks, getTrack } from './library.js';
import { player } from './player.js';
import { activeDownloads } from './downloads.js';
import { canReachServer, apiUrl } from './net.js';
import { isCached, putCached, hasRoom, clearCache } from './audioCache.js';

const GAP_MS = 4000; // between songs
const WAIT_MS = 15000; // when it isn't a good moment
const REST_MS = 15 * 60e3; // after several failures in a row (the service wants a break)
const MAX_FAILS = 3;

/** total: your songs that can be kept; ready: how many already play from this device. */
export const songStore = reactive({ total: 0, ready: 0, full: false });

let timer = null;
let current = null; // AbortController of the song loading now
let fails = 0;
let paused = false; // cleared by hand: starts again the next time the app opens
const skip = new Set(); // songs that could not be loaded this time

function onFreeNetwork() {
  const c = navigator.connection;
  return navigator.onLine && !(c && (c.saveData || c.type === 'cellular' || /(^|-)(2g|3g)$/.test(c.effectiveType || '')));
}
const goodMoment = () => canReachServer.value && onFreeNetwork() && !player.loading && !player.waiting && !activeDownloads.value;

/** Your songs, the ones you'd miss most first. */
function wanted() {
  const seen = new Set();
  const out = [];
  const add = (t) => {
    if (!t?.youtubeId || t.source === 'phone' || seen.has(t.youtubeId)) return;
    seen.add(t.youtubeId);
    out.push(t);
  };
  likedTracks.value.forEach(add);
  for (const pl of library.playlists) pl.trackIds.forEach((id) => add(getTrack(id)));
  library.tracks.filter((t) => t.playCount > 1).sort((a, b) => b.playCount - a.playCount).forEach(add);
  return out;
}

/** Counts what is ready, and returns the next song to load. */
async function survey() {
  const list = wanted();
  let ready = 0;
  let next = null;
  for (const t of list) {
    if (t.downloaded || (await isCached(t.youtubeId))) ready++;
    else if (!next && !skip.has(t.youtubeId)) next = t;
  }
  songStore.total = list.length;
  songStore.ready = ready;
  return next;
}

function again(ms) {
  clearTimeout(timer);
  timer = setTimeout(step, ms);
}

async function step() {
  if (current) return;
  const next = await survey();
  songStore.full = !(await hasRoom());
  if (paused || !next || songStore.full) return; // a change in the library starts it again
  if (!goodMoment()) return again(WAIT_MS);
  const ctrl = (current = new AbortController());
  let wait = GAP_MS;
  try {
    const res = await fetch(apiUrl(`/api/stream/${next.youtubeId}`), { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (ctrl.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    if (!(await putCached(next.youtubeId, blob, { played: false }))) skip.add(next.youtubeId);
    fails = 0;
  } catch (e) {
    // Stopped to let a song start: the same one is tried again later. Otherwise move on to the next.
    if (e.name !== 'AbortError') {
      skip.add(next.youtubeId);
      if (++fails >= MAX_FAILS) {
        fails = 0;
        wait = REST_MS;
      }
    }
  } finally {
    current = null;
  }
  again(wait);
}

export const refreshSongStore = () => survey();

/** Removes the kept songs from this device; nothing is loaded again until the app is reopened. */
export async function clearSongStore() {
  paused = true;
  clearTimeout(timer);
  current?.abort();
  await clearCache();
  await survey();
}

export function initSongStore() {
  // Asks the browser not to clear Mantify's storage when the device runs low on space.
  navigator.storage?.persist?.().catch(() => {});
  again(20000); // let the app open and the first song start first
  // A song is starting: give it the whole connection.
  watch(
    () => player.loading,
    (loading) => loading && current?.abort(),
  );
  // A liked song or a changed playlist: load the new ones.
  watch(
    () => [likedTracks.value.length, library.playlists.reduce((n, p) => n + p.trackIds.length, 0), canReachServer.value],
    () => !current && again(5000),
  );
}

// Similar music: song radio (play something from search and a queue of similar songs by other
// musicians follows), Autoplay (when the queue runs out, similar songs keep coming) and Smart Shuffle
// (shuffle with recommended songs mixed in between yours). What counts as similar is decided in vibe.js:
// other songs and other words, but the same feel.
import { watch, toRaw } from 'vue';
import { similarVibe } from './vibe.js';
import { artistNames, songKey } from './songs.js';
import { player, isRemote, playTracks, addToQueue, idsFor, insertRecommended, removeRecommended, setSmartHooks } from './player.js';
import { getTrack, resolveTrack } from './library.js';
import { settings } from './settings.js';
import { canReachServer } from './net.js';
import { toast } from './ui.js';
import { plural } from '../lib/format.js';

/** What is already in the queue, so recommendations don't repeat it. */
function queueSoFar() {
  const tracks = player.queue.map(getTrack).filter(Boolean);
  return { ids: tracks.map((t) => t.youtubeId), songs: tracks.map(songKey) };
}

const sameContext = (ctx) => toRaw(player.context) === ctx || (player.context && ctx && player.context.type === ctx.type && player.context.id === ctx.id);

// ---------- song radio ----------
let radioRun = 0;
let radioFilling = 0; // the radio that is still finding its songs (Autoplay waits for it)

/**
 * Plays a song or video and queues up to 25 songs with the same vibe after it (like a song
 * radio). video: open it in the video player.
 */
export async function playWithSimilar(item, { video = false } = {}) {
  const run = ++radioRun;
  const t = resolveTrack(item);
  const ctx = { type: 'radio', id: t.youtubeId || t.id, name: `${t.title} Radio` };
  playTracks([item], 0, ctx, { video });
  if (!t.youtubeId) return;
  if (!canReachServer.value) return;
  radioFilling = run;
  try {
    // The closest two at once, so there is a next song to load; the rest after a wider look.
    for (const quick of [true, false]) {
      const have = queueSoFar();
      const last = player.queue.slice(-3).map(getTrack).filter(Boolean).flatMap(artistNames);
      const picks = await similarVibe(t, { quick, before: last, avoidIds: have.ids, avoidSongs: have.songs, max: quick ? 2 : 23 });
      if (run !== radioRun || !sameContext(ctx) || !player.queue.includes(t.id)) return;
      if (picks.length) addToQueue(picks);
    }
  } catch {
    /* the song still plays; Autoplay will try again near the end */
  } finally {
    if (radioFilling === run) radioFilling = 0;
  }
}

/** "Go to song radio" in a song's menu: the song, then similar songs. */
export function startRadio(item) {
  playWithSimilar(item);
  toast('Song radio: similar songs are coming up next');
}

// ---------- Autoplay: the music doesn't stop when the queue ends ----------
let extending = false;
let lastExtendFor = '';
let anchor = null; // { ctx, id }: the song that sets the vibe, so an endless queue doesn't wander off

async function extendQueue() {
  const heard = player.queue
    .slice(0, player.index + 1)
    .map(getTrack)
    .filter((t) => t?.youtubeId);
  const recent = heard.at(-1);
  if (!recent) return;
  const ctx = toRaw(player.context);
  if (!anchor || anchor.ctx !== ctx || !player.queue.includes(anchor.id)) {
    // A song radio keeps the vibe of its first song; after a playlist or album it's the last song heard.
    const first = ctx?.type === 'radio' && player.queue.map(getTrack).find((t) => t?.youtubeId === ctx.id);
    anchor = { ctx, id: (first || recent).id };
  }
  const seed = getTrack(anchor.id) || recent;
  const marker = `${player.queue.length}:${recent.id}`;
  if (extending || radioFilling || marker === lastExtendFor) return;
  extending = true;
  lastExtendFor = marker;
  try {
    const have = queueSoFar();
    const before = player.queue.slice(-4).map(getTrack).filter(Boolean).flatMap(artistNames);
    const also = [recent, ...sample(heard, 2)].filter((x, i, a) => a.indexOf(x) === i);
    const picks = await similarVibe(seed, { also, avoidIds: have.ids, avoidSongs: have.songs, before, max: 15 });
    if (toRaw(player.context) !== ctx) return;
    const now = queueSoFar(); // it may have grown meanwhile
    const fresh = picks.filter((x) => !now.ids.includes(x.id) && !now.songs.includes(songKey(x)));
    if (fresh.length && player.queue.length - player.index <= 3) addToQueue(fresh);
  } catch {
    lastExtendFor = ''; // try again on the next song
  } finally {
    extending = false;
  }
}

watch(
  () => [player.index, player.queue.length, player.playing],
  () => {
    if (isRemote()) return; // the device that plays keeps its own queue going
    if (!settings.autoplay || !player.playing || player.repeat !== 'off' || !canReachServer.value) return;
    if (player.index < 0 || player.index < player.queue.length - 2) return;
    extendQueue();
  },
);

// ---------- Smart Shuffle ----------
let smartRun = 0;

function sample(arr, n) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/**
 * Mixes recommendations into the shuffled queue. Each one goes right after the song of yours it sounds
 * like, so the vibe carries over from song to song.
 */
async function addSmartPicks() {
  const run = ++smartRun;
  const mine = player.queue
    .slice(Math.max(0, player.index))
    .filter((id) => !player.recommended.includes(id) && getTrack(id)?.youtubeId);
  if (!mine.length) return;
  try {
    // Every third song coming up gets one or two like it (a short queue: more from each song).
    const seeds = mine.filter((_, i) => i % 3 === 0).slice(0, 8);
    const each = seeds.length < 3 ? 3 : 2;
    const have = queueSoFar();
    const picks = [];
    let answered = 0;
    for (const seedId of seeds) {
      const items = await similarVibe(getTrack(seedId), { avoidIds: have.ids, avoidSongs: have.songs, before: artistNames(getTrack(seedId)), max: each }).catch(() => null);
      if (run !== smartRun || !player.smart || !player.shuffle) return;
      if (!items) continue;
      answered++;
      items.forEach((x) => {
        have.ids.push(x.id);
        have.songs.push(songKey(x));
      });
      const at = player.queue.indexOf(seedId);
      if (at < player.index) continue; // it has gone by already
      const ids = idsFor(items);
      insertRecommended([...ids].reverse().map((id) => ({ id, at: at + 1 }))); // the closest one first
      picks.push(...ids);
    }
    if (!answered) throw new Error('no recommendations');
    const ids = picks;
    toast(ids.length ? `Smart Shuffle: ${plural(ids.length, 'recommendation')} added` : 'Smart Shuffle is on');
  } catch {
    if (run === smartRun) toast("Smart Shuffle couldn't find recommendations right now.");
  }
}

function removeSmartPicks() {
  smartRun++;
  removeRecommended();
}

setSmartHooks({ add: addSmartPicks, remove: removeSmartPicks });

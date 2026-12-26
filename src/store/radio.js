// Similar music: song radio (play something from search and a queue of similar songs by other
// musicians follows), Autoplay (when the queue runs out, similar songs keep coming) and Smart Shuffle
// (shuffle with recommended songs mixed in between yours). Recommendations come from the catalog
// through the Mantify server; this file picks a varied set from them.
import { watch, toRaw } from 'vue';
import { player, isRemote, playTracks, addToQueue, idsFor, insertRecommended, removeRecommended, setSmartHooks } from './player.js';
import { getTrack, resolveTrack } from './library.js';
import { getSimilar } from './catalog.js';
import { settings } from './settings.js';
import { canReachServer } from './net.js';
import { toast } from './ui.js';
import { plural } from '../lib/format.js';

// ---------- telling songs and musicians apart ----------
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The musicians on a song or catalog item (names, lower case). */
export function artistNames(x) {
  if (!x) return [];
  if (Array.isArray(x.artists) && x.artists.length) return x.artists.map((a) => norm(a.name)).filter(Boolean);
  return String(x.artist || x.channel || '')
    .split(/\s*(?:,|&|\+|\bx\b|\bfeat\.?|\bft\.?|\bwith\b|•)\s*/i)
    .map((s) => norm(s.replace(/\s*-\s*topic$/i, '')))
    .filter(Boolean);
}

/** The same song in another version (official video, lyrics, audio...) gets the same key. */
export function songKey(x) {
  return norm(x?.title)
    .replace(/\s*[([{].*?[)\]}]/g, ' ')
    .replace(/\s+[-|]\s+.*(official|lyric|audio|video|visuali[sz]er).*$/, '')
    .replace(/\s+(ft|feat)\.?\s.*$/, '')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const catalogId = (x) => x?.youtubeId || (x?.source ? null : x?.id) || null;

/**
 * Picks a varied set from recommendations (most similar first): one song per musician, then two if
 * there are not enough; the musicians you are already hearing come last; no repeats, and never the
 * same musician twice in a row.
 */
export function diversify(items, { avoidArtists = [], avoidSongs = [], avoidIds = [], max = 25 } = {}) {
  const seed = new Set(avoidArtists.map(norm));
  const songs = new Set(avoidSongs.filter(Boolean));
  const ids = new Set(avoidIds.filter(Boolean));
  const pool = [];
  for (const x of items || []) {
    const id = catalogId(x);
    const key = songKey(x);
    if (!id || ids.has(id) || !key || songs.has(key)) continue;
    if (x.kind && x.kind !== 'song' && x.kind !== 'video') continue;
    ids.add(id);
    songs.add(key);
    pool.push({ x, artists: artistNames(x), taken: false });
  }
  const out = [];
  const used = new Map();
  const take = (limit, allowSeed) => {
    for (const p of pool) {
      if (out.length >= max) return;
      if (p.taken) continue;
      if (!allowSeed && p.artists.some((a) => seed.has(a))) continue;
      if (p.artists.some((a) => (used.get(a) || 0) >= limit)) continue;
      p.taken = true;
      out.push(p);
      for (const a of p.artists) used.set(a, (used.get(a) || 0) + 1);
    }
  };
  take(1, false);
  take(2, false);
  take(1, true);
  // Space out the musicians who appear twice.
  const clash = (a, b) => a && b && a.artists.some((n) => b.artists.includes(n));
  for (let i = 1; i < out.length; i++) {
    if (!clash(out[i - 1], out[i])) continue;
    const j = out.findIndex((p, k) => k > i && !clash(out[i - 1], p) && !clash(p, out[i + 1]));
    if (j > 0) [out[i], out[j]] = [out[j], out[i]];
  }
  return out.map((p) => p.x);
}

/** What is already in the queue, so recommendations don't repeat it. */
function queueSoFar() {
  const tracks = player.queue.map(getTrack).filter(Boolean);
  return { ids: tracks.map((t) => t.youtubeId), songs: tracks.map(songKey) };
}

const sameContext = (ctx) => toRaw(player.context) === ctx || (player.context && ctx && player.context.type === ctx.type && player.context.id === ctx.id);

// ---------- song radio ----------
let radioRun = 0;

/**
 * Plays a song or video and queues up to 25 similar songs by other musicians after it (like a song
 * radio). video: open it in the video player.
 */
export async function playWithSimilar(item, { video = false } = {}) {
  const run = ++radioRun;
  const t = resolveTrack(item);
  const ctx = { type: 'radio', id: t.youtubeId || t.id, name: `${t.title} Radio` };
  playTracks([item], 0, ctx, { video });
  if (!t.youtubeId) return;
  if (!canReachServer.value) return;
  try {
    const items = await getSimilar(t.youtubeId);
    if (run !== radioRun || !sameContext(ctx) || !player.queue.includes(t.id)) return;
    const have = queueSoFar();
    const picks = diversify(items, { avoidArtists: artistNames(t), avoidSongs: [songKey(t), ...have.songs], avoidIds: have.ids, max: 25 });
    if (picks.length) addToQueue(picks);
  } catch {
    /* the song still plays; Autoplay will try again near the end */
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

async function extendQueue() {
  const recent = player.queue
    .slice(0, player.index + 1)
    .map(getTrack)
    .filter((t) => t?.youtubeId)
    .slice(-3);
  const seed = recent.at(-1);
  if (!seed) return;
  const marker = `${player.queue.length}:${seed.id}`;
  if (extending || marker === lastExtendFor) return;
  extending = true;
  lastExtendFor = marker;
  try {
    const lists = await Promise.allSettled([seed, recent[0]].filter((x, i, a) => a.indexOf(x) === i).map((t) => getSimilar(t.youtubeId)));
    const merged = interleave(lists.filter((r) => r.status === 'fulfilled').map((r) => r.value));
    const have = queueSoFar();
    const lastArtists = player.queue.slice(-4).map(getTrack).filter(Boolean).flatMap(artistNames);
    const picks = diversify(merged, { avoidArtists: lastArtists, avoidSongs: have.songs, avoidIds: have.ids, max: 15 });
    if (picks.length && player.queue.length - player.index <= 3) addToQueue(picks);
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

function interleave(lists) {
  const out = [];
  const n = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < n; i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

function sample(arr, n) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/** Mixes recommendations into the shuffled queue: one after about every three of your songs. */
async function addSmartPicks() {
  const run = ++smartRun;
  const mine = player.queue.filter((id) => !player.recommended.includes(id)).map(getTrack).filter((t) => t?.youtubeId);
  if (!mine.length) return;
  try {
    const lists = await Promise.allSettled(sample(mine, 3).map((t) => getSimilar(t.youtubeId)));
    if (run !== smartRun || !player.smart || !player.shuffle) return;
    const ok = lists.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    if (!ok.length) throw new Error('no recommendations');
    const have = queueSoFar();
    const upcoming = Math.max(0, player.queue.length - player.index - 1);
    const want = Math.min(20, Math.max(3, Math.ceil(upcoming / 3)));
    const picks = diversify(interleave(ok), { avoidSongs: have.songs, avoidIds: have.ids, max: want });
    const ids = idsFor(picks);
    insertRecommended(ids.map((id, k) => ({ id, at: player.index + 1 + (k + 1) * 3 })));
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

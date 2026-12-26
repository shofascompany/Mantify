// The playback engine: queue, shuffle, repeat, equalizer, sleep timer, lock-screen controls,
// and videos. Songs play through <audio> elements (they keep playing on a locked phone); videos play
// through a <video> element that the video player screens show. Every control in the app (player
// bar, full-screen player, video controls, keyboard, lock screen) drives the same playback.
import { reactive, computed, watch } from 'vue';
import { getTrack, getAudio, markPlayed, coverUrl, updateTrack, resolveTrack, transient, recordPlay, webId } from './library.js';
import { getCached, putCached, isCached, hasCached } from './audioCache.js';
import { toast, toastError, ui } from './ui.js';
import { apiUrl, canReachServer } from './net.js';
import { processCover, imageDataUrl } from '../lib/media.js';
import { MantifyMedia, MantifyDevice } from '../lib/native.js';
import { engine, startEngine } from '../lib/phoneApi.js';
import { settings } from './settings.js';
import { trackListening } from './stats.js';

const STORAGE_KEY = 'mantify.player';
export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [7, 6, 5, 3, 1, 0, 0, 0, 0, 0],
  'Bass Reducer': [-6, -5, -4, -2, 0, 0, 0, 0, 0, 0],
  'Treble Boost': [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Vocal: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
  Pop: [-1, 1, 3, 4, 3, 0, -1, -1, 0, 1],
  Rock: [4, 3, 1, 0, -1, 0, 2, 3, 4, 4],
  'Hip-Hop': [5, 4, 1, 2, -1, -1, 1, 0, 2, 3],
  Afrobeats: [4, 4, 2, 0, -1, 1, 2, 2, 3, 2],
  Electronic: [4, 3, 1, 0, -2, 1, 0, 1, 3, 4],
  Acoustic: [3, 3, 2, 1, 1, 1, 2, 2, 2, 1],
  Loudness: [5, 3, 0, 0, -1, 0, -1, -3, 4, 2],
};

// ---------- the media elements ----------
// Two audio elements take turns: one plays, the other holds the next song ready, so the next song
// starts the instant this one ends (no pause while the player sets itself up again).
const makeAudio = () => {
  const a = new Audio();
  a.preload = 'auto';
  a.crossOrigin = 'anonymous'; // lets the equalizer work on streamed songs too
  return a;
};
const audioEls = [makeAudio(), makeAudio()];
let audioEl = audioEls[0]; // the audio element in use
let spareAudio = audioEls[1]; // the next song waits here (see readySpare)
let spareKey = null; // which loaded-ahead song spareAudio holds
// Spotify-style interruptions: our own "playing" intent. Android pauses the audio when a notification
// sound or another app grabs the speaker for a moment; we keep this true and carry on. Only a real
// stop (the user, headphones unplugged, the sleep timer) sets it false, via pause().
let wantPlaying = false;
let resumeTimer = null;
// A song that won't play is retried once, then skipped so a playlist keeps going (reset on success).
let retriedId = null;
let failStreak = 0;
// iPhones may refuse to start a second element while locked, so there one element is reused.
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const videoEl = document.createElement('video');
videoEl.preload = 'auto';
videoEl.crossOrigin = 'anonymous';
videoEl.playsInline = true;
videoEl.setAttribute('playsinline', '');
videoEl.setAttribute('webkit-playsinline', '');
videoEl.className = 'mantify-video';

// The video lives here while no video screen is open (it keeps playing, as sound only).
const holder = document.createElement('div');
holder.className = 'video-holder';
holder.setAttribute('aria-hidden', 'true');
holder.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none';
document.body.appendChild(holder);
holder.appendChild(videoEl);

let el = audioEl; // the element playing now
const allMedia = [...audioEls, videoEl];
export const videoElement = videoEl;

// 0.1 s of silence, used to unlock audio on iPhones (see unlock() below).
const SILENT = (() => {
  const n = 800;
  const v = new DataView(new ArrayBuffer(44 + n));
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
})();
const isSilent = (m = audioEl) => m.src === SILENT;

function loadSaved() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}
const saved = loadSaved();

export const player = reactive({
  queue: [], // track ids in play order
  original: null, // unshuffled order while shuffle is on
  index: -1,
  context: null, // { type, id, name } - "Playing from"
  playing: false,
  loading: false,
  waiting: false, // buffering
  currentTime: 0,
  duration: 0,
  buffered: 0, // seconds loaded ahead
  volume: saved.volume ?? 0.8,
  muted: saved.muted ?? false,
  shuffle: saved.shuffle ?? false,
  smart: saved.smart ?? false, // Smart Shuffle: shuffle with recommended songs mixed in
  recommended: saved.recommended ?? [], // ids Smart Shuffle added (shown with a sparkle)
  repeat: saved.repeat ?? 'off', // off | all | one
  speed: saved.speed ?? 1,
  video: false, // showing the video of the current song
  source: '', // device | account | stream | video
  sleepAt: null,
  sleepEndOfTrack: false,
  seeks: 0, // goes up with every jump in the song (your other devices follow it)
  needsTap: false, // the browser wants a tap before it allows sound
  eq: { enabled: saved.eq?.enabled ?? false, preset: saved.eq?.preset ?? 'Flat', gains: saved.eq?.gains ?? [...EQ_PRESETS.Flat] },
});

export const getPlayable = (id) => getTrack(id);
export const currentTrack = computed(() => getPlayable(player.queue[player.index]) || null);
export const upNext = computed(() =>
  player.queue
    .map((id, i) => ({ i, track: getPlayable(id) }))
    .slice(player.index + 1)
    .filter((x) => x.track),
);
// A song's video id: its own (catalog songs) or one matched to it in the background (songs on the
// phone, see store/phoneVideos.js), so you can watch a video for the music on your phone when online.
export const videoIdOf = (t) => (t && (t.youtubeId || t.videoId)) || null;
export const hasVideo = (t) => Boolean(videoIdOf(t));

// ---------- volume ----------
// In the Android app the volume is the phone's own media volume (the same as its volume buttons), so
// it can be read and changed from your other devices too. In a browser it is the player's own.
let systemVolume = false;
const level = () => (player.muted ? 0 : systemVolume ? 1 : player.volume);
function applyVolume() {
  if (remote) return;
  for (const m of allMedia) m.volume = level();
}

// ---------- while another of your devices plays (store/devices.js) ----------
// Then this device is silent and shows what that one plays: `player` holds its song, queue and
// position, and every control below is handed to `remote`. It answers true when it dealt with it.
let remote = null;
let ownSound = null; // this device's own volume, back when it plays again
export const isRemote = () => Boolean(remote);

export function startRemote(handler) {
  if (!remote) ownSound = { volume: player.volume, muted: player.muted };
  remote = handler;
  wantPlaying = false;
  loadToken++;
  clearTimeout(resumeTimer);
  clearTimeout(sleepTimer);
  clearAhead();
  for (const m of allMedia) {
    if (!m.getAttribute('src')) continue;
    m.pause();
    m.removeAttribute('src');
    m.load();
  }
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
  Object.assign(player, { video: false, source: '', buffered: 0, needsTap: false });
  nativeArtFor = null;
  MantifyMedia?.stop().catch(() => {});
}

/** This device is on its own again: paused, on the same song. */
export function endRemote() {
  if (!remote) return;
  remote = null;
  Object.assign(player, { ...ownSound, playing: false, loading: false, waiting: false, sleepAt: null, sleepEndOfTrack: false });
  ownSound = null;
  applyVolume();
}

/** Loads the current song on this device, from a position. */
export const playHere = ({ play: autoplay, at = 0 }) => load(Math.max(0, player.index), { autoplay, startAt: at });

applyVolume();
if (MantifyDevice) {
  const changed = ({ value }) => {
    if (!Number.isFinite(value)) return;
    const mine = { volume: value, muted: value === 0 };
    if (remote) ownSound = mine;
    else Object.assign(player, mine);
    systemVolume = true;
    applyVolume();
  };
  MantifyDevice.getVolume()
    .then((v) => {
      changed(v);
      MantifyDevice.addListener('volume', changed);
    })
    .catch(() => {});
}

// ---------- persistence ----------
let persistTimer = null;
function persist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const extra = {};
    for (const id of player.queue) {
      if (transient[id]) extra[id] = { ...transient[id], cover: null };
    }
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          queue: player.queue,
          original: player.original,
          index: player.index,
          context: player.context,
          time: el.currentTime || player.currentTime || 0,
          video: player.video,
          volume: (ownSound || player).volume,
          muted: (ownSound || player).muted,
          shuffle: player.shuffle,
          smart: player.smart,
          recommended: player.recommended.filter((id) => player.queue.includes(id)),
          repeat: player.repeat,
          speed: player.speed,
          eq: player.eq,
          streamTracks: extra,
        }),
      );
    } catch {}
  }, 400);
}
watch(() => [player.queue.length, player.index, player.volume, player.muted, player.shuffle, player.smart, player.recommended.length, player.repeat, player.speed, player.video, player.eq.enabled, player.eq.preset, player.context], persist, { deep: true });

/** Restores the last queue (paused) once the library is loaded. */
export function initPlayer() {
  const s = loadSaved();
  for (const [id, t] of Object.entries(s.streamTracks || {})) if (!getTrack(id) && t?.id) transient[id] = t;
  const queue = (s.queue || []).filter((id) => getPlayable(id) && !String(id).startsWith('there:'));
  if (!queue.length) return;
  player.queue = queue;
  player.original = s.original ? s.original.filter((id) => getPlayable(id)) : null;
  player.context = s.context || null;
  player.video = false; // videos don't resume by themselves
  const idx = Math.min(Math.max(0, queue.indexOf(s.queue?.[s.index])), queue.length - 1);
  load(idx, { autoplay: false, startAt: s.time || 0 });
}

/** Stops everything and empties the queue (used when logging out). */
export function resetPlayer() {
  endRemote();
  wantPlaying = false;
  clearTimeout(resumeTimer);
  clearAhead();
  for (const m of allMedia) {
    m.pause();
    m.removeAttribute('src');
    m.load();
  }
  Object.assign(player, { queue: [], original: null, recommended: [], index: -1, context: null, playing: false, loading: false, currentTime: 0, duration: 0, video: false, source: '' });
  localStorage.removeItem(STORAGE_KEY);
  nativeSync();
}

// ---------- loading & playback ----------
let loadToken = 0;
let objectUrl = null;

function use(target) {
  if (el !== target) {
    const old = el;
    el = target;
    old.pause();
    old.removeAttribute('src');
    old.load();
  }
  el.defaultPlaybackRate = player.speed;
  el.playbackRate = player.speed;
  el.volume = level();
}

function setSource(target, src, startAt) {
  use(target);
  el.src = src;
  aheadSwitched(src);
  el.defaultPlaybackRate = player.speed;
  el.playbackRate = player.speed;
  if (startAt > 0) {
    const m = el;
    m.addEventListener('loadedmetadata', () => (m.currentTime = Math.min(startAt, (m.duration || startAt + 1) - 1)), { once: true });
  }
}

/** The next song is already set up in the spare audio element: switch to it (no set-up pause). */
function swapToSpare(startAt) {
  const next = spareAudio;
  spareAudio = audioEl; // the finished element waits for the song after (use() empties it)
  audioEl = next;
  spareKey = null;
  use(audioEl);
  aheadSwitched(audioEl.src);
  if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) player.duration = audioEl.duration;
  if (startAt > 0) {
    const m = audioEl;
    const go = () => (m.currentTime = Math.min(startAt, (m.duration || startAt + 1) - 1));
    if (m.readyState >= 1) go();
    else m.addEventListener('loadedmetadata', go, { once: true });
  }
}

async function load(i, { autoplay = true, startAt = 0, video } = {}) {
  const id = player.queue[i];
  const t = getPlayable(id);
  if (!t) return;
  if (video !== undefined) player.video = video;
  if (player.video && !hasVideo(t)) player.video = false;
  player.index = i;
  player.currentTime = startAt;
  player.duration = t.duration || 0;
  player.buffered = 0;
  player.loading = true;
  player.waiting = false;
  const token = ++loadToken;
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  // Sources, best first: the video (if asked for), the file on this device, the copy in your
  // account, then streaming. URLs are set right away to keep the tap "gesture" on iPhones.
  if (player.video) {
    const early = takeAhead(t, true);
    if (!early && !canReachServer.value) {
      player.video = false;
      toast("Videos need a connection. Playing the song instead.");
    } else {
      player.source = 'video';
      setSource(videoEl, early || apiUrl(`/api/video/${videoIdOf(t)}`), startAt);
      return started(t, token, autoplay);
    }
  }
  if (t.source === 'phone') {
    // A song on this phone: plays straight from its file, with no connection.
    if (!engine.base) {
      try {
        await startEngine();
      } catch {}
      if (token !== loadToken) return;
      if (!engine.base) {
        player.loading = false;
        toast("Songs on your phone can't play right now. Close Mantify and open it again.");
        return;
      }
    }
    player.source = 'phone';
    setSource(audioEl, apiUrl(`/api/local/${t.mediaId}`), startAt);
    return started(t, token, autoplay);
  }
  if (!t.downloaded) {
    // Already loaded in the background while the previous song played: starts with no wait.
    const early = takeAhead(t, false);
    if (early) {
      player.source = 'stream';
      const spareReady = spareKey === aheadKey(t, false) && spareAudio.src === early && spareAudio.readyState >= 2 && !spareAudio.error;
      if (spareReady) swapToSpare(startAt);
      else setSource(audioEl, early, startAt);
      return started(t, token, autoplay);
    }
    if (t.youtubeId) {
      player.source = 'stream';
      // Played before? The song is kept on this device: play it from there, instantly and offline.
      const cached = await getCached(t.youtubeId);
      if (token !== loadToken) return;
      if (cached) {
        objectUrl = URL.createObjectURL(cached);
        setSource(audioEl, objectUrl, startAt);
      } else {
        setSource(audioEl, apiUrl(`/api/stream/${t.youtubeId}`), startAt);
        cacheStreamSoon(t); // keep a copy so next time is instant
      }
      return started(t, token, autoplay);
    }
  }
  let blob = null;
  try {
    blob = await getAudio(t.id);
  } catch {}
  if (token !== loadToken) return;
  if (!blob) {
    if (t.youtubeId) {
      // The file was cleared from this device: stream it instead.
      updateTrack(t.id, { downloaded: false });
      player.source = 'stream';
      setSource(audioEl, apiUrl(`/api/stream/${t.youtubeId}`), startAt);
      return started(t, token, autoplay);
    }
    player.loading = false;
    toast("This song's file is missing from this device.");
    return;
  }
  objectUrl = URL.createObjectURL(blob);
  player.source = 'device';
  setSource(audioEl, objectUrl, startAt);
  return started(t, token, autoplay);
}

async function started(t, token, autoplay) {
  updateMediaSession();
  persist();
  findColor(t);
  if (!autoplay) return;
  await play();
  if (token !== loadToken) return;
  markPlayed(t.id);
  recordPlay(t);
}

// ---------- the next songs load while this one plays (zero wait between songs) ----------
// Once a song is playing, the next streamed songs (or the next video) are downloaded whole into
// memory in the background. When the song ends, the next one starts from memory at once. Songs
// saved on this device need nothing.
const AHEAD_SONGS = 3;
const AHEAD_VIDEOS = 1;
const AHEAD_MAX_BYTES = 80 * 1024 * 1024;
const ahead = new Map(); // key -> { url, size, ctrl, loading, failed }
let aheadInUse = null; // the key the playing song came from (kept until the song changes)
let aheadRun = 0;
let aheadTimer = null;
const aheadKey = (t, video) => `${video ? 'v' : 'a'}:${t.id}`;

/** The source to load a track ahead from, or null if it needs none (or can't be). */
function aheadSrc(t, video) {
  if (video) {
    const v = videoIdOf(t);
    return v ? apiUrl(`/api/video/${v}`) : null;
  }
  if (!t?.youtubeId) return null;
  if (t.downloaded) return null;
  return apiUrl(`/api/stream/${t.youtubeId}`);
}

/** The tracks that come next, in the order they will play. */
function comingUp(count) {
  const out = [];
  const n = player.queue.length;
  for (let k = 1; k < n && out.length < count; k++) {
    let i = player.index + k;
    if (i >= n) {
      if (player.repeat !== 'all') break;
      i -= n;
    }
    if (i === player.index) break;
    const t = getPlayable(player.queue[i]);
    if (t) out.push(t);
  }
  return out;
}

function dropAhead(key) {
  const e = ahead.get(key);
  if (!e) return;
  if (key === spareKey) clearSpare();
  e.ctrl?.abort();
  if (e.url) URL.revokeObjectURL(e.url);
  ahead.delete(key);
}

function clearSpare() {
  spareKey = null;
  if (!spareAudio.getAttribute('src') || isSilent(spareAudio)) return;
  spareAudio.removeAttribute('src');
  spareAudio.load();
}

/** Puts the very next song (once loaded) into the spare audio element, set up and ready to play. */
function readySpare() {
  const t = comingUp(1)[0];
  const key = t && !player.video && !IOS ? aheadKey(t, false) : null;
  const url = key ? ahead.get(key)?.url : null;
  if (!url) {
    if (spareKey && spareKey !== key) clearSpare();
    return;
  }
  if (spareKey === key && spareAudio.src === url) return;
  spareAudio.src = url;
  spareAudio.load();
  spareKey = key;
}

/** A ready copy of this track, if one was loaded ahead. A half-loaded one is dropped (it streams). */
function takeAhead(t, video) {
  const key = aheadKey(t, video);
  const e = ahead.get(key);
  if (!e) return null;
  if (e.url) return e.url;
  dropAhead(key); // still loading: streaming it directly is quicker than waiting
  return null;
}

/** Called once the player has its new source: frees the copy the previous song played from. */
function aheadSwitched(src) {
  let now = null;
  for (const [key, e] of ahead) if (e.url && e.url === src) now = key;
  const prev = aheadInUse;
  aheadInUse = now;
  if (prev && prev !== now && !keepVideo(prev)) dropAhead(prev);
}

// ---------- the playing song's video gets ready too ----------
// A few seconds into a song that has a video, its video is looked up and (unless the phone is on
// mobile data or Data Saver) loaded in the background. Switching to the video is then instant and
// carries on from the same moment; switching back and forth stays instant for this song.
const VIDEO_READY_DELAY = 3500;
let videoReadyKey = null;
let videoReadyTimer = null;
const keepVideo = (key) => Boolean(key && key === videoReadyKey && currentTrack.value && key === aheadKey(currentTrack.value, true));
const meteredNetwork = () => {
  const c = navigator.connection;
  return Boolean(c && (c.saveData || c.type === 'cellular' || /(^|-)(2g|3g)$/.test(c.effectiveType || '')));
};

function readyVideoSoon() {
  clearTimeout(videoReadyTimer);
  const t = currentTrack.value;
  if (videoReadyKey && !keepVideo(videoReadyKey)) {
    if (videoReadyKey !== aheadInUse) dropAhead(videoReadyKey);
    videoReadyKey = null;
  }
  if (!t || player.video || !hasVideo(t) || !settings.videoAhead) return;
  const key = aheadKey(t, true);
  if (ahead.get(key)?.url || ahead.get(key)?.loading) return;
  videoReadyTimer = setTimeout(() => {
    if (currentTrack.value?.id !== t.id || player.video || !player.playing) return;
    if (!canReachServer.value || navigator.connection?.saveData) return;
    videoReadyKey = key;
    if (meteredNetwork()) return prepareStreams([t], { video: true }); // just the lookup: the video starts fast
    const used = [...ahead.values()].reduce((s, e) => s + e.size, 0);
    if (used > AHEAD_MAX_BYTES || (ahead.get(key)?.failed || 0) >= 2) return prepareStreams([t], { video: true });
    fetchAhead(key, aheadSrc(t, true));
  }, VIDEO_READY_DELAY);
}

async function fetchAhead(key, src) {
  const old = ahead.get(key);
  const entry = { url: null, size: 0, ctrl: new AbortController(), loading: null, failed: old?.failed || 0 };
  ahead.set(key, entry);
  entry.loading = (async () => {
    try {
      // Already kept on this device? Then there is nothing to download.
      const songId = /\/api\/stream\/([A-Za-z0-9_-]{11})/.exec(src)?.[1];
      let blob = songId ? await getCached(songId) : null;
      const kept = Boolean(blob);
      if (!blob) {
        const res = await fetch(src, { signal: entry.ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        blob = await res.blob();
      }
      if (blob.size < 20000) throw new Error('too small');
      if (ahead.get(key) !== entry) return; // no longer wanted
      entry.size = blob.size;
      entry.url = URL.createObjectURL(blob);
      // A song loaded ahead is already a full file: keep it on this device so it stays instant later.
      if (songId && !kept) putCached(songId, blob);
    } catch {
      entry.failed++;
    } finally {
      entry.loading = null;
      entry.ctrl = null;
    }
  })();
  await entry.loading;
}

// Keep a copy of a song that was streamed (not loaded ahead), so it never has to load again. Waits a
// few seconds, so songs skipped at once don't use data for nothing. A copy that fails is tried again.
const caching = new Set();
function cacheStreamSoon(t, tries = 0) {
  if (!t?.youtubeId || t.downloaded || navigator.connection?.saveData) return;
  const id = t.youtubeId;
  if (caching.has(id)) return;
  caching.add(id);
  let failed = false;
  setTimeout(async () => {
    try {
      if ((await isCached(id)) || (!tries && currentTrack.value?.youtubeId !== id)) return;
      const res = await fetch(apiUrl(`/api/stream/${id}`));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (blob.size > 20000) await putCached(id, blob);
    } catch {
      failed = true; // streaming still works
    } finally {
      caching.delete(id);
      if (failed && tries < 3) cacheStreamSoon(t, tries + 1);
    }
  }, tries ? 60000 * tries : 4000);
}

// ---------- looking songs up before they're chosen ----------
// The first time a song is played, the server needs a few seconds to find its stream. The app tells
// it early what is likely to play next: the coming songs in the queue, the top search results, a
// song you point at or press. Several asked together share one lookup on the server.
const prepared = new Map(); // 'a:id' / 'v:id' (with ! when urgent) -> when asked

/** The catalog id to look up for a track, catalog item or id, or null if it plays without one. */
function streamIdOf(x, video) {
  if (!x) return null;
  if (typeof x === 'string') return x;
  if ('youtubeId' in x) {
    if (!x.youtubeId) return null;
    return video || !(x.downloaded || hasCached(x.youtubeId)) ? x.youtubeId : null;
  }
  if (x.kind && x.kind !== 'song' && x.kind !== 'video') return null;
  const saved = getTrack(webId(x.id));
  return !video && (saved?.downloaded || hasCached(x.id)) ? null : x.id;
}

export function prepareStreams(list, { video = false, now = false } = {}) {
  if (!canReachServer.value || navigator.connection?.saveData) return;
  const t = Date.now();
  const ids = [];
  for (const x of list) {
    const id = streamIdOf(x, video);
    const key = `${video ? 'v' : 'a'}${now ? '!' : ''}:${id}`;
    if (!id || ids.includes(id) || t - (prepared.get(key) || 0) < (now ? 20e3 : 15 * 60e3)) continue;
    prepared.set(key, t);
    ids.push(id);
  }
  if (prepared.size > 400) for (const k of [...prepared.keys()].slice(0, 200)) prepared.delete(k);
  if (!ids.length) return;
  const q = `ids=${ids.slice(0, 8).join(',')}${video ? '&video=1' : ''}${now ? '&now=1' : ''}`;
  fetch(apiUrl(`/api/prepare?${q}`)).catch(() => {});
}

async function fillAhead() {
  const run = ++aheadRun;
  if (!canReachServer.value || navigator.connection?.saveData || player.index < 0) return;
  const video = player.video;
  const want = comingUp(video ? AHEAD_VIDEOS : AHEAD_SONGS)
    .filter((t) => !video || hasVideo(t))
    .map((t) => ({ key: aheadKey(t, video), src: aheadSrc(t, video), t }))
    .filter((w) => w.src);
  for (const key of [...ahead.keys()]) if (key !== aheadInUse && !keepVideo(key) && !want.some((w) => w.key === key)) dropAhead(key);
  readySpare();
  // Resolve the next several songs too (just their streams, not the whole file): then each one starts
  // the moment its turn comes, even deep into a playlist, with no wait.
  const later = comingUp(video ? 3 : 8).filter((t) => !ahead.get(aheadKey(t, video))?.url && (!video || hasVideo(t)));
  if (later.length > 1) prepareStreams(later, { video });
  // One at a time, in play order: the music service answers bursts of lookups with a bot check.
  let retry = false;
  for (const w of want) {
    if (run !== aheadRun) return;
    const have = ahead.get(w.key);
    if (have?.url) continue;
    if (have?.loading) {
      await have.loading;
      readySpare();
      continue;
    }
    if (have && have.failed >= 3) continue;
    const used = [...ahead.values()].reduce((s, e) => s + e.size, 0);
    if (used > AHEAD_MAX_BYTES) return;
    await fetchAhead(w.key, w.src);
    if (!ahead.get(w.key)?.url) retry = true;
    else if (run === aheadRun) readySpare();
  }
  // Something could not be loaded (often a moment's refusal): try again a little later.
  if (retry && run === aheadRun) fillAheadSoon(20000);
}

/** Starts (or re-plans) loading ahead a moment from now, once the playing song has its start. */
function fillAheadSoon(delay = 1500) {
  clearTimeout(aheadTimer);
  aheadTimer = setTimeout(fillAhead, delay);
}

function clearAhead() {
  aheadRun++;
  clearTimeout(aheadTimer);
  clearTimeout(videoReadyTimer);
  aheadInUse = null;
  videoReadyKey = null;
  for (const key of [...ahead.keys()]) dropAhead(key);
  clearSpare();
}

// When the queue changes (songs added, moved, shuffled, repeat) the plan follows, while playing.
// Not while the playing song is still starting: a song radio fills the queue right after the
// first song begins loading, and a look-ahead lookup then would slow that first song's start.
// The 'playing' event starts the look-ahead once the song is under way.
watch(
  () => [player.queue.slice(player.index, player.index + 4).join(), player.video, player.repeat, player.shuffle],
  () => !remote && player.playing && !player.loading && fillAheadSoon(800),
);

// Songs that have never been downloaded have no colour yet: take it from their picture.
const colorTried = new Set();
async function findColor(t) {
  const phone = t.source === 'phone' && coverUrl(t);
  if (t.color || (!t.youtubeId && !phone) || colorTried.has(t.id)) return;
  colorTried.add(t.id);
  try {
    const url = phone || (t.artUrl && !/i\.ytimg\.com/.test(t.artUrl) ? apiUrl(`/api/art?u=${encodeURIComponent(t.artUrl)}`) : apiUrl(`/api/thumb/${t.youtubeId}`));
    const res = await fetch(url);
    if (!res.ok) return;
    const { color } = await processCover(await res.blob(), 64);
    if (color) updateTrack(t.id, { color });
  } catch {}
}

export async function play() {
  if (remote?.('play')) return;
  if (!el.src || isSilent(el)) {
    if (player.queue.length) return load(Math.max(0, player.index), { startAt: player.currentTime || 0 });
    return;
  }
  if (player.eq.enabled) applyEq();
  if (eqCtx && eqCtx.state === 'suspended') eqCtx.resume().catch(() => {});
  try {
    await el.play();
  } catch (e) {
    if (e.name !== 'AbortError') player.playing = false;
    if (e.name === 'NotAllowedError' && !player.needsTap) {
      // Browsers stay silent until the page has been tapped once (the music was started from another device).
      player.needsTap = true;
      toast('Tap anywhere to start the music here');
    }
  }
}
window.addEventListener('click', () => {
  if (!player.needsTap) return;
  player.needsTap = false;
  if (!remote && el.paused) play();
});

export const pause = () => {
  if (remote?.('pause')) return;
  wantPlaying = false; // a real pause: don't fight it with an auto-resume
  clearTimeout(resumeTimer);
  el.pause();
};
/** Something else makes the sound now (the DJ page): stop, also a song that is only just loading. */
export function standDown() {
  if (remote || !player.loading) return player.playing && pause();
  pause();
  loadToken++;
  el.removeAttribute('src'); // play() loads it again
  el.load();
  Object.assign(player, { playing: false, loading: false, waiting: false });
}
export const toggle = () => ((remote ? !player.playing : el.paused) ? play() : pause());

/** Plays a list of track ids, starting at startIndex. options.video: show videos. */
export function playList(ids, startIndex = 0, context = null, { video = false } = {}) {
  if (!ids.length) return;
  // Tapping a song to play opens the full player (phones), so you go straight to what's playing.
  if (ui.isMobile) ui.nowPlaying = true;
  if (remote?.('list', { ids, i: startIndex, context, video })) return;
  player.context = context;
  player.recommended = [];
  if (player.shuffle) {
    const first = ids[startIndex] ?? ids[0];
    const rest = ids.filter((_, i) => i !== startIndex);
    player.original = [...ids];
    player.queue = [first, ...shuffled(rest)];
    load(0, { video });
    if (player.smart) smartHooks?.add();
  } else {
    player.original = null;
    player.queue = [...ids];
    load(startIndex, { video });
  }
}

/** Track ids for saved songs, playing songs or catalog search results. */
export const idsFor = (list) => list.map((x) => resolveTrack(x).id);

/** Plays tracks or catalog items (search results are streamed until downloaded). */
export function playTracks(list, startIndex = 0, context = null, options = {}) {
  playList(idsFor(list), startIndex, context, options);
}

/** Plays videos in Mantify's own video player. */
export function playVideos(list, startIndex = 0, context = null) {
  playTracks(list, startIndex, context, { video: true });
}

/** Plays a whole list in random order. */
export function shufflePlay(ids, context = null) {
  if (!ids.length) return;
  const first = Math.floor(Math.random() * ids.length);
  if (remote?.('list', { ids, i: first, context, shuffle: true })) return;
  player.shuffle = true;
  playList(ids, first, context);
}

export function jumpTo(i) {
  if (i < 0 || i >= player.queue.length || remote?.('jump', i)) return;
  load(i);
}

export function next() {
  if (!player.queue.length || remote?.('next')) return;
  if (player.index < player.queue.length - 1) load(player.index + 1);
  else load(0, { autoplay: player.repeat === 'all' || player.playing });
}

export function prev() {
  if (remote?.('prev')) return;
  if (el.currentTime > 3 || player.index <= 0) {
    seek(0);
    return;
  }
  load(player.index - 1);
}

export function seek(t) {
  if (!Number.isFinite(t) || remote?.('seek', Math.max(0, t))) return;
  player.seeks++;
  el.currentTime = Math.max(0, Math.min(t, el.duration || t));
  player.currentTime = el.currentTime;
  updatePosition();
}
export const seekBy = (d) => seek((remote ? player.currentTime : el.currentTime) + d);

export function setVolume(v) {
  player.volume = Math.max(0, Math.min(1, v));
  player.muted = player.volume === 0;
  if (remote?.('volume', { volume: player.volume, muted: player.muted })) return;
  if (systemVolume) MantifyDevice.setVolume({ value: player.volume }).catch(() => {});
  applyVolume();
}
export function toggleMute() {
  player.muted = !player.muted;
  if (!player.muted && player.volume === 0) return setVolume(0.5);
  if (remote?.('volume', { volume: player.volume, muted: player.muted })) return;
  applyVolume();
}

/** The volume as set on another device. */
export function setSound({ volume, muted }) {
  if (volume !== player.volume) setVolume(volume);
  player.muted = Boolean(muted);
  applyVolume();
}

export function setSpeed(s) {
  player.speed = s;
  if (remote?.('speed', s)) return;
  for (const m of allMedia) {
    m.defaultPlaybackRate = s;
    m.playbackRate = s;
  }
  updatePosition();
}

export function cycleRepeat() {
  player.repeat = player.repeat === 'off' ? 'all' : player.repeat === 'all' ? 'one' : 'off';
  remote?.('repeat', player.repeat);
}

/** Switches the current song between its video and sound only, keeping the position. */
export function setVideoMode(on) {
  const t = currentTrack.value;
  if (!t) return;
  if (on && !hasVideo(t)) return toast('This song has no video.');
  if (on === player.video) return;
  if (on && !canReachServer.value && !ahead.get(aheadKey(t, true))?.url) return toast('Videos need an internet connection.');
  const at = el.currentTime || player.currentTime;
  remote?.('video'); // a video is watched here, so the music comes to this device
  load(player.index, { autoplay: player.playing || on, startAt: at, video: on });
}

function shuffled(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function setShuffle(on) {
  const current = player.queue[player.index];
  if (on) {
    player.shuffle = true;
    if (!player.queue.length) return;
    player.original = [...player.queue];
    const rest = player.queue.filter((_, i) => i !== player.index);
    player.queue = [current, ...shuffled(rest)];
    player.index = 0;
    return;
  }
  player.shuffle = false;
  if (player.original) {
    const original = [...player.original];
    if (current && !original.includes(current)) {
      // Playing a song that was not in the list (a Smart Shuffle pick): keep it where it played.
      const before = player.queue.slice(0, player.index).reverse().find((id) => original.includes(id));
      original.splice(before ? original.indexOf(before) + 1 : 0, 0, current);
    }
    player.queue = original;
    player.index = Math.max(0, player.queue.indexOf(current));
  }
  player.original = null;
}

// Smart Shuffle lives in radio.js (it asks the server for recommendations); it registers here.
let smartHooks = null;
export function setSmartHooks(hooks) {
  smartHooks = hooks;
}

/** The shuffle button: off -> shuffle -> Smart Shuffle -> off (Smart Shuffle needs the server). */
export function toggleShuffle() {
  if (remote?.('shuffle')) return;
  if (!player.shuffle) {
    setShuffle(true);
    return;
  }
  if (!player.smart && smartHooks && canReachServer.value && player.queue.length) {
    player.smart = true;
    smartHooks.add();
    return;
  }
  if (player.smart) {
    player.smart = false;
    smartHooks?.remove();
  }
  setShuffle(false);
}

/** Adds Smart Shuffle picks to the queue (only in the shuffled order; turning it off removes them). */
export function insertRecommended(picks) {
  // picks: [{ id, at }] where `at` is a queue position after the current song
  const sorted = [...picks].sort((a, b) => b.at - a.at);
  for (const p of sorted) {
    if (player.queue.includes(p.id)) continue;
    const at = Math.min(Math.max(player.index + 1, p.at), player.queue.length);
    player.queue.splice(at, 0, p.id);
    player.recommended.push(p.id);
  }
}

/** Takes the Smart Shuffle picks out of the queue (except the one playing now). */
export function removeRecommended() {
  const current = player.queue[player.index];
  const picks = new Set(player.recommended.filter((id) => id !== current));
  if (picks.size) {
    const before = player.queue.slice(0, player.index).filter((id) => picks.has(id)).length;
    player.queue = player.queue.filter((id) => !picks.has(id));
    player.index -= before;
  }
  player.recommended = player.recommended.filter((id) => id === current);
}

// ---------- queue editing ----------
export function addToQueue(list) {
  const ids = idsFor(list);
  if (!player.queue.length) return playList(ids, 0, null);
  if (remote?.('add', ids)) return;
  player.queue.push(...ids);
  if (player.original) player.original.push(...ids);
}

export function playNext(list) {
  const ids = idsFor(list);
  if (!player.queue.length) return playList(ids, 0, null);
  if (remote?.('playnext', ids)) return;
  player.queue.splice(player.index + 1, 0, ...ids);
  if (player.original) {
    const at = player.original.indexOf(player.queue[player.index]);
    player.original.splice(at + 1, 0, ...ids);
  }
}

export function removeFromQueue(i) {
  if (i === player.index || i < 0 || i >= player.queue.length || remote?.('remove', i)) return;
  const [id] = player.queue.splice(i, 1);
  if (i < player.index) player.index--;
  if (player.original) {
    const at = player.original.indexOf(id);
    if (at >= 0) player.original.splice(at, 1);
  }
}

/** Moves a song that is still to come to another place in the queue. */
export function moveInQueue(from, to) {
  const last = player.queue.length - 1;
  if (from <= player.index || from > last) return;
  to = Math.max(player.index + 1, Math.min(last, to));
  if (from === to || remote?.('move', { from, to })) return;
  player.queue.splice(to, 0, ...player.queue.splice(from, 1));
}

export function clearUpNext() {
  if (remote?.('clear')) return;
  player.queue.splice(player.index + 1);
  if (player.original) player.original = [...player.queue];
}

/** Called when a song can no longer be played at all (an imported file was deleted). */
export function forgetTrack(id) {
  if (remote) return; // the song plays on another device
  const wasCurrent = player.queue[player.index] === id;
  const before = player.queue.slice(0, player.index).filter((x) => x === id).length;
  player.queue = player.queue.filter((x) => x !== id);
  if (player.original) player.original = player.original.filter((x) => x !== id);
  player.index -= before;
  if (wasCurrent) {
    wantPlaying = false;
    el.pause();
    el.removeAttribute('src');
    el.load();
    if (player.queue.length) load(Math.min(player.index, player.queue.length - 1), { autoplay: player.playing });
    else {
      player.index = -1;
      player.playing = false;
    }
  }
}

// ---------- video screens ----------
// Screens that show the video register their box; the newest one shows it.
const hosts = [];
function placeVideo() {
  const target = hosts[hosts.length - 1] || holder;
  if (videoEl.parentNode !== target) target.appendChild(videoEl); // moving keeps it playing
}
export function attachVideo(box) {
  if (!hosts.includes(box)) hosts.push(box);
  placeVideo();
}
export function detachVideo(box) {
  const i = hosts.indexOf(box);
  if (i >= 0) hosts.splice(i, 1);
  placeVideo();
}

// ---------- media events ----------
let lastPersist = 0;
const mine = (e) => !remote && e.target === el && !isSilent(el);

function updateBuffered() {
  const b = el.buffered;
  const t = el.currentTime;
  for (let i = 0; i < b.length; i++) {
    if (b.start(i) <= t + 0.5 && b.end(i) >= t) {
      player.buffered = b.end(i);
      return;
    }
  }
  player.buffered = t;
}

// Reads the server's reason when a stream fails (e.g. the song is unavailable).
async function explainFailure(src, fallback) {
  try {
    if (src.startsWith('/') || src.startsWith('http')) {
      const r = await fetch(src, { headers: { Range: 'bytes=0-1' } });
      if (!r.ok) {
        const j = await r.json().catch(() => null);
        if (j?.error) return toastError(j.error);
      }
    }
  } catch {}
  toastError(fallback);
}

// After an outside interruption (a notification sound, another app's short sound), try to carry on.
// If something holds the speaker for good (another music app, a phone call), give up and stay paused.
let resumeStarts = [];
function resumeAfterInterruption(tries = 0) {
  clearTimeout(resumeTimer);
  if (!wantPlaying || !el.paused || !el.src || isSilent(el) || el.ended) return;
  if (tries === 0) {
    // If we're being cut off over and over in a short time, stop fighting it and stay paused.
    const now = Date.now();
    resumeStarts = resumeStarts.filter((t) => now - t < 10000);
    resumeStarts.push(now);
    if (resumeStarts.length > 6) {
      wantPlaying = false;
      player.playing = false;
      setPlaybackState('paused');
      persist();
      return;
    }
  }
  el.play().then(
    () => {},
    () => {
      if (wantPlaying && tries < 4) resumeTimer = setTimeout(() => resumeAfterInterruption(tries + 1), 300 + tries * 450);
      else if (wantPlaying) {
        wantPlaying = false;
        player.playing = false;
        setPlaybackState('paused');
        persist();
      }
    },
  );
}

/** Moves to the next song (wrapping when repeat-all); returns false if there's nowhere to go. */
function playNextOrStop() {
  if (player.index < player.queue.length - 1) {
    load(player.index + 1);
    return true;
  }
  if (player.repeat === 'all' && player.queue.length) {
    load(0);
    return true;
  }
  return false;
}

for (const m of allMedia) {
  m.addEventListener('play', (e) => {
    if (!mine(e)) return;
    wantPlaying = true;
    player.playing = true;
    setPlaybackState('playing');
  });
  m.addEventListener('playing', (e) => {
    if (!mine(e)) return;
    player.waiting = false;
    player.loading = false;
    player.needsTap = false;
    retriedId = null; // this song is playing: forget earlier failures
    failStreak = 0;
    // Now that this song is under way, load the next songs (sooner when this one plays from memory).
    // The video is NOT loaded here: it loads only if you switch to it, so audio playback uses no extra
    // data for a video you may never watch.
    fillAheadSoon(el.src.startsWith('blob:') ? 300 : 1500);
  });
  m.addEventListener('waiting', (e) => mine(e) && (player.waiting = true));
  m.addEventListener('canplay', (e) => {
    if (!mine(e)) return;
    player.waiting = false;
    player.loading = false;
  });
  m.addEventListener('pause', (e) => {
    if (!mine(e)) return;
    // Did we ask for this? If wantPlaying is still true, Android paused us for an outside sound (a
    // notification, a short clip in another app). Keep going, like Spotify, instead of stopping.
    const nearEnd = el.ended || (Number.isFinite(el.duration) && el.duration > 0 && el.currentTime >= el.duration - 0.5);
    if (wantPlaying && el.src && !isSilent(el) && !nearEnd) {
      resumeAfterInterruption();
      return;
    }
    player.playing = false;
    setPlaybackState('paused');
    persist();
  });
  m.addEventListener('progress', (e) => mine(e) && updateBuffered());
  m.addEventListener('timeupdate', (e) => {
    if (!mine(e)) return;
    trackListening(currentTrack.value, el.currentTime, !el.paused);
    player.currentTime = el.currentTime;
    updateBuffered();
    if (Date.now() - lastPersist > 3000) {
      lastPersist = Date.now();
      persist();
      if (ms) updatePosition(); // the native notification works the position out by itself
    }
  });
  m.addEventListener('durationchange', (e) => {
    if (!mine(e) || !Number.isFinite(el.duration)) return;
    player.duration = el.duration;
    const t = currentTrack.value;
    if (t && (!t.duration || Math.abs(t.duration - el.duration) > 1.5)) updateTrack(t.id, { duration: el.duration });
    updatePosition();
  });
  m.addEventListener('ended', (e) => {
    if (!mine(e)) return;
    if (player.sleepEndOfTrack) {
      cancelSleep();
      toast('Sleep timer: goodnight');
      return;
    }
    if (player.repeat === 'one') {
      el.currentTime = 0;
      play();
    } else if (!playNextOrStop()) {
      el.currentTime = 0;
      player.currentTime = 0;
    }
  });
  m.addEventListener('error', (e) => {
    if (!mine(e) || !el.getAttribute('src')) return;
    const src = el.currentSrc || el.src;
    player.playing = false;
    player.loading = false;
    player.waiting = false;
    if (el === videoEl) {
      // No video right now: carry on with the song.
      const at = player.currentTime;
      toast("The video can't be played right now. Playing the song instead.");
      load(player.index, { autoplay: true, startAt: at, video: false });
      return;
    }
    // A song that won't play shouldn't stop the playlist. Try it once more, then move on (Spotify does
    // the same). A song saved on this device that errors is really broken, so don't loop on it.
    const t = currentTrack.value;
    const id = t?.id || src;
    const streamed = player.source === 'stream';
    if (streamed && retriedId !== id) {
      retriedId = id;
      load(player.index, { autoplay: true, startAt: Math.max(0, player.currentTime || 0) });
      return;
    }
    failStreak++;
    if (failStreak < 12 && playNextOrStop()) {
      retriedId = null;
      toast('Skipping a song that can’t be played right now');
      return;
    }
    wantPlaying = false;
    failStreak = 0;
    explainFailure(src, 'This song could not be played.');
  });
}

// iPhones only allow sound after a tap; unlock the audio element on the first one.
function unlock() {
  window.removeEventListener('pointerdown', unlock, true);
  for (const a of audioEls) {
    if (a.src) continue;
    a.src = SILENT;
    a.play()
      .then(() => isSilent(a) && a.pause())
      .catch(() => {})
      .finally(() => isSilent(a) && a.removeAttribute('src'));
  }
}
window.addEventListener('pointerdown', unlock, true);

// ---------- lock screen / notification controls ----------
// In the Android app the notification is native (MantifyMedia): it keeps the music going with the
// screen off and shows the buttons on the lock screen, headphones and Bluetooth devices.
const ms = !MantifyMedia && 'mediaSession' in navigator ? navigator.mediaSession : null;

let nativeArtFor = null; // the song whose picture the notification shows
async function nativeArtwork(t) {
  try {
    let blob = t.cover instanceof Blob ? t.cover : null;
    if (!blob && t.thumb?.startsWith('data:')) blob = await (await fetch(t.thumb)).blob();
    if (!blob && t.source === 'phone' && coverUrl(t)) {
      const res = await fetch(coverUrl(t));
      if (res.ok) blob = await res.blob();
    }
    if (!blob && t.youtubeId && canReachServer.value) {
      const url = t.artUrl && !/i\.ytimg\.com/.test(t.artUrl) ? apiUrl(`/api/art?u=${encodeURIComponent(t.artUrl)}`) : apiUrl(`/api/thumb/${t.youtubeId}`);
      const res = await fetch(url);
      if (res.ok) blob = await res.blob();
    }
    return blob ? await imageDataUrl(blob, 320, 0.82) : null;
  } catch {
    return null;
  }
}
// The DJ page (store/dj.js) borrows the notification while its decks play.
let lent = null;
let lentShown = null;
export function lendControls(handlers) {
  lent = handlers;
  lentShown = null;
  nativeArtFor = null;
  if (!handlers) nativeSync();
}
const borrowed = () => Boolean(lent) && !player.playing;
lendControls.show = async (s) => {
  lentShown = s;
  if (!MantifyMedia || !borrowed()) return;
  const { track, ...rest } = s;
  let artwork;
  if (nativeArtFor !== track.id) {
    nativeArtFor = track.id;
    artwork = await nativeArtwork(track);
    if (lentShown?.track.id !== track.id) return;
  }
  const data = { title: track.title || 'Mantify', artist: track.artist || '', album: track.album || '', ...rest, ...lentShown, canPrev: true, canNext: true };
  delete data.track;
  if (artwork !== undefined) data.artwork = artwork;
  MantifyMedia.update(data).catch(() => {});
};

async function nativeSync() {
  if (!MantifyMedia || remote || borrowed()) return;
  const t = currentTrack.value;
  if (!t) {
    nativeArtFor = null;
    MantifyMedia.stop().catch(() => {});
    return;
  }
  let artwork;
  if (nativeArtFor !== t.id) {
    nativeArtFor = t.id;
    artwork = await nativeArtwork(t);
    if (currentTrack.value?.id !== t.id) return;
  }
  const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : player.duration || 0;
  const data = {
    title: t.title || 'Mantify',
    artist: t.artist || '',
    album: t.album || '',
    playing: player.playing,
    position: el.currentTime || player.currentTime || 0,
    duration,
    speed: player.speed,
    canPrev: true,
    canNext: player.index < player.queue.length - 1 || player.repeat === 'all',
  };
  if (artwork !== undefined) data.artwork = artwork;
  MantifyMedia.update(data).catch(() => {});
}
if (MantifyMedia) {
  MantifyMedia.addListener('action', ({ action, position }) => {
    if (borrowed()) return action === 'seekto' ? lent.seek(position) : lent[action]?.();
    if (action === 'play') play();
    else if (action === 'pause') pause();
    else if (action === 'next') next();
    else if (action === 'prev') prev();
    else if (action === 'seekto' && Number.isFinite(position)) seek(position);
  });
  watch(() => [player.queue.length, player.index, player.repeat], () => nativeSync());
}

function updateMediaSession() {
  if (remote) return;
  nativeSync();
  const t = currentTrack.value;
  if (!ms || !t || typeof MediaMetadata === 'undefined') return;
  const art = coverUrl(t);
  ms.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album || 'Mantify',
    artwork: art ? [{ src: art, sizes: '512x512', type: 'image/jpeg' }] : [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
  });
}
function setPlaybackState(s) {
  nativeSync();
  if (ms) ms.playbackState = s;
}
function updatePosition() {
  nativeSync();
  if (!ms || !ms.setPositionState || !Number.isFinite(el.duration) || !el.duration) return;
  try {
    ms.setPositionState({ duration: el.duration, playbackRate: el.playbackRate || 1, position: Math.min(el.currentTime, el.duration) });
  } catch {}
}
if (ms) {
  const handlers = {
    play: () => (borrowed() ? lent.play() : play()),
    pause: () => (borrowed() ? lent.pause() : pause()),
    stop: () => pause(),
    previoustrack: () => prev(),
    nexttrack: () => (borrowed() ? lent.next() : next()),
    seekbackward: (d) => seekBy(-(d.seekOffset || 10)),
    seekforward: (d) => seekBy(d.seekOffset || 10),
    seekto: (d) => seek(d.seekTime),
  };
  for (const [action, fn] of Object.entries(handlers)) {
    try {
      ms.setActionHandler(action, fn);
    } catch {}
  }
}
watch(currentTrack, updateMediaSession);

// ---------- sleep timer ----------
let sleepTimer = null;
export function setSleepTimer(minutes) {
  if (remote?.('sleep', minutes)) return;
  cancelSleep(false);
  if (minutes === 'end') {
    player.sleepEndOfTrack = true;
    toast('Music will stop at the end of this song');
    return;
  }
  player.sleepAt = Date.now() + minutes * 60000;
  sleepTimer = setTimeout(fadeOutAndStop, minutes * 60000);
  toast(`Sleep timer set for ${minutes} minutes`);
}
export function cancelSleep(pauseNow = true) {
  if (remote?.('sleep', null)) return;
  clearTimeout(sleepTimer);
  sleepTimer = null;
  const wasEnd = player.sleepEndOfTrack;
  player.sleepAt = null;
  player.sleepEndOfTrack = false;
  if (pauseNow && wasEnd) pause();
}
function fadeOutAndStop() {
  const m = el;
  const start = m.volume;
  let step = 0;
  const iv = setInterval(() => {
    step++;
    m.volume = Math.max(0, start * (1 - step / 25));
    if (step >= 25) {
      clearInterval(iv);
      pause();
      m.volume = level();
      player.sleepAt = null;
      toast('Sleep timer: goodnight');
    }
  }, 200);
}

// ---------- equalizer (Web Audio, created only when first enabled) ----------
let eqCtx = null;
let eqFilters = [];
let eqPreamp = null;
function ensureEqGraph() {
  if (eqCtx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  try {
    eqCtx = new AC();
    eqPreamp = eqCtx.createGain();
    eqFilters = EQ_BANDS.map((freq, i) => {
      const f = eqCtx.createBiquadFilter();
      f.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.1;
      return f;
    });
    for (const m of allMedia) eqCtx.createMediaElementSource(m).connect(eqPreamp);
    eqFilters.reduce((prevNode, f) => (prevNode.connect(f), f), eqPreamp).connect(eqCtx.destination);
    return true;
  } catch {
    eqCtx = null;
    return false;
  }
}
export function applyEq() {
  if (!player.eq.enabled && !eqCtx) return;
  if (!ensureEqGraph()) {
    toast('Your browser does not support the equalizer.');
    player.eq.enabled = false;
    return;
  }
  const gains = player.eq.enabled ? player.eq.gains : EQ_PRESETS.Flat;
  eqFilters.forEach((f, i) => f.gain.setTargetAtTime(gains[i], eqCtx.currentTime, 0.05));
  const boost = Math.max(0, ...gains);
  eqPreamp.gain.setTargetAtTime(Math.pow(10, -(boost * 0.6) / 20), eqCtx.currentTime, 0.05);
  if (eqCtx.state === 'suspended') eqCtx.resume().catch(() => {});
}
export function setEqPreset(name) {
  player.eq.preset = name;
  player.eq.gains = [...EQ_PRESETS[name]];
  applyEq();
  persist();
}
export function setEqBand(i, gain) {
  player.eq.gains[i] = gain;
  player.eq.preset = 'Custom';
  applyEq();
  persist();
}
export function setEqEnabled(on) {
  player.eq.enabled = on;
  applyEq();
}

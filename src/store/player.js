// The audio engine: queue, shuffle, repeat, equalizer, sleep timer, lock-screen controls.
import { reactive, computed, watch } from 'vue';
import { getTrack, getAudio, markPlayed, coverUrl, updateTrack, findByYoutubeId } from './library.js';
import { toast } from './ui.js';
import { apiUrl } from './net.js';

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

const audio = new Audio();
audio.preload = 'auto';
audio.crossOrigin = 'anonymous'; // lets the equalizer work on streamed songs too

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
const isSilent = () => audio.src === SILENT;

let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
} catch {}

export const player = reactive({
  queue: [], // track ids in play order
  original: null, // unshuffled order while shuffle is on
  index: -1,
  context: null, // { type, id, name } - "Playing from"
  playing: false,
  loading: false,
  currentTime: 0,
  duration: 0,
  volume: saved.volume ?? 0.8,
  muted: saved.muted ?? false,
  shuffle: saved.shuffle ?? false,
  repeat: saved.repeat ?? 'off', // off | all | one
  speed: saved.speed ?? 1,
  sleepAt: null,
  sleepEndOfTrack: false,
  eq: { enabled: saved.eq?.enabled ?? false, preset: saved.eq?.preset ?? 'Flat', gains: saved.eq?.gains ?? [...EQ_PRESETS.Flat] },
});

// Songs streamed from YouTube that aren't downloaded (yet). Queue ids look like "yt:<videoId>".
export const streamTracks = reactive(saved.streamTracks || {});
const isStreamId = (id) => typeof id === 'string' && id.startsWith('yt:');

/** A library song or a streamed YouTube song, by queue id. */
export function getPlayable(id) {
  if (isStreamId(id)) return streamTracks[id] || null;
  return getTrack(id);
}

export function toStreamTrack(v) {
  return {
    id: `yt:${v.id}`,
    youtubeId: v.id,
    stream: true,
    kind: v.kind || 'video',
    title: v.title || 'YouTube video',
    artist: v.artist || String(v.channel || '').replace(/\s+-\s+Topic$/i, '') || 'YouTube',
    channel: v.channel || '',
    album: v.album || '',
    duration: v.duration || null,
    artUrl: v.cover || (v.kind === 'song' ? v.thumbnail : `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`),
    thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    cover: null,
    color: null,
    liked: false,
  };
}

export const currentTrack = computed(() => getPlayable(player.queue[player.index]) || null);
export const upNext = computed(() => player.queue.slice(player.index + 1).map(getPlayable).filter(Boolean));

audio.volume = player.muted ? 0 : player.volume;

// ---------- persistence ----------
let persistTimer = null;
function persist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        queue: player.queue,
        original: player.original,
        index: player.index,
        context: player.context,
        time: audio.currentTime || 0,
        volume: player.volume,
        muted: player.muted,
        shuffle: player.shuffle,
        repeat: player.repeat,
        speed: player.speed,
        eq: player.eq,
        streamTracks: Object.fromEntries(player.queue.filter(isStreamId).map((id) => [id, streamTracks[id]]).filter(([, t]) => t)),
      }),
    );
  }, 400);
}
watch(() => [player.queue.length, player.index, player.volume, player.muted, player.shuffle, player.repeat, player.speed, player.eq.enabled, player.eq.preset, player.context], persist, { deep: true });

/** Restores the last queue (paused) once the library is loaded. */
export function initPlayer() {
  const queue = (saved.queue || []).filter((id) => getPlayable(id));
  if (!queue.length) return;
  player.queue = queue;
  player.original = saved.original ? saved.original.filter((id) => getPlayable(id)) : null;
  player.context = saved.context || null;
  const idx = Math.min(Math.max(0, queue.indexOf(saved.queue?.[saved.index])), queue.length - 1);
  load(idx, { autoplay: false, startAt: saved.time || 0 });
}

// ---------- loading & playback ----------
let loadToken = 0;
let objectUrl = null;

function setSource(src, startAt) {
  audio.src = src;
  audio.defaultPlaybackRate = player.speed;
  audio.playbackRate = player.speed;
  if (startAt > 0) {
    audio.addEventListener('loadedmetadata', () => (audio.currentTime = Math.min(startAt, audio.duration - 1 || startAt)), { once: true });
  }
}

async function load(i, { autoplay = true, startAt = 0 } = {}) {
  const id = player.queue[i];
  if (!id) return;
  player.index = i;
  player.currentTime = startAt;
  player.duration = getPlayable(id)?.duration || 0;
  player.loading = true;
  const token = ++loadToken;

  // A YouTube song: play the downloaded copy if we have it (works offline), otherwise stream it.
  let libraryId = id;
  if (isStreamId(id)) {
    const local = findByYoutubeId(id.slice(3));
    if (local) libraryId = local.id;
    else {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null;
      setSource(apiUrl(`/api/stream/${id.slice(3)}`), startAt); // set right away: keeps the tap "gesture" on iPhones
      updateMediaSession();
      persist();
      prepareNext();
      if (autoplay) await play();
      return;
    }
  }

  let blob = null;
  try {
    blob = await getAudio(libraryId);
  } catch {}
  if (token !== loadToken) return;
  if (!blob) {
    player.loading = false;
    toast("This song's file is missing from storage.");
    return;
  }
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(blob);
  setSource(objectUrl, startAt);
  updateMediaSession();
  persist();
  prepareNext();
  if (autoplay) {
    await play();
    markPlayed(libraryId);
  }
}

// Ask the server to get the next streamed song ready, so it starts without delay.
function prepareNext() {
  const nextId = player.queue[player.index + 1];
  if (isStreamId(nextId) && !findByYoutubeId(nextId.slice(3))) fetch(apiUrl(`/api/prepare/${nextId.slice(3)}`)).catch(() => {});
}

/** Plays YouTube search results in Mantify's player (streamed until downloaded). */
export function playYouTube(items, startIndex = 0, context = null) {
  const ids = items.map((v) => {
    const t = toStreamTrack(v);
    streamTracks[t.id] = t;
    return t.id;
  });
  playList(ids, startIndex, context || { type: 'youtube', name: 'YouTube' });
}

export async function play() {
  if (!audio.src || isSilent()) {
    if (player.queue.length) return load(Math.max(0, player.index));
    return;
  }
  if (player.eq.enabled) applyEq();
  if (eqCtx && eqCtx.state === 'suspended') eqCtx.resume().catch(() => {});
  try {
    await audio.play();
  } catch (e) {
    if (e.name !== 'AbortError') player.playing = false;
  }
}

export const pause = () => audio.pause();
export const toggle = () => (audio.paused ? play() : pause());

/** Plays a list of track ids, starting at startIndex. */
export function playList(ids, startIndex = 0, context = null) {
  if (!ids.length) return;
  player.context = context;
  if (player.shuffle) {
    const first = ids[startIndex] ?? ids[0];
    const rest = ids.filter((_, i) => i !== startIndex);
    player.original = [...ids];
    player.queue = [first, ...shuffled(rest)];
    load(0);
  } else {
    player.original = null;
    player.queue = [...ids];
    load(startIndex);
  }
}

/** Plays a whole list in random order. */
export function shufflePlay(ids, context = null) {
  if (!ids.length) return;
  player.shuffle = true;
  playList(ids, Math.floor(Math.random() * ids.length), context);
}

export function jumpTo(i) {
  if (i >= 0 && i < player.queue.length) load(i);
}

export function next() {
  if (!player.queue.length) return;
  if (player.index < player.queue.length - 1) load(player.index + 1);
  else load(0, { autoplay: player.repeat === 'all' || player.playing });
}

export function prev() {
  if (audio.currentTime > 3 || player.index <= 0) {
    seek(0);
    return;
  }
  load(player.index - 1);
}

export function seek(t) {
  if (!Number.isFinite(t)) return;
  audio.currentTime = Math.max(0, Math.min(t, audio.duration || t));
  player.currentTime = audio.currentTime;
  updatePosition();
}
export const seekBy = (d) => seek(audio.currentTime + d);

export function setVolume(v) {
  player.volume = Math.max(0, Math.min(1, v));
  player.muted = player.volume === 0;
  audio.volume = player.volume;
}
export function toggleMute() {
  player.muted = !player.muted;
  if (!player.muted && player.volume === 0) player.volume = 0.5;
  audio.volume = player.muted ? 0 : player.volume;
}

export function setSpeed(s) {
  player.speed = s;
  audio.defaultPlaybackRate = s;
  audio.playbackRate = s;
  updatePosition();
}

export function cycleRepeat() {
  player.repeat = player.repeat === 'off' ? 'all' : player.repeat === 'all' ? 'one' : 'off';
}

function shuffled(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function toggleShuffle() {
  const current = player.queue[player.index];
  if (!player.shuffle) {
    player.shuffle = true;
    if (!player.queue.length) return;
    player.original = [...player.queue];
    const rest = player.queue.filter((_, i) => i !== player.index);
    player.queue = [current, ...shuffled(rest)];
    player.index = 0;
  } else {
    player.shuffle = false;
    if (player.original) {
      player.queue = player.original;
      player.index = Math.max(0, player.queue.indexOf(current));
    }
    player.original = null;
  }
}

// ---------- queue editing ----------
export function addToQueue(ids) {
  if (!player.queue.length) return playList(ids, 0, null);
  player.queue.push(...ids);
  if (player.original) player.original.push(...ids);
}

export function playNext(ids) {
  if (!player.queue.length) return playList(ids, 0, null);
  player.queue.splice(player.index + 1, 0, ...ids);
  if (player.original) {
    const at = player.original.indexOf(player.queue[player.index]);
    player.original.splice(at + 1, 0, ...ids);
  }
}

export function removeFromQueue(i) {
  if (i === player.index || i < 0 || i >= player.queue.length) return;
  const [id] = player.queue.splice(i, 1);
  if (i < player.index) player.index--;
  if (player.original) {
    const at = player.original.indexOf(id);
    if (at >= 0) player.original.splice(at, 1);
  }
}

export function clearUpNext() {
  player.queue.splice(player.index + 1);
  if (player.original) player.original = [...player.queue];
}

/** Called when a song is deleted from the library. */
export function forgetTrack(id) {
  const wasCurrent = player.queue[player.index] === id;
  const before = player.queue.slice(0, player.index).filter((x) => x === id).length;
  player.queue = player.queue.filter((x) => x !== id);
  if (player.original) player.original = player.original.filter((x) => x !== id);
  player.index -= before;
  if (wasCurrent) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (player.queue.length) load(Math.min(player.index, player.queue.length - 1), { autoplay: player.playing });
    else {
      player.index = -1;
      player.playing = false;
    }
  }
}

// ---------- audio events ----------
let lastPersist = 0;
audio.addEventListener('play', () => {
  if (isSilent()) return;
  player.playing = true;
  setPlaybackState('playing');
});
audio.addEventListener('pause', () => {
  if (isSilent()) return;
  player.playing = false;
  setPlaybackState('paused');
  persist();
});
audio.addEventListener('timeupdate', () => {
  if (isSilent()) return;
  player.currentTime = audio.currentTime;
  if (Date.now() - lastPersist > 3000) {
    lastPersist = Date.now();
    persist();
    updatePosition();
  }
});
audio.addEventListener('durationchange', () => {
  if (isSilent() || !Number.isFinite(audio.duration)) return;
  player.duration = audio.duration;
  const t = currentTrack.value;
  if (t && (!t.duration || Math.abs(t.duration - audio.duration) > 1.5)) updateTrack(t.id, { duration: audio.duration });
  updatePosition();
});
audio.addEventListener('ended', () => {
  if (isSilent()) return;
  if (player.sleepEndOfTrack) {
    cancelSleep();
    toast('Sleep timer: goodnight 🌙');
    return;
  }
  if (player.repeat === 'one') {
    audio.currentTime = 0;
    play();
  } else if (player.index < player.queue.length - 1) {
    load(player.index + 1);
  } else if (player.repeat === 'all' && player.queue.length) {
    load(0);
  } else {
    audio.currentTime = 0;
    player.currentTime = 0;
  }
});
audio.addEventListener('error', () => {
  if (!audio.src || isSilent()) return;
  player.playing = false;
  toast('This song could not be played.');
});

// iPhones only allow sound after a tap; unlock the audio element on the first one.
function unlock() {
  window.removeEventListener('pointerdown', unlock, true);
  if (audio.src) return;
  audio.src = SILENT;
  audio
    .play()
    .then(() => isSilent() && audio.pause())
    .catch(() => {})
    .finally(() => isSilent() && audio.removeAttribute('src'));
}
window.addEventListener('pointerdown', unlock, true);

// ---------- lock screen / notification controls ----------
const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
function updateMediaSession() {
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
  if (ms) ms.playbackState = s;
}
function updatePosition() {
  if (!ms || !ms.setPositionState || !Number.isFinite(audio.duration) || !audio.duration) return;
  try {
    ms.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate || 1, position: Math.min(audio.currentTime, audio.duration) });
  } catch {}
}
if (ms) {
  const handlers = {
    play: () => play(),
    pause: () => pause(),
    stop: () => pause(),
    previoustrack: () => prev(),
    nexttrack: () => next(),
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
  clearTimeout(sleepTimer);
  sleepTimer = null;
  const wasEnd = player.sleepEndOfTrack;
  player.sleepAt = null;
  player.sleepEndOfTrack = false;
  if (pauseNow && wasEnd) pause();
}
function fadeOutAndStop() {
  const start = audio.volume;
  let step = 0;
  const iv = setInterval(() => {
    step++;
    audio.volume = Math.max(0, start * (1 - step / 25));
    if (step >= 25) {
      clearInterval(iv);
      pause();
      audio.volume = player.muted ? 0 : player.volume;
      player.sleepAt = null;
      toast('Sleep timer: goodnight 🌙');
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
    const source = eqCtx.createMediaElementSource(audio);
    eqPreamp = eqCtx.createGain();
    eqFilters = EQ_BANDS.map((freq, i) => {
      const f = eqCtx.createBiquadFilter();
      f.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.1;
      return f;
    });
    source.connect(eqPreamp);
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

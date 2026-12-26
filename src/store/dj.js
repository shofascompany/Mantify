// The DJ page's brain. Two decks that load any song in the app, and an automatic DJ that never runs out:
// the first song sets the vibe, 99 songs like it wait in line (more are added as they play), and each one
// is mixed into the next on the beat. The sound itself is made in lib/djEngine.js.
//
// The Auto DJ: planMix() decides when to leave a song and how (chooseMix), begin() starts the next one on
// the bar, mixOn() works the desk during the mix (one block per style), perform() does the moves between mixes.
import { reactive, markRaw, watch } from 'vue';
import * as db from '../lib/db.js';
import { createEngine, SLOTS } from '../lib/djEngine.js';
import { player, standDown, lendControls } from './player.js';
import { prepareStreams } from './player.js';
import { getAudio, resolveTrack, recordPlay, markPlayed } from './library.js';
import { searchCatalog, getRemotePlaylist } from './catalog.js';
import { wordsFor } from '../lib/djSets.js';
import { getCached, putCached } from './audioCache.js';
import { apiUrl, canReachServer } from './net.js';
import { trackListening } from './stats.js';
import { toast, toastError } from './ui.js';
import { saveToDevice } from '../lib/media.js';
import { similarVibe } from './vibe.js';
import { artistNames, songKey } from './songs.js';
import { djSongs, loadDjSongs, rememberSong, tempoRatio, mixCost, keyDistance } from './djSongs.js';

export const LINE = 99; // songs waiting
const LOOK = 6; // how far down the line the next song may come from
const MOBILE = /Android|iPhone|iPad/i.test(navigator.userAgent);
const SMALL = MOBILE || (navigator.deviceMemory || 8) <= 4;
const STUDY = SMALL ? 2 : 4; // songs listened to ahead, to pick the best next one

/** How one song goes over into the next. */
export const STYLES = {
  smart: ['DJ’s choice', 'Picks the best move for each pair of songs'],
  blend: ['Long blend', 'Both songs play together and slowly trade places'],
  bass: ['Bass swap', 'The new song comes in without bass, then they switch'],
  filter: ['Filter sweep', 'The old song thins out while the new one opens up'],
  drop: ['Drop swap', 'It builds up, and the new song lands on its big moment'],
  loop: ['Loop out', 'The old song circles in shorter and shorter loops'],
  roll: ['Roll and hit', 'A faster and faster roll, then the new song hits'],
  echo: ['Echo out', 'The old song disappears in an echo'],
  wash: ['Wash out', 'The old song dissolves into a big room'],
  brake: ['Brake', 'The record stops, the new one starts'],
  spin: ['Spin back', 'The record is pulled back, the new one starts'],
  cue: ['Cue drum-in', 'The new song is tapped in on its first beat, then runs'],
  scratch: ['Scratch in', 'The new song is scratched over the old one, then let go'],
  cut: ['Quick cut', 'Straight to the next song, right on the beat'],
};
const TOGETHER = ['blend', 'bass', 'filter', 'drop', 'loop']; // both beats are heard at once
const MATCHED = [...TOGETHER, 'cue']; // needs two songs with about the same tempo
const AT_ONCE = ['drop', 'loop', 'roll', 'cut', 'cue', 'scratch']; // the new song takes over in one moment

/** How much the Auto DJ does between the mixes. */
export const FEELS = {
  smooth: ['Smooth', 'Clean mixes, and the songs are left alone in between'],
  club: ['Club', 'A build, a scratch or an echo where a song changes, and more in the mixes'],
  wild: ['Wild', 'More moves in every song, bigger mixes, now and then a horn or a shout'],
};
/** How long a song stays. */
export const LENGTHS = {
  best: ['Best moment', 'Leaves at the best place to mix, after a minute and a half or so'],
  short: ['Quick', 'About a minute of each song'],
  whole: ['Whole song', 'Plays every song to its outro'],
};

const PREFS = 'mantify.dj.prefs';
const prefs = (() => {
  try {
    return JSON.parse(localStorage.getItem(PREFS)) || {};
  } catch {
    return {};
  }
})();
const pref = (k, list, or) => (list.includes(prefs[k]) ? prefs[k] : or);

const blankDeck = (id) => ({
  id,
  track: null,
  status: 'empty', // empty | loading | ready | error
  step: '', // what is happening while loading
  pct: 0,
  playing: false,
  pos: 0, // a few times a second, for the numbers (the pictures ask live())
  duration: 0,
  info: null, // from lib/analyze.js
  rate: 1,
  keylock: true,
  sync: false,
  gain: 1,
  low: 0,
  mid: 0,
  high: 0,
  filter: 0,
  fader: 1,
  vocal: 0,
  pitch: 0, // key shift in half steps
  fxs: Array.from({ length: SLOTS }, () => ({ type: '', amount: 0.5 })), // the last one is the Auto DJ's
  loop: null, // { from, to, beats, until }
  roll: false,
  cues: Array(8).fill(null),
  from: null, // where it started playing
  used: false, // people have heard it (automatic DJ)
  held: false, // it has been kept going in a loop once already
});

export const dj = reactive({
  on: false, // the engine runs
  error: '',
  decks: [blankDeck(0), blankDeck(1)],
  cross: 0.5,
  sharp: false,
  master: 0.9,
  pads: 0.8,
  quantize: true,
  range: 0.08, // how far the tempo sliders go
  // the automatic DJ
  auto: pref('auto', [true, false], false),
  front: 0, // the deck people hear
  style: 'smart',
  feel: pref('feel', Object.keys(FEELS), 'club'),
  move: null, // what the Auto DJ is doing right now: { kind, name, deck, end, beats }
  bars: 0, // length of a transition (0: as long as suits the songs)
  length: pref('length', Object.keys(LENGTHS), 'best'),
  sounds: pref('sounds', [true, false], true), // sounds in the mixes
  voice: pref('voice', [true, false], true), // shouts now and then
  loopFor: pref('loopFor', [0, 2, 4, 8], 4), // a loop lets go by itself after so many rounds (0: never)
  coming: null, // the next mix: { style, beats, word }
  waiting: false, // the song ran out before the next one was there
  set: null, // the ready-made set being played (lib/djSets.js)
  finding: '', // the set whose songs are being looked up
  mixing: null, // { from, to, style, p }
  mixAt: null, // where in the front song the next one comes in
  seed: null,
  drumming: false, // your own beat machine runs
  line: [], // songs waiting: { key, track, pinned }
  filling: false,
  recording: 0, // when it started
});
watch(
  () => [dj.auto, dj.feel, dj.length, dj.sounds, dj.voice, dj.loopFor],
  ([auto, feel, length, sounds, voice, loopFor]) => localStorage.setItem(PREFS, JSON.stringify({ auto, feel, length, sounds, voice, loopFor })),
);

let engine = null;
let lineKey = 0;

// ---------- the engine ----------
let starting = null; // everyone who asks while it starts waits for the same start
export function startEngine() {
  return (starting ||= turnOn().finally(() => (starting = null)));
}
async function turnOn() {
  if (engine) {
    engine.resume();
    dj.on = true;
    return true;
  }
  dj.error = '';
  try {
    engine = await createEngine();
    engine.decks.forEach((d, i) => (d.onended = () => ended(i)));
    engine.master(dj.master);
    engine.pads(dj.pads);
    engine.crossfade(dj.cross, dj.sharp);
    engine.resume();
    await loadDjSongs();
    setInterval(tick, 50);
    dj.on = true;
    return true;
  } catch (e) {
    dj.error = e.message || "The DJ page can't start in this browser.";
    return false;
  }
}

/** Where a deck is, exactly. */
export const live = (i) => (engine ? engine.decks[i].now() : 0);
/** Where a deck is in what you hear at this moment (for drawing). */
export const seen = (i) => (engine ? engine.decks[i].shown() : 0);
/** Where the song would be without the loop roll: what counts for the phrases. */
const onward = (i) => engine.decks[i].under();
export const level = (i) => (engine ? (i < 0 ? engine.level() : engine.decks[i].level()) : 0);

// ---------- getting a song ----------
const coming = new Map(); // a song asked for twice is fetched once
function songFile(t, onPct) {
  if (!coming.has(t.id)) {
    const tell = new Set();
    const p = fetchSong(t, (x) => tell.forEach((f) => f(x))).finally(() => coming.delete(t.id));
    coming.set(t.id, { p, tell });
  }
  const c = coming.get(t.id);
  if (onPct) c.tell.add(onPct);
  return c.p;
}
async function fetchSong(t, onPct) {
  if (t.downloaded) {
    const own = await getAudio(t.id).catch(() => null);
    if (own) return own;
  }
  const kept = t.youtubeId && (await getCached(t.youtubeId));
  if (kept) return kept;
  const url = t.source === 'phone' ? apiUrl(`/api/local/${t.mediaId}`) : t.youtubeId ? apiUrl(`/api/stream/${t.youtubeId}`) : null;
  if (!url) throw new Error("This song's file is missing from this device.");
  if (t.youtubeId && !canReachServer.value) throw new Error('This song needs an internet connection.');
  const res = await fetch(url);
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "This song can't be loaded right now.");
  const total = Number(res.headers.get('Content-Length')) || 0;
  let blob;
  if (total && res.body) {
    const parts = [];
    let got = 0;
    for (const reader = res.body.getReader(); ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      onPct?.((got += value.length) / total);
    }
    blob = new Blob(parts, { type: res.headers.get('Content-Type') || '' });
  } else blob = await res.blob();
  if (t.youtubeId) putCached(t.youtubeId, blob);
  return blob;
}

let worker = null;
const jobs = new Map();
let jobId = 0;
/** Finds the beat, the key and the parts of a song (mono: Int16Array). */
function study(mono, rate) {
  if (!worker) {
    worker = new Worker(new URL('../lib/analyze.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.error) job?.[1](new Error(data.error));
      else job?.[0](data.info);
    };
  }
  return new Promise((ok, no) => {
    jobs.set(++jobId, [ok, no]);
    worker.postMessage({ id: jobId, mono, rate }, [mono.buffer]);
  });
}
const infos = new Map(); // what was found out lately, so no song is studied twice
function keepInfo(id, info) {
  infos.delete(id);
  infos.set(id, markRaw(info));
  if (infos.size > 24) infos.delete(infos.keys().next().value);
  rememberSong(id, info);
  return info;
}
/** A decoded song, packed into half the memory in small steps (the app stays smooth). */
async function pack(buffer, { stereo = true, mono = true } = {}) {
  const n = buffer.length;
  const a = buffer.getChannelData(0);
  const b = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const left = stereo ? new Int16Array(n) : null;
  const right = stereo && b ? new Int16Array(n) : null;
  const both = mono ? new Int16Array(n) : null;
  const small = (v) => (v > 1 ? 32767 : v < -1 ? -32767 : v * 32767);
  for (let from = 0; from < n; from += 262144) {
    const to = Math.min(n, from + 262144);
    if (left) for (let i = from; i < to; i++) left[i] = small(a[i]);
    if (right) for (let i = from; i < to; i++) right[i] = small(b[i]);
    if (both) for (let i = from; i < to; i++) both[i] = small(b ? (a[i] + b[i]) / 2 : a[i]);
    await new Promise((r) => setTimeout(r));
  }
  return { left, right, mono: both };
}

// One song is unpacked at a time: a whole song takes a lot of memory for a moment. Decks go first.
const line = [];
let unpacking = false;
function inTurn(fn, first = false) {
  return new Promise((ok, no) => {
    line[first ? 'unshift' : 'push'](() => fn().then(ok, no));
    if (!unpacking) next();
  });
  async function next() {
    unpacking = true;
    while (line.length) await line.shift()();
    unpacking = false;
  }
}

// Until the beat is found (a few seconds) a song can play already, with these placeholders.
/** Where a song gets going, from its loudness alone (seconds; 0: right at the start). */
function hotSpot(mono, rate) {
  const w = Math.round(rate / 50);
  const loud = new Float32Array(Math.floor(mono.length / w));
  for (let k = 0; k < loud.length; k++) {
    let s = 0;
    for (let i = k * w; i < (k + 1) * w; i += 16) s += (mono[i] / 32768) ** 2;
    loud[k] = s;
  }
  const sum = new Float64Array(loud.length + 1);
  for (let k = 0; k < loud.length; k++) sum[k + 1] = sum[k] + loud[k];
  const mean = (a, b) => (sum[Math.min(b, loud.length)] - sum[Math.max(0, a)]) / Math.max(1, b - a);
  const all = [];
  for (let k = 0; k + 400 < loud.length; k += 50) all.push(mean(k, k + 400));
  const full = [...all].sort((a, b) => a - b)[Math.floor(all.length * 0.85)] || 0;
  const last = Math.min(all.length * 0.45, all.length - 75);
  const n = all.findIndex((v) => v >= full * 0.75);
  if (n <= 1 || n > last) return 0;
  // The exact hit: where it gets louder the most, close by.
  let best = 0;
  let at = n * 50;
  for (let k = Math.max(5, n * 50 - 60); k < n * 50 + 110; k++) {
    const rise = mean(k, k + 12) - mean(k - 5, k);
    if (rise > best) [best, at] = [rise, k];
  }
  return Math.max(0, (at * w) / rate - 0.01);
}
const guess = (duration, hot = 0) => markRaw({ guess: true, duration, bpm: 120, first: 0, downbeat: 0, key: '', camelot: '', gain: 1, energy: 5, introEnd: hot, outroStart: duration, drop: null, wave: new Uint8Array(0), waveRate: 150 });
const known = (i) => ready(i) && !dj.decks[i].info.guess;

const tokens = [0, 0];
/** Puts a song on a deck. -> true once it can play (whole: once its beat is known too). */
export async function loadDeck(i, item, { whole = false } = {}) {
  const t = item && resolveTrack(item);
  if (!t || !(await startEngine())) return false;
  const token = ++tokens[i];
  const d = dj.decks[i];
  if (d.playing) stop(i);
  resetSound(i);
  folds[i] = 1;
  tape[i] = false;
  marks[i] = null;
  engine.decks[i].unload();
  Object.assign(d, { ...blankDeck(i), keylock: d.keylock, gain: 1, track: t, status: 'loading', step: 'Loading' });
  try {
    const file = await songFile(t, (p) => token === tokens[i] && (d.pct = p));
    if (token !== tokens[i]) return false;
    d.step = 'Finding the beat';
    d.pct = 0;
    let bytes = await file.arrayBuffer();
    const saved = await db.getMeta(`djCues:${t.id}`).catch(() => null);
    const had = infos.get(t.id);
    const packed = await inTurn(async () => {
      const buffer = await engine.decode(bytes);
      bytes = null;
      return token === tokens[i] ? pack(buffer, { mono: !had }) : null;
    }, true);
    if (!packed || token !== tokens[i]) return false;
    d.duration = packed.left.length / engine.rate;
    d.info = had || guess(d.duration, whole ? 0 : hotSpot(packed.mono, engine.rate));
    if (saved) d.cues = saved;
    engine.decks[i].load(packed, { speed: d.rate, keylock: d.keylock, vocal: 0 });
    applySound(i);
    const settle = (info) => {
      d.info = info;
      d.duration = info.duration;
      setKnob(i, 'gain', info.gain);
      if (!saved && d.cues.every((c) => c == null)) d.cues = autoCues(info);
      if (!d.playing && live(i) < 0.01) {
        engine.decks[i].seek(info.downbeat);
        d.pos = info.downbeat;
      }
      d.status = 'ready';
      if (dj.auto && !dj.mixing) planMix();
    };
    if (had) {
      settle(had);
      return true;
    }
    if (!whole) d.status = 'ready';
    const found = study(packed.mono, engine.rate).then((info) => token === tokens[i] && (settle(markRaw(keepInfo(t.id, info))), true));
    if (whole) return await found;
    found.catch(() => {});
    return true;
  } catch (e) {
    if (token !== tokens[i]) return false;
    d.status = 'error';
    d.step = e.message || "This song can't be loaded right now.";
    return false;
  }
}
export function ejectDeck(i) {
  tokens[i]++;
  if (!engine) return;
  resetSound(i);
  engine.decks[i].unload();
  Object.assign(dj.decks[i], { ...blankDeck(i), keylock: dj.decks[i].keylock });
}

/** Marks to start with: the first beat, the full sound, the big moment, the outro. */
function autoCues(info) {
  const marks = [info.downbeat, info.introEnd, info.drop, info.outroStart].filter((t) => t != null);
  const out = [...new Set(marks.map((t) => Math.round(t * 100) / 100))].sort((a, b) => a - b);
  return [...out, ...Array(8 - out.length).fill(null)];
}

// ---------- the knobs ----------
const ready = (i) => engine && dj.decks[i].status === 'ready';
function applySound(i) {
  const d = dj.decks[i];
  const e = engine.decks[i];
  e.trim(d.gain);
  for (const b of ['low', 'mid', 'high']) e.eq(b, d[b]);
  e.filter(d.filter);
  e.fader(d.fader);
  e.vocal(d.vocal);
  d.fxs.forEach((f, n) => e.effect(n, f.type, f.amount, realBeat(i), nextBeat(i)));
}
function resetSound(i) {
  const d = dj.decks[i];
  Object.assign(d, { low: 0, mid: 0, high: 0, filter: 0, fader: 1, vocal: 0, loop: null, roll: false });
  for (const f of d.fxs) f.type = '';
  if (engine) applySound(i);
}
export function setKnob(i, name, v) {
  const d = dj.decks[i];
  d[name] = v;
  if (!engine) return;
  const e = engine.decks[i];
  if (name === 'gain') e.trim(v);
  else if (name === 'filter' || name === 'fader' || name === 'vocal') e[name](v);
  else e.eq(name, v);
}
export function setCross(x, quick = false) {
  dj.cross = Math.max(0, Math.min(1, x));
  engine?.crossfade(dj.cross, dj.sharp, quick);
}
export function setSharp(on) {
  dj.sharp = on;
  setCross(dj.cross);
}
export function setMaster(v) {
  dj.master = v;
  engine?.master(v);
}
export function setPads(v) {
  dj.pads = v;
  engine?.pads(v);
}
const MINE = SLOTS - 1; // the Auto DJ's own effect
/** Puts an effect in one of the deck's places ('' takes it off). */
export function setSlot(i, n, type, amount = null) {
  const f = dj.decks[i].fxs[n];
  f.type = type || '';
  if (amount != null) f.amount = amount;
  engine?.decks[i].effect(n, f.type, f.amount, realBeat(i), nextBeat(i));
}
/** On, or off when it's on already. There is room for three at once; the oldest makes way. */
export function setEffect(i, type) {
  const { fxs } = dj.decks[i];
  const on = fxs.findIndex((f) => f.type === type);
  if (on >= 0) return setSlot(i, on, '');
  let n = fxs.findIndex((f) => !f.type);
  if (n < 0 || (n === MINE && dj.auto)) n = 0;
  setSlot(i, n, type);
}
export function setAmount(i, n, v) {
  const f = dj.decks[i].fxs[n];
  f.amount = v;
  if (f.type) engine?.decks[i].effect(n, f.type, v, realBeat(i));
}
/** Moves the key up or down, in half steps; the tempo stays. */
export function setPitch(i, steps) {
  dj.decks[i].pitch = Math.max(-6, Math.min(6, Math.round(steps)));
  engine?.decks[i].pitch(dj.decks[i].pitch);
}
/** The key as heard (a half step is seven places on the wheel). */
export const keyOf = (d, pitch = d.pitch) => {
  const k = d.info?.camelot;
  return k ? `${(((parseInt(k, 10) - 1 + pitch * 7) % 12) + 12) % 12 + 1}${k.at(-1)}` : '';
};
/** The smallest shift that makes this deck's key fit the other's. */
function shiftFor(i, most = 6) {
  const theirs = keyOf(dj.decks[1 - i]);
  if (!theirs || !keyOf(dj.decks[i])) return null;
  for (let n = 0; n <= most; n++) for (const p of [n, -n]) if (keyDistance(theirs, keyOf(dj.decks[i], p)) <= 1) return p;
  return null;
}
export function matchKey(i) {
  const p = shiftFor(i);
  if (p == null) return toast('Load a song on both decks to match their keys');
  setPitch(i, p);
}
export function setKeylock(i, on) {
  dj.decks[i].keylock = on;
  lock(i);
}
// A tiny change of tempo: the song simply runs that much faster, like a record. Nobody hears the pitch, and
// the sound stays exactly as it was made.
const tape = [false, false];
function lock(i, plain = false) {
  tape[i] = plain;
  engine?.decks[i].keylock(dj.decks[i].keylock && !plain);
}
export async function sample(name, how) {
  if (await startEngine()) engine.sample(name, how);
}
export async function say(word) {
  if (!(await startEngine())) return;
  await engine.readyWord(word);
  engine.word(word);
}

// ---------- beats ----------
// A song at 87 and one at 174 share the same beat: `fold` makes both decks count the same way.
const folds = [1, 1];
const beatOf = (i) => (dj.decks[i].info ? (60 / dj.decks[i].info.bpm) * folds[i] : 0.5); // in the song
const realBeat = (i) => beatOf(i) / dj.decks[i].rate; // as heard
/** The moment (engine clock) of this deck's next beat. */
const nextBeat = (i) => {
  const now = engine.now();
  if (!dj.decks[i].playing || !known(i)) return now;
  const b = beatsAt(i, onward(i));
  return now + (Math.ceil(b - 0.02) - b) * realBeat(i);
};
export const bpmOf = (d) => (d.info && !d.info.guess ? d.info.bpm * d.rate : 0);
const beatsAt = (i, pos) => (pos - dj.decks[i].info.downbeat) / beatOf(i);
const snap = (i, pos) => (dj.decks[i].info ? dj.decks[i].info.downbeat + Math.round(beatsAt(i, pos)) * beatOf(i) : pos);
const snapBar = (i, pos, how = Math.round) => dj.decks[i].info.downbeat + how(beatsAt(i, pos) / 4 + (how === Math.ceil ? -1e-3 : how === Math.floor ? 1e-3 : 0)) * 4 * beatOf(i);

/** The tempo deck i must play at to match the other one. */
function matchRate(i) {
  const o = 1 - i;
  const a = dj.decks[o];
  const b = dj.decks[i];
  const r = tempoRatio(bpmOf(a), b.info.bpm);
  folds[o] = 1;
  folds[i] = 1;
  // How many of this song's beats fit one of the other's: 0.5, 1 or 2.
  folds[i] = Math.round(((60 / (bpmOf(a) || 120)) * r * b.info.bpm) / 60 * 4) / 4 || 1;
  return r;
}
export function setRate(i, rate) {
  const d = dj.decks[i];
  d.rate = Math.max(0.5, Math.min(2, rate));
  engine?.decks[i].speed(d.rate);
  d.fxs.forEach((f, n) => f.type && engine?.decks[i].effect(n, f.type, f.amount, realBeat(i)));
}
/** The tempo slider: moving it by hand lets go of the sync. */
export function slideRate(i, rate) {
  dj.decks[i].sync = false;
  if (settling === i) settling = null;
  if (tape[i]) lock(i);
  setRate(i, rate);
}
export function toggleSync(i) {
  const d = dj.decks[i];
  if (d.sync) return (d.sync = false);
  if (!known(i) || !known(1 - i)) return toast(ready(i) && ready(1 - i) ? 'Still finding the beat' : 'Load a song on both decks to match their beats');
  dj.decks[1 - i].sync = false;
  if (tape[i]) lock(i);
  setRate(i, matchRate(i));
  d.sync = true;
  if (d.playing && dj.decks[1 - i].playing) align(i);
}
/** Moves deck i by less than half a beat, so its beats fall on the other's. */
function align(i) {
  const off = drift(i);
  if (Math.abs(off) > 0.02) engine.decks[i].seek(live(i) + off * beatOf(i));
}
/** How far deck i is behind (+) or ahead (-) of the other deck, in beats. */
function drift(i) {
  const t = engine.now() + 0.02;
  const mine = beatsAt(i, engine.decks[i].now(t));
  const theirs = beatsAt(1 - i, engine.decks[1 - i].now(t));
  const x = theirs - mine;
  return x - Math.round(x);
}

// ---------- playing ----------
export async function playDeck(i) {
  if (!ready(i)) return;
  quietPlayer();
  await engine.resume();
  const d = dj.decks[i];
  const o = 1 - i;
  if (d.sync && dj.decks[o].playing) {
    // Start exactly on the other deck's next beat.
    const now = engine.now() + 0.05;
    const beats = beatsAt(o, engine.decks[o].now(now));
    const wait = (Math.ceil(beats) - beats) * realBeat(o);
    engine.decks[i].play({ at: now + wait, pos: snap(i, live(i)) });
  } else engine.decks[i].play();
  d.playing = true;
  dj.waiting = false;
  audible();
}
function stop(i, how) {
  if (dj.move?.deck === i) letGo();
  if (dj.decks[i].roll) roll(i, 0);
  engine.decks[i].pause(how);
  dj.decks[i].playing = false;
}
/** brake: stops like a record player. spin: pulled back by hand. */
export function pauseDeck(i, how = null) {
  if (ready(i)) stop(i, how === 'brake' ? { brake: 0.9 } : how === 'spin' ? { spin: 0.8 } : undefined);
}
export const toggleDeck = (i) => (dj.decks[i].playing ? pauseDeck(i) : playDeck(i));

export function seekDeck(i, pos) {
  if (!ready(i)) return;
  const d = dj.decks[i];
  let p = Math.max(0, Math.min(d.duration - 0.1, pos));
  if (dj.quantize && d.playing && d.info) p = Math.max(0, live(i) + Math.round((p - live(i)) / beatOf(i)) * beatOf(i)); // stay on the beat
  if (d.loop && (p < d.loop.from || p > d.loop.to)) setLoop(i, null);
  engine.decks[i].seek(p);
  d.pos = p;
}
export const jumpBeats = (i, n) => seekDeck(i, live(i) + n * beatOf(i));

/** The CUE button: while playing, back to the start mark and stop; while stopped, set the mark here. */
const marks = [null, null];
export function cueDeck(i) {
  if (!ready(i)) return;
  const d = dj.decks[i];
  if (d.playing) {
    stop(i);
    engine.decks[i].seek(marks[i] ?? d.info.downbeat);
  } else marks[i] = dj.quantize ? snap(i, live(i)) : live(i);
}
export function hotCue(i, n) {
  if (!ready(i)) return;
  const d = dj.decks[i];
  if (d.cues[n] == null) {
    d.cues[n] = Math.max(0, dj.quantize ? snap(i, live(i)) : live(i));
    saveCues(d);
    return;
  }
  if (d.loop) setLoop(i, null);
  // On the beat: land as far past the mark as we are past our own beat.
  const past = dj.quantize && d.playing ? (beatsAt(i, live(i)) % 1) * beatOf(i) : 0;
  engine.decks[i].seek(d.cues[n] + Math.max(0, past));
  if (!d.playing) playDeck(i);
}
export function clearCue(i, n) {
  dj.decks[i].cues[n] = null;
  saveCues(dj.decks[i]);
}
const saveCues = (d) => db.setMeta(`djCues:${d.track.id}`, [...d.cues]).catch(() => {});

// ---------- loops ----------
/** rounds: how often it goes round before it lets go (0: until you say so). */
export function setLoop(i, beats, rounds = dj.loopFor) {
  if (!ready(i)) return;
  const d = dj.decks[i];
  if (!beats || (d.loop && d.loop.beats === beats && !d.roll)) {
    d.loop = null;
    engine.decks[i].loop(null);
    return;
  }
  const at = live(i);
  const from = d.loop ? d.loop.from : dj.quantize ? d.info.downbeat + Math.floor(beatsAt(i, at) / Math.min(1, beats) + 0.02) * Math.min(1, beats) * beatOf(i) : at;
  const len = beats * beatOf(i);
  if (from + len > d.duration) return;
  // When it has gone round often enough: just before the end of the last round.
  const inside = d.playing ? (((at - from) % len) + len) % len : 0;
  const until = rounds ? engine.now() + (rounds * len - inside) / d.rate - 0.04 : 0;
  d.loop = { from: Math.max(0, from), to: from + len, beats, until };
  engine.decks[i].loop(d.loop.from, d.loop.to, false, rounds);
}
export const scaleLoop = (i, by) => {
  const l = dj.decks[i].loop;
  if (l && l.beats * by >= 1 / 16 && l.beats * by <= 64) setLoop(i, l.beats * by);
};
/** A loop only while the pad is held (0 lets go); the song goes on underneath. */
export function roll(i, beats) {
  if (!ready(i)) return;
  const d = dj.decks[i];
  if (beats) {
    if (!d.roll) {
      engine.decks[i].slip(true);
      d.loop = null;
    }
    d.roll = true;
    setLoop(i, beats, 0);
    if (!d.loop) roll(i, 0); // no room for it: the song is nearly over
  } else if (d.roll) {
    d.roll = false;
    d.loop = null;
    engine.decks[i].loop(null);
    engine.decks[i].slip(false);
  }
}
/** Slices: jumps to a beat close by while the pad is held; the song goes on underneath. */
export function slice(i, n) {
  if (!ready(i)) return;
  const d = dj.decks[i];
  if (n == null) return roll(i, 0);
  if (!d.roll) {
    engine.decks[i].slip(true);
    d.roll = true;
  }
  const at = onward(i);
  const from = d.info.downbeat + (Math.floor(beatsAt(i, at) / 8) * 8 + n) * beatOf(i);
  d.loop = { from, to: from + beatOf(i), beats: 1, until: 0 };
  engine.decks[i].loop(null);
  engine.decks[i].seek(from + (((beatsAt(i, at) % 1) + 1) % 1) * beatOf(i));
  engine.decks[i].loop(from, d.loop.to);
}
/** Nothing keeps going round: for when a finger is lost (another window, another page). */
export function letRollsGo() {
  if (!engine) return;
  for (const i of [0, 1]) if (dj.decks[i].roll && dj.move?.deck !== i && dj.mixing?.from !== i) roll(i, 0);
}

// ---------- scratching ----------
/** speed: how fast the hand moves the record (1 = normal, 0 = held still, null = let go). */
export const hand = (i, speed) => ready(i) && (quietPlayer(), engine.decks[i].hand(speed));
/** Scratches the song by itself, until the next beat. A song that plays goes on where it would have been. */
export async function scratch(i, kind) {
  const d = dj.decks[i];
  if (!ready(i) || d.roll) return;
  quietPlayer();
  await engine.resume();
  const beat = realBeat(i);
  let len = beat;
  if (d.playing) {
    len = nextBeat(i) - engine.now();
    while (len < beat * (kind === 'drag' ? 1.5 : 0.7)) len += beat;
  }
  engine.decks[i].scratch({ kind, len, beat, back: d.playing });
}

// ---------- the endless line ----------
const heardIds = new Set();
const heardSongs = new Set();
const heard = []; // tracks, newest last
const bring = (t, pinned = false) => ({ key: ++lineKey, track: t, pinned });
const catalogId = (t) => t?.youtubeId || t?.videoId || null;
function noteHeard(t) {
  heard.push(t);
  heardIds.add(catalogId(t));
  heardSongs.add(songKey(t));
  if (heard.length > 400) {
    // A very long night: the oldest may come back.
    const old = heard.shift();
    heardIds.delete(catalogId(old));
    heardSongs.delete(songKey(old));
  }
}

let fillRun = 0;
let retryFill = null;
/** Keeps 99 songs waiting. The first song stays the measure of what fits. */
async function fill() {
  if (dj.filling || !dj.seed || dj.line.length >= LINE) return;
  const run = fillRun;
  dj.filling = true;
  clearTimeout(retryFill);
  let dry = 0;
  try {
    while (run === fillRun && dj.line.length < LINE && dry < 3) {
      const known = [...dj.line.map((x) => x.track), ...heard];
      // A ready-made set: its own songs first, then songs like them.
      if (pool.length) {
        const taken = new Set([...heardIds, ...dj.line.map((x) => catalogId(x.track))]);
        const songs = new Set([...heardSongs, ...dj.line.map((x) => songKey(x.track))]);
        const recent = known.slice(-3).flatMap(artistNames);
        while (pool.length && dj.line.length < LINE) {
          let n = pool.findIndex((t) => !artistNames(t).some((a) => recent.slice(-6).includes(a)));
          if (n < 0) n = 0;
          const [t] = pool.splice(n, 1);
          if (taken.has(catalogId(t)) || songs.has(songKey(t))) continue;
          taken.add(catalogId(t));
          songs.add(songKey(t));
          recent.push(...artistNames(t));
          dj.line.push(bring(t));
        }
        continue;
      }
      // Ask a few of the songs already chosen too, different ones each round: that is what keeps it endless.
      const also = [...known].filter(catalogId).sort(() => Math.random() - 0.5).slice(0, known.length ? 4 : 0).map((t) => ({ ...t, youtubeId: catalogId(t) }));
      // (A set has no one song that sets the vibe: any of those heard will do.)
      const lead = dj.set && known.length ? known[Math.floor(Math.random() * known.length)] : dj.seed;
      const seed = { ...lead, youtubeId: catalogId(lead) };
      const items = await similarVibe(seed, {
        also,
        avoidIds: [...heardIds, ...dj.line.map((x) => catalogId(x.track))],
        avoidSongs: [...heardSongs, ...dj.line.map((x) => songKey(x.track))],
        before: known.slice(-3).flatMap(artistNames),
        max: Math.min(33, LINE - dj.line.length),
      });
      if (run !== fillRun) return;
      if (items.length < 3) dry++;
      dj.line.push(...items.map((x) => bring(resolveTrack(x))));
    }
  } catch {
    dry = 3;
  } finally {
    if (run === fillRun) dj.filling = false;
  }
  prepareStreams(dj.line.slice(0, 6).map((x) => x.track)); // their addresses are looked up in one go
  if (run === fillRun && dry >= 3 && dj.line.length < LINE) retryFill = setTimeout(fill, dj.line.length < 10 ? 15000 : 60000);
}

export function addToLine(item, next = false) {
  const x = bring(resolveTrack(item), next);
  dj.line.push(x);
  if (next) playNextUp(x.key);
  else toast('Added to the queue');
}
export const removeFromLine = (key) => (dj.line = dj.line.filter((x) => x.key !== key));
/** Moves a waiting song to another place. An order somebody chose is kept: up to there it plays exactly like that. */
export function moveInLine(key, to) {
  const line = [...dj.line];
  const from = line.findIndex((x) => x.key === key);
  if (from < 0) return;
  const [x] = line.splice(from, 1);
  const at = Math.max(0, Math.min(line.length, to));
  line.splice(at, 0, x);
  line.slice(0, at + 1).forEach((y) => (y.pinned = true));
  dj.line = line;
}
/** Is the next song on its deck already? (automatic DJ) */
export const nextIsUp = () => {
  const d = dj.decks[1 - dj.front];
  return dj.auto && !dj.mixing && Boolean(d.track) && !d.playing && !d.used;
};
/** This waiting song goes next. The one that was ready goes back in the queue, when there is time for that. */
export function playNextUp(key) {
  const x = dj.line.find((y) => y.key === key);
  if (!x) return;
  x.pinned = true;
  const rest = dj.line.filter((y) => y.key !== key);
  const f = dj.front;
  const time = dj.mixAt == null ? Infinity : (dj.mixAt - live(f)) / dj.decks[f].rate;
  const up = nextIsUp();
  const swap = up && time > 25;
  if (swap) {
    rest.unshift(bring(dj.decks[1 - f].track, true));
    ejectDeck(1 - f);
  }
  dj.line = [x, ...rest];
  if (swap) planMix();
  toast(up && !swap ? 'Plays after the next song' : 'Plays next');
}
/** Takes the song that was ready to go next off its deck; another one takes its place. */
export function dropNext() {
  if (!nextIsUp()) return;
  ejectDeck(1 - dj.front);
  planMix();
}

let pool = []; // songs of the ready-made set that aren't in the line yet
const LONG = /\b(mix|mixtape|megamix|full album|compilation|playlist|karaoke|instrumental|hour|1h)\b/i;
/** The songs for a ready-made set: from the catalog's playlists on that theme. */
async function songsFor(set) {
  const lists = (await searchCatalog('playlists', set.q).catch(() => [])).filter((x) => x.kind === 'playlist').slice(0, 3);
  const got = await Promise.allSettled(lists.map((l) => getRemotePlaylist(l.id)));
  let songs = [];
  const rows = got.filter((r) => r.status === 'fulfilled').map((r) => r.value.items || []);
  for (let k = 0; k < 100; k++) for (const r of rows) if (r[k]) songs.push(r[k]);
  if (songs.length < 8) songs.push(...(await searchCatalog('songs', set.q)));
  const seenSongs = new Set();
  songs = songs.filter((x) => {
    const key = songKey(x);
    if ((x.kind && x.kind !== 'song' && x.kind !== 'video') || seenSongs.has(key) || LONG.test(x.title || '')) return false;
    if (x.duration && (x.duration < 75 || x.duration > 480)) return false;
    return seenSongs.add(key);
  });
  // The best known first, but not the same order every time.
  return songs.map((x, i) => [x, i + Math.random() * 14]).sort((a, b) => a[1] - b[1]).map(([x]) => resolveTrack(x));
}
/** Starts a ready-made set (one from lib/djSets.js). */
export async function startSet(set) {
  if (dj.finding) return;
  dj.finding = set.name;
  try {
    if (!(await startEngine())) return toastError(dj.error);
    const songs = await songsFor(set);
    if (!songs.length) return toastError(`No songs found for “${set.name}”`);
    if (set.calm) dj.feel = 'smooth';
    else if (dj.feel === 'smooth') dj.feel = 'club';
    startQueue(songs.shift(), { set, songs, auto: true });
    return true;
  } catch (e) {
    toastError(e.message || 'The songs could not be loaded.');
  } finally {
    dj.finding = '';
  }
}

/** An empty queue with a new first song: it decides what fits. */
function newLine(t, set, songs) {
  fillRun++;
  clearTimeout(retryFill);
  heard.length = 0;
  heardIds.clear();
  heardSongs.clear();
  Object.assign(dj, { seed: t, set, line: [], filling: false, mixAt: null, coming: null, waiting: false });
  pool = songs;
  lastStyles = [];
  noteHeard(t);
}
/** A new queue from a song: songs with its vibe line up behind it. What plays keeps going until the new song
 *  is ready. Then the Auto DJ mixes it in; without the Auto DJ it waits on the free deck for you. */
export async function startQueue(item, { set = null, songs = [], auto = dj.auto } = {}) {
  const t = resolveTrack(item);
  if (!t) return;
  if (!(await startEngine())) return toastError(dj.error);
  if (dj.mixing) finish();
  const loud = dj.cross > 0.5 ? 1 : 0;
  const f = [loud, 1 - loud].find((i) => dj.decks[i].playing);
  if (f == null) return startMix(t, { set, songs, auto });
  const b = 1 - f;
  letGo();
  newLine(t, set, songs);
  // The song that plays now isn't part of the new vibe, but it shouldn't come back either.
  const now = dj.decks[f].track;
  heardIds.add(catalogId(now));
  heardSongs.add(songKey(now));
  dj.front = f;
  dj.auto = auto;
  if (auto) setCross(f);
  const run = fillRun;
  choosing = true; // the free deck is taken
  fill();
  const ok = await loadDeck(b, t, { whole: auto });
  if (run !== fillRun) return;
  choosing = false;
  if (!ok) {
    if (dj.decks[b].status === 'error') toastError(dj.decks[b].step);
    return;
  }
  if (!dj.auto) return dj.decks[f].playing ? toast(`Ready on deck ${b ? 'B' : 'A'}`) : void takeOver(b);
  if (dj.mixing || dj.front !== f || !dj.decks[f].playing) return; // (it ran out: the next tick goes on by itself)
  if (known(f) && known(b)) begin(true);
  else goOn(f);
}

/** Starts a mix from a song, at once. */
export async function startMix(item, { set = null, songs = [], auto = true } = {}) {
  const t = resolveTrack(item);
  if (!t) return;
  if (!(await startEngine())) return toastError(dj.error);
  quietPlayer();
  Object.assign(dj, { auto, mixing: null, front: 0 });
  newLine(t, set, songs);
  choosing = false;
  ejectDeck(1);
  fill();
  setCross(0);
  if (await loadDeck(0, t)) {
    if (dj.seed !== t) return;
    // It may begin where it gets going: nobody waits for the intro.
    if (dj.auto) engine.decks[0].seek((dj.decks[0].pos = entryOf(dj.decks[0].info)));
    await playDeck(0);
    began(0);
  } else if (dj.seed === t && dj.decks[0].status === 'error') toastError(dj.decks[0].step);
}
export function setAuto(on) {
  if (!on) {
    letGo();
    dj.auto = false;
    if (dj.mixing) finish();
    dj.mixAt = null;
    dj.coming = null;
    dj.waiting = false;
    return;
  }
  const i = [0, 1].find((k) => dj.decks[k].playing) ?? [0, 1].find((k) => ready(k));
  dj.auto = true;
  if (i == null) return; // it starts with the first song
  dj.front = i;
  if (!dj.seed) {
    dj.seed = dj.decks[i].track;
    noteHeard(dj.seed);
  }
  if (!dj.decks[i].playing) playDeck(i);
  if (!dj.decks[1 - i].playing) setCross(i);
  planMix();
  fill();
}

// Listening ahead: the next few songs are fetched and studied, so the best match can go next.
const studied = new Set();
async function studyAhead() {
  for (const x of dj.line.slice(0, STUDY)) {
    const t = x.track;
    if (djSongs[t.id] || infos.has(t.id) || studied.has(t.id)) continue;
    studied.add(t.id);
    try {
      let bytes = await (await songFile(t)).arrayBuffer();
      const { mono } = await inTurn(async () => {
        const buffer = await engine.decode(bytes, true);
        bytes = null;
        return pack(buffer, { stereo: false });
      });
      keepInfo(t.id, await study(mono, 22050));
    } catch {
      x.bad = true;
    }
    if (!dj.auto) return;
  }
}

let choosing = false;
/** Chooses the next song and puts it on the free deck. */
async function prepareNext() {
  if (choosing) return;
  choosing = true;
  const run = fillRun;
  try {
    const front = dj.decks[dj.front];
    if (!dj.line.length) return void fill();
    const left = () => (front.duration - live(dj.front)) / front.rate;
    // With time to spare, hear the next few first. In a hurry, take the first one.
    if (!dj.line[0].pinned && left() > 70) await Promise.race([studyAhead(), new Promise((r) => setTimeout(r, Math.max(1000, Math.min(12, left() - 60) * 1000)))]);
    if (run !== fillRun || !dj.auto) return;
    const bad = new Set(dj.line.filter((x) => x.bad).map((x) => x.key));
    if (bad.size) dj.line = dj.line.filter((x) => !bad.has(x.key));
    if (!dj.line.length) return;
    let pick = dj.line[0];
    if (!pick.pinned) {
      const now = { ...front.info, bpm: front.info?.bpm };
      let best = Infinity;
      dj.line.slice(0, LOOK).forEach((x, n) => {
        const cost = mixCost(now, djSongs[x.track.id]) + n * 0.5;
        if (cost < best) [best, pick] = [cost, x];
      });
    }
    dj.line = dj.line.filter((x) => x.key !== pick.key);
    noteHeard(pick.track);
    const i = 1 - dj.front;
    const ok = await loadDeck(i, pick.track, { whole: true });
    if (run !== fillRun) return;
    if (!ok && dj.decks[i].track === pick.track) ejectDeck(i); // the next tick takes another
    fill();
    planMix();
    studyAhead(); // so the song after this one is chosen from more
  } finally {
    if (run === fillRun) choosing = false;
  }
}

// ---------- the Auto DJ plans the next mix ----------
let lastStyles = [];
const pickOne = (weights) => {
  const list = Object.entries(weights).filter(([, w]) => w > 0);
  let r = Math.random() * list.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of list) if ((r -= w) <= 0) return k;
  return list.at(-1)?.[0];
};
/** Where a song comes in best: its full sound, its big moment, or another part that lifts it. */
function entryOf(info, alone = true) {
  if (dj.length === 'whole') return info.introEnd;
  const open = (t) => t != null && t <= info.duration * 0.5 && info.duration - t >= 75;
  const spots = { [info.introEnd]: 3 };
  if (open(info.drop)) spots[info.drop] = dj.length === 'short' || dj.feel === 'wild' ? 6 : 4;
  for (const x of info.exits || []) if (x.up > 0.12 && open(x.t)) spots[x.t] ??= 1.5 + x.up * 4;
  // (alone: it starts the night, so not from a quiet place)
  if (alone && Object.keys(spots).length > 1 && info.introEnd < 1) spots[info.introEnd] = 1;
  return Number(pickOne(spots));
}
/** How these two songs go together best -> { style, beats, word }. */
function chooseMix(f, b) {
  const from = dj.decks[f];
  const to = dj.decks[b];
  const canMatch = Math.abs(tempoRatio(bpmOf(from), to.info.bpm) - 1) <= CAN_MATCH;
  // A song that breathes, or whose beat isn't clear, is never laid over another one.
  const clear = canMatch && Math.min(from.info.steady ?? 1, to.info.steady ?? 1) >= 0.5;
  const keys = keyDistance(keyOf(from), to.info.camelot);
  const more = to.info.energy - from.info.energy;
  const hard = Math.min(from.info.energy, to.info.energy);
  const outro = (from.duration - from.info.outroStart) / beatOf(f);
  const intro = (to.info.introEnd - to.info.downbeat) / (60 / to.info.bpm);
  const drop = to.info.drop != null && to.info.drop < 110 ? (to.info.drop - to.info.downbeat) / (60 / to.info.bpm) : 0;
  const w = clear
    ? {
        blend: keys <= 1.5 ? 3 : 0.3, // two melodies at once: only when they agree
        bass: keys <= 2.5 ? 3 : 1,
        filter: 2 + (keys > 2 ? 1.5 : 0),
        drop: drop >= 16 && more >= -1 ? 3 : 0,
        loop: outro < 16 || more > 0 ? 2 : 1,
        roll: hard >= 6 ? 2 : 0.4,
        echo: keys > 2.5 ? 2 : 0.6,
        wash: more < 0 ? 2 : 0.5,
        cue: hard >= 5 ? 1.8 : 0.5,
        scratch: hard >= 6 ? 1.6 : 0.3,
        cut: hard >= 7 && intro < 4 ? 1 : 0.1,
        spin: hard >= 6 ? 0.8 : 0,
        brake: 0.5,
      }
    : { echo: 3, wash: more < 0 ? 3 : 1.5, brake: 1.5, spin: hard >= 6 ? 1.2 : 0.2, roll: canMatch ? 0 : hard >= 7 ? 0.8 : 0, scratch: hard >= 6 ? 1.5 : 0.2 };
  const feel = {
    smooth: { drop: 0.4, loop: 0.3, roll: 0, cut: 0, spin: 0, brake: 0, cue: 0.15, scratch: 0 },
    club: { spin: 0.6, brake: 0.7 },
    wild: { blend: 0.4, drop: 1.8, loop: 1.6, roll: 2, spin: 1.8, cut: 1.5, wash: 0.7, cue: 1.5, scratch: 2 },
  }[dj.feel];
  for (const k of Object.keys(w)) w[k] *= (feel[k] ?? 1) * (lastStyles.at(-1) === k ? 0.05 : lastStyles.at(-2) === k ? 0.35 : 1);
  let style = dj.style === 'smart' ? pickOne(w) || 'echo' : dj.style;
  // Asked for by hand, but these two can't be heard together.
  if (dj.style !== 'smart' && MATCHED.includes(style) && !canMatch) style = 'echo';
  if (style === 'drop' && drop < 8) style = canMatch ? 'filter' : 'echo';
  // How long: as long as the outro and the intro leave room for.
  const room = Math.min(outro > 8 ? outro : 64, Math.max(16, intro || 32));
  const auto = { blend: room >= 56 && dj.feel !== 'wild' ? 64 : room >= 30 ? 32 : 16, bass: room >= 30 && dj.feel !== 'wild' ? 32 : 16, filter: room >= 30 && dj.feel === 'smooth' ? 32 : 16, drop: drop >= 32 && dj.feel !== 'wild' ? 32 : 16, loop: 16 }[style];
  let beats = { roll: 8, echo: 8, wash: 8, brake: 4, spin: 4, cut: 1, cue: 8, scratch: 8 }[style] ?? (dj.bars ? dj.bars * 4 : auto);
  if (style === 'drop') beats = Math.max(4, Math.min(beats, Math.floor(drop / 4) * 4));
  // A shout now and then, one that suits the night.
  const words = dj.voice ? wordsFor(dj.set).filter((k) => !saidLately.includes(k)) : [];
  const word = words.length && Math.random() < { smooth: 0.05, club: 0.25, wild: 0.45 }[dj.feel] ? words[Math.floor(Math.random() * words.length)] : null;
  if (word) engine.readyWord(word);
  return { style, beats, word };
}
const saidLately = [];

/** Decides where in the playing song the next one comes in. */
function planMix() {
  const i = dj.front;
  const d = dj.decks[i];
  const o = dj.decks[1 - i];
  if (!dj.auto) return (dj.mixAt = dj.coming = null);
  dj.coming = known(i) && known(1 - i) && !o.playing && !o.used ? chooseMix(i, 1 - i) : null;
  if (!d.info) return (dj.mixAt = null);
  const fade = (dj.coming?.beats ?? (dj.bars || 8) * 4) * beatOf(i);
  const here = engine ? onward(i) : 0;
  const soon = here + 4 * beatOf(i);
  const last = Math.min(d.info.outroStart, d.duration - fade - 1);
  let at = last;
  if (dj.length !== 'whole' && d.info.exits) {
    // A new part of the song is a good door out; the best one is where the sound steps back. It must have
    // played for a while first, and the longer it plays the more ready we are to go.
    const stay = (dj.length === 'short' ? 50 : 85) * d.rate;
    const first = Math.max((d.from ?? here) + stay, soon);
    let best = -Infinity;
    for (const x of d.info.exits) {
      if (x.t < first || x.t > last) continue;
      const v = x.score - (x.t - first) / (dj.length === 'short' ? 60 : 200);
      if (v > best) [best, at] = [v, x.t];
    }
  }
  dj.mixAt = Math.min(snapBar(i, Math.max(at, soon), Math.ceil), Math.max(0, d.duration - 2));
}
watch(() => [dj.bars, dj.length, dj.style, dj.feel, dj.voice], () => dj.auto && !dj.mixing && planMix());

// ---------- the Auto DJ works the desk ----------
// A song is left alone while it sings. Only where a new part of it begins is there something to do: a build
// before it gets bigger, an echo before it falls back. Each move ends exactly there. Touch a knob yourself
// and it's yours.
// name, beats, on(deck, how far 0..1, beats left), where it belongs (up: before a bigger part, down: before a
// quieter one, flat: nothing much changes), what it needs: wild (only there), hard (loud songs), beat (a steady
// beat), sound (sounds switched on).
const MOVES = {
  build: ['Filter build', 8, (i, p) => turnTo(i, 'filter', 0.66 * p * p), 'up', ''],
  lift: ['Bass out', 4, (i, p) => turnTo(i, 'low', -Math.min(1, p * 3)), 'up flat', ''],
  riser: ['Riser', 8, (i, p) => (soundOnce(i, 'rise', 0.4), turnTo(i, 'filter', 0.5 * p * p)), 'up', 'hard sound'],
  snare: ['Snare roll', 4, (i, p) => (soundOnce(i, 'roll', 0.32), turnTo(i, 'low', -Math.min(1, p * 3))), 'up', 'beat hard sound'],
  roll: ['Loop roll', 4, (i, p, left) => rollTo(i, left > 2 ? 1 : left > 1 ? 1 / 2 : 1 / 4), 'up flat', 'beat'],
  climb: ['Roll up', 8, (i, p, left) => (rollTo(i, left > 4 ? 1 : left > 2 ? 1 / 2 : 1 / 4), turnTo(i, 'filter', 0.5 * p)), 'up', 'beat hard wild'],
  scratch: ['Scratch', 2, (i) => scratchOnce(i), 'up flat', 'beat'],
  stabs: ['Cue hits', 4, (i) => stabsOnce(i), 'up', 'beat hard'],
  echo: ['Echo', 2, (i) => useFx(i, 'echo', 0.55), 'down flat', ''],
  dub: ['Dub echo', 2, (i) => useFx(i, 'dub', 0.6), 'down', ''],
  room: ['Reverb throw', 2, (i) => useFx(i, 'reverb', 0.55), 'down flat', ''],
  hall: ['Big hall', 4, (i, p) => useFx(i, 'hall', 0.15 + 0.45 * p), 'down', ''],
  dive: ['Filter dive', 8, (i, p) => turnTo(i, 'filter', -0.55 * Math.sin(p * Math.PI)), 'flat', ''],
  shimmer: ['Shimmer', 8, (i, p) => useFx(i, 'shimmer', 0.5 * p), 'flat', 'wild'],
  around: ['Around you', 16, (i, p) => useFx(i, 'spin', 0.7 * Math.sin(p * Math.PI)), 'flat', 'wild'],
  pump: ['Pump', 16, (i, p) => useFx(i, 'pump', 0.6 * Math.sin(p * Math.PI)), 'flat', 'beat wild'],
  gate: ['Gate', 4, (i, p) => useFx(i, 'gate', 0.4 + 0.4 * p), 'flat', 'beat hard wild'],
};
const TOUCHED = ['filter', 'low', 'mid'];
let set = {}; // the knobs this move has turned, and to where
let plan = null;
let lastKinds = [];
let movedAt = -1; // where in this song the last move ended
function turnTo(i, name, v) {
  if (name in set && set[name] !== dj.decks[i][name]) return letGo(true); // somebody else has it
  setKnob(i, name, v);
  set[name] = v;
}
function useFx(i, type, amount) {
  const f = dj.decks[i].fxs[MINE];
  if (set.fx && f.type !== type) return letGo(true);
  if (set.fx) return setAmount(i, MINE, amount);
  set.fx = type;
  setSlot(i, MINE, type, amount);
}
function rollTo(i, beats) {
  if (set.roll === beats) return;
  if (set.roll && !dj.decks[i].roll) return letGo(true);
  roll(i, (set.roll = beats));
}
/** The engine time of a beat of the song. */
const timeOf = (i, beat) => engine.now() + (beat - beatsAt(i, onward(i))) * realBeat(i);
function scratchOnce(i) {
  if (set.said) return;
  set.said = true;
  const kinds = ['baby', 'chirp', 'flare', 'tear', 'double', 'transform'];
  engine.decks[i].scratch({ kind: kinds[Math.floor(Math.random() * kinds.length)], len: timeOf(i, dj.move.end) - engine.now(), beat: realBeat(i), back: true });
}
/** The first beat of the part that is coming, tapped a few times; then the part itself. */
function stabsOnce(i) {
  if (set.said) return;
  set.said = true;
  const { end } = dj.move;
  const now = engine.now();
  const times = [4, 3, 2, 1.5, 1, 0.5, 0].map((b) => timeOf(i, end - b)).filter((t) => t > now + 0.01);
  engine.decks[i].cues(times, dj.decks[i].info.downbeat + end * beatOf(i), true);
}
let soundsMade = 0; // in this song
/** A sound that ends exactly when the move does. */
function soundOnce(i, name, gain) {
  if (set.said) return;
  set.said = true;
  soundsMade++;
  engine.sample(name, { ends: timeOf(i, dj.move.end), gain });
}
function shout(word, at) {
  if (!word || !engine.word(word, { at })) return;
  saidLately.push(word);
  if (saidLately.length > 5) saidLately.shift();
}
/** Ends the move and puts back what it changed. (taken: a hand is on the desk; leave that knob alone.) */
function letGo(taken = false) {
  const m = dj.move;
  if (!m) return;
  dj.move = null;
  const d = dj.decks[m.deck];
  const mine = set;
  set = {};
  if (taken) plan = null;
  for (const k of TOUCHED) if (k in mine && d[k] === mine[k]) setKnob(m.deck, k, 0);
  if (mine.fx && d.fxs[MINE].type === mine.fx) setSlot(m.deck, MINE, '', 0.5);
  if (mine.roll && d.roll) roll(m.deck, 0);
}
function perform(i, pos) {
  const d = dj.decks[i];
  const b = beatsAt(i, pos);
  if (dj.move) {
    const m = dj.move;
    // A hair early: a late "one" is what you hear.
    if (m.deck !== i || b >= m.end - 0.05 || b < m.end - m.beats - 1) return letGo();
    return MOVES[m.kind][2](i, Math.max(0, 1 - (m.end - b) / m.beats), m.end - b);
  }
  if (dj.feel === 'smooth' || d.loop || d.fxs[MINE].type || TOUCHED.some((k) => d[k])) return;
  const wild = dj.feel === 'wild';
  const { drop, exits = [], energy, steady = 1 } = d.info;
  // The next place where a new part begins.
  const parts = exits.filter((x) => drop == null || Math.abs(beatsAt(i, x.t) - beatsAt(i, drop)) > 16).concat(drop == null ? [] : { t: drop, up: 0.5 });
  let next = null;
  for (const x of parts) if (beatsAt(i, x.t) > b + 0.1 && (!next || x.t < next.t)) next = x;
  if (!next) return;
  const end = Math.round(beatsAt(i, next.t));
  if (plan?.end !== end || plan.deck !== i) {
    const at = next.t;
    const up = next.up ?? 0;
    const where = up > 0.1 ? 'up' : up < -0.1 ? 'down' : 'flat';
    const chance = { up: wild ? 1 : 0.9, down: wild ? 0.95 : 0.8, flat: wild ? 0.65 : 0.3 }[where];
    const fits = Object.keys(MOVES).filter((k) => {
      const [, , , places, needs] = MOVES[k];
      if (!places.split(' ').includes(where)) return false;
      if (needs.includes('wild') && !wild) return false;
      if (needs.includes('sound') && (!dj.sounds || soundsMade >= (wild ? 2 : 1))) return false;
      if (needs.includes('beat') && steady < 0.5) return false;
      return energy >= 6 || !needs.includes('hard');
    });
    const free = fits.filter((k) => !lastKinds.includes(k));
    const list = free.length ? free : fits;
    // Not just after it came in or after the last move, and not where the next song is about to come in.
    const ok = at - Math.max((d.from ?? 0) + (wild ? 0 : 6), movedAt) > (wild ? 20 : 40) * d.rate - (movedAt < 0 ? 24 : 0) && (dj.mixAt == null || at < dj.mixAt - 16 * beatOf(i));
    plan = { deck: i, end, kind: ok && Math.random() < chance ? list[Math.floor(Math.random() * list.length)] : null };
  }
  if (!plan.kind) return;
  const [name, beats] = MOVES[plan.kind];
  if (b < end - beats || b > end - beats + 0.6) return;
  movedAt = next.t;
  lastKinds.push(plan.kind);
  if (lastKinds.length > 4) lastKinds.shift();
  set = {};
  dj.move = { kind: plan.kind, name, deck: i, end, beats };
}
export function setFeel(feel) {
  dj.feel = feel;
  letGo();
  plan = null;
}

// ---------- the mix itself ----------
const CAN_MATCH = 0.13;
export const mixNow = () => {
  if (!dj.auto) return;
  if (!known(1 - dj.front) || !known(dj.front)) return toast('The next song is still loading');
  if (!dj.mixing) begin(true);
};
function begin(soon = false) {
  const f = dj.front;
  const b = 1 - f;
  const from = dj.decks[f];
  const to = dj.decks[b];
  const { style, beats, word } = dj.coming || chooseMix(f, b);
  lastStyles.push(style);
  if (lastStyles.length > 4) lastStyles.shift();
  letGo();
  if (from.roll) roll(f, 0);
  settling = null; // its tempo holds still now: the new song is matched to it
  lock(b);
  resetSound(b);
  const together = TOGETHER.includes(style);
  if (Math.abs(tempoRatio(bpmOf(from), to.info.bpm) - 1) <= CAN_MATCH) setRate(b, matchRate(b));
  else {
    folds[0] = folds[1] = 1;
    setRate(b, 1);
  }
  to.sync = together;
  // Two keys that clash, but only just: the new song moves a half step.
  if (together && keyDistance(keyOf(from), keyOf(to)) > 2) {
    const p = shiftFor(b, 1);
    if (p) setPitch(b, p);
  }
  if (!to.pitch && Math.abs(to.rate - 1) <= 0.02) lock(b, true);
  // On the next bar, exactly.
  const now = engine.now();
  const pos = engine.decks[f].under(now);
  let bar = snapBar(f, pos, Math.ceil);
  if (from.loop || bar > from.duration - 0.2) bar = pos + 0.1; // (held in a loop, or at the very end)
  if ((bar - pos) / from.rate < 0.08) bar += 4 * beatOf(f);
  const T = now + (bar - pos) / from.rate;
  const beatLen = realBeat(f);
  const len = Math.max(0.3, Math.min(beats * beatLen, (from.duration - bar) / from.rate - 0.1));
  // When the new song starts, and from where: its full sound (or its big moment) arrives as the old one leaves.
  const { drop } = to.info;
  const entry = entryOf(to.info, false);
  let tb = T;
  let start = entry;
  if (style === 'drop') start = Math.max(0, drop - len * to.rate);
  else if (together) {
    start = snapBar(b, entry - (style === 'bass' ? len / 2 : len) * to.rate); // a bass swap: its beat lands on the swap
    while (start < 0) start += 4 * beatOf(b);
  } else if (style === 'roll' || style === 'cue' || style === 'scratch') tb = T + len;
  else if (style === 'wash') tb = T + len / 2;
  else if (style === 'brake') tb = T + 2 * beatLen;
  else if (style === 'spin') tb = T + 1.5 * beatLen;
  if (together) setKnob(b, 'low', style === 'filter' ? -0.6 : -1);
  if (style === 'filter') setKnob(b, 'filter', -0.55);
  if (style === 'cue' || style === 'scratch') setKnob(b, 'low', -0.7);
  quietPlayer();
  const deck = engine.decks[b];
  if (style === 'cue') {
    // Its first beat, tapped in time with the old song; the last tap runs on.
    const taps = dj.feel === 'wild' ? [4, 3, 2, 1.5, 1, 0.5, 0] : [4, 3, 2, 1, 0];
    deck.cues(taps.map((x) => tb - x * beatLen).filter((t) => t > now), start);
  } else {
    if (style === 'scratch') deck.seek(start);
    deck.play({ at: tb, pos: start });
    if (style === 'scratch') {
      const kinds = ['baby', 'chirp', 'flare', 'tear', 'transform'];
      const long = Math.min(2 * beatLen, len);
      deck.scratch({ at: tb - long, kind: kinds[Math.floor(Math.random() * kinds.length)], len: long + 0.1, beat: beatLen, back: false });
    }
  }
  // The moment itself is timed on the audio clock, so a busy page can't make it late.
  if (AT_ONCE.includes(style)) {
    const hit = style === 'cut' ? T : T + len;
    engine.decks[f].switchAt(hit, false);
    deck.switchAt(hit, true);
  } else if (style === 'bass') {
    // One beat without any bass, then the new one's.
    engine.decks[f].bassAt(T + len / 2 - (dj.feel === 'smooth' ? 0 : beatLen), false);
    deck.bassAt(T + len / 2, true);
  }
  to.playing = true;
  to.from = start;
  const hard = Math.min(from.info.energy, to.info.energy);
  dj.mixing = {
    from: f, to: b, style, p: 0, at: T, tb, len, soon, beatLen, done: {},
    // the colour of this mix: which effect the old song leaves in
    leave: hard >= 7 ? ['echo', 'pingpong'][Math.floor(Math.random() * 2)] : ['echo', 'dub', 'hall'][Math.floor(Math.random() * 3)],
    swirl: ['flanger', 'phaser', 'highsweep'][Math.floor(Math.random() * 3)],
  };
  dj.mixAt = null;
  mixSounds(dj.mixing, word);
}
/** The sounds and the shout of a mix, all timed to the moment the new song takes over. */
function mixSounds(m, word) {
  const hit = m.style === 'bass' ? m.at + m.len / 2 : TOGETHER.includes(m.style) ? m.at + m.len : m.tb;
  if (dj.sounds) {
    // One sound that leads up to it, one that lands: no more.
    const g = { smooth: 0.18, club: 0.36, wild: 0.5 }[dj.feel];
    const calm = dj.feel === 'smooth';
    const play = {
      drop: () => (engine.sample('rise', { ends: hit, gain: g }), engine.sample('boom', { at: hit, gain: g })),
      roll: () => (engine.sample('roll', { ends: hit, gain: g * 0.8 }), engine.sample('crash', { at: hit, gain: g * 0.6 })),
      loop: () => engine.sample('swell', { ends: hit, gain: g }),
      filter: () => Math.random() < 0.6 && engine.sample('swell', { ends: hit, gain: g * 0.7 }),
      bass: () => !calm && Math.random() < 0.5 && engine.sample('crash', { at: hit, gain: g * 0.5 }),
      wash: () => !calm && Math.random() < 0.4 && engine.sample('chimes', { at: m.at, gain: g * 0.5 }),
      brake: () => engine.sample('crash', { at: hit, gain: g * 0.6 }),
      spin: () => engine.sample('boom', { at: hit, gain: g * 0.7 }),
      cue: () => !calm && engine.sample('crash', { at: hit, gain: g * 0.6 }),
      scratch: () => !calm && Math.random() < 0.5 && engine.sample('boom', { at: hit, gain: g * 0.6 }),
    }[m.style];
    play?.();
    if (dj.feel === 'wild' && Math.random() < 0.15) engine.sample(Math.random() < 0.5 ? 'horn' : 'crowd', { at: hit + 0.02, gain: 0.32 });
  }
  if (word) shout(word, ['roll', 'drop', 'cue'].includes(m.style) ? hit - 3 * m.beatLen : hit + 4 * m.beatLen > m.at + m.len && m.style !== 'bass' ? hit - 2 * m.beatLen : hit + 2 * m.beatLen);
}

const ease = (p) => p * p * (3 - 2 * p);
const part = (p, a, b) => ease(Math.min(1, Math.max(0, (p - a) / (b - a)))); // 0 before a, 1 after b
function mixOn() {
  const m = dj.mixing;
  const now = engine.now();
  const p = Math.max(0, Math.min(1, (now - m.at) / m.len));
  m.p = p;
  if (p >= 1) return finish();
  const { from: f, to: b, done } = m;
  const cross = (x, quick) => setCross(b ? x : 1 - x, quick);
  const once = (name, fn) => p > 0 && !done[name] && ((done[name] = true), fn());
  const fancy = dj.feel !== 'smooth';
  /** The old song's effect during the mix. */
  const colour = (type, amount) => {
    const s = dj.decks[f].fxs[MINE];
    if (s.type !== type) setSlot(f, MINE, type, amount);
    else if (Math.abs(s.amount - amount) > 0.01) setAmount(f, MINE, amount);
  };
  const left = (m.at + m.len - now) / m.beatLen; // beats

  if (m.style === 'blend') {
    cross(ease(p));
    setKnob(b, 'low', -1 + part(p, 0.4, 0.6));
    setKnob(f, 'low', -part(p, 0.42, 0.62));
    setKnob(f, 'mid', -0.55 * part(p, 0.5, 0.95));
    setKnob(b, 'mid', -0.35 * (1 - part(p, 0.3, 0.7)));
    if (fancy && p > 0.8) colour(m.leave, 0.5);
  } else if (m.style === 'bass') {
    cross(p < 0.5 ? p : 0.5 + ease((p - 0.5) * 2) / 2);
    setKnob(b, 'low', p < 0.5 ? -1 : 0);
    setKnob(f, 'low', p < 0.5 - (fancy ? m.beatLen / m.len : 0) ? 0 : -1);
    if (dj.feel === 'wild' && p > 0.25 && p < 0.5) colour(m.swirl, 0.55 * part(p, 0.25, 0.5));
    else if (p >= 0.5 && p < 0.8 && !done.off) once('off', () => setSlot(f, MINE, ''));
    else if (fancy && p >= 0.8) colour(m.leave, 0.55);
  } else if (m.style === 'filter') {
    cross(ease(p));
    setKnob(f, 'filter', 0.7 * part(p, 0.15, 1));
    setKnob(b, 'filter', -0.55 * (1 - part(p, 0, 0.5)));
    setKnob(b, 'low', -0.6 * (1 - part(p, 0.2, 0.75)));
    setKnob(f, 'low', -part(p, 0.2, 0.6));
    if (p > 0.3) colour('hall', 0.55 * part(p, 0.3, 1));
  } else if (m.style === 'drop') {
    // Tension: the old song loses its bass and climbs; on the "one" the new one is alone, with everything.
    cross(0.5 * part(p, 0, 0.6), false);
    setKnob(f, 'low', -part(p, 0.45, 0.55));
    setKnob(f, 'filter', 0.7 * part(p, 0.5, 1));
    setKnob(b, 'filter', 0.25 * part(p, 0.6, 0.95));
    if (p > 0.5) colour('reverb', 0.45 * part(p, 0.5, 0.9));
    if (fancy && left < 4) rollFor(f, left > 2 ? 1 : left > 1 ? 1 / 2 : 1 / 4);
  } else if (m.style === 'loop') {
    const beats = left > 8 ? 4 : left > 4 ? 2 : left > 2 ? 1 : 1 / 2;
    if (p > 0 && done.beats !== beats) {
      done.beats = beats;
      setLoop(f, beats, 0);
    }
    cross(ease(p) * 0.92);
    setKnob(f, 'low', -part(p, 0.4, 0.55));
    setKnob(b, 'low', -1 + part(p, 0.45, 0.6));
    setKnob(f, 'filter', 0.75 * part(p, 0.4, 1));
    if (left < 4) colour('echo', 0.5);
  } else if (m.style === 'roll') {
    cross(0);
    if (p > 0) rollFor(f, left > 4 ? 1 : left > 2 ? 1 / 2 : left > 1 ? 1 / 4 : 1 / 8);
    setKnob(f, 'low', -part(p, 0.2, 0.5));
    setKnob(f, 'filter', 0.65 * ease(p));
  } else if (m.style === 'echo') {
    // The song is thrown into the echo and cut; only the echo is left under the new one.
    once('throw', () => (setKnob(f, 'low', -0.8), colour(m.leave === 'hall' ? 'dub' : m.leave, 0.8)));
    cross(0.6 * part(p, 0, 0.1) + 0.4 * part(p, 0.4, 1));
    if (p > 0.12) setKnob(f, 'filter', 0.5 * part(p, 0.12, 0.9));
    if (p > 0.25) setKnob(f, 'fader', 1 - part(p, 0.25, 1));
  } else if (m.style === 'wash') {
    colour('wash', Math.min(1, 0.2 + p * 2));
    setKnob(f, 'filter', 0.45 * part(p, 0.1, 0.6));
    cross(0.6 * part(p, 0.4, 0.6) + 0.4 * part(p, 0.7, 1));
    setKnob(f, 'fader', 1 - part(p, 0.5, 1));
  } else if (m.style === 'brake' || m.style === 'spin') {
    once('stop', () => {
      if (dj.decks[f].loop) setLoop(f, null);
      engine.decks[f].pause(m.style === 'brake' ? { brake: Math.max(0.35, m.tb - now - 0.03) } : { spin: Math.max(0.35, m.tb - now - 0.02) });
      if (fancy) colour('reverb', 0.4);
    });
    cross(now < m.tb - 0.06 ? 0 : 0.7 + 0.3 * part(p, 0.6, 1), true);
  } else if (m.style === 'cue' || m.style === 'scratch') {
    // The new song's first beat over the old one, which makes room; then it's alone.
    cross(m.style === 'cue' ? 0.42 * part(p, 0.2, 0.48) : 0.5 * part(p, 0.5, 0.72));
    if (left < (m.style === 'cue' ? 2 : 2.2)) setKnob(f, 'low', -1);
    setKnob(f, 'filter', 0.45 * part(p, 0.5, 1));
  } else cross(p > 0 ? 1 : 0, true);
}
function rollFor(i, beats) {
  if (dj.decks[i].loop?.beats !== beats || !dj.decks[i].roll) roll(i, beats);
}
function finish() {
  const { from: f, to: b, style } = dj.mixing;
  dj.mixing = null;
  dj.coming = null;
  for (const e of engine.decks) e.calm();
  setCross(b, AT_ONCE.includes(style) || 'slow');
  ejectDeck(f);
  for (const k of ['low', 'mid', 'filter']) setKnob(b, k, 0);
  const d = dj.decks[b];
  d.sync = false;
  fixing[b] = false;
  settling = b;
  setRate(b, d.rate);
  dj.front = b;
  began(b);
}
let settling = null; // the deck that glides back to its own tempo

/** A song has become the one people hear. */
function began(i) {
  const d = dj.decks[i];
  d.from ??= live(i);
  d.used = true;
  movedAt = -1;
  soundsMade = 0;
  if (dj.auto && !dj.seed) {
    // Loaded by hand: this song sets the vibe.
    dj.seed = d.track;
    noteHeard(d.track);
    fill();
  }
  planMix();
  tellPhone();
  markPlayed(d.track.id);
  recordPlay(d.track);
}

/** Straight on to the other deck. */
function goOn(i) {
  dj.waiting = false;
  if (dj.mixing) return;
  dj.mixing = { from: i, to: 1 - i, style: 'cut', p: 0, at: engine.now(), tb: engine.now(), len: 0.05, done: {} };
  const to = dj.decks[1 - i];
  to.from = entryOf(to.info, false);
  engine.decks[1 - i].play({ pos: to.from });
  to.playing = true;
}
/** Plays a deck as the song people hear now. */
async function takeOver(i) {
  setCross(i);
  await playDeck(i);
  dj.front = i;
  began(i);
}
/** Without the Auto DJ: a song has run out and nothing else plays, so the queue simply goes on. */
async function carryOn(i) {
  if (!dj.seed) return;
  const o = 1 - i;
  if (ready(o) && live(o) < dj.decks[o].duration / 2) return takeOver(o);
  if (choosing || !dj.line.length) return;
  const [x] = dj.line.splice(0, 1);
  noteHeard(x.track);
  fill();
  if ((await loadDeck(i, x.track)) && !dj.auto && !dj.decks[o].playing && !dj.decks[i].playing) takeOver(i);
}
function ended(i) {
  const d = dj.decks[i];
  if (d.roll) roll(i, 0);
  d.playing = false;
  if (dj.mixing || dj.decks[1 - i].playing) return;
  if (!dj.auto) return void carryOn(i);
  if (i !== dj.front) return;
  // It ran out before the mix: go on as soon as the next song is there.
  if (ready(1 - i)) goOn(i);
  else dj.waiting = true;
}

// ---------- twenty times a second ----------
let beat = 0;
const fixing = [false, false];
const ticks = new Set();
/** fn runs twenty times a second while the engine is on (the beat machine uses it). */
export const onTick = (fn) => ticks.add(fn);
/** The beat people hear: { now, beat (counted from the first one), len (seconds) }, or null while nothing plays. */
export function beatNow() {
  const i = [dj.front, 1 - dj.front].find((k) => dj.decks[k].playing && known(k));
  if (i == null || !engine) return null;
  const now = engine.now();
  return { now, beat: beatsAt(i, engine.decks[i].under(now)), len: realBeat(i) };
}
export const engineNow = () => engine?.now() || 0;

// ---------- a light groove under the mixes ----------
// Hats and shakers in the style of the songs, quiet, that come in before a mix and carry both songs through it.
const GROOVES = [
  [100, { hat: 'x.x.x.x.x.x.x.x.', shaker: '..x...x...x...x.' }],
  [119, { shaker: 'x.xxx.xxx.xxx.xx', conga: '...x..x.....x..x' }],
  [136, { open: '..x...x...x...x.', shaker: 'x.x.x.x.x.x.x.x.' }],
  [999, { hat: '..x...x...x...x.' }],
];
const G_LOUD = { hat: 0.2, shaker: 0.24, conga: 0.2, open: 0.16 };
let grooved = 0; // the last step that was sent off
function groove() {
  if (!dj.sounds || dj.drumming || dj.feel === 'smooth' || dj.set?.calm) return;
  const m = dj.mixing;
  const f = m ? m.from : dj.front;
  const style = m?.style || dj.coming?.style;
  const d = dj.decks[f];
  if (!['blend', 'bass', 'filter', 'drop', 'loop', 'cue'].includes(style) || !d.playing || !known(f) || (d.info.steady ?? 1) < 0.6 || d.info.energy < 5) return;
  const now = engine.now();
  let pos; // in beats; a whole bar is 4
  let loud;
  let len;
  if (m) {
    pos = (now - m.at) / m.beatLen;
    len = m.beatLen;
    loud = 1 - part(m.p, 0.7, 1);
  } else {
    if (dj.mixAt == null) return;
    len = realBeat(f);
    pos = beatsAt(f, onward(f)) - beatsAt(f, dj.mixAt);
    if (pos < -16 || pos >= 0) return;
    loud = part(pos, -16, 0);
  }
  const [, rows] = GROOVES.find(([most]) => 60 / len < most);
  const g = loud * (dj.feel === 'wild' ? 1 : 0.7);
  for (let s = Math.ceil(pos * 4); ; s++) {
    const at = now + (s / 4 - pos) * len;
    if (at > now + 0.45 || (m && s / 4 >= m.len / len - 0.1)) break;
    if (at < grooved + len * 0.12) continue; // sent already
    grooved = at;
    const k = ((s % 16) + 16) % 16;
    for (const n in rows) if (rows[n][k] === 'x') engine.sample(n, { at, gain: G_LOUD[n] * g * (k % 4 ? 0.75 : 1) });
  }
}

let ticked = 0;
function tick() {
  beat++;
  // The page was busy: what comes now is a bigger step, so it is taken more slowly.
  const late = performance.now() - ticked;
  ticked = performance.now();
  engine.pace(late > 120 ? Math.min(0.3, late * 0.0005) : 0);
  for (let i = 0; i < 2; i++) keepUp(i);
  if (settling != null) {
    const d = dj.decks[settling];
    if (d.sync || d.status !== 'ready') settling = null;
    else if (Math.abs(d.rate - 1) < 0.0002) {
      setRate(settling, 1);
      settling = null;
    } else if (d.playing) setRate(settling, d.rate + Math.max(-0.0002, Math.min(0.0002, 1 - d.rate)));
  }
  for (const fn of ticks) fn();
  if (dj.auto) {
    autoTick();
    groove();
  }
}
function keepUp(i) {
  const d = dj.decks[i];
  if (!(beat % 5) && d.status === 'ready') d.pos = live(i);
  if (!d.playing) return;
  // A loop that has gone round often enough lets go.
  if (d.loop?.until && engine.now() >= d.loop.until) setLoop(i, null);
  const other = dj.decks[1 - i];
  if (!d.sync || !other.playing || d.loop || (other.loop && other.loop.beats < 1) || engine.now() < (dj.mixing?.tb || 0) + 0.2) return;
  // Both beats stay together with tiny corrections, too small to hear, and only when they're needed.
  const off = drift(i);
  const far = Math.abs(off) > (fixing[i] ? 0.004 : 0.014);
  if (far) engine.decks[i].speed(d.rate * (1 + Math.max(-0.02, Math.min(0.02, off * 0.12))), 0.002);
  else if (fixing[i]) engine.decks[i].speed(d.rate, 0.002);
  fixing[i] = far;
}
function autoTick() {
  if (dj.mixing) return mixOn();
  const f = dj.front;
  const front = dj.decks[f];
  const next = 1 - f;
  const other = dj.decks[next];
  if (other.playing) {
    // Somebody is mixing by hand: the deck they moved to becomes the front.
    if (!front.playing || (f ? dj.cross < 0.4 : dj.cross > 0.6)) {
      dj.front = next;
      began(next);
    }
    return;
  }
  if (dj.waiting) {
    if (ready(next) && !other.used) return goOn(f);
  } else if (!front.playing || front.status !== 'ready') return;
  if (other.used) return ejectDeck(next);
  if (!(beat % 5) && front.playing) trackListening(front.track, live(f), true);
  if ((known(f) || dj.waiting) && ['empty', 'error'].includes(other.status) && !(beat % 10)) prepareNext();
  if (dj.mixAt == null || dj.waiting) return;
  const pos = onward(f);
  if (known(f)) perform(f, pos);
  if (pos >= dj.mixAt - 0.25 && known(next) && known(f)) {
    if (front.loop && !front.roll) setLoop(f, null);
    begin();
  } else if (!front.loop && !front.held && pos > front.duration - 8 * beatOf(f) - 0.3 && front.duration > 60) {
    // The next song isn't here yet: hold the floor for a moment, but only once.
    front.held = true;
    setLoop(f, 4, 6);
  }
}

// ---------- one sound at a time ----------
/** One sound at a time: the player stops, here or on the device it plays on. */
export const quietPlayer = () => (player.playing || player.loading) && standDown();
export function pauseAll() {
  dj.waiting = false;
  for (const i of [0, 1]) if (dj.decks[i].playing) stop(i);
}
/** Play / pause for the whole mix. */
export function toggleMix() {
  if (dj.decks.some((d) => d.playing)) return pauseAll();
  if (dj.mixing) finish();
  if (ready(dj.front)) playDeck(dj.front);
}
// A song started somewhere else (this app, or another of your devices): the decks stop.
watch(() => player.playing, (on) => on && dj.decks.some((d) => d.playing) && pauseAll());

// The phone's notification and lock screen show the mix.
let lent = false;
function audible() {
  if (!lent) {
    lent = true;
    lendControls({
      play: () => !dj.decks.some((d) => d.playing) && toggleMix(),
      pause: pauseAll,
      next: mixNow,
      prev: () => seekDeck(dj.front, 0),
      seek: (t) => seekDeck(dj.front, t),
    });
  }
  tellPhone();
}
function tellPhone() {
  if (!lent) return;
  const d = dj.decks[dj.front].track ? dj.decks[dj.front] : dj.decks[1 - dj.front];
  if (d.track) lendControls.show?.({ track: d.track, playing: dj.decks.some((x) => x.playing), position: d.pos, duration: d.duration, speed: d.rate });
}
watch(() => dj.decks.map((d) => d.playing).join(), tellPhone);

/** Leaving the DJ page: the music stops, everything stays where it was. */
export function leaveDj() {
  if (!engine) return;
  pauseAll();
  if (dj.recording) toggleRecording();
  if (lent) {
    lent = false;
    lendControls(null);
  }
  setTimeout(() => !dj.decks.some((d) => d.playing) && engine.suspend(), 400);
}

// ---------- recording ----------
export async function toggleRecording() {
  if (!(await startEngine())) return;
  if (dj.recording) {
    dj.recording = 0;
    const blob = await engine.stopRecording();
    if (blob?.size) {
      const day = new Date().toLocaleString('sv-SE').slice(0, 16).replace(':', '.');
      saveToDevice(blob, `Mantify mix ${day}.${blob.type.includes('mp4') ? 'm4a' : 'webm'}`);
    }
  } else if (engine.record()) dj.recording = Date.now();
  else toast("This device can't record the mix");
}

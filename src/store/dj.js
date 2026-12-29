// The DJ page's brain. Two decks that load any song in the app, and an automatic DJ that never runs out:
// the first song sets the vibe, 99 songs like it wait in line (more are added as they play), and each one
// is mixed into the next on the beat. The sound itself is made in lib/djEngine.js.
//
// The Auto DJ: planMix() decides when to leave a song and how (chooseMix), begin() starts the next one on
// the bar, mixOn() works the desk during the mix (one block per style), perform() does the moves between mixes.
import { reactive, markRaw, watch } from 'vue';
import * as db from '../lib/db.js';
import { hotSpot } from '../lib/analyze.js';
import { createEngine, SLOTS, SAMPLE_NAMES, SCRATCHES, BOOSTS, CURVES } from '../lib/djEngine.js';
import { player, standDown, lendControls } from './player.js';
import { prepareStreams } from './player.js';
import { getAudio, resolveTrack, recordPlay, markPlayed, library, recentlyPlayed } from './library.js';
import { searchCatalog, getRemotePlaylist } from './catalog.js';
import { wordsFor, WORDS } from '../lib/djSets.js';
import { getCached, putCached, hasCached, isCached } from './audioCache.js';
import { apiUrl, canReachServer } from './net.js';
import { trackListening } from './stats.js';
import { toast, toastError } from './ui.js';
import { lyricsOf, wantLyrics } from './lyrics.js';
import { saveToDevice } from '../lib/media.js';
import { similarVibe } from './vibe.js';
import { artistNames, songKey } from './songs.js';
import { PLAYS, ENDS, LEVELS, levelOf, writePads, choosePads, padName } from '../lib/djMoves.js';
import { genreOf } from './genres.js';
import { djSongs, loadDjSongs, rememberSong, tempoRatio, mixCost, matchOf, keyDistance } from './djSongs.js';

export const LINE = 99; // songs waiting
const LOOK = 6; // how far down the line the next song may come from
const FAR = 24; // ...and as far as this for one that has been listened to
const MOBILE = /Android|iPhone|iPad/i.test(navigator.userAgent);
const SMALL = MOBILE || (navigator.deviceMemory || 8) <= 4;
const STUDY = SMALL ? 2 : 4; // songs listened to ahead, to pick the best next one
const MOST = SMALL ? 600 : 900; // seconds: a longer "song" (an hour's mix) would fill the memory and stop the music

/** How one song goes over into the next: name, what happens, the group it is listed in. */
/** How a mix is called on the page. */
export const mixName = (m) => (m?.style === 'pads' && m.pad ? padName(m.pad) : STYLES[m?.style]?.[0] || '');
export const STYLES = {
  smart: ['DJ’s choice', 'Picks the best move for each pair of songs', ''],
  hook: ['Hook tease', 'The hook of the next song slips in over the old one, comes once more, and stays', 'Showpieces'],
  tone: ['Tone play', 'One note of the old song plays the tune of the next one, until the real one takes over', 'Showpieces'],
  climb: ['Climb', 'The last beat is caught, shorter and higher and higher, while the next one rises out of it', 'Showpieces'],
  tempo: ['Tempo ride', 'The old song speeds up or slows down until the next one fits, however far apart they are', 'Showpieces'],
  fake: ['Fake drop', 'The next song drops, is taken away again, and then really drops', 'Showpieces'],
  cutup: ['Cut up', 'The hook of the next song is chopped up and drummed over the old one, then it runs', 'Showpieces'],
  pads: ['Pad mix', 'A beat is drummed live from pieces of the songs, and the next song comes in out of it. Choose one below, or leave it to the DJ', 'Showpieces'],
  words: ['Word match', 'Leaves after a line, and comes in on a line with the same word in the next song', ''],
  glass: ['Invisible', 'Treble, voice and bass change hands one by one, so slowly that nobody notices', 'Seamless'],
  layer: ['Layer by layer', 'First the hats of the next song, then its middle, then its bass; the old one goes the same way', 'Seamless'],
  bed: ['Cue loop', 'Four bars of the next song circle under the old one, until it grows out of them', 'Seamless'],
  cuein: ['Cue ride', 'The next song is tapped in on its cue point, bar by bar, until it runs along and takes over', 'Seamless'],
  bridge: ['Tempo bridge', 'Both songs move to a tempo in the middle, and melt into each other there', 'Seamless'],
  haze: ['Slow haze', 'The old song slowly fades into a wide room while the next one comes out of it, for songs with different beats', 'Seamless'],
  blend: ['Long blend', 'Both songs play together and slowly trade places', 'Blends'],
  bass: ['Bass swap', 'The new song comes in without bass, then they switch', 'Blends'],
  eq: ['EQ swap', 'They trade the treble, then the middle, then the bass', 'Blends'],
  filter: ['Filter sweep', 'The old song thins out while the new one opens up', 'Blends'],
  mashup: ['Mashup', 'The old song sings on over the beat of the new one', 'Blends'],
  turns: ['Back and forth', 'Both songs run on one beat and take turns, then the new one stays', 'Crossfader'],
  slide: ['Slow slide', 'The crossfader glides across in one long move', 'Crossfader'],
  snap: ['Quick fade', 'The crossfader goes across within a moment', 'Crossfader'],
  cut: ['Quick cut', 'Straight to the next song, right on the beat', 'Crossfader'],
  chop: ['Fader chops', 'The new song is chopped in on the beat, more and more often', 'Crossfader'],
  transform: ['Transformer', 'The new song flickers in through the old one, faster and faster', 'Crossfader'],
  juggle: ['Beat juggle', 'The beats jump between the two songs, quicker and quicker', 'Crossfader'],
  tease: ['Tease', 'A taste of the new song, and another one, before it comes in', 'Crossfader'],
  ride: ['Fader ride', 'The new song rides up, both run at full volume, then the old one rides down', 'Channel faders'],
  steps: ['Fader steps', 'Up and down a step at a time, on every new phrase', 'Channel faders'],
  bumps: ['Fader bumps', 'The new song is pushed up on every second beat until it stays', 'Channel faders'],
  slam: ['Fader slam', 'The old song is cut up on its fader, then the new one slams in', 'Channel faders'],
  drop: ['Drop swap', 'It builds up, and the new song lands on its big moment', 'Big moments'],
  double: ['Double drop', 'Both songs reach their big moment together', 'Big moments'],
  rise: ['Build up', 'The old song climbs higher and higher, then the new one lands', 'Big moments'],
  jet: ['Jet sweep', 'The old song flies off through a jet sweep', 'Effects'],
  echo: ['Echo out', 'The old song disappears in an echo', 'Effects'],
  wash: ['Wash out', 'The old song dissolves into a big room', 'Effects'],
  loop: ['Loop out', 'The old song circles in shorter and shorter loops', 'Effects'],
  roll: ['Roll and hit', 'A faster and faster roll, then the new song hits', 'Effects'],
  cue: ['Cue drum-in', 'The new song is tapped in on its first beat, then runs', 'On the record'],
  scratch: ['Scratch in', 'The new song is scratched over the old one, then let go', 'On the record'],
  brake: ['Brake', 'The record stops, the new one starts', 'On the record'],
  spin: ['Spin back', 'The record is pulled back, the new one starts', 'On the record'],
};
// both beats are heard at once
const SMOOTH = ['glass', 'layer', 'bed', 'cuein', 'bridge', 'haze', 'blend', 'bass', 'eq', 'filter', 'slide', 'ride']; // long, and always equally loud (see handOver)
const TOGETHER = ['glass', 'layer', 'bed', 'cuein', 'bridge', 'blend', 'bass', 'turns', 'filter', 'drop', 'loop', 'eq', 'mashup', 'slide', 'chop', 'transform', 'juggle', 'tease', 'ride', 'steps', 'bumps', 'double', 'jet'];
const MATCHED = [...TOGETHER, 'cue', 'hook', 'fake', 'cutup']; // needs two songs with about the same tempo
const SHOW = ['hook', 'tone', 'climb', 'tempo', 'fake', 'cutup', 'pads']; // tapped and timed on the audio clock from beginning to end
const AT_ONCE = [...SHOW, 'drop', 'loop', 'roll', 'cut', 'cue', 'scratch', 'words', 'slam', 'rise']; // the new song takes over in one moment
// How far into the mix the new song has arrived (there its best part begins), and where the bass changes hands.
const LANDS = { ...Object.fromEntries(SMOOTH.map((k) => [k, 0.5])), turns: 0.25, steps: 0.5, double: 0.5, mashup: 0.25, jet: 0.75, chop: 0.75, transform: 0.75, juggle: 0.75, tease: 0.75, bumps: 0.75 };
const SWAPS = { steps: 0.5, double: 0.75, mashup: 0.25, jet: 0.5, chop: 0.75, transform: 0.75, tease: 0.75, bumps: 0.75 };

/** How much the Auto DJ does between the mixes. */
export const FEELS = {
  chill: ['Chill', 'Songs stay long and melt into each other, hardly a sound besides'],
  smooth: ['Smooth', 'Clean mixes, and the songs are left alone in between'],
  groove: ['Groove', 'Warm and moving: soft pad beats, long blends, a little echo'],
  club: ['Club', 'A build or an echo where a song changes; cues, scratches and pad beats in the mixes'],
  party: ['Party', 'Big moments, drum breaks and singalong hooks, one after the other'],
  wild: ['Wild', 'More effects in every song, loops and rolls in the mixes, now and then a horn or a shout'],
  extreme: ['Extreme', 'Quick songs, and nearly every mix is a performance on the pads'],
  night: ['All night', 'Starts warm, climbs to the top, takes a breath and climbs again, by itself'],
};
/** How long a song stays. */
export const LENGTHS = {
  best: ['Best moment', 'Leaves at the best place to mix, after a minute and a half or so'],
  short: ['Quick', 'About a minute of each song'],
  whole: ['Whole song', 'Plays every song to its outro'],
};

/** What the chosen level means right now (a whole night changes it from song to song). */
export const levelNow = () => levelOf(dj.feel, heard.length);
const lv = () => LEVELS[levelNow()];
const vibe = () => lv().as; // which of the three basic nights: smooth, club or wild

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
  points: [], // where the song shifts, or starts: { id, t, go: 'next' | 'skip' | 'start', to, style }
  from: null, // where it started playing
  used: false, // people have heard it (automatic DJ)
  noNet: false, // it couldn't be loaded because of the connection
  held: 0, // how often it went back a part, because the next song wasn't there yet
});

export const dj = reactive({
  on: false, // the engine runs
  error: '',
  decks: [blankDeck(0), blankDeck(1)],
  cross: 0.5,
  curve: pref('curve', Object.keys(CURVES), 'smooth'), // how the crossfader works under your hand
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
  pad: { play: '', groove: '', end: '' }, // the pad mix you want ('': the DJ chooses that part)
  tapped: '', // the pad the Auto DJ hits right now: k, s, h, v
  bars: 0, // length of a transition (0: as long as suits the songs)
  length: pref('length', Object.keys(LENGTHS), 'best'),
  sounds: pref('sounds', [true, false], true), // sounds in the mixes
  voice: pref('voice', [true, false], true), // shouts now and then
  loopFor: pref('loopFor', [0, 2, 4, 8], 4), // a loop lets go by itself after so many rounds (0: never)
  coming: null, // the next mix: { style, beats, word, fit (0..1) }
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
  boost: [0, 1].map((i) => Object.fromEntries(Object.keys(BOOSTS).map((k) => [k, Math.max(-1, Math.min(1, Number(prefs.boost?.[i]?.[k]) || 0))]))),
  boostBoth: pref('boostBoth', [true, false], true), // both decks get the same
  outs: [{ kind: 'main', name: '' }, { kind: 'main', name: '' }], // where each deck is heard
  played: [], // sounds and tricks heard right now: { key, name, deck (null: over both) }
  grooving: false, // the light rhythm under a mix
  away: false, // this device is a board: what is shown here happens on another device (store/djBoard.js)
});
watch(
  () => JSON.stringify(Object.fromEntries(['auto', 'curve', 'feel', 'length', 'sounds', 'voice', 'loopFor', 'boost', 'boostBoth'].map((k) => [k, dj[k]]))),
  (all) => dj.away || localStorage.setItem(PREFS, all),
);

/** For the simple choices: a setting, or one of the beat machine's (store/djBeats.js). */
export const setDj = (k, v) => (dj[k] = v);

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
    engine.decks.forEach((d, i) => d.boost(dj.boost[i]));
    engine.crossfade(dj.cross, dj.curve);
    engine.resume();
    // The system stopped the sound while a song plays: straight on.
    engine.onhalt(() => setTimeout(() => dj.decks.some((d) => d.playing) && engine.resume(), 150));
    await loadDjSongs();
    const ticker = new Worker(new URL('../lib/ticker.worker.js', import.meta.url), { type: 'module' });
    ticker.onmessage = tick;
    ticker.onerror = () => setInterval(tick, 50);
    dj.on = true;
    return true;
  } catch (e) {
    dj.error = e.message || "The DJ page can't start in this browser.";
    return false;
  }
}

// ---------- as a board for another device ----------
let mirror = null; // { pos(deck), level(deck) }: the decks of the other device
let own = null; // this device's own settings meanwhile
export function goAway(m) {
  mirror = m;
  if (dj.away) return;
  const kept = localStorage.getItem(KEEP); // a mix that was left here to carry on with
  if (!djEmpty()) clearDj();
  if (kept) localStorage.setItem(KEEP, kept);
  own = JSON.parse(JSON.stringify(dj));
  dj.away = true;
}
export function comeHome() {
  if (!dj.away) return;
  mirror = null;
  Object.assign(dj, own, { on: Boolean(engine), away: false });
  dj.decks.forEach((d, i) => Object.assign(d, blankDeck(i)));
}

/** Where a deck is, exactly. */
export const live = (i) => (mirror ? mirror.pos(i) : engine ? engine.decks[i].now() : 0);
/** Where a deck is in what you hear at this moment (for drawing). */
export const seen = (i) => (mirror ? mirror.pos(i) : engine ? engine.decks[i].shown() : 0);
/** Where the song would be without the loop roll: what counts for the phrases. */
const onward = (i) => engine.decks[i].under();
export const level = (i) => (mirror ? mirror.level(i) : engine ? (i < 0 ? engine.level() : engine.decks[i].level()) : 0);

// ---------- without a connection ----------
/** Is this song's sound on this device? (downloaded, a file of its own, or kept from playing it) */
export const songHere = (t) => Boolean(t && (t.downloaded || t.source === 'phone' || (t.youtubeId && hasCached(t.youtubeId))));
let failed = 0; // songs in a row that couldn't be loaded
let retryAt = 0; // not before then
/** No way to get songs from outside. (Several that fail in a row: connected, but to nothing.) */
export const cutOff = () => !canReachServer.value || navigator.onLine === false || failed > 1;
/** Every song this device can play by itself, each once. */
export function songsHere() {
  const seen = new Set();
  return [...library.tracks, ...recentlyPlayed.value].filter((t) => {
    if (!songHere(t) || t.duration > MOST) return false;
    const key = songKey(t);
    return !seen.has(key) && seen.add(key);
  });
}
/** Fills the queue with songs from this device, the ones closest to the first song in front. first: before the others. */
function fillHere(first = false) {
  const onDeck = dj.decks.map((d) => d.track && songKey(d.track));
  const waiting = new Set(dj.line.filter((x) => !first || songHere(x.track)).map((x) => songKey(x.track)));
  const all = songsHere().filter((t) => !waiting.has(songKey(t)) && !onDeck.includes(songKey(t)));
  let list = all.filter((t) => !heardSongs.has(songKey(t)));
  // All of them have been heard: round again, the one heard longest ago first.
  if (list.length < 2 && waiting.size < 3) {
    const at = new Map(heard.map((t, n) => [songKey(t), n]));
    list = [...all].sort((a, b) => (at.get(songKey(a)) ?? -1) - (at.get(songKey(b)) ?? -1));
  } else {
    const seed = dj.seed;
    const genre = seed && genreOf(seed);
    const by = new Set(seed ? artistNames(seed) : []);
    const far = new Map(list.map((t) => [t, mixCost(djSongs[seed?.id], djSongs[t.id]) + Math.random() * 3 - (genre && genreOf(t) === genre ? 4 : 0) - (artistNames(t).some((a) => by.has(a)) ? 1 : 0)]));
    list.sort((a, b) => far.get(a) - far.get(b));
    // Not the same artist twice in a row, when there is a choice.
    const out = [];
    while (list.length) {
      const last = out.length ? artistNames(out.at(-1)) : [];
      const n = list.findIndex((t) => !artistNames(t).some((a) => last.includes(a)));
      out.push(...list.splice(Math.max(0, n), 1));
    }
    list = out;
  }
  const fresh = list.slice(0, Math.max(0, first ? 20 : LINE - dj.line.length)).map((t) => bring(t));
  dj.line = first ? [...fresh, ...dj.line] : [...dj.line, ...fresh];
  return fresh.length;
}
/** The songs that can go next: without a connection only the ones on this device. */
function possible() {
  if (!cutOff()) return dj.line;
  let can = dj.line.filter((x) => songHere(x.track));
  if (!can.length && fillHere(true)) can = dj.line.filter((x) => songHere(x.track));
  return can.length ? can : dj.line;
}
// The connection is back: new songs line up again.
watch(canReachServer, (ok) => ok && ((failed = retryAt = 0), here && dj.seed && fill()));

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
  if (t.youtubeId && !canReachServer.value) throw new Error("You're offline. This song isn't on this device yet");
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

const tooLong = (secs) => new Error(`This is ${Math.round(secs / 60)} minutes long. A deck takes songs of up to ${MOST / 60} minutes.`);
let worker = null;
const jobs = new Map(); // id -> { sound: [ok, no], info: [ok, no] }
let jobId = 0;
function askWorker(message, move) {
  if (!worker) {
    worker = new Worker(new URL('../lib/analyze.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      if (!job) return;
      if (data.sound) return job.sound[0](data.sound);
      jobs.delete(data.id);
      if (data.plain) job.sound[0](null);
      else if (data.error) for (const [, no] of [job.sound, job.info]) no(Object.assign(new Error(data.error), { long: data.long }));
      else {
        job.sound[0](null);
        job.info[0](data.info);
      }
    };
    // It broke down (no memory left): the next song gets a new one.
    worker.onerror = () => {
      worker = null;
      for (const job of jobs.values()) for (const [, no] of [job.sound, job.info]) no(new Error("This song can't be opened on this device."));
      jobs.clear();
    };
  }
  const id = ++jobId;
  const job = {};
  const sound = new Promise((ok, no) => (job.sound = [ok, no]));
  const info = new Promise((ok, no) => (job.info = [ok, no]));
  sound.catch(() => {});
  info.catch(() => {});
  jobs.set(id, job);
  worker.postMessage({ ...message, id }, move);
  return { sound, info };
}
/** Finds the beat, the key and the parts of a song (mono: Int16Array). */
const study = (mono, rate) => askWorker({ mono, rate }, [mono.buffer]).info;
/** Unpacks a song for a deck. -> { left, right, hot, info: a promise, or null when it was known already } */
async function openSong(file, want, still) {
  const bytes = await file.arrayBuffer();
  const job = askWorker({ bytes, rate: engine.rate, deck: true, study: want, most: MOST }, [bytes]);
  const sound = await job.sound;
  if (sound) return { ...sound, info: want ? job.info : null };
  // Another kind of file: the browser unpacks it, all at once.
  const buffer = await engine.decode(await file.arrayBuffer());
  if (buffer.duration > MOST) throw tooLong(buffer.duration);
  if (!still()) return null;
  const { left, right, mono } = await pack(buffer, { mono: want });
  return { left, right, hot: want ? hotSpot(mono, engine.rate) : 0, info: want ? study(mono, engine.rate) : null };
}
/** Only listens to a song. */
async function hearSong(file) {
  const bytes = await file.arrayBuffer();
  const job = askWorker({ bytes, rate: engine.rate, study: true, most: MOST }, [bytes]);
  const info = await Promise.race([job.info, job.sound.then(() => new Promise((r) => setTimeout(r, 0, null)))]);
  if (info) return info;
  const buffer = await engine.decode(await file.arrayBuffer(), true);
  return study((await pack(buffer, { stereo: false })).mono, 22050);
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
    while (line.length) {
      // Not during a mix: both songs need the computer then.
      for (let k = 0; dj.mixing && k < 60; k++) await new Promise((r) => setTimeout(r, 500));
      await line.shift()();
    }
    unpacking = false;
  }
}

// Until the beat is found (a few seconds) a song can play already, with these placeholders.
const guess = (duration, hot = 0) => markRaw({ guess: true, duration, bpm: 120, first: 0, downbeat: 0, key: '', camelot: '', gain: 1, energy: 5, introEnd: hot, outroStart: duration, drop: null, wave: new Uint8Array(0), waveRate: 150 });
const known = (i) => ready(i) && !dj.decks[i].info.guess;

const tokens = [0, 0];
const passed = [new Set(), new Set()]; // the switch points a song has been through: each works once
/** It wasn't the song, it was the connection: then it is worth another try later. */
const offline = (e) => e instanceof TypeError || navigator.onLine === false || !canReachServer.value;
/** Puts a song on a deck. -> true once it can play (whole: once its beat is known too). */
export async function loadDeck(i, item, { whole = false } = {}) {
  const t = item && resolveTrack(item);
  if (!t || !(await startEngine())) return false;
  const token = ++tokens[i];
  const d = dj.decks[i];
  if (d.playing) stop(i);
  resetSound(i);
  lost(i);
  folds[i] = 1;
  tape[i] = false;
  marks[i] = null;
  engine.decks[i].unload();
  Object.assign(d, { ...blankDeck(i), keylock: d.keylock, gain: 1, track: t, status: 'loading', step: 'Loading' });
  try {
    if (t.duration > MOST) throw tooLong(t.duration);
    const file = await songFile(t, (p) => token === tokens[i] && (d.pct = p));
    if (token !== tokens[i]) return false;
    d.step = 'Finding the beat';
    d.pct = 0;
    const saved = await db.getMeta(`djCues:${t.id}`).catch(() => null);
    const points = await db.getMeta(`djPoints:${t.id}`).catch(() => null);
    const had = infos.get(t.id);
    const still = () => token === tokens[i];
    const packed = await inTurn(() => (still() ? openSong(file, !had, still) : Promise.resolve(null)), true);
    if (!packed || token !== tokens[i]) return false;
    d.duration = packed.left.length / engine.rate;
    d.info = had || guess(d.duration, whole ? 0 : packed.hot);
    if (saved) d.cues = saved;
    if (points) d.points = points;
    passed[i].clear();
    engine.decks[i].load(packed, { speed: d.rate, keylock: d.keylock, vocal: 0 });
    applySound(i);
    const settle = (info) => {
      d.info = info;
      d.duration = info.duration;
      setKnob(i, 'gain', info.gain);
      if (!saved && d.cues.every((c) => c == null)) d.cues = autoCues(info);
      if (!d.playing && live(i) < 0.01) {
        d.pos = startOf(i) ?? info.downbeat;
        engine.decks[i].seek(d.pos);
      }
      d.status = 'ready';
      if (dj.auto && !dj.mixing) planMix();
    };
    if (had) {
      settle(had);
      return true;
    }
    if (!whole) d.status = 'ready';
    const found = packed.info.then((info) => token === tokens[i] && (settle(markRaw(keepInfo(t.id, info))), true));
    if (whole) return await found;
    found.catch(() => {});
    return true;
  } catch (e) {
    if (token !== tokens[i]) return false;
    d.status = 'error';
    d.noNet = offline(e);
    d.step = (e.long ? tooLong(t.duration || MOST + 60).message : e.message) || "This song can't be loaded right now.";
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
  e.open();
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
/** ease: how gently (seconds), for the filter and the equalizer. */
export function setKnob(i, name, v, ease) {
  const d = dj.decks[i];
  d[name] = v;
  if (!engine) return;
  const e = engine.decks[i];
  if (name === 'gain') (easing[i] = null), e.trim(v);
  else if (name === 'fader' || name === 'vocal') e[name](v);
  else if (name === 'filter') e.filter(v, ease);
  else e.eq(name, v, ease);
}
const knob = setKnob;
export function setCross(x, quick = false) {
  dj.cross = Math.max(0, Math.min(1, x));
  engine?.crossfade(dj.cross, dj.mixing ? 'smooth' : dj.curve, quick);
}
export function setCurve(k) {
  dj.curve = k;
  if (!dj.mixing) setCross(dj.cross);
}
export function setMaster(v) {
  dj.master = v;
  engine?.master(v);
}
export function setPads(v) {
  dj.pads = v;
  engine?.pads(v);
}
/** Lifts or lowers a part of the sound: -1..1. It stays for every song. */
export function setBoost(i, values) {
  for (const k of dj.boostBoth ? [0, 1] : [i]) {
    Object.assign(dj.boost[k], values);
    engine?.decks[k].boost(dj.boost[k]);
  }
}
export function setBoostBoth(on, i = 0) {
  dj.boostBoth = on;
  if (on) setBoost(i, { ...dj.boost[i] });
}

// ---------- where each deck is heard ----------
/** Can this browser send a deck to a speaker of its own? */
export const canSplit = 'setSinkId' in HTMLMediaElement.prototype && Boolean(navigator.mediaDevices?.enumerateDevices);
/** The speakers and headphones there are: [{ id, name }]. ask: the browser only names them after you allow it. */
export async function findOutputs(ask = false) {
  if (!canSplit) return [];
  if (ask) {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop()); // only the names were needed
  }
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((x) => x.kind === 'audiooutput' && x.label && !['default', 'communications', ''].includes(x.deviceId)).map((x) => ({ id: x.deviceId, name: x.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '') }));
}
/** out: { kind: 'main' | 'left' | 'right' | 'device', id, name } */
export async function setOutput(i, out) {
  if (!(await startEngine())) return;
  try {
    await engine.decks[i].output(out.kind, out.id);
    dj.outs[i] = { ...out };
  } catch {
    await engine.decks[i].output('main');
    dj.outs[i] = { kind: 'main', name: '' };
    return toast(`${out.name || 'That speaker'} can't be used right now`);
  }
  // One side each: the other deck takes the other side.
  const o = 1 - i;
  const other = { left: 'right', right: 'left' }[out.kind];
  if (other && dj.outs[o].kind !== other && dj.outs[o].kind !== 'device') {
    await engine.decks[o].output(other);
    dj.outs[o] = { kind: other, name: '' };
  } else if (out.kind === 'main' && ['left', 'right'].includes(dj.outs[o].kind)) {
    await engine.decks[o].output('main');
    dj.outs[o] = { kind: 'main', name: '' };
  }
}
/** Both decks together again (the Auto DJ mixes them, so they must be heard in one place). */
function joinOutputs() {
  let was = false;
  for (const i of [0, 1]) {
    if (dj.outs[i].kind === 'main') continue;
    was = true;
    engine?.decks[i].output('main');
    dj.outs[i] = { kind: 'main', name: '' };
  }
  if (was) toast('Both decks play on the main output while the Auto DJ mixes');
}
navigator.mediaDevices?.addEventListener?.('devicechange', async () => {
  if (!dj.outs.some((x) => x.kind === 'device')) return;
  const ids = new Set((await findOutputs()).map((x) => x.id));
  dj.outs.forEach((x, i) => {
    if (x.kind !== 'device' || ids.has(x.id)) return;
    toast(`${x.name} is gone. Deck ${i ? 'B' : 'A'} plays on the main output`);
    setOutput(i, { kind: 'main', name: '' });
  });
});
const MINE = SLOTS - 1; // the Auto DJ's own effect
/** Puts an effect in one of the deck's places ('' takes it off). */
export function setSlot(i, n, type, amount = null) {
  const f = dj.decks[i].fxs[n];
  f.type = type || '';
  if (amount != null) f.amount = amount;
  // The Auto DJ's effects grow out of the song and melt back into it; yours answer at once.
  engine?.decks[i].effect(n, f.type, f.amount, realBeat(i), nextBeat(i), n === MINE && (dj.auto || dj.mixing) ? realBeat(i) * 0.3 : 0.02);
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
// ---------- what you hear besides the songs (shown in the bar with the waves) ----------
let playedKey = 0;
/** at: engine clock; it shows from then on, for secs. */
function show(name, { at = 0, secs = 1.2, deck = null } = {}) {
  const wait = Math.max(0, (at || 0) - engine.now()) * 1000;
  setTimeout(() => {
    const key = ++playedKey;
    dj.played = [...dj.played.filter((x) => x.name !== name || x.deck !== deck), { key, name, deck }].slice(-6);
    setTimeout(() => (dj.played = dj.played.filter((x) => x.key !== key)), Math.max(900, secs * 1000));
  }, wait);
}
const lost = (i) => (dj.played = dj.played.filter((x) => x.deck !== i));
/** A sound the Auto DJ or a pad plays. */
function hit(name, how = {}) {
  const long = engine.sample(name, how);
  show(SAMPLE_NAMES[name], { at: how.ends != null ? how.ends - long : how.at, secs: long || 1 });
  return long;
}
export async function sample(name, how) {
  if (await startEngine()) hit(name, how);
}
/** The beat machine's drums: they have their own sign in the bar. */
export const drum = (name, how) => engine?.sample(name, how);
export async function say(word) {
  if (!(await startEngine())) return;
  await engine.readyWord(word);
  engine.word(word);
  show(`“${WORDS[word]}”`, { secs: 1.6 });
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

// ---------- switch points ----------
// Places you choose where the song shifts by itself: into the next song, or on to another part. They are
// kept with the song, and work with and without the Auto DJ.
const savePoints = (d) => d.track && db.setMeta(`djPoints:${d.track.id}`, JSON.parse(JSON.stringify(d.points))).catch(() => {});
const onBar = (i, t) => {
  const d = dj.decks[i];
  const last = Math.max(0, d.duration - 2);
  return Math.max(0, Math.min(last, dj.quantize && known(i) ? snapBar(i, t) : t));
};
function changed(i) {
  savePoints(dj.decks[i]);
  if (dj.auto && i === dj.front && !dj.mixing) planMix();
}
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
/** -> its id */
export function addPoint(i, t, more = {}) {
  const d = dj.decks[i];
  if (!ready(i)) return null;
  const id = more.id || newId();
  d.points = [...d.points, { id, t: onBar(i, t), go: 'next', to: null, style: 'smart', ...more }].sort((a, b) => a.t - b.t);
  changed(i);
  return id;
}
/** what: t, to, go or style. */
export function setPoint(i, id, what) {
  const p = dj.decks[i].points.find((x) => x.id === id);
  if (!p) return;
  if (what.t != null) what.t = onBar(i, what.t);
  if (what.go === 'skip' && p.to == null) what.to ??= p.t + 32 * beatOf(i) < dj.decks[i].duration - 10 ? p.t + 32 * beatOf(i) : dj.decks[i].info.introEnd;
  if (what.to != null) what.to = onBar(i, what.to);
  Object.assign(p, what);
  passed[i].delete(id);
  changed(i);
}
export function dropPoint(i, id) {
  dj.decks[i].points = dj.decks[i].points.filter((x) => x.id !== id);
  changed(i);
}
export const barOf = (i) => 4 * beatOf(i);
/** Where you want this song to begin, or undefined. */
const startOf = (i) => dj.decks[i].points.find((p) => p.go === 'start')?.t;
/** Chooses where a song begins when it comes in. -> the point's id */
export function setStart(i, t) {
  const old = dj.decks[i].points.find((p) => p.go === 'start');
  const id = old ? (setPoint(i, old.id, { t }), old.id) : addPoint(i, t, { go: 'start' });
  toStart(i);
  return id;
}
/** A deck that waits stands ready at its start. */
export function toStart(i) {
  const t = startOf(i);
  if (t != null && !dj.decks[i].playing) seekDeck(i, t);
}
/** The point where this song goes over into the next one, from here on. */
const wayOut = (i) => (known(i) ? dj.decks[i].points.filter((p) => p.go === 'next' && !passed[i].has(p.id) && p.t > onward(i) - 1).sort((a, b) => a.t - b.t)[0] : null);
function watchPoints() {
  for (const i of [0, 1]) {
    const d = dj.decks[i];
    if (!d.playing || !d.points.length || !known(i) || dj.mixing?.from === i || d.roll) continue;
    const pos = onward(i);
    for (const p of d.points) {
      const left = (p.t - pos) / d.rate;
      if (p.go !== 'skip' || p.to == null || passed[i].has(p.id) || left < -0.3 || left > 0.3) continue;
      passed[i].add(p.id);
      if (d.loop) setLoop(i, null);
      // Exactly on the bar; when the page was busy and it's just past, as far into the new part as we are past the old.
      const at = Math.max(engine.now() + 0.02, engine.now() + left);
      engine.decks[i].leap(at, p.to + Math.max(0, 0.02 - left) * d.rate);
      show('Skip', { at, deck: i });
      if (dj.auto && i === dj.front) setTimeout(() => !dj.mixing && planMix(), (at - engine.now()) * 1000 + 120);
      break;
    }
  }
  if (dj.auto || dj.mixing) return;
  // Without the Auto DJ: only where you have asked for the next song.
  const i = [0, 1].find((k) => dj.decks[k].playing);
  if (i == null || dj.decks[1 - i].playing) return;
  const p = wayOut(i);
  if (!p) return;
  const o = 1 - i;
  const other = dj.decks[o];
  dj.front = i;
  if (['empty', 'error'].includes(other.status) && p.t - onward(i) < 90 && !(beat % 10)) prepareNext(true);
  if (onward(i) < p.t - 0.5 || !known(o)) return;
  passed[i].add(p.id);
  dj.coming = chooseMix(i, o, p.style, false);
  begin(true);
}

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
  show(SCRATCHES[kind], { secs: len, deck: i });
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
  if (cutOff()) {
    if (!pool.length || dj.line.length < 3) fillHere();
    return;
  }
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
      dj.line.push(...items.map((x) => resolveTrack(x)).filter((t) => !(t.duration > MOST)).map((t) => bring(t)));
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
  if (cutOff()) {
    const all = songsHere().sort(() => Math.random() - 0.5);
    if (!all.length) throw new Error("You're offline, and there are no songs on this device yet. Download some to mix them anywhere.");
    toast("You're offline: this set is made from the songs on this device");
    return all;
  }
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
    const mine = visit;
    const songs = await songsFor(set);
    if (mine !== visit) return; // you have left the page meanwhile
    if (!songs.length) return toastError(`No songs found for “${set.name}”`);
    const calm = ['chill', 'smooth'].includes(dj.feel);
    if (set.calm && !calm) dj.feel = 'smooth';
    else if (!set.calm && calm) dj.feel = 'club';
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
  if (!here) return;
  if (!dj.auto) return dj.decks[f].playing ? toast(`Ready on deck ${b ? 'B' : 'A'}`) : void takeOver(b);
  if (dj.mixing || dj.front !== f || !dj.decks[f].playing) return; // (it ran out: the next tick goes on by itself)
  if (known(f) && known(b)) begin(true);
  else goOn(f);
}

/** Starts a mix from a song, at once. */
export async function startMix(item, { set = null, songs = [], auto = true } = {}) {
  const t = resolveTrack(item);
  if (!t) return;
  here = true;
  leftAt = 0;
  if (!(await startEngine())) return toastError(dj.error);
  quietPlayer();
  Object.assign(dj, { auto, mixing: null, front: 0 });
  if (auto) joinOutputs();
  newLine(t, set, songs);
  choosing = false;
  ejectDeck(1);
  fill();
  setCross(0);
  if (await loadDeck(0, t)) {
    if (dj.seed !== t) return;
    // It may begin where it gets going: nobody waits for the intro.
    if (dj.auto || startOf(0) != null) engine.decks[0].seek((dj.decks[0].pos = startOf(0) ?? entryOf(dj.decks[0].info)));
    if (!here) return;
    await playDeck(0);
    began(0);
  } else if (dj.seed === t && dj.decks[0].status === 'error') toastError(dj.decks[0].step);
}
export function setAuto(on) {
  if (!on) {
    letGo();
    extra = null;
    dj.auto = false;
    if (dj.mixing) finish();
    dj.mixAt = null;
    dj.coming = null;
    dj.waiting = false;
    return;
  }
  const i = [0, 1].find((k) => dj.decks[k].playing) ?? [0, 1].find((k) => ready(k));
  dj.auto = true;
  joinOutputs();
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
    if (djSongs[t.id] || infos.has(t.id) || studied.has(t.id) || (cutOff() && !songHere(t))) continue;
    studied.add(t.id);
    try {
      if (t.duration > MOST) throw tooLong(t.duration);
      const file = await songFile(t);
      keepInfo(t.id, await inTurn(() => hearSong(file)));
    } catch (e) {
      if (offline(e)) return void studied.delete(t.id);
      x.bad = true;
    }
    if (!dj.auto) return;
  }
  studyOn();
}
// With time to spare it listens on, down the whole queue: the more songs it knows, the better it chooses. One at a
// time, never during a mix; songs on this device all of them, songs from outside only a few ahead.
let studying = false;
async function studyOn() {
  if (studying) return;
  studying = true;
  const saving = navigator.connection?.saveData || navigator.connection?.type === 'cellular';
  try {
    for (;;) {
      await new Promise((r) => setTimeout(r, SMALL ? 9000 : 4000));
      if (!dj.auto || !here || dj.away) return;
      const i = 1 - dj.front;
      if (dj.mixing || dj.decks[i].status === 'loading' || engine.now() < calmUntil) continue;
      const ahead = saving ? 0 : SMALL ? 12 : 24;
      const x = dj.line.find((y, n) => !djSongs[y.track.id] && !studied.has(y.track.id) && !y.bad && (songHere(y.track) || n < ahead) && !(cutOff() && !songHere(y.track)));
      if (!x) return;
      const t = x.track;
      studied.add(t.id);
      try {
        if (t.duration > MOST) throw tooLong(t.duration);
        const file = await songFile(t);
        keepInfo(t.id, await inTurn(() => hearSong(file)));
        if (!cutOff()) wantLyrics(t); // (the words count too)
        better();
      } catch (e) {
        if (offline(e)) return void studied.delete(t.id);
        x.bad = true;
      }
    }
  } finally {
    studying = false;
  }
}

let choosing = false;
let chosen = null; // the song the DJ has chosen itself, as long as it waits on its deck
let changes = 0; // how often it has changed its mind during this song
/** A song that fits much better has turned up, and there is time: it goes next, the other one waits a little. */
function better() {
  const f = dj.front;
  const i = 1 - f;
  const d = dj.decks[i];
  const front = dj.decks[f];
  if (!chosen || choosing || !dj.auto || dj.mixing || changes >= 2 || dj.mixAt == null || !d.track || songKey(d.track) !== songKey(chosen.track) || d.status !== 'ready' || d.playing || d.used) return;
  if ((dj.mixAt - onward(f)) / front.rate < (SMALL ? 60 : 45) || dj.line.some((x) => x.pinned) || d.points.length || !djSongs[d.track.id]) return;
  const now = costAfter(front, d.track);
  const top = possible().slice(0, FAR).reduce((m, x, n) => (djSongs[x.track.id] ? Math.min(m, costAfter(front, x.track) + n * 0.35) : m), Infinity);
  if (top + 3.5 > now) return;
  changes++;
  const old = chosen;
  heard.pop();
  heardIds.delete(catalogId(old.track));
  heardSongs.delete(songKey(old.track));
  dj.line = [...dj.line.slice(0, 3), old, ...dj.line.slice(3)];
  chosen = null;
  ejectDeck(i);
  prepareNext();
}
/** Chooses the next song and puts it on the free deck. */
async function prepareNext(asked = false) {
  if (choosing || performance.now() < retryAt) return;
  choosing = true;
  const run = fillRun;
  try {
    const front = dj.decks[dj.front];
    if (!dj.line.length) return void fill();
    const left = () => (front.duration - live(dj.front)) / front.rate;
    // With time to spare, hear the next few first. In a hurry, take the first one.
    // (Small devices do that after this one is ready: first of all the music must be able to go on.)
    if (!SMALL && !dj.line[0].pinned && left() > 70) await Promise.race([studyAhead(), new Promise((r) => setTimeout(r, Math.max(1000, Math.min(12, left() - 60) * 1000)))]);
    if (run !== fillRun || !(dj.auto || asked)) return;
    const bad = new Set(dj.line.filter((x) => x.bad).map((x) => x.key));
    if (bad.size) dj.line = dj.line.filter((x) => !bad.has(x.key));
    if (!dj.line.length) return;
    const can = possible();
    let pick = can[0];
    if (!pick.pinned) {
      let best = Infinity;
      // (the first few, and further down the ones it has listened to)
      can.slice(0, FAR).forEach((x, n) => {
        if (n >= LOOK && !djSongs[x.track.id]) return;
        const cost = costAfter(front, x.track) + n * (n < LOOK ? 0.5 : 0.35) + (x.slow ? 8 : 0);
        if (cost < best) [best, pick] = [cost, x];
      });
    }
    dj.line = dj.line.filter((x) => x.key !== pick.key);
    noteHeard(pick.track);
    const i = 1 - dj.front;
    chosen = pick.pinned ? null : pick;
    const load = loadDeck(i, pick.track, { whole: true });
    // One that hasn't sent anything for so long would hold up the music: another one first. (It is fetched meanwhile.)
    const stuck = () => dj.decks[i].track === pick.track && dj.decks[i].status === 'loading' && dj.decks[i].step === 'Loading' && !dj.decks[i].pct;
    if (!pick.pinned && !pick.slow && dj.line.length && (await Promise.race([load.then(() => false), new Promise((r) => setTimeout(() => r(stuck()), 30000))]))) {
      if (run !== fillRun) return;
      pick.slow = true;
      dj.line = [...dj.line.slice(0, 2), pick, ...dj.line.slice(2)];
      return ejectDeck(i);
    }
    const ok = await load;
    if (run !== fillRun) return;
    if (ok) failed = retryAt = 0;
    else if (dj.decks[i].track === pick.track) {
      // Another one in a moment, and with more patience each time: a bad connection must not use up the queue.
      if (dj.decks[i].noNet) dj.line = [pick, ...dj.line];
      retryAt = performance.now() + Math.min(12, 2 ** failed++ - 0.5) * 1000;
      ejectDeck(i);
    }
    fill();
    planMix();
    studyAhead(); // so the song after this one is chosen from more
  } finally {
    if (run === fillRun) choosing = false;
  }
}

// ---------- the Auto DJ plans the next mix ----------
let lastStyles = [];
let lastPads = []; // the last pad mixes: { play, groove, end }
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
  if (open(info.drop)) spots[info.drop] = dj.length === 'short' || vibe() === 'wild' ? 6 : 4;
  for (const x of info.exits || []) if (x.up > 0.12 && open(x.t)) spots[x.t] ??= 1.5 + x.up * 4;
  // (alone: it starts the night, so not from a quiet place)
  if (alone && Object.keys(spots).length > 1 && info.introEnd < 1) spots[info.introEnd] = 1;
  return Number(pickOne(spots));
}
// ---------- what the DJ knows about a song ----------
const choruses = new WeakMap(); // the lines of a song -> where its chorus begins, or null
/** The first line that is sung again later, together with the one after it: that is the chorus. */
function chorusOf(t) {
  const l = lyricsOf(t);
  if (!l.synced || l.lines.length < 8) return null;
  if (!choruses.has(l.lines)) {
    const say = (x) => x.text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, ' ').trim();
    const lines = l.lines.map((x) => ({ t: x.t, s: say(x) }));
    const pairs = new Map();
    lines.forEach((x, n) => {
      const s = `${x.s}|${lines[n + 1]?.s}`;
      if (x.s.length > 5 && lines[n + 1]?.s) pairs.set(s, [...(pairs.get(s) || []), x.t]);
    });
    let best = null;
    for (const at of pairs.values()) {
      const times = at.filter((t, n) => !n || t - at[n - 1] > 20); // (a line sung twice in a row is not a chorus yet)
      if (times.length > 1 && (!best || times.length > best.n || (times.length === best.n && times[0] < best.t))) best = { t: times[0], n: times.length };
    }
    choruses.set(l.lines, best?.t ?? null);
  }
  return choruses.get(l.lines);
}
/** Where the part begins that everybody knows (on a bar): from the words, or from what comes back in the sound. */
function hookOf(i) {
  const { track, info } = dj.decks[i];
  const open = (t) => t != null && t <= info.duration * 0.62 && info.duration - t >= 50;
  const words = chorusOf(track);
  if (open(words)) return Math.max(0, snapBar(i, words - 0.15, Math.round));
  if (open(info.hook?.t) && info.hook.score >= 0.05) return info.hook.t;
  return open(info.drop) ? info.drop : info.introEnd;
}
/** How much is sung in a stretch of a song, 0..1 (null: its words aren't known). */
function sungIn(i, from, until) {
  const l = lyricsOf(dj.decks[i].track);
  if (!l.synced || until <= from) return null;
  let s = 0;
  l.lines.forEach((x, n) => {
    if (x.text) s += Math.max(0, Math.min(until, l.lines[n + 1]?.t ?? Infinity, x.t + 5) - Math.max(from, x.t));
  });
  return Math.min(1, s / (until - from));
}
const SCALES = { A: [0, 2, 3, 5, 7, 8, 10], B: [0, 2, 4, 5, 7, 9, 11] };
/** The tune of a song's hook, as steps for the clearest note of the other song -> [{ at, long (beats), pitch }], or null. */
function tuneFor(f, b) {
  const { tune, camelot, hook } = dj.decks[b].info;
  const { stab } = dj.decks[f].info;
  if (!stab || stab.s < 0.45 || !tune || !hook || !camelot || tune.sure < 0.24 || tune.kinds < 2 || tune.list.length < 4) return null;
  // Every note in the key it is in, so it always fits; close to the note it is played with, so it still sounds like it.
  const n = parseInt(camelot, 10);
  const root = ((camelot.at(-1) === 'B' ? 0 : 9) + (n - 8) * 7 + 120) % 12;
  const scale = SCALES[camelot.at(-1)].map((x) => (x + root) % 12);
  return tune.list.map(({ at, long, note }) => {
    let to = note + dj.decks[b].pitch;
    for (const d of [0, -1, 1, -2, 2]) {
      if (!scale.includes((((note + d) % 12) + 12) % 12)) continue;
      to = note + d + dj.decks[b].pitch;
      break;
    }
    let pitch = to - stab.note;
    while (pitch > 6) pitch -= 12;
    while (pitch < -6) pitch += 12;
    return { at, long, pitch };
  });
}
let shows = 0; // mixes since the last showpiece
// A good night comes in waves: how much more (or less) energy the next song should have.
const WAVE = [0, 0.6, 1, 1, 0.6, -0.4, -1.6, -0.4];
const wanted = () => lv().rise * WAVE[heard.length % WAVE.length];
/** How well a song would follow the one that plays (less is better). */
function costAfter(front, t) {
  const now = front.info;
  const it = djSongs[t.id];
  const same = artistNames(t).some((a) => artistNames(front.track).includes(a)) ? 1.5 : 0;
  const match = it && now ? matchOf(now, it) : null;
  if (match == null) return 11 + same; // (nothing is known about it: only when nothing fits)
  // Words they share are one more way over.
  const words = sharedWords(front.track, t);
  return (1 - match) * 30 - Math.min(1.5, words * 0.3) + Math.abs(it.energy - now.energy - wanted()) * 0.45 + same;
}

// Words that are in every song say nothing.
const PLAIN = new Set('that this with your youre what when have just like dont know from they them then will want cant come been were here there where yeah wont aint gonna wanna gotta cause because into make take some would could should about over more than only ever every never still these those their very much been being does done didnt doesnt every each tell said says look need'.split(' '));
const wordsOf = (text) => [...new Set((text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').match(/\p{L}{4,}/gu) || []).filter((w) => !PLAIN.has(w)))];
/** How many words the choruses and verses of two songs share (0 when the words aren't known). */
const wordSets = new WeakMap();
function sharedWords(a, b) {
  const [x, y] = [a, b].map((t) => {
    const l = lyricsOf(t);
    if (!l.lines?.length) return null;
    if (!wordSets.has(l.lines)) wordSets.set(l.lines, new Set(l.lines.flatMap((q) => wordsOf(q.text || ''))));
    return wordSets.get(l.lines);
  });
  if (!x || !y) return 0;
  let n = 0;
  for (const k of x) if (y.has(k)) n++;
  return n;
}
const WORD_LONG = 32; // the same when both songs share one beat: a seamless mix, with the word in its middle
const WORD_BEATS = 8; // so long before the word the next song starts to come in
/** A line in this song and one in the next with the same word -> { word, out (the end of the line), in }, or null. */
function wordMatch(f, b) {
  const [x, y] = [f, b].map((i) => lyricsOf(dj.decks[i].track));
  if (!x.synced || !y.synced) return null;
  const from = dj.decks[f];
  const to = dj.decks[b];
  const lead = (WORD_LONG / 2 + 4) * beatOf(f);
  const beat = 60 / to.info.bpm;
  const loud = loudOf(from.info, from.info.introEnd, from.info.outroStart);
  const full = (t) => loud - loudOf(to.info, t, t + 32 * beat) < 3; // (not into a quiet verse: that would be a fall)
  const stay = { best: 60, short: 40, whole: 0 }[dj.length] * from.rate;
  const first = Math.max(onward(f) + lead, (from.from ?? 0) + stay, dj.length === 'whole' ? from.info.outroStart * 0.75 : 0);
  const last = Math.min(from.info.outroStart + 4, from.duration - (WORD_LONG / 2 + 5) * beatOf(f));
  const where = new Map(); // word -> its lines in the next song
  for (const l of y.lines) {
    if (l.t > to.duration * 0.5 || to.duration - l.t < 60) break;
    if (!full(l.t)) continue;
    wordsOf(l.text).forEach((w, n) => where.set(w, [...(where.get(w) || []), { t: l.t, first: n === 0 }]));
  }
  let best = null;
  x.lines.forEach((l, k) => {
    const out = Math.min(x.lines[k + 1]?.t ?? Infinity, l.t + 7);
    if (out < first || out > last) return;
    const mine = wordsOf(l.text);
    const shared = mine.filter((w) => where.has(w));
    for (const w of shared) {
      for (const into of where.get(w)) {
        const both = shared.filter((v) => where.get(v).some((z) => z.t === into.t)).length;
        const score = Math.min(w.length, 9) / 9 + both + (mine.at(-1) === w ? 0.6 : 0) + (into.first ? 0.5 : 0) - (out - first) / 120;
        if (!best || score > best.score) best = { word: w, out, in: into.t, score };
      }
    }
  });
  return best;
}
const asked = new Set();
/** Gets the words of both songs; when they turn out to share some, the mix is planned again. */
async function askWords(f, b) {
  const [x, y] = [dj.decks[f].track, dj.decks[b].track];
  const pair = `${x.id}|${y.id}`;
  if (asked.has(pair) || !['smart', 'words'].includes(dj.style)) return;
  asked.add(pair);
  await Promise.all([wantLyrics(x), wantLyrics(y)]);
  for (let k = 0; k < 40 && [x, y].some((t) => lyricsOf(t).state === 'loading'); k++) await new Promise((r) => setTimeout(r, 400));
  const same = dj.decks[f].track === x && dj.decks[b].track === y && dj.front === f;
  if (same && dj.auto && !dj.mixing && dj.coming && dj.mixAt - onward(f) > 15 && wordMatch(f, b)) planMix();
}
/** How these two songs go together best -> { style, beats, word, match }. byWords: may it go by the words? */
function chooseMix(f, b, want = dj.style, byWords = true) {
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
        glass: 5,
        layer: 4.5,
        bed: intro < 32 ? 5 : 2.5, // (a short intro is made longer with a cue loop)
        cuein: 3,
        blend: keys <= 1.5 ? 3 : 0.3, // two melodies at once: only when they agree
        bass: keys <= 2.5 ? 3 : 1,
        turns: outro > -1 && keys <= 2.5 ? 3 : 1.2,
        filter: 2 + (keys > 2 ? 1.5 : 0),
        drop: drop >= 16 && more >= -1 ? 3 : 0,
        loop: outro < 16 || more > 0 ? 0.8 : 0.4,
        roll: hard >= 6 ? 0.6 : 0,
        echo: keys > 2.5 ? 2 : 0.6,
        wash: more < 0 ? 2 : 0.5,
        cue: hard >= 5 ? 1.8 : 0.5,
        scratch: hard >= 6 ? 1.6 : 0.3,
        cut: hard >= 7 && intro < 4 ? 1 : 0.1,
        eq: keys <= 3 ? 2.2 : 0.8,
        mashup: keys <= 1.5 ? 1.8 : 0,
        slide: keys <= 1.5 ? 1 : 0.2,
        ride: keys <= 1.5 ? 1.8 : 0.3,
        steps: keys <= 3 ? 1.5 : 0.6,
        jet: 1.4,
        tease: 1.6,
        chop: hard >= 5 ? 1.8 : 0.4,
        transform: hard >= 6 ? 1.5 : 0.2,
        juggle: hard >= 5 ? 1.5 : 0.2,
        bumps: hard >= 5 ? 1.5 : 0.3,
        double: drop >= 16 && hard >= 6 && keys <= 3 && liftOf(f) != null ? 3.5 : 0,
        slam: hard >= 6 ? 0.8 : 0,
        rise: hard >= 5 && more >= 0 ? 1 : 0.3,
        snap: 0.2,
      } // (the brake and the spin back stop the music for a moment: only when you choose them)
    : { haze: 5, echo: 0.4, wash: 0.8, rise: hard >= 5 ? 0.3 : 0 };
  // Showpieces: the ones these two songs have what it takes for (how often: see below).
  const far = Math.abs(Math.log2(bpmOf(from) / to.info.bpm)); // 0.5: half as fast again
  const firm = Math.min(from.info.steady ?? 1, to.info.steady ?? 1) >= 0.5;
  const known_ = (to.info.hook?.score ?? 0) >= 0.05 || chorusOf(to.track) != null;
  const tune = clear ? tuneFor(f, b) : null;
  if (clear) {
    w.hook = (known_ ? 3 : 1.2) * (keys <= 1.5 ? 1.5 : keys <= 3 ? 0.8 : 0.3);
    w.tone = tune ? 2.6 : 0;
    w.climb = hard >= 5 ? 1.6 : 0.8;
    w.fake = hard >= 5 && vibe() !== 'smooth' ? 1.5 : 0;
    w.cutup = hard >= 5 && vibe() !== 'smooth' ? (known_ ? 1.6 : 0.9) : 0;
  } else if (firm && !canMatch && far <= BRIDGE) w.bridge = 14;
  const drummable = [from, to].every((d) => d.info.kit?.k != null && d.info.kit.s != null);
  // (as often as all the other showpieces together)
  if (drummable && clear) w.pads = Math.max(3, SHOW.reduce((s, k) => s + (w[k] || 0), 0));
  // Two voices at once is what makes a mix sound wrong: then rather a move where one of them steps aside.
  const both = canMatch ? Math.min(sungIn(f, dj.mixAt ?? from.info.outroStart - 16, (dj.mixAt ?? from.info.outroStart - 16) + 16) ?? 0.4, sungIn(b, hookOf(b) - 12, hookOf(b)) ?? 0.4) : 0;
  for (const k of ['blend', 'slide', 'ride', 'steps', 'bass', 'eq']) if (w[k]) w[k] *= 1.25 - both;
  const feel = {
    // (whatever chops the music up or lands hard is for the wild nights, and rare even there: a mix should not be noticed)
    smooth: { climb: 0, tone: 0.2, turns: 0, drop: 0, loop: 0, roll: 0, cut: 0, snap: 0, echo: 0, wash: 0, cue: 0, scratch: 0, chop: 0, transform: 0, juggle: 0, bumps: 0, tease: 0, slam: 0, double: 0, rise: 0, jet: 0, steps: 0.4, slide: 1.5 },
    club: { climb: 0.6, tone: 0.5, turns: 0.4, drop: 0.3, loop: 0, roll: 0, cut: 0, snap: 0, echo: 0.1, wash: 0, cue: 0.2, scratch: 0.1, chop: 0.1, transform: 0.1, juggle: 0.1, bumps: 0.1, tease: 0.3, slam: 0, double: 0.6, rise: 0, jet: 0 },
    wild: { turns: 1, drop: 0.8, loop: 0.3, roll: 0.3, cut: 0, snap: 0, echo: 0.2, wash: 0.1, jet: 0.15, cue: 0.8, scratch: 0.8, chop: 0.8, transform: 0.8, juggle: 0.8, bumps: 0.6, slam: 0.2, double: 1.4, rise: 0.4 },
  }[vibe()];
  const mine = startOf(b) != null; // it begins where you said, not at its big moment or at a word
  if (mine) w.drop = w.double = 0;
  const match = byWords && !mine ? wordMatch(f, b) : null;
  if (match) w.words = 1.5 + match.score;
  if (want === 'words' && !match) want = 'smart'; // these two share no words
  for (const k of Object.keys(w)) w[k] *= (feel[k] ?? 1) * (k === 'pads' ? 1 : lastStyles.at(-1) === k ? 0.02 : lastStyles.includes(k) ? 0.25 : 1);
  // Hardly ever in a chill night, about every second mix in a club, nearly all when it is extreme: the longer ago the
  // last one was, the sooner the next.
  const share = lv().share[Math.min(2, shows)];
  const sum = (own) => Object.keys(w).reduce((s, k) => s + (SHOW.includes(k) === own ? w[k] : 0), 0);
  const by = sum(true) && sum(false) ? ((share / (1 - share)) * sum(false)) / sum(true) : 1;
  for (const k of SHOW) if (w[k]) w[k] *= by;
  if (!STYLES[want]) want = 'smart';
  if (want === 'tone' && !tune) want = canMatch ? 'hook' : 'tempo'; // no clear tune in it: the next best thing
  if (want === 'tempo' && (!firm || far > 0.42)) want = 'climb';
  if (want === 'bridge' && (canMatch || !firm || far > BRIDGE)) want = canMatch ? 'glass' : 'haze'; // (nothing to bridge, or too far)
  let style = want === 'smart' ? pickOne(w) || (clear ? 'glass' : 'haze') : want;
  if (style === 'pads' && !drummable) style = canMatch ? 'cutup' : 'haze'; // (nothing in them to drum with)
  const pad = style === 'pads' ? choosePads({ want: want === 'pads' ? dj.pad : {}, rank: lv().rank, bpm: bpmOf(from), together: clear, soft: clear, keys, note: (from.info.stab?.s ?? 0) >= 0.4 && (to.info.stab?.s ?? 0) >= 0.4, recent: lastPads }) : null;
  // Asked for by hand, but these two can't be heard together.
  if (want !== 'smart' && MATCHED.includes(style) && style !== 'bridge' && !canMatch) style = firm && far <= BRIDGE ? 'bridge' : 'haze';
  if (style === 'double' && drop < 16) style = 'drop';
  if (style === 'drop' && drop < 8) style = canMatch ? 'filter' : 'haze';
  // How long: as long as the outro and the intro leave room for.
  const room = Math.min(outro > 8 ? outro : 64, Math.max(16, intro || 32));
  // The seamless ones take the time the level asks for, in whole phrases (a short intro is filled with a cue loop).
  const long = (lv().mix * bpmOf(from)) / 60;
  const phrases = [16, 32, 48, 64, 96].reduce((x, y) => (Math.abs(y - long) < Math.abs(x - long) ? y : x));
  const auto = { ...Object.fromEntries(SMOOTH.map((k) => [k, phrases])), haze: long >= 40 ? 48 : 32, turns: 32, drop: drop >= 32 && vibe() !== 'wild' ? 32 : 16, loop: 16, jet: 16 }[style] ?? (vibe() !== 'wild' ? 32 : 16);
  let beats = { pads: dj.bars !== 4 ? 32 : 16, hook: dj.bars !== 4 ? 32 : 16, tone: 16, climb: 16, tempo: 16, fake: 24, cutup: 16, chop: 32, transform: 32, juggle: 32, tease: 32, bumps: 32, double: 32, slam: 8, rise: 16, snap: 2, roll: 8, echo: 16, wash: 16, brake: 4, spin: 4, cut: 1, cue: 8, scratch: 8, words: clear ? WORD_LONG : WORD_BEATS }[style] ?? (dj.bars ? dj.bars * 4 : auto);
  if (style === 'turns') beats = Math.max(16, Math.min(32, beats));
  if (style === 'drop') beats = Math.max(4, Math.min(beats, Math.floor(drop / 4) * 4));
  // A shout now and then, one that suits the night.
  const words = dj.voice ? wordsFor(dj.set).filter((k) => !saidLately.includes(k)) : [];
  const word = style !== 'words' && !SMOOTH.includes(style) && words.length && Math.random() < lv().word ? words[Math.floor(Math.random() * words.length)] : null;
  if (word) engine.readyWord(word);
  const fit = matchOf({ ...from.info, bpm: bpmOf(from), camelot: keyOf(from) }, to.info);
  return { style, beats, word, pad, fit, match: style === 'words' ? match : null };
}
const saidLately = [];

/** How long a song plays at least (seconds), before it may leave. */
const staysFor = () => (dj.length === 'short' ? 50 : 85) * Math.max(dj.length === 'short' ? 0.7 : 0, lv().stay);

/** The next big moment of this song that a double drop could land on. */
function liftOf(i) {
  const d = dj.decks[i];
  if (dj.length === 'whole' || !d.info?.exits) return null;
  const here = onward(i);
  const half = 16 * beatOf(i);
  const first = Math.max((d.from ?? here) + staysFor() * d.rate, here + half / 4) + half;
  const ups = d.info.exits.filter((x) => x.up > 0.12 && x.t >= first && x.t < d.duration - half - 2).map((x) => x.t);
  return ups.length ? Math.min(...ups) : null;
}
/** Decides where in the playing song the next one comes in. */
function planMix() {
  const i = dj.front;
  const d = dj.decks[i];
  const o = dj.decks[1 - i];
  if (!dj.auto) return (dj.mixAt = dj.coming = null);
  const out = wayOut(i); // you have said where
  dj.coming = known(i) && known(1 - i) && !o.playing && !o.used ? chooseMix(i, 1 - i, out && out.style !== 'smart' ? out.style : dj.style, !out) : null;
  if (dj.coming && !out) askWords(i, 1 - i);
  if (!d.info) return (dj.mixAt = null);
  if (out) return void (dj.mixAt = Math.min(out.t, Math.max(0, d.duration - 2)));
  // By the words: it leaves on the bar after the line.
  if (dj.coming?.match) return void (dj.mixAt = snapBar(i, dj.coming.match.out - 0.15, Math.ceil) - (dj.coming.beats === WORD_LONG ? WORD_LONG / 2 : WORD_BEATS) * beatOf(i));
  const lift = dj.coming?.style === 'double' ? liftOf(i) : null;
  if (lift != null) return void (dj.mixAt = snapBar(i, lift) - 16 * beatOf(i));
  const fade = (dj.coming?.beats ?? (dj.bars || 8) * 4) * beatOf(i);
  const here = engine ? onward(i) : 0;
  const soon = here + 4 * beatOf(i);
  // (taking turns: the song must still have something to say when it comes back)
  const last = Math.min(d.info.outroStart - (dj.coming?.style === 'turns' ? fade * 0.75 : 0), d.duration - fade - 1);
  let at = last;
  if (SMOOTH.includes(dj.coming?.style)) {
    // The next song has taken over exactly where a new part of this one would begin, and until then this one is still
    // in full swing: so nothing ever sinks in between.
    const half = fade * 0.5;
    const way = dj.coming.style === 'bridge' ? 16 * beatOf(i) : 0;
    const end = Math.min(d.info.outroStart, d.duration - half - 1);
    const first = dj.length === 'whole' ? Infinity : Math.max((d.from ?? here) + staysFor() * d.rate, soon) + half + way;
    let door = Math.max(end, soon + half + way);
    let best = -Infinity;
    const usual = loudOf(d.info, d.info.introEnd, d.info.outroStart);
    for (const x of d.info.exits || []) {
      if (x.t < first || x.t > end + 0.1) continue;
      const sung = sungIn(i, x.t - 0.6, x.t + half * 0.6);
      const sinks = Math.max(0, usual - loudOf(d.info, x.t - half, x.t) - 1); // decibels
      const v = 0.5 * x.score - (x.t - first) / (dj.length === 'short' ? 60 : 160) - sinks * 0.12 - (sung ?? 0.4) * 0.35;
      if (v > best) [best, door] = [v, x.t];
    }
    dj.mixAt = Math.max(0, snapBar(i, door) - half - way);
    if (dj.mixAt < soon) dj.mixAt = Math.min(snapBar(i, soon, Math.ceil), Math.max(0, d.duration - 2));
    return;
  }
  if (dj.length !== 'whole' && d.info.exits) {
    // A new part of the song is a good door out; the best one is where the sound steps back. It must have
    // played for a while first, and the longer it plays the more ready we are to go.
    const stay = staysFor() * d.rate;
    const first = Math.max((d.from ?? here) + stay, soon);
    let best = -Infinity;
    for (const x of d.info.exits) {
      if (x.t < first || x.t > last) continue;
      // (and it lets the singer finish)
      const sung = sungIn(i, x.t - 0.6, x.t + 1.2);
      const v = x.score - (x.t - first) / (dj.length === 'short' ? 60 : 200) + (sung == null ? 0 : 0.12 * (0.5 - sung));
      if (v > best) [best, at] = [v, x.t];
    }
  }
  dj.mixAt = Math.min(snapBar(i, Math.max(at, soon), Math.ceil), Math.max(0, d.duration - 2));
}
watch(() => [dj.bars, dj.length, dj.style, dj.feel, dj.voice, ...Object.values(dj.pad)], () => dj.auto && !dj.mixing && planMix());

// ---------- the Auto DJ works the desk ----------
// Nothing here ever breaks the song off: loops, cues and scratches are for the mixes (mixOn).
// A song is left alone while it sings. Only where a new part of it begins is there something to do: a build
// before it gets bigger, an echo before it falls back. Each move ends exactly there. Touch a knob yourself
// and it's yours.
// name, beats, on(deck, how far 0..1, beats left), where it belongs (up: before a bigger part, down: before a
// quieter one, flat: nothing much changes), what it needs: wild (only there), hard (loud songs), beat (a steady
// beat), sound (sounds switched on).
const MOVES = {
  build: ['Filter build', 8, (i, p) => turnTo(i, 'filter', 0.66 * swell(p)), 'up', ''],
  lift: ['Less bass', 4, (i, p) => turnTo(i, 'low', -0.55 * part(p, 0, 0.6)), 'up flat', ''],
  riser: ['Riser', 8, (i, p) => (soundOnce(i, 'rise', 0.4), turnTo(i, 'filter', 0.5 * swell(p))), 'up', 'hard sound'],
  snare: ['Snare roll', 4, (i, p) => (soundOnce(i, 'roll', 0.32), turnTo(i, 'low', -0.55 * part(p, 0, 0.6))), 'up', 'beat hard sound'],
  echo: ['Echo', 2, (i, p) => useFx(i, 'echo', 0.55 * part(p, -0.3, 0.6)), 'down flat', ''],
  dub: ['Dub echo', 2, (i, p) => useFx(i, 'dub', 0.6 * part(p, -0.3, 0.6)), 'down', ''],
  room: ['Reverb throw', 2, (i, p) => useFx(i, 'reverb', 0.55 * part(p, -0.3, 0.6)), 'down flat', ''],
  hall: ['Big hall', 4, (i, p) => useFx(i, 'hall', 0.6 * part(p, -0.1, 1)), 'down', ''],
  dive: ['Filter dive', 8, (i, p) => turnTo(i, 'filter', -0.55 * Math.sin(p * Math.PI)), 'flat', ''],
  shimmer: ['Shimmer', 8, (i, p) => useFx(i, 'shimmer', 0.5 * Math.sin(p * Math.PI)), 'flat', 'wild'],
  around: ['Around you', 16, (i, p) => useFx(i, 'spin', 0.7 * Math.sin(p * Math.PI)), 'flat', 'wild'],
  pump: ['Pump', 16, (i, p) => useFx(i, 'pump', 0.6 * Math.sin(p * Math.PI)), 'flat', 'beat wild'],
  swirl: ['Flanger', 8, (i, p) => useFx(i, 'flanger', 0.55 * Math.sin(p * Math.PI)), '', ''],
  phase: ['Phaser', 8, (i, p) => useFx(i, 'phaser', 0.55 * Math.sin(p * Math.PI)), '', ''],
  air: ['High sweep', 4, (i, p) => useFx(i, 'highsweep', 0.45 * Math.sin(p * Math.PI)), '', ''],
  gate: ['Gate', 4, (i, p) => useFx(i, 'gatefast', 0.45 * Math.sin(p * Math.PI)), '', ''],
};
// Around every mix: the old song says goodbye in the last beats before it, and the new one gets a little
// something in its first bars. [how often (see LEVELS), before, after]
const AROUND = {
  smooth: [0.35, ['echo', 'room'], ['room']],
  club: [0.9, ['echo', 'dub', 'room', 'swirl', 'phase', 'dive', 'air'], ['echo', 'swirl', 'phase', 'air', 'room']],
  wild: [1, ['build', 'dub', 'swirl', 'phase', 'gate', 'air', 'lift'], ['echo', 'swirl', 'phase', 'gate', 'air', 'around']],
};
let extra = null; // the one that is due: { deck, kind, end }
let ledTo = ''; // the mix that had its goodbye
function around(i, end, after) {
  if (!after && SMOOTH.includes(dj.coming?.style)) return void (extra = null); // (nobody should hear it coming)
  const [, before, later] = AROUND[vibe()];
  const chance = lv().around;
  extra = null;
  if (Math.random() > chance) return;
  let list = (after ? later : before).filter((k) => !lastKinds.includes(k));
  if (!after && ['echo', 'wash', 'words'].includes(dj.coming?.style)) list = list.filter((k) => !['echo', 'dub', 'room'].includes(k)); // it says that itself
  if (!list.length) return;
  const kind = list[Math.floor(Math.random() * list.length)];
  // (after a mix: from the next bar on, as long as it takes)
  extra = { deck: i, kind, end: after ? Math.ceil((end + 1) / 4) * 4 + MOVES[kind][1] : end };
}
function startMove(i, kind, end) {
  const [name, beats] = MOVES[kind];
  lastKinds.push(kind);
  if (lastKinds.length > 4) lastKinds.shift();
  set = {};
  dj.move = { kind, name, deck: i, end, beats };
}
/** Grows slowly, and opens again in the last moment, so it all lands exactly on the new part. */
const swell = (p) => Math.min(1, p / 0.88) ** 2 * (1 - part(p, 0.88, 1));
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
/** The engine time of a beat of the song. */
const timeOf = (i, beat) => engine.now() + (beat - beatsAt(i, onward(i))) * realBeat(i);
let soundsMade = 0; // in this song
/** A sound that ends exactly when the move does. */
function soundOnce(i, name, gain) {
  if (set.said) return;
  set.said = true;
  soundsMade++;
  hit(name, { ends: timeOf(i, dj.move.end), gain });
}
function shout(word, at) {
  if (!word || !engine.word(word, { at })) return;
  show(`“${WORDS[word]}”`, { at, secs: 1.6 });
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
  for (const k of TOUCHED) if (k in mine && d[k] === mine[k]) setKnob(m.deck, k, 0, k === 'low' ? 0.03 : 0.12);
  if (mine.fx && d.fxs[MINE].type === mine.fx) setSlot(m.deck, MINE, '', 0.5);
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
  if (d.loop || d.fxs[MINE].type || TOUCHED.some((k) => d[k])) return;
  if (dj.coming && dj.mixAt != null) {
    const mix = Math.round(beatsAt(i, dj.mixAt));
    const key = `${d.track.id} ${mix}`;
    if (ledTo !== key && mix - b < 8.5 && mix - b > 2) {
      ledTo = key;
      around(i, mix, false);
    }
  }
  if (extra) {
    const go = extra.end - MOVES[extra.kind][1];
    if (extra.deck !== i || b > go + 0.6) extra = null;
    else if (b >= go) {
      startMove(i, extra.kind, extra.end);
      extra = null;
    }
    return;
  }
  if (vibe() === 'smooth') return;
  const wild = vibe() === 'wild';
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
  const beats = MOVES[plan.kind][1];
  if (b < end - beats || b > end - beats + 0.6) return;
  movedAt = next.t;
  startMove(i, plan.kind, end);
}
export function setFeel(feel) {
  dj.feel = feel;
  letGo();
  plan = null;
}

// ---------- the mix itself ----------
const CAN_MATCH = 0.13;
const BRIDGE = 0.36; // how far apart (log2) two tempos may be to meet in the middle
/** How loud a song is between two moments, in decibels, from its picture (own: with the song's gain in it). */
function loudOf(info, from, until) {
  const { wave, waveRate, gain } = info;
  if (!wave || !waveRate) return -12;
  const a = Math.max(0, Math.floor(from * waveRate));
  const z = Math.min(wave.length / 3, Math.max(a + 1, Math.ceil(until * waveRate)));
  let s = 0;
  let n = 0;
  for (let c = a; c < z; c++, n++) s += (wave[c * 3] / 330) ** 2 + (wave[c * 3 + 1] / 300) ** 2 + (wave[c * 3 + 2] / 420) ** 2;
  return 10 * Math.log10(s / Math.max(1, n) + 1e-5) + 20 * Math.log10(gain || 1);
}
/** The same per band, as power, for the level rider. */
function bandsOf(info, from, until) {
  const { wave, waveRate } = info;
  const out = [1e-5, 1e-5, 1e-5];
  if (!wave || !waveRate) return [0.1, 0.1, 0.05];
  const a = Math.max(0, Math.floor(from * waveRate));
  const z = Math.min(wave.length / 3, Math.max(a + 1, Math.ceil(until * waveRate)));
  for (let c = a; c < z; c++) for (let k = 0; k < 3; k++) out[k] += (wave[c * 3 + k] / [330, 300, 420][k]) ** 2 / (z - a);
  return out;
}
/**
 * The cue point for a seamless mix: a part that is as loud as what plays now, stays that loud, and has room before it
 * in which nobody sings yet.
 */
function cuePoint(b, loud, half) {
  const { info } = dj.decks[b];
  if (dj.length === 'whole') return info.introEnd;
  const beat = 60 / info.bpm;
  const open = (t) => t != null && t <= info.duration * 0.5 && info.duration - t >= 75;
  const all = new Set([info.introEnd, info.drop, info.hook?.t, chorusOf(dj.decks[b].track), ...(info.exits || []).map((x) => x.t)].filter(open).map((t) => Math.max(0, snapBar(b, t))));
  let best = null;
  for (const t of all.size ? all : [info.introEnd]) {
    const after = loudOf(info, t, t + 32 * beat);
    let least = Infinity;
    for (let k = 0; k < 8; k++) least = Math.min(least, loudOf(info, t + k * 4 * beat, t + (k + 1) * 4 * beat));
    const v = -Math.max(0, loud - after) / 2 - Math.max(0, after - least - 2) / 3 + (t >= half ? 0.6 : 0) - (sungIn(b, Math.max(0, t - half), t) ?? 0.3) * 0.8 + (t === info.hook?.t ? 0.3 : 0) - t / 150 + Math.random() * 0.3;
    if (!best || v > best.v) best = { t, v };
  }
  return best.t;
}
/** Four bars that can go round without anybody noticing: a clear beat, no voice, close to the cue point. */
function loopSpot(b, entry, beats) {
  const { info } = dj.decks[b];
  const len = beats * beatOf(b);
  let best = { t: entry, v: -Infinity };
  for (let k = -3; k <= 2; k++) {
    const t = entry + k * len;
    if (t < 0 || t + len > info.duration - 30) continue;
    const [low] = bandsOf(info, t, t + len);
    const v = 10 * Math.log10(low) / 3 - (sungIn(b, t, t + len) ?? 0.3) * 3 - Math.abs(k + 0.5) * 0.35;
    if (v > best.v) best = { t, v };
  }
  return best.t;
}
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
  let next = dj.coming || chooseMix(f, b, dj.style, false);
  // Somewhere else than planned (you couldn't wait): then the words don't fit.
  if (next.match && !(Math.abs(onward(f) - dj.mixAt) < 1.5)) next = chooseMix(f, b, dj.style, false);
  // (hardly anything of it is left: then a short one)
  if (SHOW.includes(next.style) && (from.duration - onward(f)) / beatOf(f) < next.beats + 5) next = { ...next, style: 'haze', beats: 8, pad: null };
  // (what is left of the song may be less than planned: then in fewer phrases)
  if (SMOOTH.includes(next.style)) {
    const rest = (from.duration - onward(f)) / beatOf(f) - 5 - (next.style === 'bridge' ? 16 : 0);
    if (rest < next.beats) next = { ...next, beats: Math.max(8, Math.floor(rest / 8) * 8) };
    if (next.beats < 16 && next.style !== 'haze') next = { ...next, style: Math.abs(tempoRatio(bpmOf(from), to.info.bpm) - 1) <= CAN_MATCH ? 'bass' : 'haze' };
  }
  const { style, beats, word, match, pad } = next;
  if (pad) lastPads = [...lastPads, pad].slice(-6);
  shows = SHOW.includes(style) ? 0 : shows + 1;
  lastStyles.push(style);
  if (lastStyles.length > 4) lastStyles.shift();
  letGo();
  if (from.roll) roll(f, 0);
  settling = null; // its tempo holds still now: the new song is matched to it
  lock(b);
  resetSound(b);
  const together = TOGETHER.includes(style) || (style === 'words' && Math.abs(tempoRatio(bpmOf(from), to.info.bpm) - 1) <= CAN_MATCH && Math.min(from.info.steady ?? 1, to.info.steady ?? 1) >= 0.5);
  const same = Math.abs(tempoRatio(bpmOf(from), to.info.bpm) - 1) <= CAN_MATCH;
  // A bridge: both go half of the way.
  const meet = style === 'bridge' ? from.rate / Math.sqrt(tempoRatio(bpmOf(from), to.info.bpm)) : from.rate;
  if (style === 'bridge') {
    matchRate(b); // (which beats belong together)
    setRate(b, Math.sqrt(tempoRatio(bpmOf(from), to.info.bpm)));
  } else if (style !== 'tempo' && same) setRate(b, matchRate(b));
  else {
    folds[0] = folds[1] = 1;
    setRate(b, 1);
  }
  to.sync = together;
  // Two keys that clash, but only just: the new song moves a half step.
  if ((together || ['hook', 'tone', 'cutup'].includes(style) || (pad && ENDS[pad.end].runs)) && keyDistance(keyOf(from), keyOf(to)) > 2) {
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
  const before = realBeat(f);
  const beatLen = style === 'bridge' ? beatOf(f) / meet : before;
  // (a tempo ride: how long these beats take while they get faster or slower)
  const goal = style === 'tempo' ? to.info.bpm / from.info.bpm : from.rate;
  const way = style === 'bridge' ? (16 * beatOf(f) * 2) / (from.rate + meet) : 0; // first the old one goes to the tempo in the middle
  if (way) engine.decks[f].ramp(T, T + way, meet);
  const len = way + Math.max(0.3, Math.min((beats * beatLen * 2 * from.rate) / (from.rate + goal), (from.duration - bar) / from.rate - 0.1));
  // When the new song starts, and from where: its full sound (or its big moment) arrives as the old one leaves.
  const { drop } = to.info;
  const mine = startOf(b); // you have said where
  // (a showpiece lands on the part everybody knows)
  const smooth = SMOOTH.includes(style) || (style === 'words' && together && beats === WORD_LONG);
  const half = (len - way) * 0.5;
  const loudNow = loudOf(from.info, bar - 32 * beatOf(f), bar) + 20 * Math.log10(from.gain / (from.info.gain || 1));
  let entry = mine ?? (smooth && match ? Math.max(0, snapBar(b, match.in - 0.1, Math.floor)) : smooth ? cuePoint(b, loudNow, half * to.rate) : SHOW.includes(style) ? hookOf(b) : entryOf(to.info, false));
  // It comes in exactly as loud as what plays now, and goes back to its own level later, too slowly to hear.
  const step = Math.max(-4, Math.min(4, loudNow - loudOf(to.info, entry, entry + 32 * beatOf(b))));
  const plain = to.gain;
  setKnob(b, 'gain', plain * 10 ** (step / 20));
  easing[b] = plain;
  // After its big moment the old song stays underneath for a while, on the same beat, instead of falling away.
  const soft = !smooth && AT_ONCE.includes(style) && !['cut', 'tempo'].includes(style) && same && Math.min(from.info.steady ?? 1, to.info.steady ?? 1) >= 0.5 && !(pad && (!ENDS[pad.end].runs || pad.end === 'melt'));
  const tail = soft ? Math.max(0, Math.min(16, Math.floor(((from.duration - bar) / from.rate - len) / beatLen) - 2)) : 0;
  // (a pad mix in which it already runs along: there must be something of it before that place)
  if (pad && ENDS[pad.end].runs) while (entry < 16.2 * beatLen * to.rate) entry += 4 * beatOf(b);
  let tb = T;
  // (what is before that place may be much quieter: then it already begins there underneath)
  if (pad && ENDS[pad.end].runs) {
    const over = 16 * beatOf(b);
    if (loudOf(to.info, entry, entry + over) - loudOf(to.info, entry - over, entry) > 2 && entry + over < to.info.duration * 0.6) entry += over;
  }
  let start = entry;
  let cells = null; // a cue loop: [[moment, place], ...], the last one runs on
  if (smooth) {
    tb = style === 'haze' ? T + len * 0.25 : T + way;
    const lead = Math.round((T + way + half - tb) / beatLen); // beats until it has taken over
    if (style === 'haze') start = Math.max(0, entry - (T + half - tb) * to.rate);
    else if (mine != null) start = mine;
    else {
      const have = Math.floor(entry / beatOf(b) / 4 + 0.01) * 4;
      const cell = [16, 8, 4].find((x) => lead % x === 0) || 4;
      let rounds = Math.max(style === 'bed' ? Math.min(2, lead / cell) : 0, Math.ceil((lead - have) / cell));
      rounds = Math.min(rounds, Math.floor(lead / cell));
      start = Math.max(0, entry - (lead - rounds * cell) * beatOf(b));
      const spot = rounds || style === 'cuein' ? loopSpot(b, entry, cell) : 0;
      if (style === 'cuein' && lead >= 16) {
        // Bar by bar, then every two beats, then it runs. Each piece rings until the next.
        const run = Math.min(lead - 8, have);
        const at = Math.max(8, lead - Math.floor(run / 4) * 4);
        cells = [];
        for (let x = 0; x < at; x += x < at / 2 ? 4 : 2) cells.push([x, spot]);
        start = Math.max(0, entry - (lead - at) * beatOf(b));
        cells.push([at, start]);
      } else if (rounds) cells = [...Array.from({ length: rounds }, (_, k) => [k * cell, spot]), [rounds * cell, start]];
    }
  } else if (mine != null && together) start = Math.max(0, mine);
  else if (style === 'drop' || style === 'double') start = Math.max(0, drop - len * (LANDS[style] ?? 1) * to.rate);
  else if (style === 'words') {
    // The line is sung right after it has taken over.
    const line = Math.max(0, snapBar(b, match.in - 0.1, Math.floor));
    start = together ? Math.max(0, line - len * to.rate) : line;
    tb = T + len - (line - start) / to.rate;
  } else if (together) {
    start = snapBar(b, entry - len * (LANDS[style] ?? 1) * to.rate);
    while (start < 0) start += 4 * beatOf(b);
  } else if (['roll', 'cue', 'scratch', 'slam', 'rise', ...SHOW].includes(style)) tb = T + len;
  else if (style === 'wash') tb = T + len / 2;
  else if (style === 'brake') tb = T + 2 * beatLen;
  else if (style === 'spin') tb = T + 1.5 * beatLen;
  if (together || smooth) setKnob(b, 'low', -1);
  if (style === 'filter') setKnob(b, 'filter', -0.5);
  if (style === 'bed') setKnob(b, 'filter', 0.2);
  if (style === 'turns' || style === 'juggle') setKnob(b, 'mid', -0.5);
  if (style === 'mashup') setKnob(b, 'vocal', 1);
  if (style === 'jet') setKnob(b, 'filter', -0.5);
  if (style === 'tease') setKnob(b, 'filter', 0.35);
  if (style === 'cue' || style === 'scratch') setKnob(b, 'low', -0.7);
  if (['hook', 'cutup', 'pads'].includes(style) || (style === 'tone' && !soft) || (soft && style === 'climb')) {
    setKnob(b, 'low', -1);
    setKnob(b, 'filter', pad ? (pad.end === 'open' ? 0.3 : 0.12) : style === 'cutup' ? 0.2 : 0.3);
  }
  quietPlayer();
  const deck = engine.decks[b];
  let up = 0; // beats the new song rises before it lands
  let sheet = null; // what is drummed
  if (pad) sheet = drumPads(pad, { f, b, T, tb, beatLen, start, back: tail ? bar + (tb - T) * from.rate : null });
  else if (cells) {
    deck.cross(0, 0.01);
    deck.taps(cells.map(([x, pos]) => ({ at: tb + x * beatLen, pos })), to.pitch);
    show(style === 'cuein' ? 'Cue points' : 'Cue loop', { at: tb, secs: cells.at(-1)[0] * beatLen, deck: b });
  }
  else if (style === 'cue') {
    // Its first beat, tapped in time with the old song; the last tap runs on.
    const taps = vibe() === 'wild' ? [4, 3, 2, 1.5, 1, 0.5, 0] : [4, 3, 2, 1, 0];
    deck.cues(taps.map((x) => tb - x * beatLen).filter((t) => t > now), start);
    show('Cue hits', { at: tb - taps[0] * beatLen, secs: taps[0] * beatLen, deck: b });
  } else if (SHOW.includes(style)) performance_(style, { f, b, T, tb, beatLen, start, goal, soft, back: tail ? bar + (tb - T) * from.rate : null });
  else {
    if (style === 'scratch') deck.seek(start);
    // (one that would land out of nothing rises for two bars first)
    up = soft && ['roll', 'slam', 'rise'].includes(style) ? Math.min(8, Math.floor(start / beatOf(b)), Math.round(len / beatLen)) : 0;
    deck.play({ at: tb - up * beatLen, pos: start - up * beatOf(b) });
    if (up) {
      setKnob(b, 'low', -1);
      deck.gates([[now, 0], ...Array.from({ length: up * 2 }, (_, k) => [tb - (up - k / 2) * beatLen, (0.8 * k) / (up * 2), 0.15]), [tb - 0.3 * beatLen, 1, 0.08]]);
      deck.cross(1, 0.01);
    }
    if (style === 'scratch') {
      const kinds = ['baby', 'chirp', 'flare', 'tear', 'transform'];
      const long = Math.min(2 * beatLen, len);
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      deck.scratch({ at: tb - long, kind, len: long + 0.1, beat: beatLen, back: false });
      show(SCRATCHES[kind], { at: tb - long, secs: long, deck: b });
    }
  }
  // The moment itself is timed on the audio clock, so a busy page can't make it late.
  if (AT_ONCE.includes(style) && !smooth) {
    const hit = style === 'cut' ? T : T + len;
    if (tail) {
      engine.decks[f].softAt(hit, false, beatLen);
      deck.softAt(hit, true, beatLen * 2);
      // (what is rolled or caught gets denser and denser, so it has to step back to stay as loud)
      const dense = ['roll', 'rise', 'slam', 'climb'].includes(style) || (['drop', 'loop'].includes(style) && vibe() === 'wild');
      if (dense) engine.decks[f].gates([[hit - 4 * beatLen, 0.75, 0.2], [hit - 2.5 * beatLen, 0.52, 0.15], [hit - 1.2 * beatLen, 0.4, 0.1]]);
      const down = Array.from({ length: tail * 2 - 1 }, (_, k) => [hit + (k / 2) * beatLen, (dense ? 0.6 : 0.78) * Math.cos(((k / 2) / (tail - 1)) * (Math.PI / 2)), 0.2]);
      engine.decks[f].gates([...(dense ? [] : [[hit - beatLen / 2, 0.85, 0.12]]), ...down, [hit + (tail - 0.6) * beatLen, 0, 0.1]]);
    } else {
      engine.decks[f].switchAt(hit, false);
      deck.switchAt(hit, true);
    }
  }
  const n = len / beatLen;
  const at = (beats) => T + Math.round(beats) * beatLen;
  let swap = null;
  if (SWAPS[style] || sheet?.swap) {
    swap = at(sheet ? sheet.swap : n * SWAPS[style]);
    engine.decks[f].bassAt(swap, false);
    deck.bassAt(swap, true);
  }
  const fades = sheet ? { f: sheet.f, b: sheet.b } : fadesOf(style, n, Boolean(tail));
  if (fades) {
    const timed = (list) => list.filter(([x]) => x >= 0).map(([x, v, glide]) => [T + x * beatLen, v, glide]);
    fades.f = timed(fades.f);
    engine.decks[f].gates(fades.f);
    if (fades.b) {
      fades.b = timed(fades.b);
      deck.gates([[now, 0], ...fades.b]);
      deck.cross(1, 0.01); // the gate does it from here
    }
  }
  // Taking turns: every change is on a beat, with a short soft crossfade; only one of them has the bass.
  let turns = null;
  if (style === 'turns' || style === 'juggle') {
    const spots = style === 'juggle' ? { smooth: [4, 8, 12], club: [2, 4, 6, 8, 9, 10, 11], wild: [2, 4, 5, 6, 7, 8, 9, 10, 10.5, 11, 11.5] }[vibe()].map((x) => x * 2) : { smooth: [8, 16, 24], club: [8, 16, 20, 24, 28], wild: [8, 12, 16, 20, 22, 24, 26, 27, 28] }[vibe()];
    const fine = style === 'juggle' ? 2 : 1;
    turns = spots.map((x, k) => ({ at: T + (Math.round(((x * n) / 32) * fine) / fine) * beatLen, on: k % 2 === 0 }));
    turns = turns.filter((x, k) => k === turns.length - 1 || turns[k + 1].at - x.at > beatLen * 0.45);
    if (turns.length % 2 === 0) turns.splice(-2, 1);
    turns.forEach((x, k) => (x.on = k % 2 === 0));
    // The one that waits stays just audible underneath, if their keys agree.
    const rest = keyDistance(keyOf(from), keyOf(to)) <= 1.5 ? 0.24 : 0.1;
    const glide = Math.min(0.12, beatLen / 4);
    for (const x of turns) {
      deck.turnAt(x.at, x.on, rest, glide);
      engine.decks[f].turnAt(x.at, !x.on, x === turns.at(-1) ? 0.45 : rest, glide);
    }
    deck.cross(rest, beatLen);
  }
  if (match) show(`“${match.word}”`, { at: T, secs: len + 3, deck: f });
  to.playing = true;
  to.from = smooth ? entry : start;
  const hard = Math.min(from.info.energy, to.info.energy);
  dj.mixing = {
    up, way, meet, smooth, tail: tail * beatLen, soft: Boolean(tail), loud: loudNow, ride: 0, // (see handOver)
    // both sing at the same time: the new voice waits until the old one has gone
    hush: smooth && !match && ((sungIn(f, bar, bar + half) ?? 0.4) > 0.25 && (sungIn(b, Math.max(0, entry - half), entry) ?? 0) > 0.25),
    rate: from.rate, goal, // (a tempo ride: from here to there)
    pad, hits: sheet?.hits || null,
    from: f, to: b, style, p: 0, at: T, tb, len, soon, beatLen, turns, fades, swap, land: T + len * (LANDS[style] ?? 1), done: {},
    // the colour of this mix: which effect the old song leaves in
    leave: hard >= 7 ? ['echo', 'pingpong'][Math.floor(Math.random() * 2)] : ['echo', 'dub', 'hall'][Math.floor(Math.random() * 3)],
    swirl: ['flanger', 'phaser', 'highsweep'][Math.floor(Math.random() * 3)],
  };
  dj.mixAt = null;
  extra = null;
  mixSounds(dj.mixing, word);
}
/**
 * A pad mix (lib/djMoves.js): the notes are given their pieces of the songs, and all of it goes to the audio clock.
 * -> the levels, where the bass changes hands, and the hits as they will be heard (for the pads on the page)
 */
function drumPads(pad, { f, b, T, tb, beatLen, start, back }) {
  const n = Math.round((tb - T) / beatLen);
  const [from, to] = [dj.decks[f], dj.decks[b]];
  // The notes around the clearest one of a song that belong to its key (five of them, so nothing ever clashes).
  const tuneOf = (d) => {
    const { stab, camelot } = d.info;
    if (!stab || !camelot) return [0];
    const major = camelot.at(-1) === 'B';
    const root = ((major ? 0 : 9) + (parseInt(camelot, 10) - 8) * 7 + 120) % 12;
    const five = (major ? [0, 2, 4, 7, 9] : [0, 3, 5, 7, 10]).map((x) => (x + root) % 12);
    const near = [0, 2, 3, 4, 5, 7, -2, -3, -5].filter((x) => five.includes((((stab.note + x) % 12) + 12) % 12));
    return near.length > 2 ? near : [0];
  };
  const sheet = writePads(pad, n, tuneOf(to));
  const pieces = (d, i) => {
    const { kit, stab } = d.info;
    const v = stab && stab.s >= 0.35 ? Math.max(0, stab.t - 0.004) : hookOf(i);
    return { k: kit.k, s: kit.s, h: kit.h ?? kit.s, v };
  };
  const taps = (list, d, i, end) => {
    const from_ = pieces(d, i);
    return list.filter((q) => T + q.x * beatLen < end - 0.01).map((q) => ({ at: T + q.x * beatLen, pos: from_[q.s], pitch: q.pitch, len: q.long * beatLen }));
  };
  // (back: where the old song itself would be by then; it goes on from there underneath)
  if (sheet.old) engine.decks[f].taps([...taps(sheet.old, from, f, tb), ...(back != null ? [{ at: tb, pos: back }] : [])], from.pitch);
  // The last tap is the song itself: from there on it plays.
  const go = T + sheet.run * beatLen;
  engine.decks[b].taps([...taps(sheet.fresh, to, b, go), { at: go, pos: Math.max(0, start - (tb - go) * to.rate) }], to.pitch);
  const hits = [...(sheet.old || []), ...sheet.fresh].map((q) => [T + q.x * beatLen, q.s]).sort((x, y) => x[0] - y[0]);
  show(PLAYS[pad.play].name, { at: T, secs: n * beatLen, deck: PLAYS[pad.play].which === 'old' ? f : b });
  return { ...sheet, hits };
}
/**
 * The showpieces: which pieces of which song are tapped, when and how high. Everything is counted from the beginning
 * of the mix (T) to the moment the new song lands (tb), and handed to the audio clock at once.
 */
function performance_(style, { f, b, T, tb, beatLen, start, goal, soft, back }) {
  const old = engine.decks[f];
  const deck = engine.decks[b];
  const n = Math.round((tb - T) / beatLen);
  const own = dj.decks[b].pitch;
  const bb = beatOf(b);
  const at = (x) => T + x * beatLen;
  if (style === 'tempo') {
    old.ramp(T, tb, goal);
    deck.play({ at: tb, pos: start });
  } else if (style === 'hook') {
    // The first bars of the hook, twice (so it is recognised), and then for real.
    deck.taps([{ at: T, pos: start }, { at: at(n / 2), pos: start, len: (n / 2 - (soft ? 0.02 : 1)) * beatLen }, { at: tb, pos: start }], own);
  } else if (style === 'fake') {
    deck.taps([{ at: at(n - 8), pos: start, len: 2 * beatLen }, { at: tb, pos: start }], own);
  } else if (style === 'climb') {
    // The beat that sounds at that moment, caught: whole beats, halves, quarters, each group higher.
    const from = engine.decks[f].under(engine.now()) + (at(n - 8) - engine.now()) * dj.decks[f].rate;
    const list = [];
    let x = back != null ? n - 7 : n - 8;
    for (const [step, times, pitch] of [[1, 2, 0], [0.5, 2, 1], [0.5, 2, 2], [0.25, 4, 4], [0.25, 4, 6], [0.125, 7, 8], [0.125, 1, 9]]) for (let k = 0; k < times; k++, x += step) list.push({ at: at(x), pos: from, pitch, len: step * beatLen * 0.94 });
    if (back != null) list.push({ at: tb, pos: back });
    old.taps(list, dj.decks[f].pitch);
    const up = back != null ? Math.min(8, Math.floor(start / bb)) : 0;
    deck.play({ at: at(n - up), pos: start - up * bb });
  } else if (style === 'tone') {
    const { stab } = dj.decks[f].info;
    const notes = tuneFor(f, b) || [];
    const list = [];
    for (const round of [0, 8]) for (const x of notes) if (round + x.at < n - 1) list.push({ at: at(round + x.at), pos: Math.max(0, stab.t - 0.004), pitch: x.pitch, len: Math.min(x.long, n - 1 - round - x.at) * beatLen * 0.92 });
    if (list.length) old.taps(back != null ? [...list, { at: tb, pos: back }] : list, dj.decks[f].pitch);
    // The second time the real one is there too, thin, so everybody hears what is coming.
    // (nothing but that note is left of the old one, so the beat is the new one's from the start)
    deck.taps([...(soft ? [{ at: at(0), pos: start, len: 7.98 * beatLen }] : []), { at: at(8), pos: start, len: (soft ? 7.98 : 7) * beatLen }, { at: tb, pos: start }], own);
  } else if (style === 'cutup') {
    // Half beats of its first bar, in another order (what is on the beat stays on the beat), then faster and faster.
    const ways = [[0, null, 0, 1, 2, null, 0, 3], [0, 1, 0, 1, 2, 3, null, 3], [0, null, 2, 3, 0, null, 2, 1], [0, 0, null, 1, 4, 5, 4, null]];
    const way = ways[Math.floor(Math.random() * ways.length)];
    const list = [];
    way.forEach((p, k) => p != null && k < 6 && list.push({ at: at(n - 16 + k), pos: start + p * bb * 0.5 * 2, len: beatLen * 0.45 }));
    way.forEach((p, k) => p != null && list.push({ at: at(n - 8 + k / 2), pos: start + p * bb * 0.5, len: beatLen * 0.47 }));
    way.slice(0, 4).forEach((p, k) => list.push({ at: at(n - 4 + k / 2), pos: start + (p ?? 0) * bb * 0.5, len: beatLen * 0.47 }));
    for (let k = 0; k < 4; k++) list.push({ at: at(n - 2 + k / 4), pos: start, pitch: k, len: beatLen * 0.22 });
    list.push({ at: tb, pos: start });
    deck.taps(list.filter((x) => x.at >= T), own);
  }
}
/**
 * What the faders do in a mix, in beats from its beginning (it is n beats long): [[beat, level, glide in seconds]]
 * for the old song (f) and the new one (b). One of the two is always clearly heard.
 */
function fadesOf(style, n, soft) {
  const wild = vibe() === 'wild';
  const f = [];
  const b = [];
  const land = n * (LANDS[style] ?? 1);
  const q = n / 4;
  const ramp = (list, from, until, a, z) => {
    for (let x = from; x <= until; x += 0.5) list.push([x, a + (z - a) * ((x - from) / (until - from || 1)), 0.1]);
  };
  const stab = (from, until, v, under) => {
    b.push([from, v], [until, 0]);
    f.push([from, under, 0.012], [until, 1, 0.012]);
  };
  const leave = () => {
    b.push([land, 1]);
    f.push([land, 0.5, 0.02], [land + 2, 0.24, 0.06], [n - 0.6, 0, 0.06]);
  };
  const o = land - 12; // (a shorter mix: only its end)
  if (style === 'chop') {
    for (const [x, long] of wild ? [[2, 1], [3.5, 0.5], [6, 1], [7.5, 0.5], [8.5, 0.5], [9.5, 0.5], [10, 0.5], [11, 0.5], [11.5, 0.25]] : [[3, 1], [7, 1], [9, 1], [10.5, 0.5], [11.5, 0.25]]) stab(o + x, o + x + long, 0.9, 0.45);
    leave();
  } else if (style === 'transform') {
    for (let x = 0; x < 11.5; ) {
      const step = x < 4 ? 1 : x < 8 || !wild ? 0.5 : 0.25;
      b.push([o + x, 0.45 + (0.45 * x) / 12], [o + x + step / 2, 0]);
      x += step;
    }
    f.push([o + 4, 0.85, 0.05], [o + 8, 0.7, 0.05]);
    leave();
  } else if (style === 'tease') {
    for (const [x, long] of wild ? [[2, 2], [6, 2], [9, 1], [10.5, 0.5]] : [[2, 2], [6, 2], [10, 1]]) stab(o + x, o + x + long, 0.85, 0.55);
    leave();
  } else if (style === 'bumps') {
    for (let x = 0; x < 12; x += 2) {
      const rest = 0.18 + (0.4 * x) / 12;
      b.push([o + x, rest, 0.03], [o + x + 1, 0.95, 0.008], [o + x + 1.5, rest, 0.03]);
    }
    f.push([o + 8, 0.8, 0.06]);
    leave();
  } else if (style === 'steps') {
    b.push([0, 0.3, 0.05], [q, 0.55, 0.05], [2 * q, 0.85, 0.05], [3 * q, 1, 0.05]);
    f.push([2 * q, 0.8, 0.05], [3 * q, 0.5, 0.05], [3.5 * q, 0.25, 0.05], [n - 0.6, 0, 0.06]);
  } else if (style === 'mashup') {
    ramp(b, 0, q, 0, 0.95);
    f.push([q, 0.9, 0.05]);
    ramp(f, 3 * q, n - 0.5, 0.9, 0);
  } else if (style === 'double') {
    ramp(b, 0, q, 0, 0.6);
    b.push([land, 0.95]);
    f.push([land, 0.85, 0.01]);
    ramp(f, n - q, n - 0.5, 0.85, 0);
  } else if (style === 'hook') {
    b.push([0, 0.34, 0.4], [n / 4, 0.55, 0.3], [n / 2, 0.9, 0.05], [n - 1, 0, 0.012], [n - 0.02, 1, 0.003]);
    ramp(f, n / 2, n - 2, 0.95, 0.3);
    f.push([n - 1, 0, 0.012]);
  } else if (style === 'fake') {
    b.push([n - 8, 1, 0.003], [n - 6, 0, 0.012], [n - 0.02, 1, 0.003]);
    f.push([n - 9, 0, 0.012], [n - 6, 1, 0.008], [n - 1, 0, 0.012]);
  } else if (style === 'climb') {
    b.push([n - 0.02, 1, 0.003]);
    f.push([n - 1, 0, 0.012]);
  } else if (style === 'tone') {
    b.push([8, 0.5, 0.15], [n - 4, 0.8, 0.1], [n - 1, 0, 0.012], [n - 0.02, 1, 0.003]);
    f.push([0, 1], [n - 4, 0.8, 0.1], [n - 1, 0, 0.012]);
  } else if (style === 'cutup') {
    b.push([0, 0.8, 0.005], [n - 8, 0.95, 0.02], [n - 1, 0, 0.012], [n - 0.02, 1, 0.003]);
    f.push([n - 8, 0.72, 0.05], [n - 4, 0.5, 0.05], [n - 1, 0, 0.012]);
  } else if (style === 'slam') {
    for (let x = 0; x < n; ) {
      const step = x < n / 2 ? 1 : wild && x >= n - 2 ? 0.25 : 0.5;
      f.push([x, 1], [x + step * (step === 1 ? 0.7 : 0.6), 0.22]);
      x += step;
    }
    return { f, b: null, channel: true };
  } else return null;
  if (soft && SHOW.includes(style)) {
    // No silence before it lands: the new one swells up to it, and what the old one does afterwards is timed in begin.
    const early = (list, most) => list.filter(([x, v]) => x < n - 1.01 && (v || x < n - 2) && x < most);
    const rise = [];
    for (let k = 0; k <= 6; k++) rise.push([n - 4 + k * 0.5, 0.7 + 0.05 * k, 0.15]);
    if (style === 'tone') return { f: [[0, 1]], b: [[-0, 0.88, 0.02], [n - 2, 1, 0.3]], channel: false };
    if (style === 'fake') return { f: [[n - 8, 0.4, 0.03], [n - 6, 1, 0.03]], b, channel: false };
    if (style === 'climb') for (let k = 0; k < 8; k++) b.push([n - 8 + k * 0.5, 0.1 + 0.07 * k, 0.15]);
    return { f: early(f, n - 3).map(([x, v, g]) => [x, v ? Math.max(0.72, v) : v, g]), b: [...early(b, n - 4), ...rise], channel: false };
  }
  return { f, b, channel: ['bumps', 'steps', 'mashup', 'double'].includes(style) };
}
/** The sounds and the shout of a mix, all timed to the moment the new song takes over. */
function mixSounds(m, word) {
  const land = m.turns ? m.turns.at(-1).at : m.style === 'words' ? m.at + m.len : TOGETHER.includes(m.style) ? m.land : m.tb;
  if (dj.sounds && !m.smooth) {
    // One sound that leads up to it, one that lands: no more. (Where it should not be noticed, only something that swells.)
    const g = lv().loud;
    if (m.soft) return void (Math.random() < 0.5 && hit('swell', { ends: land, gain: g * 0.45 }));
    const calm = vibe() === 'smooth';
    const play = {
      drop: () => (hit('rise', { ends: land, gain: g }), hit('boom', { at: land, gain: g })),
      roll: () => (hit('roll', { ends: land, gain: g * 0.8 }), hit('crash', { at: land, gain: g * 0.6 })),
      loop: () => hit('swell', { ends: land, gain: g }),
      turns: () => hit('swell', { ends: land, gain: g * 0.6 }),
      wash: () => !calm && Math.random() < 0.4 && hit('chimes', { at: m.at, gain: g * 0.5 }),
      brake: () => hit('crash', { at: land, gain: g * 0.6 }),
      spin: () => hit('boom', { at: land, gain: g * 0.7 }),
      cue: () => !calm && hit('crash', { at: land, gain: g * 0.6 }),
      double: () => (hit('rise', { ends: land, gain: g }), hit('boom', { at: land, gain: g })),
      rise: () => (hit('rise', { ends: land, gain: g }), hit('boom', { at: land, gain: g * 0.8 })),
      slam: () => hit('crash', { at: land, gain: g * 0.6 }),
      chop: () => !calm && Math.random() < 0.5 && hit('crash', { at: land, gain: g * 0.5 }),
      transform: () => hit('swell', { ends: land, gain: g * 0.6 }),
      jet: () => Math.random() < 0.5 && hit('swell', { ends: land, gain: g * 0.6 }),
      scratch: () => !calm && Math.random() < 0.5 && hit('boom', { at: land, gain: g * 0.6 }),
      hook: () => hit('boom', { at: land, gain: g * 0.8 }),
      climb: () => hit('boom', { at: land, gain: g * 0.8 }),
      fake: () => !calm && hit('crash', { at: land, gain: g * 0.6 }),
      tempo: () => hit('rise', { ends: land, gain: g * 0.7 }),
      // (its beat is the sound: only something to land on)
      pads: () => (ENDS[m.pad.end].runs ? !calm && Math.random() < 0.5 && hit('swell', { ends: land, gain: g * 0.6 }) : hit('boom', { at: land, gain: g * 0.8 })),
    }[m.style];
    play?.();
    if (Math.random() < lv().joy) hit(Math.random() < 0.5 ? 'horn' : 'crowd', { at: land + 0.02, gain: 0.32 });
  }
  if (word) shout(word, ['roll', 'drop', 'cue', 'double', 'rise', 'slam', 'tempo'].includes(m.style) ? land - 3 * m.beatLen : land + 4 * m.beatLen > m.at + m.len && m.style !== 'bass' ? land - 2 * m.beatLen : land + 2 * m.beatLen);
}

const ease = (p) => p * p * (3 - 2 * p);
const part = (p, a, b) => ease(Math.min(1, Math.max(0, (p - a) / (b - a)))); // 0 before a, 1 after b
function mixOn() {
  const m = dj.mixing;
  const now = engine.now();
  const p = Math.max(0, Math.min(1, (now - m.at) / m.len));
  m.p = m.tail ? Math.min(1, (now - m.at) / (m.len + m.tail)) : p;
  if (p >= 1) return now < m.at + m.len + m.tail ? trail(m, now) : finish(true);
  if (m.smooth) return handOver(m, now);
  const { from: f, to: b, done } = m;
  // (a soft landing: from two beats before it, the audio clock opens the new song)
  const cross = (x, quick) => !(m.soft && (m.up || (m.at + m.len - now) / m.beatLen < 2.3)) && setCross(b ? x : 1 - x, quick);
  const once = (name, fn) => p > 0 && !done[name] && ((done[name] = true), fn());
  const fancy = vibe() !== 'smooth';
  /** The old song's effect during the mix. */
  const colour = (type, amount) => {
    const s = dj.decks[f].fxs[MINE];
    if (s.type !== type) setSlot(f, MINE, type, amount);
    else if (Math.abs(s.amount - amount) > 0.01) setAmount(f, MINE, amount);
  };
  const left = (m.at + m.len - now) / m.beatLen; // beats
  const landed = now >= m.land - 0.03;
  /** A colour while both play, gone again when the bass changes hands; then the old song leaves in an echo. */
  const flow = (mid, amount = 0.42) => {
    if (fancy && p > 0.08 && p < mid) colour(m.swirl, amount * Math.sin((Math.PI * (p - 0.08)) / (mid - 0.08)));
    else if (p >= mid && p < 0.74) once('off', () => setSlot(f, MINE, ''));
    else if (p >= 0.74) colour(m.leave, (fancy ? 0.55 : 0.35) * part(p, 0.74, 0.94));
  };
  if (m.fades) {
    // The sound of these is timed on the audio clock (see begin); here only what you see of it follows.
    const level = (list, or) => list?.findLast((x) => x[0] <= now + 0.02)?.[1] ?? or;
    const vf = level(m.fades.f, 1);
    const vb = level(m.fades.b, 0);
    const near = (x, goal) => x + (goal - x) * 0.5;
    if (m.fades.channel) {
      dj.decks[f].fader = near(dj.decks[f].fader, vf);
      if (m.fades.b) {
        dj.decks[b].fader = near(dj.decks[b].fader, vb);
        dj.cross = near(dj.cross, 0.5);
      }
    } else {
      const x = vb / (vb + vf || 1);
      if (vb + vf) dj.cross = near(dj.cross, b ? x : 1 - x);
    }
  }
  if (m.swap) [dj.decks[f].low, dj.decks[b].low] = now >= m.swap ? [-1, 0] : [0, -1];

  if (SHOW.includes(m.style)) {
    // What the crowd hears of the old song: the bass goes, it gets thinner, and an echo hangs over the silent beat.
    const beatsLeft = left;
    const setKnob = m.soft ? (i, k, v, e) => knob(i, k, i !== f ? v : k === 'low' ? 0 : k === 'filter' ? v * 0.35 : v, e) : knob;
    if (m.hits) {
      while (m.hits.length > 1 && m.hits[1][0] <= now) m.hits.shift();
      const [when, s] = m.hits[0];
      dj.tapped = now >= when && now < when + 0.14 ? s : '';
    }
    // In the silent beat before it lands everything is opened, so it comes in whole.
    const quiet = m.pad ? ENDS[m.pad.end].quiet : 1;
    if (m.soft && beatsLeft < 3) once('open', () => setKnob(b, 'filter', 0, 0.3));
    else if (quiet && !m.soft && beatsLeft < quiet * 0.85) once('open', () => ['low', 'filter'].forEach((k) => setKnob(b, k, 0, 0.01)));
    if (m.pad) {
      const { which } = PLAYS[m.pad.play];
      const gentle = m.pad.end === 'melt';
      if (!m.swap) setKnob(f, 'low', -part(p, 0.5, 0.6)); // (one bass at a time)
      if (gentle) setKnob(b, 'filter', 0.12 * (1 - part(p, 0.5, 0.75)));
      else if (m.pad.end === 'open') setKnob(b, 'filter', 0.3 * (1 - part(-beatsLeft, -0.6, 0)));
      setKnob(f, 'filter', (gentle ? 0.4 : 0.5) * part(p, which === 'old' ? 0.7 : 0.5, 1));
      if (beatsLeft < 3) colour(gentle ? 'reverb' : 'echo', (gentle ? 0.4 : 0.5) * part(-beatsLeft, -3, -1));
      else if (fancy && m.pad.play === 'caught') colour('dub', 0.25);
    } else if (m.style === 'hook') {
      setKnob(f, 'low', -part(p, 0.4, 0.5));
      setKnob(f, 'filter', 0.55 * part(p, 0.5, 0.95));
      if (beatsLeft < 4) colour('echo', 0.6 * part(-beatsLeft, -4, -1.2));
      else if (fancy && p > 0.1 && p < 0.5) colour(m.swirl, 0.3 * Math.sin((Math.PI * (p - 0.1)) / 0.4));
      else if (p >= 0.5) once('off', () => setSlot(f, MINE, ''));
    } else if (m.style === 'tone') {
      setKnob(f, 'low', -0.8 * part(p, 0.3, 0.5));
      colour(beatsLeft < 3 ? 'echo' : 'reverb', beatsLeft < 3 ? 0.55 : 0.32);
    } else if (m.style === 'climb') {
      setKnob(f, 'low', -part(p, 0.44, 0.52));
      setKnob(f, 'filter', 0.5 * part(p, 0.5, 0.95));
      if (beatsLeft < 6) colour('echo', 0.5 * part(-beatsLeft, -6, -1));
    } else if (m.style === 'tempo') {
      dj.decks[f].rate = m.rate + (m.goal - m.rate) * p;
      setKnob(f, 'low', -part(p, 0.45, 0.6));
      setKnob(f, 'filter', 0.45 * part(p, 0.4, 0.95));
      if (beatsLeft < 5) colour('echo', 0.55 * part(-beatsLeft, -5, -0.5));
      else if (fancy && p > 0.12) colour(m.swirl, 0.35 * part(p, 0.12, 0.5));
    } else if (m.style === 'fake') {
      // It climbs, falls open for a moment, and climbs again.
      const up = beatsLeft > 8 ? 0.6 * part(p, 0.1, 0.62) : beatsLeft > 6 ? 0 : 0.6 * part(-beatsLeft, -5.5, -1);
      setKnob(f, 'filter', up);
      setKnob(f, 'low', beatsLeft > 8 ? -part(p, 0.35, 0.5) : beatsLeft > 6 ? 0 : -0.9 * part(-beatsLeft, -5, -3));
      if (beatsLeft < 3 || (beatsLeft < 10 && beatsLeft > 7)) colour('echo', 0.5);
    } else {
      setKnob(f, 'low', -0.85 * part(p, 0.5, 0.62));
      if (beatsLeft < 3) colour('echo', 0.5 * part(-beatsLeft, -3, -1));
    }
  } else if (m.style === 'mashup') {
    // Its voice stays on top of the new beat; then the new song sings itself.
    setKnob(f, 'filter', 0.42 * part(p, 0.2, 0.3));
    if (p > 0.3 && p < 0.7) colour(fancy ? 'chorus' : 'plate', 0.3 * part(p, 0.3, 0.45));
    else if (p >= 0.72) colour(m.leave, 0.55 * part(p, 0.72, 0.9));
    setKnob(b, 'vocal', 1 - part(p, 0.7, 0.8));
  } else if (m.style === 'snap') {
    cross(ease(p));
    if (p > 0.2) colour('echo', 0.45);
  } else if (m.style === 'steps') {
    setKnob(f, 'mid', -0.45 * part(p, 0.5, 0.75));
    setKnob(b, 'mid', -0.3 * (1 - part(p, 0.3, 0.5)));
    flow(0.5);
  } else if (m.style === 'chop' || m.style === 'transform' || m.style === 'tease' || m.style === 'bumps') {
    if (!landed) {
      if (fancy && m.style !== 'tease') colour(m.swirl, 0.32 * Math.sin(Math.PI * Math.min(1, p / 0.75)));
      if (m.style === 'tease') once('hint', () => setSlot(b, MINE, 'beatecho', 0.35)); // each taste rings on
    } else {
      once('here', () => {
        setSlot(b, MINE, '');
        setKnob(b, 'filter', 0, 0.02);
      });
      colour(m.leave, 0.55 * part(p, 0.74, 0.82));
      setKnob(f, 'filter', 0.45 * part(p, 0.76, 1));
    }
  } else if (m.style === 'double') {
    // Both climb, both open on the big moment.
    const up = landed ? 0 : 0.42 * part((m.land - now) / -m.beatLen, -6, -0.6);
    if (!landed || !done.open) {
      setKnob(f, 'filter', up, landed ? 0.008 : undefined);
      setKnob(b, 'filter', up, landed ? 0.008 : undefined);
    }
    if (landed) once('open', () => setSlot(f, MINE, ''));
    else if (p > 0.3) colour('reverb', 0.4 * part(p, 0.3, 0.48));
    if (p > 0.76) colour(m.leave, 0.5 * part(p, 0.76, 0.94));
  } else if (m.style === 'jet') {
    cross(0.5 * part(p, 0, 0.35) + 0.5 * part(p, 0.6, 1));
    setKnob(b, 'filter', -0.5 * (1 - part(p, 0.1, 0.5)));
    if (p > 0.02) colour('jet', 0.75 * part(p, 0, 0.7));
    setKnob(f, 'filter', 0.55 * part(p, 0.5, 1));
  } else if (m.style === 'slam') {
    cross(0);
    if (p > 0.25) colour('echo', 0.42 * part(p, 0.25, 0.7));
    setKnob(f, 'low', -0.7 * part(p, 0.5, 0.8));
    setKnob(f, 'filter', 0.35 * part(p, 0.5, 1));
  } else if (m.style === 'rise') {
    cross(0);
    if (!m.soft) setKnob(f, 'low', -part(p, 0.3, 0.55));
    setKnob(f, 'filter', (m.soft ? 0.25 : 0.62) * p * p);
    if (p > 0.1 && p < 0.55 && fancy) colour(m.swirl, 0.4 * part(p, 0.1, 0.5));
    else if (p >= 0.55) colour('reverb', 0.5 * part(p, 0.55, 0.9));
    if (vibe() === 'wild' && left < 2) rollFor(f, left > 1 ? 1 / 2 : 1 / 4);
  } else if (m.style === 'turns' || m.style === 'juggle') {
    // The sound of this one is timed on the audio clock (see begin); here only what you see of it follows.
    const turn = m.turns.findLast((x) => now >= x.at - 0.03);
    const mine = turn?.on ?? false;
    const end = m.turns.at(-1).at;
    const goal = now >= end ? 0.75 + 0.25 * part(now, end, m.at + m.len) : mine ? 0.8 : 0.2;
    const x = b ? dj.cross : 1 - dj.cross;
    dj.cross = b ? x + (goal - x) * 0.45 : 1 - x - (goal - x) * 0.45;
    [dj.decks[b].low, dj.decks[b].mid, dj.decks[f].low, dj.decks[f].mid] = mine ? [0, 0, -1, -0.5] : [-1, -0.5, 0, 0];
    // It leaves for good: into an echo, thinner and thinner.
    if (now >= end - m.beatLen) colour(m.leave, 0.5 * part(now, end - m.beatLen, end + m.beatLen));
    if (now >= end) {
      setKnob(f, 'filter', 0.5 * part(now, end, m.at + m.len));
      setKnob(f, 'fader', 1 - part(now, end + m.beatLen, m.at + m.len));
    }
  } else if (m.style === 'drop') {
    // Tension: the old song loses its bass and climbs; on the "one" the new one is alone, with everything.
    cross(0.5 * part(p, 0, 0.6), false);
    if (!m.soft) setKnob(f, 'low', -part(p, 0.45, 0.55));
    setKnob(f, 'filter', (m.soft ? 0.25 : 0.7) * part(p, 0.5, 1));
    setKnob(b, 'filter', 0.25 * part(p, 0.6, 0.95));
    if (p > 0.5) colour('reverb', 0.45 * part(p, 0.5, 0.9));
    if (vibe() === 'wild' && left < 4) rollFor(f, left > 2 ? 1 : left > 1 ? 1 / 2 : 1 / 4);
  } else if (m.style === 'loop') {
    const beats = left > 8 ? 4 : left > 4 ? 2 : left > 2 ? 1 : 1 / 2;
    if (p > 0 && done.beats !== beats) {
      done.beats = beats;
      setLoop(f, beats, 0);
    }
    cross(ease(p) * 0.92);
    setKnob(f, 'low', -part(p, 0.4, 0.55));
    setKnob(b, 'low', -1 + part(p, 0.45, 0.6));
    setKnob(f, 'filter', (m.soft ? 0.3 : 0.75) * part(p, 0.4, 1));
    if (left < 4) colour('echo', 0.5 * part(-left, -4, -1));
  } else if (m.style === 'roll') {
    cross(0);
    if (p > 0) rollFor(f, left > 4 ? 1 : left > 2 ? 1 / 2 : left > 1 ? 1 / 4 : 1 / 8);
    if (!m.soft) setKnob(f, 'low', -part(p, 0.2, 0.5));
    setKnob(f, 'filter', (m.soft ? 0.25 : 0.65) * ease(p));
  } else if (m.style === 'echo') {
    // The song is thrown into the echo and cut; only the echo is left under the new one.
    setKnob(f, 'low', -0.8 * part(p, 0, 0.12));
    if (p > 0) colour(m.leave === 'hall' ? 'dub' : m.leave, 0.8 * part(p, -0.04, 0.12));
    cross(0.6 * part(p, 0, 0.16) + 0.4 * part(p, 0.4, 1));
    if (p > 0.12) setKnob(f, 'filter', 0.5 * part(p, 0.12, 0.9));
    if (p > 0.25) setKnob(f, 'fader', 1 - part(p, 0.25, 1));
  } else if (m.style === 'wash') {
    if (p > 0) colour('wash', Math.min(1, 0.1 + p * 2));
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
  } else if (m.style === 'words') {
    // The next song is already there underneath; the last words ring on over it.
    cross(dj.decks[b].sync ? 0.4 * part(p, 0.1, 0.85) : 0);
    if (left < 2.5) colour(m.leave, 0.55 * part(-left, -2.5, -0.3));
  } else if (m.style === 'cue' || m.style === 'scratch') {
    // The new song's first beat over the old one, which makes room; then it's alone.
    cross(m.style === 'cue' ? 0.42 * part(p, 0.2, 0.48) : 0.5 * part(p, 0.5, 0.72));
    if (!m.soft) setKnob(f, 'low', -part(-left, -3, -1.8));
    setKnob(f, 'filter', (m.soft ? 0.2 : 0.45) * part(p, 0.5, 1));
    if (fancy && left < 3) colour(m.leave, 0.5 * part(-left, -3, -0.5)); // what is left of it rings on over the new song
  } else cross(p > 0 ? 1 : 0, true);
}
/** After a landing: the old song is still there underneath, thinner and thinner, on the same beat. */
function trail(m, now) {
  const { from: f, to: b, done } = m;
  const z = (now - m.at - m.len) / m.tail;
  if (!done.trail) {
    done.trail = true;
    dj.tapped = '';
    if (dj.decks[f].roll) roll(f, 0);
    if (dj.decks[f].loop) setLoop(f, null);
    if (dj.decks[b].fxs[MINE].type) setSlot(b, MINE, '');
    for (const k of ['low', 'mid', 'high', 'filter']) setKnob(b, k, 0, 0.08);
    setKnob(f, 'low', -1);
    engine.decks[b].cross(1, 0.03);
  }
  setKnob(f, 'filter', 0.1 + 0.32 * z);
  const x = 0.6 + 0.4 * z;
  dj.cross = b ? x : 1 - x;
}

// ---------- seamless ----------
const easing = [null, null]; // a deck that goes back to its own level: that level
/** The equalizer setting for a band at this loudness (0..1). */
const bandAt = (g) => (g >= 0.999 ? 0 : -Math.sqrt(Math.min(42, -20 * Math.log10(Math.max(0.008, g))) / 42));
/** Down like the first quarter of a wave, up like the other: together always equally loud. */
const out = (q) => Math.cos((q * Math.PI) / 2);
const into = (q) => Math.sin((q * Math.PI) / 2);
/**
 * One song becomes the other. Before the middle the new one comes in underneath, band by band, without its bass; in the
 * middle, where its full part begins, the basses trade places; then the old one leaves, band by band. A level rider
 * listens to both songs (their pictures say how loud each will be) and holds the sum exactly where it should be.
 */
function handOver(m, now) {
  const { from: f, to: b, done, style } = m;
  const t0 = m.at + m.way;
  if (m.way) {
    dj.decks[f].rate = m.rate + (m.meet - m.rate) * Math.max(0, Math.min(1, (now - m.at) / m.way));
    if (now < t0) return void engine.decks[b].cross(0, 0.01);
  }
  const p = Math.min(1, (now - t0) / (m.len - m.way));
  const a = Math.min(1, p * 2); // the way to the middle
  const z = Math.max(0, p * 2 - 1); // and from there
  const u = (p - 0.5) * ((m.len - m.way) / m.beatLen); // beats from the middle
  const trade = (half) => part(u, -half, half);
  let F; // how much is heard of [bass, middle, treble]
  let B;
  const low = trade(style === 'bass' || style === 'layer' ? 1 : style === 'eq' ? 2 : 4);
  if (style === 'layer') {
    F = [out(low), out(part(z, 0.4, 0.95)), out(part(z, 0.02, 0.3))];
    B = [into(low), Math.max(0.75 * part(a, 0.45, 0.7), into(trade(3))), Math.max(0.85 * part(a, 0, 0.2), into(trade(3)))];
  } else if (style === 'eq') {
    F = [out(low), out(part(z, 0.15, 0.95)), out(part(p, 0.4, 0.6))];
    B = [into(low), Math.max(0.65 * part(a, 0.5, 0.95), into(trade(3))), Math.max(0.6 * part(a, 0, 0.6), into(part(p, 0.4, 0.6)))];
  } else if (style === 'bass' || style === 'bed' || style === 'cuein') {
    const g = 0.8 * part(a, 0, style === 'bass' ? 0.6 : 0.4);
    F = [out(low), out(part(z, 0.05, 0.95)), out(part(z, 0, 0.8))];
    B = [into(low), Math.max(g, into(trade(2))), Math.max(g, into(trade(2)))];
  } else if (style === 'filter') {
    F = [out(low), out(part(z, 0.2, 0.97)), out(part(z, 0.3, 0.97))];
    B = [into(low), Math.max(0.8 * part(a, 0, 0.7), into(trade(2))), Math.max(0.8 * part(a, 0, 0.7), into(trade(2)))];
    setKnob(b, 'filter', -0.5 * (1 - part(a, 0.1, 0.95)));
    setKnob(f, 'filter', 0.5 * part(z, 0.05, 1));
  } else if (style === 'haze') {
    // Two different beats: the old one loses its drums and dissolves before the new one is really there.
    F = [out(part(p, 0.4, 0.51)), out(part(p, 0.4, 0.92)), out(part(p, 0.3, 0.6))];
    B = [into(part(p, 0.42, 0.52)), into(part(p, 0.27, 0.56)), into(part(p, 0.27, 0.54))];
    setKnob(f, 'filter', 0.3 * part(p, 0.45, 0.85));
  } else {
    // glass, bridge, blend, slide, ride
    const slow = style === 'blend' || style === 'slide';
    F = [out(low), out(part(z, 0, slow ? 0.98 : 0.9)), out(part(p, 0.44, slow ? 0.98 : 0.8))];
    B = [into(low), Math.max(0.7 * part(a, 0.25, 0.95), into(trade(4))), Math.max(0.75 * part(a, 0, 0.6), into(trade(4)))];
  }
  if (style === 'bed') setKnob(b, 'filter', 0.2 * (1 - part(a, 0.4, 0.95)));
  // Its last seconds go into a room, so not even the end of it can be pointed at.
  const wet = (style === 'haze' ? 0.55 : 0.28) * part(style === 'haze' ? p : z, style === 'haze' ? 0.08 : 0.5, 0.9);
  if (wet > 0.02) {
    const s = dj.decks[f].fxs[MINE];
    if (s.type !== 'hall') setSlot(f, MINE, 'hall', wet);
    else if (Math.abs(s.amount - wet) > 0.02) setAmount(f, MINE, wet);
  }
  if (m.hush) setKnob(b, 'vocal', 0.9 * (1 - trade(4)));
  // The rider.
  const heardOf = (i, g) => {
    const at = onward(i);
    const { gain, info } = dj.decks[i];
    const w = 2 * beatOf(i);
    return bandsOf(info, at - w / 2, at + w / 2).reduce((s, e, k) => s + e * g[k] ** 2, 0) * gain ** 2;
  };
  const both = 10 * Math.log10(heardOf(f, F) + heardOf(b, B) + 1e-5);
  const want = Math.max(-4.5, Math.min(4.5, m.loud - both)) * part(p, 0, 0.06) * (1 - part(p, 0.88, 1));
  m.ride += (want - m.ride) * 0.12;
  const ride = 10 ** (m.ride / 20);
  for (const [i, g] of [[f, F], [b, B]]) {
    const most = Math.max(...g);
    engine.decks[i].cross(most * ride, 0.06);
    ['low', 'mid', 'high'].forEach((k, n) => {
      const v = most < 0.01 ? dj.decks[i][k] : bandAt(g[n] / most);
      if (Math.abs(v - dj.decks[i][k]) > 0.002) setKnob(i, k, v, 0.06);
    });
  }
  const size = (g) => Math.hypot(...g);
  const x = (Math.atan2(size(B), size(F)) * 2) / Math.PI;
  dj.cross = b ? x : 1 - x;
}
function rollFor(i, beats) {
  if (dj.decks[i].loop?.beats !== beats || !dj.decks[i].roll) roll(i, beats);
}
let calmUntil = 0; // right after a mix nothing heavy starts yet
const rings = [0, 0]; // until when a song that is over still echoes
/** soft: what the old song's effect still has to say rings on over the new one. */
function finish(soft = false) {
  const { from: f, to: b, style, beatLen, fades, tb, smooth, tail } = dj.mixing;
  dj.mixing = null;
  dj.tapped = '';
  dj.coming = null;
  for (const e of engine.decks) e.calm();
  // Stopped halfway, before the new song was there for good: then it begins now, so the music never stops.
  if (!soft && dj.decks[b].playing && SHOW.includes(style) && engine.now() < tb - 0.02) {
    engine.decks[b].play({ pos: dj.decks[b].from });
    setPitch(b, dj.decks[b].pitch);
  }
  engine.decks[b].open();
  dj.decks[b].fader = 1;
  if (dj.decks[b].fxs[MINE].type) setSlot(b, MINE, '');
  setCross(b, AT_ONCE.includes(style) || Boolean(fades) || 'slow');
  if (soft && (AT_ONCE.includes(style) || fades || smooth) && dj.decks[f].fxs[MINE].type) {
    const secs = Math.min(2.4, 4 * beatLen);
    const mine = tokens[f];
    engine.decks[f].ring(secs);
    engine.decks[f].pause();
    Object.assign(dj.decks[f], { playing: false, used: true });
    rings[f] = engine.now() + secs;
    setTimeout(() => mine === tokens[f] && ejectDeck(f), secs * 1000);
  } else ejectDeck(f);
  if (dj.decks[b].vocal) setKnob(b, 'vocal', 0);
  for (const k of ['low', 'mid', 'high', 'filter']) setKnob(b, k, 0, k === 'low' ? 0.035 : 0.12);
  const d = dj.decks[b];
  d.sync = false;
  fixing[b] = false;
  settling = b;
  setRate(b, d.rate);
  dj.front = b;
  calmUntil = engine.now() + 3;
  began(b);
  // The new song says hello, on its next phrase.
  if (soft && !smooth && dj.auto && known(b)) around(b, beatsAt(b, onward(b)), true);
}
let settling = null; // the deck that glides back to its own tempo

/** A song has become the one people hear. */
function began(i) {
  const d = dj.decks[i];
  d.from ??= live(i);
  d.used = true;
  chosen = null;
  changes = 0;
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
  to.from = startOf(1 - i) ?? entryOf(to.info, false);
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
const lined = [null, null]; // the song the queue has put on this deck
/** Where the sound of a song really ends (many have some seconds of silence behind them). */
function soundEnd(info) {
  if (!info.wave) return info.duration;
  const cols = info.wave.length / 3;
  let c = cols - 1;
  while (c > 0 && Math.max(info.wave[c * 3], info.wave[c * 3 + 1], info.wave[c * 3 + 2]) < 14) c--;
  return Math.max(info.duration - 25, (Math.min(cols, c + 1) / cols) * info.duration);
}
const ends = new WeakMap();
const endOf = (info) => (ends.has(info) || ends.set(info, soundEnd(info)), ends.get(info));
/** The next song isn't here yet: play a good part once more, so the music never stops. */
function onceMore(f, pos) {
  const front = dj.decks[f];
  front.held++;
  const { introEnd, drop } = front.info;
  const at = snapBar(f, pos, Math.ceil);
  let back = at - 64 * beatOf(f);
  while (back > (drop ?? introEnd) + 32 * beatOf(f) && at - back < 128 * beatOf(f)) back -= 32 * beatOf(f);
  if (back <= 1) return;
  engine.decks[f].leap(engine.now() + (at - pos) / front.rate, back);
  settled = engine.now() + (at - pos) / front.rate + 1;
}
let byItself = { track: null, mix: null }; // the mix for when you do nothing
/** Without the Auto DJ: when you do nothing, the queue goes on by itself, without a gap. */
function goesOn() {
  if (dj.mixing) return;
  const i = [0, 1].find((k) => dj.decks[k].playing);
  if (i == null || dj.decks[1 - i].playing || !dj.seed || !known(i)) return;
  const d = dj.decks[i];
  const o = 1 - i;
  const other = dj.decks[o];
  if (d.loop || wayOut(i)) return;
  const pos = onward(i);
  const end = endOf(d.info);
  const left = (end - pos) / d.rate;
  if (left > 90) return;
  dj.front = i;
  const over = other.status === 'ready' && live(o) >= other.duration / 2; // it has been played
  if (!(beat % 10) && dj.line.length) {
    if (over && left < 60) ejectDeck(o);
    else if (['empty', 'error'].includes(other.status) && engine.now() > calmUntil) prepareNext(true).then(() => (lined[o] = dj.decks[o].track));
  }
  if (ready(o) && !over) {
    if (lined[o] && lined[o] === other.track && known(o)) {
      if (byItself.track !== other.track) byItself = { track: other.track, mix: chooseMix(i, o, 'glass', false) };
      const { mix } = byItself;
      if (left > mix.beats * realBeat(i) + (mix.style === 'bridge' ? 16 * realBeat(i) : 0) + 2) return;
      dj.coming = mix;
      return begin(true);
    }
    // You have put it there yourself: it simply plays from where it stands.
    if (left < 0.35) takeOver(o);
  } else if (left < 8 * realBeat(i) && d.held < 12 && engine.now() > settled && d.duration > 60 && (dj.line.length || other.status === 'loading')) onceMore(i, pos);
}
/** Without the Auto DJ: a song has run out and nothing else plays, so the queue simply goes on. */
async function carryOn(i) {
  if (!dj.seed) return;
  const o = 1 - i;
  if (ready(o) && live(o) < dj.decks[o].duration / 2) return takeOver(o);
  if (choosing || !dj.line.length) return;
  const [x] = possible();
  dj.line = dj.line.filter((y) => y !== x);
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
  dj.grooving = engine.now() - grooved < 0.3;
  if (!dj.sounds || dj.drumming || vibe() === 'smooth' || dj.set?.calm) return;
  const m = dj.mixing;
  const f = m ? m.from : dj.front;
  const style = m?.style || dj.coming?.style;
  const d = dj.decks[f];
  if (!MATCHED.includes(style) || style === 'bridge' || !d.playing || !known(f) || (d.info.steady ?? 1) < 0.6 || d.info.energy < 5) return;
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
  const g = loud * (vibe() === 'wild' ? 1 : 0.7);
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
  if (dj.away) return;
  if (performance.now() - ticked < 15) return; // (several at once after a busy moment)
  beat++;
  // The page was busy: what comes now is a bigger step, so it is taken more slowly.
  const late = performance.now() - ticked;
  ticked = performance.now();
  engine.pace(late > 120 ? Math.min(0.3, late * 0.0005) : 0);
  for (let i = 0; i < 2; i++) keepUp(i);
  // Back to its own level, a decibel in ten seconds. (A hand on the knob ends that.)
  if (!dj.mixing && !(beat % 4)) {
    const d = dj.decks[dj.front];
    const goal = easing[dj.front];
    if (goal != null && d.playing) {
      const k = Math.max(0.9977, Math.min(1.0023, goal / d.gain));
      setKnob(dj.front, 'gain', d.gain * k);
      easing[dj.front] = Math.abs(goal / d.gain - 1) < 0.002 ? null : goal;
    }
  }
  if (settling != null) {
    const d = dj.decks[settling];
    if (d.sync || d.status !== 'ready') settling = null;
    else if (Math.abs(d.rate - 1) < 0.0002) {
      setRate(settling, 1);
      settling = null;
    } else if (d.playing && !(beat % 4)) setRate(settling, d.rate + Math.max(-0.0008, Math.min(0.0008, 1 - d.rate)));
  }
  for (const fn of ticks) fn();
  watchPoints();
  if (dj.auto) {
    autoTick();
    groove();
  } else if (dj.mixing) mixOn();
  else goesOn();
  // Whatever stopped the sound (a call, another app): on again as soon as that is over.
  if (!(beat % 20) && dj.decks.some((d) => d.playing)) engine.resume();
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
  const far = Math.abs(off) > (fixing[i] ? 0.0015 : 0.005);
  if (far) engine.decks[i].speed(d.rate * (1 + Math.max(-0.02, Math.min(0.02, off * 0.25))), 0.002);
  else if (fixing[i]) engine.decks[i].speed(d.rate, 0.002);
  fixing[i] = far;
}
let settled = 0; // a jump back is on its way until then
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
  if (other.used) return engine.now() > rings[next] ? ejectDeck(next) : undefined;
  if (!(beat % 5) && front.playing) trackListening(front.track, live(f), true);
  if ((known(f) || dj.waiting) && ['empty', 'error'].includes(other.status) && !(beat % 10) && engine.now() > calmUntil) prepareNext();
  if (dj.mixAt == null || dj.waiting) return;
  const pos = onward(f);
  if (known(f)) perform(f, pos);
  if (pos >= dj.mixAt - 0.5 && known(next) && known(f)) {
    if (front.loop && !front.roll) setLoop(f, null);
    begin();
  } else if (known(f) && !front.loop && front.held < 12 && engine.now() > settled && pos > Math.min(front.duration - 8 * beatOf(f), Math.max(front.info.outroStart + 8 * beatOf(f), front.duration - 40)) && front.duration > 60) {
    onceMore(f, pos);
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
watch(() => player.playing, (on) => on && !dj.away && dj.decks.some((d) => d.playing) && pauseAll());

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

// ---------- coming and going ----------
// Leaving, you choose: start afresh next time, or find everything as it was. That is kept for an hour, also when
// the app is closed meanwhile.
const KEEP = 'mantify.dj.session';
const HOUR = 3600e3;
let here = false; // the page is open
let visit = 0;
let leftAt = 0; // when it was left with everything still in place
const forget = () => localStorage.removeItem(KEEP);
export const djEmpty = () => !dj.seed && !dj.line.length && !dj.decks.some((d) => d.track);
const KNOBS = ['low', 'mid', 'high', 'filter', 'fader', 'vocal'];
/** Writes down where everything is. */
export function rememberDj() {
  if (djEmpty()) return forget();
  const plain = (t) => t && JSON.parse(JSON.stringify(t));
  const decks = dj.decks.map((d, i) => {
    if (!d.track) return null;
    const knobs = Object.fromEntries([...KNOBS, 'rate', 'keylock', 'pitch', 'used', 'from'].map((k) => [k, d[k]]));
    return { ...knobs, track: plain(d.track), pos: engine && d.status === 'ready' ? onward(i) : d.pos, fxs: plain(d.fxs) };
  });
  const s = { at: Date.now(), decks, line: dj.line.map((x) => ({ track: plain(x.track), pinned: x.pinned })), pool: pool.slice(0, 60).map(plain), heard: heard.slice(-120).map(plain), seed: plain(dj.seed), set: plain(dj.set), auto: dj.auto, front: dj.front, cross: dj.cross, style: dj.style, bars: dj.bars };
  try {
    localStorage.setItem(KEEP, JSON.stringify(s));
  } catch {
    // no room: it is still remembered until the app closes
  }
}
/** Empty decks, no queue: as if you were here for the first time. */
export function clearDj() {
  forget();
  leftAt = 0;
  visit++;
  fillRun++;
  clearTimeout(retryFill);
  if (engine) {
    letGo();
    dj.mixing = null;
    for (const e of engine.decks) e.calm();
  }
  for (const i of [0, 1]) ejectDeck(i);
  pool = [];
  heard.length = 0;
  heardIds.clear();
  heardSongs.clear();
  choosing = false;
  failed = retryAt = 0;
  settling = plan = extra = null;
  dj.decks.forEach((d) => Object.assign(d, blankDeck(d.id)));
  Object.assign(dj, { seed: null, set: null, line: [], filling: false, mixAt: null, coming: null, mixing: null, waiting: false, front: 0, style: 'smart', bars: 0, played: [], grooving: false });
  setCross(0.5);
}
async function restoreDj(s) {
  const run = ++fillRun;
  Object.assign(dj, { seed: s.seed && resolveTrack(s.seed), set: s.set, auto: s.auto, front: s.front, style: STYLES[s.style] ? s.style : 'smart', bars: s.bars || 0, line: s.line.map((x) => bring(resolveTrack(x.track), x.pinned)) });
  pool = (s.pool || []).map(resolveTrack);
  s.heard?.forEach(noteHeard);
  setCross(s.cross);
  choosing = true; // both decks are spoken for
  // The one you heard first, then the other.
  for (const i of [s.front, 1 - s.front]) {
    const was = s.decks[i];
    if (!was) continue;
    dj.decks[i].keylock = was.keylock;
    const ok = await loadDeck(i, was.track, { whole: true });
    if (run !== fillRun) return;
    if (!ok || dj.decks[i].playing) continue;
    engine.decks[i].seek(was.pos);
    Object.assign(dj.decks[i], { pos: was.pos, used: was.used, from: was.from });
    setRate(i, was.rate);
    if (was.pitch) setPitch(i, was.pitch);
    for (const k of KNOBS) if (was[k] !== dj.decks[i][k]) setKnob(i, k, was[k]);
    was.fxs.forEach((f, n) => f.type && n !== MINE && setSlot(i, n, f.type, f.amount));
  }
  choosing = false;
  planMix();
  fill();
}
/** The DJ page opens. */
export async function enterDj() {
  here = true;
  visit++;
  quietPlayer(); // what was playing pauses as soon as you come in
  let s = null;
  try {
    s = JSON.parse(localStorage.getItem(KEEP));
  } catch {
    // unreadable: start afresh
  }
  if (leftAt && Date.now() - leftAt > HOUR) clearDj();
  leftAt = 0;
  forget();
  await isCached('?'); // which songs are kept here is known from now on
  await startEngine();
  if (s && Date.now() - s.at < HOUR && djEmpty()) await restoreDj(s);
}
/** Closing the app counts as "remember". */
export const keepDj = () => here && rememberDj();

/** Leaving the DJ page: the music stops. remember: everything stays where it was. */
export function leaveDj(remember = true) {
  here = false;
  visit++;
  if (!engine) return;
  pauseAll();
  if (dj.mixing) finish();
  if (remember) {
    leftAt = Date.now();
    rememberDj();
  }
  if (dj.recording) toggleRecording();
  if (lent) {
    lent = false;
    lendControls(null);
  }
  if (!remember) clearDj();
  setTimeout(() => !here && engine.suspend(), 400);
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

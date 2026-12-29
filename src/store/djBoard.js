// The controls of the DJ page. Every part of the page works through these: on the device that plays (the desk)
// they are simply those of store/dj.js. On a device that is a board for another one (store/boards.js) the same
// controls travel to the desk, and what the desk does is shown here as it happens.
//
//   board -> desk   { n, f, a }   do this: a control and its values
//   desk -> board   { s }         what changed, { t } where both songs are (20 times a second),
//                   { w } the picture of a song's sound, { you } which decks are yours, { say } a message
import { computed, markRaw, ref, watch } from 'vue';
import * as J from './dj.js';
import * as B from './djBeats.js';
import { boards, boardsOn, post, isDirect, serveBoards, tellFront } from './boards.js';
import { packTrack, unpackTrack, showTrack } from './devices.js';
import { resolveTrack } from './library.js';
import { passToasts, toast } from './ui.js';

export { STYLES, mixName, levelNow, FEELS, LENGTHS, LINE, canSplit, findOutputs, setOutput, bpmOf, keyOf, barOf, nextIsUp, live, seen, level, dj, enterDj, leaveDj, keepDj, djEmpty, songHere, cutOff, songsHere } from './dj.js';
export { beats, ROWS, PATTERNS } from './djBeats.js';
const { dj } = J;
const { beats } = B;

// ---------- a board: the controls travel ----------
let count = 0;
const tell = (f, a, quick) => post(boards.desk.id, { n: ++count, f, a, ...(quick && { k: quick }) }, quick);
/** A song, ready to travel. One that only this device has can't be played there. */
const packed = (x) => (x && typeof x === 'object' && (x.title || x.artist) && x.id && !x.__t ? { __t: packTrack(resolveTrack(x)) } : x);
/** A control that is done where the sound is. here: also shown on this device at once. */
const far = (f, here = null) => (...a) => {
  if (!dj.away) return (J[f] || B[f])(...a);
  here?.(...a);
  tell(f, a.map(packed));
};
/** One that keeps changing under a finger: only the newest value matters. key(...a): what it changes. */
const settle = new Map();
const smooth = (f, key, here) => (...a) => {
  if (!dj.away) return (J[f] || B[f])(...a);
  const k = `${f}:${key(...a)}`;
  here(...a);
  tell(f, a, k);
  // The last one has to arrive for certain.
  clearTimeout(settle.get(k));
  settle.set(k, setTimeout(() => (settle.delete(k), dj.away && tell(f, a)), 120));
};

// What was just touched here isn't put back by older news from the desk.
const mine = new Map(); // place -> until
const later = new Map(); // place -> what the desk says meanwhile
const hold = (place, ms = 450) => mine.set(place, performance.now() + ms);
const put = (deck, k, v) => {
  hold(deck == null ? k : `${deck}.${k}`);
  if (deck == null) dj[k] = v;
  else dj.decks[deck][k] = v;
};

export const setKnob = smooth('setKnob', (i, k) => `${i}${k}`, (i, k, v) => put(i, k, v));
export const setCross = smooth('setCross', () => '', (x) => put(null, 'cross', Math.max(0, Math.min(1, x))));
export const setMaster = smooth('setMaster', () => '', (v) => put(null, 'master', v));
export const slideRate = smooth('slideRate', (i) => i, (i, r) => put(i, 'rate', r));
export const setAmount = smooth('setAmount', (i, n) => `${i}${n}`, (i, n, v) => (hold(`${i}.fxs`), (dj.decks[i].fxs[n].amount = v)));
export const setBoost = smooth('setBoost', (i, v) => `${i}${Object.keys(v)}`, (i, v) => (hold('boost'), (dj.boostBoth ? [0, 1] : [i]).forEach((k) => Object.assign(dj.boost[k], v))));
/** The beat machine's own knobs: loud, swing, bpm. */
export const setBeat = smooth('setBeat', (k) => k, (k, v) => (hold(`beats.${k}`), (beats[k] = v)));

export const [loadDeck, ejectDeck, setCurve, setBoostBoth, setSlot, setEffect, setPitch, matchKey, setKeylock, sample, say, toggleSync, pauseDeck, seekDeck, jumpBeats, cueDeck, hotCue, clearCue, setPoint, dropPoint, setStart, toStart, setLoop, scaleLoop, roll, slice, scratch, addToLine, playNextUp, dropNext, startQueue, setAuto, setFeel, mixNow, toggleMix, toggleRecording, toggleBeats, stopBeats] = [
  'loadDeck', 'ejectDeck', 'setCurve', 'setBoostBoth', 'setSlot', 'setEffect', 'setPitch', 'matchKey', 'setKeylock', 'sample', 'say', 'toggleSync', 'pauseDeck', 'seekDeck', 'jumpBeats', 'cueDeck', 'hotCue', 'clearCue', 'setPoint', 'dropPoint', 'setStart', 'toStart', 'setLoop', 'scaleLoop', 'roll', 'slice', 'scratch', 'addToLine', 'playNextUp', 'dropNext', 'startQueue', 'setAuto', 'setFeel', 'mixNow', 'toggleMix', 'toggleRecording', 'toggleBeats', 'stopBeats',
].map((f) => far(f));
export const setDj = far('setDj', (k, v) => put(null, k, v));
export const toggleDeck = far('toggleDeck');
export const choosePattern = far('choosePattern', B.choosePattern);
export const clearPattern = far('clearPattern', B.clearPattern);
export const toggleStep = far('toggleStep', (...a) => (hold('beats.grid'), B.toggleStep(...a)));
export const removeFromLine = far('removeFromLine', (key) => (hold('line'), J.removeFromLine(key)));
export const moveInLine = far('moveInLine', (key, to) => (hold('line'), J.moveInLine(key, to)));
export function addPoint(i, t, more = {}) {
  if (!dj.away) return J.addPoint(i, t, more);
  const id = J.newId();
  tell('addPoint', [i, t, { ...more, id }]);
  return id;
}
export async function startSet(set) {
  if (!dj.away) return J.startSet(set);
  tell('startSet', [JSON.parse(JSON.stringify(set))]);
  return true;
}
/** The hand on the record. */
export function hand(i, speed) {
  if (!dj.away) return J.hand(i, speed);
  if (speed == null) tell('hand', [i, null]);
  else tell('hand', [i, speed], `hand${i}`);
}
export function letRollsGo() {
  if (!dj.away) return J.letRollsGo();
  tell('letRollsGo', []);
}

/** The decks that are yours to work with: both, or your one when two phones share the desk. */
export const myDecks = computed(() => (dj.away && you.value.deck != null ? [you.value.deck] : [0, 1]));

// ---------- the desk: do what the boards ask ----------
const ALLOWED = new Set('setKnob setCross setMaster slideRate setAmount setBoost setBeat loadDeck ejectDeck setCurve setBoostBoth setSlot setEffect setPitch matchKey setKeylock sample say toggleSync pauseDeck seekDeck jumpBeats cueDeck hotCue clearCue setPoint dropPoint setStart toStart setLoop scaleLoop roll slice scratch addToLine playNextUp dropNext startQueue setAuto setFeel mixNow toggleMix toggleRecording toggleBeats stopBeats setDj toggleDeck choosePattern clearPattern toggleStep removeFromLine moveInLine addPoint startSet hand letRollsGo'.split(' '));
const CHOICES = ['quantize', 'range', 'style', 'pad', 'bars', 'length', 'sounds', 'voice', 'loopFor', 'boostBoth'];
const newest = new Map(); // board -> { what it changes: the number of its newest message }
const touching = new Map(); // board -> what its fingers hold: 'hand0', 'roll1'
let lastFrom = '';
let lastAt = 0;
function perform(from, { n, f, a, k }) {
  if (!ALLOWED.has(f) || !Array.isArray(a)) return;
  // Two ways lead here, so something older may come later.
  const place = k || (f === 'hand' ? `hand${a[0]}` : ['setKnob', 'setAmount'].includes(f) ? `${f}:${a[0]}${a[1]}` : f === 'slideRate' ? `${f}:${a[0]}` : f === 'setBeat' ? `${f}:${a[0]}` : f === 'setBoost' ? `${f}:${a[0]}${Object.keys(a[1] || {})}` : `${f}:`);
  const seen = newest.get(from) || newest.set(from, {}).get(from);
  if (n <= (seen[place] || 0)) return;
  seen[place] = n;
  if (f === 'setDj' && !CHOICES.includes(a[0])) return;
  const args = [];
  for (const x of a) {
    if (!x?.__t) args.push(x);
    else {
      const t = unpackTrack(x.__t);
      if (!t) return post(from, { say: [`“${x.__t.title}” is only on that device, so it can't play here`, 'info'] });
      args.push(t);
    }
  }
  const held = touching.get(from) || touching.set(from, new Set()).get(from);
  if (f === 'hand') held[a[1] == null ? 'delete' : 'add'](`hand${a[0]}`);
  if (f === 'roll' || f === 'slice') held[a[1] ? 'add' : a[1] === 0 && f === 'slice' ? 'add' : 'delete'](`roll${a[0]}`);
  [lastFrom, lastAt] = [from, performance.now()];
  (J[f] || B[f])(...args);
  soon();
}
/** A board is gone: nothing keeps hanging where its finger was. */
function release(id) {
  for (const x of touching.get(id) || []) {
    const i = Number(x.at(-1));
    if (x.startsWith('hand')) J.hand(i, null);
    else J.roll(i, 0);
  }
  touching.delete(id);
}

const TOP = ['on', 'error', 'cross', 'curve', 'master', 'quantize', 'range', 'auto', 'front', 'style', 'pad', 'tapped', 'feel', 'bars', 'length', 'sounds', 'voice', 'loopFor', 'waiting', 'finding', 'mixAt', 'filling', 'recording', 'boost', 'boostBoth', 'played', 'grooving'];
const DECK = ['status', 'step', 'pct', 'playing', 'duration', 'rate', 'keylock', 'sync', 'gain', 'low', 'mid', 'high', 'filter', 'fader', 'vocal', 'pitch', 'fxs', 'loop', 'roll', 'cues', 'points', 'used'];
const BEATS = ['on', 'name', 'grid', 'loud', 'swing', 'bpm'];
const INFO = ['guess', 'duration', 'bpm', 'steady', 'first', 'downbeat', 'key', 'camelot', 'gain', 'energy', 'introEnd', 'outroStart', 'drop', 'groove', 'tone', 'waveRate'];
/** Everything a board shows: name -> how to read it. */
const PLACES = {
  ...Object.fromEntries(TOP.map((k) => [k, () => dj[k]])),
  ...Object.fromEntries([0, 1].flatMap((i) => DECK.map((k) => [`${i}.${k}`, () => dj.decks[i][k]]))),
  ...Object.fromEntries(BEATS.map((k) => [`beats.${k}`, () => beats[k]])),
  ...Object.fromEntries([0, 1].flatMap((i) => [[`${i}.track`, () => packTrack(dj.decks[i].track)], [`${i}.info`, () => info(i)]])),
  move: () => dj.move && { name: dj.move.name, deck: dj.move.deck, end: dj.move.end, beats: dj.move.beats },
  coming: () => dj.coming && { style: dj.coming.style, pad: dj.coming.pad, beats: dj.coming.beats, fit: dj.coming.fit, match: dj.coming.match && { word: dj.coming.match.word } },
  mixing: () => dj.mixing && { from: dj.mixing.from, to: dj.mixing.to, style: dj.mixing.style, pad: dj.mixing.pad, p: Math.round(dj.mixing.p * 50) / 50 },
  set: () => dj.set && { name: dj.set.name },
  seed: () => packTrack(dj.seed),
  line: () => dj.line.map((x) => ({ key: x.key, pinned: x.pinned, track: packTrack(x.track) })),
};
const songNo = new WeakMap(); // which picture belongs to which song
let songs = 0;
const numberOf = (x) => songNo.get(x) || (songNo.set(x, ++songs), songs);
const info = (i) => {
  const x = dj.decks[i].info;
  return x && { ...Object.fromEntries(INFO.map((k) => [k, x[k]])), no: numberOf(x) };
};
const plain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

let stop = null; // stops watching
const changed = new Set();
let timer = null;
let lineAt = 0;
let owner = 0; // the deck whose board has the crossfader
function startDesk() {
  if (stop) return;
  const read_ = { ...PLACES, line: () => dj.line.map((x) => `${x.key}${x.pinned}`).join() };
  const offs = Object.entries(read_).map(([k, read]) =>
    watch(read, () => (changed.add(k), soon()), { deep: ['fxs', 'boost', 'played', 'cues', 'points', 'grid', 'loop'].includes(k.split('.').at(-1)), flush: k === 'line' ? 'pre' : 'sync' }),
  );
  offs.push(watch(() => [dj.decks[0].playing, dj.decks[1].playing, dj.front], hasFader, { immediate: true }));
  passToasts((message, type) => performance.now() - lastAt < 4000 && lastFrom && post(lastFrom, { say: [message, type] }));
  stop = () => {
    offs.forEach((f) => f());
    passToasts(null);
    changed.clear();
    stop = null;
  };
}
/** The one that plays has the crossfader. While both do, it stays where it was: never pulled from under a finger. */
function hasFader() {
  const on = [0, 1].filter((i) => dj.decks[i].playing);
  const now = on.length === 1 ? on[0] : on.length ? owner : dj.decks[dj.front].track ? dj.front : owner;
  if (now === owner) return;
  owner = now;
  for (const b of boardsOn()) you_(b);
}
const you_ = (b) => post(b.id, { you: { deck: b.deck, fader: owner, wide: b.kind !== 'phone', first: loudest() } });
const loudest = () => [dj.front, 1 - dj.front].find((i) => dj.decks[i].playing) ?? dj.front;

const soon = () => (timer ||= setTimeout(flush, 16));
function flush() {
  timer = null;
  const now = performance.now();
  const s = {};
  let wait = false;
  for (const k of changed) {
    // The queue is long: at most three times a second.
    if (k === 'line' && now - lineAt < 300) {
      wait = true;
      continue;
    }
    if (k === 'line') lineAt = now;
    s[k] = plain(PLACES[k]());
    changed.delete(k);
  }
  if (wait) timer = setTimeout(flush, 320);
  if (!Object.keys(s).length) return;
  for (const b of boardsOn()) {
    post(b.id, { s });
    for (const i of [0, 1]) if (s[`${i}.info`]) picture(b.id, i);
  }
}
/** The picture of a song's sound, in pieces. */
function picture(id, i) {
  const x = dj.decks[i].info;
  if (!x?.wave?.length) return;
  const size = 12000;
  const all = Math.ceil(x.wave.length / size);
  for (let p = 0; p < all; p++) {
    let text = '';
    for (const v of x.wave.subarray(p * size, (p + 1) * size)) text += String.fromCharCode(v);
    post(id, { w: { i, no: numberOf(x), p, all, size: x.wave.length, at: p * size, d: btoa(text) } });
  }
}
/** Everything, for a board that has just come (or comes in another way now). */
function whole(id) {
  const b = boardsOn().find((x) => x.id === id);
  if (!b) return;
  startDesk();
  you_(b);
  post(id, { s: Object.fromEntries(Object.entries(PLACES).map(([k, read]) => [k, plain(read())])), all: 1 });
  for (const i of [0, 1]) picture(id, i);
}
tellFront(loudest);
let turns = 0;
J.onTick(() => {
  if (!stop || !boards.list.length) return;
  turns++;
  const t = [0, 1].flatMap((i) => {
    const d = dj.decks[i];
    return [Math.round(J.seen(i) * 1000) / 1000, d.playing ? d.rate : 0, Math.round(J.level(i) * 100) / 100];
  });
  for (const b of boardsOn()) if (b.state === 'on' && (isDirect(b.id) || !(turns % 8))) post(b.id, { n: ++count, t: [...t, beats.step] }, 't');
});

// ---------- the board: show what the desk does ----------
/** deck: yours (null: both). fader: the deck whose board has the crossfader. first: the deck to show first. */
export const you = ref({ deck: null, fader: 0, wide: false, first: 0 });
/** Everything is here: the board can be shown. */
export const shown = ref(false);
const clocks = [0, 1].map(() => ({ pos: 0, rate: 0, at: 0, level: 0 }));
const posOf = (i) => {
  const c = clocks[i];
  return Math.max(0, c.pos + (Math.min(1500, performance.now() - c.at) / 1000) * c.rate);
};
let way = 0; // seconds a message takes from the desk to here
let lastClock = 0;
let numbers = null; // the interval that keeps the numbers going
const pieces = [null, null];

function apply(k, v) {
  const until = mine.get(k);
  if (until) {
    const left = until - performance.now();
    if (left > 0) {
      if (!later.has(k)) setTimeout(() => put2(k), left + 20);
      later.set(k, v);
      return;
    }
    mine.delete(k);
  }
  const [a, b] = k.split('.');
  if (a === 'beats') beats[b] = v;
  else if (b === 'track') dj.decks[a].track = showTrack(v);
  else if (b === 'info') {
    const wave = pieces[a]?.no === v?.no && pieces[a]?.done ? pieces[a].wave : new Uint8Array(0);
    dj.decks[a].info = v && markRaw({ ...v, wave });
  } else if (b) dj.decks[a][b] = v;
  else if (k === 'seed') dj.seed = showTrack(v);
  else if (k === 'line') dj.line = v.map((x) => ({ ...x, track: showTrack(x.track) })).filter((x) => x.track);
  else if (k === 'mixAt') dj.mixAt = v;
  else dj[k] = v;
}
function put2(k) {
  if (!later.has(k) || !dj.away) return;
  const v = later.get(k);
  later.delete(k);
  apply(k, v); // (touched again meanwhile: it waits again)
}
function hearDesk(m) {
  if (m.you) {
    you.value = m.you;
    if (!dj.away) comeIn();
  }
  if (!dj.away) return;
  if (m.s) {
    // First the songs, then what is about them.
    for (const [k, v] of Object.entries(m.s)) apply(k, v);
    if (m.all) shown.value = true;
  }
  if (m.t && m.n > lastClock) {
    lastClock = m.n;
    const now = performance.now();
    for (const i of [0, 1]) {
      const [pos, rate, level] = m.t.slice(i * 3, i * 3 + 3);
      const c = clocks[i];
      const should = pos + way * rate;
      const off = should - posOf(i);
      // A little off is evened out unseen; a jump is a jump.
      const next = Math.abs(off) > 0.07 || rate !== c.rate ? should : posOf(i) + off * 0.15;
      Object.assign(c, { pos: next, rate, at: now, level });
    }
    if (beats.step !== m.t[6]) beats.step = m.t[6];
  }
  if (m.w) {
    const { i, no, p, all, size, at, d } = m.w;
    if (pieces[i]?.no !== no) pieces[i] = { no, wave: new Uint8Array(size), got: new Set(), done: false };
    const x = pieces[i];
    const text = atob(d);
    for (let k = 0; k < text.length; k++) x.wave[at + k] = text.charCodeAt(k);
    x.got.add(p);
    x.done = x.got.size === all;
    const now = dj.decks[i].info;
    if (x.done && now?.no === no) dj.decks[i].info = markRaw({ ...now, wave: x.wave });
  }
  if (m.say) toast(String(m.say[0]).slice(0, 200), { type: m.say[1] === 'error' ? 'error' : 'info' });
  if (m.pong) {
    const trip = (performance.now() - m.pong) / 2000;
    way = way ? Math.min(way * 1.02, trip) : trip;
  }
}
function comeIn() {
  J.goAway({ pos: posOf, level: (i) => clocks[Math.max(0, i)].level });
  lastClock = 0;
  way = 0;
  numbers = setInterval(() => {
    for (const i of [0, 1]) if (dj.decks[i].track) dj.decks[i].pos = posOf(i);
    if (boards.desk && ++turns % 4 === 0) post(boards.desk.id, { ping: performance.now() }, 'ping');
  }, 250);
}
export function goHome() {
  clearInterval(numbers);
  shown.value = false;
  mine.clear();
  later.clear();
  pieces.fill(null);
  clocks.forEach((c) => Object.assign(c, { pos: 0, rate: 0, level: 0 }));
  if (dj.away) {
    J.comeHome();
    B.reload();
  }
}

serveBoards({
  heard(id, m) {
    if (boards.desk?.id === id) hearDesk(m);
    else if (m.ping) post(id, { pong: m.ping }, 'pong');
    else if (m.f) perform(id, m);
  },
  up: (id) => boards.list.some((b) => b.id === id) && whole(id),
  gone(id) {
    release(id);
    if (!boards.list.length) stop?.();
    if (!boards.desk && dj.away) goHome();
  },
});

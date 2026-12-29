// What is known about songs' tempo and key (found by lib/analyze.js the first time a song is used in the
// DJ page), kept on this device. Also tells which songs mix well with each other.
import { reactive } from 'vue';
import * as db from '../lib/db.js';

const KEY = 'djSongs';
const MAX = 3000;

const V = 3; // older notes had some tempos wrong: those songs are listened to again
/** track id -> { bpm, key, camelot, energy, steady } */
export const djSongs = reactive({});
let ready = null;
export function loadDjSongs() {
  return (ready ||= db
    .getMeta(KEY)
    .then((saved) => saved && Object.assign(djSongs, Object.fromEntries(Object.entries(saved).filter(([, s]) => s.v === V))))
    .catch(() => {}));
}
let timer = null;
export function rememberSong(id, info) {
  djSongs[id] = { v: V, bpm: info.bpm, key: info.key, camelot: info.camelot, energy: info.energy, steady: info.steady, groove: info.groove, tone: info.tone };
  clearTimeout(timer);
  timer = setTimeout(() => {
    const all = Object.entries(djSongs);
    db.setMeta(KEY, JSON.parse(JSON.stringify(Object.fromEntries(all.slice(-MAX))))).catch(() => {});
  }, 1500);
}

/** How much faster or slower b must play to match a (1 = the same). Half and double time count as equal. */
export function tempoRatio(a, b) {
  if (!a || !b) return 1;
  let r = a / b;
  while (r > Math.SQRT2) r /= 2;
  while (r < Math.SQRT1_2) r *= 2;
  return r;
}

/** Steps between two keys on the Camelot wheel: 0 and 1 blend well. */
export function keyDistance(a, b) {
  if (!a || !b) return 2;
  const [na, nb] = [parseInt(a, 10), parseInt(b, 10)];
  const round = Math.min((na - nb + 12) % 12, (nb - na + 12) % 12);
  return round + (a.at(-1) === b.at(-1) ? 0 : round ? 1 : 0.5);
}

/** A value between the points of a line: [[x, y], ...]. */
const along = (x, line) => {
  const n = line.findIndex(([at]) => x <= at);
  if (n === 0) return line[0][1];
  if (n < 0) return line.at(-1)[1];
  const [[a, p], [b, q]] = [line[n - 1], line[n]];
  return p + ((q - p) * (x - a)) / (b - a);
};
/** How alike two beats are, 0..1 (null: not known). */
function sameGroove(a, b) {
  if (a?.length !== 32 || b?.length !== 32) return null;
  const part = (from) => {
    const [x, y] = [a, b].map((r) => r.slice(from, from + 16));
    const [mx, my] = [x, y].map((r) => r.reduce((s, v) => s + v, 0) / 16);
    let s = 0;
    let p = 1e-6;
    let q = 1e-6;
    x.forEach((v, i) => ((s += (v - mx) * (y[i] - my)), (p += (v - mx) ** 2), (q += (y[i] - my) ** 2)));
    return Math.max(0, s / Math.sqrt(p * q));
  };
  return part(0) * 0.5 + part(16) * 0.5;
}
/**
 * How well b can be mixed out of a, 0..1: tempo, key, beat, sound, energy, and whether both have a clear beat. Every
 * part counts, so one that is really wrong can't be made up for by the others.
 */
export function matchOf(a, b) {
  if (!a?.bpm || !b?.bpm) return null;
  const off = Math.abs(tempoRatio(a.bpm, b.bpm) - 1) * 100;
  const keys = keyDistance(a.camelot, b.camelot);
  const groove = sameGroove(a.groove, b.groove);
  const tone = a.tone && b.tone ? a.tone.reduce((s, v, i) => s + Math.abs(v - b.tone[i]), 0) : null;
  const parts = [
    [0.34, along(off, [[1, 1], [3, 0.97], [6, 0.82], [9, 0.55], [13, 0.25], [20, 0.06]])],
    [0.24, along(keys, [[1, 1], [1.5, 0.85], [2, 0.7], [3, 0.4], [5, 0.2]])],
    [0.16, groove == null ? 0.7 : 0.15 + 0.85 * groove],
    [0.08, tone == null ? 0.8 : along(tone, [[6, 1], [20, 0.75], [45, 0.4]])],
    [0.1, along(Math.abs((a.energy || 5) - (b.energy || 5)), [[1, 1], [2, 0.85], [4, 0.5], [7, 0.25]])],
    [0.08, along(Math.min(a.steady ?? 1, b.steady ?? 1), [[0.3, 0.25], [0.5, 0.6], [0.75, 1]])],
  ];
  return Math.exp(parts.reduce((s, [w, v]) => s + w * Math.log(v), 0));
}

/** How badly b follows a: 0 is a perfect mix, above 12 can't be beat-matched. */
export function mixCost(a, b) {
  if (!a?.bpm || !b?.bpm) return 6;
  const tempo = Math.abs(Math.log2(tempoRatio(a.bpm, b.bpm))) * 100; // about 1.4 per percent
  return tempo * 0.6 + (tempo > 17 ? 12 : 0) + Math.min(4, keyDistance(a.camelot, b.camelot)) + Math.abs((a.energy || 5) - (b.energy || 5)) * 0.4;
}

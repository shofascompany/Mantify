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
  djSongs[id] = { v: V, bpm: info.bpm, key: info.key, camelot: info.camelot, energy: info.energy, steady: info.steady };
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

/** How badly b follows a: 0 is a perfect mix, above 12 can't be beat-matched. */
export function mixCost(a, b) {
  if (!a?.bpm || !b?.bpm) return 6;
  const tempo = Math.abs(Math.log2(tempoRatio(a.bpm, b.bpm))) * 100; // about 1.4 per percent
  return tempo * 0.6 + (tempo > 17 ? 12 : 0) + Math.min(4, keyDistance(a.camelot, b.camelot)) + Math.abs((a.energy || 5) - (b.energy || 5)) * 0.4;
}

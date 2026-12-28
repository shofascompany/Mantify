// The DJ page's beat machine: 16 steps of drums that run along with whatever plays, exactly on its beat.
import { reactive, watch } from 'vue';
import { dj, onTick, beatNow, engineNow, startEngine, drum } from './dj.js';

const KEY = 'mantify.dj.beats';
export const ROWS = { kick: 'Kick', snare: 'Snare', clap: 'Clap', hat: 'Hi-hat', open: 'Open hat', shaker: 'Shaker', conga: 'Conga', log: 'Log drum' };
const NAMES = Object.keys(ROWS);
const LOUD = { kick: 0.85, snare: 0.6, clap: 0.6, hat: 0.4, open: 0.35, shaker: 0.45, conga: 0.55, log: 0.8 };

// kick / snare / clap / hat / open / shaker / conga / log
export const PATTERNS = {
  Amapiano: 'x...x...x...x... ................ ....x.......x... ................ ..x...x...x...x. x.xxx.xxx.xxx.xx ...x..x.....x..x ..x..x....xx..x.',
  Afrobeats: 'x.....x...x..... ...x..x....x..x. ................ x.x.x.x.x.x.x.x. ................ x.xxx.xxx.xxx.xx ..x....x..x....x ................',
  House: 'x...x...x...x... ................ ....x.......x... x.x.x.x.x.x.x.x. ..x...x...x...x. ................ ................ ................',
  Dancehall: 'x..x..x.x..x..x. ......x.......x. ................ x.x.x.x.x.x.x.x. ................ ................ ...x..x....x..x. ................',
  'Hip-hop': 'x......x..x..... ....x.......x... ................ x.x.x.x.x.x.x.x. ................ ................ ................ ................',
  Trap: 'x.....x...x..x.. ........x....... ........x....... x.xxx.x.xxx.xxxx ................ ................ ................ x.....x...x.....',
  Reggaeton: 'x...x...x...x... ...x..x....x..x. ................ x.x.x.x.x.x.x.x. ................ ................ ................ ................',
  Disco: 'x...x...x...x... ....x.......x... ....x.......x... x.x.x.x.x.x.x.x. ..x...x...x...x. ................ ..xx....x.xx.... ................',
  'Clap along': '................ ................ ....x.......x... ................ ................ ................ ................ ................',
};
const parse = (text) => Object.fromEntries(NAMES.map((n, i) => [n, [...text.split(' ')[i]].map((c) => c === 'x')]));

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
})();
export const beats = reactive({
  on: false,
  name: PATTERNS[saved.name] || saved.name === 'Mine' ? saved.name : 'Amapiano',
  grid: NAMES.every((n) => saved.grid?.[n]?.length === 16) ? saved.grid : parse(PATTERNS.Amapiano),
  loud: saved.loud ?? 0.8,
  swing: saved.swing ?? 0,
  bpm: saved.bpm ?? 112, // when no song plays
  step: -1, // lit in the grid
});
watch(
  () => [beats.name, beats.loud, beats.swing, beats.bpm, beats.grid],
  () => dj.away || localStorage.setItem(KEY, JSON.stringify({ name: beats.name, grid: beats.grid, loud: beats.loud, swing: beats.swing, bpm: beats.bpm })),
  { deep: true },
);

/** After showing another device's beats: this one's own again. */
export function reload() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY)) || {};
    Object.assign(beats, { on: false, step: -1, name: s.name || 'Amapiano', grid: s.grid || parse(PATTERNS.Amapiano), loud: s.loud ?? 0.8, swing: s.swing ?? 0, bpm: s.bpm ?? 112 });
  } catch {
    // unreadable: it stays as it is
  }
}

watch(() => beats.on, (on) => (dj.drumming = on)); // the Auto DJ leaves the drums to you

/** Its knobs: loud, swing, bpm. */
export function setBeat(k, v) {
  if (['loud', 'swing', 'bpm'].includes(k)) beats[k] = v;
}
export function choosePattern(name) {
  beats.name = name;
  beats.grid = parse(PATTERNS[name]);
}
export function clearPattern() {
  beats.name = 'Mine';
  for (const n of NAMES) beats.grid[n].fill(false);
}
export function toggleStep(name, i) {
  beats.grid[name][i] = !beats.grid[name][i];
  beats.name = 'Mine';
}
export async function toggleBeats() {
  if (beats.on) return stopBeats();
  if (!(await startEngine())) return;
  start = engineNow() + 0.1;
  last = null;
  beats.on = true;
}
export function stopBeats() {
  beats.on = false;
  beats.step = -1;
}

let start = 0;
let last = null; // the last step that was sent off
const AHEAD = 0.3; // seconds: steps are sent to the audio thread this early, so they land exactly
onTick(() => {
  if (!beats.on || dj.away) return;
  const now = engineNow();
  const song = beatNow();
  const len = song?.len || 60 / beats.bpm;
  const at = song ? song.beat : (now - start) / len;
  const pos = at * 4; // in steps
  beats.step = ((Math.floor(pos) % 16) + 16) % 16;
  const until = Math.floor(pos + (AHEAD / len) * 4);
  if (last == null || Math.abs(until - last) > 8) last = Math.ceil(pos) - 1; // the song jumped
  for (let s = last + 1; s <= until; s++) {
    const i = ((s % 16) + 16) % 16;
    const when = now + ((s - pos) / 4) * len + (i % 2 ? beats.swing * 0.33 * (len / 4) : 0);
    if (when < now - 0.02) continue; // the page was busy: better silent than late
    for (const n of NAMES) if (beats.grid[n][i]) drum(n, { at: Math.max(now, when), gain: LOUD[n] * beats.loud * (i % 4 ? 0.82 : 1) });
  }
  last = Math.max(last, until);
});

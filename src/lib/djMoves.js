// The book of pad mixes: a beat is drummed live from pieces of the songs themselves (their own kick, snare, hat and
// voice), and the next song comes in out of it. A mix is a way of playing, a groove and an ending: 8 x 16 x 4 = 512.
// Only the notes are written here, counted in beats; store/dj.js gives them to the audio clock.

// which: whose pieces are drummed (old, fresh or both). level: from which level on it is played (see LEVELS).
export const PLAYS = {
  stack: { name: 'Layer by layer', about: 'First only the kick of the next song, then its snare, then all of it, while the old song steps back', which: 'fresh', level: 0 },
  tune: { name: 'Pad melody', about: 'The clearest note of the next song is played as a little tune over the old one', which: 'fresh', level: 0 },
  pads: { name: 'Beat maker', about: 'A new beat is drummed from pieces of the next song, over the old one', which: 'fresh', level: 2 },
  rework: { name: 'Rebuilt beat', about: 'The old song is taken apart and drummed as a new beat, and the next song grows out of it', which: 'old', level: 1 },
  answer: { name: 'Call and answer', about: 'The old song asks, the pads answer with the next one', which: 'fresh', level: 2 },
  caught: { name: 'Caught sound', about: 'One sound of the old song is caught and repeated in a rhythm, until the next song takes over', which: 'old', level: 1 },
  duel: { name: 'Drum duel', about: 'Both songs are drummed at once: the kick of one, the snare and voice of the other', which: 'both', level: 3 },
  break: { name: 'Drum break', about: 'Only drums are left of the old song, and the voice of the next one calls in between', which: 'both', level: 3 },
};
// One bar in sixteenths (or in twelve parts: a swinging one). k kick, s snare, h hat, v voice or note.
// for: the tempos it feels right at. level: as above.
export const GROOVES = {
  floor: { name: 'Four to the floor', bar: 'k.h.s.h.k.h.s.v.', for: [115, 136], level: 0 },
  deep: { name: 'Deep walk', bar: 'k..hk.v.k..hk..v', for: [108, 126], level: 0 },
  half: { name: 'Half time', bar: 'k..h..h.s..h.v..', for: [60, 180], level: 0 },
  soul: { name: 'Soul pocket', bar: 'k.h.s..k.hk.s.v.', for: [70, 112], level: 0 },
  log: { name: 'Log walk', bar: 'k..v..k.h.v.k.vh', for: [106, 118], level: 1 },
  clave: { name: 'Afro clave', bar: 'k..s..k.h.s.v...', for: [92, 118], level: 1 },
  sway: { name: 'Island sway', bar: 'k..sh.s.k..sh.v.', for: [84, 108], level: 1 },
  boombap: { name: 'Head nod', bar: 'k.h.s.hk.kh.s.vh', for: [78, 104], level: 1 },
  shuffle: { name: 'Shuffle', bar: 'k.hs.hk.vs.h', for: [80, 130], level: 1 },
  twostep: { name: 'Two step', bar: 'k.h.s.h..vk.s.h.', for: [120, 142], level: 2 },
  samba: { name: 'Carnival', bar: 'k.hks.hkv.hks.kh', for: [96, 134], level: 2 },
  bounce: { name: 'Bounce', bar: 'k.k.s..kv.k.s.k.', for: [92, 130], level: 3 },
  breaks: { name: 'Breakbeat', bar: 'k.k.s..s.sk.s.vs', for: [90, 176], level: 3 },
  gallop: { name: 'Gallop', bar: 'k.hhk.vvs.hhk.vv', for: [118, 150], level: 4 },
  trap: { name: 'Rattle', bar: 'k.hhh.hks.hhvhvh', for: [64, 160], level: 4 },
  storm: { name: 'Triplet storm', bar: 'kvhsvhkvksvv', for: [90, 150], level: 5 },
};
// runs: the next song already plays underneath for the last beats, so there is no gap at all (needs two songs with
// one beat). quiet: beats of near silence before it lands.
export const ENDS = {
  melt: { name: 'Slow melt', about: 'the next song slowly rises under the beat, until only it is left', runs: true, quiet: 0, level: 0 },
  open: { name: 'Open up', about: 'the next song runs along thin, then opens with all its bass', runs: true, quiet: 0, level: 1 },
  gap: { name: 'Stop and land', about: 'one beat of silence, and it lands (only when you choose it)', quiet: 1, level: 2 },
  climb: { name: 'Roll and land', about: 'a last roll that climbs, half a beat of silence, and it lands (only when you choose it)', quiet: 0.5, level: 3 },
};
export const HOW_MANY = Object.keys(PLAYS).length * Object.keys(GROOVES).length * Object.keys(ENDS).length;
export const padName = ({ play, groove, end }) => `${PLAYS[play].name}: ${GROOVES[groove].name}, ${ENDS[end].name.toLowerCase()}`;

// ---------- the levels ----------
/**
 * How far the Auto DJ goes. as: the way of the three basic nights it works like. share: how often a mix is a
 * showpiece or a pad mix, right after one, one mix later, and after that. rank: which pad mixes it may play.
 * stay: how long songs stay (1: a minute and a half). around: how often something happens around a mix.
 * mix: about how many seconds a mix takes. loud: the sounds. word: shouts. joy: a horn or a crowd. rise: how strongly the energy goes up and down.
 */
export const LEVELS = {
  chill: { as: 'smooth', rank: 0, share: [0, 0, 0], mix: 48, stay: 1.6, around: 0.15, loud: 0.1, word: 0, joy: 0, rise: 0.2 },
  smooth: { as: 'smooth', rank: 1, share: [0, 0, 0.06], mix: 42, stay: 1.25, around: 0.35, loud: 0.18, word: 0.05, joy: 0, rise: 0.4 },
  groove: { as: 'club', rank: 2, share: [0.03, 0.12, 0.25], mix: 38, stay: 1.1, around: 0.65, loud: 0.27, word: 0.12, joy: 0, rise: 0.7 },
  club: { as: 'club', rank: 3, share: [0.08, 0.22, 0.4], mix: 34, stay: 1, around: 0.9, loud: 0.36, word: 0.25, joy: 0, rise: 1 },
  party: { as: 'club', rank: 4, share: [0.2, 0.4, 0.6], mix: 28, stay: 0.9, around: 1, loud: 0.43, word: 0.35, joy: 0.08, rise: 1.1 },
  wild: { as: 'wild', rank: 5, share: [0.35, 0.55, 0.75], mix: 24, stay: 0.8, around: 1, loud: 0.5, word: 0.45, joy: 0.15, rise: 1.2 },
  extreme: { as: 'wild', rank: 6, share: [0.6, 0.75, 0.88], mix: 18, stay: 0.6, around: 1, loud: 0.55, word: 0.45, joy: 0.25, rise: 1.5 },
};
/** A whole night: warm, up, over the top, a breath, and up again. */
const NIGHT = ['smooth', 'groove', 'groove', 'club', 'club', 'party', 'wild', 'extreme', 'party', 'groove', 'club', 'party', 'wild', 'extreme', 'wild', 'club'];
export const levelOf = (feel, songs = 0) => (feel === 'night' ? NIGHT[Math.max(0, songs - 1) % NIGHT.length] : LEVELS[feel] ? feel : 'club');

// ---------- writing one ----------
/** A bar of a groove as [{ x (beats), s }]. */
function read(bar) {
  const step = 4 / bar.length;
  return [...bar].map((s, i) => ({ x: i * step, s })).filter((q) => q.s !== '.');
}
/**
 * The notes of a pad mix that is n beats long (16 or 32).
 * tune: the steps a note may take (half steps), for the melody.
 * -> { old, fresh: [{ x, s, pitch, long }] or null (nobody drums on that song), run: the beat from which the next song
 *      plays on, f, b: [[beat, level, glide]] the levels of the two, swap: the beat on which the bass changes hands }
 */
export function writePads({ play, groove, end }, n, tune = [0, 3, 5, 7]) {
  const { which } = PLAYS[play];
  const { runs, quiet } = ENDS[end];
  const bar = read(GROOVES[groove].bar);
  const bars = n / 4;
  const over = n >= 32 ? 16 : 8; // so many beats the next song already runs underneath
  const run = runs ? n - over : n;
  // Who drums until when. (What comes in can't be drummed on any more; the old one goes on until the end.)
  const until = { old: end === 'open' ? n : runs ? n - 1 : n - quiet, fresh: runs ? n - over : n - quiet };
  const old = [];
  const fresh = [];
  let notes = 0;
  /** One hit; part: how far the mix is, 0 1 2 3. */
  const put = (list, x, s, pitch = 0) => list.push({ x, s, pitch });
  for (let b = 0; b < bars; b++) {
    // Sparse, whole, with a twist, and out: the ear never gets the same bar too often.
    const own = which === 'fresh' && runs ? bars - over / 4 : bars; // the bars there are for it
    const part = Math.min(3, Math.floor((b / own) * 4));
    if (b >= own) break;
    const last = b === bars - 1;
    for (const { x, s } of bar) {
      const t = b * 4 + x;
      if (last && end === 'climb' && x >= 2) continue; // (the roll comes here)
      const first = part === 0;
      if (play === 'stack') {
        if (first && s !== 'k') continue;
        if (part === 1 && s !== 'k' && s !== 's') continue;
        put(fresh, t, s);
      } else if (play === 'tune') {
        if (first && x % 1) continue;
        const k = notes++;
        put(fresh, t, 'v', tune[(k * 2 + (part === 2 ? 1 : 0) + (s === 's' ? 1 : 0)) % tune.length]);
      } else if (play === 'pads') {
        if (first && s === 'h') continue;
        put(fresh, t, part === 2 && x === 3 && s !== 'v' ? 'v' : s);
      } else if (play === 'answer') {
        // Two beats each, and from the middle on one beat each.
        const mine = part < 2 ? x >= 2 : x % 2 >= 1;
        if (mine) put(fresh, t, s === 'h' ? 'v' : s);
      } else if (play === 'rework') {
        if (first && s === 'h') continue;
        put(old, t, part === 2 && s === 'h' ? 'v' : s);
      } else if (play === 'caught') {
        if (first && s === 'h') continue;
        put(old, t, 'v', part === 2 ? 2 : part === 3 ? 4 : 0);
      } else if (play === 'duel') {
        if (s === 'k' || (first && s === 'h')) put(old, t, s);
        else if (!(first && s === 'v')) put(fresh, t, s);
      } else if (play === 'break') {
        if (s === 'v') put(fresh, t, 'v');
        else if (!(first && s === 's' && x < 2)) put(old, t, s === 'v' ? 'h' : s);
      }
    }
  }
  if (end === 'climb') {
    // Quarters, then eighths of a beat, each a step higher. It ends by itself.
    const list = which === 'fresh' ? fresh : old;
    const s = play === 'tune' || play === 'caught' ? 'v' : 's';
    const steps = [0, 0.25, 0.5, 0.75, 1, 1.125, 1.25, 1.375];
    steps.forEach((x, k) => put(list, n - 2 + x, s, k));
  }
  const tidy = (list, stop) => {
    const all = list.filter((q) => q.x < stop - 0.05).sort((a, b) => a.x - b.x);
    // Every piece ends before the next one of the same song begins. Over a song that plays on they are short and dry;
    // where the pieces are all there is, each one rings until the next, so there is never a hole.
    const most = list === old ? 4 : 1;
    all.forEach((q, i) => {
      const room = Math.min(list === old || q.s === 'v' ? most : 0.5, (all[i + 1]?.x ?? stop) - q.x);
      q.long = list === old ? room * 0.99 : room * 0.94;
    });
    return all;
  };
  // ---------- the levels ----------
  const f = [[0, 1]];
  const b = [];
  const drumsNew = which !== 'old';
  if (drumsNew) b.push([0, play === 'stack' || play === 'tune' ? 0.6 : 0.8, 0.02], [n / 4, 0.92, 0.1]);
  if (play === 'answer') {
    for (let x = 0; x < (runs ? n - over : n - 4); ) {
      const step = x < n / 2 ? 2 : 1;
      f.push([x, 1, 0.012], [x + step, 0.3, 0.012]);
      x += step * 2;
    }
    if (runs) f.push([n - over, 0.95, 0.05]);
  } else if (which === 'fresh') f.push([n / 2, 0.85, 0.2]);
  if (end === 'melt') {
    const s = over / 8;
    for (let k = 0; k < over; k++) b.push([n - over + k, 0.35 + Math.min(0.65, (0.8 * k) / over), 0.2]);
    for (let k = 0; k <= 10; k++) f.push([n - (5 - k / 2) * s, 0.97 * Math.cos((k / 10) * 1.45), 0.2]);
  } else if (end === 'open') {
    b.push([n - over, 0.5, 0.2], [n - over / 2, 0.75, 0.3], [n - 1, 1, 0.25]);
    f.push([n - over / 2, 0.92, 0.3]);
  } else {
    f.push([n - 4, 0.75, 0.05], [n - quiet, 0, 0.012]);
    b.push([n - quiet, 0, 0.012], [n - 0.02, 1, 0.003]);
  }
  const order = (list) => list.map((q, i) => [q, i]).sort(([p, i], [q, j]) => p[0] - q[0] || i - j).map(([q]) => q);
  return { old: which === 'fresh' ? null : tidy(old, until.old), fresh: tidy(fresh, until.fresh), run, f: order(f), b: order(b), swap: end === 'melt' ? n - over / 2 : end === 'open' ? n : null };
}

const pick = (list) => {
  let r = Math.random() * list.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of list) if ((r -= w) <= 0) return k;
  return list.at(-1)[0];
};
/**
 * Chooses one. want: { play, groove, end } ('' or missing: free). rank: of the level. bpm. together: the two songs
 * share one beat. keys: how far their keys are apart. can: { old, fresh } what there is to play with: { note }.
 * recent: the last ones, newest last.
 */
export function choosePads({ want = {}, rank = 3, bpm = 110, together = true, keys = 0, note = true, soft = false, recent = [] }) {
  const stale = (kind, k) => recent.reduce((w, x, i) => (x[kind] === k ? w * (i === recent.length - 1 ? 0.04 : 0.3) : w), 1);
  const choose = (all, kind, fits) => {
    if (all[want[kind]] && (kind !== 'end' || together || !all[want[kind]].runs)) return want[kind];
    const list = Object.entries(all).map(([k, x]) => [k, fits(k, x) * stale(kind, k)]).filter(([, w]) => w > 0);
    return pick(list);
  };
  const play = choose(PLAYS, 'play', (k, x) => (x.level > rank ? 0 : (k === 'tune' && (!note || keys > 3)) || (k === 'caught' && !note) ? 0.05 : rank > 3 && x.level > 1 ? 1.8 : 1));
  const groove = choose(GROOVES, 'groove', (k, x) => {
    if (x.level > rank) return 0;
    const off = Math.max(0, x.for[0] - bpm, bpm - x.for[1]);
    return (1 / (1 + off / 6)) * (120 / (60 + x.for[1] - x.for[0])) * (x.level >= rank - 2 ? 1.5 : 1);
  });
  const end = choose(ENDS, 'end', (k, x) => ((x.runs && !together) || (soft && !x.runs) ? 0 : x.level > rank && (together || x.quiet !== 1) ? 0 : x.runs && keys > 3 ? 0.4 : { melt: rank < 3 ? 3 : rank > 4 ? 0.6 : 1.2, open: 1.6, gap: 1.4, climb: rank > 4 ? 2.2 : 1.2 }[k]));
  return { play, groove, end };
}

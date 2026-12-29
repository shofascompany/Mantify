// Listens to a whole song and works out what a DJ needs: tempo, where the beats and bars fall, the
// musical key, how loud and energetic it is, where the intro ends and the outro starts, and the picture
// of its sound (bass, middle, treble). Runs in a worker (analyze.worker.js), so the app stays smooth.

const WAVE_RATE = 150; // columns of the picture per second
const KEYS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
// The "Camelot" number of each key: neighbours on this wheel sound good together.
const CAMELOT_MAJOR = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const CAMELOT_MINOR = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];
// How much each note belongs to a major / minor key (Krumhansl and Kessler's listening tests).
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function makeFft(n) {
  const cos = new Float32Array(n / 2);
  const sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  const rev = new Uint32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  return (re, im) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        const a = re[i];
        re[i] = re[j];
        re[j] = a;
        const b = im[i];
        im[i] = im[j];
        im[j] = b;
      }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tr = re[l] * cos[k] + im[l] * sin[k];
          const ti = im[l] * cos[k] - re[l] * sin[k];
          re[l] = re[j] - tr;
          im[l] = im[j] - ti;
          re[j] += tr;
          im[j] += ti;
        }
      }
    }
  };
}
const hann = (n) => Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

/** The picture: for each column, how much bass, middle and treble there is (0..255 each). */
function picture(mono, sr) {
  const k = mono instanceof Int16Array ? 1 / 32768 : 1;
  const cols = Math.ceil((mono.length / sr) * WAVE_RATE);
  const out = new Uint8Array(cols * 3);
  const a1 = 1 - Math.exp((-2 * Math.PI * 180) / sr);
  const a2 = 1 - Math.exp((-2 * Math.PI * 2500) / sr);
  let lo = 0;
  let lm = 0;
  let i = 0;
  for (let c = 0; c < cols; c++) {
    const end = Math.min(mono.length, Math.round(((c + 1) * sr) / WAVE_RATE));
    let b = 0;
    let m = 0;
    let t = 0;
    for (; i < end; i++) {
      const x = mono[i] * k;
      lo += (x - lo) * a1;
      lm += (x - lm) * a2;
      const mid = lm - lo;
      const hi = x - lm;
      if (lo > b) b = lo;
      else if (-lo > b) b = -lo;
      if (mid > m) m = mid;
      else if (-mid > m) m = -mid;
      if (hi > t) t = hi;
      else if (-hi > t) t = -hi;
    }
    out[c * 3] = Math.min(255, b * 330);
    out[c * 3 + 1] = Math.min(255, m * 300);
    out[c * 3 + 2] = Math.min(255, t * 420);
  }
  return out;
}

/** How suddenly the sound gets louder at each moment, overall and in the bass: peaks are hits. */
function* onsets(x, sr) {
  const n = 512;
  const hop = 128;
  const fft = makeFft(n);
  const win = hann(n);
  const frames = Math.max(0, Math.floor((x.length - n) / hop));
  const all = new Float32Array(frames);
  const bass = new Float32Array(frames);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  let last = new Float32Array(n / 2);
  let mag = new Float32Array(n / 2);
  const split = Math.max(2, Math.round((160 * n) / sr));
  // Two frames per transform (one in each half of the complex input) saves half the work.
  for (let f = 0; f < frames; f += 2) {
    if (f % 1500 === 1498) yield;
    const o = f * hop;
    const second = f + 1 < frames;
    for (let i = 0; i < n; i++) {
      re[i] = x[o + i] * win[i];
      im[i] = second ? x[o + hop + i] * win[i] : 0;
    }
    fft(re, im);
    for (let part = 0; part < (second ? 2 : 1); part++) {
      let sum = 0;
      let low = 0;
      for (let k = 1; k < n / 2; k++) {
        const r1 = re[k];
        const i1 = im[k];
        const r2 = re[n - k];
        const i2 = im[n - k];
        const a = part ? i1 + i2 : r1 + r2;
        const b = part ? r2 - r1 : i1 - i2;
        const v = Math.log1p(20 * Math.sqrt(a * a + b * b));
        mag[k] = v;
        const d = v - last[k];
        if (d > 0) {
          sum += d;
          if (k <= split) low += d;
        }
      }
      all[f + part] = sum + low * 4; // the kick drum says most about the beat
      bass[f + part] = low;
      [last, mag] = [mag, last];
    }
  }
  return { all, bass, rate: sr / hop, lead: n / 2 / sr + 0.01 };
}

/** Takes the slow changes out, so only the hits stand out. */
function sharpen(x, rate) {
  const w = Math.round(rate * 0.4);
  const out = new Float32Array(x.length);
  let sum = 0;
  for (let i = -w; i < x.length; i++) {
    if (i + w < x.length) sum += x[i + w];
    if (i - w - 1 >= 0) sum -= x[i - w - 1];
    if (i >= 0) out[i] = Math.max(0, x[i] - sum / (Math.min(x.length - 1, i + w) - Math.max(0, i - w) + 1));
  }
  return out;
}

function* tempo(flux, bass, rate) {
  // 1. Roughly: how well does the song match itself, moved by one beat (and two, and four)?
  const minLag = Math.floor((60 / 200) * rate);
  const maxLag = Math.ceil((60 / 60) * rate);
  const ac = new Float32Array(maxLag * 4 + 2);
  const step = Math.max(1, Math.floor(flux.length / 24000));
  for (let lag = minLag; lag < ac.length; lag++) {
    if (!(lag % 24)) yield;
    let s = 0;
    for (let i = 0; i + lag < flux.length; i += step) s += flux[i] * flux[i + lag];
    ac[lag] = s / Math.max(1, flux.length - lag);
  }
  const at = (l) => {
    const i = Math.floor(l);
    return ac[i] + (ac[i + 1] - ac[i]) * (l - i) || 0;
  };
  let best = { bpm: 120, score: -1 };
  for (let bpm = 62; bpm <= 198; bpm += 0.5) {
    const lag = (60 / bpm) * rate;
    const taste = Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.75) ** 2); // most music is 80 to 150
    const score = (at(lag) + 0.6 * at(lag * 2) + 0.3 * at(lag * 3) + 0.5 * at(lag * 4)) * taste;
    if (score > best.score) best = { bpm, score };
  }
  // 2. Exactly: the tempo whose beats line up with the hits from the first minute to the last.
  const power = (bpm) => {
    let total = 0;
    for (const [h, w] of [[1, 1], [2, 0.7], [4, 0.4]]) {
      const turn = (2 * Math.PI * h * bpm) / 60 / rate;
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      let pr = 1;
      let pi = 0;
      let re = 0;
      let im = 0;
      for (let i = 0; i < flux.length; i++) {
        re += flux[i] * pr;
        im += flux[i] * pi;
        const t = pr * c - pi * s;
        pi = pr * s + pi * c;
        pr = t;
        if (!(i & 2047)) {
          const m = Math.hypot(pr, pi);
          pr /= m;
          pi /= m;
        }
      }
      total += w * Math.hypot(re, im);
    }
    return total;
  };
  let centre = best.bpm;
  for (const [span, inc] of [[1.6, 0.1], [0.12, 0.01]]) {
    let top = { b: centre, p: -1 };
    for (let b = centre - span; b <= centre + span + 1e-6; b += inc) {
      const p = power(b);
      yield;
      if (p > top.p) top = { b, p };
    }
    centre = top.b;
  }
  // Songs whose drums fall in groups of three (Afrobeats does it all the time) fool step 1: it finds the
  // groups instead of the beat. The bars tell: the right tempo is the one whose bars repeat.
  const same = (x, lag) => {
    let best = 0;
    for (let l = Math.round(lag) - 2; l <= Math.round(lag) + 2; l++) {
      let s = 0;
      for (let i = 0; i + l < x.length; i += 2) s += x[i] * x[i + l];
      best = Math.max(best, s / Math.max(1, x.length - l));
    }
    let own = 1e-9;
    for (let i = 0; i < x.length; i += 2) own += x[i] * x[i];
    return best / (own / x.length);
  };
  const bar = (bpm) => same(flux, (240 / bpm) * rate) + same(bass, (240 / bpm) * rate);
  yield;
  const mine = bar(centre);
  let better = { bpm: centre, s: mine * 1.35 };
  for (const r of [3 / 4, 4 / 3, 2 / 3, 3 / 2]) {
    const bpm = centre * r;
    if (bpm < 62 || bpm > 190) continue;
    yield;
    const s = bar(bpm);
    if (s > better.s) better = { bpm, s };
  }
  if (better.bpm !== centre) {
    // Exactly: how far apart the same bar is one, two, four... bars later. Each step is twice as precise.
    let lag = (240 / better.bpm) * rate;
    for (let m = 1; m <= 16 && lag * m < flux.length / 2; m *= 2) {
      const at = (l) => {
        let s = 0;
        for (let i = 0; i + l < flux.length; i++) s += flux[i] * flux[i + l] + bass[i] * bass[i + l];
        return s / (flux.length - l);
      };
      const mid = Math.round(lag * m);
      const reach = m === 1 ? Math.ceil(lag * 0.012) : 3;
      const s = [];
      for (let l = mid - reach - 1; l <= mid + reach + 1; l++) {
        s.push(at(l));
        yield;
      }
      let k = 1;
      for (let i = 1; i < s.length - 1; i++) if (s[i] > s[k]) k = i;
      const bend = s[k - 1] - 2 * s[k] + s[k + 1];
      const between = bend < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (s[k - 1] - s[k + 1])) / bend)) : 0;
      lag = (mid - reach - 1 + k + between) / m;
    }
    centre = (240 / lag) * rate;
  }
  // Made on a computer: a whole number, if the song agrees.
  const whole = Math.round(centre);
  if (Math.abs(centre - whole) < 0.035 && power(whole) > power(centre) * 0.985) centre = whole;
  return centre;
}

/** Where the first beat falls (seconds), and which of the four beats starts the bar. */
function beatGrid(flux, bass, rate, lead, bpm) {
  const period = (60 / bpm) * rate;
  const sumAt = (x, first, gap) => {
    let s = 0;
    for (let p = first; p < x.length - 1; p += gap) {
      const i = Math.floor(p);
      s += Math.max(x[i], x[i + 1], i ? x[i - 1] : 0);
    }
    return s;
  };
  let top = { o: 0, s: -1 };
  for (let o = 0; o < period; o += 0.5) {
    const s = sumAt(flux, o, period);
    if (s > top.s) top = { o, s };
  }
  let bar = { k: 0, s: -1 };
  for (let k = 0; k < 4; k++) {
    const s = sumAt(bass, top.o + k * period, period * 4);
    if (s > bar.s) bar = { k, s };
  }
  const beat = 60 / bpm;
  let first = top.o / rate + lead;
  while (first - beat >= 0) first -= beat;
  const downbeat = (((top.o / rate + lead + bar.k * beat) % (beat * 4)) + beat * 4) % (beat * 4);
  return { first, downbeat };
}

/**
 * Walks through the song and checks where its hits really are against the grid. Corrects a grid that slowly
 * runs away, and tells how steady the song is (1: like a machine, 0: a band that breathes).
 */
function follow(flux, rate, lead, bpm, downbeat) {
  const beat = (60 / bpm) * rate;
  const size = 16;
  const start = (downbeat - lead) * rate;
  const spots = [];
  const reach = Math.floor(beat * 0.25);
  for (let b = 0; start + (b + size) * beat < flux.length - reach - 2; b += size) {
    let top = { o: 0, s: 0 };
    let total = 0;
    for (let o = -reach; o <= reach; o++) {
      let s = 0;
      for (let k = 0; k < size; k++) {
        const i = Math.round(start + (b + k) * beat + o);
        if (i > 0) s += flux[i];
      }
      total += s;
      if (s > top.s) top = { o, s };
    }
    const clear = top.s / (total / (2 * reach + 1) || 1);
    if (clear > 2) spots.push({ t: (b + size / 2) * beat, o: top.o });
  }
  if (spots.length < 4) return { bpm, shift: 0, steady: spots.length ? 0.5 : 0 };
  const median = (list) => [...list].sort((x, y) => x - y)[Math.floor(list.length / 2)];
  // The straight line most of the spots lie on (Theil-Sen: a few wrong ones don't matter).
  const slopes = [];
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) slopes.push((spots[j].o - spots[i].o) / (spots[j].t - spots[i].t));
  let slope = median(slopes);
  const ends = spots.at(-1).t - spots[0].t;
  if (Math.abs(slope * ends) < 0.012 * rate) slope = 0; // under 12 ms over the whole song: it was right
  const shift = median(spots.map((s) => s.o - slope * s.t));
  const near = spots.filter((s) => Math.abs(s.o - slope * s.t - shift) < Math.max(0.05 * beat, 0.02 * rate)).length;
  return { bpm: bpm / (1 + slope), shift: shift / rate, steady: near / spots.length };
}

function musicalKey(x, sr) {
  const n = 4096;
  const fft = makeFft(n);
  const win = hann(n);
  const chroma = new Float64Array(12);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const note = new Int8Array(n / 2).fill(-1);
  for (let k = 1; k < n / 2; k++) {
    const hz = (k * sr) / n;
    if (hz > 100 && hz < 2000) note[k] = ((Math.round(12 * Math.log2(hz / 261.626)) % 12) + 12) % 12;
  }
  const hop = Math.max(n, Math.floor(x.length / 500));
  for (let o = 0; o + n < x.length; o += hop) {
    for (let i = 0; i < n; i++) {
      re[i] = x[o + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    const one = new Float64Array(12);
    let max = 0;
    for (let k = 2; k < n / 2 - 1; k++) {
      if (note[k] < 0) continue;
      const p = re[k] * re[k] + im[k] * im[k];
      // Only peaks: the tones, not the noise between them.
      if (p < re[k - 1] ** 2 + im[k - 1] ** 2 || p < re[k + 1] ** 2 + im[k + 1] ** 2) continue;
      one[note[k]] += Math.sqrt(p);
    }
    for (const v of one) max = Math.max(max, v);
    if (max > 0) for (let i = 0; i < 12; i++) chroma[i] += one[i] / max;
  }
  const mean = chroma.reduce((a, b) => a + b, 0) / 12;
  const fit = (profile, root) => {
    const pm = profile.reduce((a, b) => a + b, 0) / 12;
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 0; i < 12; i++) {
      const a = chroma[(i + root) % 12] - mean;
      const b = profile[i] - pm;
      num += a * b;
      da += a * a;
      db += b * b;
    }
    return num / Math.sqrt(da * db || 1);
  };
  let top = { s: -2, name: '', camelot: '' };
  for (let r = 0; r < 12; r++) {
    const a = fit(MAJOR, r);
    const b = fit(MINOR, r);
    if (a > top.s) top = { s: a, name: KEYS[r], camelot: CAMELOT_MAJOR[r] };
    if (b > top.s) top = { s: b, name: `${KEYS[r]}m`, camelot: CAMELOT_MINOR[r] };
  }
  return top.s > 0.2 ? { key: top.name, camelot: top.camelot } : { key: '', camelot: '' };
}

/** Bar by bar: where the full sound begins, where it ends, and where it jumps up the most. */
function structure(x, sr, duration, bpm, downbeat) {
  const bar = 240 / bpm;
  const bars = Math.max(1, Math.floor((duration - downbeat) / bar));
  const level = new Float32Array(bars);
  const a = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  let bass = 0;
  for (let b = 0; b < bars; b++) {
    const from = Math.floor((downbeat + b * bar) * sr);
    const to = Math.min(x.length, Math.floor((downbeat + (b + 1) * bar) * sr));
    let s = 0;
    for (let i = from; i < to; i++) {
      bass += (x[i] - bass) * a;
      s += x[i] * x[i] * 0.25 + bass * bass * 3; // a song is in full swing once the bass is there
    }
    level[b] = Math.sqrt(s / Math.max(1, to - from));
  }
  const sorted = [...level].sort((a, b) => a - b);
  const full = sorted[Math.floor(sorted.length * 0.7)] || 0;
  let from = 0;
  while (from < bars * 0.35 && level[from] < full * 0.62) from++;
  let to = bars;
  while (to > bars * 0.6 && level[to - 1] < full * 0.62) to--;
  let drop = { b: 0, s: 0 };
  for (let b = 4; b < bars - 8; b++) {
    const before = (level[b - 1] + level[b - 2] + level[b - 3] + level[b - 4]) / 4;
    const after = (level[b] + level[b + 1] + level[b + 2] + level[b + 3]) / 4;
    if (after - before > drop.s) drop = { b, s: after - before };
  }
  const time = (b) => downbeat + b * bar;
  // Good moments to leave: a new part begins there (counted in groups of eight bars from where the song
  // gets going). quiet: how much the sound steps back at that point; a mix fits best where it does.
  const mean = (a, b) => {
    let s = 0;
    for (let i = Math.max(0, a); i < Math.min(bars, b); i++) s += level[i];
    return s / Math.max(1, Math.min(bars, b) - Math.max(0, a));
  };
  const exits = [];
  for (let b = from + 8; b < bars - 4; b += 8) {
    const before = mean(b - 4, b);
    const after = mean(b, b + 4);
    const step = Math.abs(after - before) / (full || 1);
    exits.push({ t: time(b), up: Math.round(((after - before) / (full || 1)) * 100) / 100, score: Math.round((step + (after < before ? step * 0.6 : 0) + 0.12) * 100) / 100 });
  }
  return { introEnd: time(from), outroStart: Math.min(duration, time(to)), drop: drop.s > full * 0.12 ? time(drop.b) : null, exits };
}

/**
 * What people remember of a song: where its hook begins (the part that comes back most, and loudest), the tune of
 * its first bars, and the clearest single hit in the song (to play another song's tune with).
 */
function* memory(x, sr, duration, bpm, downbeat, introEnd) {
  const half = 30 / bpm; // seconds: half a beat
  const n = 2048;
  const fft = makeFft(n);
  const win = hann(n);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const count = Math.max(0, Math.floor((duration - downbeat - n / sr) / half));
  const notes = new Float32Array(count * 12);
  const pitch = new Int8Array(count); // the note on top (MIDI), 0: none is clear
  const clear = new Float32Array(count); // how clear it is, 0..1
  const loud = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    if (k % 60 === 59) yield;
    // (just after the hit: there the tone stands, not the drum)
    const o = Math.min(x.length - n, Math.floor((downbeat + k * half + Math.min(0.06, half * 0.2)) * sr));
    let e = 0;
    for (let i = 0; i < n; i++) {
      const v = x[o + i];
      e += v * v;
      re[i] = v * win[i];
      im[i] = 0;
    }
    loud[k] = Math.sqrt(e / n);
    fft(re, im);
    const at = new Float32Array(49); // MIDI 48..96, its overtones counted in
    let all = 0;
    const size = (b) => Math.hypot(re[b], im[b]);
    let peak = 0;
    for (let b = 24; b < 300; b++) peak = Math.max(peak, size(b));
    for (let b = 18; b < 420; b++) {
      const v = size(b);
      if (v < peak * 0.22 || v < size(b - 1) || v < size(b + 1)) continue; // (only what stands out)
      // The exact place of the top, between two steps.
      const l = Math.log(size(b - 1) + 1e-9);
      const c = Math.log(v + 1e-9);
      const r = Math.log(size(b + 1) + 1e-9);
      const hz = ((b + (0.5 * (l - r)) / (l - 2 * c + r || 1)) * sr) / n;
      const m = Math.round(69 + 12 * Math.log2(hz / 440));
      notes[k * 12 + (((m % 12) + 12) % 12)] += v;
      all += v;
      for (const [down, w] of [[0, 1], [12, 0.5], [19, 0.3]]) if (m - down >= 48 && m - down <= 96) at[m - down - 48] += v * w;
    }
    let top = 0;
    for (let i = 1; i < 49; i++) if (at[i] > at[top]) top = i;
    clear[k] = all ? Math.min(1, at[top] / all) : 0;
    pitch[k] = clear[k] > 0.28 ? 48 + top : 0;
    let sum = 1e-9;
    for (let i = 0; i < 12; i++) sum += notes[k * 12 + i] ** 2;
    for (let i = 0; i < 12; i++) notes[k * 12 + i] /= Math.sqrt(sum);
  }
  yield;
  // The hook: eight bars... four of them are enough to know it by. How well does each group fit the others?
  const bars = Math.floor(count / 8);
  const size = 4;
  const mean = new Float32Array(12);
  for (let k = 0; k < count; k++) for (let i = 0; i < 12; i++) mean[i] += notes[k * 12 + i] / count;
  const alike = (a, b) => {
    let s = 0;
    let p = 1e-9;
    let q = 1e-9;
    for (let k = 0; k < size * 8; k++) for (let i = 0; i < 12; i++) {
      const u = notes[(a * 8 + k) * 12 + i] - mean[i];
      const v = notes[(b * 8 + k) * 12 + i] - mean[i];
      s += u * v;
      p += u * u;
      q += v * v;
    }
    return s / Math.sqrt(p * q);
  };
  const level = (a) => {
    let s = 0;
    for (let k = a * 8; k < (a + size) * 8; k++) s += loud[k];
    return s / (size * 8);
  };
  const first = Math.max(0, Math.round((introEnd - downbeat) / (8 * half)));
  let most = 1e-9;
  for (let a = 0; a + size <= bars; a += size) most = Math.max(most, level(a));
  let hook = null;
  for (let a = first % size; a + size <= bars; a += size) {
    const t = downbeat + a * 8 * half;
    if (t < introEnd - 0.1 || t > duration * 0.6 || duration - t < 60) continue;
    let again = 0;
    for (let c = first % size; c + size <= bars; c += size) if (Math.abs(c - a) >= size) again += Math.max(0, alike(a, c) - 0.3);
    if (!((a - first) % 16)) yield;
    const score = (again / Math.max(4, bars / size)) * (level(a) / most) ** 2;
    if (!hook || score > hook.score * 1.12) hook = { t, score, bar: a }; // (the first time it comes, unless a later one is clearly better)
  }
  // Its tune: eight beats, a note every half beat.
  let tune = null;
  if (hook) {
    const list = [];
    let sure = 0;
    for (let k = 0; k < 16; k++) {
      const j = hook.bar * 8 + k;
      const last = list.at(-1);
      sure += clear[j] / 16;
      if (!pitch[j]) continue;
      if (last && last.note === pitch[j] && last.at + last.long === k / 2 && loud[j] < loud[j - 1] * 1.15) last.long += 0.5;
      else list.push({ at: k / 2, long: 0.5, note: pitch[j] });
    }
    const kinds = new Set(list.map((q) => q.note % 12)).size;
    tune = { list, sure: Math.round(sure * 100) / 100, kinds };
  }
  // The clearest hit: one note that stands out, loud, right on a beat.
  let stab = null;
  for (let k = 8; k < count - 8; k += 2) {
    if (!pitch[k]) continue;
    const held = pitch[k + 1] === pitch[k] ? 1.2 : 1;
    const s = clear[k] * held * Math.min(1, loud[k] / most) ** 0.7;
    if (!stab || s > stab.s) stab = { t: downbeat + k * half, note: pitch[k], s };
  }
  return { hook: hook && { t: hook.t, score: Math.round(hook.score * 100) / 100 }, tune, stab: stab && { ...stab, s: Math.round(stab.s * 100) / 100 } };
}

/**
 * The song's own drum kit: where its kick, its snare and its hat stand out best (seconds), for drumming on the pads.
 * x: the song at sr. Each is taken from the place in the bar where it belongs, once the song has got going.
 */
function* drumsOf(x, sr, duration, bpm, downbeat, introEnd) {
  const half = 30 / bpm;
  const n = 512;
  const fft = makeFft(n);
  const win = hann(n);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const best = { k: null, s: null, h: null };
  const reach = Math.round(0.035 * sr);
  const step = Math.round(0.004 * sr);
  const last = Math.floor((Math.min(duration, introEnd + 150) - downbeat) / half) - 4;
  for (let q = Math.max(4, Math.floor((introEnd - downbeat) / half)), c = 0; q < last; q++, c++) {
    if (c % 80 === 79) yield;
    const o = Math.round((downbeat + q * half) * sr);
    if (o < reach + step * 3 || o + reach + n + step >= x.length) continue;
    // The hit itself: where the sound jumps up most.
    let at = o;
    let jump = 0;
    let before = 1e-9;
    for (let i = o - reach - step * 2; i < o + reach; i += step) {
      let e = 0;
      for (let j = i; j < i + step; j++) e += x[j] * x[j];
      if (e - before > jump) [jump, at] = [e - before, i];
      before = before * 0.6 + e * 0.4;
    }
    for (let i = 0; i < n; i++) {
      re[i] = x[at + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    let low = 0;
    let mid = 0;
    let high = 0;
    for (let b = 1; b < n / 2; b++) {
      const e = re[b] * re[b] + im[b] * im[b];
      const hz = (b * sr) / n;
      if (hz < 160) low += e;
      else if (hz < 1800) mid += e;
      else high += e;
    }
    const all = low + mid + high + 1e-9;
    const kind = q % 2 ? 'h' : q % 4 === 2 ? 's' : 'k'; // (between the beats, on two and four, on one and three)
    const share = kind === 'k' ? low : kind === 's' ? high + mid * 0.4 : high;
    const s = (share / all) * Math.sqrt(share) * Math.min(1, jump / (before * 2 + 1e-9));
    if (!best[kind] || s > best[kind].s) best[kind] = { t: Math.max(0, at / sr - 0.003), s };
  }
  return Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v && v.s > 0 ? Math.round(v.t * 10000) / 10000 : null]));
}

/**
 * What a song feels like, for finding others like it. groove: how strong the kick and all hits are on each sixteenth of
 * a bar (0..9, the kicks first). tone: how much of it is bass, middle and treble (percent).
 */
function feelOf(hits, bpm, downbeat, wave) {
  const step = (15 / bpm) * hits.rate;
  const start = (downbeat - hits.lead) * hits.rate;
  const row = (x) => {
    const sum = new Float32Array(16);
    for (let n = 0, p = start; p < x.length - 2; n++, p += step) {
      const i = Math.round(p);
      if (i > 0) sum[n % 16] += Math.max(x[i - 1], x[i], x[i + 1]);
    }
    const top = Math.max(...sum) || 1;
    return [...sum].map((v) => Math.round((v / top) * 9));
  };
  const band = [0, 0, 0];
  for (let i = 0; i < wave.length; i += 3) for (let k = 0; k < 3; k++) band[k] += wave[i + k];
  const all = band[0] + band[1] + band[2] || 1;
  return { groove: [...row(hits.kicks), ...row(hits.flux)], tone: band.map((v) => Math.round((v / all) * 100)) };
}

/** Where a song gets going, from its loudness alone (seconds; 0: right at the start). */
export function hotSpot(mono, rate) {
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

/** mono: the song at sample rate sr (Float32Array, or Int16Array to save memory). */
export function analyze(mono, sr) {
  const steps = analyzing(mono, sr);
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}
/** The same in small steps, so whoever runs it can let the music go first. */
export function* analyzing(mono, sr) {
  const k16 = mono instanceof Int16Array ? 1 / 32768 : 1;
  const wave = picture(mono, sr);
  yield;
  const by = Math.max(1, Math.round(sr / 11025));
  const low = new Float32Array(Math.floor(mono.length / by));
  let power = 0;
  let top = 0;
  for (let i = 0, j = 0; i < low.length; i++) {
    let s = 0;
    for (let k = 0; k < by; k++, j++) s += mono[j];
    low[i] = (s * k16) / by;
    power += low[i] * low[i];
    top = Math.max(top, Math.abs(low[i]));
  }
  const rate = sr / by;
  const duration = mono.length / sr;
  yield;
  const hits = yield* onsets(low, rate);
  const flux = sharpen(hits.all, hits.rate);
  const kicks = sharpen(hits.bass, hits.rate);
  const rough = yield* tempo(flux, kicks, hits.rate);
  yield;
  const grid = beatGrid(flux, kicks, hits.rate, hits.lead, rough);
  const { bpm, shift, steady } = follow(flux, hits.rate, hits.lead, rough, grid.downbeat);
  const beat = 60 / bpm;
  let downbeat = grid.downbeat + shift;
  while (downbeat < 0) downbeat += beat * 4;
  let first = downbeat;
  while (first - beat >= 0) first -= beat;
  yield;
  const rms = Math.sqrt(power / Math.max(1, low.length));
  let busy = 0;
  for (const v of flux) busy += v;
  busy /= Math.max(1, flux.length);
  const parts = structure(low, rate, duration, bpm, downbeat);
  yield;
  const kept = yield* memory(low, rate, duration, bpm, downbeat, parts.introEnd);
  yield;
  const kit = yield* drumsOf(low, rate, duration, bpm, downbeat, parts.introEnd);
  return {
    v: 3,
    duration,
    bpm: Math.round(bpm * 1000) / 1000,
    steady: Math.round(steady * 100) / 100,
    first,
    downbeat,
    ...musicalKey(low, rate),
    // Evens out quiet and loud songs.
    gain: Math.max(0.5, Math.min(2.2, 1.1 / Math.max(0.1, top), 0.17 / Math.max(0.02, rms))), // (never so loud that it has to be squashed)
    energy: Math.max(1, Math.min(10, Math.round(Math.min(5, rms * 22) + Math.min(5, busy / 5)))),
    ...parts,
    ...kept,
    ...feelOf({ flux, kicks, rate: hits.rate, lead: hits.lead }, bpm, downbeat, wave),
    kit,
    wave,
    waveRate: WAVE_RATE,
  };
}

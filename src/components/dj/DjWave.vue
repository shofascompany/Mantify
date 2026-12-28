<script setup>
// The song's sound running past the needle: bass, middle and treble in shades of the deck's colour, with
// the beats, the marks and the loop. On top: every effect, sound and trick you hear right now. Both decks use the same time scale, so matched beats line up.
import { ref, computed, watch } from 'vue';
import { dj, seen, STYLES, beats } from '../../store/djBoard.js';
import { lyricsOf, wantLyrics } from '../../store/lyrics.js';
import { EFFECT_NAMES, BOOSTS } from '../../lib/djEngine.js';
import { useFrames, useScratch, sharp, sharpness, COLORS, LETTERS, HUES, hueOf } from './hands.js';

const props = defineProps({ deck: { type: Number, required: true }, still: { type: Boolean, default: false } }); // still: only to look at
const canvas = ref(null);
const SECOND = 96; // px per second as heard
const TINTS = [
  ['#0c6b32', '#1ed760', '#d9ffe6'],
  ['#8a5200', '#ffb02e', '#fff1d3'],
];

// The words slide along with the sound: each line stands exactly where it is sung.
const FONT = '700 12px "Segoe UI", Roboto, system-ui, sans-serif';
const lines = computed(() => {
  const l = lyricsOf(dj.decks[props.deck].track);
  return l.synced ? l.lines.filter((x) => x.text) : [];
});
watch(() => dj.decks[props.deck].track?.id, () => wantLyrics(dj.decks[props.deck].track), { immediate: true });
function drawWords(g, x, pos, from, until, top) {
  const list = lines.value;
  let a = 0;
  for (let b = list.length; a < b; ) {
    const m = (a + b) >> 1;
    if (list[m].t < from) a = m + 1;
    else b = m;
  }
  g.font = FONT;
  g.textBaseline = 'middle';
  for (let n = Math.max(0, a - 1); n < list.length && list[n].t < until; n++) {
    const next = list[n + 1]?.t ?? Infinity;
    const room = Math.min(900, x(next) - x(list[n].t) - 8);
    if (room < 24) continue;
    const on = pos >= list[n].t && pos < Math.min(next, list[n].t + 8);
    // (on a low bar the words lie over the sound)
    if (!top) {
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(list[n].text, x(list[n].t) + 2, 8, room);
    }
    g.fillStyle = on ? '#fff' : pos > list[n].t ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.68)';
    g.fillText(list[n].text, x(list[n].t) + 2, top ? top / 2 + 0.5 : 8, room);
  }
  g.textBaseline = 'alphabetic';
}

const part = (n) => (n >= 1 ? n : `1/${Math.round(1 / n)}`);
/** What is done to this deck just now: a letter in the colour of its kind, that opens into the whole word. */
const letters = (name) => name.replace(/[^\p{L}\p{N}+−/ ]/gu, '').split(/[ ]+/).slice(0, 2).map((w) => (/^[+−\d]/.test(w) ? w : w[0].toUpperCase())).join('');
const opened = ref(''); // tapped open (phones have no mouse)
const signs = computed(() => {
  const i = props.deck;
  const d = dj.decks[i];
  const out = [];
  const add = (key, name, hue) => out.push({ key, name, hue, short: letters(name) });
  if (dj.mixing?.from === i) add('mix', STYLES[dj.mixing.style][0], '#ff4fa3');
  if (dj.move?.deck === i) add('move', dj.move.name, '#ffd23e');
  for (const x of dj.played) if (x.deck === i || (x.deck == null && i === dj.front)) add(`p${x.name}`, x.name, '#ffffff');
  d.fxs.forEach((f) => f.type && EFFECT_NAMES[f.type] !== dj.move?.name && add(`f${f.type}`, EFFECT_NAMES[f.type], hueOf(f.type)));
  if (d.loop) add('loop', `${d.roll ? 'Roll' : 'Loop'} ${part(d.loop.beats)}`, HUES.rhythm);
  if (Math.abs(d.filter) > 0.04) add('filter', d.filter > 0 ? 'High-pass filter' : 'Low-pass filter', HUES.filter);
  if (d.low < -0.6) add('low', 'Bass out', '#ff8a3d');
  if (d.mid < -0.6) add('mid', 'Middle out', '#ff8a3d');
  if (d.high < -0.6) add('high', 'Treble out', '#ff8a3d');
  if (d.vocal > 0.05) add('vocal', 'Less vocals', '#ff8a3d');
  for (const k in BOOSTS) {
    const v = dj.boost[i][k];
    if (d.track && Math.abs(v) > 0.05) add(`b${k}`, `${BOOSTS[k][0]} ${v > 0 ? '+' : '−'}`, '#c6f04d');
  }
  if (d.pitch) add('key', `Key ${d.pitch > 0 ? '+' : '−'}${Math.abs(d.pitch)}`, '#7fe3c4');
  if (i === dj.front && dj.grooving) add('groove', 'Light rhythm', '#ffffff');
  if (i === dj.front && beats.on) add('beat', `Beat: ${beats.name}`, '#ffffff');
  return out;
});

const { held, on } = useScratch(
  () => props.deck,
  (e, last) => ((last.x - e.clientX) / SECOND) * dj.decks[props.deck].rate,
);

// The wave itself is drawn once, in pieces of some seconds, and then only moved along: hundreds of little bars on
// every frame are too much for a small computer.
const PIECE = 6; // seconds of the song
const pieces = new Map(); // number -> canvas, the last used at the end
let drawnFor = [];
function pieceOf(n, wave, waveRate, height, room) {
  const k = sharpness();
  const now = [wave, height, k];
  if (now.some((v, i) => v !== drawnFor[i])) {
    pieces.clear();
    drawnFor = now;
  }
  let c = pieces.get(n);
  if (c) {
    pieces.delete(n);
    pieces.set(n, c);
    return c;
  }
  // (the one that is needed least gives its canvas away)
  if (pieces.size >= room) {
    const [old] = pieces.keys();
    c = pieces.get(old);
    pieces.delete(old);
  } else c = document.createElement('canvas');
  c.width = Math.round(PIECE * SECOND * k);
  c.height = Math.max(1, Math.round(height * k));
  const g = c.getContext('2d');
  g.setTransform(c.width / (PIECE * SECOND), 0, 0, c.height / height, 0, 0);
  const step = Math.max(1, Math.round((waveRate * 2) / SECOND));
  const width = Math.max(1, (step / waveRate) * SECOND - 0.6);
  const first = n * PIECE * waveRate;
  const last = Math.min(wave.length / 3, first + PIECE * waveRate);
  for (let band = 0; band < 3; band++) {
    g.fillStyle = TINTS[props.deck][band];
    g.beginPath();
    const scale = [0.96, 0.7, 0.42][band] * (height / 2);
    for (let at = first; at < last; at += step) {
      let v = 0;
      for (let j = 0; j < step; j++) v = Math.max(v, wave[(at + j) * 3 + band] || 0);
      const y = (v / 255) * scale;
      if (y > 0.4) g.rect(((at - first) / waveRate) * SECOND, height / 2 - y, width, y * 2);
    }
    g.fill();
  }
  pieces.set(n, c);
  return c;
}

let drawnPos = -1;
let drawnAt = 0;
useFrames(() => {
  // Standing still: a few times a second is enough, for marks and knobs that change.
  const stands = seen(props.deck);
  if (stands === drawnPos && performance.now() - drawnAt < 200) return;
  drawnPos = stands;
  drawnAt = performance.now();
  const s = sharp(canvas.value);
  if (!s) return;
  const { g, w, h } = s;
  const d = dj.decks[props.deck];
  const top = lines.value.length && h >= 46 ? 18 : 0; // the row with the words
  const half = (h - top) / 2;
  const mid = top + half;
  const cx = Math.round(w * 0.5);
  if (!d.info) {
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(0, mid - 0.5, w, 1);
    return;
  }
  const { wave, waveRate, bpm, downbeat } = d.info;
  const pos = seen(props.deck);
  const pps = SECOND / d.rate;
  const x = (t) => cx + (t - pos) * pps;
  const from = pos - cx / pps;
  const until = pos + (w - cx) / pps;

  if (d.loop) {
    g.fillStyle = `${COLORS[props.deck]}2e`;
    g.fillRect(x(d.loop.from), 0, (d.loop.to - d.loop.from) * pps, h);
  }
  const beat = 60 / bpm;
  // where the Auto DJ is at work, and where the next song will come in
  const zone = (a, b, color) => {
    if (b < from || a > until) return;
    g.fillStyle = color;
    g.fillRect(x(a), 0, (b - a) * pps, h);
  };
  if (dj.move?.deck === props.deck) zone(downbeat + (dj.move.end - dj.move.beats) * beat, downbeat + dj.move.end * beat, 'rgba(255,255,255,0.13)');
  if (props.deck === dj.front && dj.auto && dj.mixAt && dj.coming) zone(dj.mixAt, dj.mixAt + dj.coming.beats * beat, `${COLORS[1 - props.deck]}38`);
  // beats: the first of every four is brighter
  if (!d.info.guess) for (let n = Math.ceil((Math.max(0, from) - downbeat) / beat); ; n++) {
    const t = downbeat + n * beat;
    if (t > until || t > d.duration) break;
    g.fillStyle = n % 4 ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.42)';
    g.fillRect(x(t), 0, 1, h);
  }
  // the wave
  if (wave.length) {
    const end = Math.min(until, wave.length / 3 / waveRate);
    const room = Math.max(6, Math.ceil((until - from) / PIECE) + 3); // more than fit on the screen at once
    for (let n = Math.max(0, Math.floor(from / PIECE)); n * PIECE < end; n++) g.drawImage(pieceOf(n, wave, waveRate, h - top, room), x(n * PIECE), top, PIECE * pps, h - top);
  }
  // marks
  d.cues.forEach((t, n) => {
    if (t == null || t < from || t > until) return;
    g.fillStyle = '#fff';
    g.fillRect(x(t) - 0.5, top, 1.5, h);
    g.fillRect(x(t), top, 13, 13);
    g.fillStyle = '#000';
    g.font = '700 10px sans-serif';
    g.fillText(n + 1, x(t) + 3.5, top + 10);
  });
  if (props.deck === dj.front && dj.mixAt && dj.auto && dj.mixAt > from && dj.mixAt < until) {
    g.fillStyle = COLORS[1 - props.deck];
    g.fillRect(x(dj.mixAt) - 1, 0, 2, h);
  }
  // switch points: where the song shifts
  g.font = '700 10px sans-serif';
  for (const p of d.points) {
    for (const [t, name] of p.go === 'skip' ? [[p.t, 'Skip'], [p.to, 'to here']] : [[p.t, p.go === 'start' ? 'Start' : 'Next song']]) {
      if (t == null || t < from - 1 || t > until) continue;
      const wide = g.measureText(name).width + 10;
      g.fillStyle = { skip: '#ffd23e', start: '#1ed760' }[p.go] || '#ff4fa3';
      g.fillRect(x(t) - 1, top, 2, h);
      g.fillRect(x(t), top, wide, 14);
      g.fillStyle = '#000';
      g.fillText(name, x(t) + 5, top + 10.5);
    }
  }
  if (lines.value.length && (top || props.deck === dj.front)) drawWords(g, x, pos, from, until, top);
  // the needle
  g.fillStyle = '#ff3b4e';
  g.fillRect(cx - 1, 0, 2, h);
});
</script>

<template>
  <div class="wave" :class="{ held, still }" :style="{ '--dk': COLORS[deck] }" v-on="still ? {} : on">
    <span class="tag">{{ LETTERS[deck] }}</span>
    <canvas ref="canvas"></canvas>
    <TransitionGroup name="sign" tag="div" class="signs" aria-label="What you hear">
      <span v-for="s in signs" :key="s.key" class="sign" :class="{ open: opened === s.key }" :style="{ '--h': s.hue }" :title="s.name" @pointerdown.stop @click.stop="opened = opened === s.key ? '' : s.key"><b aria-hidden="true">{{ s.short }}</b><em>{{ s.name }}</em></span>
    </TransitionGroup>
    <span v-if="dj.decks[deck].status === 'empty'" class="hint">Deck {{ LETTERS[deck] }} is empty</span>
    <span v-else-if="dj.decks[deck].status === 'loading'" class="hint">{{ dj.decks[deck].step }}{{ dj.decks[deck].pct ? ` ${Math.round(dj.decks[deck].pct * 100)}%` : '…' }}</span>
  </div>
</template>

<style scoped>
.wave {
  position: relative;
  height: 100%;
  background: #08080a;
  cursor: grab;
  touch-action: none;
  overflow: hidden;
}
.wave.still {
  cursor: default;
}
.wave.held {
  cursor: grabbing;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.tag {
  position: absolute;
  z-index: 1;
  left: 0;
  top: 0;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 0 0 6px 0;
  background: var(--dk);
  color: #000;
  font-size: 12px;
  font-weight: 800;
}
.signs {
  position: absolute;
  z-index: 1;
  left: 26px;
  right: 6px;
  bottom: 4px;
  display: flex;
  gap: 4px;
  overflow: hidden;
  pointer-events: none;
}
/* A letter that opens into the whole word under the mouse, or when tapped. */
.sign {
  flex: none;
  display: grid;
  height: 22px;
  min-width: 22px;
  padding: 0 6px;
  place-items: center;
  border-radius: 11px;
  overflow: hidden;
  background: var(--h);
  color: #08080a;
  font-size: 11px;
  line-height: 22px;
  white-space: nowrap;
  cursor: pointer;
  pointer-events: auto;
}
.sign b,
.sign em {
  grid-area: 1 / 1;
  font-weight: 800;
  font-style: normal;
}
.sign em {
  max-width: 0;
  opacity: 0;
  overflow: hidden;
  transition: max-width 0.22s ease, opacity 0.16s;
}
.sign.open em {
  max-width: 180px;
  opacity: 1;
}
.sign.open b {
  opacity: 0;
}
@media (hover: hover) {
  .sign:hover em {
    max-width: 180px;
    opacity: 1;
  }
  .sign:hover b {
    opacity: 0;
  }
}
.sign-enter-active,
.sign-leave-active {
  transition: opacity 0.18s, transform 0.18s;
}
.sign-enter-from,
.sign-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
.hint {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
</style>

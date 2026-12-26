<script setup>
// The song's sound running past the needle: bass, middle and treble in shades of the deck's colour, with
// the beats, the marks and the loop. Both decks use the same time scale, so matched beats line up.
import { ref } from 'vue';
import { dj, seen } from '../../store/dj.js';
import { useFrames, useScratch, sharp, COLORS, LETTERS } from './hands.js';

const props = defineProps({ deck: { type: Number, required: true } });
const canvas = ref(null);
const SECOND = 96; // px per second as heard
const TINTS = [
  ['#0c6b32', '#1ed760', '#d9ffe6'],
  ['#8a5200', '#ffb02e', '#fff1d3'],
];

const { held, on } = useScratch(
  () => props.deck,
  (e, last) => ((last.x - e.clientX) / SECOND) * dj.decks[props.deck].rate,
);

useFrames(() => {
  const s = sharp(canvas.value);
  if (!s) return;
  const { g, w, h } = s;
  const d = dj.decks[props.deck];
  const mid = h / 2;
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
  // beats: the first of every four is brighter
  const beat = 60 / bpm;
  if (!d.info.guess) for (let n = Math.ceil((Math.max(0, from) - downbeat) / beat); ; n++) {
    const t = downbeat + n * beat;
    if (t > until || t > d.duration) break;
    g.fillStyle = n % 4 ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.42)';
    g.fillRect(x(t), 0, 1, h);
  }
  // the wave
  const step = Math.max(1, Math.round((waveRate * 2) / pps));
  const width = Math.max(1, (step / waveRate) * pps - 0.6);
  const first = Math.max(0, Math.floor((from * waveRate) / step) * step);
  const last = Math.min(wave.length / 3, until * waveRate);
  for (let band = 0; band < 3; band++) {
    g.fillStyle = TINTS[props.deck][band];
    g.beginPath();
    const scale = [0.96, 0.7, 0.42][band] * mid;
    for (let c = first; c < last; c += step) {
      let v = 0;
      for (let k = 0; k < step; k++) v = Math.max(v, wave[(c + k) * 3 + band] || 0);
      const y = (v / 255) * scale;
      if (y > 0.4) g.rect(x(c / waveRate), mid - y, width, y * 2);
    }
    g.fill();
  }
  // marks
  d.cues.forEach((t, n) => {
    if (t == null || t < from || t > until) return;
    g.fillStyle = '#fff';
    g.fillRect(x(t) - 0.5, 0, 1.5, h);
    g.fillRect(x(t), 0, 13, 13);
    g.fillStyle = '#000';
    g.font = '700 10px sans-serif';
    g.fillText(n + 1, x(t) + 3.5, 10);
  });
  if (props.deck === dj.front && dj.mixAt && dj.auto && dj.mixAt > from && dj.mixAt < until) {
    g.fillStyle = COLORS[1 - props.deck];
    g.fillRect(x(dj.mixAt) - 1, 0, 2, h);
  }
  // the needle
  g.fillStyle = '#ff3b4e';
  g.fillRect(cx - 1, 0, 2, h);
});
</script>

<template>
  <div class="wave" :class="{ held }" :style="{ '--dk': COLORS[deck] }" v-on="on">
    <span class="tag">{{ LETTERS[deck] }}</span>
    <canvas ref="canvas"></canvas>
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

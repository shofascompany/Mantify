<script setup>
// The whole song at a glance: tap anywhere to jump there.
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { dj, seekDeck } from '../../store/dj.js';
import { sharp, COLORS } from './hands.js';

const props = defineProps({ deck: { type: Number, required: true } });
const canvas = ref(null);
const d = computed(() => dj.decks[props.deck]);
const at = (t) => `${(t / (d.value.duration || 1)) * 100}%`;

function draw() {
  const s = sharp(canvas.value);
  if (!s || !d.value.info) return;
  const { g, w, h } = s;
  const { wave } = d.value.info;
  const cols = wave.length / 3;
  g.fillStyle = COLORS[props.deck];
  for (let x = 0; x < w; x += 2) {
    const a = Math.floor((x / w) * cols);
    const b = Math.max(a + 1, Math.floor(((x + 2) / w) * cols));
    let sum = 0;
    for (let c = a; c < b; c += 3) sum = Math.max(sum, wave[c * 3] * 0.6 + wave[c * 3 + 1] * 0.4);
    const y = Math.max(1, (sum / 255) * h);
    g.fillRect(x, h - y, 1.4, y);
  }
}
watch(() => d.value.info, draw, { flush: 'post' });
let ro = null;
onMounted(() => {
  ro = new ResizeObserver(draw);
  ro.observe(canvas.value);
});
onBeforeUnmount(() => ro?.disconnect());

function tap(e) {
  const r = e.currentTarget.getBoundingClientRect();
  seekDeck(props.deck, ((e.clientX - r.left) / r.width) * d.value.duration);
}
</script>

<template>
  <div class="over" :style="{ '--dk': COLORS[deck] }" @click="tap">
    <canvas ref="canvas"></canvas>
    <template v-if="d.info">
      <span class="done" :style="{ width: at(d.pos) }"></span>
      <span v-for="(t, n) in d.cues" v-show="t != null" :key="n" class="cue" :style="{ left: at(t || 0) }"></span>
      <span v-if="d.loop" class="loop" :style="{ left: at(d.loop.from), width: at(d.loop.to - d.loop.from) }"></span>
      <span v-if="dj.auto && deck === dj.front && dj.mixAt" class="mix" :style="{ left: at(dj.mixAt) }" title="The next song comes in here"></span>
      <span class="needle" :style="{ left: at(d.pos) }"></span>
    </template>
  </div>
</template>

<style scoped>
.over {
  position: relative;
  height: 34px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.4);
  overflow: hidden;
  cursor: pointer;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.over span {
  position: absolute;
  top: 0;
  bottom: 0;
}
.done {
  left: 0;
  background: rgba(6, 6, 8, 0.62);
}
.needle {
  width: 2px;
  margin-left: -1px;
  background: #ff3b4e;
}
.cue {
  width: 1px;
  background: #fff;
}
.cue::after {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  border: 3px solid transparent;
  border-top-color: #fff;
  border-left-color: #fff;
}
.loop {
  background: color-mix(in srgb, var(--dk) 45%, transparent);
}
.mix {
  width: 2px;
  background: repeating-linear-gradient(#fff 0 4px, transparent 4px 7px);
}
</style>

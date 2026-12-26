<script setup>
// The sound of the whole mix as moving bars, in the colours of the two decks.
import { ref } from 'vue';
import { dj, spectrum } from '../../store/dj.js';
import { useFrames, sharp } from './hands.js';

const canvas = ref(null);
const bins = new Uint8Array(1024);
let held = new Float32Array(0);
useFrames(() => {
  const s = sharp(canvas.value);
  if (!s) return;
  const { g, w, h } = s;
  const hz = spectrum(bins);
  const n = Math.max(16, Math.floor(w / 9));
  if (held.length !== n) held = new Float32Array(n);
  const side = g.createLinearGradient(0, 0, w, 0);
  side.addColorStop(Math.max(0, dj.cross - 0.35), '#ffb02e');
  side.addColorStop(Math.min(1, dj.cross + 0.35), '#1ed760');
  g.fillStyle = side;
  for (let i = 0; i < n; i++) {
    // Even steps for the ear: each bar covers the same musical distance.
    const a = Math.max(1, Math.floor((40 * 300 ** (i / n)) / (hz || 23)));
    const b = Math.max(a + 1, Math.floor((40 * 300 ** ((i + 1) / n)) / (hz || 23)));
    let v = 0;
    if (hz) for (let k = a; k < b && k < 1024; k++) v = Math.max(v, bins[k]);
    held[i] = Math.max(v / 255, held[i] * 0.9);
    const y = Math.max(2, held[i] ** 1.6 * h);
    g.fillRect(i * (w / n), h - y, w / n - 3, y);
  }
});
</script>

<template>
  <canvas ref="canvas" class="sp" aria-hidden="true"></canvas>
</template>

<style scoped>
.sp {
  display: block;
  width: 100%;
  height: 100%;
}
</style>

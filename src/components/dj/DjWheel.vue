<script setup>
// The record: turns with the song, and you can grab it to scratch.
import { ref, computed } from 'vue';
import CoverArt from '../CoverArt.vue';
import { dj, seen } from '../../store/djBoard.js';
import { useFrames, useScratch, COLORS } from './hands.js';

const props = defineProps({ deck: { type: Number, required: true } });
const disc = ref(null);
const ring = ref(null);
const TURN = 1.8; // seconds for one turn, as a record at 33⅓
const d = computed(() => dj.decks[props.deck]);

function turned(e, last) {
  const r = disc.value.parentElement.getBoundingClientRect();
  const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
  let a = Math.atan2(e.clientY - cy, e.clientX - cx) - Math.atan2(last.y - cy, last.x - cx);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return (a / (2 * Math.PI)) * TURN;
}
const { held, on } = useScratch(() => props.deck, turned);

let was = -1;
useFrames(() => {
  if (!disc.value) return;
  const t = seen(props.deck);
  if (t === was && !d.value.playing && ring.value.style.opacity === '0.3') return; // it stands still
  was = t;
  disc.value.style.transform = `rotate(${((t / TURN) * 360) % 360}deg)`;
  // The rim lights up on every beat.
  const { info, playing } = d.value;
  const beat = info && !info.guess ? (((t - info.downbeat) / (60 / info.bpm)) % 1 + 1) % 1 : 1;
  ring.value.style.opacity = playing ? 0.35 + 0.65 * (1 - beat) ** 2 : 0.3;
});
</script>

<template>
  <div class="wheel" :class="{ held, empty: !d.track }" :style="{ '--dk': COLORS[deck], '--p': d.duration ? Math.round((d.pos / d.duration) * 300) / 300 : 0 }" title="Drag to scratch" v-on="on">
    <span ref="ring" class="rim"></span>
    <span class="prog"></span>
    <div ref="disc" class="disc">
      <CoverArt v-if="d.track" :track="d.track" big round class="art" />
      <span class="dot"></span>
      <span class="line"></span>
    </div>
    <span v-if="d.status === 'loading'" class="wait"><span class="spinner"></span></span>
  </div>
</template>

<style scoped>
.wheel {
  position: relative;
  aspect-ratio: 1;
  border-radius: 50%;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.wheel.empty {
  padding: 0; /* (empty lists elsewhere have some) */
}
.wheel.held {
  cursor: grabbing;
}
.rim,
.prog {
  position: absolute;
  inset: 0;
  border-radius: 50%;
}
.rim {
  box-shadow: 0 0 22px color-mix(in srgb, var(--dk) 60%, transparent);
  opacity: 0.3;
  will-change: opacity;
}
.prog {
  background: conic-gradient(var(--dk) calc(var(--p) * 360deg), rgba(255, 255, 255, 0.12) 0);
}
.disc {
  position: absolute;
  inset: 4px;
  border-radius: 50%;
  background: repeating-radial-gradient(circle, #131316 0 2px, #1c1c20 2px 4px);
  box-shadow: 0 0 0 3px #08080a;
  will-change: transform;
}
.art {
  position: absolute;
  inset: 17%;
  width: auto;
  pointer-events: none;
}
.dot {
  position: absolute;
  inset: 0;
  margin: auto;
  width: 9%;
  height: 9%;
  border-radius: 50%;
  background: #08080a;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35);
}
.line {
  position: absolute;
  top: 2%;
  left: calc(50% - 1.5px);
  width: 3px;
  height: 13%;
  border-radius: 2px;
  background: var(--dk);
}
.empty .line {
  opacity: 0.3;
}
.wait {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.5);
}
</style>

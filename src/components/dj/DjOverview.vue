<script setup>
// The whole song at a glance: tap anywhere to jump there. The dots are where it shifts by itself: into the next
// song, or on to another part. Drag them, tap one to change it, or add your own.
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import Icon from '../Icon.vue';
import { dj, seekDeck, addPoint, setPoint, setStart, toStart, dropPoint, barOf, live, STYLES } from '../../store/djBoard.js';
import { formatTime } from '../../lib/format.js';
import { sharp, COLORS } from './hands.js';

const props = defineProps({ deck: { type: Number, required: true } });
const canvas = ref(null);
const d = computed(() => dj.decks[props.deck]);
const at = (t) => `${(t / (d.value.duration || 1)) * 100}%`;

function draw() {
  const s = sharp(canvas.value, true);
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

// ---------- the switch points ----------
const box = ref(null);
const chosen = ref(''); // the point whose card is open
const point = computed(() => d.value.points.find((p) => p.id === chosen.value));
watch(() => d.value.track, () => (chosen.value = ''));
const dots = computed(() => {
  const list = d.value.points.flatMap((p) => [{ key: p.id, id: p.id, end: 't', t: p.t, go: p.go }, ...(p.go === 'skip' && p.to != null ? [{ key: `${p.id}to`, id: p.id, end: 'to', t: p.to, go: 'skip' }] : [])]);
  // The Auto DJ's own choice: take hold of it and it becomes yours.
  if (dj.auto && props.deck === dj.front && dj.mixAt && !d.value.points.some((p) => p.go === 'next' && Math.abs(p.t - dj.mixAt) < 0.05)) list.push({ key: 'auto', id: '', end: 't', t: dj.mixAt, go: 'next', own: true });
  return list;
});
const held = ref(null); // { key, id, end, t }
let moved = false;
const timeAt = (e) => {
  const r = box.value.getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d.value.duration;
};
function grab(e, dot) {
  if (e.button > 0) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  moved = false;
  held.value = { ...dot, x: e.clientX };
}
function drag(e) {
  if (!held.value || (!moved && Math.abs(e.clientX - held.value.x) < 4)) return;
  moved = true;
  held.value.t = timeAt(e);
}
function letGo() {
  const h = held.value;
  held.value = null;
  if (!h) return;
  if (h.own) {
    chosen.value = addPoint(props.deck, h.t) || '';
    return;
  }
  if (moved) {
    setPoint(props.deck, h.id, { [h.end]: h.t });
    if (h.go === 'start') toStart(props.deck);
  } else chosen.value = chosen.value === h.id ? '' : h.id;
}
function nudge(dot, n) {
  if (dot.own) chosen.value = addPoint(props.deck, dot.t + n * barOf(props.deck)) || '';
  else setPoint(props.deck, dot.id, { [dot.end]: dot.t + n * barOf(props.deck) });
  if (dot.go === 'start') toStart(props.deck);
}
function create() {
  // A little ahead of where it is, so you can hear it happen.
  chosen.value = addPoint(props.deck, Math.min(d.value.duration - 4, live(props.deck) + 4 * barOf(props.deck))) || '';
}
const nameOf = (dot) => `${dot.go === 'start' ? 'This song starts here' : dot.end === 'to' ? 'It goes on from here' : dot.go === 'skip' ? 'It skips from here' : dot.own ? 'The Auto DJ brings in the next song here' : 'The next song comes in here'}, ${formatTime(dot.t)}`;

function tap(e) {
  if (chosen.value) return void (chosen.value = '');
  const r = e.currentTarget.getBoundingClientRect();
  seekDeck(props.deck, ((e.clientX - r.left) / r.width) * d.value.duration);
}
</script>

<template>
  <div ref="box" class="line" :style="{ '--dk': COLORS[deck] }">
  <div class="over" :style="{ '--dk': COLORS[deck] }" @click="tap">
    <canvas ref="canvas"></canvas>
    <template v-if="d.info">
      <span class="done" :style="{ width: at(d.pos) }"></span>
      <span v-for="(t, n) in d.cues" v-show="t != null" :key="n" class="cue" :style="{ left: at(t || 0) }"></span>
      <span v-if="d.loop" class="loop" :style="{ left: at(d.loop.from), width: at(d.loop.to - d.loop.from) }"></span>
      <span v-for="p in dots" :key="p.key" class="mix" :class="p.go" :style="{ left: at(held?.key === p.key ? held.t : p.t) }"></span>
      <span class="needle" :style="{ left: at(d.pos) }"></span>
    </template>
  </div>
    <template v-if="d.info && !d.info.guess">
      <button
        v-for="p in dots" :key="p.key" class="dot" :class="[p.go, p.end, { on: p.id && p.id === chosen, held: held?.key === p.key }]"
        :style="{ left: at(held?.key === p.key ? held.t : p.t) }" :aria-label="nameOf(p)" :title="`${nameOf(p)}. Drag to move it`"
        @pointerdown="grab($event, p)" @pointermove="drag" @pointerup="letGo" @pointercancel="held = null"
        @keydown.left.prevent.stop="nudge(p, -1)" @keydown.right.prevent.stop="nudge(p, 1)" @keydown.enter.prevent="chosen = p.id"
      ></button>
      <div class="adds">
        <button v-if="!d.playing" class="add start" title="The song begins from this place when it comes in" @click="setStart(deck, d.pos)"><Icon name="play" :size="9" /> Start here</button>
        <button v-if="!dj.auto" class="add" title="Add a switch point: where the song shifts by itself" @click="create"><Icon name="plus" :size="10" /> Switch point</button>
      </div>
      <div v-if="point" class="card" role="dialog" aria-label="Switch point">
        <b>{{ point.go === 'start' ? 'Starts at' : 'At' }} {{ formatTime(point.t) }}</b>
        <span v-if="point.go === 'start'" class="seg say">Drag the green dot to move it</span>
        <div v-else class="seg" role="radiogroup" aria-label="What happens here">
          <button role="radio" :aria-checked="point.go === 'next'" :class="{ on: point.go === 'next' }" @click="setPoint(deck, point.id, { go: 'next' })">Next song</button>
          <button role="radio" :aria-checked="point.go === 'skip'" :class="{ on: point.go === 'skip' }" @click="setPoint(deck, point.id, { go: 'skip' })">Skip to {{ point.go === 'skip' ? formatTime(point.to) : 'a part' }}</button>
        </div>
        <select v-if="point.go === 'next'" :value="point.style" aria-label="Transition" @change="setPoint(deck, point.id, { style: $event.target.value })">
          <template v-for="([name], k) in STYLES" :key="k"><option v-if="k !== 'words'" :value="k">{{ name }}</option></template>
        </select>
        <button class="icon-btn" title="Take it away" aria-label="Take this switch point away" @click="dropPoint(deck, point.id)"><Icon name="trash" :size="14" /></button>
        <button class="icon-btn" title="Close" aria-label="Close" @click="chosen = ''"><Icon name="close" :size="13" /></button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.line {
  position: relative;
}
.dot {
  position: absolute;
  z-index: 2;
  top: 23px;
  width: 24px;
  height: 24px;
  margin-left: -12px;
  display: grid;
  place-items: center;
  cursor: ew-resize;
  touch-action: none;
}
.dot::before {
  content: '';
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #ff4fa3;
  border: 2px solid #0c0c0e;
  box-shadow: 0 0 0 1px #ff4fa3;
  transition: transform 0.12s;
}
.dot.skip::before {
  background: #ffd23e;
  box-shadow: 0 0 0 1px #ffd23e;
}
.dot.to::before {
  background: #0c0c0e;
}
.dot:hover::before,
.dot.on::before,
.dot.held::before {
  transform: scale(1.35);
}
.dot.start::before {
  background: #1ed760;
  box-shadow: 0 0 0 1px #1ed760;
}
.adds {
  position: absolute;
  z-index: 1;
  top: 36px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 5px;
  white-space: nowrap;
}
.add.start {
  color: #1ed760;
}
.say {
  color: var(--muted);
}
.add {
  height: 18px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.09);
  font-size: 10px;
  font-weight: 700;
  color: var(--muted);
}
.add:hover {
  color: #fff;
}
.card {
  position: absolute;
  z-index: 12;
  top: 50px;
  left: 0;
  right: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #2a2a2f;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.7);
  font-size: 12px;
}
.seg {
  display: flex;
  gap: 4px;
  margin-right: auto;
}
.seg button,
.card select {
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: #3b3b42;
  color: #fff;
  font: inherit;
  font-weight: 700;
}
.seg .on {
  background: #fff;
  color: #000;
}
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
  margin-left: -1px;
  background: #ff4fa3;
}
.mix.skip {
  background: #ffd23e;
}
.mix.start {
  background: #1ed760;
}
</style>

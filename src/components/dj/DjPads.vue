<script setup>
// Eight pads per deck, with a bank for each job: marks to jump to, loops, rolls, slices, jumps, scratches,
// effects, sounds. Rolls and slices last only as long as the pad is held.
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import Icon from '../Icon.vue';
import DjKnob from './DjKnob.vue';
import { dj, hotCue, clearCue, setLoop, roll, slice, jumpBeats, setEffect, setAmount, sample, scratch } from '../../store/djBoard.js';
import { FX, FX_GROUPS, EFFECT_NAMES, SAMPLE_NAMES, SCRATCHES } from '../../lib/djEngine.js';
import { formatTime } from '../../lib/format.js';
import { COLORS } from './hands.js';

const props = defineProps({ deck: { type: Number, required: true }, big: { type: Boolean, default: false }, start: { type: String, default: 'cues' } });
const BANKS = { cues: 'Cues', loops: 'Loops', rolls: 'Rolls', slices: 'Slices', jumps: 'Jumps', scratch: 'Scratch', effects: 'Effects', sounds: 'Sounds' };
const bank = ref(props.start);
const d = computed(() => dj.decks[props.deck]);
const LOOPS = [1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32];
const ROLLS = [1 / 16, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 1, 2];
const JUMPS = [-32, -16, -8, -4, 4, 8, 16, 32];
const CUE_COLORS = ['#ff5a5f', '#ffb02e', '#ffe14d', '#1ed760', '#2ed3e6', '#4d8dff', '#a66bff', '#ff6ad5'];
const PICK = ['echo', 'dub', 'reverb', 'phaser', 'gate', 'repeat', 'sweep', 'crush']; // the ones at hand first
const effects = [...PICK, ...Object.keys(FX_GROUPS).flatMap((g) => Object.keys(FX).filter((k) => FX[k][1] === g && !PICK.includes(k)))];
const page = ref(0);
const more = computed(() => (bank.value === 'effects' ? effects : bank.value === 'sounds' ? Object.keys(SAMPLE_NAMES) : []));
const pages = computed(() => Math.ceil(more.value.length / 8));
watch(bank, () => ((page.value = 0), letGo()));
const amountOf = computed(() => Math.max(0, d.value.fxs.findIndex((f) => f.type)));
const part = (n) => (n >= 1 ? n : `1/${Math.round(1 / n)}`);
const needsSong = computed(() => bank.value !== 'sounds' && d.value.status !== 'ready');

const pads = computed(() => {
  const i = props.deck;
  switch (bank.value) {
    case 'cues':
      return d.value.cues.map((t, n) => ({ name: t == null ? 'Set' : formatTime(t), num: n + 1, color: CUE_COLORS[n], on: t != null, down: () => hotCue(i, n), clear: t != null && (() => clearCue(i, n)) }));
    case 'loops':
      return LOOPS.map((b) => ({ name: part(b), sub: b === 1 ? 'beat' : 'beats', on: d.value.loop?.beats === b && !d.value.roll, down: () => setLoop(i, b) }));
    case 'rolls':
      return ROLLS.map((b) => ({ name: part(b), sub: 'hold', on: d.value.roll && d.value.loop?.beats === b, down: () => roll(i, b), up: () => roll(i, 0) }));
    case 'slices':
      return Array.from({ length: 8 }, (_, n) => ({ name: n + 1, sub: 'hold', down: () => slice(i, n), up: () => slice(i, null) }));
    case 'jumps':
      return JUMPS.map((b) => ({ name: `${b < 0 ? '◀ ' : ''}${Math.abs(b)}${b > 0 ? ' ▶' : ''}`, sub: 'beats', down: () => jumpBeats(i, b) }));
    case 'scratch':
      return Object.entries(SCRATCHES).map(([k, name]) => ({ name, down: () => scratch(i, k) }));
    case 'effects':
      return effects.slice(page.value * 8, page.value * 8 + 8).map((k) => ({ name: EFFECT_NAMES[k], on: d.value.fxs.some((f) => f.type === k), down: () => setEffect(i, k) }));
    default:
      return more.value.slice(page.value * 8, page.value * 8 + 8).map((k) => ({ name: SAMPLE_NAMES[k], down: () => sample(k) }));
  }
});
// Only the pad pressed last can let go, however many fingers are on the pads.
let held = null;
function press(e, p, n) {
  if (e.button > 0 || e.repeat) return;
  if (p.up) {
    if (e.pointerId != null) e.currentTarget.setPointerCapture(e.pointerId);
    held = { n, up: p.up };
  }
  p.down();
}
function letGo(n = null) {
  if (!held || (n != null && held.n !== n)) return;
  held.up();
  held = null;
}
onBeforeUnmount(() => letGo());
</script>

<template>
  <div class="pads" :class="{ big }" :style="{ '--dk': COLORS[deck] }">
    <div class="banks" role="tablist">
      <button v-for="(name, k) in BANKS" :key="k" role="tab" :aria-selected="bank === k" :class="{ on: bank === k }" @click="bank = k">{{ name }}</button>
    </div>
    <div class="grid">
      <button
        v-for="(p, n) in pads"
        :key="`${bank}${n}`"
        class="pad"
        :class="{ on: p.on }"
        :style="p.color ? { '--dk': p.color } : null"
        :disabled="needsSong"
        @pointerdown="press($event, p, n)"
        @pointerup="letGo(n)"
        @pointercancel="letGo(n)"
        @lostpointercapture="letGo(n)"
        @keydown.enter.prevent="press($event, p, n)"
        @keyup.enter="letGo(n)"
        @keydown.space.prevent.stop="press($event, p, n)"
        @keyup.space.prevent.stop="letGo(n)"
        @blur="letGo(n)"
        @contextmenu.prevent="p.clear && p.clear()"
      >
        <span v-if="p.num" class="num">{{ p.num }}</span>
        <span class="what">{{ p.name }}</span>
        <span v-if="p.sub && big" class="sub">{{ p.sub }}</span>
        <span v-if="p.clear" class="x" role="button" aria-label="Remove this mark" @pointerdown.stop @click.stop="p.clear()"><Icon name="close" :size="10" /></span>
      </button>
    </div>
    <div v-if="pages > 1" class="turn">
      <DjKnob v-if="bank === 'effects'" :model-value="d.fxs[amountOf].amount" :min="0" :max="1" :rest="0.5" :size="big ? 46 : 26" :color="COLORS[deck]" title="Amount" @update:model-value="setAmount(deck, amountOf, $event)" />
      <button v-for="n in pages" :key="n" class="dot" :class="{ on: page === n - 1 }" :aria-label="`Page ${n} of ${pages}`" @click="page = n - 1">{{ n }}</button>
    </div>
  </div>
</template>

<style scoped>
.pads {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.banks {
  display: flex;
  gap: 1px;
  overflow-x: auto;
  scrollbar-width: none;
}
.banks::-webkit-scrollbar {
  display: none;
}
.banks button {
  flex: 1 0 auto;
  height: 22px;
  padding: 0 2px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 700;
  color: var(--muted);
}
.banks button:hover {
  color: #fff;
}
.banks button.on {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}
.grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  grid-auto-rows: 1fr;
  gap: 5px;
  flex: 1;
}
.pad {
  position: relative;
  min-height: 34px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  background: linear-gradient(180deg, #2a2a30, #202025);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-bottom: 2px solid color-mix(in srgb, var(--dk) 60%, #000);
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  touch-action: manipulation;
  user-select: none;
  transition: transform 0.05s;
}
.pad:active:not(:disabled) {
  transform: translateY(1px);
  background: color-mix(in srgb, var(--dk) 45%, #202025);
}
.pad.on {
  background: color-mix(in srgb, var(--dk) 85%, #000);
  color: #000;
  box-shadow: 0 0 14px color-mix(in srgb, var(--dk) 35%, transparent);
}
.num {
  position: absolute;
  left: 5px;
  top: 3px;
  font-size: 9px;
  opacity: 0.65;
}
.sub {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.6;
}
.x {
  position: absolute;
  right: 0;
  top: 0;
  padding: 4px;
  opacity: 0;
}
.pad:hover .x {
  opacity: 0.8;
}
@media (pointer: coarse) {
  .x {
    opacity: 0.6;
  }
}
.turn {
  display: flex;
  align-items: center;
  gap: 3px;
}
.dot {
  flex: 1;
  height: 20px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 700;
  color: var(--muted);
  background: rgba(255, 255, 255, 0.05);
}
.dot.on {
  background: color-mix(in srgb, var(--dk) 30%, transparent);
  color: #fff;
}
.big .dot {
  height: 34px;
  font-size: 14px;
  border-radius: 8px;
}
.big .banks button {
  height: 34px;
  font-size: 13px;
  padding: 0 10px;
}
.big .grid {
  gap: 10px;
}
.big .pad {
  min-height: 64px;
  font-size: 18px;
  border-radius: 10px;
}
.big .num {
  left: 9px;
  top: 7px;
  font-size: 12px;
}
</style>

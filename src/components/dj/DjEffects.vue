<script setup>
// Every effect, for one deck at a time or both: three at once per deck, and a touch pad that works a filter
// and an effect with one finger.
import { ref, computed, watch } from 'vue';
import Icon from '../Icon.vue';
import DjKnob from './DjKnob.vue';
import { dj, setEffect, setSlot, setAmount, setKnob, scratch, myDecks } from '../../store/djBoard.js';
import { FX, FX_GROUPS, EFFECT_NAMES, SCRATCHES } from '../../lib/djEngine.js';
import { COLORS, LETTERS, HUES, hueOf } from './hands.js';

const groups = Object.entries(FX_GROUPS).map(([key, name]) => ({ key, name, hue: HUES[key], list: Object.keys(FX).filter((k) => FX[k][1] === key) }));

const deck = ref(myDecks.value.includes(dj.front) ? dj.front : myDecks.value[0]);
watch(myDecks, (list) => list.length < 2 && (deck.value = list[0])); // (two boards: each its own deck)
const targets = computed(() => (deck.value === 2 ? [0, 1] : [deck.value]));
const has = (k) => targets.value.some((i) => dj.decks[i].fxs.some((f) => f.type === k));
// Hold: only while the finger is down. Stay: until it's tapped again.
const hold = ref(false);
let down = null;
function press(e, k) {
  if (e.button > 0) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  const on = has(k);
  for (const i of targets.value) if (dj.decks[i].fxs.some((f) => f.type === k) === on) setEffect(i, k);
  down = hold.value && !on ? k : null;
}
function release() {
  if (down) for (const i of targets.value) if (dj.decks[i].fxs.some((f) => f.type === down)) setEffect(i, down);
  down = null;
}

// ---------- the touch pad: left and right is the filter, up is more of the effect ----------
const padFx = ref('dub');
const spot = ref(null);
const PAD = 1; // the place it uses
function touch(e) {
  if (!spot.value && e.type !== 'pointerdown') return;
  if (e.type === 'pointerdown') {
    if (e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  const r = e.currentTarget.getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  const y = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
  const first = !spot.value;
  spot.value = { x, y };
  const side = Math.abs(x - 0.5) < 0.06 ? 0 : (x - 0.5) * 1.7;
  for (const i of targets.value) {
    setKnob(i, 'filter', side);
    if (first) setSlot(i, PAD, padFx.value, y);
    else setAmount(i, PAD, y);
  }
}
function lift() {
  if (!spot.value) return;
  spot.value = null;
  for (const i of targets.value) {
    setKnob(i, 'filter', 0);
    setSlot(i, PAD, '', 0.5);
  }
}
</script>

<template>
  <section class="fx" aria-label="Effects">
    <div class="left">
      <div v-if="myDecks.length > 1" class="which" role="radiogroup" aria-label="Which deck">
        <button v-for="i in [0, 1]" :key="i" role="radio" :aria-checked="deck === i" :class="{ on: deck === i }" :style="{ '--dk': COLORS[i] }" @click="deck = i">Deck {{ LETTERS[i] }}</button>
        <button role="radio" :aria-checked="deck === 2" :class="{ on: deck === 2 }" style="--dk: #fff" @click="deck = 2">Both</button>
      </div>
      <div v-for="i in targets" :key="i" class="rack">
        <div v-for="(f, n) in dj.decks[i].fxs" :key="n" class="slot" :class="{ on: f.type }" :style="{ '--h': hueOf(f.type) }">
          <DjKnob :model-value="f.amount" :min="0" :max="1" :rest="0.5" :size="46" :color="f.type ? hueOf(f.type) : COLORS[i]" @update:model-value="setAmount(i, n, $event)" />
          <span class="s-name ellipsis">{{ f.type ? EFFECT_NAMES[f.type] : 'Empty' }}</span>
          <button v-if="f.type" class="off" :aria-label="`Take ${EFFECT_NAMES[f.type]} off`" @click="setSlot(i, n, '')"><Icon name="close" :size="11" /></button>
        </div>
      </div>
      <div class="pad" :class="{ live: spot }" :style="{ '--h': hueOf(padFx) }" aria-label="Touch pad" @pointerdown="touch" @pointermove="touch" @pointerup="lift" @pointercancel="lift">
        <span class="hint t">More {{ EFFECT_NAMES[padFx].toLowerCase() }}</span>
        <span class="hint l">Only bass</span>
        <span class="hint r">Only treble</span>
        <span v-if="spot" class="spot" :style="{ left: `${spot.x * 100}%`, bottom: `${spot.y * 100}%` }"></span>
      </div>
      <label class="choose">Touch pad effect
        <select v-model="padFx"><option v-for="(name, k) in EFFECT_NAMES" :key="k" :value="k">{{ name }}</option></select>
      </label>
    </div>

    <div class="all">
      <div class="how" role="radiogroup" aria-label="What a tap does">
        <button role="radio" :aria-checked="!hold" :class="{ on: !hold }" @click="hold = false">Tap: stays on</button>
        <button role="radio" :aria-checked="hold" :class="{ on: hold }" @click="hold = true">Hold: only while pressed</button>
        <span>Up to three at once on each deck</span>
      </div>
      <div class="group" style="--h: #ff6ad5">
        <h3>Scratches</h3>
        <div class="list">
          <button v-for="(name, k) in SCRATCHES" :key="k" class="e" @pointerdown="$event.button > 0 || targets.forEach((i) => scratch(i, k))" @keydown.enter.prevent="targets.forEach((i) => scratch(i, k))">{{ name }}</button>
        </div>
      </div>
      <div v-for="g in groups" :key="g.key" class="group" :style="{ '--h': g.hue }">
        <h3>{{ g.name }}</h3>
        <div class="list">
          <button v-for="k in g.list" :key="k" class="e" :class="{ on: has(k) }" :aria-pressed="has(k)" @pointerdown="press($event, k)" @pointerup="release" @pointercancel="release" @keydown.enter.prevent="targets.forEach((i) => setEffect(i, k))">{{ EFFECT_NAMES[k] }}</button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.fx {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(280px, 0.8fr) minmax(0, 1.6fr);
  gap: 14px;
}
.left,
.all {
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: none;
}
.left {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.which,
.how {
  display: flex;
  gap: 6px;
}
.which button {
  flex: 1;
  height: 36px;
  border-radius: 8px;
  font-weight: 700;
  font-size: 13px;
  color: var(--dk);
  background: color-mix(in srgb, var(--dk) 14%, transparent);
}
.which button.on {
  background: var(--dk);
  color: #000;
}
.rack {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.slot {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px 8px;
  border-radius: 10px;
  background: #18181c;
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.slot.on {
  background: color-mix(in srgb, var(--h) 16%, #18181c);
  border-color: color-mix(in srgb, var(--h) 55%, transparent);
}
.s-name {
  max-width: 100%;
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
}
.slot.on .s-name {
  color: #fff;
}
.off {
  position: absolute;
  right: 0;
  top: 0;
  padding: 8px;
}
.pad {
  position: relative;
  flex: 1;
  min-height: 170px;
  border-radius: 14px;
  overflow: hidden;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  background: linear-gradient(0deg, transparent, color-mix(in srgb, var(--h) 38%, transparent)), repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.05) 0 1px, transparent 1px 12.5%), repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.05) 0 1px, transparent 1px 25%), #101014;
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.pad.live {
  border-color: var(--h);
}
.hint {
  position: absolute;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.55);
  pointer-events: none;
}
.hint.t {
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
}
.hint.l {
  left: 12px;
  bottom: 10px;
}
.hint.r {
  right: 12px;
  bottom: 10px;
}
.spot {
  position: absolute;
  width: 54px;
  height: 54px;
  margin: 0 0 -27px -27px;
  border-radius: 50%;
  background: radial-gradient(circle, #fff 0 14%, var(--h) 16% 36%, transparent 70%);
  pointer-events: none;
}
.choose {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
  color: var(--muted);
}
select {
  height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  background: #1d1d22;
  color: #fff;
  font: inherit;
}
.how {
  align-items: center;
  margin-bottom: 10px;
  flex-wrap: wrap;
}
.how button {
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
  background: rgba(255, 255, 255, 0.07);
}
.how button.on {
  background: #fff;
  color: #000;
}
.how span {
  font-size: 12px;
  color: var(--muted);
  margin-left: 6px;
}
.group {
  margin-bottom: 14px;
}
.group h3 {
  font-size: 13px;
  color: var(--h);
  margin: 0 0 6px;
}
.list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 7px;
}
.e {
  min-height: 46px;
  padding: 0 6px;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 700;
  background: color-mix(in srgb, var(--h) 13%, #1a1a1f);
  border-bottom: 2px solid color-mix(in srgb, var(--h) 60%, #000);
  touch-action: manipulation;
  user-select: none;
}
.e:hover {
  background: color-mix(in srgb, var(--h) 26%, #1a1a1f);
}
.e.on {
  background: var(--h);
  color: #000;
  box-shadow: 0 0 16px color-mix(in srgb, var(--h) 40%, transparent);
}
@media (max-height: 500px) and (orientation: landscape) {
  .slot {
    padding: 6px 4px;
    gap: 2px;
  }
  .pad {
    min-height: 96px;
  }
  .how span {
    display: none;
  }
}
@media (max-width: 899px) and (min-height: 501px) {
  .fx {
    display: block;
    overflow-y: auto;
  }
  .left {
    margin-bottom: 14px;
  }
  .pad {
    flex: none;
    height: 180px;
  }
  .how span {
    display: none;
  }
  .how button {
    flex: 1;
    padding: 0 6px;
  }
  .list {
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  }
}
</style>

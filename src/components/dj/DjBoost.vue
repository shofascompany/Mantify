<script setup>
// The boosters: more or less bass, warmth, vocals, treble and loudness, for one deck or both. They stay for every song.
import { ref, computed } from 'vue';
import RangeSlider from '../RangeSlider.vue';
import { dj, setBoost, setBoostBoth, setDj, myDecks } from '../../store/djBoard.js';
import { BOOSTS } from '../../lib/djEngine.js';
import { COLORS, LETTERS } from './hands.js';

const NONE = Object.fromEntries(Object.keys(BOOSTS).map((k) => [k, 0]));
const READY = {
  'As recorded': {},
  'Bass booster': { bass: 0.7 },
  'Deep bass': { bass: 1, warm: 0.2, treble: 0.15 },
  'Bass reducer': { bass: -0.7 },
  'Vocal booster': { voice: 0.7, warm: -0.2 },
  'Vocal reducer': { voice: -0.7 },
  'Treble booster': { treble: 0.7 },
  'Treble reducer': { treble: -0.7 },
  Party: { bass: 0.6, treble: 0.45, loud: 0.5 },
  Warm: { warm: 0.6, bass: 0.25, treble: -0.25 },
  'Small speaker': { bass: -0.35, warm: 0.45, voice: 0.4 },
  'Late night': { bass: -0.55, voice: 0.3, loud: -0.4 },
};
const deck = ref(myDecks.value.includes(dj.front) ? dj.front : myDecks.value[0]);
const which = computed(() => (dj.boostBoth ? 2 : deck.value));
const values = computed(() => dj.boost[deck.value]);
function pick(i) {
  if (i === 2) return setBoostBoth(true, deck.value);
  setDj('boostBoth', false);
  deck.value = i;
}
const same = (p) => Object.keys(BOOSTS).every((k) => Math.abs((p[k] || 0) - values.value[k]) < 0.01);
const read = (k) => {
  const db = values.value[k] * BOOSTS[k][2];
  return Math.abs(db) < 0.05 ? '0' : `${db > 0 ? '+' : '−'}${Math.abs(db).toFixed(1)}`;
};
const near = (v) => (Math.abs(v) < 0.04 ? 0 : v); // the middle is easy to find
</script>

<template>
  <section class="boost" aria-label="Boosters" :style="{ '--dk': which === 2 ? '#fff' : COLORS[deck] }">
    <div class="which" role="radiogroup" aria-label="Which deck">
      <button v-for="i in [2, ...myDecks]" :key="i" role="radio" :aria-checked="which === i" :class="{ on: which === i }" :style="{ '--dk': i === 2 ? '#fff' : COLORS[i] }" @click="pick(i)">{{ i === 2 ? 'Both decks' : `Deck ${LETTERS[i]}` }}</button>
    </div>
    <div class="ready" aria-label="Ready-made">
      <button v-for="(p, name) in READY" :key="name" :class="{ on: same(p) }" @click="setBoost(deck, { ...NONE, ...p })">{{ name }}</button>
    </div>
    <div class="bands">
      <div v-for="([name, about], k) in BOOSTS" :key="k" class="band" @dblclick="setBoost(deck, { [k]: 0 })">
        <div class="b-top"><b>{{ name }}</b><span>{{ about }}</span></div>
        <div class="b-row">
          <button :aria-label="`Less ${name.toLowerCase()}`" @click="setBoost(deck, { [k]: Math.max(-1, Math.round((values[k] - 0.1) * 10) / 10) })">−</button>
          <div class="b-slide"><i></i><RangeSlider live :model-value="values[k]" :min="-1" :max="1" :label="name" @update:model-value="setBoost(deck, { [k]: near($event) })" /></div>
          <button :aria-label="`More ${name.toLowerCase()}`" @click="setBoost(deck, { [k]: Math.min(1, Math.round((values[k] + 0.1) * 10) / 10) })">+</button>
          <output>{{ read(k) }} dB</output>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.boost {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  max-width: 980px;
  margin: 0 auto;
  padding: 16px;
}
.which,
.ready {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.which button,
.ready button {
  height: 36px;
  padding: 0 14px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.09);
  font-size: 13px;
  font-weight: 700;
}
.ready button {
  border-radius: 18px;
}
.which button.on,
.ready button.on {
  background: var(--dk);
  color: #000;
}
.bands {
  display: grid;
  gap: 10px;
}
.band {
  padding: 12px 14px;
  border-radius: 12px;
  background: linear-gradient(180deg, #1b1b20, #131316);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.b-top {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.b-top b {
  font-size: 15px;
}
.b-top span {
  font-size: 12px;
  color: var(--muted);
}
.b-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}
.b-row > button {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  font-size: 18px;
  font-weight: 700;
}
.b-slide {
  position: relative;
  flex: 1;
}
.b-slide i {
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: rgba(255, 255, 255, 0.35);
}
output {
  width: 62px;
  text-align: right;
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
</style>

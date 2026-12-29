<script setup>
// How the Auto DJ works: how much it does, how it mixes and how long songs stay.
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { dj, STYLES, FEELS, LENGTHS, setFeel, setDj, levelNow } from '../../store/djBoard.js';
import { PLAYS, GROOVES, ENDS, HOW_MANY } from '../../lib/djMoves.js';

defineProps({ inline: { type: Boolean, default: false } }); // part of a page, not a card over it
const emit = defineEmits(['close']);
const groups = computed(() => {
  const out = {};
  for (const [k, [name, about, group]] of Object.entries(STYLES)) (out[group] ||= []).push([k, name, about]);
  return out;
});
const PADS = [
  ['play', 'What is played', PLAYS],
  ['groove', 'The beat', GROOVES],
  ['end', 'How the next song comes in', ENDS],
];
/** Choosing a part of a pad mix also chooses the pad mix itself. */
function choosePad(part, k) {
  setDj('pad', { ...dj.pad, [part]: k });
  if (dj.style !== 'pads') setDj('style', 'pads');
}
const padsEl = ref(null);
/** The pad mixes have their own choices, further down. */
function chooseStyle(k) {
  setDj('style', k);
  if (k === 'pads') padsEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const BARS = { 0: 'Auto', 4: '4 bars', 8: '8 bars', 16: '16 bars', 32: '32 bars' };
const el = ref(null);
const away = (e) => !el.value?.contains(e.target) && !e.target.closest?.('.pilot-set') && emit('close');
const esc = (e) => e.key === 'Escape' && emit('close');
onMounted(() => {
  window.addEventListener('pointerdown', away, true);
  window.addEventListener('keydown', esc);
});
onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', away, true);
  window.removeEventListener('keydown', esc);
});
</script>

<template>
  <section ref="el" class="how" :class="{ inline }" aria-label="Auto DJ settings">
    <h3>How much it does</h3>
    <div class="styles four" role="radiogroup" aria-label="How much the Auto DJ does">
      <button v-for="([name, about], k) in FEELS" :key="k" role="radio" :aria-checked="dj.feel === k" :class="{ on: dj.feel === k }" :title="about" @click="setFeel(k)">{{ name }}</button>
    </div>
    <p class="about lead">{{ FEELS[dj.feel][1] }}.<template v-if="dj.feel === 'night' && !dj.away"> Now: {{ FEELS[levelNow()][0] }}.</template></p>
    <div class="seg">
      <button role="switch" :aria-checked="dj.sounds" :class="{ on: dj.sounds }" title="Risers, crashes, rolls and other sounds in the mixes" @click="setDj('sounds', !dj.sounds)">Sounds</button>
      <button role="switch" :aria-checked="dj.voice" :class="{ on: dj.voice }" title="A shout now and then" @click="setDj('voice', !dj.voice)">Shouts</button>
    </div>
    <h3>When it changes songs</h3>
    <div class="seg" role="radiogroup" aria-label="How much of each song">
      <button v-for="([name, about], k) in LENGTHS" :key="k" role="radio" :aria-checked="dj.length === k" :class="{ on: dj.length === k }" :title="about" @click="setDj('length', k)">{{ name }}</button>
    </div>
    <h3>Transition</h3>
    <div role="radiogroup" aria-label="How songs are mixed">
      <template v-for="(list, group) in groups" :key="group">
        <h4 v-if="group">{{ group }}</h4>
        <div class="styles">
          <button v-for="[k, name, about] in list" :key="k" role="radio" :aria-checked="dj.style === k" :class="{ on: dj.style === k, doing: dj.mixing?.style === k }" :title="about" @click="chooseStyle(k)">{{ name }}</button>
        </div>
      </template>
      <p class="about">{{ STYLES[dj.style][1] }}.</p>
    </div>
    <h3 ref="padsEl">Pad mixes: {{ HOW_MANY }} ways</h3>
    <div v-for="[part, title, all] in PADS" :key="part" role="radiogroup" :aria-label="title">
      <h4>{{ title }}</h4>
      <div class="styles">
        <button role="radio" :aria-checked="!dj.pad[part]" :class="{ on: dj.style === 'pads' && !dj.pad[part] }" @click="choosePad(part, '')">DJ’s choice</button>
        <button v-for="(x, k) in all" :key="k" role="radio" :aria-checked="dj.pad[part] === k" :class="{ on: dj.style === 'pads' && dj.pad[part] === k, doing: dj.mixing?.pad?.[part] === k }" :title="x.about" @click="choosePad(part, k)">{{ x.name }}</button>
      </div>
      <p v-if="dj.style === 'pads' && all[dj.pad[part]]?.about" class="about">{{ all[dj.pad[part]].about }}.</p>
    </div>
    <h3>Length of a transition</h3>
    <div class="seg" role="radiogroup" aria-label="Length of a transition">
      <button v-for="(name, n) in BARS" :key="n" role="radio" :aria-checked="dj.bars === +n" :class="{ on: dj.bars === +n }" @click="setDj('bars', +n)">{{ name }}</button>
    </div>
  </section>
</template>

<style scoped>
.how {
  position: absolute;
  z-index: 20;
  top: calc(var(--safe-t, 0px) + 54px);
  right: 14px;
  width: min(420px, calc(100vw - 20px));
  max-height: calc(100% - 80px);
  overflow-y: auto;
  padding: 4px 16px 16px;
  border-radius: 12px;
  background: #242428;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.7);
}
/* (after the card's own rules) */
.how.inline {
  max-height: none;
  overflow: visible;
  position: static;
  width: 100%;
  max-height: none;
  height: 100%;
  background: none;
  box-shadow: none;
  border-radius: 0;
}
h3 {
  margin: 14px 0 8px;
  font-size: 13px;
  color: var(--muted);
}
h4 {
  margin: 10px 0 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
}
.about {
  margin: 10px 0 0;
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--muted);
}
.seg {
  display: flex;
  gap: 6px;
}
.seg + .seg {
  margin-top: 6px;
}
.seg button {
  flex: 1;
}
button {
  height: 34px;
  padding: 0 8px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.07);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}
button:hover {
  background: rgba(255, 255, 255, 0.14);
}
button.on {
  background: #fff;
  color: #000;
}
.doing:not(.on) {
  box-shadow: inset 0 0 0 2px var(--accent);
}
.styles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.styles.four {
  grid-template-columns: repeat(4, 1fr);
}
.styles button {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.about.lead {
  margin: 8px 0;
}
@media (max-width: 899px) {
  .how {
    right: 10px;
  }
}
/* a phone on its side */
@media (orientation: landscape) and (max-height: 500px) and (max-width: 1100px) {
  .how {
    top: 44px;
    width: min(620px, calc(100vw - 20px));
    max-height: calc(100% - 52px);
  }
  .styles {
    grid-template-columns: repeat(4, 1fr);
  }
}
</style>

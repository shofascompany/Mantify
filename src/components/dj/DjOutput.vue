<script setup>
// Where this deck is heard: with the other one, on one side only, or on a speaker or headphones of its own.
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import Icon from '../Icon.vue';
import { dj, canSplit, findOutputs, setOutput } from '../../store/djBoard.js';
import { COLORS, LETTERS } from './hands.js';

const props = defineProps({ deck: { type: Number, required: true } });
const el = ref(null);
const open = ref(false);
const found = ref([]);
const problem = ref('');
const now = computed(() => dj.outs[props.deck]);
const iconOf = (name) => (/head|ear|bud|airpod/i.test(name) ? 'headphones' : /blue|bt\b|hands-free/i.test(name) ? 'bluetooth' : 'speaker');
const icon = computed(() => (now.value.kind === 'device' ? iconOf(now.value.name) : 'speaker'));
const label = computed(() => ({ main: 'Main output', left: 'Left side', right: 'Right side', device: now.value.name })[now.value.kind]);

const look = async () => (found.value = await findOutputs().catch(() => []));
async function ask() {
  problem.value = '';
  try {
    found.value = await findOutputs(true);
    if (!found.value.length) problem.value = 'No other speakers or headphones are connected.';
  } catch {
    problem.value = 'Your browser needs the microphone permission to name your speakers.';
  }
}
function choose(out) {
  setOutput(props.deck, out);
  open.value = false;
}
const away = (e) => !el.value?.contains(e.target) && (open.value = false);
const esc = (e) => e.key === 'Escape' && (open.value = false);
const listen = (on) => {
  const f = on ? 'addEventListener' : 'removeEventListener';
  window[f]('pointerdown', away, true);
  window[f]('keydown', esc);
  navigator.mediaDevices?.[f]?.('devicechange', look);
};
watch(open, (on) => {
  listen(on);
  if (on) look();
});
onBeforeUnmount(() => listen(false));
</script>

<template>
  <div ref="el" class="out" :style="{ '--dk': COLORS[deck] }">
    <button class="icon-btn" :class="{ on: now.kind !== 'main' }" :title="`Deck ${LETTERS[deck]} plays on: ${label}`" :aria-label="`Where deck ${LETTERS[deck]} is heard: ${label}`" :aria-expanded="open" @click="open = !open"><Icon :name="icon" :size="17" /></button>
    <div v-if="open" class="menu" role="dialog" :aria-label="`Output of deck ${LETTERS[deck]}`">
      <h3>Deck {{ LETTERS[deck] }} plays on</h3>
      <button :class="{ on: now.kind === 'main' }" @click="choose({ kind: 'main', name: '' })"><Icon name="speaker" :size="16" /><span>Main output</span></button>
      <button v-for="x in found" :key="x.id" :class="{ on: now.id === x.id && now.kind === 'device' }" @click="choose({ kind: 'device', ...x })"><Icon :name="iconOf(x.name)" :size="16" /><span>{{ x.name }}</span></button>
      <button v-if="canSplit && !found.length" @click="ask"><Icon name="search" :size="16" /><span>Find my speakers and headphones</span></button>
      <button :class="{ on: now.kind === 'left' }" @click="choose({ kind: 'left', name: '' })"><Icon name="arrow-left" :size="16" /><span>Left side only</span></button>
      <button :class="{ on: now.kind === 'right' }" @click="choose({ kind: 'right', name: '' })"><Icon name="arrow-right" :size="16" /><span>Right side only</span></button>
      <p v-if="problem">{{ problem }}</p>
      <p v-else-if="canSplit && !found.length">The browser asks for the microphone, because only then it names your speakers. Nothing is recorded.</p>
      <p v-else-if="!canSplit">This device sends all sound to one place. With left and right, two speakers or a splitter cable still give each deck its own.</p>
      <p v-else>A deck with its own output doesn't follow the crossfader. Bluetooth speakers play a little late.</p>
    </div>
  </div>
</template>

<style scoped>
.out {
  position: relative;
  flex: none;
}
.icon-btn.on {
  color: var(--dk);
}
.menu {
  position: absolute;
  z-index: 15;
  top: calc(100% + 6px);
  right: 0;
  width: min(290px, 78vw);
  padding: 10px;
  border-radius: 12px;
  background: #2a2a2f;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.75);
}
h3 {
  margin: 2px 6px 8px;
  font-size: 13px;
}
.menu > button {
  width: 100%;
  min-height: 38px;
  padding: 6px 8px;
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 8px;
  text-align: left;
  font-size: 13px;
  font-weight: 600;
}
.menu > button:hover {
  background: rgba(255, 255, 255, 0.08);
}
.menu > button.on {
  color: var(--dk);
}
.menu span {
  min-width: 0;
  overflow-wrap: anywhere;
}
p {
  margin: 8px 6px 2px;
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--muted);
}
</style>

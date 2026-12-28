<script setup>
// The beat machine: ready-made drum patterns, or your own, playing along with the song on its beat.
import { computed } from 'vue';
import DjKnob from './DjKnob.vue';
import PlayPauseIcon from '../PlayPauseIcon.vue';
import { dj, bpmOf, sample, say } from '../../store/djBoard.js';
import { beats, ROWS, PATTERNS, choosePattern, clearPattern, toggleStep, toggleBeats, setBeat } from '../../store/djBoard.js';
import { SAMPLE_NAMES } from '../../lib/djEngine.js';
import { WORDS } from '../../lib/djSets.js';
import { ui } from '../../store/ui.js';

const TINT = { kick: '#ff5a5f', snare: '#ffb02e', clap: '#ffe14d', hat: '#1ed760', open: '#2ed3e6', shaker: '#4d8dff', conga: '#a66bff', log: '#ff6ad5' };
const song = computed(() => dj.decks.find((d, i) => d.playing && bpmOf(d) && (i === dj.front || !dj.decks[dj.front].playing)));
const hits = Object.entries(SAMPLE_NAMES);
const words = Object.entries(WORDS);

// Drag across the steps to draw.
let paint = null;
function down(e, name, i) {
  if (e.button > 0) return;
  e.currentTarget.releasePointerCapture?.(e.pointerId);
  paint = !beats.grid[name][i];
  toggleStep(name, i);
}
const over = (name, i) => paint != null && beats.grid[name][i] !== paint && toggleStep(name, i);
</script>

<template>
  <section class="beats" aria-label="Beat machine" @pointerup="paint = null" @pointerleave="paint = null">
    <div class="machine">
      <header>
        <button class="go" :class="{ on: beats.on }" :aria-label="beats.on ? 'Stop the beat' : 'Start the beat'" @click="toggleBeats"><PlayPauseIcon :playing="beats.on" :size="24" /></button>
        <div class="tempo">
          <b>{{ song ? bpmOf(song).toFixed(1) : beats.bpm }} BPM</b>
          <span>{{ song ? 'Follows the song' : 'Its own tempo until a song plays' }}</span>
        </div>
        <DjKnob :model-value="beats.loud" :min="0" :max="1" :rest="0.8" :size="42" label="Volume" color="#fff" @update:model-value="setBeat('loud', $event)" />
        <DjKnob :model-value="beats.swing" :min="0" :max="1" :rest="0" :size="42" label="Swing" color="#fff" @update:model-value="setBeat('swing', $event)" />
        <DjKnob v-if="!song" :model-value="beats.bpm" :min="70" :max="180" :rest="112" :size="42" label="Tempo" color="#fff" @update:model-value="setBeat('bpm', Math.round($event))" />
      </header>
      <div class="patterns" role="radiogroup" aria-label="Pattern">
        <button v-for="(p, name) in PATTERNS" :key="name" role="radio" :aria-checked="beats.name === name" :class="{ on: beats.name === name }" @click="choosePattern(name)">{{ name }}</button>
        <button @click="clearPattern">Empty</button>
      </div>
      <div class="grid">
        <div v-for="(label, name) in ROWS" :key="name" class="row" :style="{ '--t': TINT[name] }">
          <button class="name" :title="`Hear the ${label.toLowerCase()}`" @pointerdown="sample(name, { gain: 0.8 })">{{ label }}</button>
          <button v-for="(on, i) in beats.grid[name]" :key="i" class="step" :class="{ on, four: i % 4 === 0, now: beats.on && beats.step === i }" :aria-label="`${label}, step ${i + 1}`" :aria-pressed="on" @pointerdown="down($event, name, i)" @pointerenter="over(name, i)" @keydown.enter.prevent="toggleStep(name, i)"></button>
        </div>
      </div>
    </div>
    <div class="shots">
      <h3>Sounds</h3>
      <div class="many" :class="{ wide: !ui.isMobile }">
        <button v-for="[k, name] in hits" :key="k" class="shot" @pointerdown="sample(k)" @keydown.enter.prevent="sample(k)">{{ name }}</button>
      </div>
      <h3>Shouts</h3>
      <div class="many words">
        <button v-for="[k, text] in words" :key="k" class="shot word" @click="say(k)">{{ text.replace(/[.!]$/, '') }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.beats {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 14px;
}
.machine,
.shots {
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: none;
  padding: 14px 16px;
  border-radius: 12px;
  background: linear-gradient(180deg, #1b1b20, #131316);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.machine {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
header {
  display: flex;
  align-items: center;
  gap: 16px;
}
.go {
  width: 54px;
  height: 54px;
  flex: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: #fff;
  color: #000;
}
.go.on {
  background: var(--accent);
}
.tempo {
  flex: 1;
  min-width: 0;
}
.tempo b {
  display: block;
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}
.tempo span {
  font-size: 12px;
  color: var(--muted);
}
.patterns {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}
.patterns button {
  flex: none;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.07);
}
.patterns button.on {
  background: #fff;
  color: #000;
}
.grid {
  flex: 1;
  min-height: 240px;
  display: grid;
  grid-auto-rows: 1fr;
  gap: 5px;
  touch-action: pan-y;
}
.row {
  display: grid;
  grid-template-columns: 76px repeat(16, minmax(0, 1fr));
  gap: 4px;
}
.name {
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  color: var(--t);
}
.step {
  min-height: 24px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.07);
}
.step.four {
  background: rgba(255, 255, 255, 0.14);
}
.step:hover {
  background: rgba(255, 255, 255, 0.22);
}
.step.on {
  background: var(--t);
}
.step.now {
  box-shadow: inset 0 0 0 2px #fff;
}
h3 {
  font-size: 15px;
  margin: 0 0 8px;
}
.many {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
  gap: 6px;
  margin-bottom: 16px;
}
.shot {
  min-height: 42px;
  padding: 4px 6px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.08);
  border-bottom: 2px solid rgba(255, 255, 255, 0.14);
  touch-action: manipulation;
}
.shot:hover {
  background: rgba(255, 255, 255, 0.15);
}
.shot:active {
  background: var(--accent);
  color: #000;
}
.words {
  grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
}
@media (max-width: 899px) {
  .beats {
    display: block;
    overflow-y: auto;
  }
  .machine {
    margin-bottom: 10px;
    padding: 12px 10px;
  }
  header {
    gap: 10px;
  }
  .tempo b {
    font-size: 17px;
  }
  .row {
    grid-template-columns: 54px repeat(16, minmax(0, 1fr));
    gap: 2px;
  }
  .name {
    font-size: 10px;
  }
  .step {
    min-height: 30px;
    border-radius: 3px;
  }
}
</style>

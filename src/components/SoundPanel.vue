<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import RangeSlider from './RangeSlider.vue';
import ToggleSwitch from './ToggleSwitch.vue';
import {
  player,
  EQ_BANDS,
  EQ_PRESETS,
  setEqPreset,
  setEqBand,
  setEqEnabled,
  setSpeed,
  setSleepTimer,
  cancelSleep,
} from '../store/player.js';

const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
const sleepOptions = [5, 15, 30, 45, 60, 90];
const bandLabel = (f) => (f >= 1000 ? `${f / 1000}k` : `${f}`);

function pickPreset(name) {
  if (!player.eq.enabled) setEqEnabled(true);
  setEqPreset(name);
}

const now = ref(Date.now());
let tick;
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 1000)));
onBeforeUnmount(() => clearInterval(tick));

const sleepLeft = computed(() => {
  if (!player.sleepAt) return '';
  const s = Math.max(0, Math.round((player.sleepAt - now.value) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
});
</script>

<template>
  <div class="sound">
    <section class="block">
      <div class="block-head">
        <div>
          <h3>Equalizer</h3>
          <p class="muted">Shape the sound with presets or your own mix.</p>
        </div>
        <ToggleSwitch :model-value="player.eq.enabled" label="Equalizer" @update:model-value="setEqEnabled" />
      </div>
      <div class="chips presets" :class="{ off: !player.eq.enabled }">
        <button
          v-for="name in Object.keys(EQ_PRESETS)"
          :key="name"
          class="chip"
          :class="{ on: player.eq.preset === name }"
          @click="pickPreset(name)"
        >
          {{ name }}
        </button>
        <span v-if="player.eq.preset === 'Custom'" class="chip on">Custom</span>
      </div>
      <div class="bands" :class="{ off: !player.eq.enabled }">
        <div v-for="(f, i) in EQ_BANDS" :key="f" class="band">
          <span class="db">{{ player.eq.gains[i] > 0 ? '+' : '' }}{{ Math.round(player.eq.gains[i]) }}</span>
          <div class="slider">
            <RangeSlider
              vertical
              :min="-12"
              :max="12"
              :step="1"
              :model-value="player.eq.gains[i]"
              live
              :label="`${bandLabel(f)} Hz`"
              :disabled="!player.eq.enabled"
              @update:model-value="setEqBand(i, $event)"
            />
          </div>
          <span class="hz">{{ bandLabel(f) }}</span>
        </div>
      </div>
    </section>

    <section class="block">
      <h3>Playback speed</h3>
      <div class="chips">
        <button v-for="s in speeds" :key="s" class="chip" :class="{ on: player.speed === s }" @click="setSpeed(s)">{{ s }}×</button>
      </div>
    </section>

    <section class="block">
      <div class="block-head">
        <div>
          <h3>Sleep timer</h3>
          <p v-if="player.sleepAt" class="accent-text">Music stops in {{ sleepLeft }}</p>
          <p v-else-if="player.sleepEndOfTrack" class="accent-text">Music stops after this song</p>
          <p v-else class="muted">Fall asleep to your music.</p>
        </div>
        <button v-if="player.sleepAt || player.sleepEndOfTrack" class="btn btn-outline btn-sm" @click="cancelSleep(false)">Turn off</button>
      </div>
      <div class="chips wrap">
        <button v-for="m in sleepOptions" :key="m" class="chip" @click="setSleepTimer(m)">{{ m }} min</button>
        <button class="chip" :class="{ on: player.sleepEndOfTrack }" @click="setSleepTimer('end')">End of song</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.block {
  background: #242424;
  border-radius: 8px;
  padding: 16px;
  margin-top: 12px;
}
.block:first-child {
  margin-top: 4px;
}
.block h3 {
  font-size: 16px;
  font-weight: 700;
  margin-bottom: 4px;
}
.block p {
  font-size: 13px;
}
.block-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.block > .chips {
  margin-top: 10px;
}
.chips.wrap {
  flex-wrap: wrap;
}
.presets.off,
.bands.off {
  opacity: 0.55;
}
.bands {
  display: flex;
  justify-content: space-between;
  gap: 2px;
  margin-top: 16px;
  height: 180px;
}
.band {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.slider {
  flex: 1;
  display: flex;
  justify-content: center;
  width: 100%;
}
.db,
.hz {
  font-size: 10.5px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.small {
  height: 32px;
  padding: 0 12px;
  font-size: 13px;
}
</style>

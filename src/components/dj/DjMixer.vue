<script setup>
// The mixer between the decks: gain, equalizer, filter, voice cut and fader per deck, with level lights.
import RangeSlider from '../RangeSlider.vue';
import DjKnob from './DjKnob.vue';
import { dj, setKnob, level } from '../../store/dj.js';
import { ui } from '../../store/ui.js';
import { useFrames, COLORS, LETTERS } from './hands.js';
import { flat } from '../../lib/sideways.js';

const size = () => (flat.value ? 46 : ui.isMobile ? 56 : 34);
const bars = [];
const held = [0, 0];
useFrames(() => {
  for (const i of [0, 1]) {
    held[i] = Math.max(level(i), held[i] * 0.93);
    if (bars[i]) bars[i].style.clipPath = `inset(${100 - Math.min(100, held[i] ** 0.6 * 100)}% 0 0 0)`;
  }
});
</script>

<template>
  <section class="mixer" aria-label="Mixer">
    <div v-for="i in [0, 1]" :key="i" class="ch" :class="{ flip: i === 1 }">
      <div class="knobs">
        <DjKnob :model-value="dj.decks[i].gain" :min="0" :max="2" :rest="1" :size="size()" label="Gain" :color="COLORS[i]" @update:model-value="setKnob(i, 'gain', $event)" />
        <DjKnob v-for="[k, name] in [['high', 'High'], ['mid', 'Mid'], ['low', 'Low']]" :key="k" :model-value="dj.decks[i][k]" :size="size()" :label="name" :color="COLORS[i]" @update:model-value="setKnob(i, k, $event)" />
        <DjKnob :model-value="dj.decks[i].filter" :size="size()" label="Filter" :color="COLORS[i]" @update:model-value="setKnob(i, 'filter', $event)" />
      </div>
      <div class="col">
        <div class="fade">
          <span class="vu"><span :ref="(el) => (bars[i] = el)" class="lit"></span></span>
          <RangeSlider vertical live :model-value="dj.decks[i].fader" :label="`Volume of deck ${LETTERS[i]}`" @update:model-value="setKnob(i, 'fader', $event)" />
        </div>
        <button class="voice" :class="{ on: dj.decks[i].vocal > 0 }" :style="{ '--dk': COLORS[i] }" title="Turns the singing down" @click="setKnob(i, 'vocal', dj.decks[i].vocal ? 0 : 1)">Less<br />vocals</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.mixer {
  display: flex;
  justify-content: center;
  gap: 14px;
  padding: 10px 14px;
  border-radius: 12px;
  background: linear-gradient(180deg, #1b1b20, #131316);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.ch {
  display: flex;
  gap: 10px;
}
.ch.flip {
  flex-direction: row-reverse;
}
.knobs {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 4px;
}
.col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: 44px;
}
.fade {
  flex: 1;
  min-height: 120px;
  display: flex;
  gap: 8px;
}
.flip .fade {
  flex-direction: row-reverse;
}
.vu {
  position: relative;
  width: 8px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.09);
  overflow: hidden;
}
.lit {
  position: absolute;
  inset: 0;
  background: linear-gradient(0deg, #1ed760 0 62%, #ffd23e 62% 86%, #ff3b4e 86%);
  clip-path: inset(100% 0 0 0);
}
.voice {
  width: 44px;
  padding: 5px 0;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
  font-size: 10px;
  line-height: 1.15;
  font-weight: 700;
  color: var(--muted);
}
.voice.on {
  background: color-mix(in srgb, var(--dk) 24%, transparent);
  color: var(--dk);
}
@media (max-width: 899px) {
  .mixer {
    gap: 0;
    padding: 14px 6px;
  }
  .ch {
    flex: 1;
    justify-content: space-evenly;
  }
  .ch + .ch {
    border-left: 1px solid rgba(255, 255, 255, 0.08);
  }
  .col {
    width: 60px;
  }
  .fade {
    gap: 12px;
  }
  .fade :deep(.track) {
    width: 6px;
  }
  .fade :deep(.thumb) {
    width: 34px;
    height: 20px;
    margin: 0 0 -10px -17px;
    border-radius: 5px;
  }
  .vu {
    width: 10px;
  }
  .voice {
    width: 60px;
    font-size: 11px;
  }
}
@media (orientation: landscape) and (max-height: 500px) and (max-width: 1100px) {
  .mixer {
    gap: 0;
    padding: 8px;
  }
  .ch {
    flex: 1;
    justify-content: space-evenly;
  }
  .ch + .ch {
    border-left: 1px solid rgba(255, 255, 255, 0.08);
  }
  .knobs {
    display: grid;
    grid-template-columns: repeat(3, auto);
    align-content: space-evenly;
    justify-items: center;
    gap: 4px 14px;
  }
  .fade {
    min-height: 60px;
  }
  .col {
    width: 60px;
    gap: 6px;
  }
}
</style>

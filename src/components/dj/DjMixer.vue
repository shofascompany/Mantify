<script setup>
// The mixer between the decks: gain, equalizer, filter, voice cut and fader per deck, with level lights.
import RangeSlider from '../RangeSlider.vue';
import DjKnob from './DjKnob.vue';
import { dj, setKnob, setCurve, level, myDecks } from '../../store/djBoard.js';
import { CURVES } from '../../lib/djEngine.js';
import { ui } from '../../store/ui.js';
import { useFrames, COLORS, LETTERS } from './hands.js';
import { flat } from '../../lib/sideways.js';

const size = () => (flat.value ? 46 : ui.isMobile ? 56 : 34);
/** The picture of a curve: how loud each deck is while the crossfader goes across. */
const pictures = Object.fromEntries(Object.entries(CURVES).map(([k, [, , f]]) => [k, [0, 1].map((d) => Array.from({ length: 13 }, (_, n) => `${n ? 'L' : 'M'}${(2 + (n / 12) * 20).toFixed(1)} ${(13 - f(n / 12)[d] * 11).toFixed(1)}`).join(' '))]));
const bars = [];
const held = [0, 0];
useFrames(() => {
  for (const i of [0, 1]) {
    held[i] = Math.max(level(i), held[i] * 0.93);
    if (held[i] < 0.0005) held[i] = 0;
    const up = `translateY(-${Math.min(100, held[i] ** 0.6 * 100).toFixed(1)}%)`;
    if (bars[i] && bars[i].style.transform !== up) bars[i].style.transform = up;
  }
});
</script>

<template>
  <section class="mixer" aria-label="Mixer">
   <div class="chans">
    <div v-for="i in myDecks" :key="i" class="ch" :class="{ flip: i === 1 }">
      <div class="knobs">
        <DjKnob :model-value="dj.decks[i].gain" :min="0" :max="2" :rest="1" :size="size()" label="Gain" :color="COLORS[i]" @update:model-value="setKnob(i, 'gain', $event)" />
        <DjKnob v-for="[k, name] in [['high', 'High'], ['mid', 'Mid'], ['low', 'Low']]" :key="k" :model-value="dj.decks[i][k]" :size="size()" :label="name" :color="COLORS[i]" @update:model-value="setKnob(i, k, $event)" />
        <DjKnob :model-value="dj.decks[i].filter" :size="size()" label="Filter" :color="COLORS[i]" @update:model-value="setKnob(i, 'filter', $event)" />
      </div>
      <div class="col">
        <div class="fade">
          <span class="vu"><span class="lit"></span><span :ref="(el) => (bars[i] = el)" class="dark"></span></span>
          <RangeSlider vertical live :model-value="dj.decks[i].fader" :label="`Volume of deck ${LETTERS[i]}`" @update:model-value="setKnob(i, 'fader', $event)" />
        </div>
        <button class="voice" :class="{ on: dj.decks[i].vocal > 0 }" :style="{ '--dk': COLORS[i] }" title="Turns the singing down" @click="setKnob(i, 'vocal', dj.decks[i].vocal ? 0 : 1)">Less<br />vocals</button>
      </div>
    </div>
   </div>
    <div class="curves" role="radiogroup" aria-label="How the crossfader works">
      <button v-for="([name, about], k) in CURVES" :key="k" role="radio" :aria-checked="dj.curve === k" :class="{ on: dj.curve === k }" :title="`${name} crossfader: ${about.toLowerCase()}`" :aria-label="`${name} crossfader`" @click="setCurve(k)">
        <svg viewBox="0 0 24 15" width="24" height="15" fill="none" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path :d="pictures[k][0]" :stroke="COLORS[0]" /><path :d="pictures[k][1]" :stroke="COLORS[1]" /></svg>
        <span>{{ name }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.mixer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 12px;
  background: linear-gradient(180deg, #1b1b20, #131316);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.chans {
  flex: 1;
  min-height: 0;
  display: flex;
  justify-content: center;
  gap: 14px;
}
.curves {
  display: flex;
  justify-content: center;
  gap: 3px;
}
.curves button {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px 2px 3px;
  border-radius: 6px;
  font-size: 9.5px;
  font-weight: 700;
  color: var(--muted);
}
.curves svg {
  opacity: 0.6;
}
.curves button:hover {
  color: #fff;
}
.curves .on {
  color: #fff;
  background: rgba(255, 255, 255, 0.13);
}
.curves .on svg {
  opacity: 1;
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
}
.dark {
  position: absolute;
  inset: 0;
  background: #2b2b2f;
  will-change: transform;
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
    padding: 14px 6px 8px;
  }
  .chans {
    gap: 0;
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
    gap: 4px;
    padding: 6px 8px 4px;
  }
  .chans {
    gap: 0;
  }
  .curves button {
    flex-direction: row;
    justify-content: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 4px;
    font-size: 11px;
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

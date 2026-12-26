<script setup>
// The automatic DJ: the song playing, the one coming, and how they are mixed.
import { computed } from 'vue';
import Icon from '../Icon.vue';
import CoverArt from '../CoverArt.vue';
import PlayPauseIcon from '../PlayPauseIcon.vue';
import DjWheel from './DjWheel.vue';
import DjSpectrum from './DjSpectrum.vue';
import { dj, STYLES, FEELS, LENGTHS, setFeel, keyOf, bpmOf, toggleMix, mixNow, setAuto, seekDeck } from '../../store/dj.js';
import { formatTime } from '../../lib/format.js';
import { COLORS } from './hands.js';

const front = computed(() => dj.decks[dj.front]);
const next = computed(() => dj.decks[1 - dj.front]);
const playing = computed(() => dj.decks.some((d) => d.playing));
const mixIn = computed(() => (dj.mixAt == null ? null : Math.max(0, (dj.mixAt - front.value.pos) / front.value.rate)));
const status = computed(() => {
  if (dj.mixing) return `${STYLES[dj.mixing.style][0]} into the next song`;
  if (!dj.auto) return 'Auto DJ is off: you are mixing';
  if (dj.waiting) return 'The next song is almost here…';
  if (dj.move) return `${dj.move.name}…`;
  if (front.value.status === 'loading') return `${front.value.step}${front.value.pct ? ` ${Math.round(front.value.pct * 100)}%` : '…'}`;
  if (next.value.status === 'loading') return `Getting the next song ready${next.value.pct ? ` ${Math.round(next.value.pct * 100)}%` : '…'}`;
  if (next.value.status !== 'ready') return dj.line.length ? 'Choosing the best next song…' : 'Finding songs with the same vibe…';
  if (!playing.value) return 'Paused';
  return mixIn.value == null ? '' : mixIn.value < 1 ? 'The next song comes in now' : `${dj.coming ? STYLES[dj.coming.style][0] : 'Next song'} in ${formatTime(mixIn.value)}`;
});
const BARS = { 0: 'Auto', 4: '4 bars', 8: '8 bars', 16: '16 bars' };
</script>

<template>
  <section class="auto" aria-label="Automatic mix">
    <div class="stage">
      <DjSpectrum class="spectrum" />
      <div class="now">
        <DjWheel :deck="dj.front" class="a-disc" />
        <div class="names">
          <div class="title">{{ front.track?.title }}</div>
          <div class="artist ellipsis">{{ front.track?.artist }}</div>
          <div v-if="dj.set" class="set" :style="{ '--a': dj.set.colors[0], '--b': dj.set.colors[1] }">{{ dj.set.name }}</div>
          <div class="facts">
            <span v-if="bpmOf(front)"><b>{{ bpmOf(front).toFixed(0) }}</b> BPM</span>
            <span v-if="front.info?.camelot"><b>{{ keyOf(front) }}</b> {{ front.pitch ? '' : front.info.key }}</span>
            <span v-if="front.info?.energy">Energy <b>{{ front.info.energy }}</b></span>
            <span v-if="front.duration"><b>{{ formatTime(front.pos) }}</b> / {{ formatTime(front.duration) }}</span>
          </div>
        </div>
      </div>

      <div class="next" :class="{ waiting: !next.track }" :style="{ '--dk': COLORS[1 - dj.front] }">
        <CoverArt v-if="next.track" :track="next.track" class="n-cover" />
        <span v-else class="n-cover none"><span class="spinner"></span></span>
        <div class="n-names">
          <div class="n-label">Next</div>
          <div class="n-title ellipsis">{{ next.track?.title || 'Choosing…' }}</div>
          <div class="artist ellipsis">{{ next.track?.artist }}</div>
        </div>
        <span v-if="next.info" class="n-facts">{{ next.info.bpm.toFixed(0) }}<br />{{ next.info.camelot }}</span>
      </div>
    </div>

    <div class="status" role="status">
      <span class="bar"><span :style="{ width: `${(dj.mixing?.p || 0) * 100}%`, background: `linear-gradient(90deg, ${COLORS[dj.mixing?.from ?? 0]}, ${COLORS[dj.mixing?.to ?? 1]})` }"></span></span>
      {{ status }}
    </div>

    <div class="controls">
      <button class="round" aria-label="Back to the start of the song" title="Back to the start of the song" :disabled="front.status !== 'ready'" @click="seekDeck(dj.front, front.info.downbeat)"><Icon name="prev" :size="22" /></button>
      <button class="round big" :aria-label="playing ? 'Pause' : 'Play'" :disabled="front.status !== 'ready'" @click="toggleMix"><PlayPauseIcon :playing="playing" :size="28" /></button>
      <button class="mix" :disabled="!dj.auto || !!dj.mixing || next.status !== 'ready'" title="Mix into the next song on the next bar" @click="mixNow"><Icon name="next" :size="18" /> Mix now</button>
    </div>

    <div class="pilot" :class="{ on: dj.auto }">
      <button class="sw" role="switch" :aria-checked="dj.auto" @click="setAuto(!dj.auto)">
        <i></i><span><b>Auto DJ</b><small>Mixes, effects and knobs by itself</small></span>
      </button>
      <div class="seg">
        <button role="switch" :aria-checked="dj.sounds" :class="{ on: dj.sounds }" title="Risers, crashes, rolls and other sounds in the mixes" :disabled="!dj.auto" @click="dj.sounds = !dj.sounds">Sounds</button>
        <button role="switch" :aria-checked="dj.voice" :class="{ on: dj.voice }" title="A shout now and then" :disabled="!dj.auto" @click="dj.voice = !dj.voice">Shouts</button>
      </div>
      <div class="seg" role="radiogroup" aria-label="How much the Auto DJ does">
        <button v-for="([name, about], k) in FEELS" :key="k" role="radio" :aria-checked="dj.feel === k" :class="{ on: dj.feel === k }" :title="about" :disabled="!dj.auto" @click="setFeel(k)">{{ name }}</button>
      </div>
    </div>

    <div class="options">
      <div class="styles" role="radiogroup" aria-label="How songs are mixed">
        <button v-for="([name, about], k) in STYLES" :key="k" role="radio" :aria-checked="dj.style === k" :class="{ on: dj.style === k, doing: dj.mixing?.style === k }" :title="about" @click="dj.style = k">{{ name }}</button>
      </div>
      <div class="more">
        <div class="seg" role="radiogroup" aria-label="Length of a transition">
          <span>Transition</span>
          <button v-for="(name, n) in BARS" :key="n" role="radio" :aria-checked="dj.bars === +n" :class="{ on: dj.bars === +n }" @click="dj.bars = +n">{{ name }}</button>
        </div>
        <div class="seg" role="radiogroup" aria-label="How much of each song">
          <span>Switch</span>
          <button v-for="([name, about], k) in LENGTHS" :key="k" role="radio" :aria-checked="dj.length === k" :class="{ on: dj.length === k }" :title="about" @click="dj.length = k">{{ name }}</button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.auto {
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  gap: 16px;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: none;
  padding: 12px 24px;
  border-radius: 12px;
}
.auto::-webkit-scrollbar {
  display: none;
}
.stage {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.stage > * {
  position: relative;
}
.stage .spectrum {
  position: absolute;
  inset: auto 0 0;
  height: 78%;
  opacity: 0.22;
  pointer-events: none;
  mask-image: linear-gradient(90deg, transparent, #000 25%, #000 85%, transparent);
}
.set {
  display: inline-block;
  margin-top: 10px;
  padding: 5px 12px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 800;
  background: linear-gradient(135deg, var(--a), var(--b));
}
.now {
  display: flex;
  align-items: center;
  gap: 28px;
  min-width: 0;
}
.a-disc {
  width: clamp(120px, 19vh, 300px);
  flex: none;
}
.names {
  min-width: 0;
}
.title {
  font-size: clamp(24px, 2.8vw, 44px);
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.08;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.artist {
  color: var(--muted);
  margin-top: 6px;
  font-size: 16px;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 16px;
  font-size: 13px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.facts b {
  color: #fff;
  font-size: 16px;
}
.next {
  display: flex;
  align-items: center;
  gap: 14px;
  align-self: flex-start;
  max-width: 100%;
  min-width: min(420px, 100%);
  padding: 8px 16px 8px 8px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.06);
  border-left: 3px solid var(--dk);
}
.n-cover {
  width: 56px;
  flex: none;
}
.n-cover.none {
  height: 56px;
  display: grid;
  place-items: center;
}
.n-names {
  flex: 1;
  min-width: 0;
}
.n-names .artist {
  font-size: 13px;
  margin-top: 1px;
}
.n-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--dk);
}
.n-title {
  font-size: 16px;
  font-weight: 700;
}
.n-facts {
  text-align: right;
  font-size: 13px;
  line-height: 1.4;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.status {
  font-size: 13px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.bar {
  display: block;
  height: 4px;
  border-radius: 2px;
  margin-bottom: 8px;
  background: rgba(255, 255, 255, 0.1);
  overflow: hidden;
}
.bar span {
  display: block;
  height: 100%;
}
.controls {
  display: flex;
  align-items: center;
  gap: 14px;
}
.round {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  display: grid;
  place-items: center;
}
.round:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
}
.round.big {
  width: 64px;
  height: 64px;
  background: #fff;
  color: #000;
}
.round.big:hover:not(:disabled) {
  background: #fff;
  transform: scale(1.04);
}
.mix {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  padding: 0 24px;
  border-radius: 24px;
  background: var(--accent);
  color: #000;
  font-weight: 800;
  font-size: 15px;
}
.mix:hover:not(:disabled) {
  background: var(--accent-hover);
}
.options {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.styles {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.styles button {
  height: 32px;
  padding: 0 14px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
  font-size: 13px;
  font-weight: 700;
}
.styles button:hover {
  background: rgba(255, 255, 255, 0.14);
}
.styles button.on {
  background: #fff;
  color: #000;
}
.styles button.doing:not(.on) {
  box-shadow: inset 0 0 0 2px var(--accent);
}
.more {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 20px;
}
.seg {
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 13px;
}
.seg span {
  color: var(--muted);
  margin-right: 6px;
}
.seg button {
  height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  font-weight: 700;
  color: var(--muted);
}
.seg button.on {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}
.pilot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 20px;
  padding: 10px 14px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.06);
}
.pilot.on {
  background: rgba(30, 215, 96, 0.14);
}
.sw {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  text-align: left;
}
.sw b {
  display: block;
  font-size: 15px;
}
.sw small {
  font-size: 12px;
  color: var(--muted);
}
.sw i {
  position: relative;
  width: 34px;
  height: 20px;
  border-radius: 10px;
  background: #55555c;
  transition: background 0.15s;
}
.sw i::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s;
}
.pilot.on .sw i {
  background: var(--accent);
}
.pilot.on .sw i::after {
  transform: translateX(14px);
}
@media (max-width: 899px) {
  .auto {
    padding: 8px 16px 16px;
    justify-content: flex-start;
    gap: 14px;
  }
  .now {
    flex-direction: column;
    gap: 14px;
    text-align: center;
  }
  .names {
    max-width: 100%;
  }
  .a-disc {
    width: min(58vw, 25vh);
  }
  .title {
    font-size: 24px;
    -webkit-line-clamp: 2;
  }
  .facts {
    justify-content: center;
    margin-top: 8px;
  }
  .next {
    align-self: stretch;
  }
  .controls {
    justify-content: center;
  }
  .styles {
    flex-wrap: nowrap;
    overflow-x: auto;
    margin: 0 -16px;
    padding: 0 16px;
    scrollbar-width: none;
  }
  .styles button {
    flex: none;
  }
}
</style>

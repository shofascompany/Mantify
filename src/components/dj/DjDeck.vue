<script setup>
// One deck: the song and its tempo and key, the record, play / cue / sync, the tempo slider and the pads.
// A song can be dropped on it from the list.
import { ref, computed } from 'vue';
import Icon from '../Icon.vue';
import PlayPauseIcon from '../PlayPauseIcon.vue';
import RangeSlider from '../RangeSlider.vue';
import CoverArt from '../CoverArt.vue';
import DjWheel from './DjWheel.vue';
import DjOverview from './DjOverview.vue';
import DjPads from './DjPads.vue';
import DjOutput from './DjOutput.vue';
import { dj, bpmOf, toggleDeck, cueDeck, toggleSync, setKeylock, slideRate, setLoop, scaleLoop, loadDeck, ejectDeck, pauseDeck, setPitch, matchKey, keyOf, setDj } from '../../store/djBoard.js';
import { formatTime } from '../../lib/format.js';
import { COLORS, LETTERS, dragged } from './hands.js';

const props = defineProps({ deck: { type: Number, required: true }, pads: { type: Boolean, default: true } });
const d = computed(() => dj.decks[props.deck]);
const ready = computed(() => d.value.status === 'ready');
const left = computed(() => Math.max(0, (d.value.duration - d.value.pos) / d.value.rate));
const percent = computed(() => ((d.value.rate - 1) * 100).toFixed(1));
const loopName = computed(() => {
  const b = d.value.loop?.beats ?? 4;
  return b >= 1 ? b : `1/${Math.round(1 / b)}`;
});

// A loop lets go by itself after so many rounds.
const ROUNDS = [2, 4, 8, 0];
const nextRounds = () => setDj('loopFor', ROUNDS[(ROUNDS.indexOf(dj.loopFor) + 1) % ROUNDS.length]);

const RANGES = [0.08, 0.16, 0.5];
const nextRange = () => setDj('range', RANGES[(RANGES.indexOf(dj.range) + 1) % RANGES.length]);

const over = ref(false);
function drop() {
  over.value = false;
  if (dragged.value) loadDeck(props.deck, dragged.value);
}
</script>

<template>
  <section
    class="deck"
    :data-deck="deck"
    :class="{ over, flip: deck === 1, front: dj.auto && dj.front === deck }"
    :style="{ '--dk': COLORS[deck] }"
    :aria-label="`Deck ${LETTERS[deck]}`"
    @dragover.prevent="over = true"
    @dragleave="over = false"
    @drop.prevent="drop"
  >
    <header class="head">
      <CoverArt v-if="d.track" :track="d.track" class="cover" />
      <span v-else class="letter">{{ LETTERS[deck] }}</span>
      <div class="names">
        <div class="title ellipsis">{{ d.track?.title || `Deck ${LETTERS[deck]}` }}</div>
        <div class="artist ellipsis" :class="{ bad: d.status === 'error' }">{{ d.status === 'error' ? d.step : d.track?.artist || 'Load a song from the list' }}</div>
      </div>
      <div class="num">
        <b>{{ bpmOf(d) ? bpmOf(d).toFixed(1) : '–' }}</b>
        <span>BPM</span>
      </div>
      <div class="num key">
        <b>{{ keyOf(d) || '–' }}</b>
        <span>{{ d.pitch ? `${d.pitch > 0 ? '+' : ''}${d.pitch}` : d.info?.key || 'Key' }}</span>
      </div>
      <DjOutput v-if="!dj.auto && !dj.away" :deck="deck" />
      <button v-if="d.track" class="icon-btn" title="Take the song off this deck" aria-label="Take the song off this deck" @click="ejectDeck(deck)"><Icon name="close" :size="14" /></button>
    </header>

    <DjOverview :deck="deck" />
    <div class="times">
      <span>{{ formatTime(d.pos) }}</span>
      <span>-{{ formatTime(left) }}</span>
    </div>

    <div class="body">
      <DjWheel :deck="deck" class="wheel" />
      <div class="tempo">
        <button class="mini" title="How far the slider reaches" @click="nextRange">±{{ dj.range * 100 }}</button>
        <RangeSlider vertical live :model-value="d.rate" :min="1 - dj.range" :max="1 + dj.range" :disabled="!ready" label="Tempo" @update:model-value="slideRate(deck, $event)" @dblclick="slideRate(deck, 1)" />
        <button class="mini val" title="Back to the song's own tempo" @click="slideRate(deck, 1)">{{ percent > 0 ? '+' : '' }}{{ percent }}%</button>
      </div>
      <div class="work">
        <div class="loops">
          <button class="mini" :disabled="!d.loop" aria-label="Half as long" @click="scaleLoop(deck, 0.5)">½</button>
          <button class="loop" :class="{ on: d.loop }" :disabled="!ready" @click="setLoop(deck, d.loop ? null : 4)"><Icon name="repeat" :size="12" /> {{ loopName }}</button>
          <button class="mini" :disabled="!d.loop" aria-label="Twice as long" @click="scaleLoop(deck, 2)">×2</button>
          <button class="mini" :title="dj.loopFor ? `Loops let go after ${dj.loopFor} rounds` : 'Loops go on until you stop them'" @click="nextRounds">{{ dj.loopFor ? `${dj.loopFor} rounds` : 'No limit' }}</button>
        </div>
        <div class="loops">
          <button class="mini" :disabled="!ready" aria-label="Key down" title="Key down" @click="setPitch(deck, d.pitch - 1)">♭</button>
          <button class="mini" :disabled="!ready" aria-label="Key up" title="Key up" @click="setPitch(deck, d.pitch + 1)">♯</button>
          <button class="flag" :class="{ on: d.pitch }" :disabled="!ready" title="Moves the key so it fits the other deck" @click="d.pitch ? setPitch(deck, 0) : matchKey(deck)">{{ d.pitch ? 'Own key' : 'Match key' }}</button>
          <button class="flag" :class="{ on: d.keylock }" title="Keep the key when the tempo changes" @click="setKeylock(deck, !d.keylock)">Key lock</button>
          <button class="flag" :disabled="!d.playing" title="Stop like a record player" @click="pauseDeck(deck, 'brake')">Brake</button>
          <button class="flag" :disabled="!d.playing" title="Pull the record back and stop" @click="pauseDeck(deck, 'spin')">Spin back</button>
        </div>
        <DjPads v-if="pads" :deck="deck" class="grow" />
      </div>
    </div>

    <div class="transport">
      <button class="t cue" :disabled="!ready" title="Playing: back to the mark. Stopped: put the mark here" @click="cueDeck(deck)">Cue</button>
      <button class="t play" :class="{ on: d.playing }" :disabled="!ready" :aria-label="d.playing ? `Pause deck ${LETTERS[deck]}` : `Play deck ${LETTERS[deck]}`" @click="toggleDeck(deck)"><PlayPauseIcon :playing="d.playing" :size="20" /></button>
      <button class="t sync" :class="{ on: d.sync }" :disabled="!ready" title="Match the other deck's beat" @click="toggleSync(deck)">Sync</button>
    </div>
  </section>
</template>

<style scoped>
.deck {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 10px 12px 12px;
  border-radius: 12px;
  background: linear-gradient(180deg, #1b1b20, #131316);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.deck.front {
  border-color: color-mix(in srgb, var(--dk) 50%, transparent);
}
.deck.over {
  border-color: var(--dk);
  background: color-mix(in srgb, var(--dk) 14%, #17171b);
}
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.cover,
.letter {
  width: 40px;
  height: 40px;
  flex: none;
}
.letter {
  display: grid;
  place-items: center;
  border-radius: 4px;
  background: var(--dk);
  color: #000;
  font-weight: 800;
  font-size: 20px;
}
.names {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: 15px;
  font-weight: 700;
}
.artist {
  font-size: 12px;
  color: var(--muted);
  margin-top: 1px;
}
.artist.bad {
  color: var(--danger);
}
.num {
  text-align: right;
  line-height: 1.1;
}
.num b {
  display: block;
  font-size: 19px;
  font-variant-numeric: tabular-nums;
  color: var(--dk);
}
.num span {
  font-size: 10px;
  color: var(--muted);
}
.num.key {
  min-width: 34px;
}
.times {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  margin-top: -2px;
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: stretch;
  gap: 12px;
}
.flip .body {
  flex-direction: row-reverse;
}
.wheel {
  width: clamp(120px, 12vw, 176px);
  flex: none;
  align-self: center;
}
.tempo {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 46px;
  flex: none;
}
.tempo .rs {
  flex: 1;
  min-height: 80px;
}
.work {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.grow {
  flex: 1;
}
.loops {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.mini,
.loop,
.flag {
  height: 24px;
  padding: 0 7px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.08);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.mini:hover:not(:disabled),
.flag:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.16);
}
.loop {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 48px;
  justify-content: center;
}
.flag {
  color: var(--muted);
}
.loop.on,
.flag.on {
  background: color-mix(in srgb, var(--dk) 24%, transparent);
  color: var(--dk);
}
.transport {
  display: grid;
  grid-template-columns: 1fr 1.6fr 1fr;
  gap: 8px;
}
.t {
  height: 40px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  font-size: 13px;
  font-weight: 800;
  background: rgba(255, 255, 255, 0.09);
  touch-action: manipulation;
}
.t:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.16);
}
.play {
  background: color-mix(in srgb, var(--dk) 26%, #17171b);
  color: var(--dk);
}
.play:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dk) 40%, #17171b);
}
.play.on,
.sync.on {
  background: var(--dk);
  color: #000;
}
@media (max-width: 899px) {
  .deck {
    padding: 8px 10px 10px;
  }
  .body,
  .flip .body {
    flex-flow: row wrap;
    justify-content: center;
    align-content: flex-start;
    gap: 10px 20px;
    overflow-y: auto; /* play stays in sight on a short screen */
    scrollbar-width: none;
  }
  .wheel {
    width: min(38vw, 20vh);
  }
  .work {
    flex: 1 0 100%;
  }
  .grow {
    flex: none;
  }
  .loops > * {
    flex: 1;
    height: 32px;
    justify-content: center;
  }
  .grow :deep(.pad) {
    min-height: 46px;
  }
  .grow :deep(.banks button) {
    height: 30px;
  }
  .transport {
    gap: 6px;
  }
}
@media (orientation: landscape) and (max-height: 500px) and (max-width: 1100px) {
  .deck {
    gap: 3px;
    padding: 6px 8px;
    overflow: visible;
  }
  .head {
    gap: 7px;
  }
  .cover,
  .letter {
    width: 30px;
    height: 30px;
    font-size: 16px;
  }
  .title {
    font-size: 13px;
  }
  .artist {
    font-size: 11px;
    margin: 0;
  }
  .num b {
    font-size: 15px;
  }
  .num span {
    font-size: 9px;
  }
  .head .icon-btn {
    width: 28px;
    height: 28px;
  }
  .body,
  .flip .body {
    flex-wrap: nowrap;
    align-content: stretch;
    gap: 8px;
    overflow: hidden;
  }
  .flip .body {
    flex-direction: row-reverse;
  }
  .wheel {
    width: auto;
    height: 100%;
    max-height: min(24vh, 12vw);
    aspect-ratio: 1;
  }
  .tempo {
    width: 40px;
    gap: 2px;
  }
  .tempo .rs {
    min-height: 30px;
  }
  .tempo .mini {
    height: 20px;
    padding: 0 4px;
    font-size: 10px;
  }
  .work {
    flex: 1;
    justify-content: center;
    gap: 4px;
  }
  .loops {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .loops > * {
    flex: 1 0 auto;
    height: 26px;
    padding: 0 6px;
  }
  .t {
    height: 32px;
  }
}
</style>

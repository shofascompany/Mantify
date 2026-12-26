<script setup>
// The DJ page: a whole screen of its own. Auto (an endless mix that runs by itself), Sets (ready-made ones
// for every occasion), Decks (two decks and a mixer), Pads (for playing live), Effects, Beats (a drum
// machine) and Lyrics. Phones get the song list as a tab too.
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import RangeSlider from '../components/RangeSlider.vue';
import LyricsPanel from '../components/LyricsPanel.vue';
import DjWave from '../components/dj/DjWave.vue';
import DjDeck from '../components/dj/DjDeck.vue';
import DjMixer from '../components/dj/DjMixer.vue';
import DjPads from '../components/dj/DjPads.vue';
import DjWheel from '../components/dj/DjWheel.vue';
import DjSongList from '../components/dj/DjSongList.vue';
import DjAuto from '../components/dj/DjAuto.vue';
import DjSets from '../components/dj/DjSets.vue';
import DjEffects from '../components/dj/DjEffects.vue';
import DjBeats from '../components/dj/DjBeats.vue';
import { dj, quietPlayer, startEngine, startMix, leaveDj, setCross, setSharp, setMaster, toggleRecording, toggleMix, toggleDeck, mixNow, hotCue, seekDeck, setAuto, startSet, letRollsGo } from '../store/dj.js';
import { stopBeats } from '../store/djBeats.js';
import { setsNow } from '../lib/djSets.js';
import { currentTrack } from '../store/player.js';
import { ui } from '../store/ui.js';
import { formatTime } from '../lib/format.js';
import { COLORS, LETTERS } from '../components/dj/hands.js';

const router = useRouter();
const KEY = 'mantify.dj.mode';
const MODES = { auto: 'Auto', sets: 'Sets', decks: 'Decks', pads: 'Pads', effects: 'Effects', beats: 'Beats', lyrics: 'Lyrics', songs: 'Songs' };
const mode = ref(MODES[localStorage.getItem(KEY)] ? localStorage.getItem(KEY) : 'auto');
watch(mode, (m) => {
  localStorage.setItem(KEY, m);
  letRollsGo();
  nextTick(() => document.querySelector('.modes .on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }));
});
const now = setsNow();
const ALONE = ['songs', 'sets', 'beats']; // these work before a song is chosen
const shownMode = computed(() => (mode.value === 'songs' && !ui.isMobile ? 'auto' : mode.value));
const modes = computed(() => Object.entries(MODES).filter(([k]) => k !== 'songs' || ui.isMobile));
const fresh = computed(() => !dj.decks.some((d) => d.track) && !dj.seed);
const words = computed(() => (dj.decks[dj.front].track ? dj.front : 1 - dj.front));
const phoneDeck = ref(0); // phones show one deck at a time

const glow = computed(() => ({ '--ca': dj.decks[0].track?.color || COLORS[0], '--cb': dj.decks[1].track?.color || COLORS[1], '--x': dj.cross }));

const clock = ref(Date.now());
const timer = setInterval(() => (clock.value = Date.now()), 500);
const recorded = computed(() => formatTime((clock.value - dj.recording) / 1000));

function leave() {
  if (window.history.state?.back) router.back();
  else router.push('/');
}

// The keyboard works the decks here, not the player underneath.
function onKey(e) {
  const tag = (e.target.tagName || '').toLowerCase();
  if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Escape' || tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
  if ((e.key === ' ' || e.key === 'Enter') && tag === 'button') return; // a button answers its own keys
  e.stopImmediatePropagation();
  const cue = '1234'.indexOf(e.key) >= 0 ? [0, '1234'.indexOf(e.key)] : '7890'.indexOf(e.key) >= 0 ? [1, '7890'.indexOf(e.key)] : null;
  const run = {
    ' ': () => (dj.auto ? toggleMix() : toggleDeck(dj.cross > 0.5 ? 1 : 0)),
    a: () => toggleDeck(0),
    b: () => toggleDeck(1),
    m: mixNow,
    ArrowLeft: () => setCross(dj.cross - 0.05),
    ArrowRight: () => setCross(dj.cross + 0.05),
  }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (cue && dj.decks[cue[0]].status === 'ready') hotCue(...cue);
  else if (run) {
    e.preventDefault();
    run();
  }
}
// Dialogs, sliders and knobs handle their own keys, so this listens after them.
const listen = (e) => (e.target.getAttribute?.('role') === 'slider' && e.key.startsWith('Arrow') ? undefined : onKey(e));
// ...and the player underneath never hears what a button here was pressed with.
const hush = (e) => e.target.tagName === 'BUTTON' && e.key !== 'Escape' && e.stopPropagation();
onMounted(() => {
  document.addEventListener('keydown', hush);
  window.addEventListener('keydown', listen, true);
  quietPlayer(); // what was playing pauses as soon as you come in
  startEngine();
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', hush);
  window.removeEventListener('keydown', listen, true);
  clearInterval(timer);
  stopBeats();
  leaveDj();
});
</script>

<template>
  <div class="dj" :class="`m-${shownMode}`" :style="glow">
    <div class="glow" aria-hidden="true"></div>
    <header class="bar">
      <button class="icon-btn back" aria-label="Leave the DJ page" title="Leave the DJ page" @click="leave"><Icon name="chevron-left" :size="22" /></button>
      <h1><Icon name="dj" :size="22" /><span>DJ</span></h1>
      <nav class="modes" role="tablist" aria-label="Mode">
        <button v-for="[k, name] in modes" :key="k" role="tab" :aria-selected="shownMode === k" :class="{ on: shownMode === k }" @click="mode = k">{{ name }}</button>
      </nav>
      <div class="right">
        <button v-if="shownMode !== 'auto'" class="flag autos" role="switch" :aria-checked="dj.auto" :class="{ on: dj.auto }" title="Mixes, effects and knobs by itself" @click="setAuto(!dj.auto)"><Icon name="sparkle" :size="14" /> {{ dj.move && !ui.isMobile ? dj.move.name : 'Auto DJ' }}</button>
        <button class="flag rec" :class="{ on: dj.recording }" :aria-label="dj.recording ? 'Stop recording and save it' : 'Record this mix'" :title="dj.recording ? 'Stop recording and save it' : 'Record this mix'" @click="toggleRecording"><i></i><span>{{ dj.recording ? recorded : 'Record' }}</span></button>
        <label class="vol desk" title="Volume of the mix"><Icon name="volume" :size="16" /><RangeSlider live :model-value="dj.master" label="Volume of the mix" @update:model-value="setMaster" /></label>
      </div>
    </header>

    <p v-if="dj.error" class="error">{{ dj.error }}</p>

    <!-- nothing chosen yet -->
    <div v-else-if="fresh && !ALONE.includes(shownMode)" class="hello">
      <div class="hello-in">
        <h2>Choose the first song</h2>
        <p>It sets the vibe. 99 songs like it line up behind it, each one is mixed into the next on the beat, and new songs keep coming for as long as you play.</p>
        <button v-if="currentTrack" class="from" @click="startMix(currentTrack)">
          <CoverArt :track="currentTrack" class="from-cover" />
          <span class="from-text"><b class="ellipsis">Start from {{ currentTrack.title }}</b><span class="ellipsis">{{ currentTrack.artist }}</span></span>
          <Icon name="play" :size="20" />
        </button>
        <h3>Or start a ready-made set</h3>
        <div class="now">
          <button v-for="s in now" :key="s.name" :style="{ '--a': s.colors[0], '--b': s.colors[1] }" :disabled="!!dj.finding" @click="startSet(s)">{{ dj.finding === s.name ? 'Finding songs…' : s.name }}</button>
          <button class="every" @click="mode = 'sets'">All sets</button>
        </div>
      </div>
      <DjSongList start="recent" class="hello-list" @mix="mode === 'songs' && (mode = 'auto')" />
    </div>

    <template v-else>
      <div v-if="!fresh && !(ui.isMobile && !['auto', 'decks', 'pads', 'effects'].includes(shownMode))" class="waves">
        <DjWave :deck="0" />
        <DjWave :deck="1" />
      </div>

      <main class="floor">
        <template v-if="shownMode === 'auto'">
          <DjAuto class="a-main" />
          <DjSongList v-if="!ui.isMobile" class="a-list" />
        </template>

        <DjSets v-else-if="shownMode === 'sets'" @mix="mode = 'auto'" />
        <DjEffects v-else-if="shownMode === 'effects'" />
        <DjBeats v-else-if="shownMode === 'beats'" />

        <template v-else-if="shownMode === 'decks'">
          <template v-if="!ui.isMobile">
            <div class="table">
              <DjDeck :deck="0" />
              <DjMixer />
              <DjDeck :deck="1" />
            </div>
            <DjSongList class="d-list" />
          </template>
          <div v-else class="one">
            <div class="which" role="tablist">
              <button v-for="i in [0, 1]" :key="i" role="tab" :aria-selected="phoneDeck === i" :class="{ on: phoneDeck === i }" :style="{ '--dk': COLORS[i] }" @click="phoneDeck = i">Deck {{ LETTERS[i] }}</button>
              <button role="tab" :aria-selected="phoneDeck === 2" :class="{ on: phoneDeck === 2 }" style="--dk: #fff" @click="phoneDeck = 2">Mixer</button>
            </div>
            <DjDeck v-if="phoneDeck < 2" :key="phoneDeck" :deck="phoneDeck" class="grow" />
            <DjMixer v-else class="grow" />
          </div>
        </template>

        <div v-else-if="shownMode === 'pads'" class="live">
          <section v-for="i in [0, 1]" :key="i" class="side">
            <div class="side-top">
              <DjWheel v-if="!ui.isMobile" :deck="i" class="side-wheel" />
              <div class="side-names">
                <b class="ellipsis">{{ dj.decks[i].track?.title || `Deck ${LETTERS[i]}` }}</b>
                <span class="ellipsis">{{ dj.decks[i].track?.artist || 'Load a song from the list' }}</span>
              </div>
              <button class="side-play" :style="{ '--dk': COLORS[i] }" :class="{ on: dj.decks[i].playing }" :disabled="dj.decks[i].status !== 'ready'" @click="toggleDeck(i)">{{ dj.decks[i].playing ? 'Pause' : 'Play' }}</button>
            </div>
            <DjPads :deck="i" big :start="i ? 'effects' : 'cues'" class="grow" />
          </section>
        </div>

        <div v-else-if="shownMode === 'lyrics'" class="words">
          <div class="words-head">
            <CoverArt v-if="dj.decks[words].track" :track="dj.decks[words].track" class="words-cover" />
            <div class="words-names">
              <b class="ellipsis">{{ dj.decks[words].track?.title }}</b>
              <span class="ellipsis">{{ dj.decks[words].track?.artist }}</span>
            </div>
          </div>
          <LyricsPanel big :track="dj.decks[words].track" :time="dj.decks[words].pos" @seek="seekDeck(words, $event)" />
        </div>

        <DjSongList v-else class="s-list" @mix="mode = 'auto'" />
      </main>

      <footer v-if="!fresh" class="cross">
        <button v-for="i in [0]" :key="i" class="end" :style="{ '--dk': COLORS[0] }" title="All deck A" @click="setCross(0)">A</button>
        <RangeSlider live class="xf" :model-value="dj.cross" label="Crossfader" @update:model-value="setCross" />
        <button class="end" :style="{ '--dk': COLORS[1] }" title="All deck B" @click="setCross(1)">B</button>
        <button class="flag desk" :class="{ on: dj.sharp }" title="Both decks stay loud until the very end, for scratching" @click="setSharp(!dj.sharp)">Sharp</button>
        <button class="flag desk" :class="{ on: dj.quantize }" title="Jumps, marks and loops land on the beat" @click="dj.quantize = !dj.quantize">On beat</button>
      </footer>
    </template>
  </div>
</template>

<style scoped>
.dj {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: flex;
  flex-direction: column;
  background: #0b0b0d;
  padding-top: var(--safe-t);
  padding-bottom: var(--safe-b);
  overflow: hidden;
}
.glow {
  position: absolute;
  inset: 0;
  z-index: -1;
  background: radial-gradient(60% 70% at 0% 30%, var(--ca), transparent 70%), radial-gradient(60% 70% at 100% 30%, var(--cb), transparent 70%);
  opacity: 0.2;
}
.dj {
  isolation: isolate;
}
.bar {
  display: flex;
  align-items: center;
  gap: 14px;
  height: 56px;
  flex: none;
  padding: 0 14px;
}
.back {
  width: 40px;
  height: 40px;
  color: #fff;
}
h1 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 20px;
  font-weight: 800;
}
.modes {
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.07);
}
.modes button {
  height: 32px;
  padding: 0 16px;
  border-radius: 7px;
  font-size: 14px;
  font-weight: 700;
  color: var(--muted);
}
.modes button:hover {
  color: #fff;
}
.modes button.on {
  background: #fff;
  color: #000;
}
.right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}
.flag {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.flag:hover {
  color: #fff;
}
.flag.on {
  color: var(--accent);
  background: rgba(30, 215, 96, 0.16);
}
.rec i {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #ff3b4e;
}
.rec.on {
  color: #fff;
  background: rgba(255, 59, 78, 0.35);
}
.rec.on i {
  border-radius: 2px;
}
.vol {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 130px;
  color: var(--muted);
}
.error {
  margin: auto;
  padding: 24px;
  text-align: center;
  color: var(--muted);
}
.waves {
  flex: none;
  display: grid;
  grid-template-rows: 1fr 1fr;
  gap: 2px;
  height: clamp(110px, 17vh, 176px);
  border-block: 1px solid rgba(255, 255, 255, 0.08);
}
.floor {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
  padding: 12px 14px 0;
}
.a-main {
  flex: 1.25;
}
.a-list {
  flex: 1;
}
.m-decks .floor {
  flex-direction: column;
}
.table {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 10px;
  flex: none;
}
.d-list {
  flex: 1;
  min-height: 120px;
}
.live {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}
.side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  min-height: 0;
}
.side-top {
  display: flex;
  align-items: center;
  gap: 16px;
}
.side-wheel {
  width: clamp(110px, 22vh, 200px);
  flex: none;
}
.side-names {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.side-names b {
  font-size: 20px;
}
.side-names span {
  color: var(--muted);
}
.side-play {
  height: 44px;
  padding: 0 22px;
  border-radius: 10px;
  font-weight: 800;
  color: var(--dk);
  background: color-mix(in srgb, var(--dk) 22%, #17171b);
}
.side-play.on {
  background: var(--dk);
  color: #000;
}
.grow {
  flex: 1;
  min-height: 0;
}
.words {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 820px;
  margin: 0 auto;
}
.words-head {
  display: flex;
  align-items: center;
  gap: 14px;
}
.words-cover {
  width: 56px;
}
.words-names {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.words-names b {
  font-size: 18px;
}
.words-names span {
  color: var(--muted);
}
.words .ly {
  flex: 1;
  height: auto;
}
.s-list {
  flex: 1;
}
.cross {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  height: 52px;
  padding: 0 14px;
}
.xf {
  max-width: 420px;
  height: 34px;
}
.xf :deep(.track) {
  height: 6px;
}
.xf :deep(.fill) {
  background: transparent;
}
.xf :deep(.track) {
  background: linear-gradient(90deg, #1ed760, rgba(255, 255, 255, 0.2) 45% 55%, #ffb02e);
}
.xf :deep(.thumb) {
  opacity: 1;
  width: 20px;
  height: 30px;
  margin: -15px 0 0 -10px;
  border-radius: 5px;
  background: linear-gradient(90deg, #c9c9d0 45%, #333 45% 55%, #c9c9d0 55%);
}
.end {
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 8px;
  font-weight: 800;
  color: var(--dk);
  background: color-mix(in srgb, var(--dk) 16%, transparent);
}
.hello {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1.1fr;
  gap: 40px;
  padding: 12px 14px 14px 40px;
}
.hello-in {
  align-self: center;
  max-width: 520px;
}
.hello h2 {
  font-size: clamp(30px, 4vw, 56px);
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.02;
}
.hello p {
  margin-top: 16px;
  font-size: 16px;
  line-height: 1.5;
  color: var(--muted);
}
.from {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  max-width: 440px;
  margin-top: 26px;
  padding: 10px 20px 10px 10px;
  border-radius: 12px;
  text-align: left;
  background: var(--accent);
  color: #000;
}
.from:hover {
  background: var(--accent-hover);
}
.from-cover {
  width: 52px;
  flex: none;
}
.from-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.from-text b {
  font-size: 16px;
}

.hello h3 {
  margin: 28px 0 10px;
  font-size: 16px;
}
.now {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 8px;
  max-width: 440px;
}
.now button {
  min-height: 56px;
  padding: 8px 12px;
  border-radius: 10px;
  text-align: left;
  font-size: 14px;
  font-weight: 800;
  background: linear-gradient(135deg, var(--a), var(--b));
}
.now button:hover {
  filter: brightness(1.12);
}
.now .every {
  background: rgba(255, 255, 255, 0.1);
}
@media (max-width: 1240px) {
  .modes button {
    padding: 0 11px;
  }
}
@media (max-width: 899px) {
  .desk,
  h1 span,
  .rec span {
    display: none;
  }
  .rec.on span {
    display: inline;
  }
  .bar {
    display: grid;
    grid-template-columns: auto auto 1fr;
    grid-template-rows: 44px auto;
    height: auto;
    gap: 4px 8px;
    padding: 4px 10px 8px;
  }
  .modes {
    grid-row: 2;
    grid-column: 1 / -1;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .modes button {
    flex: 1 0 auto;
    padding: 0 11px;
    font-size: 13px;
  }
  .hello h3 {
    margin: 14px 0 8px;
    font-size: 14px;
  }
  .now {
    display: flex;
    max-width: none;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .now button {
    flex: none;
    min-height: 44px;
  }
  .waves {
    height: 104px;
  }
  .floor {
    padding: 8px 8px 0;
  }
  .m-auto .floor {
    padding: 0;
  }
  .hello {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 8px 8px 8px;
  }
  .hello-in {
    align-self: stretch;
    max-width: none;
    padding: 4px 8px 0;
  }
  .hello h2 {
    font-size: 28px;
  }
  .hello p {
    margin-top: 8px;
    font-size: 14px;
  }
  .from {
    margin-top: 14px;
  }
  .hello-list {
    flex: 1;
  }
  .one {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow-y: auto;
  }
  .which {
    display: flex;
    gap: 6px;
  }
  .which button {
    flex: 1;
    height: 34px;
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
  .live {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    overflow-y: auto;
  }
  .side {
    gap: 8px;
  }
  .side-names b {
    font-size: 15px;
  }
  .side-play {
    height: 36px;
  }
  .words {
    max-width: none;
    width: 100%;
    padding: 0 12px;
  }
  .cross {
    height: 48px;
  }
}
</style>

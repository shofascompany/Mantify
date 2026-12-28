<script setup>
// This device as a DJ controller for another one (store/boards.js): the decks under your fingers, the music there.
// One phone: one deck fills the screen, first the one that plays; swipe sideways for the other. Two phones: each
// its own deck. A tablet: everything. The rest slides in from the edges, and follows the finger.
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import PlayPauseIcon from '../components/PlayPauseIcon.vue';
import RangeSlider from '../components/RangeSlider.vue';
import DjWave from '../components/dj/DjWave.vue';
import DjWheel from '../components/dj/DjWheel.vue';
import DjPads from '../components/dj/DjPads.vue';
import DjDeck from '../components/dj/DjDeck.vue';
import DjMixer from '../components/dj/DjMixer.vue';
import DjOverview from '../components/dj/DjOverview.vue';
import DjEffects from '../components/dj/DjEffects.vue';
import DjBoost from '../components/dj/DjBoost.vue';
import DjBeats from '../components/dj/DjBeats.vue';
import DjSongList from '../components/dj/DjSongList.vue';
import DjSets from '../components/dj/DjSets.vue';
import DjWords from '../components/dj/DjWords.vue';
import DjHow from '../components/dj/DjHow.vue';
import DjPilot from '../components/dj/DjPilot.vue';
import { boards, leaveDesk, backToDesk } from '../store/boards.js';
import { dj, you, shown, goHome, myDecks, bpmOf, keyOf, toggleDeck, cueDeck, toggleSync, slideRate, setLoop, scaleLoop, setCross, setMaster, setAuto, letRollsGo } from '../store/djBoard.js';
import { formatTime } from '../lib/format.js';
import { COLORS, LETTERS } from '../components/dj/hands.js';
import { upright, canTurn, lieDown, standUp, stayAwake } from '../lib/sideways.js';
import { ui } from '../store/ui.js';

const router = useRouter();
const NAMES = { effects: 'Effects', mixer: 'Mixer', boost: 'Boost', beats: 'Beats', auto: 'Auto DJ', songs: 'Songs', sets: 'Sets', lyrics: 'Lyrics', pads: 'Pads' };
const wide = computed(() => you.value.wide);
const both = computed(() => !wide.value && you.value.deck == null);
/** What waits behind each edge. */
const EDGES = computed(() =>
  both.value
    ? { top: ['effects', 'mixer', 'boost', 'beats', 'auto'], bottom: ['songs', 'sets', 'lyrics'] }
    : { top: ['effects', 'boost'], bottom: ['songs', 'sets', 'lyrics'], left: [wide.value ? 'pads' : 'mixer'], right: ['beats', 'auto'] },
);
const chosen = ref({}); // edge -> its part
const partOf = (side) => (EDGES.value[side]?.includes(chosen.value[side]) ? chosen.value[side] : EDGES.value[side]?.[0]);

// ---------- one phone: the deck on the screen ----------
const at = ref(0);
const slide = ref(0); // how far the finger has pulled it (in screens)
const decks = computed(() => (both.value ? [0, 1] : [you.value.deck ?? 0]));
watch(shown, (yes) => yes && (at.value = you.value.first));
watch(both, (yes) => yes && (at.value = you.value.first));
const turnTo = (i) => {
  letRollsGo();
  at.value = i;
};
const holding = ref(false); // a finger is on the crossfader: it isn't taken away
const hasFader = computed(() => wide.value || both.value || you.value.deck === you.value.fader || holding.value);
const letFader = () => (holding.value = false);

// ---------- what slides in ----------
const sheet = ref(null); // { side, p: 0 (away) .. 1 (here), free: follows the finger }
let gone = null;
function show(side, part = null) {
  if (!EDGES.value[side]) return;
  clearTimeout(gone);
  letRollsGo();
  if (part) chosen.value = { ...chosen.value, [side]: part };
  if (sheet.value?.side !== side) sheet.value = { side, p: 0, free: false };
  nextTick(() => requestAnimationFrame(() => sheet.value && Object.assign(sheet.value, { p: 1, free: false })));
}
function hide() {
  if (!sheet.value) return;
  Object.assign(sheet.value, { p: 0, free: false });
  clearTimeout(gone);
  gone = setTimeout(() => (sheet.value = null), 260);
}
const shift = computed(() => {
  if (!sheet.value) return null;
  const { side, p, free } = sheet.value;
  const off = `${(1 - p) * 100 * (side === 'top' || side === 'left' ? -1 : 1)}%`;
  return { transform: side === 'top' || side === 'bottom' ? `translateY(${off})` : `translateX(${off})`, transition: free ? 'none' : '' };
});
watch(EDGES, (e) => sheet.value && !e[sheet.value.side] && (sheet.value = null)); // (another phone joined, or left)

// ---------- swipes ----------
const root = ref(null);
const WORKS = '[role="slider"], .wheel, .pad, .dot, .wave:not(.still), input, select, .xf'; // these have a use for the finger themselves
const OUT = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
let pull = null;
const fingers = new Set();
let ate = false; // this touch was a swipe: the button under it isn't pressed
function down(e) {
  fingers.add(e.pointerId);
  ate = false;
  if (fingers.size > 1 || e.button > 0) return void (pull?.kind || (pull = null));
  const open = sheet.value?.p === 1;
  // In an open part only its top bar and what is left of the decks close it: inside it, fingers scroll.
  if (open ? e.target.closest('.sheet') && !e.target.closest('.grab') : e.target.closest(WORKS)) return;
  pull = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), kind: '', open };
}
function move(e) {
  if (!pull || e.pointerId !== pull.id) return;
  const dx = e.clientX - pull.x;
  const dy = e.clientY - pull.y;
  const { width, height } = root.value.getBoundingClientRect();
  if (!pull.kind) {
    if (Math.hypot(dx, dy) < 12) return;
    const flat = Math.abs(dx) > Math.abs(dy);
    if (pull.open) {
      const [ox, oy] = OUT[sheet.value.side];
      if (flat ? dx * ox <= 0 : dy * oy <= 0) return void (pull = null);
      pull.kind = 'close';
    } else if (flat && both.value) pull.kind = 'deck';
    else {
      const side = flat ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom';
      if (!EDGES.value[side]) return void (pull = null);
      clearTimeout(gone);
      pull.kind = 'open';
      sheet.value = { side, p: 0, free: true };
    }
    ate = true;
    root.value.setPointerCapture(e.pointerId);
    letRollsGo();
  }
  if (pull.kind === 'deck') {
    const x = dx / width;
    // (there is nothing beyond the last one: it gives way a little)
    slide.value = (at.value === 0 && x > 0) || (at.value === 1 && x < 0) ? x * 0.2 : x;
    return;
  }
  const { side } = sheet.value;
  const [ox, oy] = OUT[side];
  const size = ox ? Math.min(width * 0.86, 620) : height;
  const go = (ox ? dx * -ox : dy * -oy) / size; // towards the middle
  Object.assign(sheet.value, { free: true, p: Math.max(0, Math.min(1, pull.kind === 'close' ? 1 + go : go * 1.25)) });
}
function up(e) {
  fingers.delete(e.pointerId);
  if (ate) setTimeout(() => (ate = false), 80); // (only the click of this very touch)
  if (!pull || e.pointerId !== pull.id) return;
  const { kind, x, y, t, open } = pull;
  pull = null;
  const quick = performance.now() - t < 280;
  if (!kind) {
    if (open && e.type === 'pointerup' && !e.target.closest('.sheet')) hide(); // a tap next to it
    return;
  }
  const cancelled = e.type === 'pointercancel';
  if (kind === 'deck') {
    const far = slide.value;
    slide.value = 0;
    if (!cancelled && (Math.abs(far) > 0.3 || (quick && Math.abs(e.clientX - x) > 40))) {
      if (far < 0 && at.value === 0) turnTo(1);
      else if (far > 0 && at.value === 1) turnTo(0);
    }
    return;
  }
  const way = Math.hypot(e.clientX - x, e.clientY - y);
  const { p } = sheet.value;
  const on = kind === 'open' ? !cancelled && (p > 0.3 || (quick && way > 40)) : cancelled || !(p < 0.7 || (quick && way > 40));
  if (on) Object.assign(sheet.value, { p: 1, free: false });
  else hide();
}
function click(e) {
  if (!ate) return;
  ate = false;
  e.stopPropagation();
  e.preventDefault();
}

// ---------- coming and going ----------
const lost = computed(() => boards.desk && !boards.desk.here);
const left = (d) => Math.max(0, (d.duration - d.pos) / d.rate);
const glow = computed(() => ({ '--ca': dj.decks[0].track?.color || COLORS[0], '--cb': dj.decks[1].track?.color || COLORS[1] }));
const leave = () => router.replace('/');
watch(
  () => boards.desk,
  (d) => !d && leave(),
);
const esc = (e) => {
  if (e.key !== 'Escape' || ui.modal || ui.menu || !sheet.value) return;
  e.stopImmediatePropagation();
  hide();
};
const still = (e) => e.preventDefault(); // (holding a pad must not open the browser's menu)
const drop = (e) => fingers.delete(e.pointerId); // (let go outside)
onMounted(() => {
  window.addEventListener('keydown', esc, true);
  window.addEventListener('pointerup', drop);
  window.addEventListener('pointerup', letFader);
  window.addEventListener('pointercancel', letFader);
  lieDown();
  stayAwake(true);
  if (!boards.desk && !boards.asked && !backToDesk()) leave();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', esc, true);
  window.removeEventListener('pointerup', drop);
  window.removeEventListener('pointerup', letFader);
  window.removeEventListener('pointercancel', letFader);
  clearTimeout(gone);
  leaveDesk();
  goHome();
  stayAwake(false);
  standUp();
});
</script>

<template>
  <div
    ref="root" class="board" :class="{ wide, two: !both && !wide }" :style="glow"
    @pointerdown.capture="down" @pointermove="move" @pointerup="up" @pointercancel="up" @click.capture="click" @contextmenu="still"
  >
    <section v-if="upright" class="turn">
      <button class="icon-btn quit" aria-label="Stop being a controller" @click="leave"><Icon name="close" :size="22" /></button>
      <span class="tilt" aria-hidden="true"></span>
      <h2>Turn it sideways</h2>
      <p>The decks need the whole width.</p>
      <button v-if="canTurn" class="btn btn-white" @click="lieDown">Turn it for me</button>
    </section>

    <section v-else-if="!shown" class="turn">
      <button class="icon-btn quit" aria-label="Stop being a controller" @click="leave"><Icon name="close" :size="22" /></button>
      <span class="spinner" aria-hidden="true"></span>
      <h2>Connecting to {{ boards.desk?.name || 'the DJ' }}…</h2>
      <p>Keep the DJ open there.</p>
    </section>

    <template v-else>
      <!-- A tablet: the whole DJ -->
      <template v-if="wide">
        <header class="head">
          <button class="icon-btn quit" aria-label="Stop being a controller" @click="leave"><Icon name="close" :size="20" /></button>
          <span class="where ellipsis"><i :class="{ direct: boards.desk?.direct }"></i>{{ boards.desk?.name }}</span>
          <button class="auto" role="switch" :aria-checked="dj.auto" :class="{ on: dj.auto }" @click="setAuto(!dj.auto)"><Icon name="sparkle" :size="14" /> Auto DJ</button>
          <DjPilot v-if="dj.auto" class="pilot" />
          <label class="vol"><Icon name="volume" :size="16" /><RangeSlider live :model-value="dj.master" label="Volume of the mix" @update:model-value="setMaster" /></label>
        </header>
        <div class="waves"><DjWave :deck="0" /><DjWave :deck="1" /></div>
        <div class="table"><DjDeck :deck="0" /><DjMixer /><DjDeck :deck="1" /></div>
      </template>

      <!-- A phone: a deck at a time -->
      <div v-else class="lane" :class="{ free: slide }" :style="{ transform: `translateX(${both ? (slide - at) * 100 : 0}%)` }">
        <section v-for="i in decks" :key="i" class="unit" :data-deck="i" :aria-label="`Deck ${LETTERS[i]}`" :inert="both && at !== i" :style="{ '--dk': COLORS[i] }">
          <header class="head">
            <button class="icon-btn quit" aria-label="Stop being a controller" @click="leave"><Icon name="close" :size="18" /></button>
            <CoverArt v-if="dj.decks[i].track" :track="dj.decks[i].track" class="cover" />
            <span v-else class="cover letter">{{ LETTERS[i] }}</span>
            <div class="names">
              <b class="ellipsis">{{ dj.decks[i].track?.title || `Deck ${LETTERS[i]}` }}</b>
              <span class="ellipsis">{{ dj.decks[i].status === 'error' ? dj.decks[i].step : dj.decks[i].track?.artist || 'Swipe up to choose a song' }}</span>
            </div>
            <div class="num"><b>{{ bpmOf(dj.decks[i]) ? bpmOf(dj.decks[i]).toFixed(1) : '–' }}</b><span>BPM</span></div>
            <div class="num"><b>{{ keyOf(dj.decks[i]) || '–' }}</b><span>Key</span></div>
            <div class="num time"><b>-{{ formatTime(left(dj.decks[i])) }}</b><span>{{ formatTime(dj.decks[i].pos) }}</span></div>
            <div v-if="both" class="pips" role="tablist" aria-label="Deck">
              <button v-for="k in [0, 1]" :key="k" role="tab" :aria-selected="k === at" :class="{ on: k === at, live: dj.decks[k].playing }" :style="{ '--dk': COLORS[k] }" @click="turnTo(k)">{{ LETTERS[k] }}</button>
            </div>
          </header>
          <DjWave still :deck="i" class="strip" />
          <DjOverview :deck="i" class="whole" />
          <div class="work">
            <DjWheel :deck="i" class="record" />
            <div class="tempo">
              <RangeSlider vertical live :model-value="dj.decks[i].rate" :min="1 - dj.range" :max="1 + dj.range" :disabled="dj.decks[i].status !== 'ready'" label="Tempo" @update:model-value="slideRate(i, $event)" />
              <button @click="slideRate(i, 1)">{{ ((dj.decks[i].rate - 1) * 100).toFixed(1) }}%</button>
            </div>
            <DjPads :deck="i" class="pads8" />
          </div>
          <footer class="foot">
            <button class="t cue" :disabled="dj.decks[i].status !== 'ready'" @click="cueDeck(i)">Cue</button>
            <button class="t play" :class="{ on: dj.decks[i].playing }" :disabled="dj.decks[i].status !== 'ready'" :aria-label="dj.decks[i].playing ? 'Pause' : 'Play'" @click="toggleDeck(i)"><PlayPauseIcon :playing="dj.decks[i].playing" :size="20" /></button>
            <button class="t" :class="{ on: dj.decks[i].sync }" :disabled="dj.decks[i].status !== 'ready'" @click="toggleSync(i)">Sync</button>
            <div v-if="hasFader" class="x" @pointerdown="holding = true">
              <button class="end" :style="{ '--dk': COLORS[0] }" aria-label="All deck A" @click="setCross(0)">A</button>
              <RangeSlider live class="xf" :model-value="dj.cross" label="Crossfader" @update:model-value="setCross" />
              <button class="end" :style="{ '--dk': COLORS[1] }" aria-label="All deck B" @click="setCross(1)">B</button>
            </div>
            <div v-else class="x loops">
              <button class="t" :disabled="!dj.decks[i].loop" aria-label="Half as long" @click="scaleLoop(i, 0.5)">½</button>
              <button class="t" :class="{ on: dj.decks[i].loop }" :disabled="dj.decks[i].status !== 'ready'" @click="setLoop(i, dj.decks[i].loop ? null : 4)"><Icon name="repeat" :size="14" /> Loop</button>
              <button class="t" :disabled="!dj.decks[i].loop" aria-label="Twice as long" @click="scaleLoop(i, 2)">×2</button>
            </div>
          </footer>
        </section>
      </div>

      <footer v-if="wide" class="foot">
        <div class="x">
          <button class="end" :style="{ '--dk': COLORS[0] }" aria-label="All deck A" @click="setCross(0)">A</button>
          <RangeSlider live class="xf" :model-value="dj.cross" label="Crossfader" @update:model-value="setCross" />
          <button class="end" :style="{ '--dk': COLORS[1] }" aria-label="All deck B" @click="setCross(1)">B</button>
        </div>
      </footer>

      <!-- The edges: a swipe or a tap brings in what is behind them -->
      <button v-for="(parts, side) in EDGES" :key="side" class="edge" :class="side" :aria-label="`Open ${parts.map((k) => NAMES[k]).join(', ')}`" @click="show(side)"><i></i><span>{{ NAMES[partOf(side)] }}</span></button>

      <div v-if="sheet" class="dim" :style="{ opacity: sheet.p * 0.6, transition: sheet.free ? 'none' : '' }"></div>
      <section v-if="sheet" class="sheet" :class="sheet.side" :style="shift" role="dialog" :aria-label="NAMES[partOf(sheet.side)]">
        <header class="grab">
          <i aria-hidden="true"></i>
          <nav role="tablist">
            <button v-for="k in EDGES[sheet.side]" :key="k" role="tab" :aria-selected="k === partOf(sheet.side)" :class="{ on: k === partOf(sheet.side) }" @click="chosen = { ...chosen, [sheet.side]: k }">{{ NAMES[k] }}</button>
          </nav>
          <button class="icon-btn" aria-label="Close" @click="hide"><Icon name="close" :size="18" /></button>
        </header>
        <div class="inside" :class="`i-${partOf(sheet.side)}`">
          <DjEffects v-if="partOf(sheet.side) === 'effects'" />
          <DjMixer v-else-if="partOf(sheet.side) === 'mixer'" />
          <DjBoost v-else-if="partOf(sheet.side) === 'boost'" />
          <DjBeats v-else-if="partOf(sheet.side) === 'beats'" />
          <DjSongList v-else-if="partOf(sheet.side) === 'songs'" />
          <DjSets v-else-if="partOf(sheet.side) === 'sets'" @mix="show(sheet.side, 'songs')" />
          <DjWords v-else-if="partOf(sheet.side) === 'lyrics'" :deck="both ? at : myDecks.length < 2 ? myDecks[0] : dj.front" />
          <template v-else-if="partOf(sheet.side) === 'pads'">
            <div v-for="i in [0, 1]" :key="i" class="half" :style="{ '--dk': COLORS[i] }"><b>Deck {{ LETTERS[i] }}</b><DjPads :deck="i" big :start="i ? 'effects' : 'cues'" class="grow" /></div>
          </template>
          <template v-else>
            <div class="auto-row">
              <button class="auto" role="switch" :aria-checked="dj.auto" :class="{ on: dj.auto }" @click="setAuto(!dj.auto)"><Icon name="sparkle" :size="15" /> Auto DJ {{ dj.auto ? 'on' : 'off' }}</button>
              <DjPilot v-if="dj.auto" class="pilot" />
            </div>
            <DjHow inline />
          </template>
        </div>
      </section>

      <div v-if="lost" class="lost" role="status">
        <span class="spinner"></span>
        <b>Connecting to {{ boards.desk.name }} again…</b>
        <button class="btn btn-ghost" @click="leave">Stop</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.board {
  position: fixed;
  inset: 0;
  z-index: 70;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  overscroll-behavior: none;
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
  background: #0b0b0d;
  padding: 0 env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
}
.board::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: radial-gradient(60% 80% at 0% 40%, var(--ca), transparent 70%), radial-gradient(60% 80% at 100% 40%, var(--cb), transparent 70%);
  opacity: 0.2;
}
.lane {
  flex: 1;
  min-height: 0;
  display: flex;
  transition: transform 0.28s cubic-bezier(0.22, 0.9, 0.3, 1);
}
.lane.free {
  transition: none;
}
.unit {
  flex: 0 0 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 24px 14px;
}
.two .unit {
  padding-inline: 30px;
}
.head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.quit {
  width: 34px;
  height: 34px;
  margin-left: -8px;
  color: var(--muted);
}
.cover {
  width: 34px;
  height: 34px;
  flex: none;
}
.letter {
  display: grid;
  place-items: center;
  border-radius: 4px;
  background: var(--dk);
  color: #000;
  font-size: 18px;
  font-weight: 800;
}
.names {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}
.names b {
  font-size: 15px;
}
.names span {
  font-size: 12px;
  color: var(--muted);
}
.num {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}
.num b {
  font-size: 16px;
  color: var(--dk);
}
.num span {
  font-size: 10px;
  color: var(--muted);
}
.time b {
  min-width: 46px;
  text-align: right;
  color: #fff;
}
.pips {
  display: flex;
  gap: 4px;
}
.pips button {
  position: relative;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  font-weight: 800;
  color: var(--dk);
  background: color-mix(in srgb, var(--dk) 16%, transparent);
}
.pips .on {
  background: var(--dk);
  color: #000;
}
.pips .live::after {
  content: '';
  position: absolute;
  right: -2px;
  top: -2px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid #0b0b0d;
}
.strip {
  flex: 0 0 15%;
  height: auto;
  min-height: 38px;
  border-radius: 8px;
}
.whole {
  flex: none;
}
/* its two buttons stand beside it, big enough for a thumb */
.whole:has(.add) {
  margin-right: 124px;
}
.whole:has(.add + .add) {
  margin-right: 222px;
}
.whole :deep(.adds) {
  top: 2px;
  left: 100%;
  margin-left: 8px;
  transform: none;
}
.whole :deep(.add) {
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 11px;
}
.work {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 14px;
}
.record {
  height: 100%;
  width: auto;
  aspect-ratio: 1;
  flex: none;
  max-width: 34%;
  align-self: center;
}
.tempo {
  flex: none;
  width: 48px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.tempo .rs {
  flex: 1;
  min-height: 0;
}
.tempo button {
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}
.pads8 {
  flex: 1;
}
.pads8 :deep(.banks button) {
  height: 28px;
  padding: 0 8px;
  font-size: 12px;
}
.pads8 :deep(.pad) {
  min-height: 0;
  font-size: 14px;
  border-radius: 8px;
}
.pads8 :deep(.turn .dot) {
  height: 24px;
}
.foot {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}
.t {
  flex: 0 1 84px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 42px;
  border-radius: 9px;
  font-size: 14px;
  font-weight: 800;
  background: rgba(255, 255, 255, 0.1);
}
.play {
  flex-basis: 120px;
  color: var(--dk);
  background: color-mix(in srgb, var(--dk) 26%, #17171b);
}
.t.on {
  background: var(--dk, var(--accent));
  color: #000;
}
.x {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-left: 8px;
}
.loops {
  justify-content: flex-end;
  gap: 8px;
}
.xf {
  flex: 1;
  max-width: 520px;
  height: 42px;
}
.xf :deep(.track) {
  height: 7px;
  background: linear-gradient(90deg, #1ed760, rgba(255, 255, 255, 0.2) 45% 55%, #ffb02e);
}
.xf :deep(.fill) {
  background: transparent;
}
.xf :deep(.thumb) {
  opacity: 1;
  width: 28px;
  height: 36px;
  margin: -18px 0 0 -14px;
  border-radius: 6px;
  background: linear-gradient(90deg, #c9c9d0 45%, #333 45% 55%, #c9c9d0 55%);
}
.end {
  width: 38px;
  height: 38px;
  flex: none;
  border-radius: 8px;
  font-weight: 800;
  color: var(--dk);
  background: color-mix(in srgb, var(--dk) 16%, transparent);
}

/* The tablet */
.wide > .head {
  height: 50px;
  padding: 8px 18px 0;
  gap: 14px;
}
.where {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 220px;
  font-size: 14px;
  font-weight: 700;
}
.where i {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: #ffb02e;
}
.where .direct {
  background: var(--accent);
}
.auto {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 14px;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.1);
}
.auto.on {
  background: var(--accent);
  color: #000;
}
.pilot {
  flex: 1;
  min-width: 0;
  max-width: 420px;
}
.vol {
  margin-left: auto;
  width: 150px;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}
.waves {
  flex: none;
  display: grid;
  grid-template-rows: 1fr 1fr;
  gap: 2px;
  height: clamp(96px, 19vh, 190px);
  margin-top: 6px;
}
.table {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 10px;
  padding: 10px 22px 0;
}
.wide > .foot {
  height: 62px;
  padding: 0 22px 10px;
}

/* The edges */
.edge {
  position: absolute;
  z-index: 2;
  display: grid;
  place-items: center;
}
.edge i {
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.35);
}
.edge span {
  display: none;
}
.edge.top,
.edge.bottom {
  left: 50%;
  width: 120px;
  height: 12px;
  margin: 0 0 0 -60px;
  padding: 0;
}
.edge.top {
  top: 0;
}
.edge.bottom {
  bottom: 0;
}
.edge.top i,
.edge.bottom i {
  width: 56px;
  height: 4px;
}
.edge.left,
.edge.right {
  top: 50%;
  width: 18px;
  height: 120px;
  margin-top: -60px;
}
.edge.left {
  left: env(safe-area-inset-left, 0px);
}
.edge.right {
  right: env(safe-area-inset-right, 0px);
}
.edge.left i,
.edge.right i {
  width: 4px;
  height: 56px;
}
.dim {
  position: absolute;
  inset: 0;
  z-index: 3;
  background: #000;
  transition: opacity 0.24s;
}
.sheet {
  position: absolute;
  z-index: 4;
  display: flex;
  flex-direction: column;
  background: #17171b;
  box-shadow: 0 0 60px rgba(0, 0, 0, 0.8);
  transition: transform 0.26s cubic-bezier(0.22, 0.9, 0.3, 1);
  will-change: transform;
}
.sheet.top,
.sheet.bottom {
  left: 0;
  right: 0;
  height: calc(100% - 22px);
  display: flex;
  align-items: stretch;
  padding: 0 env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
  gap: 0;
}
.sheet.top {
  top: 0;
  flex-direction: column-reverse; /* the bar is at the edge you pull */
  border-radius: 0 0 18px 18px;
}
.sheet.bottom {
  bottom: 0;
  border-radius: 18px 18px 0 0;
}
.sheet.left,
.sheet.right {
  top: 0;
  bottom: 0;
  width: min(86%, 620px);
}
.sheet.left {
  left: 0;
  border-radius: 0 18px 18px 0;
  padding-left: env(safe-area-inset-left, 0px);
}
.sheet.right {
  right: 0;
  border-radius: 18px 0 0 18px;
  padding-right: env(safe-area-inset-right, 0px);
}
.wide .sheet.top,
.wide .sheet.bottom {
  height: min(82%, 640px);
}
.grab {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 46px;
  padding: 4px 8px 0 14px;
  touch-action: none;
}
.sheet.top .grab {
  padding: 0 8px 4px 14px;
}
.grab > i {
  position: absolute;
  left: 50%;
  top: 4px;
  width: 44px;
  height: 4px;
  margin-left: -22px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.3);
}
.sheet.top .grab > i {
  top: auto;
  bottom: 4px;
}
.grab nav {
  flex: 1;
  display: flex;
  gap: 4px;
}
.grab nav button {
  height: 32px;
  padding: 0 14px;
  border-radius: 16px;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--muted);
}
.grab nav .on {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}
.inside {
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 6px 14px 10px;
}
.inside > * {
  flex: 1;
  min-width: 0;
}
.i-auto {
  flex-direction: column;
  overflow-y: auto;
}
.i-auto > * {
  flex: none;
}
.auto-row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.i-pads {
  flex-direction: column;
  gap: 16px;
}
.half {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.half b {
  font-size: 13px;
  color: var(--dk);
}
.grow {
  flex: 1;
  min-height: 0;
}
.lost {
  position: absolute;
  z-index: 6;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  background: rgba(8, 8, 10, 0.82);
}
.turn {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
}
.turn .quit {
  position: absolute;
  top: calc(var(--safe-t, 0px) + 10px);
  left: 18px;
  width: 44px;
  height: 44px;
}
.turn h2 {
  font-size: 22px;
  font-weight: 800;
}
.turn p {
  margin: 0 0 8px;
  color: var(--muted);
}
.tilt {
  width: 58px;
  height: 104px;
  margin-bottom: 16px;
  border: 4px solid #fff;
  border-radius: 13px;
  animation: tilt 2.4s ease-in-out infinite;
}
@keyframes tilt {
  0%,
  25% {
    transform: rotate(0);
  }
  60%,
  100% {
    transform: rotate(-90deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .tilt {
    animation: none;
    transform: rotate(-90deg);
  }
  .lane,
  .sheet {
    transition: none;
  }
}
</style>

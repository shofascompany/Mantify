<script setup>
// The DJ page: a whole screen of its own. Decks (two decks, a mixer and the queue, with Pads, Effects,
// Boost and Beats next to them), Sets (ready-made ones for every occasion, and a song search) and Lyrics. Phones get the
// songs and the queue as a tab too. The Auto DJ button lets it all run by itself, on whichever page you are.
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { useRouter, onBeforeRouteLeave } from 'vue-router';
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
import DjPilot from '../components/dj/DjPilot.vue';
import DjHow from '../components/dj/DjHow.vue';
import DjSets from '../components/dj/DjSets.vue';
import DjEffects from '../components/dj/DjEffects.vue';
import DjBeats from '../components/dj/DjBeats.vue';
import DjBoost from '../components/dj/DjBoost.vue';
import { dj, enterDj, leaveDj, keepDj, djEmpty, setCross, setCurve, setMaster, toggleRecording, toggleMix, toggleDeck, mixNow, hotCue, seekDeck, setAuto, letRollsGo, addPoint, dropPoint, barOf } from '../store/dj.js';
import { stopBeats } from '../store/djBeats.js';
import { ui, toast } from '../store/ui.js';
import { formatTime } from '../lib/format.js';
import { COLORS, LETTERS } from '../components/dj/hands.js';
import { flat, upright, canTurn, lieDown, standUp } from '../lib/sideways.js';
import { lyricsOf } from '../store/lyrics.js';

const router = useRouter();
const phone = computed(() => ui.isMobile || flat.value);
const MODES = { decks: 'Decks', sets: 'Sets', lyrics: 'Lyrics', songs: 'Songs' };
const PARTS = { pads: 'Pads', effects: 'Effects', boost: 'Boost', beats: 'Beats' }; // they belong to the decks
const mode = ref('decks');
const part = ref('decks');
watch([mode, part], letRollsGo);
/** Decks always leads back to the decks themselves. */
function open(m) {
  if (m === 'decks' && mode.value !== m && dj.decks[dj.front].track) phoneDeck.value = dj.front; // the one that plays
  mode.value = m;
  part.value = 'decks';
}
const shownMode = computed(() => (mode.value === 'decks' || (mode.value === 'songs' && !phone.value) ? part.value : mode.value));
const modes = Object.entries(MODES).filter(([k]) => k !== 'songs');

// Phones: one menu at the top instead of rows of buttons.
const menu = ref(false);
const places = computed(() => ({
  ...(flat.value ? { d0: 'Both decks' } : { d0: 'Deck A', d1: 'Deck B' }),
  d2: 'Mixer',
  ...PARTS,
  songs: 'Songs and queue',
  sets: 'Sets',
  lyrics: 'Lyrics',
}));
const place = computed(() => (mode.value !== 'decks' ? mode.value : part.value !== 'decks' ? part.value : `d${flat.value && phoneDeck.value === 1 ? 0 : phoneDeck.value}`));
function goTo(k) {
  menu.value = false;
  if (MODES[k]) return open(k);
  mode.value = 'decks';
  if (PARTS[k]) part.value = k;
  else phoneShow(+k[1]);
}
watch(upright, (up) => up && ([menu.value, how.value] = [false, false]));
const playing = computed(() => dj.decks.find((d, i) => d.playing && i === dj.front) || dj.decks.find((d) => d.playing));

// Mixing by the lyrics: the same as choosing Word match in the Auto DJ's settings.
const byWords = computed(() => dj.style === 'words');
function toggleWords() {
  dj.style = byWords.value ? 'smart' : 'words';
  if (!byWords.value) toast('The DJ chooses the transitions again');
  else toast(dj.auto ? 'The next songs come in on matching lyrics, when they share a word' : 'Switch on the Auto DJ to mix by matching lyrics');
}

// The words: choose a line, and the next song comes in after it.
const lines = computed(() => {
  const l = lyricsOf(dj.decks[words.value].track);
  return l.synced ? l.lines : [];
});
const endOf = (n) => Math.min(lines.value[n + 1]?.t ?? Infinity, lines.value[n].t + 7);
const pointAt = (n) => dj.decks[words.value].points.find((p) => p.go === 'next' && Math.abs(p.t - endOf(n)) <= barOf(words.value) / 2 + 0.01);
const marked = computed(() => {
  // (short lines: a point belongs to the one that ends closest to it)
  const out = [];
  for (const p of dj.decks[words.value].points) {
    if (p.go !== 'next') continue;
    let best = -1;
    lines.value.forEach((_, n) => (best < 0 || Math.abs(endOf(n) - p.t) < Math.abs(endOf(best) - p.t)) && (best = n));
    if (best >= 0 && Math.abs(endOf(best) - p.t) <= barOf(words.value)) out.push(best);
  }
  return out;
});
function markLine(n) {
  const p = marked.value.includes(n) && dj.decks[words.value].points.filter((x) => x.go === 'next').sort((a, b) => Math.abs(a.t - endOf(n)) - Math.abs(b.t - endOf(n)))[0];
  if (p || pointAt(n)) dropPoint(words.value, (p || pointAt(n)).id);
  else addPoint(words.value, endOf(n));
}
function showQueue() {
  open(phone.value ? 'songs' : 'decks');
  nextTick(seeQueue);
}
/** On a short screen the queue is below the decks: a new one comes into view. */
const seeQueue = () => document.querySelector('.d-list')?.scrollIntoView({ block: 'nearest' });
watch(() => dj.seed, seeQueue, { flush: 'post' });
const full = ref(false); // only the song list, without the decks
const how = ref(false); // the Auto DJ's settings are open
const fresh = computed(() => !dj.decks.some((d) => d.track) && !dj.seed);
const words = computed(() => (dj.decks[dj.front].track ? dj.front : 1 - dj.front));
const phoneDeck = ref(0); // phones show one deck at a time
function phoneShow(n) {
  part.value = 'decks';
  phoneDeck.value = n;
}

const glow = computed(() => ({ '--ca': dj.decks[0].track?.color || COLORS[0], '--cb': dj.decks[1].track?.color || COLORS[1], '--x': dj.cross }));

const clock = ref(Date.now());
const timer = setInterval(() => (clock.value = Date.now()), 500);
const recorded = computed(() => formatTime((clock.value - dj.recording) / 1000));

// Going back (the arrow, the browser, the phone's own button) asks first.
const asking = ref(false);
const stayBtn = ref(null);
let answer = null;
let remember = true;
onBeforeRouteLeave(() => {
  if (djEmpty() && !dj.recording) return true;
  if (answer) {
    choose('stay'); // back again: the card goes away
    return false;
  }
  asking.value = true;
  nextTick(() => stayBtn.value?.focus());
  return new Promise((r) => (answer = r));
});
/** what: 'stay', 'keep' (find it all as it was) or 'clear' (start afresh next time) */
function choose(what) {
  asking.value = false;
  remember = what === 'keep';
  answer?.(what !== 'stay');
  answer = null;
}
function leave() {
  if (window.history.state?.back) router.back();
  else router.push('/');
}

// The keyboard works the decks here, not the player underneath.
function onKey(e) {
  if (asking.value || ui.modal) {
    if (e.key === 'Escape' && asking.value) {
      e.stopImmediatePropagation();
      choose('stay');
    }
    return;
  }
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
  window.addEventListener('pagehide', keepDj);
  lieDown();
  enterDj();
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', hush);
  window.removeEventListener('keydown', listen, true);
  window.removeEventListener('pagehide', keepDj);
  clearInterval(timer);
  stopBeats();
  standUp();
  leaveDj(remember);
});
</script>

<template>
  <div class="dj" :class="[`m-${shownMode}`, { flat, phone, held: upright }]" :style="glow">
    <div class="glow" aria-hidden="true"></div>
    <header class="bar">
      <button class="icon-btn back" aria-label="Leave the DJ page" title="Leave the DJ page" @click="leave"><Icon name="chevron-left" :size="22" /></button>
      <h1 v-if="!phone"><Icon name="dj" :size="22" /><span>DJ</span></h1>
      <div v-else class="go">
        <button class="go-btn" aria-haspopup="menu" :aria-expanded="menu" @click="menu = !menu"><Icon name="dj" :size="17" /><span class="ellipsis">{{ places[place] }}</span><Icon name="chevron-down" :size="15" /></button>
        <div v-if="menu" class="go-away" @click="menu = false"></div>
        <div v-if="menu" class="go-menu" role="menu" aria-label="Parts of the DJ page">
          <button v-for="(name, k) in places" :key="k" role="menuitemradio" :aria-checked="place === k" :class="{ on: place === k }" @click="goTo(k)">{{ name }}</button>
        </div>
      </div>
      <nav v-if="!phone" class="modes" role="tablist" aria-label="Mode">
        <button v-for="[k, name] in modes" :key="k" role="tab" :aria-selected="mode === k" :class="{ on: mode === k }" @click="open(k)">{{ name }}</button>
      </nav>
      <nav v-if="mode === 'decks' && !phone" class="modes parts" aria-label="Parts of the decks">
        <button v-for="(name, k) in PARTS" :key="k" :aria-pressed="part === k" :class="{ on: part === k }" @click="part = part === k ? 'decks' : k">{{ name }}</button>
      </nav>
      <div class="right">
        <div class="autos" :class="{ on: dj.auto }">
          <button class="flag" role="switch" :aria-checked="dj.auto" title="Mixes, effects and knobs by itself" @click="setAuto(!dj.auto)"><Icon name="sparkle" :size="14" /> Auto DJ</button>
          <button class="flag pilot-set" aria-label="Auto DJ settings" title="Auto DJ settings" :aria-expanded="how" @click="how = !how"><Icon name="chevron-down" :size="14" /></button>
        </div>
        <button class="flag rec" :class="{ on: dj.recording }" :aria-label="dj.recording ? 'Stop recording and save it' : 'Record this mix'" :title="dj.recording ? 'Stop recording and save it' : 'Record this mix'" @click="toggleRecording"><i></i><span>{{ dj.recording ? recorded : 'Record' }}</span></button>
        <label class="vol desk" title="Volume of the mix"><Icon name="volume" :size="16" /><RangeSlider live :model-value="dj.master" label="Volume of the mix" @update:model-value="setMaster" /></label>
      </div>
    </header>

    <!-- Phones: the DJ page is made for a phone on its side, so upright there is only this. -->
    <section v-if="upright" class="stand">
      <button class="icon-btn back" aria-label="Leave the DJ page" @click="leave"><Icon name="chevron-left" :size="24" /></button>
      <div class="stand-mid">
        <span class="tilt" aria-hidden="true"><i></i></span>
        <h2>Turn your phone sideways</h2>
        <p>Both decks, the mixer and the waves need the whole width.</p>
        <button v-if="canTurn" class="btn btn-white" @click="lieDown">Turn it for me</button>
      </div>
      <div v-if="playing" class="stand-now">
        <CoverArt :track="playing.track" class="stand-cover" />
        <div class="words-names"><b class="ellipsis">{{ playing.track?.title }}</b><span class="ellipsis">{{ playing.track?.artist }}</span></div>
      </div>
    </section>

    <DjHow v-if="how" @close="how = false" />
    <Transition name="ask">
      <div v-if="asking" class="ask" @click.self="choose('stay')">
        <div class="ask-card" role="alertdialog" aria-modal="true" aria-labelledby="ask-t" aria-describedby="ask-p">
          <span class="ask-icon"><Icon name="dj" :size="28" /></span>
          <h2 id="ask-t">Exit the DJ?</h2>
          <p id="ask-p">The music stops{{ dj.recording ? ' and your recording is saved' : '' }}. Remember this mix and you can carry on from this exact moment for the next hour.</p>
          <button class="btn btn-white" @click="choose('keep')">Exit and remember</button>
          <button class="btn ask-clear" @click="choose('clear')">Exit and start afresh next time</button>
          <button ref="stayBtn" class="btn btn-ghost" @click="choose('stay')">Stay here</button>
        </div>
      </div>
    </Transition>

    <p v-if="dj.error" class="error">{{ dj.error }}</p>

    <template v-else>
      <div v-if="!fresh && !(phone && !['decks', 'pads', 'effects', 'boost'].includes(shownMode))" class="waves">
        <DjWave :deck="0" />
        <DjWave :deck="1" />
      </div>

      <main class="floor">
        <DjSets v-if="shownMode === 'sets'" @mix="showQueue" />
        <DjEffects v-else-if="shownMode === 'effects'" />
        <DjBoost v-else-if="shownMode === 'boost'" />
        <DjBeats v-else-if="shownMode === 'beats'" />

        <template v-else-if="shownMode === 'decks'">
          <button v-if="flat && fresh" class="pick" @click="open('songs')"><Icon name="search" :size="16" /> Choose the first song</button>
          <div v-if="flat" class="pair">
            <DjMixer v-if="phoneDeck === 2" class="grow" />
            <template v-else><DjDeck v-for="i in [0, 1]" :key="i" :deck="i" :pads="false" /></template>
          </div>
          <template v-else-if="!phone">
            <div v-if="!full" class="table">
              <DjDeck :deck="0" />
              <DjMixer />
              <DjDeck :deck="1" />
            </div>
            <DjSongList class="d-list" :full="full" @full="full = $event" />
          </template>
          <div v-else class="one">
            <button v-if="fresh" class="pick" @click="open('songs')"><Icon name="search" :size="16" /> Choose the first song</button>
            <DjDeck v-if="phoneDeck < 2" :key="phoneDeck" :deck="phoneDeck" class="grow" />
            <DjMixer v-else class="grow" />
          </div>
        </template>

        <div v-else-if="shownMode === 'pads'" class="live">
          <section v-for="i in [0, 1]" :key="i" class="side">
            <div class="side-top">
              <DjWheel v-if="!phone" :deck="i" class="side-wheel" />
              <div class="side-names">
                <b class="ellipsis">{{ dj.decks[i].track?.title || `Deck ${LETTERS[i]}` }}</b>
                <span class="ellipsis">{{ dj.decks[i].track?.artist || 'Load a song from the list' }}</span>
              </div>
              <button class="side-play" :style="{ '--dk': COLORS[i] }" :class="{ on: dj.decks[i].playing }" :disabled="dj.decks[i].status !== 'ready'" @click="toggleDeck(i)">{{ dj.decks[i].playing ? 'Pause' : 'Play' }}</button>
            </div>
            <DjPads :deck="i" big :start="i ? 'effects' : 'cues'" class="grow" />
          </section>
        </div>

        <p v-else-if="shownMode === 'lyrics' && !dj.decks[words].track" class="error">The words show here once a song is on a deck.</p>
        <div v-else-if="shownMode === 'lyrics'" class="words">
          <div class="words-head">
            <CoverArt v-if="dj.decks[words].track" :track="dj.decks[words].track" class="words-cover" />
            <div class="words-names">
              <b class="ellipsis">{{ dj.decks[words].track?.title }}</b>
              <span class="ellipsis">{{ dj.decks[words].track?.artist }}</span>
            </div>
          </div>
          <p v-if="lines.length" class="words-tip">Tap <Icon name="next" :size="12" /> next to a line, and the next song comes in after those words.</p>
          <LyricsPanel big markable :marked="marked" :track="dj.decks[words].track" :time="dj.decks[words].pos" @seek="seekDeck(words, $event)" @mark="markLine" />
        </div>

        <DjSongList v-else class="s-list" />
      </main>

      <DjPilot v-if="dj.auto && phone && !flat" class="pilot-row" />
      <footer class="cross">
        <div class="side-l"><DjPilot v-if="dj.auto && (!phone || flat)" /></div>
        <button v-for="i in [0]" :key="i" class="end" :style="{ '--dk': COLORS[0] }" title="All deck A" @click="setCross(0)">A</button>
        <RangeSlider live class="xf" :model-value="dj.cross" label="Crossfader" @update:model-value="setCross" />
        <button class="end" :style="{ '--dk': COLORS[1] }" title="All deck B" @click="setCross(1)">B</button>
        <div class="side-r desk">
          <button class="flag" :class="{ on: dj.curve === 'sharp' }" title="Both decks stay loud until the very end, for cuts and scratches" @click="setCurve(dj.curve === 'sharp' ? 'smooth' : 'sharp')">Sharp</button>
          <button class="flag" :class="{ on: dj.quantize }" title="Jumps, marks and loops land on the beat" @click="dj.quantize = !dj.quantize">On beat</button>
          <button class="flag" :class="{ on: byWords }" role="switch" :aria-checked="byWords" title="The Auto DJ goes over into the next song on a word both songs sing" @click="toggleWords"><Icon name="lyrics" :size="14" /> Match lyrics</button>
        </div>
        <button v-if="phone" class="flag by-words" :class="{ on: byWords }" role="switch" :aria-checked="byWords" aria-label="Match lyrics" title="Match lyrics" @click="toggleWords"><Icon name="lyrics" :size="16" /> Lyrics</button>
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
.ask {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.66);
}
.ask-card {
  width: min(380px, 100%);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  padding: 26px 24px 20px;
  border-radius: 18px;
  background: #1d1d22;
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.6);
  text-align: center;
}
.ask-icon {
  align-self: center;
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  color: #000;
  background: linear-gradient(135deg, #1ed760, #ffb02e);
}
.ask-card h2 {
  font-size: 22px;
  font-weight: 800;
}
.ask-card p {
  margin: 0 0 8px;
  font-size: 14px;
  line-height: 1.45;
  color: var(--muted);
}
.ask-card .btn {
  width: 100%;
  min-height: 44px;
}
.ask-clear {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}
.ask-enter-active,
.ask-leave-active {
  transition: opacity 0.15s;
}
.ask-enter-from,
.ask-leave-to {
  opacity: 0;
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
.go {
  position: relative;
  min-width: 0;
}
.go-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  height: 36px;
  padding: 0 10px 0 12px;
  border-radius: 9px;
  background: #fff;
  color: #000;
  font-size: 14px;
  font-weight: 800;
}
.go-away {
  position: fixed;
  inset: 0;
  z-index: 24;
}
.go-menu {
  position: absolute;
  z-index: 25;
  top: calc(100% + 6px);
  left: 0;
  width: max-content;
  min-width: 200px;
  max-height: calc(100vh - 70px);
  overflow-y: auto;
  padding: 6px;
  border-radius: 12px;
  background: #2a2a2f;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.75);
}
.go-menu button {
  display: block;
  width: 100%;
  min-height: 42px;
  padding: 0 14px;
  border-radius: 8px;
  text-align: left;
  font-size: 15px;
  font-weight: 700;
}
.go-menu button.on {
  background: var(--accent);
  color: #000;
}
.stand {
  position: absolute;
  inset: 0;
  z-index: 26;
  display: flex;
  flex-direction: column;
  padding: calc(var(--safe-t) + 8px) 8px calc(var(--safe-b) + 16px);
  background: radial-gradient(90% 45% at 50% 38%, color-mix(in srgb, var(--accent) 16%, transparent), transparent), #0b0b0d;
}
.stand .back {
  width: 48px;
  height: 48px;
}
.stand-mid {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 0 24px;
  text-align: center;
}
.stand h2 {
  font-size: 24px;
  font-weight: 800;
}
.stand p {
  margin: 0;
  max-width: 290px;
  font-size: 15px;
  line-height: 1.45;
  color: var(--muted);
}
.stand .btn {
  min-height: 48px;
  margin-top: 14px;
  padding: 0 28px;
}
.tilt {
  width: 132px;
  height: 132px;
  display: grid;
  place-items: center;
  margin-bottom: 14px;
}
.tilt i {
  position: relative;
  width: 66px;
  height: 122px;
  border: 4px solid #fff;
  border-radius: 14px;
  animation: tilt 2.6s cubic-bezier(0.6, 0, 0.2, 1) infinite;
}
.tilt i::before,
.tilt i::after {
  content: '';
  position: absolute;
  left: 50%;
  box-sizing: border-box;
  width: 34px;
  height: 34px;
  margin-left: -17px;
  border-radius: 50%;
  border: 9px solid #1ed760;
}
.tilt i::before {
  top: 14px;
}
.tilt i::after {
  bottom: 14px;
  border-color: #ffb02e;
}
@keyframes tilt {
  0%,
  20% {
    transform: rotate(0);
  }
  55%,
  85% {
    transform: rotate(-90deg);
  }
  100% {
    transform: rotate(-90deg);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .tilt i {
    animation: none;
    transform: rotate(-90deg);
  }
}
.stand-now {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 8px;
  padding: 8px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.08);
}
.stand-cover {
  width: 48px;
  flex: none;
}
.words-tip {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}
.words-tip .icon {
  display: inline;
  vertical-align: -1px;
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
.m-decks .floor {
  flex-direction: column;
  overflow: hidden auto;
  scrollbar-width: thin;
}
.table {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 10px;
  flex: none;
}
.d-list {
  flex: 1;
  min-height: 240px;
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
.by-words {
  flex: none;
  height: 34px;
  padding: 0 10px;
  gap: 5px;
}
.parts button.on {
  background: rgba(255, 255, 255, 0.22);
  color: #fff;
}
.autos {
  display: flex;
  border-radius: 8px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.07);
}
.autos .flag {
  border-radius: 0;
  background: none;
}
.autos .pilot-set {
  padding: 0 8px;
  border-left: 1px solid rgba(0, 0, 0, 0.4);
}
.autos.on {
  background: var(--accent);
}
.autos.on .flag {
  color: #000;
}
.side-l,
.side-r {
  flex: 1 1 0;
  min-width: 0;
}
.side-r {
  display: flex;
  gap: 8px;
}
.side-l .pilot {
  max-width: 400px;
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
    grid-template-columns: auto minmax(0, auto) 1fr;
    height: auto;
    gap: 6px;
    padding: 6px 10px 8px 6px;
  }
  .waves {
    height: 104px;
  }
  .floor {
    padding: 8px 8px 0;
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
  .floor {
    flex-direction: column;
    gap: 8px;
  }
  .pick {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 44px;
    border-radius: 10px;
    background: var(--accent);
    color: #000;
    font-weight: 800;
  }
  .pilot-row {
    flex: none;
    margin: 6px 8px 0;
  }
  .side-l {
    display: none;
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
/* A phone on its side: both decks at once, everything a size smaller. */
.flat {
  padding: 0 env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
}
.flat .desk {
  display: none;
}
.flat .bar {
  display: flex;
  height: 42px;
  gap: 8px;
  padding: 0 8px 0 2px;
}
.flat .go-menu {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  min-width: 380px;
}
.flat .waves {
  height: 62px;
}
.flat .floor {
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px 0;
}
.flat .pick {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 38px;
  border-radius: 10px;
  background: var(--accent);
  color: #000;
  font-weight: 800;
}
.flat .pair {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 8px;
}
.flat .pair > * {
  flex: 1 1 0;
}
.flat .live {
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  min-height: 0;
}
.flat .side {
  gap: 6px;
}
.flat .side-top {
  gap: 10px;
}
.flat .side-names b {
  font-size: 14px;
}
.flat .side-names span {
  font-size: 12px;
}
.flat .side-play {
  height: 30px;
  padding: 0 16px;
  font-size: 13px;
}
.flat .side :deep(.pad) {
  min-height: 30px;
}
.flat .words {
  gap: 4px;
  max-width: none;
  width: 100%;
  padding: 0 12px;
}
.flat .words-cover {
  width: 32px;
}
.flat .words-names {
  flex-direction: row;
  align-items: baseline;
  gap: 8px;
}
.flat .words-names b {
  font-size: 15px;
}
.flat .cross {
  height: 42px;
  gap: 8px;
  padding: 0 8px;
}
.flat .side-l {
  display: block;
  flex: 1.3 1 0;
}
.flat .side-l:empty {
  display: none;
}
.flat .xf {
  flex: 1;
}
.flat .ask {
  padding: 8px;
}
.flat .ask-card {
  width: min(560px, 100%);
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 10px;
  padding: 16px 18px;
}
.flat .ask-icon {
  display: none;
}
.flat .ask-card h2,
.flat .ask-card p {
  grid-column: 1 / -1;
}
.flat .ask-card .btn-ghost {
  grid-column: 1 / -1;
}
</style>

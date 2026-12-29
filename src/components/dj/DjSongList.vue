<script setup>
// Where the songs come from: the queue, a search of the whole catalog, and everything in Your Library.
// Choosing a song makes a new queue with its vibe. In the queue, press and hold a song to move it (or drop
// it on a deck).
import { ref, computed, watch } from 'vue';
import Icon from '../Icon.vue';
import CoverArt from '../CoverArt.vue';
import { dj, LINE, loadDeck, addToLine, removeFromLine, moveInLine, playNextUp, dropNext, nextIsUp, startQueue, bpmOf, myDecks, songHere, cutOff, songsHere } from '../../store/djBoard.js';
import { djSongs, matchOf } from '../../store/djSongs.js';
import { library, likedTracks, downloadedTracks, phoneTracks, recentlyPlayed, tracksFor, resolveTrack } from '../../store/library.js';
import { player, getPlayable } from '../../store/player.js';
import { ui, openMenu, pickPlaylist, toast } from '../../store/ui.js';
import { useReorder } from '../../lib/reorder.js';
import { useSongSearch } from './search.js';
import { formatTime, plural } from '../../lib/format.js';
import { COLORS, LETTERS, dragged } from './hands.js';

const props = defineProps({ full: { type: Boolean, default: null } }); // null: it can't be made bigger
const emit = defineEmits(['full']);
const alone = computed(() => !dj.away && cutOff()); // no connection: what is on this device
const from = ref(dj.seed ? 'line' : alone.value ? 'here' : 'recent'); // line | search | liked | downloads | phone | recent | queue | pl:<id>
const q = ref('');
const { found, busy, problem } = useSongSearch(q, () => (from.value = 'search'));
const shown = ref(120);

watch(from, () => (shown.value = 120));
watch(() => dj.seed, () => dj.seed && !q.value && (from.value = 'line')); // a new queue

const here = computed(() => (alone.value ? songsHere() : []));
const sources = computed(() =>
  [
    dj.seed && ['line', 'Queue', dj.line.length],
    alone.value && ['here', 'On this device', here.value.length],
    q.value.trim() && ['search', 'Search'],
    player.queue.length && ['queue', 'From the player'],
    recentlyPlayed.value.length && ['recent', 'Recent'],
    likedTracks.value.length && ['liked', 'Liked Songs'],
    downloadedTracks.value.length && ['downloads', 'Downloads'],
    phoneTracks.value.length && ['phone', 'On this phone'],
  ].filter(Boolean),
);
if (!sources.value.some(([k]) => k === from.value)) from.value = sources.value[0]?.[0] || 'recent';
const playlist = computed(() => (from.value.startsWith('pl:') ? library.playlists.find((p) => p.id === from.value.slice(3)) : null));
function choosePlaylist(e) {
  openMenu(
    e,
    library.playlists.map((p) => ({ label: p.name, checked: playlist.value?.id === p.id, run: () => (from.value = `pl:${p.id}`) })),
    { title: 'Your playlists' },
  );
}

const rows = computed(() => {
  const plain = (list) => list.map((x, i) => ({ key: `${x.id}:${i}`, track: x }));
  switch (from.value) {
    case 'line':
      return dj.line;
    case 'search':
      return plain(found.value.map(resolveTrack));
    case 'here':
      return plain(here.value);
    case 'queue':
      return plain(player.queue.map(getPlayable).filter(Boolean));
    case 'recent':
      return plain(recentlyPlayed.value);
    case 'liked':
      return plain(likedTracks.value);
    case 'downloads':
      return plain(downloadedTracks.value);
    case 'phone':
      return plain(phoneTracks.value);
    default:
      return plain(playlist.value ? tracksFor(playlist.value.trackIds) : []);
  }
});

const inLine = computed(() => from.value === 'line');
const cannot = (row) => alone.value && !songHere(row.track);
watch(alone, (off) => !off && from.value === 'here' && (from.value = dj.seed ? 'line' : 'recent'));
// (whole numbers: the tempo glides after a mix, and the whole list would be drawn again on every step of it)
const tempos = [0, 1].map((i) => computed(() => Math.round(bpmOf(dj.decks[i]))));
/** How well it mixes with what plays now: 'good', 'ok' or ''. */
function fit(t) {
  const bpm = tempos[dj.front].value;
  const info = djSongs[t.id];
  if (!bpm || !info) return '';
  const match = matchOf({ ...dj.decks[dj.front].info, bpm }, info);
  return match >= 0.8 ? 'good' : match >= 0.62 ? 'ok' : '';
}
/** The songs on the decks, the one people hear first. */
const onDecks = computed(() =>
  [dj.front, 1 - dj.front]
    .map((i) => ({ i, d: dj.decks[i] }))
    .filter(({ d }) => d.track)
    .map(({ i, d }) => {
      const next = i !== dj.front && nextIsUp();
      return { i, d, next, says: d.playing ? 'Playing' : d.status === 'loading' ? `${d.step}…` : next ? 'Next' : 'Ready' };
    }),
);

const box = ref(null);
const { drag, hold, styleOf } = useReorder({
  box,
  keys: () => (inLine.value ? dj.line.map((x) => x.key) : []),
  lowest: () => (onDecks.value.some((x) => x.next) ? -1 : 0), // -1: before the song that is ready to go next
  move: (key, to) => (to < 0 ? playNextUp(key) : moveInLine(key, to)),
  outside(e, key) {
    const deck = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-deck]');
    const row = dj.line.find((x) => x.key === key);
    if (deck && row) load(+deck.dataset.deck, row);
  },
});
const nextShift = computed(() => (drag.value?.to === -1 ? { transform: `translateY(${drag.value.h}px)`, transition: 'transform 0.15s' } : null));
const step = (row, n, by) => inLine.value && moveInLine(row.key, n + by);

/** A song from the queue goes next; any other song makes a new queue with its vibe. */
function choose(row) {
  if (cannot(row)) return toast("You're offline. This song isn't on this device yet");
  if (!inLine.value) return start(row.track);
  if (dj.auto) playNextUp(row.key);
  else load(myDecks.value.length < 2 ? myDecks.value[0] : dj.decks[0].playing ? 1 : 0, row);
}
function start(t) {
  startQueue(t);
  from.value = 'line';
  q.value = '';
  box.value?.scrollTo(0, 0);
}
function menu(e, row) {
  const t = row.track;
  openMenu(
    e,
    [
      { label: 'New queue from this song', icon: 'sparkle', run: () => start(t) },
      ...myDecks.value.map((i) => ({ label: `Load on deck ${LETTERS[i]}`, icon: 'album', run: () => load(i, row) })),
      { label: 'Add to playlist', icon: 'plus', run: () => pickPlaylist([t]) },
      dj.seed && !inLine.value && { label: 'Play next', icon: 'play-next', run: () => addToLine(t, true) },
      dj.seed && !inLine.value && { label: 'Add to the end of the queue', icon: 'queue', run: () => addToLine(t) },
      inLine.value && { label: 'Play next', icon: 'play-next', run: () => playNextUp(row.key) },
      inLine.value && { label: 'Remove from the queue', icon: 'trash', run: () => removeFromLine(row.key) },
    ],
    { title: t.title, subtitle: t.artist },
  );
}
function load(i, row) {
  if (inLine.value) removeFromLine(row.key);
  loadDeck(i, row.track);
}
</script>

<template>
  <section class="list" aria-label="Songs">
    <div class="top">
      <label class="find">
        <Icon name="search" :size="16" />
        <input v-model="q" type="text" placeholder="Search every song" aria-label="Search every song" @keydown.esc="q = ''" />
        <button v-if="q" aria-label="Clear" @click="q = ''"><Icon name="close" :size="14" /></button>
      </label>
      <div class="from">
        <button v-for="[k, name, n] in sources" :key="k" class="chip" :class="{ on: from === k }" @click="from = k">{{ name }}<b v-if="n != null">{{ n }}</b></button>
        <button v-if="library.playlists.length" class="chip" :class="{ on: playlist }" @click="choosePlaylist">{{ playlist?.name || 'Playlists' }} <Icon name="chevron-down" :size="12" /></button>
        <button v-if="props.full != null" class="icon-btn size" :title="props.full ? 'Show the decks' : 'Show only the list'" :aria-label="props.full ? 'Show the decks' : 'Show only the list'" @click="emit('full', !props.full)"><Icon :name="props.full ? 'minimize' : 'maximize'" :size="16" /></button>
      </div>
    </div>

    <div ref="box" class="rows" :class="{ queue: inLine }">
      <div class="row head">
        <span></span><span>Title</span><span class="c">BPM</span><span class="c">Key</span><span class="c len">Length</span><span></span>
      </div>
      <template v-if="inLine">
        <div v-for="x in onDecks" :key="`d${x.i}`" class="row deck-row" :style="[{ '--dk': COLORS[x.i] }, x.next && nextShift]">
          <CoverArt :track="x.d.track" class="cv" />
          <div class="tx">
            <div class="ellipsis tt">{{ x.d.track.title }}</div>
            <div class="ellipsis ar"><b>{{ LETTERS[x.i] }} · {{ x.says }}</b> {{ x.d.track.artist }}</div>
          </div>
          <span class="c">{{ tempos[x.i].value || '–' }}</span>
          <span class="c">{{ x.d.info?.camelot || '–' }}</span>
          <span class="c len">{{ x.d.duration ? formatTime(x.d.duration) : '' }}</span>
          <span class="go">
            <button class="icon-btn add" title="Add to playlist" :aria-label="`Add ${x.d.track.title} to a playlist`" @click="pickPlaylist([x.d.track])"><Icon name="plus-circle" :size="18" /></button>
            <button v-if="x.next" class="icon-btn" title="Choose another song" aria-label="Take this song out" @click="dropNext"><Icon name="close" :size="16" /></button>
            <span v-else class="gap"></span>
            <span class="gap"></span>
          </span>
        </div>
      </template>
      <div
        v-for="(row, n) in rows.slice(0, shown)"
        :key="row.key"
        class="row"
        :class="{ moves: inLine, lifted: drag?.key === row.key, cannot: cannot(row) }"
        :style="inLine ? styleOf(row.key, n) : null"
        :title="inLine ? 'Hold and move to change the order' : 'Make a queue with the vibe of this song'"
        role="button"
        tabindex="0"
        :draggable="!inLine"
        @pointerdown="inLine && hold($event, row.key)"
        @keydown.alt.up.prevent="step(row, n, -1)"
        @keydown.alt.down.prevent="step(row, n, 1)"
        @dragstart="dragged = row.track"
        @dragend="dragged = null"
        @click="choose(row)"
        @keydown.enter.self="choose(row)"
        @contextmenu.prevent="menu($event, row)"
      >
        <CoverArt :track="row.track" class="cv" />
        <div class="tx">
          <div class="ellipsis tt">{{ row.track.title }}</div>
          <div class="ellipsis ar">{{ row.track.artist }}</div>
        </div>
        <span class="c" :class="fit(row.track)">{{ djSongs[row.track.id] ? Math.round(djSongs[row.track.id].bpm) : '–' }}</span>
        <span class="c" :class="fit(row.track)">{{ djSongs[row.track.id]?.camelot || '–' }}</span>
        <span class="c len">{{ row.track.duration ? formatTime(row.track.duration) : '' }}</span>
        <span class="go">
          <template v-if="!(inLine && ui.isMobile)"><button v-for="i in myDecks" :key="i" class="to" :style="{ '--dk': COLORS[i] }" :title="`Load on deck ${LETTERS[i]}`" :aria-label="`Load on deck ${LETTERS[i]}`" @click.stop="load(i, row)">{{ LETTERS[i] }}</button></template>
          <button class="icon-btn add" title="Add to playlist" :aria-label="`Add ${row.track.title} to a playlist`" @click.stop="pickPlaylist([row.track])"><Icon name="plus-circle" :size="18" /></button>
          <button v-if="inLine" class="icon-btn" title="Remove from the queue" :aria-label="`Remove ${row.track.title} from the queue`" @click.stop="removeFromLine(row.key)"><Icon name="close" :size="16" /></button>
          <button class="icon-btn" aria-label="More" @click.stop="menu($event, row)"><Icon name="more" :size="16" /></button>
        </span>
      </div>
      <button v-if="rows.length > shown" class="more" @click="shown += 200">Show more</button>
      <p v-if="inLine && dj.filling" class="note"><span class="spinner"></span> Finding songs with the same vibe… {{ dj.line.length }} of {{ LINE }}</p>
      <p v-else-if="busy" class="note"><span class="spinner"></span> Searching…</p>
      <p v-else-if="problem" class="note">{{ problem }}</p>
      <p v-else-if="!rows.length" class="note">{{ from === 'line' ? (dj.seed ? 'More songs are added as soon as they are found.' : 'Choose a song and a queue with its vibe is made.') : from === 'search' ? 'No songs found.' : 'Search for a song to start with.' }}</p>
      <p v-else-if="alone" class="note">{{ here.length ? "You're offline. The songs on this device keep the music going." : "You're offline, and there are no songs on this device yet. Download some to mix them anywhere." }}</p>
      <p v-else-if="inLine" class="note">{{ plural(dj.line.length, 'song') }} waiting. New ones are added as these play, so the music never ends.</p>
    </div>
    <div v-if="drag?.out" class="ghost ellipsis" :style="{ left: `${drag.x}px`, top: `${drag.y}px` }">{{ dj.line.find((x) => x.key === drag.key)?.track.title }}</div>
  </section>
</template>

<style scoped>
.list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border-radius: 12px;
  background: #121215;
  border: 1px solid rgba(255, 255, 255, 0.07);
  overflow: hidden;
}
.top {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 10px 12px;
}
.find {
  flex: 1 1 200px;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 12px;
  border-radius: 17px;
  background: rgba(255, 255, 255, 0.09);
  color: var(--muted);
}
.find:focus-within {
  box-shadow: 0 0 0 2px #fff;
}
.find input {
  flex: 1;
  min-width: 0;
  background: none;
  border: 0;
  outline: none;
  color: #fff;
  font-size: 14px;
}
.from {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
  max-width: 100%;
}
.from::-webkit-scrollbar {
  display: none;
}
.chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 180px;
  height: 34px;
  padding: 0 12px;
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
}
.chip b {
  font-variant-numeric: tabular-nums;
  opacity: 0.65;
}
.rows {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 6px 10px;
}
.row {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) 42px 38px 52px auto;
  align-items: center;
  gap: 10px;
  padding: 4px 6px;
  border-radius: 6px;
  cursor: pointer;
  /* (songs out of view aren't drawn) */
  content-visibility: auto;
  contain-intrinsic-size: auto 38px;
}
.row.head,
.row.lifted {
  content-visibility: visible;
}
.row:not(.head):hover {
  background: rgba(255, 255, 255, 0.07);
}
.size {
  width: 34px;
  height: 34px;
  flex: none;
}
.cannot {
  opacity: 0.4;
}
.moves {
  user-select: none;
  -webkit-touch-callout: none;
}
.row.lifted,
.row.lifted:hover {
  background: #35353b;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
  cursor: grabbing;
}
.deck-row {
  cursor: default;
}
.deck-row b {
  color: var(--dk);
}
.gap {
  width: 28px;
}
.ghost {
  position: fixed;
  z-index: 30;
  max-width: 240px;
  padding: 8px 14px;
  border-radius: 8px;
  background: #fff;
  color: #000;
  font-size: 14px;
  font-weight: 700;
  transform: translate(-50%, -130%);
  pointer-events: none;
}
.row.head {
  position: sticky;
  top: 0;
  z-index: 1;
  cursor: default;
  padding: 4px 6px;
  background: #121215;
  font-size: 11px;
  color: var(--muted);
}
.row.head span:last-child {
  width: 124px;
}
.queue .row.head span:last-child,
.queue .go {
  width: 156px;
}
.go .icon-btn {
  width: 28px;
  height: 28px;
}
.go .add:hover {
  color: #fff;
}
.cv {
  width: 38px;
}
.tt {
  font-size: 14px;
  font-weight: 600;
}
.ar {
  font-size: 12px;
  color: var(--muted);
}
.c {
  text-align: right;
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.c.good {
  color: var(--accent);
  font-weight: 700;
}
.c.ok {
  color: #ffd98a;
}
.go {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
}
.to {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 800;
  color: var(--dk);
  background: color-mix(in srgb, var(--dk) 16%, transparent);
}
.to:hover {
  background: var(--dk);
  color: #000;
}
.note {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 14px;
  text-align: center;
  font-size: 13px;
  color: var(--muted);
}
.more {
  display: block;
  margin: 8px auto;
  font-weight: 700;
  color: var(--muted);
}
@media (max-width: 899px) {
  .row {
    grid-template-columns: 42px minmax(0, 1fr) 30px auto;
    gap: 8px;
  }
  .len,
  .c + .c {
    display: none;
  }
  .cv {
    width: 42px;
  }
  .row.head span:last-child {
    width: 128px;
  }
  .queue .row.head span:last-child,
  .queue .go {
    width: 92px;
  }
  .to {
    width: 28px;
    height: 34px;
  }
}
</style>

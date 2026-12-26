<script setup>
// Where the songs come from: the line that's coming up, a search of the whole catalog, and everything in
// Your Library. Any song can go on a deck, play next, or start a new mix.
import { ref, computed, watch } from 'vue';
import Icon from '../Icon.vue';
import CoverArt from '../CoverArt.vue';
import { dj, LINE, loadDeck, addToLine, removeFromLine, startMix, bpmOf } from '../../store/dj.js';
import { djSongs, mixCost } from '../../store/djSongs.js';
import { library, likedTracks, downloadedTracks, phoneTracks, recentlyPlayed, tracksFor, resolveTrack } from '../../store/library.js';
import { player, getPlayable } from '../../store/player.js';
import { searchCatalog } from '../../store/catalog.js';
import { openMenu, pickPlaylist } from '../../store/ui.js';
import { formatTime, plural } from '../../lib/format.js';
import { COLORS, LETTERS, dragged } from './hands.js';

const props = defineProps({ start: { type: String, default: 'line' } });
const emit = defineEmits(['mix']);
const from = ref(props.start); // line | search | liked | downloads | phone | recent | queue | pl:<id>
const q = ref('');
const found = ref([]);
const busy = ref(false);
const problem = ref('');
const shown = ref(120);

let timer = null;
let run = 0;
watch(q, (text) => {
  clearTimeout(timer);
  const mine = ++run;
  problem.value = '';
  if (!text.trim()) {
    found.value = [];
    busy.value = false;
    return;
  }
  from.value = 'search';
  busy.value = true;
  timer = setTimeout(async () => {
    try {
      const r = await searchCatalog('songs', text);
      if (mine === run) found.value = r.filter((x) => x.kind === 'song' || x.kind === 'video');
    } catch (e) {
      if (mine === run) problem.value = e.message;
    } finally {
      if (mine === run) busy.value = false;
    }
  }, 350);
});
watch(from, () => (shown.value = 120));

const sources = computed(() =>
  [
    dj.seed && ['line', 'Up next', dj.line.length],
    q.value.trim() && ['search', 'Search'],
    player.queue.length && ['queue', 'Playing queue'],
    recentlyPlayed.value.length && ['recent', 'Recent'],
    likedTracks.value.length && ['liked', 'Liked Songs'],
    downloadedTracks.value.length && ['downloads', 'Downloads'],
    phoneTracks.value.length && ['phone', 'On this phone'],
  ].filter(Boolean),
);
if (props.start !== 'line' && !sources.value.some(([k]) => k === props.start)) from.value = sources.value[0]?.[0] || props.start;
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
/** How well it mixes with what plays now: 'good', 'ok' or ''. */
function fit(t) {
  const front = dj.decks[dj.front];
  const info = djSongs[t.id];
  if (!bpmOf(front) || !info) return '';
  const cost = mixCost({ ...front.info, bpm: bpmOf(front) }, info);
  return cost < 4.5 ? 'good' : cost < 9 ? 'ok' : '';
}
const free = () => (dj.decks[0].playing ? 1 : 0);
function choose(row) {
  if (!dj.seed && !dj.decks.some((d) => d.track)) return start(row.track);
  if (dj.auto) {
    if (inLine.value) removeFromLine(row.key);
    addToLine(row.track, true);
  } else loadDeck(free(), row.track);
}
function start(t) {
  startMix(t);
  from.value = 'line';
  q.value = '';
  emit('mix');
}
function menu(e, row) {
  const t = row.track;
  openMenu(
    e,
    [
      { label: 'Start a new mix from this song', icon: 'sparkle', run: () => start(t) },
      ...LETTERS.map((l, i) => ({ label: `Load on deck ${l}`, icon: 'album', run: () => load(i, row) })),
      { label: 'Add to playlist', icon: 'plus', run: () => pickPlaylist([t]) },
      dj.seed && !inLine.value && { label: 'Play next', icon: 'play-next', run: () => addToLine(t, true) },
      dj.seed && !inLine.value && { label: 'Add to the end of the mix', icon: 'queue', run: () => addToLine(t) },
      inLine.value && { label: 'Take out of the mix', icon: 'trash', run: () => removeFromLine(row.key) },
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
      </div>
    </div>

    <div class="rows">
      <div class="row head">
        <span></span><span>Title</span><span class="c">BPM</span><span class="c">Key</span><span class="c len">Length</span><span></span>
      </div>
      <div
        v-for="(row, n) in rows.slice(0, shown)"
        :key="row.key"
        class="row"
        :class="{ next: inLine && n === 0 && dj.auto }"
        role="button"
        tabindex="0"
        draggable="true"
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
          <button v-for="i in [0, 1]" :key="i" class="to" :style="{ '--dk': COLORS[i] }" :title="`Load on deck ${LETTERS[i]}`" :aria-label="`Load on deck ${LETTERS[i]}`" @click.stop="load(i, row)">{{ LETTERS[i] }}</button>
          <button class="icon-btn add" title="Add to playlist" :aria-label="`Add ${row.track.title} to a playlist`" @click.stop="pickPlaylist([row.track])"><Icon name="plus-circle" :size="18" /></button>
          <button class="icon-btn" aria-label="More" @click.stop="menu($event, row)"><Icon name="more" :size="16" /></button>
        </span>
      </div>
      <button v-if="rows.length > shown" class="more" @click="shown += 200">Show more</button>
      <p v-if="inLine && dj.filling" class="note"><span class="spinner"></span> Finding songs with the same vibe… {{ dj.line.length }} of {{ LINE }}</p>
      <p v-else-if="busy" class="note"><span class="spinner"></span> Searching…</p>
      <p v-else-if="problem" class="note">{{ problem }}</p>
      <p v-else-if="!rows.length" class="note">{{ from === 'line' ? (dj.seed ? 'More songs are added as soon as they are found.' : 'Choose a song and a mix starts from it.') : from === 'search' ? 'No songs found.' : 'Search for a song to start with.' }}</p>
      <p v-else-if="inLine" class="note">{{ plural(dj.line.length, 'song') }} waiting. New ones are added as these play, so the mix never ends.</p>
    </div>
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
}
.row:not(.head):hover {
  background: rgba(255, 255, 255, 0.07);
}
.row.next {
  background: rgba(255, 255, 255, 0.05);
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
  .to {
    width: 28px;
    height: 34px;
  }
}
</style>

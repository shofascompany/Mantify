<script setup>
// Ready-made sets: choose the occasion and a mix for it starts. The box finds sets and songs; a song makes
// a queue with its vibe, and any other words make a set of their own.
import { ref, computed } from 'vue';
import Icon from '../Icon.vue';
import CoverArt from '../CoverArt.vue';
import { dj, startSet, startQueue, addToLine } from '../../store/djBoard.js';
import { resolveTrack } from '../../store/library.js';
import { pickPlaylist } from '../../store/ui.js';
import { formatTime } from '../../lib/format.js';
import { useSongSearch } from './search.js';
import { SET_GROUPS, setsNow, setFrom } from '../../lib/djSets.js';

const emit = defineEmits(['mix']);
const q = ref('');
const { found, busy, problem } = useSongSearch(q);
const songs = computed(() => found.value.slice(0, 8).map(resolveTrack));
function song(t) {
  startQueue(t);
  emit('mix');
}
const today = setsNow();
const groups = computed(() => {
  const t = q.value.trim().toLowerCase();
  if (!t) return [{ group: 'Good right now', sets: today }, ...SET_GROUPS];
  return SET_GROUPS.map((g) => ({ ...g, sets: g.sets.filter((s) => `${s.name} ${s.q} ${g.group}`.toLowerCase().includes(t)) })).filter((g) => g.sets.length);
});
async function go(set) {
  if (await startSet(set)) emit('mix');
}
const typed = () => q.value.trim() && go(setFrom(q.value));
</script>

<template>
  <section class="sets" aria-label="Ready-made sets">
    <form class="ask" @submit.prevent="typed">
      <Icon name="search" :size="18" />
      <input v-model="q" type="text" placeholder="Search songs, occasions or moods" aria-label="Search songs, occasions or moods" />
      <button type="submit" title="Puts a set together for these words" :disabled="!q.trim() || !!dj.finding">{{ q && dj.finding ? 'Finding…' : 'Start a set' }}</button>
    </form>
    <div class="scroll">
      <div v-if="q.trim()" class="g">
        <h3>Songs</h3>
        <div class="songs">
          <div v-for="(t, n) in songs" :key="`${t.id}:${n}`" class="song" role="button" tabindex="0" title="Make a queue with the vibe of this song" @click="song(t)" @keydown.enter.self="song(t)">
            <CoverArt :track="t" class="cv" />
            <span class="tx"><b class="ellipsis">{{ t.title }}</b><span class="ellipsis">{{ t.artist }}</span></span>
            <span class="len">{{ t.duration ? formatTime(t.duration) : '' }}</span>
            <button v-if="dj.seed" class="icon-btn" title="Add to the queue" :aria-label="`Add ${t.title} to the queue`" @click.stop="addToLine(t)"><Icon name="queue" :size="18" /></button>
            <button class="icon-btn" title="Add to playlist" :aria-label="`Add ${t.title} to a playlist`" @click.stop="pickPlaylist([t])"><Icon name="plus-circle" :size="18" /></button>
          </div>
        </div>
        <p v-if="busy && !songs.length" class="none"><span class="spinner"></span> Searching…</p>
        <p v-else-if="problem" class="none">{{ problem }}</p>
        <p v-else-if="!songs.length" class="none">No songs found.</p>
      </div>
      <div v-for="g in groups" :key="g.group" class="g">
        <h3>{{ g.group }}</h3>
        <div class="tiles">
          <button v-for="s in g.sets" :key="s.name" class="tile" :class="{ on: dj.set?.name === s.name, busy: dj.finding === s.name }" :style="{ '--a': s.colors[0], '--b': s.colors[1] }" :disabled="!!dj.finding" @click="go(s)">
            <img v-if="s.pic" :src="s.pic" alt="" loading="lazy" decoding="async" draggable="false" @error="$event.target.remove()" />
            <span class="nm">{{ s.name }}</span>
            <span v-if="dj.finding === s.name" class="spinner"></span>
            <Icon v-else name="play" :size="16" class="p" />
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.sets {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ask {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 6px 0 16px;
  border-radius: 24px;
  background: rgba(255, 255, 255, 0.1);
  max-width: 640px;
  width: 100%;
}
.ask:focus-within {
  box-shadow: 0 0 0 2px #fff;
}
.ask input {
  flex: 1;
  min-width: 0;
  background: none;
  border: 0;
  outline: none;
  color: #fff;
  font-size: 15px;
}
.ask button {
  height: 36px;
  padding: 0 20px;
  border-radius: 18px;
  font-weight: 800;
  background: var(--accent);
  color: #000;
}
.ask button:disabled {
  background: rgba(255, 255, 255, 0.14);
  color: var(--muted);
}
.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: none;
  padding-bottom: 16px;
}
.g {
  margin-bottom: 20px;
}
h3 {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -0.01em;
  margin: 0 0 10px;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(164px, 1fr));
  gap: 10px;
}
.tile {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
  height: 112px;
  padding: 12px;
  overflow: hidden;
  border-radius: 10px;
  text-align: left;
  font-size: 15px;
  font-weight: 800;
  line-height: 1.15;
  background: linear-gradient(135deg, var(--a), var(--b));
  transition: transform 0.12s;
}
.tile img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.3s;
}
/* The picture goes over into the colour of its group, so the name can always be read. */
.tile::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to top, color-mix(in srgb, var(--b) 45%, #000) 0, color-mix(in srgb, color-mix(in srgb, var(--b) 45%, #000) 62%, transparent) 32%, transparent 68%);
}
.tile > :not(img) {
  position: relative;
  z-index: 1;
}
.nm {
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.6);
}
.tile:hover:not(:disabled) img {
  transform: scale(1.05);
}
.tile:hover:not(:disabled) {
  transform: translateY(-2px);
}
.tile:disabled:not(.busy) {
  opacity: 0.55;
}
.tile .p {
  opacity: 0.7;
}
.tile.on {
  box-shadow: 0 0 0 3px #fff;
}
.songs {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 2px 16px;
}
.song {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 6px 8px;
  border-radius: 8px;
  cursor: pointer;
}
.song:hover,
.song:focus-visible {
  background: rgba(255, 255, 255, 0.08);
}
.cv {
  width: 44px;
  flex: none;
}
.tx {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  font-size: 13px;
  color: var(--muted);
}
.tx b {
  font-size: 15px;
  color: #fff;
}
.len {
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.none {
  color: var(--muted);
  padding: 20px 4px;
}
@media (max-width: 899px) {
  .songs {
    grid-template-columns: minmax(0, 1fr);
  }
  .tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .tile {
    height: 96px;
    font-size: 14px;
  }
}
</style>

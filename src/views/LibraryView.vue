<script setup>
// Your Library (the main library screen on phones; a full page on desktop).
import { ref, computed, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import MediaCard from '../components/MediaCard.vue';
import { player, playList, toggle, currentTrack } from '../store/player.js';
import { settings } from '../store/settings.js';
import { openMenu } from '../store/ui.js';
import { newPlaylist, openPlaylistMenu, openItemMenu, playArtist } from '../store/actions.js';
import { libraryItems, filterItems, fullyDownloaded, artistItem, LIBRARY_FILTERS } from '../store/libraryItems.js';
import { phoneMusic, allowPhoneMusic } from '../store/phoneMusic.js';

const router = useRouter();
const query = ref('');
const searching = ref(false);
const searchInput = ref(null);
const grid = ref(localStorage.getItem('mantify.libraryGrid') === '1');
const SORTS = { recents: 'Recents', added: 'Recently added', alpha: 'Alphabetical' };

const items = computed(() => filterItems(libraryItems.value, query.value));
const setFilter = (f) => (settings.libraryFilter = settings.libraryFilter === f ? 'all' : f);

const isLoaded = (x) => Boolean(currentTrack.value) && player.context?.type === x.ctx.type && (x.ctx.id == null || player.context.id === x.ctx.id);
const isPlaying = (x) => player.playing && isLoaded(x);
function playItem(x) {
  if (isLoaded(x)) return toggle();
  if (x.type === 'artist') return playArtist(x.id);
  if (x.ids.length) playList(x.ids, 0, x.ctx);
  else router.push(x.to);
}
function menuFor(e, x) {
  if (x.playlist) openPlaylistMenu(e, x.playlist);
  else if (x.type === 'artist') openItemMenu(e, artistItem(x));
}
function sortMenu(e) {
  openMenu(
    e,
    Object.entries(SORTS).map(([k, label]) => ({ label, checked: settings.librarySort === k, run: () => (settings.librarySort = k) })),
    { title: 'Sort by' },
  );
}
function toggleGrid() {
  grid.value = !grid.value;
  localStorage.setItem('mantify.libraryGrid', grid.value ? '1' : '0');
}
function openSearch() {
  searching.value = true;
  nextTick(() => searchInput.value?.focus());
}
// The songs on the phone come in by themselves, so Create just makes a playlist.
const createMenu = () => newPlaylist();
</script>

<template>
  <div class="page library">
    <header class="lib-head desktop-only">
      <h1 class="page-title">Your Library</h1>
      <button class="btn btn-white btn-sm" @click="createMenu"><Icon name="plus" :size="14" /> Create playlist</button>
    </header>

    <div class="bar">
      <div class="chips">
        <button v-if="settings.libraryFilter !== 'all'" class="chip x" aria-label="Clear filter" @click="settings.libraryFilter = 'all'"><Icon name="close" :size="14" /></button>
        <template v-for="[key, label] in LIBRARY_FILTERS" :key="key">
          <button v-if="settings.libraryFilter === 'all' || settings.libraryFilter === key" class="chip" :class="{ on: settings.libraryFilter === key }" @click="setFilter(key)">{{ label }}</button>
        </template>
      </div>
      <button class="icon-btn mobile-only" aria-label="Create a playlist" @click="createMenu"><Icon name="plus" :size="24" /></button>
    </div>

    <div class="tools">
      <div class="find" :class="{ open: searching }">
        <button class="icon-btn" aria-label="Search in Your Library" @click="openSearch"><Icon name="search" :size="18" /></button>
        <input v-if="searching" ref="searchInput" v-model="query" placeholder="Search in Your Library" @blur="!query && (searching = false)" />
      </div>
      <button class="sort" @click="sortMenu"><Icon name="sort" :size="14" /> {{ SORTS[settings.librarySort] }}</button>
      <button class="icon-btn" :title="grid ? 'List view' : 'Grid view'" :aria-label="grid ? 'List view' : 'Grid view'" @click="toggleGrid"><Icon :name="grid ? 'list' : 'grid'" :size="18" /></button>
    </div>

    <div v-if="grid" class="card-grid">
      <MediaCard
        v-for="x in items"
        :key="x.key"
        :title="x.name"
        :subtitle="x.sub"
        :playlist="x.playlist"
        :liked="x.liked"
        :downloads="x.downloads"
        :phone="x.phone" :artists="x.artists"
        :src="x.picture || null"
        :round="!!x.round"
        :playing="isPlaying(x)"
        @open="router.push(x.to)"
        @play="playItem(x)"
        @menu="menuFor($event, x)"
      />
    </div>
    <div v-else class="rows">
      <router-link v-for="x in items" :key="x.key" :to="x.to" class="row" @contextmenu.prevent="menuFor($event, x)">
        <CoverArt class="row-cover" :playlist="x.playlist" :liked="x.liked" :downloads="x.downloads" :phone="x.phone" :artists="x.artists" :src="x.picture || null" :round="!!x.round" />
        <div class="row-text">
          <div class="row-name ellipsis" :class="{ playing: isPlaying(x) }">{{ x.name }}</div>
          <div class="row-sub ellipsis">
            <Icon v-if="x.pinned" name="pin" :size="12" class="accent-text" />
            <Icon v-if="x.playlist && fullyDownloaded(x.playlist)" name="download-done" :size="12" class="accent-text" />
            {{ x.sub }}
          </div>
        </div>
        <button v-if="x.playlist || x.type === 'artist'" class="icon-btn" :aria-label="`More options for ${x.name}`" @click.prevent.stop="menuFor($event, x)"><Icon name="more" :size="18" /></button>
      </router-link>
    </div>

    <p v-if="query && !items.length" class="muted none">Nothing in Your Library matches “{{ query }}”.</p>

    <div class="adds">
      <button class="add-row" @click="newPlaylist()">
        <span class="add-ic"><Icon name="plus" :size="24" /></span>
        <span>Create playlist</span>
      </button>
      <router-link to="/ready-made" class="add-row">
        <span class="add-ic"><Icon name="library" :size="22" /></span>
        <span>Ready-made playlists</span>
      </router-link>
      <router-link to="/my-playlists" class="add-row">
        <span class="add-ic"><Icon name="refresh" :size="22" /></span>
        <span>Bring playlists from another app</span>
      </router-link>
      <button v-if="phoneMusic.supported && phoneMusic.access !== 'granted'" class="add-row" @click="allowPhoneMusic">
        <span class="add-ic"><Icon name="phone" :size="22" /></span>
        <span>Show the music on this phone</span>
      </button>
      <router-link :to="{ name: 'search' }" class="add-row">
        <span class="add-ic"><Icon name="search" :size="22" /></span>
        <span>Find songs, artists and playlists</span>
      </router-link>
    </div>
  </div>
</template>

<style scoped>
.library {
  padding-top: 24px;
}
.lib-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 40px 0 16px;
}
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.chip.x {
  padding: 0 8px;
}
.tools {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 12px 0 8px;
}
.find {
  display: flex;
  align-items: center;
  border-radius: 4px;
  flex: 1;
  min-width: 0;
}
.find.open {
  background: #2a2a2a;
}
.find input {
  flex: 1;
  min-width: 0;
  height: 36px;
  border: 0;
  outline: none;
  background: none;
  font-size: 14px;
}
.sort {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  padding: 0 4px;
}
.rows {
  margin: 0 -8px;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border-radius: 6px;
}
.row:hover {
  background: rgba(255, 255, 255, 0.07);
}
.row-cover {
  width: 64px;
}
.row-text {
  flex: 1;
  min-width: 0;
}
.row-name {
  font-size: 16px;
}
.row-name.playing {
  color: var(--accent);
}
.row-sub {
  color: var(--muted);
  font-size: 14px;
  margin-top: 4px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.none {
  padding: 16px 0;
}
.adds {
  margin: 16px -8px 0;
}
.add-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 8px;
  border-radius: 6px;
  font-size: 16px;
  text-align: left;
}
.add-row:hover {
  background: rgba(255, 255, 255, 0.07);
}
.add-ic {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: #282828;
  display: grid;
  place-items: center;
  flex: none;
}
@media (max-width: 899px) {
  .library {
    padding-top: 0;
  }
  .row-cover {
    width: 56px;
  }
  .add-ic {
    width: 56px;
    height: 56px;
  }
}
</style>

<script setup>
// "Your Library" on the left: Liked Songs, Downloads and your playlists, with filters and sorting.
import { ref, computed, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import { library } from '../store/library.js';
import { player } from '../store/player.js';
import { settings } from '../store/settings.js';
import { openMenu } from '../store/ui.js';
import { newPlaylist, openPlaylistMenu, openItemMenu } from '../store/actions.js';
import { libraryItems, filterItems, fullyDownloaded, artistItem, LIBRARY_FILTERS } from '../store/libraryItems.js';

const route = useRoute();
const query = ref('');
const searching = ref(false);
const searchInput = ref(null);

const SORTS = { recents: 'Recents', added: 'Recently added', alpha: 'Alphabetical' };

const items = computed(() => filterItems(libraryItems.value, query.value));
const setFilter = (f) => (settings.libraryFilter = settings.libraryFilter === f ? 'all' : f);

const isOn = (x) => route.path === x.to;
const playingFrom = (x) => player.context && player.context.type === x.type && (x.id == null || player.context.id === x.id);

const createMenu = () => newPlaylist();
function sortMenu(e) {
  openMenu(
    e,
    Object.entries(SORTS).map(([k, label]) => ({ label, checked: settings.librarySort === k, run: () => (settings.librarySort = k) })),
    { title: 'Sort by' },
  );
}
function openSearch() {
  searching.value = true;
  nextTick(() => searchInput.value?.focus());
}
function closeSearch() {
  if (!query.value) searching.value = false;
}
function menuFor(e, x) {
  if (x.playlist) openPlaylistMenu(e, x.playlist);
  else if (x.type === 'artist') openItemMenu(e, artistItem(x));
}
</script>

<template>
  <aside class="side">
    <router-link to="/dj" class="dj-link" title="DJ">
      <Icon name="dj" :size="24" />
      <span class="wide">DJ</span>
    </router-link>
    <div class="head">
      <router-link to="/library" class="title" title="Your Library">
        <Icon name="library" :size="24" class="t-icon" />
        <span class="wide">Your Library</span>
      </router-link>
      <button class="create wide" title="Create a playlist" @click="createMenu"><Icon name="plus" :size="16" /> Create</button>
      <button class="icon-btn round-bg narrow" title="Create a playlist" aria-label="Create a playlist" @click="createMenu"><Icon name="plus" :size="16" /></button>
    </div>

    <div class="chips wide">
      <button v-if="settings.libraryFilter !== 'all'" class="chip x" aria-label="Clear filter" @click="settings.libraryFilter = 'all'"><Icon name="close" :size="14" /></button>
      <template v-for="[key, label] in LIBRARY_FILTERS" :key="key">
        <button v-if="settings.libraryFilter === 'all' || settings.libraryFilter === key" class="chip" :class="{ on: settings.libraryFilter === key }" @click="setFilter(key)">{{ label }}</button>
      </template>
    </div>

    <div class="tools wide">
      <div class="find" :class="{ open: searching }">
        <button class="icon-btn" aria-label="Search in Your Library" @click="openSearch"><Icon name="search" :size="16" /></button>
        <input v-if="searching" ref="searchInput" v-model="query" placeholder="Search in Your Library" @blur="closeSearch" @keydown.esc="(query = ''), (searching = false)" />
      </div>
      <button class="sort" @click="sortMenu">{{ SORTS[settings.librarySort] }} <Icon name="list" :size="16" /></button>
    </div>

    <div class="list">
      <router-link
        v-for="x in items"
        :key="x.key"
        :to="x.to"
        class="row"
        :class="{ on: isOn(x) }"
        :title="x.name"
        @contextmenu.prevent="menuFor($event, x)"
      >
        <CoverArt class="row-cover" :playlist="x.playlist" :liked="x.liked" :downloads="x.downloads" :phone="x.phone" :artists="x.artists" :src="x.picture || null" :round="!!x.round" />
        <div class="row-text wide">
          <div class="row-name ellipsis" :class="{ playing: playingFrom(x) }">{{ x.name }}</div>
          <div class="row-sub ellipsis">
            <Icon v-if="x.pinned" name="pin" :size="12" class="pin" />
            <Icon v-if="x.playlist && fullyDownloaded(x.playlist)" name="download-done" :size="12" class="pin accent-text" />
            {{ x.sub }}
          </div>
        </div>
        <Icon v-if="playingFrom(x) && player.playing" name="volume" :size="16" class="accent-text wide" />
      </router-link>

      <p v-if="query && !items.length" class="none wide">Nothing in Your Library matches “{{ query }}”.</p>

      <div v-if="!library.playlists.length && settings.libraryFilter === 'all' && !query" class="create-card wide">
        <strong>Create your first playlist</strong>
        <p>It's easy, we'll help you.</p>
        <button class="btn btn-white btn-sm" @click="newPlaylist()">Create playlist</button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.side {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--panel);
  border-radius: var(--radius);
  overflow: hidden;
}
.dj-link {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 52px;
  flex: none;
  padding: 0 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  font-weight: 700;
  font-size: 16px;
  color: #fff;
}
.dj-link .icon {
  color: var(--accent);
}
.dj-link:hover {
  background: #1a1a1a;
}
.head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px 8px;
  min-height: 56px;
}
.title {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 12px;
  font-weight: 700;
  font-size: 16px;
  color: #fff;
  min-width: 0;
}
.title:hover .wide {
  color: #fff;
}
.t-icon {
  display: none;
}
.create {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px 0 10px;
  border-radius: 16px;
  background: #1f1f1f;
  font-weight: 700;
  font-size: 14px;
  transition: background 0.12s, transform 0.1s;
}
.create:hover {
  background: #2a2a2a;
  transform: scale(1.04);
}
.narrow {
  display: none;
}
.chips {
  padding: 4px 16px 8px;
}
.chip.x {
  padding: 0 8px;
}
.tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px 0 8px;
  gap: 8px;
}
.find {
  display: flex;
  align-items: center;
  border-radius: 4px;
  min-width: 0;
}
.find.open {
  background: #2a2a2a;
  flex: 1;
}
.find input {
  flex: 1;
  min-width: 0;
  background: none;
  border: 0;
  outline: none;
  height: 32px;
  font-size: 13px;
}
.sort {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 14px;
  height: 32px;
  padding: 0 8px;
  white-space: nowrap;
}
.sort:hover {
  color: #fff;
  transform: scale(1.03);
}
.list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 8px 12px;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border-radius: 6px;
}
.row:hover {
  background: #1a1a1a;
}
.row.on {
  background: #232323;
}
.row.on:hover {
  background: #2a2a2a;
}
.row-cover {
  width: 48px;
  flex: none;
}
.row-text {
  flex: 1;
  min-width: 0;
}
.row-name {
  font-size: 16px;
  color: #fff;
}
.row-name.playing {
  color: var(--accent);
}
.row-sub {
  color: var(--muted);
  font-size: 14px;
  margin-top: 2px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.pin {
  flex: none;
}
.pin:not(.accent-text) {
  color: var(--accent);
}
.none {
  color: var(--muted);
  padding: 16px 8px;
  font-size: 14px;
}
.create-card {
  margin: 12px 0;
  padding: 16px 20px 20px;
  border-radius: 8px;
  background: #1f1f1f;
}
.create-card strong {
  font-size: 16px;
}
.create-card p {
  color: #fff;
  font-size: 14px;
  margin: 8px 0 20px;
}

/* narrow sidebar: only pictures */
@media (max-width: 1250px) {
  .wide {
    display: none !important;
  }
  .narrow {
    display: grid;
  }
  .t-icon {
    display: block;
    color: var(--muted);
  }
  .dj-link {
    justify-content: center;
    padding: 0;
  }
  .head {
    flex-direction: column;
    padding: 16px 0 8px;
    gap: 12px;
  }
  .title {
    flex: none;
  }
  .list {
    padding: 4px 4px 12px;
  }
  .row {
    justify-content: center;
    padding: 6px;
  }
}
</style>

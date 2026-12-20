<script setup>
// Your Library (the main library screen on phones; a full page on desktop).
import { ref, computed, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import MediaCard from '../components/MediaCard.vue';
import { library, likedTracks, downloadedTracks, tracksFor } from '../store/library.js';
import { player, playList, toggle } from '../store/player.js';
import { settings } from '../store/settings.js';
import { openMenu } from '../store/ui.js';
import { isLoggedIn, account } from '../store/account.js';
import { newPlaylist, importFromDevice, openPlaylistMenu } from '../store/actions.js';
import { plural } from '../lib/format.js';

const router = useRouter();
const query = ref('');
const searching = ref(false);
const searchInput = ref(null);
const grid = ref(localStorage.getItem('mantify.libraryGrid') === '1');
const SORTS = { recents: 'Recents', added: 'Recently added', alpha: 'Alphabetical' };

const fullyDownloaded = (pl) => pl.trackIds.length > 0 && tracksFor(pl.trackIds).every((t) => t.downloaded);
const owner = (pl) => pl.owner || (isLoggedIn.value ? account.user.name : 'You');

const items = computed(() => {
  const f = settings.libraryFilter;
  const list = [];
  if (f !== 'downloaded' || likedTracks.value.some((t) => t.downloaded))
    list.push({ key: 'liked', to: '/liked', name: 'Liked Songs', sub: `Playlist · ${plural(likedTracks.value.length, 'song')}`, liked: true, pinned: true, ctx: { type: 'liked', name: 'Liked Songs' }, ids: likedTracks.value.map((t) => t.id) });
  if (f !== 'playlists' || downloadedTracks.value.length)
    list.push({ key: 'downloads', to: '/downloads', name: 'Downloads', sub: `Playlist · ${plural(downloadedTracks.value.length, 'song')}`, downloads: true, pinned: true, ctx: { type: 'downloads', name: 'Downloads' }, ids: downloadedTracks.value.map((t) => t.id) });
  const pls = library.playlists
    .filter((pl) => f !== 'downloaded' || fullyDownloaded(pl))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (settings.librarySort === 'alpha') return a.name.localeCompare(b.name);
      return settings.librarySort === 'added' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt;
    });
  for (const pl of pls)
    list.push({ key: pl.id, to: `/playlist/${pl.id}`, name: pl.name, sub: `Playlist · ${owner(pl)}`, playlist: pl, pinned: pl.pinned, ctx: { type: 'playlist', id: pl.id, name: pl.name }, ids: pl.trackIds });
  const q = query.value.trim().toLowerCase();
  return q ? list.filter((x) => x.name.toLowerCase().includes(q)) : list;
});

const isPlaying = (x) => player.playing && player.context?.type === x.ctx.type && (x.ctx.id == null || player.context.id === x.ctx.id);
function playItem(x) {
  if (isPlaying(x)) return toggle();
  if (x.ids.length) playList(x.ids, 0, x.ctx);
  else router.push(x.to);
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
function createMenu(e) {
  openMenu(e, [
    { label: 'Playlist', hint: 'Create a playlist with songs', icon: 'music', run: () => newPlaylist() },
    { label: 'Import from this device', hint: 'Add music files you already have', icon: 'upload', run: importFromDevice },
  ]);
}
</script>

<template>
  <div class="page library">
    <header class="lib-head desktop-only">
      <h1 class="page-title">Your Library</h1>
      <button class="btn btn-white btn-sm" @click="createMenu"><Icon name="plus" :size="14" /> Create</button>
    </header>

    <div class="bar">
      <div class="chips">
        <button v-if="settings.libraryFilter !== 'all'" class="chip x" aria-label="Clear filter" @click="settings.libraryFilter = 'all'"><Icon name="close" :size="14" /></button>
        <button class="chip" :class="{ on: settings.libraryFilter === 'playlists' }" @click="settings.libraryFilter = settings.libraryFilter === 'playlists' ? 'all' : 'playlists'">Playlists</button>
        <button class="chip" :class="{ on: settings.libraryFilter === 'downloaded' }" @click="settings.libraryFilter = settings.libraryFilter === 'downloaded' ? 'all' : 'downloaded'">Downloaded</button>
      </div>
      <button class="icon-btn mobile-only" aria-label="Create" @click="createMenu"><Icon name="plus" :size="24" /></button>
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
        :playing="isPlaying(x)"
        @open="router.push(x.to)"
        @play="playItem(x)"
        @menu="x.playlist && openPlaylistMenu($event, x.playlist)"
      />
    </div>
    <div v-else class="rows">
      <router-link v-for="x in items" :key="x.key" :to="x.to" class="row" @contextmenu.prevent="x.playlist && openPlaylistMenu($event, x.playlist)">
        <CoverArt class="row-cover" :playlist="x.playlist" :liked="x.liked" :downloads="x.downloads" />
        <div class="row-text">
          <div class="row-name ellipsis" :class="{ playing: isPlaying(x) }">{{ x.name }}</div>
          <div class="row-sub ellipsis">
            <Icon v-if="x.pinned" name="pin" :size="12" class="accent-text" />
            <Icon v-if="x.playlist && fullyDownloaded(x.playlist)" name="download-done" :size="12" class="accent-text" />
            {{ x.sub }}
          </div>
        </div>
        <button v-if="x.playlist" class="icon-btn" :aria-label="`More options for ${x.name}`" @click.prevent.stop="openPlaylistMenu($event, x.playlist)"><Icon name="more" :size="18" /></button>
      </router-link>
    </div>

    <p v-if="query && !items.length" class="muted none">Nothing in Your Library matches “{{ query }}”.</p>

    <div class="adds">
      <button class="add-row" @click="newPlaylist()">
        <span class="add-ic"><Icon name="plus" :size="24" /></span>
        <span>Create playlist</span>
      </button>
      <button class="add-row" @click="importFromDevice">
        <span class="add-ic"><Icon name="upload" :size="22" /></span>
        <span>Import songs from this device</span>
      </button>
      <router-link :to="{ name: 'search' }" class="add-row">
        <span class="add-ic"><Icon name="search" :size="22" /></span>
        <span>Find songs and playlists</span>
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

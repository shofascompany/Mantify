<script setup>
import { ref, computed } from 'vue';
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import { library, likedTracks } from '../store/library.js';
import { player } from '../store/player.js';
import { activeDownloads } from '../store/downloads.js';
import { newPlaylist, importFromDevice, openPlaylistMenu } from '../store/actions.js';
import { plural } from '../lib/format.js';

const route = useRoute();
const filter = ref('');
const showFilter = ref(false);

const nav = [
  { to: '/', label: 'Home', icon: 'home', match: (p) => p === '/' },
  { to: '/youtube', label: 'Search YouTube', icon: 'video', match: (p) => p.startsWith('/youtube') },
  { to: '/convert', label: 'Convert & Download', icon: 'download-circle', match: (p) => p === '/convert' },
];

const playlists = computed(() => {
  const q = filter.value.trim().toLowerCase();
  return q ? library.playlists.filter((p) => p.name.toLowerCase().includes(q)) : library.playlists;
});

const playingFrom = (type, id = null) => player.playing && player.context?.type === type && (id == null || player.context.id === id);
</script>

<template>
  <aside class="side">
    <div class="block top">
      <router-link to="/" class="brand">
        <img src="/icon.svg" alt="" />
        <span>Mantify</span>
      </router-link>
      <nav>
        <router-link v-for="n in nav" :key="n.to" :to="n.to" class="nav-item" :class="{ on: n.match(route.path) }">
          <Icon :name="n.icon" :size="24" />
          <span>{{ n.label }}</span>
          <span v-if="n.to === '/convert' && activeDownloads" class="badge">{{ activeDownloads }}</span>
        </router-link>
      </nav>
    </div>

    <div class="block lib">
      <div class="lib-head">
        <router-link to="/library" class="lib-title" :class="{ on: route.path === '/library' }">
          <Icon name="library" :size="24" />
          <span>Your Library</span>
        </router-link>
        <button class="icon-btn" title="Import songs from this device" @click="importFromDevice"><Icon name="upload" :size="18" /></button>
        <button class="icon-btn" title="Create playlist" @click="newPlaylist()"><Icon name="plus" :size="20" /></button>
      </div>

      <div class="lib-tools">
        <button class="icon-btn" title="Find a playlist" @click="showFilter = !showFilter"><Icon name="search" :size="16" /></button>
        <input v-if="showFilter" v-model="filter" class="filter" placeholder="Find in playlists" autofocus />
      </div>

      <div class="lib-list">
        <router-link to="/liked" class="row" :class="{ on: route.path === '/liked' }">
          <CoverArt liked class="row-cover" />
          <div class="row-text">
            <div class="row-name ellipsis" :class="{ playing: playingFrom('liked') }">Liked Songs</div>
            <div class="row-sub ellipsis">Playlist · {{ plural(likedTracks.length, 'song') }}</div>
          </div>
          <Icon v-if="playingFrom('liked')" name="volume" :size="16" class="accent-text" />
        </router-link>
        <router-link to="/library" class="row" :class="{ on: route.path === '/library' }">
          <CoverArt all class="row-cover" />
          <div class="row-text">
            <div class="row-name ellipsis" :class="{ playing: playingFrom('library') }">All Songs</div>
            <div class="row-sub ellipsis">{{ plural(library.tracks.length, 'song') }} on this device</div>
          </div>
          <Icon v-if="playingFrom('library')" name="volume" :size="16" class="accent-text" />
        </router-link>
        <router-link
          v-for="pl in playlists"
          :key="pl.id"
          :to="`/playlist/${pl.id}`"
          class="row"
          :class="{ on: route.params.id === pl.id }"
          @contextmenu.prevent="openPlaylistMenu($event, pl)"
        >
          <CoverArt :playlist="pl" class="row-cover" />
          <div class="row-text">
            <div class="row-name ellipsis" :class="{ playing: playingFrom('playlist', pl.id) }">{{ pl.name }}</div>
            <div class="row-sub ellipsis">Playlist · {{ plural(pl.trackIds.length, 'song') }}</div>
          </div>
          <Icon v-if="playingFrom('playlist', pl.id)" name="volume" :size="16" class="accent-text" />
        </router-link>

        <div v-if="!library.playlists.length" class="create-card">
          <strong>Create your first playlist</strong>
          <p>It's easy, we'll help you.</p>
          <button class="btn btn-white" @click="newPlaylist()">Create playlist</button>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.side {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}
.block {
  background: var(--panel);
  border-radius: var(--radius);
}
.top {
  padding: 16px 12px 10px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px 14px;
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
}
.brand img {
  width: 32px;
  height: 32px;
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 18px;
  height: 46px;
  padding: 0 12px;
  border-radius: 8px;
  color: var(--muted);
  font-weight: 700;
  transition: color 0.12s;
}
.nav-item:hover,
.nav-item.on {
  color: #fff;
}
.badge {
  margin-left: auto;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 11px;
  background: var(--accent-grad);
  color: #000;
  font-size: 12px;
  display: grid;
  place-items: center;
}
.lib {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lib-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 12px 12px 4px 24px;
}
.lib-title {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 14px;
  font-weight: 700;
  color: var(--muted);
  height: 40px;
}
.lib-title:hover,
.lib-title.on {
  color: #fff;
}
.lib-tools {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 16px;
}
.filter {
  flex: 1;
  height: 32px;
  border-radius: 6px;
  background: #222;
  border: 0;
  outline: none;
  padding: 0 10px;
  font-size: 13px;
}
.lib-list {
  flex: 1;
  overflow-y: auto;
  padding: 0 8px 12px;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border-radius: 8px;
  transition: background 0.12s;
}
.row:hover {
  background: #1a1a1a;
}
.row.on {
  background: #232323;
}
.row-cover {
  width: 48px;
}
.row-text {
  flex: 1;
  min-width: 0;
}
.row-name {
  font-weight: 600;
}
.row-name.playing {
  color: var(--accent);
}
.row-sub {
  color: var(--muted);
  font-size: 13px;
  margin-top: 2px;
}
.create-card {
  margin: 12px 8px;
  padding: 18px;
  border-radius: 8px;
  background: #1c1c1c;
}
.create-card p {
  color: var(--muted);
  font-size: 14px;
  margin: 6px 0 16px;
}
.create-card .btn {
  height: 34px;
}
@media (max-width: 1100px) {
  .nav-item {
    gap: 12px;
  }
}
</style>

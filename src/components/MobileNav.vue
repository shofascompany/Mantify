<script setup>
// Phones: Home, Search, Your Library and Create at the bottom of the screen.
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import { openMenu } from '../store/ui.js';
import { activeDownloads } from '../store/downloads.js';
import { newPlaylist, importFromDevice } from '../store/actions.js';

const route = useRoute();
const libraryRoutes = ['library', 'liked', 'downloads', 'phone', 'artists', 'playlist', 'list', 'settings', 'account'];

function create(e) {
  openMenu(
    e,
    [
      { label: 'Playlist', hint: 'Create a playlist with songs', icon: 'music', run: () => newPlaylist() },
      { label: 'Import from this device', hint: 'Add music files you already have', icon: 'upload', run: importFromDevice },
    ],
    { title: 'Create' },
  );
}
</script>

<template>
  <nav class="mnav" aria-label="Main">
    <router-link to="/" class="tab" :class="{ on: route.name === 'home' }">
      <Icon :name="route.name === 'home' ? 'home-fill' : 'home'" :size="24" />
      <span>Home</span>
    </router-link>
    <router-link :to="{ name: 'search' }" class="tab" :class="{ on: route.name === 'search' || route.name === 'video' }">
      <Icon :name="route.name === 'search' ? 'search-bold' : 'search'" :size="24" />
      <span>Search</span>
    </router-link>
    <router-link to="/library" class="tab" :class="{ on: libraryRoutes.includes(route.name) }">
      <span class="ic">
        <Icon :name="libraryRoutes.includes(route.name) ? 'library-fill' : 'library'" :size="24" />
        <span v-if="activeDownloads" class="dot"></span>
      </span>
      <span>Your Library</span>
    </router-link>
    <button class="tab" @click="create">
      <Icon name="plus" :size="24" />
      <span>Create</span>
    </button>
  </nav>
</template>

<style scoped>
.mnav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 39;
  height: calc(var(--nav-h) + var(--safe-b));
  padding-bottom: var(--safe-b);
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  /* frosted: the page shows through, softly blurred */
  background: linear-gradient(180deg, rgba(10, 10, 12, 0.5) 0%, rgba(6, 6, 8, 0.82) 100%);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  padding-top: 6px;
}
.tab {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 10px;
  color: var(--muted);
  transition: color 0.1s;
}
.tab.on {
  color: #fff;
}
.tab.on > .icon,
.tab.on .ic {
  filter: drop-shadow(0 0 10px rgba(30, 215, 96, 0.35));
}
.tab:active {
  transform: scale(0.95);
}
.ic {
  position: relative;
  display: grid;
}
.dot {
  position: absolute;
  top: -1px;
  right: -3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
}
</style>

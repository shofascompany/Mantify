<script setup>
import { ref, watch, provide, onMounted, onBeforeUnmount } from 'vue';
import { useRoute } from 'vue-router';
import AppSidebar from './components/AppSidebar.vue';
import TopBar from './components/TopBar.vue';
import PlayerBar from './components/PlayerBar.vue';
import MiniPlayer from './components/MiniPlayer.vue';
import MobileNav from './components/MobileNav.vue';
import NowPlaying from './components/NowPlaying.vue';
import SidePanel from './components/SidePanel.vue';
import ContextMenu from './components/ContextMenu.vue';
import ModalHost from './components/ModalHost.vue';
import ToastHost from './components/ToastHost.vue';
import { ui, closeModal } from './store/ui.js';
import { toggle, next, prev, seekBy, toggleMute, toggleShuffle, setVolume, player, currentTrack } from './store/player.js';

const route = useRoute();
const mainEl = ref(null);
const scrollTop = ref(0);
provide('scrollTop', scrollTop);

watch(
  () => route.path,
  () => {
    if (mainEl.value) mainEl.value.scrollTop = 0;
    scrollTop.value = 0;
    ui.menu = null;
  },
);

function onScroll() {
  scrollTop.value = mainEl.value.scrollTop;
}

// Desktop keyboard shortcuts
function onKey(e) {
  if (e.key === 'Escape' && ui.modal) return closeModal(null);
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    if (ui.menu) ui.menu = null;
    else if (ui.panel) ui.panel = null;
    else if (ui.nowPlaying) ui.nowPlaying = false;
    return;
  }
  if (!currentTrack.value) return;
  const map = {
    ' ': toggle,
    ArrowRight: () => (e.shiftKey ? next() : seekBy(5)),
    ArrowLeft: () => (e.shiftKey ? prev() : seekBy(-5)),
    ArrowUp: () => setVolume(player.volume + 0.05),
    ArrowDown: () => setVolume(player.volume - 0.05),
    m: toggleMute,
    s: toggleShuffle,
  };
  const fn = map[e.key];
  if (fn && !(e.key === ' ' && tag === 'button')) {
    e.preventDefault();
    fn();
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="app" :class="{ 'with-panel': ui.panel && !ui.isMobile, 'has-track': !!currentTrack }">
    <AppSidebar class="sidebar desktop-only" />

    <main ref="mainEl" class="main" @scroll.passive="onScroll">
      <TopBar v-if="!route.meta.ytbar" />
      <router-view v-slot="{ Component }">
        <component :is="Component" :key="route.path" />
      </router-view>
    </main>

    <SidePanel v-if="ui.panel" />

    <PlayerBar class="player desktop-only" />
    <MiniPlayer v-if="currentTrack" class="mobile-only" />
    <MobileNav class="mobile-only" />

    <Transition name="slide-up">
      <NowPlaying v-if="ui.nowPlaying" />
    </Transition>
    <ContextMenu />
    <ModalHost />
    <ToastHost />
  </div>
</template>

<style>
.app {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) var(--player-h);
  grid-template-areas:
    'side main'
    'player player';
  gap: 8px;
  padding: 8px 8px 0;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}
.app.with-panel {
  grid-template-columns: 300px minmax(0, 1fr) 340px;
  grid-template-areas:
    'side main panel'
    'player player player';
}
.sidebar {
  grid-area: side;
}
.main {
  grid-area: main;
  position: relative;
  overflow-y: auto;
  overflow-x: hidden;
  border-radius: var(--radius);
  background: var(--panel);
}
.player {
  grid-area: player;
}

.slide-up-enter-active,
.slide-up-leave-active {
  transition: transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.32s;
}
.slide-up-enter-from,
.slide-up-leave-to {
  transform: translateY(100%);
  opacity: 0.6;
}

@media (max-width: 1100px) and (min-width: 900px) {
  .app {
    grid-template-columns: 240px minmax(0, 1fr);
  }
  .app.with-panel {
    grid-template-columns: 240px minmax(0, 1fr) 300px;
  }
}

@media (max-width: 899px) {
  .app,
  .app.with-panel {
    display: block;
    padding: 0;
  }
  .main {
    position: fixed;
    inset: 0;
    border-radius: 0;
    background: var(--bg);
    padding-bottom: calc(var(--nav-h) + var(--safe-b) + 16px);
  }
  .app.has-track .main {
    padding-bottom: calc(var(--nav-h) + var(--mini-h) + var(--safe-b) + 16px);
  }
}
</style>

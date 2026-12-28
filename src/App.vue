<script setup>
import { ref, computed, watch, provide, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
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
import PageTop from './components/PageTop.vue';
import ProfileDrawer from './components/ProfileDrawer.vue';
import DeviceCard from './components/DeviceCard.vue';
import BoardAsk from './components/BoardAsk.vue';
import UpdateCard from './components/UpdateCard.vue';
import { boards, answer } from './store/boards.js';
import { ui, closeModal, closeMenu } from './store/ui.js';
import { toggle, next, prev, seekBy, toggleMute, toggleShuffle, cycleRepeat, setVolume, player, currentTrack } from './store/player.js';
import { settings } from './store/settings.js';
import { isNative } from './lib/native.js';
import { App as NativeApp } from '@capacitor/app';

const route = useRoute();
const router = useRouter();

// Android back button: closes what is open first, then goes back, then leaves the app running.
if (isNative) {
  NativeApp.addListener('backButton', () => {
    if (boards.asked) return answer(false);
    if (ui.modal) return closeModal(null);
    if (ui.menu) return closeMenu();
    if (ui.devices) return (ui.devices = false);
    if (ui.drawer) return (ui.drawer = false);
    if (ui.nowPlaying) return (ui.nowPlaying = false);
    if (document.fullscreenElement) return document.exitFullscreen().catch(() => {});
    if (route.name !== 'home') {
      if (window.history.state?.back) return router.back();
      return router.replace('/');
    }
    NativeApp.minimizeApp();
  });
}
const mainEl = ref(null);
const scrollTop = ref(0);
provide('scrollTop', scrollTop);
provide('mainEl', mainEl);

// Each page starts at the top; Search and the video page remember where they were.
const positions = new Map();
watch(
  () => route.fullPath,
  (to, from) => {
    if (from) positions.set(from, mainEl.value?.scrollTop || 0);
    closeMenu();
    ui.nowPlaying = false;
    Object.assign(ui, { topTitle: '', topColor: null, topPlay: null, topPlaying: false });
    requestAnimationFrame(() => {
      if (!mainEl.value) return;
      mainEl.value.scrollTop = route.meta.keepAlive ? positions.get(to) || 0 : 0;
      scrollTop.value = mainEl.value.scrollTop;
    });
  },
);

function onScroll() {
  scrollTop.value = mainEl.value.scrollTop;
}

const viewKey = () => (route.meta.keepAlive ? route.name : route.path);

// The soft colour behind the glass: the song playing (or the page's own colour).
const ambient = computed(() => ({ '--amb': ui.topColor || currentTrack.value?.color || '#1ed760' }));

// Keyboard shortcuts (like the desktop app)
function onKey(e) {
  if (e.key === 'Escape' && ui.modal) return closeModal(null);
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
  if (e.key === 'Escape') {
    if (ui.menu) closeMenu();
    else if (ui.devices) ui.devices = false;
    else if (ui.drawer) ui.drawer = false;
    else if (ui.nowPlaying) ui.nowPlaying = false;
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!currentTrack.value) return;
  if (route.name === 'video' && ['f', 'k', 'j', 'l'].includes(e.key)) return; // the video player handles these
  const map = {
    ' ': toggle,
    ArrowRight: () => (e.shiftKey ? next() : seekBy(5)),
    ArrowLeft: () => (e.shiftKey ? prev() : seekBy(-5)),
    ArrowUp: () => setVolume(player.volume + 0.05),
    ArrowDown: () => setVolume(player.volume - 0.05),
    m: toggleMute,
    s: toggleShuffle,
    r: cycleRepeat,
  };
  const fn = map[e.key];
  if (fn && !(e.key === ' ' && (tag === 'button' || e.target.getAttribute('role') === 'slider'))) {
    e.preventDefault();
    fn();
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="app" :class="{ 'with-panel': ui.panel && !ui.isMobile && currentTrack, 'has-track': !!currentTrack, 'full-bleed': route.meta.fullBleed, covered: ['dj', 'dj-board'].includes(route.name) }">
    <div class="ambient" :style="ambient" aria-hidden="true"></div>
    <TopBar class="top desktop-only" />
    <AppSidebar class="sidebar desktop-only" />

    <main ref="mainEl" class="main" @scroll.passive="onScroll">
      <PageTop v-if="!['video', 'dj', 'dj-board'].includes(route.name)" />
      <router-view v-slot="{ Component }">
        <keep-alive :max="3" :include="['SearchView', 'VideoView']">
          <component :is="Component" :key="viewKey()" />
        </keep-alive>
      </router-view>
    </main>

    <SidePanel v-if="ui.panel && currentTrack && !ui.isMobile" class="panel" />

    <PlayerBar class="player desktop-only" />
    <MiniPlayer v-if="currentTrack && !['dj', 'dj-board'].includes(route.name) && !(ui.isMobile && route.name === 'video')" class="mobile-only" />
    <MobileNav v-if="!['dj', 'dj-board'].includes(route.name)" class="mobile-only" />

    <Transition name="slide-up">
      <NowPlaying v-if="ui.nowPlaying && currentTrack" />
    </Transition>
    <DeviceCard />
    <BoardAsk />
    <UpdateCard />
    <ContextMenu />
    <ModalHost />
    <ProfileDrawer v-if="ui.isMobile" />
    <ToastHost />
  </div>
</template>

<style>
.app {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  grid-template-rows: var(--topbar-h) minmax(0, 1fr) var(--player-h);
  grid-template-areas:
    'top top'
    'side main'
    'player player';
  column-gap: 8px;
  padding: 0 8px;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: var(--bg);
  isolation: isolate; /* keeps the ambient colour (z-index -1) above the page background */
}
/* The DJ page covers everything: what lies behind it is not drawn (blurred glass is a lot of work, all the time). */
.app.covered > :is(.ambient, .top, .sidebar, .panel, .player) {
  visibility: hidden;
}
.app.with-panel {
  grid-template-columns: 300px minmax(0, 1fr) 360px;
  grid-template-areas:
    'top top top'
    'side main panel'
    'player player player';
}
.top {
  grid-area: top;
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
  background: rgba(18, 18, 20, 0.8);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
}
.panel {
  grid-area: panel;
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

@media (max-width: 1250px) and (min-width: 900px) {
  .app {
    grid-template-columns: 72px minmax(0, 1fr);
  }
  .app.with-panel {
    grid-template-columns: 72px minmax(0, 1fr) 300px;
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
    background: transparent;
    box-shadow: none;
    padding-bottom: calc(var(--nav-h) + var(--safe-b) + 16px);
  }
  .app.has-track .main {
    padding-bottom: calc(var(--nav-h) + var(--mini-h) + var(--safe-b) + 24px);
  }
}
</style>

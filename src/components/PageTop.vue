<script setup>
// The bar at the top of the page. Phones: your picture and the page name on Home / Search /
// Your Library, a back button elsewhere. Scrolling past a page's header shows its name (and a play
// button) in the bar.
import { computed, inject } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from './Icon.vue';
import UserAvatar from './UserAvatar.vue';
import PlayButton from './PlayButton.vue';
import { ui } from '../store/ui.js';
import { unreadCount } from '../store/artists.js';

const route = useRoute();
const router = useRouter();
const scrollTop = inject('scrollTop');

const TAB_TITLES = { home: '', search: 'Search', library: 'Your Library' };
const isTab = computed(() => route.name in TAB_TITLES);
const solid = computed(() => Math.min(1, Math.max(0, (scrollTop.value - 80) / 140)));
const showTitle = computed(() => scrollTop.value > 260);
const tabSolid = computed(() => Math.min(1, Math.max(0, scrollTop.value / 60)));
const title = computed(() => ui.topTitle || route.meta.title || '');
const bg = computed(() => ui.topColor || '#121212');

function back() {
  if (window.history.state?.back) router.back();
  else router.push('/');
}
const greeting = computed(() => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
});
</script>

<template>
  <header class="ptop" :class="{ tab: isTab, overlay: !isTab }" :style="{ '--solid': isTab ? 1 : solid, '--tab-solid': tabSolid, '--bar-bg': bg }">
    <div class="bar-bg"></div>

    <!-- phones: Home / Search / Your Library -->
    <template v-if="isTab">
      <button class="mobile-only me" aria-label="Your menu" @click="ui.drawer = true"><UserAvatar :size="32" /></button>
      <h1 class="mobile-only tab-title">{{ route.name === 'home' ? greeting : TAB_TITLES[route.name] }}</h1>
      <router-link v-if="route.name === 'home'" to="/whats-new" class="mobile-only icon-btn right bell" :aria-label="unreadCount ? `What's New: ${unreadCount} new` : `What's New`">
        <Icon name="bell" :size="22" />
        <span v-if="unreadCount" class="badge">{{ unreadCount > 9 ? '9+' : unreadCount }}</span>
      </router-link>
      <router-link v-if="route.name === 'home'" to="/settings" class="mobile-only icon-btn right" aria-label="Settings"><Icon name="settings" :size="22" /></router-link>
    </template>

    <!-- other pages -->
    <template v-else>
      <button class="icon-btn solid back mobile-only" aria-label="Go back" @click="back"><Icon name="chevron-left" :size="22" /></button>
      <Transition name="fade">
        <div v-if="showTitle && title" class="scrolled">
          <PlayButton v-if="ui.topPlay" class="desktop-only" :playing="ui.topPlaying" :size="48" @click="ui.topPlay()" />
          <span class="bar-title ellipsis">{{ title }}</span>
        </div>
      </Transition>
    </template>
  </header>
</template>

<style scoped>
.ptop {
  position: sticky;
  top: 0;
  z-index: 20;
  height: 64px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 24px;
}
.ptop.overlay {
  margin-bottom: -64px;
  pointer-events: none;
}
.ptop.overlay > * {
  pointer-events: auto;
}
.ptop.tab {
  display: none;
}
.bar-bg {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--bar-bg) 45%, rgba(0, 0, 0, 0.55));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  opacity: var(--solid);
  pointer-events: none;
  transition: background 0.3s;
}
.ptop > *:not(.bar-bg) {
  position: relative;
}
.scrolled {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}
.bar-title {
  font-size: 24px;
  font-weight: 700;
  min-width: 0;
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 899px) {
  .ptop {
    height: calc(56px + var(--safe-t));
    padding: var(--safe-t) 16px 0;
  }
  .ptop.overlay {
    margin-bottom: calc(-56px - var(--safe-t));
  }
  .ptop.tab {
    display: flex;
  }
  /* Home / Search / Your Library: clear at the top, frosted once the page scrolls under it */
  .ptop.tab .bar-bg {
    background: rgba(8, 8, 10, 0.55);
    opacity: var(--tab-solid);
  }
  .tab-title {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.01em;
    flex: 1;
  }
  .right {
    color: #fff;
  }
  .bell {
    position: relative;
  }
  .badge {
    position: absolute;
    top: 2px;
    right: 0;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 8px;
    background: var(--accent);
    color: #000;
    font-size: 10px;
    font-weight: 800;
    display: grid;
    place-items: center;
  }
  .back {
    width: 32px;
    height: 32px;
  }
  .bar-title {
    font-size: 16px;
  }
}
</style>

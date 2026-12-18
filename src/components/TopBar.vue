<script setup>
import { computed, inject } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from './Icon.vue';
import { ui } from '../store/ui.js';
import { server } from '../store/youtube.js';

const route = useRoute();
const router = useRouter();
const scrollTop = inject('scrollTop');

const solid = computed(() => Math.min(1, scrollTop.value / 180));
const showTitle = computed(() => scrollTop.value > 220);
const title = computed(() => ui.topTitle || route.meta.title || '');
const isTab = computed(() => route.meta.tab);
const bg = computed(() => ui.topColor || '#121212');

function back() {
  if (window.history.state && window.history.state.back) router.back();
  else router.push('/');
}
</script>

<template>
  <header class="topbar" :style="{ '--solid': solid, '--bar-bg': bg }">
    <div class="bar-bg"></div>
    <div class="nav-btns">
      <button class="icon-btn solid desktop-only" aria-label="Go back" @click="back"><Icon name="chevron-left" :size="22" /></button>
      <button class="icon-btn solid desktop-only" aria-label="Go forward" @click="router.forward()"><Icon name="chevron-right" :size="22" /></button>
      <button v-if="!isTab" class="icon-btn solid mobile-only" aria-label="Go back" @click="back"><Icon name="chevron-left" :size="22" /></button>
      <router-link v-else-if="route.path === '/'" to="/" class="mobile-only m-brand"><img src="/icon.svg" alt="" /> Mantify</router-link>
    </div>
    <transition name="fade">
      <div v-if="showTitle && title" class="bar-title ellipsis">{{ title }}</div>
    </transition>
    <div class="right">
      <span v-if="server.checked && !server.ok" class="offline" title="The Mantify server is not reachable">Server offline</span>
      <router-link v-if="route.path !== '/convert'" to="/youtube" class="btn btn-white get desktop-only">
        <Icon name="download" :size="16" /> Get music
      </router-link>
      <router-link to="/settings" class="icon-btn solid" aria-label="Settings"><Icon name="settings" :size="18" /></router-link>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  height: var(--topbar-h);
  padding: 0 24px;
  padding-top: var(--safe-t);
  display: flex;
  align-items: center;
  gap: 12px;
}
.bar-bg {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--bar-bg) 55%, #000);
  opacity: var(--solid);
  pointer-events: none;
}
.nav-btns,
.right,
.bar-title {
  position: relative;
}
.nav-btns {
  display: flex;
  gap: 8px;
}
.nav-btns .icon-btn {
  width: 34px;
  height: 34px;
}
.bar-title {
  font-size: 22px;
  font-weight: 800;
  min-width: 0;
}
.right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}
.get {
  height: 34px;
  padding: 0 16px;
}
.offline {
  font-size: 12px;
  font-weight: 700;
  color: #ff8a96;
  background: rgba(255, 92, 108, 0.15);
  padding: 6px 10px;
  border-radius: 999px;
}
.m-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 800;
  font-size: 20px;
}
.m-brand img {
  width: 28px;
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
  .topbar {
    padding: var(--safe-t) 16px 0;
    height: calc(var(--topbar-h) + var(--safe-t));
  }
  .bar-title {
    font-size: 17px;
  }
}
</style>

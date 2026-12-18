<script setup>
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import { activeDownloads } from '../store/downloads.js';

const route = useRoute();
const tabs = [
  { to: '/', label: 'Home', icon: 'home', on: (p) => p === '/' },
  { to: '/youtube', label: 'YouTube', icon: 'video', on: (p) => p.startsWith('/youtube') },
  { to: '/convert', label: 'Download', icon: 'download-circle', on: (p) => p === '/convert' },
  { to: '/library', label: 'Library', icon: 'library', on: (p) => p === '/library' || p === '/liked' || p.startsWith('/playlist') },
];
</script>

<template>
  <nav class="mnav">
    <router-link v-for="t in tabs" :key="t.to" :to="t.to" class="tab" :class="{ on: t.on(route.path) }">
      <span class="ic">
        <Icon :name="t.icon" :size="24" />
        <span v-if="t.to === '/convert' && activeDownloads" class="dot">{{ activeDownloads }}</span>
      </span>
      <span>{{ t.label }}</span>
    </router-link>
  </nav>
</template>

<style scoped>
.mnav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 25;
  height: calc(var(--nav-h) + var(--safe-b));
  padding-bottom: var(--safe-b);
  display: flex;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.7), #000 40%);
}
.tab {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
}
.tab.on {
  color: #fff;
}
.ic {
  position: relative;
}
.dot {
  position: absolute;
  top: -4px;
  right: -10px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--accent-grad);
  color: #000;
  font-size: 10px;
  font-weight: 800;
  display: grid;
  place-items: center;
}
</style>

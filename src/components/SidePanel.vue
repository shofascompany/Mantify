<script setup>
import Icon from './Icon.vue';
import QueuePanel from './QueuePanel.vue';
import SoundPanel from './SoundPanel.vue';
import { ui } from '../store/ui.js';
</script>

<template>
  <div class="panel-wrap" :class="{ floating: ui.isMobile || ui.nowPlaying }">
    <div v-if="ui.isMobile || ui.nowPlaying" class="backdrop" @click="ui.panel = null"></div>
    <aside class="panel">
      <header class="panel-head">
        <h2>{{ ui.panel === 'queue' ? 'Queue' : 'Sound' }}</h2>
        <button class="icon-btn" aria-label="Close" @click="ui.panel = null"><Icon name="close" :size="20" /></button>
      </header>
      <div class="panel-body">
        <QueuePanel v-if="ui.panel === 'queue'" />
        <SoundPanel v-else />
      </div>
    </aside>
  </div>
</template>

<style scoped>
.panel-wrap {
  grid-area: panel;
  min-height: 0;
  display: flex;
}
.panel {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--panel);
  border-radius: var(--radius);
  overflow: hidden;
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 12px 8px 20px;
}
.panel-head h2 {
  font-size: 18px;
  font-weight: 800;
}
.panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 0 12px 20px;
}

/* On phones, and over the full-screen player, the panel is a sheet / drawer. */
.panel-wrap.floating {
  position: fixed;
  inset: 0;
  z-index: 70;
}
.backdrop {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  animation: fade 0.2s;
}
.floating .panel {
  position: absolute;
  top: 8px;
  right: 8px;
  bottom: 8px;
  width: 380px;
  background: #121212;
  box-shadow: 0 0 40px rgba(0, 0, 0, 0.7);
  animation: in-right 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
}
@media (max-width: 899px) {
  .floating .panel {
    top: auto;
    left: 0;
    right: 0;
    bottom: 0;
    width: auto;
    max-height: 85dvh;
    border-radius: 16px 16px 0 0;
    padding-bottom: var(--safe-b);
    animation: in-up 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
}
@keyframes fade {
  from {
    opacity: 0;
  }
}
@keyframes in-right {
  from {
    transform: translateX(40px);
    opacity: 0;
  }
}
@keyframes in-up {
  from {
    transform: translateY(100%);
  }
}
</style>

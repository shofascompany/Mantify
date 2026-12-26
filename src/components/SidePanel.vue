<script setup>
// The panel on the right (desktop): Now playing, Queue, or Sound (equalizer, speed, sleep timer).
// On phones the full-screen player opens Queue and Sound as a sheet (floating).
import { computed } from 'vue';
import Icon from './Icon.vue';
import QueuePanel from './QueuePanel.vue';
import SoundPanel from './SoundPanel.vue';
import NowPlayingPanel from './NowPlayingPanel.vue';
import LyricsPanel from './LyricsPanel.vue';
import { ui } from '../store/ui.js';
import { player, currentTrack, seek } from '../store/player.js';

const props = defineProps({
  view: { type: String, default: null }, // defaults to ui.panel
  floating: { type: Boolean, default: false },
});
const emit = defineEmits(['close']);

const which = computed(() => props.view || ui.panel);
const title = computed(() => {
  if (which.value === 'queue') return 'Queue';
  if (which.value === 'sound') return 'Sound';
  if (which.value === 'lyrics') return 'Lyrics';
  return player.context?.name || 'Now playing';
});
function close() {
  if (props.floating) emit('close');
  else ui.panel = null;
}
</script>

<template>
  <div class="panel-wrap" :class="{ floating }">
    <div v-if="floating" class="backdrop" @click="close"></div>
    <aside class="panel" :class="`is-${which}`">
      <header class="panel-head">
        <h2 class="ellipsis">{{ title }}</h2>
        <button class="icon-btn" aria-label="Close" title="Close" @click="close"><Icon name="close" :size="18" /></button>
      </header>
      <div class="panel-body">
        <QueuePanel v-if="which === 'queue'" />
        <SoundPanel v-else-if="which === 'sound'" />
        <LyricsPanel v-else-if="which === 'lyrics'" :track="currentTrack" :time="player.currentTime" :big="floating" @seek="seek" />
        <NowPlayingPanel v-else />
      </div>
    </aside>
  </div>
</template>

<style scoped>
.panel-wrap {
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
  gap: 8px;
  padding: 16px 12px 8px 16px;
  min-height: 56px;
}
.panel-head h2 {
  font-size: 16px;
  font-weight: 700;
  min-width: 0;
}
.panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 4px 16px 20px;
}

.is-lyrics .panel-body {
  overflow: hidden;
  padding-bottom: 0;
}
/* Over the full-screen player (phones and desktop) the panel is a sheet / drawer. */
.panel-wrap.floating {
  position: fixed;
  inset: 0;
  z-index: 85;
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
  width: 400px;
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
    max-height: 88dvh;
    border-radius: 12px 12px 0 0;
    padding-bottom: var(--safe-b);
    animation: in-up 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .floating .panel.is-lyrics {
    height: 88dvh;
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

<script setup>
import { computed } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import { player, currentTrack, toggle } from '../store/player.js';
import { ui } from '../store/ui.js';
import { likeTrack } from '../store/actions.js';

const pct = computed(() => (player.duration ? (player.currentTime / player.duration) * 100 : 0));
const bg = computed(() => currentTrack.value?.color || '#2a2a2a');
</script>

<template>
  <div v-if="currentTrack" class="mini" :style="{ '--c': bg }" @click="ui.nowPlaying = true">
    <CoverArt :track="currentTrack" class="m-cover" />
    <div class="m-meta">
      <div class="m-title ellipsis">{{ currentTrack.title }}</div>
      <div class="m-artist ellipsis">{{ currentTrack.artist }}</div>
    </div>
    <button class="icon-btn" :class="{ liked: currentTrack.liked }" aria-label="Like" @click.stop="likeTrack(currentTrack)">
      <Icon :name="currentTrack.liked ? 'heart-fill' : 'heart'" :size="22" />
    </button>
    <button class="icon-btn m-play" :aria-label="player.playing ? 'Pause' : 'Play'" @click.stop="toggle">
      <Icon :name="player.playing ? 'pause' : 'play'" :size="24" />
    </button>
    <div class="m-progress"><div :style="{ width: `${pct}%` }"></div></div>
  </div>
</template>

<style scoped>
.mini {
  position: fixed;
  left: 8px;
  right: 8px;
  bottom: calc(var(--nav-h) + var(--safe-b) + 4px);
  height: var(--mini-h);
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 6px 0 8px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--c) 70%, #000);
  overflow: hidden;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
}
.m-cover {
  width: 44px;
  border-radius: 4px;
}
.m-meta {
  flex: 1;
  min-width: 0;
}
.m-title {
  font-weight: 700;
  font-size: 14px;
}
.m-artist {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.75);
  margin-top: 1px;
}
.icon-btn {
  width: 42px;
  height: 42px;
  color: #fff;
}
.icon-btn.liked {
  color: var(--accent);
}
.m-progress {
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 2px;
  height: 2px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.25);
  overflow: hidden;
}
.m-progress div {
  height: 100%;
  background: #fff;
}
</style>

<script setup>
// Phones: the small player above the bottom bar. Tap to open the full player, swipe to change song.
import { computed } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import PlayButton from './PlayButton.vue';
import { player, currentTrack, toggle, next, prev } from '../store/player.js';
import { downloadStatus } from '../store/downloads.js';
import { ui } from '../store/ui.js';
import { activeElsewhere } from '../store/devices.js';
import { likeTrack } from '../store/actions.js';

const t = computed(() => currentTrack.value);
const pct = computed(() => {
  const d = player.duration || t.value?.duration || 0;
  return d ? Math.min(100, (player.currentTime / d) * 100) : 0;
});
const bg = computed(() => t.value?.color || '#3a3a3a');
const dl = computed(() => (t.value ? downloadStatus(t.value.id) : null));

let startX = 0;
let startY = 0;
let swiped = false;
function touchStart(e) {
  startX = e.touches[0].clientX;
  startY = e.touches[0].clientY;
  swiped = false;
}
function touchEnd(e) {
  const dx = e.changedTouches[0].clientX - startX;
  const dy = e.changedTouches[0].clientY - startY;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    swiped = true;
    dx < 0 ? next() : prev();
  } else if (dy < -40 && Math.abs(dy) > Math.abs(dx)) {
    swiped = true;
    ui.nowPlaying = true;
  }
}
function open() {
  if (!swiped) ui.nowPlaying = true;
}
</script>

<template>
  <div v-if="t" class="mini" :style="{ '--bg': bg }" role="button" tabindex="0" aria-label="Open player" @click="open" @touchstart.passive="touchStart" @touchend="touchEnd">
    <CoverArt :track="t" class="m-cover" />
    <div class="m-text">
      <div class="m-title ellipsis">{{ t.title }}</div>
      <div v-if="activeElsewhere" class="m-artist m-there"><Icon name="devices" :size="13" /><span class="ellipsis">{{ activeElsewhere.name }}</span></div>
      <div v-else class="m-artist ellipsis">
        <Icon v-if="dl?.state === 'done'" name="download-done" :size="11" class="accent-text dl" />
        <span v-else-if="dl?.state === 'working'" class="dl dl-pct">{{ Math.round(dl.pct * 100) }}%</span>
        {{ player.video ? 'Video · ' : '' }}{{ t.artist }}
      </div>
    </div>
    <button class="icon-btn m-btn" :class="{ liked: t.liked }" :aria-label="t.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'" @click.stop="likeTrack(t)">
      <Icon :name="t.liked ? 'check-circle-fill' : 'plus-circle'" :size="24" />
    </button>
    <PlayButton class="m-play" variant="white" :size="34" :playing="player.playing" :loading="player.loading || player.waiting" @click.stop="toggle" />
    <div class="m-progress"><div class="m-fill" :style="{ width: `${pct}%` }"></div></div>
  </div>
</template>

<style scoped>
.mini {
  position: fixed;
  left: 8px;
  right: 8px;
  bottom: calc(var(--nav-h) + var(--safe-b) + 4px);
  z-index: 40;
  height: var(--mini-h);
  border-radius: 12px;
  /* frosted glass tinted with the song's colour */
  background: linear-gradient(100deg, color-mix(in srgb, var(--bg) 62%, rgba(20, 20, 24, 0.6)), color-mix(in srgb, var(--bg) 30%, rgba(20, 20, 24, 0.7)));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 10px 30px rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 4px 0 8px;
  overflow: hidden;
  transition: background 0.4s;
  outline: none;
}
.m-cover {
  width: 40px;
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
}
.m-text {
  flex: 1;
  min-width: 0;
}
.m-title {
  font-size: 14px;
  font-weight: 600;
}
.m-artist {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
  margin-top: 1px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.m-there {
  color: var(--accent);
  font-weight: 600;
}
.m-there .icon {
  flex: none;
}
.dl {
  flex: none;
}
.dl-pct {
  color: var(--accent);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.m-btn {
  width: 40px;
  height: 40px;
  color: #fff;
}
.m-btn.liked {
  color: var(--accent);
}
.m-play {
  margin: 0 6px 0 2px;
}
.m-progress {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 1px;
  height: 2px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.25);
  overflow: hidden;
}
.m-fill {
  height: 100%;
  background: #fff;
}
</style>

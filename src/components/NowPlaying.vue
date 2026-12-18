<script setup>
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import RangeSlider from './RangeSlider.vue';
import { player, currentTrack, upNext, toggle, next, prev, seek, toggleShuffle, cycleRepeat } from '../store/player.js';
import { ui, togglePanel } from '../store/ui.js';
import { likeTrack, openTrackMenu, saveTrackToDevice } from '../store/actions.js';
import { formatTime } from '../lib/format.js';

const router = useRouter();
const scrubTime = ref(null);
const shownTime = computed(() => scrubTime.value ?? player.currentTime);
const remaining = computed(() => Math.max(0, (player.duration || 0) - shownTime.value));
const color = computed(() => currentTrack.value?.color || '#3b2a5c');
const sleeping = computed(() => player.sleepAt || player.sleepEndOfTrack);

const contextLabel = computed(() => {
  const c = player.context;
  if (!c) return { kind: 'Now playing', name: 'Mantify' };
  const kind = { playlist: 'Playing from playlist', liked: 'Playing from', library: 'Playing from', youtube: 'Playing from' }[c.type] || 'Playing from';
  return { kind, name: c.name };
});

watch(currentTrack, (t) => {
  if (!t) ui.nowPlaying = false;
});

function commitSeek(v) {
  scrubTime.value = null;
  seek(v);
}

function openContext() {
  const c = player.context;
  if (!c) return;
  ui.nowPlaying = false;
  if (c.type === 'playlist') router.push(`/playlist/${c.id}`);
  else if (c.type === 'liked') router.push('/liked');
  else router.push('/library');
}

// Swipe down to close on phones
let startY = null;
const dragY = ref(0);
function touchStart(e) {
  startY = e.touches[0].clientY;
}
function touchMove(e) {
  if (startY == null) return;
  dragY.value = Math.max(0, e.touches[0].clientY - startY);
}
function touchEnd() {
  if (dragY.value > 120) ui.nowPlaying = false;
  dragY.value = 0;
  startY = null;
}
</script>

<template>
  <div v-if="currentTrack" class="np" :style="{ '--c': color, transform: dragY ? `translateY(${dragY}px)` : '' }">
    <div class="np-inner">
      <header class="np-head" @touchstart.passive="touchStart" @touchmove.passive="touchMove" @touchend="touchEnd">
        <button class="icon-btn" aria-label="Close" @click="ui.nowPlaying = false"><Icon name="chevron-down" :size="26" /></button>
        <button class="ctx" @click="openContext">
          <span class="ctx-kind">{{ contextLabel.kind }}</span>
          <span class="ctx-name ellipsis">{{ contextLabel.name }}</span>
        </button>
        <button class="icon-btn" aria-label="More" @click="openTrackMenu($event, currentTrack)"><Icon name="more" :size="22" /></button>
      </header>

      <div class="np-body">
        <div class="art-wrap" @touchstart.passive="touchStart" @touchmove.passive="touchMove" @touchend="touchEnd">
          <CoverArt :track="currentTrack" class="art" :class="{ paused: !player.playing }" />
        </div>

        <div class="np-info">
          <div class="np-meta">
            <h2 class="np-title ellipsis">{{ currentTrack.title }}</h2>
            <p class="np-artist ellipsis">{{ currentTrack.artist }}</p>
          </div>
          <button class="icon-btn big" :class="{ liked: currentTrack.liked }" aria-label="Like" @click="likeTrack(currentTrack)">
            <Icon :name="currentTrack.liked ? 'heart-fill' : 'heart'" :size="26" />
          </button>
        </div>

        <div class="np-progress">
          <RangeSlider
            :model-value="player.currentTime"
            :max="player.duration || 1"
            label="Seek"
            @scrub="scrubTime = $event"
            @commit="commitSeek"
          />
          <div class="times">
            <span>{{ formatTime(shownTime) }}</span>
            <span>-{{ formatTime(remaining) }}</span>
          </div>
        </div>

        <div class="np-controls">
          <button class="icon-btn" :class="{ active: player.shuffle }" aria-label="Shuffle" @click="toggleShuffle"><Icon name="shuffle" :size="24" /></button>
          <button class="icon-btn big" aria-label="Previous" @click="prev"><Icon name="prev" :size="34" /></button>
          <button class="np-play" :aria-label="player.playing ? 'Pause' : 'Play'" @click="toggle">
            <Icon :name="player.playing ? 'pause' : 'play'" :size="32" />
          </button>
          <button class="icon-btn big" aria-label="Next" @click="next"><Icon name="next" :size="34" /></button>
          <button class="icon-btn repeat" :class="{ active: player.repeat !== 'off' }" aria-label="Repeat" @click="cycleRepeat">
            <Icon name="repeat" :size="24" />
            <span v-if="player.repeat === 'one'" class="one">1</span>
          </button>
        </div>

        <div class="np-tools">
          <button class="tool" :class="{ on: ui.panel === 'sound' }" @click="togglePanel('sound')">
            <Icon :name="sleeping ? 'moon' : 'sliders'" :size="20" />
            <span>{{ sleeping ? 'Sleep on' : 'Sound' }}</span>
          </button>
          <button class="tool" @click="saveTrackToDevice(currentTrack)">
            <Icon name="download" :size="20" />
            <span>Save</span>
          </button>
          <button class="tool" :class="{ on: ui.panel === 'queue' }" @click="togglePanel('queue')">
            <Icon name="queue" :size="20" />
            <span>Queue</span>
          </button>
        </div>

        <div v-if="upNext.length" class="next-card" @click="togglePanel('queue')">
          <span class="next-label">Next up</span>
          <CoverArt :track="upNext[0]" class="next-cover" />
          <div class="next-meta">
            <div class="ellipsis">{{ upNext[0].title }}</div>
            <div class="ellipsis muted">{{ upNext[0].artist }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.np {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: linear-gradient(180deg, color-mix(in srgb, var(--c) 85%, #000) 0%, color-mix(in srgb, var(--c) 30%, #000) 55%, #000 100%);
  overflow-y: auto;
  transition: background 0.6s;
}
.np-inner {
  max-width: 520px;
  margin: 0 auto;
  min-height: 100%;
  display: flex;
  flex-direction: column;
  padding: calc(var(--safe-t) + 8px) 24px calc(var(--safe-b) + 24px);
}
.np-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 56px;
}
.np-head .icon-btn {
  color: #fff;
}
.ctx {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.25;
}
.ctx-kind {
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.75);
}
.ctx-name {
  font-weight: 700;
  font-size: 14px;
  max-width: 100%;
}
.np-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 22px;
}
.art-wrap {
  display: flex;
  justify-content: center;
  padding: 12px 0;
}
.art {
  width: min(100%, 440px, 52vh);
  border-radius: 10px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
  transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.art.paused {
  transform: scale(0.92);
}
.np-info {
  display: flex;
  align-items: center;
  gap: 12px;
}
.np-meta {
  flex: 1;
  min-width: 0;
}
.np-title {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.01em;
}
.np-artist {
  color: rgba(255, 255, 255, 0.75);
  font-size: 16px;
  margin-top: 4px;
}
.icon-btn {
  color: rgba(255, 255, 255, 0.85);
}
.icon-btn.big {
  width: 52px;
  height: 52px;
}
.icon-btn.liked {
  color: var(--accent);
}
.icon-btn.active {
  color: var(--accent);
}
.times {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.7);
  margin-top: 6px;
  font-variant-numeric: tabular-nums;
}
.np-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.np-play {
  width: 72px;
  height: 72px;
  border-radius: 50%;
  background: #fff;
  color: #000;
  display: grid;
  place-items: center;
  transition: transform 0.1s;
}
.np-play:active {
  transform: scale(0.94);
}
.repeat {
  position: relative;
}
.one {
  position: absolute;
  top: 2px;
  right: 0;
  font-size: 10px;
  font-weight: 800;
  color: #000;
  background: var(--accent);
  border-radius: 50%;
  width: 14px;
  height: 14px;
  display: grid;
  place-items: center;
}
.np-tools {
  display: flex;
  justify-content: space-around;
}
.tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.8);
  padding: 6px 14px;
  border-radius: 10px;
}
.tool.on {
  color: var(--accent);
}
.next-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.35);
  cursor: pointer;
}
.next-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
  writing-mode: vertical-rl;
  transform: rotate(180deg);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.next-cover {
  width: 44px;
}
.next-meta {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
}
.next-meta .muted {
  font-weight: 400;
  font-size: 13px;
  margin-top: 2px;
}
</style>

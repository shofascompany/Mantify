<script setup>
import { ref, computed } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import RangeSlider from './RangeSlider.vue';
import {
  player,
  currentTrack,
  toggle,
  next,
  prev,
  seek,
  setVolume,
  toggleMute,
  toggleShuffle,
  cycleRepeat,
} from '../store/player.js';
import { ui, togglePanel } from '../store/ui.js';
import { likeTrack, openTrackMenu } from '../store/actions.js';
import { formatTime } from '../lib/format.js';

const scrubTime = ref(null);
const shownTime = computed(() => scrubTime.value ?? player.currentTime);
const volIcon = computed(() => (player.muted || player.volume === 0 ? 'volume-mute' : player.volume < 0.5 ? 'volume-low' : 'volume'));
const sleeping = computed(() => player.sleepAt || player.sleepEndOfTrack);

function commitSeek(v) {
  scrubTime.value = null;
  seek(v);
}
</script>

<template>
  <footer class="pbar">
    <div class="now">
      <template v-if="currentTrack">
        <button class="cover-btn" title="Open Now Playing" @click="ui.nowPlaying = true">
          <CoverArt :track="currentTrack" />
        </button>
        <div class="meta">
          <div class="title ellipsis">{{ currentTrack.title }}</div>
          <div class="artist ellipsis">{{ currentTrack.artist }}</div>
        </div>
        <button class="icon-btn" :class="{ liked: currentTrack.liked }" :aria-label="currentTrack.liked ? 'Unlike' : 'Like'" @click="likeTrack(currentTrack)">
          <Icon :name="currentTrack.liked ? 'heart-fill' : 'heart'" :size="18" />
        </button>
      </template>
      <div v-else class="idle muted">Pick a song to start listening</div>
    </div>

    <div class="center">
      <div class="controls">
        <button class="icon-btn" :class="{ active: player.shuffle }" title="Shuffle (S)" @click="toggleShuffle"><Icon name="shuffle" :size="18" /></button>
        <button class="icon-btn" title="Previous (Shift+←)" :disabled="!currentTrack" @click="prev"><Icon name="prev" :size="20" /></button>
        <button class="main-btn" :disabled="!currentTrack" :aria-label="player.playing ? 'Pause' : 'Play'" @click="toggle">
          <Icon :name="player.playing ? 'pause' : 'play'" :size="18" />
        </button>
        <button class="icon-btn" title="Next (Shift+→)" :disabled="!currentTrack" @click="next"><Icon name="next" :size="20" /></button>
        <button class="icon-btn repeat" :class="{ active: player.repeat !== 'off' }" :title="`Repeat: ${player.repeat}`" @click="cycleRepeat">
          <Icon name="repeat" :size="18" />
          <span v-if="player.repeat === 'one'" class="one">1</span>
        </button>
      </div>
      <div class="progress">
        <span class="time">{{ formatTime(shownTime) }}</span>
        <RangeSlider
          :model-value="player.currentTime"
          :max="player.duration || 1"
          :disabled="!currentTrack"
          label="Seek"
          @scrub="scrubTime = $event"
          @commit="commitSeek"
        />
        <span class="time">{{ formatTime(player.duration) }}</span>
      </div>
    </div>

    <div class="extras">
      <button v-if="currentTrack" class="icon-btn" title="More" @click="openTrackMenu($event, currentTrack)"><Icon name="more" :size="18" /></button>
      <button class="icon-btn" :class="{ active: ui.panel === 'sound' }" title="Equalizer, speed & sleep timer" @click="togglePanel('sound')">
        <Icon :name="sleeping ? 'moon' : 'sliders'" :size="18" />
      </button>
      <button class="icon-btn" :class="{ active: ui.panel === 'queue' }" title="Queue" @click="togglePanel('queue')"><Icon name="queue" :size="18" /></button>
      <button class="icon-btn" :title="player.muted ? 'Unmute (M)' : 'Mute (M)'" @click="toggleMute"><Icon :name="volIcon" :size="18" /></button>
      <div class="vol">
        <RangeSlider :model-value="player.muted ? 0 : player.volume" live label="Volume" @update:model-value="setVolume" />
      </div>
      <button class="icon-btn" title="Full screen player" :disabled="!currentTrack" @click="ui.nowPlaying = true"><Icon name="maximize" :size="17" /></button>
    </div>
  </footer>
</template>

<style scoped>
.pbar {
  display: grid;
  grid-template-columns: minmax(180px, 30%) minmax(0, 40%) minmax(180px, 30%);
  align-items: center;
  padding: 0 8px;
  height: var(--player-h);
}
.now {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.cover-btn {
  width: 56px;
  flex: none;
  border-radius: 6px;
  overflow: hidden;
}
.meta {
  min-width: 0;
}
.title {
  font-weight: 600;
  font-size: 14px;
}
.artist {
  color: var(--muted);
  font-size: 12.5px;
  margin-top: 3px;
}
.idle {
  font-size: 14px;
  padding-left: 8px;
}
.center {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  max-width: 720px;
  width: 100%;
  justify-self: center;
}
.controls {
  display: flex;
  align-items: center;
  gap: 14px;
}
.main-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #fff;
  color: #000;
  display: grid;
  place-items: center;
  transition: transform 0.1s;
}
.main-btn:hover:not(:disabled) {
  transform: scale(1.06);
}
.repeat {
  position: relative;
}
.one {
  position: absolute;
  top: 5px;
  right: 4px;
  font-size: 9px;
  font-weight: 800;
  background: var(--panel);
  border-radius: 50%;
  width: 12px;
  height: 12px;
  display: grid;
  place-items: center;
}
.progress {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.time {
  font-size: 12px;
  color: var(--muted);
  min-width: 40px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.extras {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
}
.vol {
  width: 100px;
  margin-right: 6px;
}
@media (max-width: 1100px) {
  .vol {
    width: 70px;
  }
}
</style>

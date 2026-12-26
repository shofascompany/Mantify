<script setup>
// The player at the bottom (desktop): the song, the controls and progress, and the extras on the
// right (Now playing view, video, queue, sound, volume, full screen).
import { ref, computed } from 'vue';
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import RangeSlider from './RangeSlider.vue';
import PlayButton from './PlayButton.vue';
import AudioOutput from './AudioOutput.vue';
import DevicePicker from './DevicePicker.vue';
import { player, currentTrack, toggle, next, prev, seek, setVolume, toggleMute, toggleShuffle, cycleRepeat, hasVideo, setVideoMode } from '../store/player.js';
import { activeElsewhere } from '../store/devices.js';
import { downloadStatus } from '../store/downloads.js';
import { ui, togglePanel } from '../store/ui.js';
import { likeTrack, openTrackMenu, openVideo } from '../store/actions.js';
import { formatTime } from '../lib/format.js';

const route = useRoute();
const scrubTime = ref(null);
const shownTime = computed(() => scrubTime.value ?? player.currentTime);
const duration = computed(() => player.duration || currentTrack.value?.duration || 0);
const volIcon = computed(() => (player.muted || player.volume === 0 ? 'volume-mute' : player.volume < 0.5 ? 'volume-low' : 'volume'));
const sleeping = computed(() => player.sleepAt || player.sleepEndOfTrack);
const dl = computed(() => (currentTrack.value ? downloadStatus(currentTrack.value.id) : null));
const onVideoPage = computed(() => route.name === 'video');

function commitSeek(v) {
  scrubTime.value = null;
  seek(v);
}
function videoButton() {
  const t = currentTrack.value;
  if (!t) return;
  if (onVideoPage.value) return setVideoMode(!player.video);
  openVideo(t);
}
function coverClick() {
  if (player.video && hasVideo(currentTrack.value)) openVideo(currentTrack.value);
  else togglePanel('nowplaying');
}
</script>

<template>
  <footer class="pbar">
    <div class="now">
      <template v-if="currentTrack">
        <button class="cover-btn" :title="ui.panel === 'nowplaying' ? 'Hide Now playing view' : 'Show Now playing view'" @click="coverClick">
          <CoverArt :track="currentTrack" />
          <span class="cover-arrow"><Icon :name="ui.panel === 'nowplaying' ? 'chevron-down' : 'arrow-up'" :size="14" /></span>
        </button>
        <div class="meta">
          <div class="title ellipsis" :title="currentTrack.title">{{ currentTrack.title }}</div>
          <div class="artist ellipsis">
            <Icon v-if="dl?.state === 'done'" name="download-done" :size="12" class="accent-text dl" />
            <span v-else-if="dl?.state === 'working'" class="dl dl-pct">{{ Math.round(dl.pct * 100) }}%</span>
            <span v-else-if="dl?.state === 'queued'" class="mini-spin dl"></span>
            <span v-if="currentTrack.explicit" class="explicit">E</span>{{ currentTrack.artist }}
          </div>
        </div>
        <button class="icon-btn" :class="{ liked: currentTrack.liked }" :title="currentTrack.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'" @click="likeTrack(currentTrack)">
          <Icon :name="currentTrack.liked ? 'check-circle-fill' : 'plus-circle'" :size="16" />
        </button>
      </template>
    </div>

    <div class="center">
      <div class="controls">
        <button
          class="icon-btn"
          :class="{ active: player.shuffle }"
          :title="player.smart ? 'Disable Smart Shuffle' : player.shuffle ? 'Enable Smart Shuffle' : 'Enable shuffle'"
          :disabled="!currentTrack"
          @click="toggleShuffle"
        >
          <Icon :name="player.smart ? 'shuffle-smart' : 'shuffle'" :size="16" />
        </button>
        <button class="icon-btn" title="Previous" :disabled="!currentTrack" @click="prev"><Icon name="prev" :size="16" /></button>
        <PlayButton
          class="main-btn"
          variant="white"
          :size="34"
          :playing="player.playing"
          :loading="player.loading || player.waiting"
          :disabled="!currentTrack"
          :title="player.playing ? 'Pause' : 'Play'"
          @click="toggle"
        />
        <button class="icon-btn" title="Next" :disabled="!currentTrack" @click="next"><Icon name="next" :size="16" /></button>
        <button
          class="icon-btn repeat"
          :class="{ active: player.repeat !== 'off' }"
          :title="player.repeat === 'off' ? 'Enable repeat' : player.repeat === 'all' ? 'Enable repeat one' : 'Disable repeat'"
          :disabled="!currentTrack"
          @click="cycleRepeat"
        >
          <Icon name="repeat" :size="16" />
          <span v-if="player.repeat === 'one'" class="one">1</span>
        </button>
      </div>
      <div class="progress">
        <span class="time left">{{ formatTime(shownTime) }}</span>
        <RangeSlider :model-value="player.currentTime" :max="duration || 1" :disabled="!currentTrack" label="Change progress" @scrub="scrubTime = $event" @commit="commitSeek" />
        <span class="time">{{ formatTime(duration) }}</span>
      </div>
    </div>

    <div class="extras">
      <button class="icon-btn" :class="{ active: currentTrack && ui.panel === 'nowplaying' }" title="Now playing view" :disabled="!currentTrack" @click="togglePanel('nowplaying')">
        <Icon name="now-playing" :size="16" />
      </button>
      <button
        v-if="currentTrack && hasVideo(currentTrack)"
        class="icon-btn"
        :class="{ active: player.video }"
        :title="player.video ? (onVideoPage ? 'Switch to sound only' : 'Open video') : 'Watch video'"
        @click="videoButton"
      >
        <Icon name="video" :size="16" />
      </button>
      <button class="icon-btn" :class="{ active: currentTrack && ui.panel === 'lyrics' }" title="Lyrics" :disabled="!currentTrack" @click="togglePanel('lyrics')"><Icon name="lyrics" :size="16" /></button>
      <button class="icon-btn" :class="{ active: currentTrack && ui.panel === 'queue' }" title="Queue" :disabled="!currentTrack" @click="togglePanel('queue')"><Icon name="queue" :size="16" /></button>
      <button class="icon-btn" :class="{ active: currentTrack && ui.panel === 'sound' }" :title="sleeping ? 'Sleep timer is on' : 'Equalizer, speed & sleep timer'" :disabled="!currentTrack" @click="togglePanel('sound')">
        <Icon :name="sleeping ? 'moon' : 'sliders'" :size="16" />
      </button>
      <AudioOutput v-if="!activeElsewhere" />
      <DevicePicker :size="16" />
      <button class="icon-btn" :title="player.muted ? 'Unmute' : 'Mute'" @click="toggleMute"><Icon :name="volIcon" :size="16" /></button>
      <div class="vol">
        <RangeSlider :model-value="player.muted ? 0 : player.volume" live label="Volume" @update:model-value="setVolume" />
      </div>
      <button v-if="currentTrack" class="icon-btn" title="More" @click="openTrackMenu($event, currentTrack)"><Icon name="more" :size="16" /></button>
      <button class="icon-btn" title="Full screen" :disabled="!currentTrack" @click="ui.nowPlaying = true"><Icon name="maximize" :size="16" /></button>
    </div>
    <button v-if="activeElsewhere" class="elsewhere" @click="ui.devices = true"><Icon name="devices" :size="12" /><span class="ellipsis">Playing on {{ activeElsewhere.name }}</span></button>
  </footer>
</template>

<style scoped>
/* the device with the music, under the buttons on the right */
.elsewhere {
  position: absolute;
  right: 16px;
  bottom: 3px;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 28%;
  font-size: 11px;
  font-weight: 700;
  color: var(--accent);
}
.elsewhere .icon {
  flex: none;
}
.pbar {
  position: relative;
  display: grid;
  grid-template-columns: minmax(180px, 30%) minmax(0, 40%) minmax(180px, 30%);
  align-items: center;
  padding: 0 8px;
  height: var(--player-h);
  background: rgba(0, 0, 0, 0.35);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
}
.now {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding-left: 8px;
}
.cover-btn {
  position: relative;
  width: 56px;
  flex: none;
  border-radius: 4px;
  overflow: hidden;
}
.cover-arrow {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.7);
  display: grid;
  place-items: center;
  opacity: 0;
  transition: opacity 0.12s;
}
.cover-btn:hover .cover-arrow {
  opacity: 1;
}
.meta {
  min-width: 0;
}
.title {
  font-size: 14px;
}
.artist {
  color: var(--muted);
  font-size: 12px;
  margin-top: 2px;
  display: flex;
  align-items: center;
}
.dl {
  margin-right: 5px;
  flex: none;
}
.dl-pct {
  color: var(--accent);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.mini-spin {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 2px solid rgba(30, 215, 96, 0.3);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}
.center {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: 722px;
  width: 100%;
  justify-self: center;
}
.controls {
  display: flex;
  align-items: center;
  gap: 16px;
}
.main-btn {
  margin: 0 2px;
}
.repeat {
  position: relative;
}
.one {
  position: absolute;
  top: 4px;
  right: 3px;
  font-size: 8px;
  font-weight: 800;
  background: #000;
  border-radius: 50%;
  width: 11px;
  height: 11px;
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
  font-variant-numeric: tabular-nums;
}
.time.left {
  text-align: right;
}
.extras {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  padding-right: 8px;
}
.vol {
  width: 93px;
  margin: 0 4px;
}
@media (max-width: 1150px) {
  .vol {
    width: 64px;
  }
}
</style>

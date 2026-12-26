<script setup>
// Full-screen player (phones, and "Full screen" on desktop): cover or video, controls, download,
// queue and sound.
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import RangeSlider from './RangeSlider.vue';
import PlayButton from './PlayButton.vue';
import VideoStage from './VideoStage.vue';
import DownloadButton from './DownloadButton.vue';
import AudioOutput from './AudioOutput.vue';
import DevicePicker from './DevicePicker.vue';
import SidePanel from './SidePanel.vue';
import GenreTag from './GenreTag.vue';
import { player, currentTrack, upNext, toggle, next, prev, seek, toggleShuffle, cycleRepeat, hasVideo, setVideoMode } from '../store/player.js';
import { ui } from '../store/ui.js';
import { widePictureUrl } from '../store/library.js';
import { likeTrack, openTrackMenu } from '../store/actions.js';
import { formatTime } from '../lib/format.js';

const router = useRouter();
const sheet = ref(null); // queue | sound | lyrics
const scrubTime = ref(null);
const t = computed(() => currentTrack.value);
const duration = computed(() => player.duration || t.value?.duration || 0);
const shownTime = computed(() => scrubTime.value ?? player.currentTime);
const remaining = computed(() => Math.max(0, duration.value - shownTime.value));
const color = computed(() => t.value?.color || '#535353');
const sleeping = computed(() => player.sleepAt || player.sleepEndOfTrack);

const contextLabel = computed(() => {
  const c = player.context;
  if (!c) return { kind: 'Now playing', name: '' };
  const kinds = { playlist: 'Playing from playlist', liked: 'Playing from', downloads: 'Playing from', search: 'Playing from search', video: 'Playing videos', remote: 'Playing from playlist' };
  return { kind: kinds[c.type] || 'Playing from', name: c.name || '' };
});

watch(t, (x) => {
  if (!x) ui.nowPlaying = false;
});

function commitSeek(v) {
  scrubTime.value = null;
  seek(v);
}

function openContext() {
  const c = player.context;
  if (!c) return;
  const to = { playlist: `/playlist/${c.id}`, liked: '/liked', downloads: '/downloads', phone: '/phone', mix: `/mix/${c.id}`, remote: `/list/${c.id}`, search: c.id ? { name: 'search', query: { q: c.id } } : null }[c.type];
  if (!to) return;
  ui.nowPlaying = false;
  router.push(to);
}

// Swipe down to close (phones)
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
  <div v-if="t" class="np" :style="{ '--c': color, transform: dragY ? `translateY(${dragY}px)` : '' }">
    <div class="np-inner">
      <header class="np-head" @touchstart.passive="touchStart" @touchmove.passive="touchMove" @touchend="touchEnd">
        <button class="icon-btn" aria-label="Close" title="Close" @click="ui.nowPlaying = false"><Icon name="chevron-down" :size="26" /></button>
        <button class="ctx" @click="openContext">
          <span class="ctx-kind">{{ contextLabel.kind }}</span>
          <span class="ctx-name ellipsis">{{ contextLabel.name }}</span>
        </button>
        <button class="icon-btn" aria-label="More options" title="More" @click="openTrackMenu($event, t)"><Icon name="more" :size="22" /></button>
      </header>

      <div v-if="hasVideo(t)" class="seg-wrap">
        <div class="seg" role="tablist" aria-label="Song or video">
          <button role="tab" :aria-selected="!player.video" :class="{ on: !player.video }" @click="setVideoMode(false)">Song</button>
          <button role="tab" :aria-selected="player.video" :class="{ on: player.video }" @click="setVideoMode(true)">Video</button>
        </div>
      </div>

      <div class="np-body">
        <div class="stage" :class="{ video: player.video }">
          <VideoStage v-if="player.video" class="np-video" />
          <div v-else-if="t.kind === 'video' && t.youtubeId" class="wide-art" :class="{ paused: !player.playing }" @touchstart.passive="touchStart" @touchmove.passive="touchMove" @touchend="touchEnd">
            <img :src="widePictureUrl(t)" alt="" referrerpolicy="no-referrer" />
          </div>
          <div v-else class="art-wrap" @touchstart.passive="touchStart" @touchmove.passive="touchMove" @touchend="touchEnd">
            <CoverArt :track="t" big class="art" :class="{ paused: !player.playing }" />
          </div>
        </div>

        <div class="np-bottom">
          <div class="np-info">
            <div class="np-meta">
              <h2 class="np-title with-tag" :title="t.title"><span class="tt">{{ t.title }}</span><GenreTag :track="t" big eager /></h2>
              <p class="np-artist ellipsis"><span v-if="t.explicit" class="explicit">E</span>{{ t.artist }}</p>
            </div>
            <button class="icon-btn big" :class="{ liked: t.liked }" :aria-label="t.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'" @click="likeTrack(t)">
              <Icon :name="t.liked ? 'check-circle-fill' : 'plus-circle'" :size="28" />
            </button>
          </div>

          <div class="np-progress">
            <RangeSlider :model-value="player.currentTime" :max="duration || 1" label="Change progress" @scrub="scrubTime = $event" @commit="commitSeek" />
            <div class="times">
              <span>{{ formatTime(shownTime) }}</span>
              <span>-{{ formatTime(remaining) }}</span>
            </div>
          </div>

          <div class="np-controls">
            <button
              class="icon-btn"
              :class="{ active: player.shuffle }"
              :aria-label="player.smart ? 'Disable Smart Shuffle' : player.shuffle ? 'Enable Smart Shuffle' : 'Enable shuffle'"
              @click="toggleShuffle"
            >
              <Icon :name="player.smart ? 'shuffle-smart' : 'shuffle'" :size="24" />
            </button>
            <button class="icon-btn big" aria-label="Previous" @click="prev"><Icon name="prev" :size="32" /></button>
            <PlayButton class="np-play" variant="white" :size="68" :playing="player.playing" :loading="player.loading || player.waiting" @click="toggle" />
            <button class="icon-btn big" aria-label="Next" @click="next"><Icon name="next" :size="32" /></button>
            <button class="icon-btn repeat" :class="{ active: player.repeat !== 'off' }" :aria-label="`Repeat: ${player.repeat}`" @click="cycleRepeat">
              <Icon name="repeat" :size="24" />
              <span v-if="player.repeat === 'one'" class="one">1</span>
            </button>
          </div>

          <div class="np-tools">
            <DownloadButton :track="t" :size="22" />
            <DevicePicker :size="22" />
            <span class="grow"></span>
            <AudioOutput center />
            <span class="grow"></span>
            <button class="icon-btn tool" aria-label="Lyrics" title="Lyrics" @click="sheet = 'lyrics'"><Icon name="lyrics" :size="22" /></button>
            <button class="icon-btn tool" :class="{ active: sleeping }" :aria-label="sleeping ? 'Sleep timer is on' : 'Sound'" title="Equalizer, speed & sleep timer" @click="sheet = 'sound'">
              <Icon :name="sleeping ? 'moon' : 'sliders'" :size="22" />
            </button>
            <button class="icon-btn tool" aria-label="Queue" title="Queue" @click="sheet = 'queue'">
              <Icon name="queue" :size="22" />
              <span v-if="upNext.length" class="count">{{ upNext.length > 99 ? '99+' : upNext.length }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
    <SidePanel v-if="sheet" :view="sheet" floating @close="sheet = null" />
  </div>
</template>

<style scoped>
.np {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: linear-gradient(180deg, color-mix(in srgb, var(--c) 80%, #000) 0%, color-mix(in srgb, var(--c) 25%, #121212) 55%, #121212 100%);
  transition: background 0.6s;
  overflow-y: auto;
}
.np-inner {
  min-height: 100%;
  max-width: 1100px;
  margin: 0 auto;
  padding: calc(var(--safe-t) + 8px) 24px calc(var(--safe-b) + 16px);
  display: flex;
  flex-direction: column;
}
.np-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 56px;
  flex: none;
}
.np-head .icon-btn {
  color: #fff;
  width: 40px;
  height: 40px;
}
.ctx {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.ctx-kind {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: rgba(255, 255, 255, 0.75);
}
.ctx-name {
  font-size: 14px;
  font-weight: 700;
  max-width: 100%;
}
.seg-wrap {
  display: flex;
  justify-content: center;
  margin: 4px 0 8px;
}
.seg {
  display: inline-flex;
  background: rgba(0, 0, 0, 0.35);
  border-radius: 999px;
  padding: 2px;
}
.seg button {
  height: 30px;
  padding: 0 18px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.8);
}
.seg button.on {
  background: #fff;
  color: #000;
}
.np-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 24px;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
}
.stage {
  display: flex;
  justify-content: center;
}
.stage.video {
  margin: 0 -24px;
}
.np-video {
  width: 100%;
}
.art-wrap {
  width: min(100%, 52vh);
}
.art {
  width: 100%;
  border-radius: 8px;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.5);
  transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.art.paused,
.wide-art.paused {
  transform: scale(0.94);
}
.wide-art {
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
  background: #282828;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.5);
  transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.wide-art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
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
  font-weight: 700;
  letter-spacing: -0.01em;
}
.np-artist {
  color: rgba(255, 255, 255, 0.7);
  font-size: 16px;
  margin-top: 4px;
}
.icon-btn.big {
  width: 48px;
  height: 48px;
  color: #fff;
}
.icon-btn.big.liked {
  color: var(--accent);
}
.np-progress {
  margin-top: 4px;
}
.times {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.7);
  margin-top: 4px;
  font-variant-numeric: tabular-nums;
}
.np-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
}
.np-controls .icon-btn {
  color: #fff;
  width: 48px;
  height: 48px;
}
.np-controls .icon-btn.active {
  color: var(--accent);
}
.repeat {
  position: relative;
}
.one {
  position: absolute;
  top: 8px;
  right: 7px;
  font-size: 9px;
  font-weight: 800;
  background: #000;
  border-radius: 50%;
  width: 13px;
  height: 13px;
  display: grid;
  place-items: center;
}
.np-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
}
.grow {
  flex: 1;
}
.tool {
  width: 44px;
  height: 44px;
  color: #fff;
}
.count {
  position: absolute;
  top: 4px;
  right: 0;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: #fff;
  color: #000;
  font-size: 10px;
  font-weight: 700;
  display: grid;
  place-items: center;
}
@media (min-width: 900px) {
  .np-inner {
    padding: 16px 32px 24px;
  }
  .np-body {
    max-width: 760px;
  }
  .stage.video {
    margin: 0;
  }
  .np-bottom {
    max-width: 560px;
    width: 100%;
    margin: 0 auto;
  }
}
</style>

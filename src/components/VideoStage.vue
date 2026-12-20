<script setup>
// Mantify's video player: the video of the playing song with Mantify's own controls.
// It shows the shared <video> element of the player store, so the player bar, keyboard and lock
// screen control the same video.
import { ref, computed, onMounted, onBeforeUnmount, onActivated, onDeactivated, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import RangeSlider from './RangeSlider.vue';
import PlayPauseIcon from './PlayPauseIcon.vue';
import {
  player,
  currentTrack,
  toggle,
  next,
  prev,
  seek,
  seekBy,
  setVolume,
  toggleMute,
  setSpeed,
  setVideoMode,
  hasVideo,
  attachVideo,
  detachVideo,
  videoElement,
} from '../store/player.js';
import { formatTime } from '../lib/format.js';

const props = defineProps({
  compact: { type: Boolean, default: false }, // small (side panel)
  keys: { type: Boolean, default: false }, // f / k / j / l keyboard shortcuts
});
const router = useRouter();

const root = ref(null);
const box = ref(null);
const showing = computed(() => player.video && !!currentTrack.value);
const isFull = ref(false);
const controlsVisible = ref(true);
const speedOpen = ref(false);
const flash = ref(null); // 'play' | 'pause' briefly in the middle
const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
const canPip = typeof document !== 'undefined' && document.pictureInPictureEnabled;
const volIcon = computed(() => (player.muted || player.volume === 0 ? 'volume-mute' : player.volume < 0.5 ? 'volume-low' : 'volume'));

onMounted(() => attachVideo(box.value));
onBeforeUnmount(() => {
  detachVideo(box.value);
  clearTimeout(hideTimer);
  clearTimeout(flashTimer);
});
// Inside a kept-alive page: give the video back while the page is hidden (a video outside the
// page would be paused by the browser) and take it again when the page comes back.
onActivated(() => {
  attachVideo(box.value);
  if (props.keys) window.addEventListener('keydown', onKey);
});
onDeactivated(() => {
  detachVideo(box.value);
  window.removeEventListener('keydown', onKey);
  if (isFull.value) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
});

// ---------- auto-hide controls ----------
let hideTimer = null;
function wake() {
  controlsVisible.value = true;
  clearTimeout(hideTimer);
  if (player.playing && !speedOpen.value) hideTimer = setTimeout(() => (controlsVisible.value = false), 2600);
}
watch(() => player.playing, wake);
watch(speedOpen, wake);

let flashTimer = null;
function showFlash(kind) {
  flash.value = kind;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => (flash.value = null), 500);
}
function togglePlay() {
  showFlash(player.playing ? 'pause' : 'play');
  toggle();
  wake();
}

let lastTap = 0;
function surfaceClick(e) {
  if (e.pointerType === 'touch') {
    // Phones: tap shows/hides controls, double tap left/right skips 10 s.
    const now = Date.now();
    if (now - lastTap < 300) {
      const r = box.value.getBoundingClientRect();
      seekBy(e.clientX - r.left < r.width / 2 ? -10 : 10);
      lastTap = 0;
      return;
    }
    lastTap = now;
    if (controlsVisible.value) controlsVisible.value = false;
    else wake();
    return;
  }
  togglePlay();
}

// ---------- fullscreen & picture-in-picture ----------
function onFullChange() {
  isFull.value = document.fullscreenElement === root.value || document.webkitFullscreenElement === root.value;
}
onMounted(() => {
  document.addEventListener('fullscreenchange', onFullChange);
  document.addEventListener('webkitfullscreenchange', onFullChange);
});
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onFullChange);
  document.removeEventListener('webkitfullscreenchange', onFullChange);
  if (isFull.value) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
});
function toggleFull() {
  if (isFull.value) return (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  const el = root.value;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req) {
    req.call(el).catch?.(() => videoElement.webkitEnterFullscreen?.());
    screen.orientation?.lock?.('landscape').catch(() => {});
  } else if (videoElement.webkitEnterFullscreen) {
    videoElement.webkitEnterFullscreen(); // iPhone
  }
}
async function togglePip() {
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await videoElement.requestPictureInPicture();
  } catch {}
}

// ---------- progress bar ----------
const bar = ref(null);
const scrub = ref(null);
const hoverX = ref(null);
const hoverT = ref(0);
const dur = computed(() => player.duration || currentTrack.value?.duration || 0);
const shownTime = computed(() => scrub.value ?? player.currentTime);
const pct = computed(() => (dur.value ? Math.min(100, (shownTime.value / dur.value) * 100) : 0));
const bufPct = computed(() => (dur.value ? Math.min(100, (player.buffered / dur.value) * 100) : 0));
function timeAt(e) {
  const r = bar.value.getBoundingClientRect();
  const x = Math.min(Math.max(0, e.clientX - r.left), r.width);
  return { x, t: (x / r.width) * dur.value };
}
function barDown(e) {
  if (!dur.value) return;
  bar.value.setPointerCapture(e.pointerId);
  scrub.value = timeAt(e).t;
}
function barMove(e) {
  const { x, t } = timeAt(e);
  hoverX.value = x;
  hoverT.value = t;
  if (scrub.value != null) scrub.value = t;
  wake();
}
function barUp(e) {
  if (scrub.value == null) return;
  seek(timeAt(e).t);
  scrub.value = null;
}

// ---------- keyboard ----------
function onKey(e) {
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'f') toggleFull();
  else if (k === 'k') togglePlay();
  else if (k === 'j') seekBy(-10);
  else if (k === 'l') seekBy(10);
  else return;
  e.preventDefault();
  wake();
}
onMounted(() => props.keys && window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

function openPage() {
  if (currentTrack.value?.youtubeId) router.push(`/video/${currentTrack.value.youtubeId}`);
}
</script>

<template>
  <div
    ref="root"
    class="vstage"
    :class="{ compact, full: isFull, idle: !controlsVisible && player.playing, 'no-video': !showing }"
    @mousemove="wake"
    @mouseleave="player.playing && (controlsVisible = false)"
  >
    <div ref="box" class="vs-box"></div>

    <!-- sound only: the cover, and a button to show the video -->
    <div v-if="!showing && currentTrack" class="vs-cover">
      <CoverArt :track="currentTrack" big class="vs-art" />
      <button v-if="hasVideo(currentTrack)" class="btn btn-white btn-md" @click="setVideoMode(true)">
        <Icon name="video" :size="18" /> Switch to video
      </button>
    </div>

    <div v-if="showing" class="vs-surface" @pointerup="surfaceClick" @dblclick="!compact && toggleFull()"></div>

    <div v-if="showing && (player.waiting || player.loading)" class="vs-center"><span class="spinner big-spin"></span></div>
    <Transition name="flash">
      <div v-if="flash" class="vs-center vs-flash"><Icon :name="flash" :size="30" /></div>
    </Transition>

    <div v-if="showing && isFull" class="vs-top">
      <div class="ellipsis vs-top-title">{{ currentTrack.title }}</div>
      <div class="ellipsis vs-top-sub">{{ currentTrack.artist }}</div>
    </div>

    <div v-if="showing" class="vs-controls" @pointerup.stop>
      <div
        ref="bar"
        class="vs-progress"
        role="slider"
        aria-label="Seek"
        :aria-valuemax="Math.round(dur)"
        :aria-valuenow="Math.round(shownTime)"
        @pointerdown="barDown"
        @pointermove="barMove"
        @pointerup="barUp"
        @pointercancel="scrub = null"
        @pointerleave="hoverX = null"
      >
        <div class="vs-rail">
          <div class="vs-buf" :style="{ width: `${bufPct}%` }"></div>
          <div class="vs-fill" :style="{ width: `${pct}%` }"></div>
        </div>
        <div class="vs-knob" :style="{ left: `${pct}%` }"></div>
        <div v-if="hoverX != null" class="vs-tip" :style="{ left: `${hoverX}px` }">{{ formatTime(hoverT) }}</div>
      </div>

      <div class="vs-row">
        <button class="vs-btn" :aria-label="player.playing ? 'Pause (k)' : 'Play (k)'" :title="player.playing ? 'Pause (k)' : 'Play (k)'" @click="togglePlay">
          <PlayPauseIcon :playing="player.playing" :size="compact ? 20 : 24" />
        </button>
        <button v-if="!compact" class="vs-btn" aria-label="Previous" title="Previous" @click="prev"><Icon name="prev" :size="20" /></button>
        <button class="vs-btn" aria-label="Next" title="Next" @click="next"><Icon name="next" :size="20" /></button>
        <div v-if="!compact" class="vs-vol">
          <button class="vs-btn" :aria-label="player.muted ? 'Unmute' : 'Mute'" :title="player.muted ? 'Unmute (m)' : 'Mute (m)'" @click="toggleMute">
            <Icon :name="volIcon" :size="22" />
          </button>
          <div class="vs-vol-slider">
            <RangeSlider :model-value="player.muted ? 0 : player.volume" live label="Volume" @update:model-value="setVolume" />
          </div>
        </div>
        <span class="vs-time">{{ formatTime(shownTime) }} / {{ formatTime(dur) }}</span>
        <span class="vs-spacer"></span>

        <template v-if="!compact">
          <div class="vs-speed">
            <button class="vs-btn vs-text" :aria-expanded="speedOpen" title="Playback speed" @click="speedOpen = !speedOpen">{{ player.speed }}×</button>
            <div v-if="speedOpen" class="vs-menu" role="menu">
              <button v-for="s in speeds" :key="s" :class="{ on: player.speed === s }" role="menuitemradio" :aria-checked="player.speed === s" @click="setSpeed(s), (speedOpen = false)">
                {{ s === 1 ? 'Normal' : `${s}×` }}
              </button>
            </div>
          </div>
          <button class="vs-btn" title="Sound only" aria-label="Switch to sound only" @click="setVideoMode(false)"><Icon name="music" :size="20" /></button>
          <button v-if="canPip" class="vs-btn" title="Picture in picture" aria-label="Picture in picture" @click="togglePip"><Icon name="pip" :size="20" /></button>
        </template>
        <button v-else class="vs-btn" title="Open video page" aria-label="Open video page" @click="openPage"><Icon name="maximize" :size="18" /></button>
        <button class="vs-btn" :title="isFull ? 'Exit full screen (f)' : 'Full screen (f)'" :aria-label="isFull ? 'Exit full screen' : 'Full screen'" @click="toggleFull">
          <Icon :name="isFull ? 'minimize' : 'maximize'" :size="compact ? 18 : 22" />
        </button>
      </div>
    </div>
  </div>
</template>

<style>
/* The shared <video> element is created by the player store, outside Vue's scoped styles. */
.vs-box > video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;
  display: block;
}
.vstage.no-video .vs-box > video {
  visibility: hidden;
}
</style>

<style scoped>
.vstage {
  position: relative;
  aspect-ratio: 16 / 9;
  background: #000;
  border-radius: 8px;
  overflow: hidden;
  user-select: none;
  color: #fff;
}
.vstage.full {
  aspect-ratio: auto;
  width: 100vw;
  height: 100vh;
  border-radius: 0;
}
.vstage.idle {
  cursor: none;
}
.vs-box {
  position: absolute;
  inset: 0;
}
.vs-surface {
  position: absolute;
  inset: 0;
}
.vs-cover {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: radial-gradient(circle at 50% 40%, #2a2a2a, #000 75%);
}
.vs-art {
  height: 62%;
  width: auto;
  box-shadow: 0 8px 40px rgba(0, 0, 0, 0.6);
}
.compact .vs-art {
  height: 55%;
}
.compact .vs-cover .btn {
  height: 32px;
  padding: 0 14px;
  font-size: 13px;
}
.vs-center {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.big-spin {
  width: 48px;
  height: 48px;
  border-width: 4px;
}
.vs-flash {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  display: grid;
  place-items: center;
}
.flash-leave-active {
  transition: opacity 0.4s, transform 0.4s;
}
.flash-leave-to {
  opacity: 0;
  transform: translate(-50%, -50%) scale(1.4);
}
.vs-top {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  padding: 20px 24px 40px;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.7), transparent);
  transition: opacity 0.25s;
  pointer-events: none;
}
.vs-top-title {
  font-size: 20px;
  font-weight: 700;
}
.vs-top-sub {
  color: rgba(255, 255, 255, 0.75);
  margin-top: 2px;
}
.vs-controls {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 36px 12px 6px;
  background: linear-gradient(0deg, rgba(0, 0, 0, 0.78), rgba(0, 0, 0, 0.35) 60%, transparent);
  transition: opacity 0.25s;
}
.idle .vs-controls,
.idle .vs-top {
  opacity: 0;
}
.idle .vs-controls * {
  pointer-events: none;
}
.vs-progress {
  position: relative;
  height: 16px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
}
.vs-rail {
  position: relative;
  width: 100%;
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.25);
  overflow: hidden;
  transition: height 0.12s;
}
.vs-progress:hover .vs-rail {
  height: 6px;
}
.vs-buf,
.vs-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
}
.vs-buf {
  background: rgba(255, 255, 255, 0.4);
}
.vs-fill {
  background: var(--accent);
}
.vs-knob {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  margin: -7px 0 0 -7px;
  border-radius: 50%;
  background: var(--accent);
  transform: scale(0);
  transition: transform 0.12s;
}
.vs-progress:hover .vs-knob {
  transform: scale(1);
}
.vs-tip {
  position: absolute;
  bottom: 22px;
  transform: translateX(-50%);
  background: rgba(20, 20, 20, 0.9);
  font-size: 12px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 4px;
  pointer-events: none;
  font-variant-numeric: tabular-nums;
}
.vs-row {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 44px;
}
.vs-btn {
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #fff;
  opacity: 0.92;
  flex: none;
}
.vs-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.1);
}
.vs-text {
  width: auto;
  min-width: 44px;
  padding: 0 8px;
  border-radius: 20px;
  font-weight: 700;
  font-size: 14px;
}
.vs-vol {
  display: flex;
  align-items: center;
}
.vs-vol-slider {
  width: 0;
  overflow: hidden;
  transition: width 0.2s;
  display: flex;
  align-items: center;
}
.vs-vol:hover .vs-vol-slider,
.vs-vol:focus-within .vs-vol-slider {
  width: 80px;
  padding: 0 8px 0 2px;
}
.vs-time {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  padding: 0 8px;
  white-space: nowrap;
  opacity: 0.92;
}
.vs-spacer {
  flex: 1;
}
.vs-speed {
  position: relative;
}
.vs-menu {
  position: absolute;
  right: 0;
  bottom: 46px;
  background: rgba(28, 28, 28, 0.96);
  border-radius: 8px;
  padding: 6px;
  min-width: 120px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
}
.vs-menu button {
  display: block;
  width: 100%;
  text-align: left;
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 14px;
}
.vs-menu button:hover {
  background: rgba(255, 255, 255, 0.1);
}
.vs-menu button.on {
  color: var(--accent);
  font-weight: 700;
}
.compact .vs-controls {
  padding: 24px 6px 2px;
}
.compact .vs-row {
  height: 36px;
}
.compact .vs-btn {
  width: 34px;
  height: 34px;
}
.compact .vs-time {
  font-size: 12px;
}
@media (max-width: 899px) {
  .vstage {
    border-radius: 0;
  }
  .vs-time {
    font-size: 12px;
  }
}
</style>

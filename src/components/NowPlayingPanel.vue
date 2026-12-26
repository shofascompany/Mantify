<script setup>
// The "Now playing" view on the right: big cover (or the video), the song, its download and
// what plays next.
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import VideoStage from './VideoStage.vue';
import DownloadButton from './DownloadButton.vue';
import GenreTag from './GenreTag.vue';
import LyricsPanel from './LyricsPanel.vue';
import { player, currentTrack, upNext, hasVideo, setVideoMode, jumpTo, seek } from '../store/player.js';
import { downloadStatus } from '../store/downloads.js';
import { widePictureUrl } from '../store/library.js';
import { ui } from '../store/ui.js';
import { likeTrack, openTrackMenu, openVideo } from '../store/actions.js';

const route = useRoute();
const t = computed(() => currentTrack.value);
const nextUp = computed(() => upNext.value[0] || null);
const showVideo = computed(() => player.video && route.name !== 'video');
const dl = computed(() => (t.value ? downloadStatus(t.value.id) : { state: 'none' }));
const where = computed(() => {
  if (!t.value) return '';
  if (dl.value.state === 'done') return 'On this device';
  if (dl.value.state === 'working') return `${dl.value.label} ${Math.round(dl.value.pct * 100)}%`;
  if (dl.value.state === 'queued') return dl.value.label;
  if (dl.value.state === 'error') return dl.value.error || 'Download failed';
  if (t.value.source === 'web') return 'Streaming · download to play offline';
  return '';
});
const sourceLabel = { device: 'Playing from this device', phone: 'Playing from your phone', stream: 'Streaming', video: 'Video · 360p' };
</script>

<template>
  <div v-if="t" class="npp">
    <div v-if="showVideo" class="video">
      <VideoStage compact />
    </div>
    <div v-else-if="t.kind === 'video' && t.youtubeId" class="wide-art"><img :src="widePictureUrl(t)" alt="" referrerpolicy="no-referrer" /></div>
    <CoverArt v-else :track="t" big class="art" />

    <div class="info">
      <div class="text">
        <div class="title with-tag" :title="t.title"><span class="tt">{{ t.title }}</span><GenreTag :track="t" eager /></div>
        <div class="artist ellipsis"><span v-if="t.explicit" class="explicit">E</span>{{ t.artist }}</div>
      </div>
      <button class="icon-btn" title="More" aria-label="More options" @click="openTrackMenu($event, t)"><Icon name="more" :size="20" /></button>
      <button class="icon-btn" :class="{ liked: t.liked }" :title="t.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'" @click="likeTrack(t)">
        <Icon :name="t.liked ? 'check-circle-fill' : 'plus-circle'" :size="22" />
      </button>
    </div>

    <div v-if="hasVideo(t)" class="seg" role="tablist" aria-label="Song or video">
      <button role="tab" :aria-selected="!player.video" :class="{ on: !player.video }" @click="setVideoMode(false)">Song</button>
      <button role="tab" :aria-selected="player.video" :class="{ on: player.video }" @click="route.name === 'video' ? setVideoMode(true) : openVideo(t)">Video</button>
    </div>

    <div class="card">
      <div class="card-head">
        <div>
          <div class="card-title">Download</div>
          <div class="card-sub">{{ where }}</div>
        </div>
        <DownloadButton :track="t" variant="pill" />
      </div>
      <div class="source muted">{{ sourceLabel[player.source] || '' }}</div>
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">Lyrics</div>
        <button class="link-btn" @click="ui.panel = 'lyrics'">Show all</button>
      </div>
      <LyricsPanel class="words" :track="t" :time="player.currentTime" @seek="seek" />
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">Next in queue</div>
        <button class="link-btn" @click="ui.panel = 'queue'">Open queue</button>
      </div>
      <div v-if="nextUp" class="next" role="button" tabindex="0" @click="jumpTo(nextUp.i)" @keydown.enter="jumpTo(nextUp.i)">
        <CoverArt :track="nextUp.track" class="next-cover" />
        <div class="next-text">
          <div class="ellipsis">{{ nextUp.track.title }}</div>
          <div class="ellipsis muted small">{{ nextUp.track.artist }}</div>
        </div>
        <Icon name="play" :size="16" class="next-play" />
      </div>
      <p v-else class="muted small">Nothing else is queued.</p>
    </div>
  </div>
</template>

<style scoped>
.npp {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.art {
  width: 100%;
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.video {
  border-radius: 8px;
  overflow: hidden;
}
.wide-art {
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
  background: #282828;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.wide-art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.info {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
}
.text {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.artist {
  color: var(--muted);
  font-size: 16px;
  margin-top: 2px;
}
.seg {
  display: inline-flex;
  align-self: flex-start;
  background: rgba(0, 0, 0, 0.4);
  border-radius: 999px;
  padding: 2px;
}
.seg button {
  height: 30px;
  padding: 0 16px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 13px;
  color: var(--muted);
}
.seg button.on {
  background: #fff;
  color: #000;
}
.card {
  background: #242424;
  border-radius: 8px;
  padding: 16px;
}
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.card-title {
  font-weight: 700;
  font-size: 16px;
}
.card-sub {
  color: var(--muted);
  font-size: 13px;
  margin-top: 4px;
}
.source {
  font-size: 12px;
  margin-top: 10px;
}
.words {
  height: 190px;
  margin-top: 8px;
}
.link-btn {
  font-size: 14px;
  font-weight: 700;
  color: var(--muted);
}
.link-btn:hover {
  color: #fff;
  text-decoration: underline;
}
.next {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  margin: 8px -8px -8px;
  border-radius: 6px;
  cursor: pointer;
}
.next:hover {
  background: rgba(255, 255, 255, 0.1);
}
.next-cover {
  width: 48px;
}
.next-text {
  flex: 1;
  min-width: 0;
}
.next-play {
  opacity: 0;
}
.next:hover .next-play {
  opacity: 1;
}
.small {
  font-size: 13px;
  margin-top: 8px;
}
.next-text .small {
  margin-top: 2px;
}
</style>

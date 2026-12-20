<script setup>
import { computed } from 'vue';
import Icon from './Icon.vue';
import DownloadButton from './DownloadButton.vue';
import { getTrack, webId } from '../store/library.js';
import { player, currentTrack } from '../store/player.js';
import { formatTime, formatViews } from '../lib/format.js';

const props = defineProps({
  video: { type: Object, required: true }, // a video search result
});
defineEmits(['open', 'menu']);

const id = computed(() => webId(props.video.id));
const isCurrent = computed(() => currentTrack.value?.id === id.value);
const saved = computed(() => getTrack(id.value));
</script>

<template>
  <div class="vcard" role="button" tabindex="0" @click="$emit('open')" @keydown.enter="$emit('open')" @contextmenu.prevent="$emit('menu', $event)">
    <div class="thumb">
      <img :src="video.thumbnail" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <span v-if="video.duration" class="badge">{{ formatTime(video.duration) }}</span>
      <span class="play" :class="{ show: isCurrent && player.playing }">
        <Icon :name="isCurrent && player.playing ? 'pause' : 'play'" :size="22" />
      </span>
    </div>
    <div class="info">
      <div class="text">
        <div class="title clamp-2" :class="{ 'accent-text': isCurrent }" :title="video.title">{{ video.title }}</div>
        <div class="sub ellipsis">
          <Icon v-if="saved?.downloaded" name="download-done" :size="13" class="ok" />
          {{ video.channel || video.artist }}<template v-if="video.views != null"> · {{ formatViews(video.views) }}</template>
        </div>
      </div>
      <DownloadButton :track="video" :size="22" />
    </div>
  </div>
</template>

<style scoped>
.vcard {
  padding: 12px;
  border-radius: 6px;
  cursor: pointer;
  min-width: 0;
  transition: background 0.25s;
}
.vcard:hover {
  background: rgba(255, 255, 255, 0.07);
}
.thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 6px;
  overflow: hidden;
  background: #282828;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.badge {
  position: absolute;
  right: 6px;
  bottom: 6px;
  background: rgba(0, 0, 0, 0.75);
  font-size: 12px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
}
.play {
  position: absolute;
  left: 8px;
  bottom: 8px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--accent);
  color: #000;
  display: grid;
  place-items: center;
  opacity: 0;
  transform: translateY(8px);
  transition: opacity 0.25s, transform 0.25s;
  box-shadow: 0 8px 8px rgba(0, 0, 0, 0.3);
}
.vcard:hover .play,
.play.show {
  opacity: 1;
  transform: none;
}
.info {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding-top: 10px;
}
.text {
  flex: 1;
  min-width: 0;
}
.title {
  font-weight: 500;
  font-size: 15px;
  line-height: 1.35;
}
.sub {
  color: var(--muted);
  font-size: 13px;
  margin-top: 4px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.ok {
  color: var(--accent);
}
@media (max-width: 899px) {
  .vcard {
    padding: 0;
  }
  .vcard:hover {
    background: none;
  }
  .play {
    display: none;
  }
}
</style>

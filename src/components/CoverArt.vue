<script setup>
import { ref, computed, watch } from 'vue';
import Icon from './Icon.vue';
import { coverUrl, bigCoverUrl, playlistCoverUrl, getTrack } from '../store/library.js';

const props = defineProps({
  track: { type: Object, default: null },
  playlist: { type: Object, default: null },
  src: { type: String, default: null }, // any picture (remote playlists)
  liked: { type: Boolean, default: false }, // Liked Songs
  downloads: { type: Boolean, default: false }, // Downloads
  round: { type: Boolean, default: false },
  big: { type: Boolean, default: false }, // larger picture when there is one
});

const failed = ref(new Set());
const ok = (u) => u && !failed.value.has(u);

const main = computed(() => {
  if (props.src) return props.src;
  if (props.track) {
    const big = props.big ? bigCoverUrl(props.track) : null;
    if (ok(big)) return big;
    return coverUrl(props.track);
  }
  return props.playlist ? playlistCoverUrl(props.playlist) : null;
});

// Playlists without their own image show their first covers (1, or a 2x2 grid).
const mosaic = computed(() => {
  if (!props.playlist || props.playlist.cover) return [];
  const urls = [];
  for (const id of props.playlist.trackIds) {
    const url = coverUrl(getTrack(id));
    if (ok(url) && !urls.includes(url)) urls.push(url);
    if (urls.length === 4) break;
  }
  return urls.length === 4 ? urls : urls.slice(0, 1);
});

const fail = (u) => {
  const s = new Set(failed.value);
  s.add(u);
  failed.value = s;
};
watch(
  () => props.track?.id,
  () => (failed.value = new Set()),
);
</script>

<template>
  <div class="cover" :class="{ round }">
    <div v-if="liked" class="special liked"><Icon name="heart-fill" /></div>
    <div v-else-if="downloads" class="special downloads"><Icon name="download-done" /></div>
    <img v-else-if="ok(main)" :src="main" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer" @error="fail(main)" />
    <div v-else-if="mosaic.length === 4" class="mosaic">
      <img v-for="u in mosaic" :key="u" :src="u" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer" @error="fail(u)" />
    </div>
    <img v-else-if="mosaic.length === 1" :src="mosaic[0]" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer" @error="fail(mosaic[0])" />
    <div v-else class="placeholder"><Icon name="music" /></div>
  </div>
</template>

<style scoped>
.cover {
  position: relative;
  aspect-ratio: 1;
  border-radius: 4px;
  overflow: hidden;
  background: #282828;
  flex: none;
}
.cover.round {
  border-radius: 50%;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.mosaic {
  display: grid;
  grid-template-columns: 1fr 1fr;
  width: 100%;
  height: 100%;
}
.placeholder,
.special {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  color: #7f7f7f;
}
.placeholder :deep(svg),
.special :deep(svg) {
  width: 38%;
  height: 38%;
}
.special {
  color: #fff;
}
.liked {
  background: linear-gradient(135deg, #450af5, #c4efd9);
}
.downloads {
  background: linear-gradient(135deg, #0c5c39, #1ed760);
}
</style>

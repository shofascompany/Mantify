<script setup>
import { computed } from 'vue';
import Icon from './Icon.vue';
import { coverUrl, playlistCoverUrl, getTrack } from '../store/library.js';

const props = defineProps({
  track: { type: Object, default: null },
  playlist: { type: Object, default: null },
  liked: { type: Boolean, default: false },
  all: { type: Boolean, default: false }, // "All songs" tile
  round: { type: Boolean, default: false },
});

const src = computed(() => (props.track ? coverUrl(props.track) : props.playlist ? playlistCoverUrl(props.playlist) : null));

// Playlists without their own image show their first covers (1 or a 2x2 grid).
const mosaic = computed(() => {
  if (!props.playlist || props.playlist.cover) return [];
  const urls = [];
  for (const id of props.playlist.trackIds) {
    const url = coverUrl(getTrack(id));
    if (url && !urls.includes(url)) urls.push(url);
    if (urls.length === 4) break;
  }
  return urls.length === 4 ? urls : urls.slice(0, 1);
});
</script>

<template>
  <div class="cover" :class="{ round }">
    <div v-if="liked" class="special liked"><Icon name="heart-fill" /></div>
    <div v-else-if="all" class="special all"><Icon name="music" /></div>
    <img v-else-if="src" :src="src" alt="" loading="lazy" draggable="false" />
    <div v-else-if="mosaic.length === 4" class="mosaic">
      <img v-for="u in mosaic" :key="u" :src="u" alt="" loading="lazy" draggable="false" />
    </div>
    <img v-else-if="mosaic.length === 1" :src="mosaic[0]" alt="" loading="lazy" draggable="false" />
    <div v-else class="placeholder"><Icon name="music" /></div>
  </div>
</template>

<style scoped>
.cover {
  position: relative;
  aspect-ratio: 1;
  border-radius: 6px;
  overflow: hidden;
  background: #1c1c1c;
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
  color: #8a8a8a;
}
.placeholder :deep(svg),
.special :deep(svg) {
  width: 42%;
  height: 42%;
}
.special {
  color: #fff;
}
.liked {
  background: linear-gradient(135deg, #5a2fd1, #b57bff 55%, #ff9ed1);
}
.all {
  background: linear-gradient(135deg, #0f5c4d, #2bb59a);
}
</style>

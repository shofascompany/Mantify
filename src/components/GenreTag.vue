<script setup>
// The genre of a song, as a small tag next to its title ("Afrobeats"). It looks the song up the
// first time it comes into view, and shows nothing until a genre is known.
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { genreOf, lookUpWhenSeen, wantGenre } from '../store/genres.js';

const props = defineProps({
  track: { type: Object, default: null },
  big: { type: Boolean, default: false }, // the full-screen player
  eager: { type: Boolean, default: false }, // look it up right away (the song playing now)
});
const el = ref(null);
const genre = computed(() => genreOf(props.track));
let stop = () => {};

function watchIt() {
  stop();
  if (!props.track || genre.value) return;
  if (props.eager) wantGenre(props.track);
  else stop = lookUpWhenSeen(el.value, () => props.track);
}
onMounted(watchIt);
watch(() => props.track && `${props.track.id}|${props.track.title}|${props.track.artist}`, watchIt);
onBeforeUnmount(() => stop());
</script>

<template>
  <span ref="el" class="genre-tag" :class="{ empty: !genre, big }" :title="genre ? `Genre: ${genre}` : undefined">{{ genre }}</span>
</template>

<style scoped>
.genre-tag {
  display: inline-flex;
  align-items: center;
  flex: none;
  height: 18px;
  padding: 0 7px;
  border-radius: 9px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
  line-height: 1;
  white-space: nowrap;
  color: rgba(255, 255, 255, 0.82);
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.08);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  animation: tag-in 0.25s ease;
}
.genre-tag.big {
  height: 22px;
  padding: 0 10px;
  border-radius: 11px;
  font-size: 12px;
}
/* Kept in the layout (1 px tall, no width) so it can notice when it comes into view. */
.genre-tag.empty {
  width: 0;
  height: 1px;
  padding: 0;
  border: 0;
  margin: 0 !important;
  overflow: hidden;
  background: none;
  animation: none;
}
@keyframes tag-in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
}
</style>

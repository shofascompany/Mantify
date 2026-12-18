<script setup>
import CoverArt from './CoverArt.vue';
import PlayButton from './PlayButton.vue';

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  track: { type: Object, default: null },
  playlist: { type: Object, default: null },
  liked: { type: Boolean, default: false },
  all: { type: Boolean, default: false },
  playing: { type: Boolean, default: false },
});
defineEmits(['open', 'play']);
</script>

<template>
  <div class="mcard" role="button" tabindex="0" @click="$emit('open')" @keydown.enter="$emit('open')">
    <div class="art">
      <CoverArt :track="track" :playlist="playlist" :liked="liked" :all="all" />
      <PlayButton class="hover-btn" :class="{ show: playing }" :playing="playing" :size="48" @click.stop="$emit('play')" />
    </div>
    <div class="t ellipsis">{{ title }}</div>
    <div v-if="subtitle" class="s clamp-2">{{ subtitle }}</div>
  </div>
</template>

<style scoped>
.mcard {
  padding: 12px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.2s;
  min-width: 0;
}
.mcard:hover {
  background: #181818;
}
.art {
  position: relative;
  margin-bottom: 10px;
}
.art :deep(.cover) {
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.hover-btn {
  position: absolute;
  right: 8px;
  bottom: 8px;
  opacity: 0;
  transform: translateY(8px);
  transition: opacity 0.2s, transform 0.2s;
}
.mcard:hover .hover-btn,
.hover-btn.show {
  opacity: 1;
  transform: none;
}
.t {
  font-weight: 700;
  font-size: 15px;
}
.s {
  color: var(--muted);
  font-size: 13.5px;
  margin-top: 4px;
  line-height: 1.35;
}
@media (max-width: 899px) {
  .mcard {
    padding: 0;
  }
  .mcard:hover {
    background: none;
  }
  .hover-btn {
    display: none;
  }
  .t {
    font-size: 14px;
  }
}
</style>

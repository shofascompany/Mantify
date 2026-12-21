<script setup>
import CoverArt from './CoverArt.vue';
import PlayButton from './PlayButton.vue';

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  track: { type: Object, default: null },
  playlist: { type: Object, default: null },
  src: { type: String, default: null },
  liked: { type: Boolean, default: false },
  downloads: { type: Boolean, default: false },
  phone: { type: Boolean, default: false },
  artists: { type: Boolean, default: false },
  round: { type: Boolean, default: false },
  playing: { type: Boolean, default: false },
  explicit: { type: Boolean, default: false },
});
defineEmits(['open', 'play', 'menu']);
</script>

<template>
  <div class="mcard" role="button" tabindex="0" @click="$emit('open')" @keydown.enter="$emit('open')" @contextmenu.prevent="$emit('menu', $event)">
    <div class="art">
      <slot name="cover"><CoverArt :track="track" :playlist="playlist" :src="src" :liked="liked" :downloads="downloads" :phone="phone" :artists="artists" :round="round" /></slot>
      <PlayButton class="hover-btn" :class="{ show: playing }" :playing="playing" :size="48" @click.stop="$emit('play')" />
    </div>
    <div class="t ellipsis" :title="title">{{ title }}</div>
    <div v-if="subtitle || explicit" class="s clamp-2"><span v-if="explicit" class="explicit">E</span>{{ subtitle }}</div>
  </div>
</template>

<style scoped>
.mcard {
  padding: 12px;
  border-radius: 12px;
  cursor: pointer;
  transition: background 0.25s, box-shadow 0.25s;
  min-width: 0;
}
.mcard:hover {
  background: rgba(255, 255, 255, 0.07);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.06);
}
.mcard:active {
  background: rgba(255, 255, 255, 0.04);
}
.art {
  position: relative;
  margin-bottom: 8px;
}
.art :deep(.cover) {
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
}
.art :deep(.cover.round) {
  border-radius: 50%;
}
.hover-btn {
  position: absolute;
  right: 8px;
  bottom: 8px;
  opacity: 0;
  transform: translateY(8px);
  transition: opacity 0.25s, transform 0.25s, background 0.12s;
}
.mcard:hover .hover-btn,
.hover-btn.show {
  opacity: 1;
  transform: none;
}
.t {
  font-weight: 500;
  font-size: 16px;
  line-height: 1.4;
}
.s {
  color: var(--muted);
  font-size: 14px;
  margin-top: 2px;
  line-height: 1.4;
}
@media (max-width: 899px) {
  .mcard {
    padding: 0;
  }
  .mcard:hover {
    background: none;
    box-shadow: none;
  }
  .mcard:active {
    background: none;
    transform: scale(0.97);
  }
  .mcard {
    transition: transform 0.15s;
  }
  .hover-btn {
    display: none;
  }
  .t {
    font-size: 14px;
  }
  .s {
    font-size: 13px;
  }
}
</style>

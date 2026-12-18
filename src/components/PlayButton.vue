<script setup>
import Icon from './Icon.vue';

defineProps({
  playing: { type: Boolean, default: false },
  size: { type: Number, default: 56 },
  variant: { type: String, default: 'accent' }, // accent | white
});
</script>

<template>
  <button class="play-btn" :class="variant" :style="{ width: `${size}px`, height: `${size}px` }" :aria-label="playing ? 'Pause' : 'Play'">
    <Icon :name="playing ? 'pause' : 'play'" :size="Math.round(size * 0.42)" />
  </button>
</template>

<style scoped>
.play-btn {
  border-radius: 50%;
  display: grid;
  place-items: center;
  flex: none;
  color: #000;
  transition: transform 0.12s, filter 0.12s;
}
.play-btn.accent {
  background: var(--accent-grad);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.play-btn.white {
  background: #fff;
}
.play-btn:hover {
  transform: scale(1.05);
  filter: brightness(1.08);
}
.play-btn:active {
  transform: scale(0.96);
}
</style>

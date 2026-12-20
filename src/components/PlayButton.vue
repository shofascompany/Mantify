<script setup>
import { computed } from 'vue';
import PlayPauseIcon from './PlayPauseIcon.vue';

const props = defineProps({
  playing: { type: Boolean, default: false },
  size: { type: Number, default: 56 },
  variant: { type: String, default: 'green' }, // green | white
  loading: { type: Boolean, default: false }, // a ring turns around the button while a song starts
});
const glyph = computed(() => Math.round(props.size * (props.size <= 40 ? 0.5 : 0.44)));
</script>

<template>
  <button
    class="play-btn"
    :class="[variant, { loading, small: size <= 40 }]"
    :style="{ width: `${size}px`, height: `${size}px` }"
    :aria-label="playing ? 'Pause' : 'Play'"
  >
    <PlayPauseIcon :playing="playing" :size="glyph" />
    <svg v-if="loading" class="ring" viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="23.5" /></svg>
  </button>
</template>

<style scoped>
.play-btn {
  position: relative;
  border-radius: 50%;
  display: grid;
  place-items: center;
  flex: none;
  color: #000;
  isolation: isolate;
  transition:
    transform 0.18s cubic-bezier(0.3, 1.5, 0.5, 1),
    background-color 0.15s,
    box-shadow 0.2s;
}
/* a soft light from above gives the flat circle a little depth */
.play-btn::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: radial-gradient(120% 90% at 50% 0%, rgba(255, 255, 255, 0.28), rgba(255, 255, 255, 0) 55%);
  z-index: -1;
  pointer-events: none;
}
.play-btn.green {
  background-color: var(--accent);
  box-shadow:
    0 8px 18px rgba(0, 0, 0, 0.38),
    inset 0 -2px 0 rgba(0, 0, 0, 0.12);
}
.play-btn.green:hover:not(:disabled) {
  background-color: #3be477;
  transform: scale(1.06);
  box-shadow:
    0 10px 26px rgba(30, 215, 96, 0.28),
    0 8px 18px rgba(0, 0, 0, 0.38),
    inset 0 -2px 0 rgba(0, 0, 0, 0.12);
}
.play-btn.white {
  background-color: #fff;
  box-shadow:
    0 2px 8px rgba(0, 0, 0, 0.35),
    inset 0 -1.5px 0 rgba(0, 0, 0, 0.12);
}
.play-btn.white::before {
  background: radial-gradient(120% 90% at 50% 0%, rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0) 60%);
}
.play-btn.white:hover:not(:disabled) {
  transform: scale(1.07);
  box-shadow:
    0 0 0 4px rgba(255, 255, 255, 0.1),
    0 4px 14px rgba(0, 0, 0, 0.4),
    inset 0 -1.5px 0 rgba(0, 0, 0, 0.12);
}
.play-btn:active:not(:disabled) {
  transform: scale(0.93);
  transition-duration: 0.06s;
}
.play-btn:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 3px;
}
.play-btn:disabled {
  opacity: 0.5;
  cursor: default;
  box-shadow: none;
}

/* loading: an arc that runs round the outside of the button */
.ring {
  position: absolute;
  inset: -4px;
  width: calc(100% + 8px);
  height: calc(100% + 8px);
  fill: none;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-dasharray: 38 110;
  animation: pb-spin 0.9s linear infinite;
  pointer-events: none;
}
.small .ring {
  stroke-width: 3.2;
}
.green .ring {
  stroke: var(--accent);
}
.white .ring {
  stroke: #fff;
}
@keyframes pb-spin {
  to {
    transform: rotate(360deg);
  }
}
.ring {
  transform-origin: 50% 50%;
}
</style>

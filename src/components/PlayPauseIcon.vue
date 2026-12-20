<script setup>
// The play / pause glyph used by every main play button: a soft-cornered triangle that turns into
// two rounded bars. Both shapes are drawn and swapped with a quick turn-and-fade, which works the
// same in every browser (including iPhones).
defineProps({
  playing: { type: Boolean, default: false },
  size: { type: [Number, String], default: 20 },
});
</script>

<template>
  <svg class="pp" :class="{ playing }" :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true">
    <!-- Play: corners rounded; its centre of weight sits on the button's centre -->
    <path
      class="pp-play"
      d="M8.6 4.75c-.95-.58-2.1.1-2.1 1.2v12.1c0 1.1 1.15 1.78 2.1 1.2l9.95-6.05c.9-.55.9-1.85 0-2.4L8.6 4.75z"
    />
    <g class="pp-pause">
      <rect x="6" y="4.75" width="4.1" height="14.5" rx="1.45" />
      <rect x="13.9" y="4.75" width="4.1" height="14.5" rx="1.45" />
    </g>
  </svg>
</template>

<style scoped>
.pp {
  display: block;
  flex: none;
  fill: currentColor;
  overflow: visible;
}
.pp-play,
.pp-pause {
  transform-box: view-box;
  transform-origin: 12px 12px;
  transition:
    transform 0.26s cubic-bezier(0.3, 1.4, 0.5, 1),
    opacity 0.16s ease;
}
/* the triangle is nudged right by its own visual weight, so it looks centred in a circle */
.pp-play {
  transform: translateX(1.25px);
}
.pp-pause {
  opacity: 0;
  transform: rotate(-90deg) scale(0.4);
}
.pp.playing .pp-play {
  opacity: 0;
  transform: translateX(1.25px) rotate(90deg) scale(0.4);
}
.pp.playing .pp-pause {
  opacity: 1;
  transform: none;
}
@media (prefers-reduced-motion: reduce) {
  .pp-play,
  .pp-pause {
    transition: opacity 0.1s;
  }
}
</style>

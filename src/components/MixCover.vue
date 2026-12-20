<script setup>
// The cover of a made-for-you playlist: the artist's photo tinted in the mix's colour, with the
// mix's name on a band at the bottom.
defineProps({
  mix: { type: Object, required: true },
  big: { type: Boolean, default: false },
});
</script>

<template>
  <div class="cover mix-cover" :class="{ big }" :style="{ '--c': mix.color }">
    <img v-if="mix.picture" :src="mix.picture" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false" />
    <span class="mix-mark" aria-hidden="true">M</span>
    <span class="mix-name">{{ mix.title }}</span>
  </div>
</template>

<style scoped>
.mix-cover {
  position: relative;
  aspect-ratio: 1;
  width: 100%;
  overflow: hidden;
  border-radius: 6px;
  background: linear-gradient(160deg, color-mix(in srgb, var(--c) 70%, #fff), var(--c) 55%, color-mix(in srgb, var(--c) 55%, #000));
  container-type: inline-size;
}
.mix-cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  mix-blend-mode: luminosity;
  opacity: 0.85;
}
.mix-mark {
  position: absolute;
  top: 6%;
  left: 7%;
  width: 13cqw;
  height: 13cqw;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #1ed760;
  color: #000;
  font-weight: 900;
  font-size: 8cqw;
  line-height: 1;
}
.mix-name {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 7%;
  padding: 3cqw 7cqw;
  background: var(--c);
  color: #fff;
  font-weight: 800;
  font-size: 10cqw;
  line-height: 1.1;
  letter-spacing: -0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>

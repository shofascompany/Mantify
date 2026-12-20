<script setup>
// The musicians of a song or album, each one a link to their artist page (when the catalog knows it).
import { computed } from 'vue';

const props = defineProps({
  item: { type: Object, required: true }, // { artists: [{ id, name }], artist }
  links: { type: Boolean, default: true },
});
const ARTIST = /^UC[\w-]{22}$/;
const list = computed(() => {
  const a = props.item.artists;
  if (Array.isArray(a) && a.length) return a.filter((x) => x?.name);
  const name = props.item.artist || props.item.channel || props.item.owner || '';
  return name ? [{ id: null, name }] : [];
});
</script>

<template>
  <span class="artist-links">
    <template v-for="(a, i) in list" :key="`${a.id || ''}${a.name}`">
      <router-link v-if="links && ARTIST.test(a.id || '')" :to="`/artist/${a.id}`" class="al" @click.stop>{{ a.name }}</router-link>
      <span v-else>{{ a.name }}</span>
      <span v-if="i < list.length - 1">, </span>
    </template>
  </span>
</template>

<style scoped>
.al {
  color: inherit;
}
.al:hover {
  color: #fff;
  text-decoration: underline;
}
@media (pointer: coarse) {
  .al {
    pointer-events: none; /* on phones the whole row is the button */
  }
}
</style>

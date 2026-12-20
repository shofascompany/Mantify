<script setup>
import { computed } from 'vue';
import { ICONS } from './icons.js';

const props = defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 20 },
});
const icon = computed(() => ICONS[props.name] || ICONS.music);
</script>

<template>
  <svg
    class="icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    :fill="icon.fill ? 'currentColor' : 'none'"
    :fill-rule="icon.fill ? 'evenodd' : undefined"
    :stroke="icon.fill ? 'none' : 'currentColor'"
    :stroke-width="icon.sw || 2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="icon.d" />
  </svg>
</template>

<style scoped>
.icon {
  flex: none;
  display: block;
}
</style>

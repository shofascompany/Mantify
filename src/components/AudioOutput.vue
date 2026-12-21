<script setup>
// The small "where the sound comes out" label in the player: an icon and the device's name, e.g.
// a Bluetooth headphone name, or "Phone speaker". Shows only when the route is known (the Android app).
import { computed } from 'vue';
import Icon from './Icon.vue';
import { audioOutput, outputIcon, outputExternal } from '../store/audioOutput.js';

defineProps({ center: { type: Boolean, default: false } });

const show = computed(() => audioOutput.known && audioOutput.name);
const label = computed(() => audioOutput.name);
</script>

<template>
  <span v-if="show" class="out" :class="{ external: outputExternal(), center }" :title="`Sound is playing on ${label}`">
    <Icon :name="outputIcon()" :size="16" />
    <span class="out-name ellipsis">{{ label }}</span>
  </span>
</template>

<style scoped>
.out {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  max-width: 190px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 600;
}
.out.center {
  justify-content: center;
}
.out.external {
  color: var(--accent);
}
.out .icon {
  flex: none;
}
.out-name {
  min-width: 0;
}
</style>

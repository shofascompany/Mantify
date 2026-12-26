<script setup>
// The small "where the sound comes out" label in the player: an icon and a name. While another of
// your devices plays, that device; otherwise this phone's speaker, headphones or Bluetooth device
// (known in the Android app only). Tap it to change where the music plays.
import { computed } from 'vue';
import Icon from './Icon.vue';
import { audioOutput, outputIcon, outputExternal, openOutputSwitcher } from '../store/audioOutput.js';
import { activeElsewhere } from '../store/devices.js';
import { ui } from '../store/ui.js';

defineProps({ center: { type: Boolean, default: false } });

const there = activeElsewhere;
const name = computed(() => there.value?.name || (audioOutput.known ? audioOutput.name : ''));
const icon = computed(() => (there.value ? (there.value.kind === 'computer' ? 'computer' : there.value.kind) : outputIcon()));
function tap() {
  if (there.value) ui.devices = true;
  else openOutputSwitcher();
}
</script>

<template>
  <button v-if="name" class="out" :class="{ external: there || outputExternal(), center }" :title="`Playing on ${name}`" @click="tap">
    <Icon :name="icon" :size="16" />
    <span class="out-name ellipsis">{{ name }}</span>
  </button>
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

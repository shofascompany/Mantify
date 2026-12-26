<script setup>
// The devices button in the players: opens the device card (DeviceCard.vue). Green while the music
// plays on another of your devices.
import { computed } from 'vue';
import Icon from './Icon.vue';
import { activeElsewhere } from '../store/devices.js';
import { isLoggedIn } from '../store/account.js';
import { accountsReady } from '../lib/supabase.js';
import { ui } from '../store/ui.js';

defineProps({ size: { type: Number, default: 16 } });

const label = computed(() => (activeElsewhere.value ? `Playing on ${activeElsewhere.value.name}` : 'Your devices'));
</script>

<template>
  <button v-if="accountsReady && isLoggedIn" class="icon-btn" :class="{ active: activeElsewhere }" :title="label" :aria-label="label" aria-haspopup="dialog" :aria-expanded="ui.devices" @click="ui.devices = !ui.devices">
    <Icon name="devices" :size="size" />
  </button>
</template>

<style scoped>
.icon-btn.active {
  color: var(--accent);
}
</style>

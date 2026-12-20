<script setup>
import { ref, computed, watch } from 'vue';
import Icon from './Icon.vue';
import { account, isLoggedIn } from '../store/account.js';

const props = defineProps({ size: { type: Number, default: 32 } });
const broken = ref(false);
const user = computed(() => (isLoggedIn.value ? account.user : null));
watch(() => user.value?.picture, () => (broken.value = false));
const initial = computed(() => (user.value?.name || user.value?.email || '?').trim().charAt(0).toUpperCase());
</script>

<template>
  <span class="avatar" :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.45)}px`, background: user ? user.color || '#535353' : '#535353' }">
    <img v-if="user?.picture && !broken" :src="user.picture" alt="" referrerpolicy="no-referrer" @error="broken = true" />
    <template v-else-if="user">{{ initial }}</template>
    <Icon v-else name="user" :size="Math.round(size * 0.55)" />
  </span>
</template>

<style scoped>
.avatar {
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  overflow: hidden;
  color: #000;
  font-weight: 700;
  flex: none;
  user-select: none;
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>

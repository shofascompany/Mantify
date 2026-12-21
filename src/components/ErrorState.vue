<script setup>
// A page that couldn't load, the way Spotify shows it: a clear title, one plain sentence, and a
// "Try again" button. Offline gets its own message (downloads and phone songs still play).
import { computed } from 'vue';
import Icon from './Icon.vue';
import { server } from '../store/net.js';

const props = defineProps({
  title: { type: String, default: 'Something went wrong' },
  message: { type: String, default: '' },
  retry: { type: Function, default: null },
  back: { type: Function, default: null },
  compact: { type: Boolean, default: false },
});
const offline = computed(() => server.checked && !server.online);
const heading = computed(() => (offline.value ? "You're offline" : props.title));
const text = computed(() =>
  offline.value
    ? 'Connect to the internet and try again. Your downloads and the music on your phone still play.'
    : props.message || 'Please try again in a moment.',
);
</script>

<template>
  <div class="err-state" :class="{ compact }" role="alert">
    <span class="es-icon" :class="{ off: offline }"><Icon :name="offline ? 'cloud' : 'alert'" :size="compact ? 26 : 34" /></span>
    <h3 class="es-title">{{ heading }}</h3>
    <p class="es-text">{{ text }}</p>
    <div v-if="retry || back" class="es-actions">
      <button v-if="retry" class="btn btn-white" @click="retry">Try again</button>
      <button v-if="back" class="btn btn-ghost" @click="back">Go back</button>
    </div>
  </div>
</template>

<style scoped>
.err-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 72px 20px 48px;
  max-width: 480px;
  margin: 0 auto;
}
.err-state.compact {
  padding: 40px 16px 24px;
}
.es-icon {
  width: 72px;
  height: 72px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #fff;
  background: radial-gradient(circle at 30% 25%, rgba(255, 255, 255, 0.18), rgba(255, 255, 255, 0.04));
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 0 0 8px rgba(233, 20, 41, 0.12);
  margin-bottom: 20px;
}
.es-icon.off {
  box-shadow: 0 0 0 8px rgba(255, 255, 255, 0.06);
}
.compact .es-icon {
  width: 56px;
  height: 56px;
  margin-bottom: 14px;
}
.es-title {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.01em;
  margin-bottom: 8px;
}
.compact .es-title {
  font-size: 19px;
}
.es-text {
  color: var(--muted);
  font-size: 15px;
  line-height: 1.5;
}
.es-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 24px;
}
</style>

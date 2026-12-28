<script setup>
// The notification that a new version of the app is here. It waits while you are DJing.
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import { update, installUpdate, updateLater } from '../store/update.js';
import { currentTrack } from '../store/player.js';
import { isNative } from '../lib/native.js';

const route = useRoute();
const waiting = computed(() => ['available', 'ready'].includes(update.status) && update.later !== update.version);
const working = computed(() => update.status === 'installing' || (update.asked && update.status === 'downloading'));
const show = computed(() => working.value || (waiting.value && !['dj', 'dj-board'].includes(route.name)));
const percent = computed(() => Math.round(update.progress * 100));
</script>

<template>
  <Transition name="up">
    <section v-if="show" class="up" :class="{ raised: !!currentTrack }" role="status" aria-label="Mantify update">
      <span class="icon"><Icon name="download" :size="20" /></span>
      <div class="grow">
        <template v-if="update.status === 'installing'">
          <h2>Updating Mantify…</h2>
          <p>{{ isNative ? 'Mantify closes when it is done. Open it again and you have the new version.' : 'Mantify closes and opens again by itself.' }}</p>
        </template>
        <template v-else-if="working">
          <h2>Downloading the update… {{ percent }}%</h2>
          <div class="bar"><i :style="{ width: `${percent}%` }"></i></div>
        </template>
        <template v-else>
          <h2>A new version of Mantify is here</h2>
          <p>Version {{ update.version }}. Your music and playlists stay.</p>
          <div class="buttons">
            <button class="btn btn-white btn-sm" @click="installUpdate">{{ isNative ? 'Update' : 'Restart and update' }}</button>
            <button class="btn btn-ghost btn-sm" @click="updateLater">Later</button>
          </div>
        </template>
      </div>
    </section>
  </Transition>
</template>

<style scoped>
.up {
  position: fixed;
  right: 20px;
  bottom: calc(var(--player-h) + 20px);
  z-index: 88; /* above the full player, below menus and dialogs */
  display: flex;
  gap: 14px;
  width: min(380px, calc(100vw - 24px));
  padding: 16px;
  border-radius: 16px;
  background: #1d1d22;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
}
.icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  color: #000;
  background: var(--accent);
}
.grow {
  flex: 1;
  min-width: 0;
}
h2 {
  font-size: 15px;
  font-weight: 700;
}
p {
  margin-top: 3px;
  font-size: 13px;
  line-height: 1.45;
  color: var(--muted);
}
.buttons {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.bar {
  height: 4px;
  margin-top: 12px;
  border-radius: 2px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.15);
}
.bar i {
  display: block;
  height: 100%;
  background: var(--accent);
  transition: width 0.2s;
}
.up-enter-active,
.up-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.up-enter-from,
.up-leave-to {
  opacity: 0;
  transform: translateY(12px);
}
@media (max-width: 899px) {
  .up {
    right: 12px;
    bottom: calc(var(--nav-h) + var(--safe-b) + 12px);
  }
  .up.raised {
    bottom: calc(var(--nav-h) + var(--mini-h) + var(--safe-b) + 16px);
  }
  .btn {
    min-height: 40px;
  }
}
</style>

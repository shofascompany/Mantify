<script setup>
import Icon from './Icon.vue';
import { ui, dismissToast } from '../store/ui.js';
import { currentTrack } from '../store/player.js';

function runAction(t) {
  dismissToast(t.id);
  t.action.run();
}
</script>

<template>
  <div class="toasts" :class="{ raised: !!currentTrack }">
    <TransitionGroup name="toast">
      <div v-for="t in ui.toasts" :key="t.id" class="toast" :class="t.type" :role="t.type === 'error' ? 'alert' : 'status'">
        <Icon v-if="t.type === 'error'" name="alert" :size="18" class="t-icon" />
        <span>{{ t.message }}</span>
        <button v-if="t.action" class="t-action" @click="runAction(t)">{{ t.action.label }}</button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed;
  left: 50%;
  bottom: calc(var(--player-h) + 16px);
  transform: translateX(-50%);
  z-index: 110;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  width: max-content;
  max-width: calc(100vw - 24px);
}
.toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 16px;
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(20px) saturate(160%);
  -webkit-backdrop-filter: blur(20px) saturate(160%);
  color: #000;
  font-weight: 600;
  font-size: 14px;
  padding: 10px 16px;
  border-radius: 12px;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
}
.t-action {
  font-weight: 800;
  color: #117a37;
}
.toast.error {
  background: #e91429;
  color: #fff;
  gap: 10px;
  padding-left: 12px;
}
.toast.error .t-action {
  color: #fff;
  text-decoration: underline;
}
.t-icon {
  flex: none;
}
.toast-enter-active,
.toast-leave-active {
  transition: all 0.2s;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(10px);
}
@media (max-width: 899px) {
  .toasts {
    bottom: calc(var(--nav-h) + var(--safe-b) + 12px);
  }
  .toasts.raised {
    bottom: calc(var(--nav-h) + var(--mini-h) + var(--safe-b) + 16px);
  }
}
</style>

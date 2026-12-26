<script setup>
// Phones: the side menu that slides out when you tap your picture (top left), as in Spotify's
// Android app: you, What's new, Listening history, Settings and privacy. Tap outside, swipe it
// left or press Back to close it.
import { watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from './Icon.vue';
import UserAvatar from './UserAvatar.vue';
import { ui } from '../store/ui.js';
import { account, isLoggedIn } from '../store/account.js';
import { unreadCount } from '../store/artists.js';

const route = useRoute();
const router = useRouter();
watch(() => route.fullPath, () => (ui.drawer = false));

function go(to) {
  ui.drawer = false;
  router.push(to);
}

// Swipe left to close.
let startX = null;
const touchStart = (e) => (startX = e.touches[0].clientX);
function touchEnd(e) {
  if (startX != null && e.changedTouches[0].clientX - startX < -60) ui.drawer = false;
  startX = null;
}
</script>

<template>
  <Transition name="drawer">
    <div v-if="ui.drawer" class="drawer-wrap" @click.self="ui.drawer = false">
      <nav class="drawer" aria-label="Your menu" @touchstart.passive="touchStart" @touchend="touchEnd">
        <button class="me" @click="go('/account')">
          <UserAvatar :size="44" />
          <span class="me-text">
            <span class="me-name ellipsis">{{ isLoggedIn ? account.user.name : 'Mantify' }}</span>
            <span class="me-sub">{{ isLoggedIn ? 'View profile' : 'Log in' }}</span>
          </span>
        </button>
        <div class="line"></div>
        <button class="item" @click="go('/dj')">
          <Icon name="dj" :size="24" />
          <span>DJ</span>
        </button>
        <button class="item" @click="go('/whats-new')">
          <Icon name="bell" :size="24" />
          <span>What's new</span>
          <span v-if="unreadCount" class="dot" :aria-label="`${unreadCount} new`"></span>
        </button>
        <button class="item" @click="go('/recents')">
          <Icon name="clock" :size="24" />
          <span>Listening history</span>
        </button>
        <button class="item" @click="go('/settings')">
          <Icon name="settings" :size="24" />
          <span>Settings and privacy</span>
        </button>
      </nav>
    </div>
  </Transition>
</template>

<style scoped>
.drawer-wrap {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(0, 0, 0, 0.45);
}
.drawer {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: min(84vw, 340px);
  background: linear-gradient(170deg, rgba(40, 40, 46, 0.72), rgba(16, 16, 20, 0.86));
  backdrop-filter: blur(28px) saturate(170%);
  -webkit-backdrop-filter: blur(28px) saturate(170%);
  border-right: 1px solid rgba(255, 255, 255, 0.08);
  padding: calc(16px + var(--safe-t, 0px)) 0 16px;
  display: flex;
  flex-direction: column;
  box-shadow: 8px 0 32px rgba(0, 0, 0, 0.5);
}
.me {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 20px 16px;
  text-align: left;
  min-width: 0;
}
.me-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.me-name {
  font-size: 18px;
  font-weight: 700;
  color: #fff;
}
.me-sub {
  font-size: 13px;
  color: var(--muted);
  margin-top: 2px;
}
.line {
  height: 1px;
  background: rgba(255, 255, 255, 0.1);
  margin: 0 0 8px;
}
.item {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 14px 20px;
  font-size: 16px;
  color: #fff;
  text-align: left;
}
.item:active {
  background: rgba(255, 255, 255, 0.08);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #3d91f4;
  margin-left: -8px;
}
.drawer-enter-active,
.drawer-leave-active {
  transition: background 0.25s;
}
.drawer-enter-active .drawer,
.drawer-leave-active .drawer {
  transition: transform 0.25s ease;
}
.drawer-enter-from,
.drawer-leave-to {
  background: transparent;
}
.drawer-enter-from .drawer,
.drawer-leave-to .drawer {
  transform: translateX(-100%);
}
</style>

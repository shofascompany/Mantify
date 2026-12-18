<script setup>
import { useRouter } from 'vue-router';
import Icon from './Icon.vue';
import { selection, clearSelection } from '../store/selection.js';
import { queueDownloads } from '../store/downloads.js';
import { canReachServer } from '../store/net.js';
import { toast } from '../store/ui.js';
import { plural } from '../lib/format.js';

const router = useRouter();

function downloadAll() {
  const n = queueDownloads(selection.items);
  clearSelection();
  toast(canReachServer.value ? `Downloading ${plural(n, 'song')}, one by one` : `${plural(n, 'song')} queued. They'll download when you're back online.`);
  router.push('/convert');
}
</script>

<template>
  <Transition name="bar">
    <div v-if="selection.items.length" class="selbar">
      <div class="stack">
        <img v-for="it in selection.items.slice(-3)" :key="it.id" :src="it.thumbnail" alt="" referrerpolicy="no-referrer" />
      </div>
      <div class="txt">
        <strong>{{ plural(selection.items.length, 'song') }} selected</strong>
        <span class="muted ellipsis">{{ selection.items[selection.items.length - 1].title }}</span>
      </div>
      <button class="btn btn-ghost clear" @click="clearSelection">Clear</button>
      <button class="btn btn-outline review desktop-only" @click="router.push('/convert')">Review</button>
      <button class="btn btn-primary go" @click="downloadAll"><Icon name="download" :size="18" /> Download all</button>
    </div>
  </Transition>
</template>

<style scoped>
.selbar {
  position: sticky;
  bottom: var(--float-bottom, 16px);
  z-index: 15;
  margin: auto auto 0; /* sits at the bottom of short pages, sticks while scrolling long ones */
  width: 100%;
  max-width: 760px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 10px 10px 14px;
  border-radius: 16px;
  background: rgba(30, 30, 30, 0.96);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid #333;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7);
}
.stack {
  display: flex;
  flex: none;
}
.stack img {
  width: 40px;
  height: 40px;
  object-fit: cover;
  border-radius: 6px;
  border: 2px solid #1e1e1e;
}
.stack img + img {
  margin-left: -18px;
}
.txt {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  font-size: 14px;
}
.txt .muted {
  font-size: 12.5px;
}
.clear {
  padding: 0 10px;
}
.review,
.go {
  height: 40px;
}
.bar-enter-active,
.bar-leave-active {
  transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.2s;
}
.bar-enter-from,
.bar-leave-to {
  transform: translateY(30px);
  opacity: 0;
}
@media (max-width: 899px) {
  .selbar {
    gap: 8px;
  }
  .stack img + img {
    display: none;
  }
  .go {
    padding: 0 14px;
  }
}
</style>

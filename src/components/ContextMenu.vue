<script setup>
import { ref, watch, nextTick } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import { ui, closeMenu } from '../store/ui.js';

const el = ref(null);
const pos = ref({ left: '0px', top: '0px' });

watch(
  () => ui.menu,
  async (m) => {
    if (!m || ui.isMobile) return;
    pos.value = { left: `${m.x}px`, top: `${m.y}px`, visibility: 'hidden' };
    await nextTick();
    const r = el.value.getBoundingClientRect();
    const left = Math.max(8, Math.min(m.x, window.innerWidth - r.width - 8));
    const top = m.y + r.height > window.innerHeight - 8 ? Math.max(8, m.y - r.height) : m.y;
    pos.value = { left: `${left}px`, top: `${top}px` };
  },
);

function choose(item) {
  closeMenu();
  item.run && item.run();
}
</script>

<template>
  <div v-if="ui.menu" class="menu-layer" :class="{ sheet: ui.isMobile }" @click.self="closeMenu" @contextmenu.prevent="closeMenu">
    <div ref="el" class="menu" :style="ui.isMobile ? null : pos" role="menu">
      <div v-if="ui.isMobile && ui.menu.title" class="menu-header">
        <CoverArt v-if="ui.menu.track || ui.menu.playlist" :track="ui.menu.track" :playlist="ui.menu.playlist" class="mh-cover" />
        <div class="mh-text">
          <div class="ellipsis mh-title">{{ ui.menu.title }}</div>
          <div class="ellipsis muted">{{ ui.menu.subtitle }}</div>
        </div>
      </div>
      <template v-for="(item, i) in ui.menu.items" :key="i">
        <hr v-if="item.divider" />
        <button v-else class="item" :class="{ danger: item.danger }" role="menuitem" @click="choose(item)">
          <Icon :name="item.icon || 'music'" :size="ui.isMobile ? 22 : 16" />
          <span>{{ item.label }}</span>
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.menu-layer {
  position: fixed;
  inset: 0;
  z-index: 90;
}
.menu {
  position: fixed;
  min-width: 220px;
  max-width: 320px;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  padding: 4px;
  border-radius: 6px;
  background: #282828;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
  animation: pop 0.12s ease-out;
}
.item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border-radius: 3px;
  font-size: 14px;
  text-align: left;
  color: #e8e8e8;
}
.item:hover {
  background: #3a3a3a;
}
.item.danger {
  color: var(--danger);
}
hr {
  border: 0;
  border-top: 1px solid #3a3a3a;
  margin: 4px 0;
}
@keyframes pop {
  from {
    opacity: 0;
    transform: scale(0.97);
  }
}

/* phone: bottom sheet */
.sheet {
  background: rgba(0, 0, 0, 0.7);
  animation: fade 0.15s;
}
.sheet .menu {
  left: 0;
  right: 0;
  bottom: 0;
  top: auto;
  max-width: none;
  border-radius: 16px 16px 0 0;
  background: #1c1c1c;
  padding: 8px 8px calc(var(--safe-b) + 12px);
  max-height: 80dvh;
  animation: up 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.sheet .item {
  height: 52px;
  font-size: 16px;
  gap: 16px;
}
.menu-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px 14px;
  border-bottom: 1px solid #2c2c2c;
  margin-bottom: 6px;
}
.mh-cover {
  width: 48px;
}
.mh-text {
  min-width: 0;
  flex: 1;
}
.mh-title {
  font-weight: 700;
}
@keyframes up {
  from {
    transform: translateY(100%);
  }
}
@keyframes fade {
  from {
    opacity: 0;
  }
}
</style>

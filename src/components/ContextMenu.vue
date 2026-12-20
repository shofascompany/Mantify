<script setup>
// Right-click / "…" menus. A small menu on desktop, a sheet from the bottom on phones.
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
    if (!el.value) return;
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
const showsHeader = (m) => m.title && (ui.isMobile || (!m.track && !m.playlist));
</script>

<template>
  <div v-if="ui.menu" class="menu-layer" :class="{ sheet: ui.isMobile }" @click.self="closeMenu" @contextmenu.prevent="closeMenu">
    <div ref="el" class="menu" :style="ui.isMobile ? null : pos" role="menu">
      <div v-if="ui.isMobile" class="grip"></div>
      <div v-if="showsHeader(ui.menu)" class="menu-header" :class="{ small: !ui.isMobile }">
        <CoverArt v-if="ui.isMobile && (ui.menu.track || ui.menu.playlist)" :track="ui.menu.track" :playlist="ui.menu.playlist" class="mh-cover" />
        <div class="mh-text">
          <div class="ellipsis mh-title">{{ ui.menu.title }}</div>
          <div v-if="ui.menu.subtitle" class="ellipsis muted mh-sub">{{ ui.menu.subtitle }}</div>
        </div>
      </div>
      <template v-for="(item, i) in ui.menu.items" :key="i">
        <hr v-if="item.divider" />
        <button v-else class="item" :class="{ danger: item.danger, checked: item.checked }" role="menuitem" @click="choose(item)">
          <Icon v-if="item.icon" :name="item.icon" :size="ui.isMobile ? 22 : 16" class="i-icon" />
          <span class="i-text">
            <span class="ellipsis">{{ item.label }}</span>
            <small v-if="item.hint" class="hint">{{ item.hint }}</small>
          </span>
          <Icon v-if="item.checked" name="check" :size="16" class="tick" />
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
  min-width: 200px;
  max-width: 340px;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  padding: 4px;
  border-radius: 4px;
  background: #282828;
  box-shadow: 0 16px 24px rgba(0, 0, 0, 0.3), 0 6px 8px rgba(0, 0, 0, 0.2);
  animation: pop 0.12s ease-out;
}
.item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 40px;
  padding: 6px 8px 6px 12px;
  border-radius: 2px;
  font-size: 14px;
  text-align: left;
  color: rgba(255, 255, 255, 0.9);
}
.item:hover {
  background: #3e3e3e;
  color: #fff;
}
.item.danger {
  color: var(--danger);
}
.item.checked {
  color: var(--accent);
}
.i-icon {
  flex: none;
}
.i-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.hint {
  color: var(--muted);
  font-size: 12px;
  margin-top: 2px;
}
.tick {
  flex: none;
  color: var(--accent);
}
hr {
  border: 0;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  margin: 2px 0;
}
.menu-header.small {
  padding: 8px 12px 6px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}
.menu-header.small .mh-title {
  font-weight: 700;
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
  border-radius: 12px 12px 0 0;
  background: #242424;
  padding: 0 8px calc(var(--safe-b) + 12px);
  max-height: 85dvh;
  animation: up 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.grip {
  width: 36px;
  height: 4px;
  border-radius: 2px;
  background: #5a5a5a;
  margin: 8px auto 4px;
}
.sheet .item {
  min-height: 52px;
  font-size: 16px;
  gap: 16px;
}
.sheet .item:hover {
  background: none;
}
.sheet .item:active {
  background: #333;
}
.menu-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px 14px;
}
.sheet .menu-header {
  border-bottom: 1px solid #333;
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
.mh-sub {
  font-size: 13px;
  margin-top: 2px;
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

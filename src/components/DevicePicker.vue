<script setup>
// Mantify Connect: the device button and list. Shows which device is playing, and lets you control
// another of your devices (play/pause, previous, next) from this one.
import { ref, computed } from 'vue';
import Icon from './Icon.vue';
import { devices, otherDevices, activeDevice, playingElsewhere, refreshDevices, renameThisDevice, deviceName, controlDevice } from '../store/devices.js';
import { isLoggedIn } from '../store/account.js';
import { accountsReady } from '../lib/supabase.js';
import { promptForm, toast } from '../store/ui.js';
import { relativeDate } from '../lib/format.js';

const props = defineProps({ size: { type: Number, default: 16 } });

const open = ref(false);
const kindIcon = (k) => (k === 'phone' ? 'phone' : k === 'tablet' ? 'tablet' : 'computer');

const label = computed(() => {
  const a = activeDevice.value;
  if (!a) return 'Connect to a device';
  return a.isThis ? 'Playing on this device' : `Playing on ${a.name}`;
});
const highlight = computed(() => Boolean(activeDevice.value || playingElsewhere.value));

let timer = null;
function toggle() {
  open.value = !open.value;
  clearInterval(timer);
  if (open.value) {
    refreshDevices();
    timer = setInterval(refreshDevices, 3000); // keep the list live while open
  }
}
function close() {
  open.value = false;
  clearInterval(timer);
}
function statusOf(d) {
  if (d.playing && d.online) return d.title ? `Playing · ${d.title}` : 'Playing';
  if (d.isThis) return 'This device';
  if (d.online) return 'Idle';
  return d.updatedAt ? `Last active ${relativeDate(d.updatedAt)}` : 'Offline';
}
async function rename() {
  const v = await promptForm({ title: 'Rename this device', confirmText: 'Save', fields: [{ key: 'name', label: 'Device name', value: deviceName() }] });
  if (v && v.name.trim()) {
    renameThisDevice(v.name);
    toast('Device renamed');
  }
}
function control(d, action) {
  controlDevice(d.device, action);
  // Nudge the list so the button state catches up quickly.
  setTimeout(refreshDevices, 700);
}
</script>

<template>
  <div v-if="accountsReady && isLoggedIn" class="dp">
    <button class="icon-btn" :class="{ active: highlight }" :title="label" :aria-label="label" aria-haspopup="true" :aria-expanded="open" @click="toggle">
      <Icon name="devices" :size="size" />
    </button>

    <Teleport to="body">
      <div v-if="open" class="dp-scrim" @click="close">
        <div class="dp-panel" role="dialog" aria-label="Devices" @click.stop>
          <header class="dp-head">
            <Icon name="devices" :size="18" />
            <div class="grow">
              <strong>{{ playingElsewhere ? 'Playing on another device' : 'Connect to a device' }}</strong>
              <span class="dp-sub">{{ label }}</span>
            </div>
            <button class="icon-btn" aria-label="Close" @click="close"><Icon name="close" :size="18" /></button>
          </header>

          <ul class="dp-list">
            <li v-for="d in devices" :key="d.device" class="dp-dev" :class="{ on: d.playing && d.online, off: !d.online }">
              <span class="dp-ic"><Icon :name="kindIcon(d.kind)" :size="20" /></span>
              <div class="grow">
                <div class="dp-name">{{ d.name }}<span v-if="d.isThis" class="dp-tag">This device</span></div>
                <div class="dp-status" :class="{ green: d.playing && d.online }"><span v-if="d.playing && d.online" class="dot"></span>{{ statusOf(d) }}</div>
              </div>
              <button v-if="d.isThis" class="icon-btn sm" title="Rename this device" aria-label="Rename this device" @click="rename"><Icon name="edit" :size="15" /></button>
              <!-- controls for another of your devices -->
              <div v-else-if="d.online" class="dp-ctrl">
                <button class="icon-btn sm" :aria-label="`Previous on ${d.name}`" title="Previous" @click="control(d, 'prev')"><Icon name="prev" :size="16" /></button>
                <button class="icon-btn sm" :aria-label="(d.playing ? 'Pause' : 'Play') + ' on ' + d.name" :title="d.playing ? 'Pause' : 'Play'" @click="control(d, d.playing ? 'pause' : 'play')">
                  <Icon :name="d.playing ? 'pause' : 'play'" :size="18" />
                </button>
                <button class="icon-btn sm" :aria-label="`Next on ${d.name}`" title="Next" @click="control(d, 'next')"><Icon name="next" :size="16" /></button>
              </div>
            </li>
          </ul>

          <p class="dp-foot">Play, pause and skip on another of your devices from here. What a device plays is chosen on that device.</p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.dp {
  display: inline-flex;
}
.icon-btn.active {
  color: var(--accent);
}
.sm {
  width: 34px;
  height: 34px;
}
.dp-scrim {
  position: fixed;
  inset: 0;
  z-index: 120;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 16px;
}
.dp-panel {
  width: min(400px, 100%);
  max-height: 72vh;
  overflow: auto;
  background: #282828;
  border: 1px solid var(--glass-edge, rgba(255, 255, 255, 0.1));
  border-radius: 14px;
  box-shadow: 0 16px 50px rgba(0, 0, 0, 0.6);
  padding: 16px;
  animation: dp-in 0.16s ease;
}
@keyframes dp-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.dp-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.dp-head .grow {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.dp-head strong {
  font-size: 15px;
}
.dp-sub {
  font-size: 13px;
  color: var(--muted);
}
.dp-list {
  list-style: none;
  margin: 8px 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dp-dev {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 8px;
  border-radius: 8px;
}
.dp-dev.on {
  background: rgba(30, 215, 96, 0.12);
}
.dp-dev.off {
  opacity: 0.55;
}
.dp-ic {
  width: 40px;
  height: 40px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.08);
}
.dp-dev.on .dp-ic {
  color: var(--accent);
}
.dp-dev .grow {
  min-width: 0;
}
.dp-name {
  font-size: 15px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
}
.dp-tag {
  font-size: 11px;
  font-weight: 700;
  color: var(--accent);
  border: 1px solid currentColor;
  border-radius: 4px;
  padding: 1px 5px;
}
.dp-status {
  font-size: 13px;
  color: var(--muted);
  margin-top: 2px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.dp-status.green {
  color: var(--accent);
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  flex: none;
}
.dp-ctrl {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
.dp-foot {
  font-size: 12px;
  color: var(--muted);
  line-height: 1.4;
  margin-top: 4px;
  padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
@media (min-width: 900px) {
  .dp-scrim {
    align-items: flex-end;
    justify-content: flex-end;
    padding: 0 12px calc(var(--player-h) + 10px);
  }
}
</style>

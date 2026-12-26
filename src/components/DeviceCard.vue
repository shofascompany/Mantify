<script setup>
// The device card: where the music plays now (with its volume), and your other devices. Tap one and
// the music moves there, at the same second. Opened with ui.devices from the players.
import { computed } from 'vue';
import Icon from './Icon.vue';
import EqBars from './EqBars.vue';
import RangeSlider from './RangeSlider.vue';
import { connect, activeElsewhere, otherDevices, moveTo, renameThisDevice, thisDeviceKind } from '../store/devices.js';
import { audioOutput, outputIcon, outputExternal, canSwitchOutput, openOutputSwitcher } from '../store/audioOutput.js';
import { player, currentTrack, setVolume, toggleMute } from '../store/player.js';
import { ui, promptForm } from '../store/ui.js';

const close = () => (ui.devices = false);
const there = activeElsewhere;
const kind = computed(() => there.value?.kind || thisDeviceKind);
const thisName = `This ${thisDeviceKind}`;
const volIcon = computed(() => (player.muted || player.volume === 0 ? 'volume-mute' : player.volume < 0.5 ? 'volume-low' : 'volume'));
const percent = computed(() => Math.round((player.muted ? 0 : player.volume) * 100));
// Headphones or a speaker connected to the device that plays.
const output = computed(() => {
  if (there.value) return there.value.out && there.value.out.type !== 'speaker' ? there.value.out.name : '';
  return outputExternal() ? audioOutput.name : '';
});

function pick(d) {
  moveTo(d.id);
}
async function rename() {
  const v = await promptForm({ title: 'Name this device', confirmText: 'Save', fields: [{ key: 'name', label: 'Name', value: connect.name }] });
  if (v) renameThisDevice(v.name);
}
</script>

<template>
  <Transition name="dc">
    <div v-if="ui.devices" class="dc-scrim" @click="close">
      <section class="dc" role="dialog" aria-label="Your devices" @click.stop>
        <span class="dc-grip" aria-hidden="true"></span>
        <header class="dc-now">
          <span class="dc-badge" :class="{ live: player.playing }"><Icon :name="kind" :size="26" /></span>
          <div class="grow">
            <p class="dc-kicker">{{ player.playing ? 'Playing on' : 'Current device' }}</p>
            <h2 class="ellipsis">{{ there ? there.name : thisName }}</h2>
            <p v-if="currentTrack" class="dc-song ellipsis">{{ currentTrack.title }} · {{ currentTrack.artist }}</p>
          </div>
          <EqBars v-if="player.playing" class="dc-eq" />
          <button class="icon-btn" aria-label="Close" @click="close"><Icon name="close" :size="18" /></button>
        </header>

        <div class="dc-vol">
          <button class="icon-btn" :aria-label="player.muted ? 'Unmute' : 'Mute'" @click="toggleMute"><Icon :name="volIcon" :size="20" /></button>
          <RangeSlider :model-value="player.muted ? 0 : player.volume" live :label="`Volume on ${there ? there.name : 'this device'}`" @update:model-value="setVolume" />
          <span class="dc-pct">{{ percent }}%</span>
        </div>
        <button v-if="!there && canSwitchOutput" class="dc-out" @click="openOutputSwitcher">
          <Icon :name="outputIcon()" :size="18" />
          <span class="grow ellipsis">{{ audioOutput.name || 'Phone speaker' }}</span>
          <span class="dc-change">Change</span>
        </button>
        <p v-else-if="output" class="dc-out still"><Icon name="headphones" :size="18" /><span class="ellipsis">{{ output }}</span></p>

        <template v-if="otherDevices.length">
          <h3>Move the music to</h3>
          <ul>
            <li v-for="d in otherDevices" :key="d.id">
              <button class="dc-dev" :disabled="Boolean(connect.moving)" @click="pick(d)">
                <Icon :name="d.kind" :size="24" />
                <span class="grow ellipsis">{{ d.isThis ? thisName : d.name }}</span>
                <span v-if="connect.moving === d.id" class="dc-spin" role="status" aria-label="Moving the music"></span>
                <Icon v-else name="chevron-right" :size="16" class="dc-go" />
              </button>
            </li>
          </ul>
        </template>
        <p v-else class="dc-empty">
          {{ connect.online ? 'Open Mantify on another phone or computer with this account. It shows up here by itself.' : 'Connecting to your devices…' }}
        </p>

        <footer>
          <span class="ellipsis">Others see this one as “{{ connect.name }}”</span>
          <button class="dc-rename" @click="rename">Rename</button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.dc-scrim {
  position: fixed;
  inset: 0;
  z-index: 95; /* above the full player, below dialogs and messages */
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
.dc {
  width: 100%;
  max-width: 520px;
  max-height: 82vh;
  overflow: auto;
  background: #1f1f22;
  border-radius: 20px 20px 0 0;
  padding: 10px 20px calc(var(--safe-b) + 18px);
  box-shadow: 0 -10px 50px rgba(0, 0, 0, 0.6);
}
.dc-grip {
  display: block;
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.25);
  margin: 0 auto 14px;
}
.grow {
  flex: 1;
  min-width: 0;
  text-align: left;
}
.dc-now {
  display: flex;
  align-items: center;
  gap: 14px;
}
.dc-badge {
  width: 56px;
  height: 56px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 16px;
  color: var(--accent);
  background: rgba(30, 215, 96, 0.14);
}
.dc-kicker {
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
}
.dc-now h2 {
  font-size: 20px;
  line-height: 1.25;
  color: var(--accent);
}
.dc-song {
  font-size: 13px;
  color: var(--muted);
  margin-top: 1px;
}
.dc-eq {
  flex: none;
}
.dc-vol {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 16px 0 6px;
}
.dc-vol .icon-btn {
  margin-left: -8px;
}
.dc-pct {
  width: 40px;
  text-align: right;
  font-size: 13px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.dc-out {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  font-size: 14px;
  font-weight: 600;
}
.dc-out.still {
  color: var(--muted);
}
.dc-change {
  color: var(--accent);
  font-size: 13px;
  font-weight: 700;
}
h3 {
  font-size: 14px;
  margin: 14px 0 4px;
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
}
ul {
  list-style: none;
  margin: 0 -10px;
  padding: 0;
}
.dc-dev {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  min-height: 54px;
  padding: 0 10px;
  border-radius: 10px;
  font-size: 15px;
  font-weight: 600;
  transition: background 0.12s;
}
.dc-dev:hover,
.dc-dev:focus-visible {
  background: rgba(255, 255, 255, 0.08);
}
.dc-dev:active {
  background: rgba(255, 255, 255, 0.13);
}
.dc-go {
  color: var(--muted);
}
.dc-spin {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid rgba(30, 215, 96, 0.25);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}
.dc-empty {
  margin-top: 14px;
  padding: 14px 0 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
  font-size: 14px;
  line-height: 1.45;
  color: var(--muted);
}
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  font-size: 12px;
  color: var(--muted);
}
.dc-rename {
  flex: none;
  min-height: 36px;
  font-weight: 700;
  color: #fff;
}
.dc-enter-active,
.dc-leave-active {
  transition: opacity 0.2s;
}
.dc-enter-active .dc,
.dc-leave-active .dc {
  transition: transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.dc-enter-from,
.dc-leave-to {
  opacity: 0;
}
.dc-enter-from .dc,
.dc-leave-to .dc {
  transform: translateY(40px);
}
@media (min-width: 900px) {
  .dc-scrim {
    background: transparent;
    justify-content: flex-end;
    padding: 0 16px calc(var(--player-h) + 10px);
  }
  .dc {
    width: 370px;
    border-radius: 14px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    padding: 18px 20px 14px;
    box-shadow: 0 16px 60px rgba(0, 0, 0, 0.7);
  }
  .dc-grip {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dc-enter-active .dc,
  .dc-leave-active .dc {
    transition: none;
  }
}
</style>

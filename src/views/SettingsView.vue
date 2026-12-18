<script setup>
import { ref, onMounted } from 'vue';
import Icon from '../components/Icon.vue';
import ToggleSwitch from '../components/ToggleSwitch.vue';
import { settings } from '../store/settings.js';
import { server, checkServer } from '../store/youtube.js';
import { library, clearLibrary } from '../store/library.js';
import { forgetTrack } from '../store/player.js';
import { confirmDialog, toast } from '../store/ui.js';
import { formatBytes, plural } from '../lib/format.js';

const usage = ref(null);
const persisted = ref(null);

async function refresh() {
  checkServer();
  if (navigator.storage?.estimate) usage.value = await navigator.storage.estimate();
  if (navigator.storage?.persisted) persisted.value = await navigator.storage.persisted();
}
onMounted(refresh);

async function askPersist() {
  if (!navigator.storage?.persist) return;
  persisted.value = await navigator.storage.persist();
  toast(persisted.value ? 'Your music is protected from automatic clean-up' : 'The browser said no. Installing Mantify to the home screen can help.');
}

async function wipe() {
  const ok = await confirmDialog({
    title: 'Delete everything?',
    message: `This removes all ${plural(library.tracks.length, 'song')} and ${plural(library.playlists.length, 'playlist')} from Mantify on this device. Copies in your Downloads folder stay.`,
    confirmText: 'Delete everything',
    danger: true,
  });
  if (!ok) return;
  for (const t of [...library.tracks]) forgetTrack(t.id);
  await clearLibrary();
  toast('Library cleared');
  refresh();
}

const shortcuts = [
  ['Space', 'Play / pause'],
  ['← / →', 'Back / forward 5 seconds'],
  ['Shift + ← / →', 'Previous / next song'],
  ['↑ / ↓', 'Volume'],
  ['M', 'Mute'],
  ['S', 'Shuffle'],
];
</script>

<template>
  <div class="page settings">
    <header class="page-header" style="--tint: #262626">
      <h1 class="page-title">Settings</h1>
    </header>

    <section class="group">
      <h2>Downloads</h2>
      <div class="row">
        <div>
          <div class="label">Default MP3 quality</div>
          <div class="muted sub">Higher is better sound but bigger files. 320 kbps is the best MP3 quality.</div>
        </div>
        <div class="segmented">
          <button v-for="b in [128, 192, 256, 320]" :key="b" :class="{ on: settings.bitrate === b }" @click="settings.bitrate = b">{{ b }}</button>
        </div>
      </div>
      <div class="row">
        <div>
          <div class="label">Save MP3s to this device</div>
          <div class="muted sub">Also put each download in your phone's Downloads folder.</div>
        </div>
        <ToggleSwitch v-model="settings.saveToDevice" label="Save to device" />
      </div>
    </section>

    <section class="group">
      <h2>Storage</h2>
      <div class="row">
        <div>
          <div class="label">Music on this device</div>
          <div class="muted sub">
            {{ plural(library.tracks.length, 'song') }}
            <template v-if="usage"> · {{ formatBytes(usage.usage) }} used of {{ formatBytes(usage.quota) }} available to Mantify</template>
          </div>
        </div>
      </div>
      <div class="row">
        <div>
          <div class="label">Protect my music</div>
          <div class="muted sub">Ask the browser not to clear Mantify's songs when space runs low.</div>
        </div>
        <span v-if="persisted" class="pill good"><Icon name="check" :size="14" /> Protected</span>
        <button v-else class="btn btn-outline small" @click="askPersist">Protect</button>
      </div>
      <div class="row">
        <div>
          <div class="label danger-text">Delete all music</div>
          <div class="muted sub">Removes every song and playlist from Mantify on this device.</div>
        </div>
        <button class="btn btn-outline small danger-btn" :disabled="!library.tracks.length && !library.playlists.length" @click="wipe">Delete</button>
      </div>
    </section>

    <section class="group">
      <h2>Server</h2>
      <div class="row">
        <div>
          <div class="label">Mantify server</div>
          <div class="muted sub">
            <template v-if="!server.checked">Checking…</template>
            <template v-else-if="server.ok">Connected · yt-dlp {{ server.ytdlp }} · ffmpeg {{ server.ffmpeg ? 'ready' : 'missing' }}</template>
            <template v-else>Not reachable. Start it on your computer with <code>npm start</code>.</template>
          </div>
        </div>
        <span class="pill" :class="server.ok ? (server.ffmpeg ? 'good' : 'warn') : 'bad'">{{ server.ok ? (server.ffmpeg ? 'Online' : 'No ffmpeg') : 'Offline' }}</span>
      </div>
      <div class="row tip">
        <Icon name="phone" :size="22" />
        <div class="muted sub">
          <strong class="label">Use Mantify on your phone:</strong> connect the phone to the same Wi-Fi as the computer running Mantify, then open the
          “On your phone” address shown in the server window. In the browser menu, choose <em>Add to Home screen</em> to get an app icon.
        </div>
      </div>
    </section>

    <section class="group desktop-only">
      <h2>Keyboard shortcuts</h2>
      <div v-for="[k, d] in shortcuts" :key="k" class="row short">
        <span class="muted">{{ d }}</span>
        <kbd>{{ k }}</kbd>
      </div>
    </section>

    <p class="about muted">
      Mantify 1.0 · Only download music you have the right to use. Downloading from YouTube may be against its Terms of Service.
    </p>
  </div>
</template>

<style scoped>
.group {
  max-width: 760px;
  margin-top: 12px;
  margin-bottom: 28px;
}
.group h2 {
  font-size: 18px;
  font-weight: 800;
  margin-bottom: 8px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 0;
  border-bottom: 1px solid #1a1a1a;
}
.label {
  font-weight: 600;
  color: #fff;
}
.sub {
  font-size: 13px;
  margin-top: 3px;
  line-height: 1.45;
}
.sub code {
  background: #222;
  padding: 1px 6px;
  border-radius: 4px;
}
.small {
  height: 34px;
  padding: 0 16px;
  font-size: 13px;
}
.danger-text {
  color: var(--danger);
}
.danger-btn {
  border-color: var(--danger);
  color: var(--danger);
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 700;
  padding: 5px 12px;
  border-radius: 999px;
  white-space: nowrap;
}
.pill.good {
  background: rgba(181, 123, 255, 0.16);
  color: #d4b5ff;
}
.pill.warn {
  background: rgba(255, 180, 60, 0.15);
  color: #ffc46b;
}
.pill.bad {
  background: rgba(255, 92, 108, 0.15);
  color: #ff8a96;
}
.tip {
  justify-content: flex-start;
  align-items: flex-start;
  color: var(--accent);
}
.short {
  padding: 10px 0;
}
kbd {
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  background: #1f1f1f;
  border: 1px solid #333;
  border-bottom-width: 2px;
  border-radius: 6px;
  padding: 3px 8px;
}
.about {
  font-size: 12.5px;
  max-width: 760px;
  line-height: 1.5;
}
@media (max-width: 899px) {
  .row {
    flex-wrap: wrap;
  }
}
</style>

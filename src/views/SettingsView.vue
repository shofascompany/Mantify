<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import ToggleSwitch from '../components/ToggleSwitch.vue';
import UserAvatar from '../components/UserAvatar.vue';
import { settings } from '../store/settings.js';
import { server, checkServer, onPhone } from '../store/net.js';
import { engine } from '../lib/phoneApi.js';
import { library, onDeviceCount, removeLocalFile } from '../store/library.js';
import { account, isLoggedIn } from '../store/account.js';
import { ui, confirmDialog, toast } from '../store/ui.js';
import { logout } from '../store/actions.js';
import { normalizeAddress } from '../store/serverSetup.js';
import { isNative, APK_URL } from '../lib/native.js';
import { formatBytes, plural } from '../lib/format.js';

const router = useRouter();
const usage = ref(null);
const persisted = ref(null);
const address = ref(settings.apiBase);

async function refresh() {
  checkServer();
  if (navigator.storage?.estimate) usage.value = await navigator.storage.estimate();
  if (navigator.storage?.persisted) persisted.value = await navigator.storage.persisted();
}
onMounted(refresh);

async function askPersist() {
  if (!navigator.storage?.persist) return;
  persisted.value = await navigator.storage.persist();
  toast(persisted.value ? 'Your downloads are protected from automatic clean-up' : 'The browser said no. Adding Mantify to your home screen can help.');
}

async function freeSpace() {
  const ok = await confirmDialog({
    title: 'Remove downloaded files from this device?',
    message: `This frees the space used by ${plural(onDeviceCount.value, 'downloaded song')} on this device.${isLoggedIn.value ? ' They stay in your account and in Downloads, ready to download again.' : ' Songs you imported from this device are kept.'}`,
    confirmText: 'Remove files',
    danger: true,
  });
  if (!ok) return;
  let n = 0;
  for (const t of [...library.tracks]) {
    if (!t.downloaded || t.source === 'device') continue;
    await removeLocalFile(t.id);
    n++;
  }
  toast(`Removed ${plural(n, 'file')} from this device`);
  refresh();
}

async function saveAddress() {
  const raw = address.value.trim();
  const v = raw ? normalizeAddress(raw) : '';
  if (raw && !v) return toast('That address does not look right. Example: 192.168.1.20:5000');
  address.value = v;
  settings.apiBase = v;
  if (v) settings.serverPrompted = true;
  await checkServer();
  if (!v) toast(isNative ? 'Mantify now runs on this phone' : 'Using this page’s own server');
  else toast(server.ok ? 'Connected to your Mantify server' : `Saved, but no Mantify server answered at ${v}`);
}

const shortcuts = [
  ['Space', 'Play / pause'],
  ['← / →', 'Back / forward 5 seconds'],
  ['Shift + ← / →', 'Previous / next song'],
  ['↑ / ↓', 'Volume'],
  ['M', 'Mute'],
  ['S', 'Shuffle / Smart Shuffle'],
  ['R', 'Repeat'],
  ['Ctrl + K', 'Search'],
  ['F / K / J / L', 'Video: full screen / play / back 10 s / forward 10 s'],
];
</script>

<template>
  <div class="page settings">
    <h1 class="page-title title">Settings</h1>

    <!-- Accounts live on a Mantify server: not shown when the app runs on its own on a phone. -->
    <section v-if="!onPhone()" class="group">
      <h2>Account</h2>
      <div class="row">
        <div class="who">
          <UserAvatar :size="40" />
          <div>
            <div class="label">{{ isLoggedIn ? account.user.name : 'Not signed in' }}</div>
            <div class="sub">{{ isLoggedIn ? account.user.email : 'Sign in with your email to keep your music on every device.' }}</div>
          </div>
        </div>
        <button v-if="isLoggedIn" class="btn btn-outline btn-sm" @click="logout">Sign out</button>
        <button v-else class="btn btn-white btn-sm" @click="router.push('/account')">Sign in</button>
      </div>
    </section>

    <section class="group">
      <h2>Downloads</h2>
      <div class="row">
        <div>
          <div class="label">Quality</div>
          <div class="sub">Every download is a 320 kbps MP3 (the best MP3 quality), with cover art and names. Videos play in Mantify at 360p.</div>
        </div>
        <span class="pill good">320 kbps</span>
      </div>
      <div class="row">
        <div>
          <div class="label">Also save MP3 files to this device</div>
          <div class="sub">{{ isNative ? 'Put a copy of each download in the Music/Mantify folder, so other music apps can play it too.' : "Put a copy of each download in this device's Downloads folder." }}</div>
        </div>
        <ToggleSwitch v-model="settings.saveToDevice" label="Also save MP3 files to this device" />
      </div>
    </section>

    <section class="group">
      <h2>Playback</h2>
      <div class="row">
        <div>
          <div class="label">Autoplay</div>
          <div class="sub">When your music ends, keep listening to similar songs.</div>
        </div>
        <ToggleSwitch v-model="settings.autoplay" label="Autoplay" />
      </div>
      <div class="row">
        <div>
          <div class="label">Equalizer, speed and sleep timer</div>
          <div class="sub">Open Sound from the player while a song plays.</div>
        </div>
        <button class="btn btn-outline btn-sm desktop-only" @click="ui.panel = 'sound'">Open</button>
      </div>
    </section>

    <section class="group">
      <h2>Storage</h2>
      <div class="row">
        <div>
          <div class="label">Downloads on this device</div>
          <div class="sub">
            {{ plural(onDeviceCount, 'song') }}
            <template v-if="usage"> · {{ formatBytes(usage.usage) }} used of {{ formatBytes(usage.quota) }} available to Mantify</template>
          </div>
        </div>
        <button class="btn btn-outline btn-sm" :disabled="!onDeviceCount" @click="freeSpace">Free up space</button>
      </div>
      <div v-if="!isNative" class="row">
        <div>
          <div class="label">Protect my downloads</div>
          <div class="sub">Ask the browser not to clear Mantify's songs when space runs low.</div>
        </div>
        <span v-if="persisted" class="pill good"><Icon name="check" :size="14" /> Protected</span>
        <button v-else class="btn btn-outline btn-sm" @click="askPersist">Protect</button>
      </div>
    </section>

    <section class="group">
      <h2>Server</h2>
      <div v-if="onPhone()" class="row">
        <div>
          <div class="label">Mantify on this phone</div>
          <div class="sub">
            <template v-if="!server.checked">Starting…</template>
            <template v-else-if="server.ok">Searching, playing and downloading all run on this phone, on Wi-Fi or mobile data. No computer needed.</template>
            <template v-else-if="!server.online">You're offline. Downloaded songs still play.</template>
            <template v-else>{{ engine.error || 'Starting…' }}</template>
          </div>
        </div>
        <span class="pill" :class="server.ok ? 'good' : 'bad'">{{ server.ok ? 'Ready' : server.online ? 'Starting' : 'Offline' }}</span>
      </div>
      <div v-else class="row">
        <div>
          <div class="label">Mantify server</div>
          <div class="sub">
            <template v-if="!server.checked">Checking…</template>
            <template v-else-if="server.ok">Connected{{ server.ffmpeg ? '' : ' · ffmpeg is missing, so downloads will fail until it is installed' }}</template>
            <template v-else>Not reachable. Start it on your computer with <code>npm start</code>{{ isNative ? ', or clear the address below to run everything on this phone' : '' }}.</template>
          </div>
        </div>
        <span class="pill" :class="server.ok ? (server.ffmpeg ? 'good' : 'warn') : 'bad'">{{ server.ok ? (server.ffmpeg ? 'Online' : 'No ffmpeg') : 'Offline' }}</span>
      </div>
      <div class="row col">
        <div>
          <div class="label">{{ isNative ? 'Use a computer instead (optional)' : 'Server address' }}</div>
          <div class="sub">
            {{ isNative ? 'Leave this empty to run everything on this phone. To use the Mantify server on a computer instead, type the address it shows, like 192.168.1.20:5000.' : "Leave empty to use the address this page was opened from. Change it if your computer's address changed." }}
          </div>
        </div>
        <form class="addr" @submit.prevent="saveAddress">
          <input v-model="address" class="input filled" :placeholder="isNative ? '192.168.1.20:5000' : 'e.g. https://192.168.1.20:5443'" inputmode="url" autocapitalize="off" spellcheck="false" />
          <button class="btn btn-white btn-sm" type="submit">Save</button>
        </form>
      </div>
      <div v-if="!isNative" class="row">
        <div>
          <div class="label"><Icon name="phone" :size="16" /> Android app</div>
          <div class="sub">Install Mantify on an Android phone. It works on its own, on Wi-Fi or mobile data, and plays in the background and on the lock screen.</div>
        </div>
        <a class="btn btn-outline btn-sm" :href="APK_URL" rel="noopener">Get the app</a>
      </div>
      <div v-if="!isNative && (server.urls?.https?.length || server.urls?.http?.length > 1)" class="row col">
        <div>
          <div class="label"><Icon name="phone" :size="16" /> Use Mantify on your phone</div>
          <div class="sub">Connect the phone to the same Wi-Fi, open one of these addresses, then choose “Add to Home screen”. First time? Open <code>/phone</code> on the computer's address for the quick setup.</div>
        </div>
        <ul class="urls">
          <li v-for="u in server.urls.https.length ? server.urls.https : server.urls.http.slice(1)" :key="u"><code>{{ u }}</code></li>
        </ul>
      </div>
    </section>

    <section class="group desktop-only">
      <h2>Keyboard shortcuts</h2>
      <div v-for="[k, d] in shortcuts" :key="k" class="row short">
        <span class="sub">{{ d }}</span>
        <kbd>{{ k }}</kbd>
      </div>
    </section>

    <p class="about">Mantify · Only download music you have the right to use.</p>
  </div>
</template>

<style scoped>
.settings {
  padding-top: 32px;
  max-width: 820px;
}
.title {
  margin: 40px 0 16px;
}
.group {
  margin: 24px 0 32px;
}
.group h2 {
  font-size: 16px;
  font-weight: 700;
  margin-bottom: 4px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 0;
}
.row.col {
  flex-direction: column;
  align-items: stretch;
}
.row.short {
  padding: 8px 0;
}
.who {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.label {
  font-size: 15px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.sub {
  color: var(--muted);
  font-size: 14px;
  margin-top: 3px;
  line-height: 1.45;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}
.pill.good {
  background: rgba(30, 215, 96, 0.15);
  color: var(--accent);
}
.pill.warn {
  background: rgba(255, 196, 0, 0.15);
  color: #ffd27a;
}
.pill.bad {
  background: rgba(255, 92, 108, 0.15);
  color: #ff8a96;
}
.addr {
  display: flex;
  gap: 8px;
}
.scan {
  align-self: flex-start;
  gap: 8px;
}
.urls {
  margin: 0;
  padding-left: 18px;
  color: var(--muted);
}
.urls li {
  margin: 4px 0;
}
code,
kbd {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 13px;
}
kbd {
  background: #2a2a2a;
  border-radius: 4px;
  padding: 3px 8px;
  white-space: nowrap;
}
.about {
  color: var(--dim);
  font-size: 13px;
  margin: 32px 0;
}
@media (max-width: 899px) {
  .settings {
    padding-top: calc(56px + var(--safe-t));
  }
  .title {
    margin: 8px 0;
    font-size: 28px;
  }
}
</style>

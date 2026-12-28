<script setup>
// Settings, grouped like the phone app: your profile, playback, downloads, the music on this phone,
// storage, Wrapped and about. Mantify connects by itself (to its own engine in the Android app, to
// the server it was opened from on a computer), so there is nothing to set up.
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import ToggleSwitch from '../components/ToggleSwitch.vue';
import UserAvatar from '../components/UserAvatar.vue';
import { settings } from '../store/settings.js';
import { songStore, refreshSongStore, clearSongStore } from '../store/songStore.js';
import { canMakeWrapped } from '../store/stats.js';
import { library, onDeviceCount, phoneTracks, removeLocalFile } from '../store/library.js';
import { account, isLoggedIn } from '../store/account.js';
import { ui, confirmDialog, toast } from '../store/ui.js';
import { logout } from '../store/actions.js';
import { phoneMusic, allowPhoneMusic, scanPhone } from '../store/phoneMusic.js';
import { isNative, desktop, APK_URL, WINDOWS_URL } from '../lib/native.js';
import { update, checkNow, installUpdate } from '../store/update.js';
import { plural } from '../lib/format.js';
import pkg from '../../package.json';

const router = useRouter();
const version = computed(() => update.current || pkg.version);
const onWindows = !isNative && !desktop && /Windows/.test(navigator.userAgent);

async function freeSpace() {
  const ok = await confirmDialog({
    title: 'Remove downloaded songs from this device?',
    message: `This frees the space used by ${plural(onDeviceCount.value, 'downloaded song')}. They stay in Downloads, ready to download again.`,
    confirmText: 'Remove',
    danger: true,
  });
  if (!ok) return;
  let n = 0;
  for (const t of [...library.tracks]) {
    if (!t.downloaded || t.source === 'device') continue;
    await removeLocalFile(t.id);
    n++;
  }
  toast(`Removed ${plural(n, 'song')} from this device`);
}

async function lookAgain() {
  await scanPhone();
  toast(phoneMusic.error || `${plural(phoneTracks.value.length, 'song')} on this phone`);
}

onMounted(() => refreshSongStore().catch(() => {}));
async function clearCached() {
  const ok = await confirmDialog({
    title: 'Clear instant-play songs?',
    message: 'This removes the songs Mantify kept automatically so they played instantly and offline. Your downloads and playlists are not touched. Your songs are loaded again the next time you open Mantify.',
    confirmText: 'Clear',
    danger: true,
  });
  if (!ok) return;
  await clearSongStore();
  toast('Instant-play songs cleared');
}
</script>

<template>
  <div class="page settings">
    <h1 class="page-title title">Settings</h1>

    <!-- profile -->
    <router-link v-if="isLoggedIn" to="/account" class="card profile">
      <UserAvatar :size="56" />
      <div class="grow">
        <div class="p-name ellipsis">{{ account.user.name }}</div>
        <div class="sub ellipsis">View profile</div>
      </div>
      <Icon name="chevron-right" :size="20" class="chev" />
    </router-link>
    <div v-else class="card profile guest">
      <UserAvatar :size="56" />
      <div class="grow">
        <div class="p-name">You're listening as a guest</div>
        <div class="sub">Log in to download songs, get your Wrapped and keep your music on all your devices.</div>
      </div>
      <button class="btn btn-white btn-sm" @click="router.push('/account')">Log in</button>
    </div>

    <h2 class="group-title">Playback</h2>
    <div class="card">
      <div class="row">
        <div class="grow">
          <div class="label">Autoplay</div>
          <div class="sub">When your music ends, keep listening to similar songs.</div>
        </div>
        <ToggleSwitch v-model="settings.autoplay" label="Autoplay" />
      </div>
      <button class="row link-row desktop-only" @click="ui.panel = 'sound'">
        <div class="grow">
          <div class="label">Equalizer, speed and sleep timer</div>
          <div class="sub">Shape the sound of every song.</div>
        </div>
        <Icon name="chevron-right" :size="20" class="chev" />
      </button>
    </div>

    <h2 class="group-title">Downloads</h2>
    <div class="card">
      <div class="row">
        <div class="grow">
          <div class="label">Save MP3 copies {{ isNative ? 'to Music' : 'to this device' }}</div>
          <div class="sub">{{ isNative ? 'Other music apps can play your downloads too (Music/Mantify folder).' : "A copy of each download goes to this device's Downloads folder." }}</div>
        </div>
        <ToggleSwitch v-model="settings.saveToDevice" label="Save MP3 copies" />
      </div>
      <div class="row">
        <div class="grow">
          <div class="label">Downloaded songs</div>
          <div class="sub">{{ plural(onDeviceCount, 'song') }} on this device</div>
        </div>
        <button class="btn btn-outline btn-sm" :disabled="!onDeviceCount" @click="freeSpace">Free up space</button>
      </div>
    </div>

    <h2 class="group-title">Instant play &amp; offline</h2>
    <div class="card">
      <div class="row">
        <div class="grow">
          <div class="label">Your songs, ready to play</div>
          <div class="sub">
            Liked Songs, your playlists and what you play most load onto this device by themselves over Wi-Fi, so they start at once and work offline.
            <template v-if="songStore.total">{{ songStore.ready }} of {{ plural(songStore.total, 'song') }} ready.</template>
            <template v-if="songStore.full && songStore.ready < songStore.total"> The space for them is full.</template>
          </div>
        </div>
        <button class="btn btn-outline btn-sm" @click="clearCached">Clear</button>
      </div>
    </div>

    <template v-if="phoneMusic.supported">
      <h2 class="group-title">Music on this phone</h2>
      <div class="card">
        <div class="row">
          <div class="grow">
            <div class="label">Songs on this phone</div>
            <div class="sub">
              <template v-if="phoneMusic.access === 'granted'">{{ plural(phoneTracks.length, 'song') }} · new songs show up by themselves. Voice notes and chat audio are left out.</template>
              <template v-else>Allow Mantify to use your music to play every song on this phone.</template>
            </div>
          </div>
          <button v-if="phoneMusic.access === 'granted'" class="btn btn-outline btn-sm" :disabled="phoneMusic.scanning" @click="lookAgain">{{ phoneMusic.scanning ? 'Looking…' : 'Look again' }}</button>
          <button v-else class="btn btn-white btn-sm" @click="allowPhoneMusic">{{ phoneMusic.access === 'denied' ? 'Open settings' : 'Allow' }}</button>
        </div>
      </div>
    </template>

    <h2 class="group-title">For you</h2>
    <div class="card">
      <router-link v-if="canMakeWrapped" to="/wrapped" class="row link-row">
        <span class="w-badge" aria-hidden="true">W</span>
        <div class="grow">
          <div class="label">Your Wrapped</div>
          <div class="sub">Your year in music: top songs, artists, genres and minutes.</div>
        </div>
        <Icon name="chevron-right" :size="20" class="chev" />
      </router-link>
      <router-link to="/my-playlists" class="row link-row">
        <Icon name="refresh" :size="22" class="row-ic" />
        <div class="grow">
          <div class="label">Bring your playlists</div>
          <div class="sub">Add the playlists you made in another music app.</div>
        </div>
        <Icon name="chevron-right" :size="20" class="chev" />
      </router-link>
      <router-link to="/recents" class="row link-row">
        <Icon name="clock" :size="22" class="row-ic" />
        <div class="grow">
          <div class="label">Listening history</div>
          <div class="sub">Everything you played recently.</div>
        </div>
        <Icon name="chevron-right" :size="20" class="chev" />
      </router-link>
    </div>

    <h2 class="group-title">About</h2>
    <div class="card">
      <div class="row">
        <div class="grow">
          <div class="label">Mantify</div>
          <div class="sub">
            Version {{ version }}
            <template v-if="update.status === 'downloading'"> · downloading {{ update.version }} ({{ Math.round(update.progress * 100) }}%)</template>
            <template v-else-if="update.status !== 'none'"> · {{ update.version }} is here</template>
          </div>
        </div>
        <template v-if="update.supported">
          <button v-if="['available', 'ready'].includes(update.status)" class="btn btn-white btn-sm" @click="installUpdate">Update</button>
          <button v-else class="btn btn-outline btn-sm" :disabled="update.checking || update.status !== 'none'" @click="checkNow">{{ update.checking ? 'Looking…' : 'Check for updates' }}</button>
        </template>
      </div>
      <a v-if="onWindows" class="row link-row" :href="WINDOWS_URL" rel="noopener">
        <Icon name="computer" :size="22" class="row-ic" />
        <div class="grow">
          <div class="label">Get the Windows app</div>
          <div class="sub">Mantify in a window of its own. It keeps itself up to date.</div>
        </div>
        <Icon name="chevron-right" :size="20" class="chev" />
      </a>
      <a v-if="!isNative" class="row link-row" :href="APK_URL" rel="noopener" :target="desktop ? '_blank' : null">
        <Icon name="phone" :size="22" class="row-ic" />
        <div class="grow">
          <div class="label">Get the Android app</div>
          <div class="sub">Works on its own, on Wi-Fi or mobile data, with your phone's music too.</div>
        </div>
        <Icon name="chevron-right" :size="20" class="chev" />
      </a>
      <div class="row">
        <div class="sub">Only download music you have the right to use.</div>
      </div>
    </div>

    <button v-if="isLoggedIn" class="btn btn-outline signout" @click="logout"><Icon name="logout" :size="16" /> Log out</button>
  </div>
</template>

<style scoped>
.settings {
  padding-top: 32px;
  max-width: 760px;
}
.title {
  margin: 40px 0 20px;
}
.group-title {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--muted);
  margin: 28px 4px 10px;
}
.card {
  display: block;
  border-radius: 16px;
  background: var(--glass);
  border: 1px solid var(--glass-edge);
  box-shadow: var(--glass-shine);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  overflow: hidden;
}
.profile {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
}
a.profile:active,
.link-row:active {
  background: rgba(255, 255, 255, 0.06);
}
.p-name {
  font-size: 18px;
  font-weight: 700;
}
.row {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  padding: 14px 16px;
  text-align: left;
  min-height: 64px;
}
.row + .row {
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.link-row:hover {
  background: rgba(255, 255, 255, 0.04);
}
.grow {
  flex: 1;
  min-width: 0;
}
.label {
  font-size: 15px;
  font-weight: 600;
}
.sub {
  color: var(--muted);
  font-size: 13px;
  margin-top: 3px;
  line-height: 1.45;
}
.chev,
.row-ic {
  color: var(--muted);
  flex: none;
}
.pill {
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  background: rgba(30, 215, 96, 0.15);
  color: var(--accent);
}
.w-badge {
  width: 22px;
  height: 22px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: linear-gradient(135deg, #ff4632, #f037a5 55%, #a238ff);
  font-size: 13px;
  font-weight: 900;
}
.signout {
  display: flex;
  margin: 32px auto 16px;
}
@media (max-width: 899px) {
  .settings {
    padding-top: calc(56px + var(--safe-t));
  }
  .title {
    margin: 8px 0 16px;
    font-size: 28px;
  }
}
@media (max-width: 480px) {
  .guest {
    flex-wrap: wrap;
  }
  .guest .grow {
    flex: 1 1 60%;
  }
  .guest .btn {
    width: 100%;
    min-height: 44px;
  }
}
</style>

<script setup>
// Your Spotify playlists: connect once, and the ones you made there are copied into Your Library, new
// ones too (store/spotify.js).
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { spotify, syncSpotify, disconnectSpotify, spotifyReturned, missingSongs } from '../store/spotify.js';
import { spotifyReady, spotifyAllowedHere, openSpotifyLogin, isSpotifyReturn } from '../lib/spotify.js';
import { isNative } from '../lib/native.js';
import { library } from '../store/library.js';
import { isLoggedIn } from '../store/account.js';
import { toastError } from '../store/ui.js';
import { plural, relativeDate } from '../lib/format.js';

const router = useRouter();
const lists = computed(() => library.playlists.filter((p) => p.origin?.type === 'spotify'));
const missing = computed(missingSongs);

const connect = () => openSpotifyLogin().catch((e) => toastError(e.message));
onMounted(async () => {
  if (isNative || !isSpotifyReturn(location.href)) return;
  try {
    await spotifyReturned(location.href);
  } catch (e) {
    toastError(e.message);
  }
  if (isSpotifyReturn(location.href)) router.replace('/my-playlists');
});
</script>

<template>
  <div class="page sp">
    <h1 class="page-title">Bring your playlists</h1>
    <p class="muted lead">Connect once and the playlists you made in your other music app are added to Your Library. New playlists and songs you add there later arrive by themselves.</p>

    <p v-if="!spotifyReady" class="glass-card box">This isn't switched on in this copy of Mantify yet.</p>
    <div v-else-if="!isLoggedIn" class="glass-card box">
      <p>Log in to Mantify first, so your playlists are saved in your account.</p>
      <router-link :to="{ path: '/account', query: { next: '/my-playlists' } }" class="btn btn-white btn-sm">Log in</router-link>
    </div>
    <p v-else-if="!spotifyAllowedHere" class="glass-card box">Connect in the Mantify app on your phone, or on the computer Mantify runs on. The playlists then show up here too.</p>
    <div v-else-if="!spotify.connected" class="glass-card box">
      <p>Mantify only reads your playlists. It can't change anything in the other app.</p>
      <button class="btn btn-primary" @click="connect">Connect</button>
      <p v-if="spotify.error" class="err">{{ spotify.error }}</p>
    </div>
    <div v-else class="glass-card box">
      <p v-if="spotify.busy" class="now">
        <span class="spinner"></span>
        <template v-if="spotify.total">Adding “{{ spotify.now }}”: {{ spotify.done }} of {{ plural(spotify.total, 'song') }}</template>
        <template v-else>Looking at your playlists…</template>
      </p>
      <p v-else-if="spotify.error" class="err">{{ spotify.error }}</p>
      <p v-else>Connected.<template v-if="spotify.lastAt"> Last checked {{ relativeDate(spotify.lastAt) }}.</template></p>
      <div class="btns">
        <button class="btn btn-white btn-sm" :disabled="spotify.busy" @click="syncSpotify({ manual: true })">Check now</button>
        <button class="btn btn-outline btn-sm" @click="disconnectSpotify">Disconnect</button>
      </div>
      <p class="muted small">Only playlists you made yourself can be added, not ones made by the other app or other people.</p>
    </div>

    <section v-if="lists.length" class="section">
      <div class="section-head"><h2 class="section-title">Added playlists</h2></div>
      <router-link v-for="p in lists" :key="p.id" :to="`/playlist/${p.id}`" class="row">
        <strong class="ellipsis">{{ p.name }}</strong>
        <span class="muted">{{ plural(p.trackIds.length, 'song') }}</span>
      </router-link>
      <p v-if="missing" class="muted small">{{ plural(missing, 'song') }} couldn't be found in Mantify's catalog and {{ missing === 1 ? 'was' : 'were' }} left out.</p>
    </section>
  </div>
</template>

<style scoped>
.sp {
  padding-top: 24px;
  max-width: 720px;
}
.lead {
  margin: 8px 0 20px;
  line-height: 1.5;
}
.box {
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 14px;
  line-height: 1.5;
}
.btns {
  display: flex;
  gap: 8px;
}
.now {
  display: flex;
  align-items: center;
  gap: 12px;
}
.err {
  color: #ff8a96;
}
.small {
  font-size: 13px;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}
@media (max-width: 899px) {
  .sp {
    padding-top: calc(64px + var(--safe-t));
  }
}
</style>

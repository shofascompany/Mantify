<script setup>
// Ready-made playlists: the catalog's own playlists by style and mood. Tap one to open it, or the plus
// to save it to Your Library. A section is loaded when it comes into view.
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import MediaCard from '../components/MediaCard.vue';
import { searchCatalog, getRemotePlaylist } from '../store/catalog.js';
import { canReachServer } from '../store/net.js';
import { findPlaylistByOrigin } from '../store/library.js';
import { player, playTracks, toggle } from '../store/player.js';
import { saveRemotePlaylist, openItemMenu } from '../store/actions.js';
import { toast, toastError } from '../store/ui.js';
import { plural } from '../lib/format.js';
import { playlistsFor } from '../lib/calendar.js';

const router = useRouter();
const SECTIONS = [
  ...playlistsFor().lists.map((l) => [l.title, l.q]), // today's come first
  ['Top hits', 'top hits playlist'],
  ['Amapiano', 'amapiano playlist'],
  ['Afrobeats', 'afrobeats playlist'],
  ['Gospel & worship', 'gospel worship playlist'],
  ['Hip-Hop & Rap', 'hip hop rap playlist'],
  ['R&B', 'r&b playlist'],
  ['Dancehall & reggae', 'dancehall reggae playlist'],
  ['Workout', 'workout playlist'],
  ['Chill', 'chill playlist'],
  ['Party', 'party playlist'],
  ['Love songs', 'love songs playlist'],
  ['Focus & study', 'focus study playlist'],
  ['Sleep', 'sleep music playlist'],
  ['Throwbacks', '2000s throwback hits playlist'],
].map(([title, q]) => reactive({ title, q, items: [], state: 'waiting' })); // waiting | loading | done | error

async function load(s) {
  if (s.state === 'loading' || s.state === 'done' || !canReachServer.value) return;
  s.state = 'loading';
  try {
    s.items = (await searchCatalog('playlists', s.q)).filter((p) => p.id).slice(0, 18);
    s.state = 'done';
  } catch {
    s.state = 'error';
  }
}

const page = ref(null);
let seen = null;
onMounted(() => {
  seen = new IntersectionObserver((list) => list.forEach((e) => e.isIntersecting && load(SECTIONS[Number(e.target.dataset.i)])), { rootMargin: '300px' });
  page.value.querySelectorAll('[data-i]').forEach((el) => seen.observe(el));
});
onBeforeUnmount(() => seen?.disconnect());

const saving = reactive(new Set());
/** Saves it once; tapping again opens it in Your Library. */
async function save(p) {
  const mine = findPlaylistByOrigin(p.id);
  if (mine) return router.push(`/playlist/${mine.id}`);
  if (saving.has(p.id)) return;
  saving.add(p.id);
  try {
    await saveRemotePlaylist(await getRemotePlaylist(p.id));
  } catch (e) {
    toastError(e.message);
  } finally {
    saving.delete(p.id);
  }
}
const isPlaying = (p) => player.playing && player.context?.type === 'remote' && player.context.id === p.id;
async function play(p) {
  if (isPlaying(p)) return toggle();
  try {
    const list = await getRemotePlaylist(p.id);
    if (!list.items.length) return toast('This playlist is empty.');
    playTracks(list.items, 0, { type: 'remote', id: p.id, name: list.title });
  } catch (e) {
    toastError(e.message);
  }
}
</script>

<template>
  <div ref="page" class="page ready">
    <h1 class="page-title">Ready-made playlists</h1>
    <p class="muted lead">Pick one and press play, or tap + to keep it in Your Library.</p>
    <p v-if="!canReachServer" class="muted">Playlists show up here when you're online.</p>

    <section v-for="(s, i) in SECTIONS" v-show="s.state !== 'done' || s.items.length" :key="s.q" :data-i="i" class="section">
      <div class="section-head"><h2 class="section-title">{{ s.title }}</h2></div>
      <button v-if="s.state === 'error'" class="btn btn-outline btn-sm" @click="load(s)">Try again</button>
      <div v-else-if="!s.items.length" class="shelf"><div v-for="n in 6" :key="n" class="skeleton sk-card"></div></div>
      <div v-else class="shelf">
        <MediaCard
          v-for="p in s.items"
          :key="p.id"
          :title="p.title"
          :subtitle="[p.owner, p.count ? plural(p.count, 'song') : ''].filter(Boolean).join(' · ')"
          :src="p.thumbnail"
          :playing="isPlaying(p)"
          :follow="Boolean(findPlaylistByOrigin(p.id))"
          :follow-words="['Save to Your Library', 'Saved. Open in Your Library']"
          @open="router.push(`/list/${p.id}`)"
          @play="play(p)"
          @menu="openItemMenu($event, p)"
          @follow="save(p)"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.ready {
  padding-top: 24px;
}
.lead {
  margin: 6px 0 20px;
}
.sk-card {
  height: 220px;
}
@media (max-width: 899px) {
  .ready {
    padding-top: calc(64px + var(--safe-t));
  }
}
</style>

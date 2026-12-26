<script setup>
// Home: playlists that suit today (Christmas, Easter, Sunday gospel, Friday party...), from lib/calendar.js.
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import MediaCard from './MediaCard.vue';
import { playlistsFor } from '../lib/calendar.js';
import { searchCatalog, getRemotePlaylist } from '../store/catalog.js';
import { canReachServer } from '../store/net.js';
import { player, playTracks, toggle } from '../store/player.js';
import { openItemMenu } from '../store/actions.js';
import { toast, toastError } from '../store/ui.js';
import { plural } from '../lib/format.js';

const router = useRouter();
const day = ref(new Date().toDateString()); // the app may stay open past midnight
const today = computed(() => playlistsFor(new Date(day.value)));
const found = ref({});

async function load() {
  if (!canReachServer.value) return;
  for (const l of today.value.lists) {
    if (found.value[l.key]?.length) continue;
    try {
      found.value[l.key] = (await searchCatalog('playlists', l.q)).filter((p) => p.id).slice(0, 14);
    } catch {}
  }
}
watch([canReachServer, day], load, { immediate: true });
const check = () => !document.hidden && (day.value = new Date().toDateString());
onMounted(() => document.addEventListener('visibilitychange', check));
onBeforeUnmount(() => document.removeEventListener('visibilitychange', check));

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
  <template v-for="(l, i) in today.lists" :key="l.key">
    <section v-if="found[l.key]?.length" class="section">
      <div class="section-head">
        <h2 class="section-title"><small v-if="!i" class="day">{{ today.title }}</small>{{ l.title }}</h2>
        <router-link v-if="!i" to="/ready-made" class="section-link">Show all</router-link>
      </div>
      <div class="shelf">
        <MediaCard
          v-for="p in found[l.key]"
          :key="p.id"
          :title="p.title"
          :subtitle="[p.owner, p.count ? plural(p.count, 'song') : ''].filter(Boolean).join(' · ')"
          :src="p.thumbnail"
          :playing="isPlaying(p)"
          @open="router.push(`/list/${p.id}`)"
          @play="play(p)"
          @menu="openItemMenu($event, p)"
        />
      </div>
    </section>
  </template>
</template>

<style scoped>
.day {
  display: block;
  color: var(--accent);
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 2px;
}
</style>

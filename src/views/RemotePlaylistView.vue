<script setup>
// A playlist from the catalog. Play it right away (streams), save it to Your Library without
// downloading anything, or download all of it.
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import TrackList from '../components/TrackList.vue';
import PlayButton from '../components/PlayButton.vue';
import { getRemotePlaylist } from '../store/catalog.js';
import { getTrack, trackFromItem, webId, findPlaylistByOrigin, tracksFor } from '../store/library.js';
import { player, currentTrack, playTracks, shufflePlay, idsFor, toggle, toggleShuffle } from '../store/player.js';
import { canReachServer } from '../store/net.js';
import { toast } from '../store/ui.js';
import { saveRemotePlaylist, downloadAll, removePlaylist } from '../store/actions.js';
import { usePageTop } from '../lib/pageTop.js';
import { prepareFirstSongs } from '../lib/intent.js';
import { plural, formatTotal } from '../lib/format.js';

const props = defineProps({ listId: { type: String, required: true } });
const router = useRouter();

const remote = ref(null);
const loading = ref(false);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    remote.value = await getRemotePlaylist(props.listId);
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
watch(
  () => props.listId,
  () => {
    remote.value = null;
    load();
  },
  { immediate: true },
);

const tracks = computed(() => (remote.value ? remote.value.items.map((r) => getTrack(webId(r.id)) || trackFromItem(r)) : []));
const saved = computed(() => findPlaylistByOrigin(props.listId));
const ctx = computed(() => ({ type: 'remote', id: props.listId, name: remote.value?.title || 'Playlist' }));
const total = computed(() => tracks.value.reduce((s, t) => s + (t.duration || 0), 0));
const color = computed(() => tracks.value.find((t) => t.color)?.color || '#3e3e5e');
const playingHere = computed(() => player.context?.type === 'remote' && player.context.id === props.listId && !!currentTrack.value);

function playAll() {
  if (playingHere.value) return toggle();
  if (tracks.value.length) playTracks(remote.value.items, 0, ctx.value);
}
function shuffleAll() {
  if (playingHere.value) return toggleShuffle();
  if (tracks.value.length) shufflePlay(idsFor(remote.value.items), ctx.value);
}
prepareFirstSongs(() => tracks.value);
usePageTop(() => ({ title: remote.value?.title || '', color: color.value, play: tracks.value.length ? playAll : null, playing: playingHere.value && player.playing }));

async function toggleSave() {
  if (saved.value) return removePlaylist(saved.value);
  await saveRemotePlaylist(remote.value);
}
async function downloadEverything() {
  const pl = saved.value || (await saveRemotePlaylist(remote.value));
  downloadAll(tracksFor(pl.trackIds));
  toast(`Downloading ${plural(pl.trackIds.length, 'song')}. You'll find them in “${pl.name}” and Downloads.`);
}
const allDone = computed(() => tracks.value.length > 0 && tracks.value.every((t) => t.downloaded));
</script>

<template>
  <div class="page rpl">
    <template v-if="remote">
      <header class="page-header ph" :style="{ '--tint': color }">
        <div class="ph-cover"><CoverArt :src="remote.thumbnail || tracks[0]?.artUrl" /></div>
        <div class="ph-info">
          <span class="ph-kind desktop-only">Public playlist</span>
          <h1 class="ph-name" :class="{ long: remote.title.length > 18, xlong: remote.title.length > 36 }">{{ remote.title }}</h1>
          <p v-if="remote.description" class="ph-desc clamp-2">{{ remote.description }}</p>
          <p class="ph-meta">
            <img src="/icon.svg" alt="" class="ph-logo" />
            <strong>{{ remote.owner || 'Mantify' }}</strong>
            <span class="dot">•</span>
            <span>{{ plural(tracks.length, 'song') }}<template v-if="total">, <span class="muted">{{ formatTotal(total) }}</span></template></span>
          </p>
        </div>
      </header>

      <div class="page-body" :style="{ '--tint': color }">
        <div class="actions">
          <PlayButton :playing="playingHere && player.playing" :size="56" :disabled="!tracks.length" @click="playAll" />
          <button class="icon-btn big" :class="{ active: playingHere && player.shuffle }" title="Shuffle" :disabled="!tracks.length" @click="shuffleAll"><Icon name="shuffle" :size="28" /></button>
          <button class="icon-btn big" :class="{ liked: saved }" :title="saved ? 'Remove from Your Library' : 'Save to Your Library'" @click="toggleSave">
            <Icon :name="saved ? 'check-circle-fill' : 'plus-circle'" :size="32" />
          </button>
          <button v-if="tracks.length" class="icon-btn big" :class="{ liked: allDone }" :title="allDone ? 'Downloaded' : 'Download all'" @click="downloadEverything">
            <Icon :name="allDone ? 'download-done' : 'download-circle'" :size="32" />
          </button>
          <span class="grow"></span>
          <router-link v-if="saved" :to="`/playlist/${saved.id}`" class="btn btn-outline btn-sm">Open in Your Library</router-link>
        </div>

        <TrackList v-if="tracks.length" :tracks="tracks" :context="ctx" :show-added="false" download-pill />
        <div v-else class="empty"><h3>This playlist is empty</h3></div>
      </div>
    </template>

    <div v-else-if="loading" class="loading">
      <div class="ph sk-head">
        <div class="skeleton sk-cover"></div>
        <div class="sk-text">
          <div class="skeleton sk-l1"></div>
          <div class="skeleton sk-l2"></div>
        </div>
      </div>
      <div v-for="i in 8" :key="i" class="skeleton sk-row"></div>
      <p class="muted center">Loading the playlist… big playlists can take a little while.</p>
    </div>

    <div v-else class="empty" style="padding-top: 120px">
      <h3>Couldn't open this playlist</h3>
      <p class="muted">{{ canReachServer ? error : 'Playlists need a connection to the Mantify server.' }}</p>
      <button class="btn btn-white" @click="load">Try again</button>
      <button class="btn btn-ghost" @click="router.back()">Go back</button>
    </div>
  </div>
</template>

<style scoped>
.ph {
  display: flex;
  align-items: flex-end;
  gap: 24px;
  padding-top: 72px;
  padding-bottom: 24px;
  min-height: 340px;
}
.ph-cover {
  width: 232px;
  flex: none;
  box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5);
}
.ph-info {
  min-width: 0;
  flex: 1;
}
.ph-kind {
  font-size: 14px;
}
.ph-name {
  font-size: clamp(32px, 6vw, 96px);
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.05;
  margin: 8px 0 12px;
  word-break: break-word;
}
.ph-name.long {
  font-size: clamp(32px, 4.5vw, 72px);
}
.ph-name.xlong {
  font-size: clamp(28px, 3vw, 48px);
}
.ph-desc {
  color: rgba(255, 255, 255, 0.7);
  font-size: 14px;
  margin-bottom: 8px;
}
.ph-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 14px;
}
.ph-logo {
  width: 24px;
  height: 24px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 24px 0;
}
.icon-btn.big {
  width: 40px;
  height: 40px;
}
.grow {
  flex: 1;
}
.loading {
  padding-top: 72px;
}
.sk-head {
  min-height: 0;
  padding-top: 0;
}
.sk-cover {
  width: 232px;
  height: 232px;
}
.sk-text {
  flex: 1;
}
.sk-l1 {
  height: 56px;
  width: 60%;
}
.sk-l2 {
  height: 18px;
  width: 30%;
  margin-top: 16px;
}
.sk-row {
  height: 48px;
  margin-bottom: 8px;
}
.center {
  text-align: center;
  margin-top: 16px;
}
@media (max-width: 899px) {
  .ph {
    flex-direction: column;
    align-items: center;
    gap: 16px;
    padding-top: calc(56px + var(--safe-t));
    min-height: 0;
    padding-bottom: 8px;
  }
  .ph-cover {
    width: min(60vw, 260px);
  }
  .ph-info {
    width: 100%;
  }
  .ph-name,
  .ph-name.long,
  .ph-name.xlong {
    font-size: 24px;
    letter-spacing: -0.01em;
    margin: 0 0 8px;
  }
  .actions {
    gap: 16px;
    padding: 12px 0 16px;
  }
  .actions :deep(.play-btn) {
    order: 9;
  }
  .grow {
    order: 5;
  }
  .sk-cover {
    width: 60vw;
    height: 60vw;
  }
}
</style>

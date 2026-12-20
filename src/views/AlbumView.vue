<script setup>
// An album, single or EP: cover, "Album • artist • year", play, save to Your Library (streams, no
// download needed), download all, the songs, and more by the artist.
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import TrackList from '../components/TrackList.vue';
import MediaCard from '../components/MediaCard.vue';
import PlayButton from '../components/PlayButton.vue';
import ArtistLinks from '../components/ArtistLinks.vue';
import { getAlbumPage } from '../store/catalog.js';
import { getTrack, trackFromItem, webId, findPlaylistByOrigin, tracksFor } from '../store/library.js';
import { player, currentTrack, toggle, toggleShuffle, shufflePlay, idsFor, addToQueue } from '../store/player.js';
import { canReachServer } from '../store/net.js';
import { toast, openMenu } from '../store/ui.js';
import { playAlbum, saveAlbum, removePlaylist, downloadAll, openItem, playItem, isItemPlaying, openItemMenu, goToArtist } from '../store/actions.js';
import { usePageTop } from '../lib/pageTop.js';
import { prepareFirstSongs } from '../lib/intent.js';
import { colorOf } from '../lib/artColor.js';
import { plural, formatTotal } from '../lib/format.js';

const props = defineProps({ id: { type: String, required: true } });
const router = useRouter();

const album = ref(null);
const loading = ref(false);
const error = ref('');
const color = ref('#535353');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const id = props.id;
    const data = await getAlbumPage(id);
    if (id !== props.id) return;
    album.value = data;
    colorOf(data.cover || data.thumbnail).then((c) => c && id === props.id && (color.value = c));
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
watch(
  () => props.id,
  () => {
    album.value = null;
    color.value = '#535353';
    load();
  },
  { immediate: true },
);

const tracks = computed(() => (album.value ? album.value.items.map((r) => getTrack(webId(r.id)) || trackFromItem(r)) : []));
const saved = computed(() => findPlaylistByOrigin(props.id));
const ctx = computed(() => ({ type: 'album', id: props.id, name: album.value?.title || 'Album' }));
const total = computed(() => tracks.value.reduce((s, t) => s + (t.duration || 0), 0));
const playingHere = computed(() => player.context?.type === 'album' && player.context.id === props.id && !!currentTrack.value);
const allDone = computed(() => tracks.value.length > 0 && tracks.value.every((t) => t.downloaded));
const firstArtist = computed(() => album.value?.artists?.find((a) => /^UC[\w-]{22}$/.test(a.id || '')) || null);

function playAll() {
  if (playingHere.value) return toggle();
  playAlbum(props.id);
}
function shuffleAll() {
  if (playingHere.value) return toggleShuffle();
  if (album.value?.items.length) shufflePlay(idsFor(album.value.items), ctx.value);
}
const playFrom = (t, i) => playAlbum(props.id, i);
async function toggleSave() {
  if (saved.value) return removePlaylist(saved.value);
  await saveAlbum(album.value);
}
async function downloadEverything() {
  const pl = saved.value || (await saveAlbum(album.value));
  downloadAll(tracksFor(pl.trackIds));
  toast(`Downloading ${plural(pl.trackIds.length, 'song')}. You'll find them in “${pl.name}” and Downloads.`);
}
function more(e) {
  openMenu(
    e,
    [
      { label: 'Add to queue', icon: 'queue', run: () => (addToQueue(album.value.items), toast('Added to queue')) },
      { label: saved.value ? 'Remove from Your Library' : 'Add to Your Library', icon: saved.value ? 'check-circle-fill' : 'plus-circle', run: toggleSave },
      album.value?.artists?.length && { label: 'Go to artist', icon: 'user', run: () => goToArtist(album.value) },
    ],
    { title: album.value?.title, subtitle: album.value?.label },
  );
}
prepareFirstSongs(() => tracks.value);
usePageTop(() => ({ title: album.value?.title || '', color: color.value, play: tracks.value.length ? playAll : null, playing: playingHere.value && player.playing }));
</script>

<template>
  <div class="page album">
    <template v-if="album">
      <header class="page-header ph" :style="{ '--tint': color }">
        <div class="ph-cover"><CoverArt :src="album.cover || album.thumbnail" /></div>
        <div class="ph-info">
          <span class="ph-kind desktop-only">{{ album.label }}</span>
          <h1 class="ph-name" :class="{ long: album.title.length > 18, xlong: album.title.length > 36 }">{{ album.title }}</h1>
          <p class="ph-meta">
            <router-link v-if="firstArtist" :to="`/artist/${firstArtist.id}`" class="ph-artist" @click.stop><ArtistLinks :item="album" :links="false" /></router-link>
            <strong v-else><ArtistLinks :item="album" /></strong>
            <template v-if="album.year"><span class="dot">•</span><span>{{ album.year }}</span></template>
            <span class="dot">•</span>
            <span>{{ plural(tracks.length, 'song') }}<template v-if="total">, <span class="muted">{{ formatTotal(total) }}</span></template></span>
          </p>
        </div>
      </header>

      <div class="page-body" :style="{ '--tint': color }">
        <div class="actions">
          <PlayButton :playing="playingHere && player.playing" :size="56" :disabled="!tracks.length" @click="playAll" />
          <button class="icon-btn big" :class="{ active: playingHere && player.shuffle }" title="Shuffle" :disabled="!tracks.length" @click="shuffleAll">
            <Icon :name="playingHere && player.smart ? 'shuffle-smart' : 'shuffle'" :size="28" />
          </button>
          <button class="icon-btn big" :class="{ liked: saved }" :title="saved ? 'Remove from Your Library' : 'Save to Your Library'" @click="toggleSave">
            <Icon :name="saved ? 'check-circle-fill' : 'plus-circle'" :size="32" />
          </button>
          <button v-if="tracks.length" class="icon-btn big" :class="{ liked: allDone }" :title="allDone ? 'Downloaded' : 'Download all'" @click="downloadEverything">
            <Icon :name="allDone ? 'download-done' : 'download-circle'" :size="32" />
          </button>
          <button class="icon-btn" :aria-label="`More options for ${album.title}`" @click="more"><Icon name="more" :size="24" /></button>
        </div>

        <TrackList v-if="tracks.length" :tracks="tracks" :context="ctx" :show-album="false" :show-added="false" :play-with="playFrom" download-pill />
        <div v-else class="empty"><h3>Nothing to play here</h3></div>

        <p v-if="album.info" class="info muted">{{ album.info }}</p>

        <section v-if="album.more?.length" class="section">
          <div class="section-head">
            <h2 class="section-title">More by {{ album.artists?.[0]?.name || album.artist }}</h2>
            <router-link v-if="firstArtist" :to="`/artist/${firstArtist.id}`" class="section-link">Show discography</router-link>
          </div>
          <div class="shelf">
            <MediaCard
              v-for="a in album.more"
              :key="a.id"
              :title="a.title"
              :subtitle="[a.year, a.label].filter(Boolean).join(' • ')"
              :src="a.thumbnail"
              :playing="isItemPlaying(a)"
              @open="openItem(a)"
              @play="playItem(a)"
              @menu="openItemMenu($event, a)"
            />
          </div>
        </section>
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
    </div>

    <div v-else class="empty" style="padding-top: 120px">
      <h3>Couldn't open this album</h3>
      <p class="muted">{{ canReachServer ? error : 'Albums need a connection to the Mantify server.' }}</p>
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
.ph-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 14px;
}
.ph-artist {
  font-weight: 700;
}
.ph-artist:hover {
  text-decoration: underline;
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
.info {
  font-size: 13px;
  margin: 24px 16px 0;
  white-space: pre-line;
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
    margin-left: auto;
  }
  .sk-cover {
    width: 60vw;
    height: 60vw;
  }
}
</style>

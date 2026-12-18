<script setup>
import { ref, computed, watchEffect, onBeforeUnmount } from 'vue';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import TrackList from '../components/TrackList.vue';
import PlayButton from '../components/PlayButton.vue';
import { library, likedTracks, getPlaylist, tracksFor, addToPlaylist, getTrack } from '../store/library.js';
import { player, playList, shufflePlay, toggle } from '../store/player.js';
import { ui, toast } from '../store/ui.js';
import { editPlaylist, openPlaylistMenu, changePlaylistCover } from '../store/actions.js';
import { plural, formatTotal } from '../lib/format.js';

const props = defineProps({
  id: { type: String, default: null },
  liked: { type: Boolean, default: false },
});

const pl = computed(() => (props.liked ? null : getPlaylist(props.id)));
const tracks = computed(() => (props.liked ? likedTracks.value : pl.value ? tracksFor(pl.value.trackIds) : []));
const name = computed(() => (props.liked ? 'Liked Songs' : pl.value?.name || ''));
const ctx = computed(() => (props.liked ? { type: 'liked', name: 'Liked Songs' } : { type: 'playlist', id: props.id, name: name.value }));
const total = computed(() => tracks.value.reduce((s, t) => s + (t.duration || 0), 0));
const color = computed(() => {
  if (props.liked) return '#4b2a9c';
  const first = pl.value && pl.value.trackIds.map(getTrack).find((t) => t?.color);
  return first?.color || '#3a3a5a';
});
const playingHere = computed(
  () => player.playing && player.context?.type === ctx.value.type && (props.liked || player.context.id === props.id),
);

watchEffect(() => {
  ui.topTitle = name.value;
  ui.topColor = color.value;
});
onBeforeUnmount(() => {
  ui.topTitle = '';
  ui.topColor = null;
});

function playAll() {
  if (playingHere.value) return toggle();
  if (tracks.value.length) playList(tracks.value.map((t) => t.id), 0, ctx.value);
}

// "Add songs" finder for playlists
const showFinder = ref(false);
const findQuery = ref('');
const candidates = computed(() => {
  if (!pl.value) return [];
  const q = findQuery.value.trim().toLowerCase();
  return library.tracks
    .filter((t) => !pl.value.trackIds.includes(t.id))
    .filter((t) => !q || `${t.title} ${t.artist}`.toLowerCase().includes(q))
    .slice(0, 30);
});
async function add(t) {
  await addToPlaylist(pl.value.id, [t.id]);
  toast(`Added to ${pl.value.name}`);
}
</script>

<template>
  <div v-if="liked || pl" class="page playlist">
    <header class="page-header ph" :style="{ '--tint': color }">
      <button class="ph-cover" :disabled="liked" :title="liked ? '' : 'Change cover image'" @click="!liked && changePlaylistCover(pl)">
        <CoverArt :playlist="pl" :liked="liked" />
        <span v-if="!liked" class="cover-edit"><Icon name="image" :size="28" /><span>Choose photo</span></span>
      </button>
      <div class="ph-info">
        <span class="ph-kind">Playlist</span>
        <h1 class="ph-name" :class="{ long: name.length > 22 }" @click="pl && editPlaylist(pl)">{{ name }}</h1>
        <p v-if="pl?.description" class="ph-desc muted">{{ pl.description }}</p>
        <p class="ph-meta">
          <img src="/icon.svg" alt="" class="ph-logo" />
          <strong>Mantify</strong>
          <span class="muted"> · {{ plural(tracks.length, 'song') }}<template v-if="total">, {{ formatTotal(total) }}</template></span>
        </p>
      </div>
    </header>

    <div class="actions">
      <PlayButton :playing="playingHere" :size="56" :disabled="!tracks.length" @click="playAll" />
      <button class="icon-btn big" :class="{ active: player.shuffle }" title="Shuffle play" :disabled="!tracks.length" @click="shufflePlay(tracks.map((t) => t.id), ctx)">
        <Icon name="shuffle" :size="28" />
      </button>
      <template v-if="pl">
        <button class="icon-btn big" :class="{ active: showFinder }" title="Add songs" @click="showFinder = !showFinder"><Icon name="plus" :size="28" /></button>
        <button class="icon-btn big" title="More options" @click="openPlaylistMenu($event, pl)"><Icon name="more" :size="28" /></button>
      </template>
    </div>

    <TrackList v-if="tracks.length" :tracks="tracks" :context="ctx" :playlist-id="pl ? pl.id : null" />

    <div v-else-if="liked" class="empty">
      <h3>Songs you like will appear here</h3>
      <p>Save songs by tapping the heart icon.</p>
      <router-link to="/library" class="btn btn-white">Find songs</router-link>
    </div>

    <section v-if="pl && (showFinder || !tracks.length)" class="finder">
      <hr v-if="tracks.length" />
      <h2 class="section-title">Let's find something for your playlist</h2>
      <div class="search-field find-input">
        <Icon name="search" :size="16" />
        <input v-model="findQuery" class="input" placeholder="Search your songs" />
      </div>
      <div v-for="t in candidates" :key="t.id" class="cand">
        <CoverArt :track="t" class="cand-cover" />
        <div class="cand-text">
          <div class="ellipsis">{{ t.title }}</div>
          <div class="ellipsis muted">{{ t.artist }}</div>
        </div>
        <button class="btn btn-outline add" @click="add(t)">Add</button>
      </div>
      <p v-if="!library.tracks.length" class="muted">
        Your library is empty. <router-link to="/youtube" class="accent-text">Get songs from YouTube</router-link> first.
      </p>
      <p v-else-if="!candidates.length" class="muted">No more songs to add{{ findQuery ? ' for this search' : '' }}.</p>
    </section>
  </div>

  <div v-else class="page">
    <div class="empty" style="padding-top: 120px">
      <h3>Playlist not found</h3>
      <p>It may have been deleted.</p>
      <router-link to="/library" class="btn btn-white">Go to Your Library</router-link>
    </div>
  </div>
</template>

<style scoped>
.ph {
  display: flex;
  align-items: flex-end;
  gap: 24px;
  padding-bottom: 28px;
}
.ph-cover {
  position: relative;
  width: 232px;
  flex: none;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 8px 40px rgba(0, 0, 0, 0.55);
}
.ph-cover:disabled {
  cursor: default;
  opacity: 1;
}
.cover-edit {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: rgba(0, 0, 0, 0.6);
  font-weight: 700;
  opacity: 0;
  transition: opacity 0.15s;
}
.ph-cover:not(:disabled):hover .cover-edit {
  opacity: 1;
}
.ph-info {
  min-width: 0;
}
.ph-kind {
  font-size: 13px;
  font-weight: 700;
}
.ph-name {
  font-size: clamp(36px, 6vw, 84px);
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.02;
  margin: 8px 0 12px;
  cursor: pointer;
  word-break: break-word;
}
.ph-name.long {
  font-size: clamp(30px, 4vw, 52px);
}
.ph-desc {
  font-size: 14px;
  margin-bottom: 8px;
}
.ph-meta {
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.ph-logo {
  width: 22px;
  margin-right: 2px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 4px 0 18px;
}
.icon-btn.big {
  width: 48px;
  height: 48px;
}
.finder {
  margin-top: 24px;
}
.finder hr {
  border: 0;
  border-top: 1px solid var(--line);
  margin-bottom: 28px;
}
.find-input {
  max-width: 380px;
  margin: 14px 0 12px;
}
.cand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border-radius: 6px;
}
.cand:hover {
  background: #1a1a1a;
}
.cand-cover {
  width: 40px;
}
.cand-text {
  flex: 1;
  min-width: 0;
  font-size: 14px;
}
.cand-text .muted {
  font-size: 13px;
  margin-top: 2px;
}
.add {
  height: 32px;
  padding: 0 16px;
}
@media (max-width: 899px) {
  .ph {
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 16px;
  }
  .ph-cover {
    width: min(60vw, 240px);
  }
  .ph-info {
    width: 100%;
  }
  .ph-name {
    font-size: 30px;
    margin: 4px 0 8px;
  }
  .ph-name.long {
    font-size: 24px;
  }
  .ph-meta {
    justify-content: center;
  }
  .actions {
    gap: 8px;
  }
  .actions .play-btn {
    order: 10;
    margin-left: auto;
  }
}
</style>

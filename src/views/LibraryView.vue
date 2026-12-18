<script setup>
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import TrackList from '../components/TrackList.vue';
import MediaCard from '../components/MediaCard.vue';
import PlayButton from '../components/PlayButton.vue';
import { library, likedTracks } from '../store/library.js';
import { player, playList, shufflePlay, toggle } from '../store/player.js';
import { newPlaylist, importFromDevice } from '../store/actions.js';
import { plural, formatBytes, formatTotal } from '../lib/format.js';

const router = useRouter();
const tab = ref('songs');
const query = ref('');
const sort = ref('added');

const tabs = [
  { key: 'songs', label: 'Songs' },
  { key: 'playlists', label: 'Playlists' },
  { key: 'youtube', label: 'From YouTube' },
  { key: 'device', label: 'Imported' },
];

const songs = computed(() => {
  let list = library.tracks;
  if (tab.value === 'youtube') list = list.filter((t) => t.source === 'youtube');
  if (tab.value === 'device') list = list.filter((t) => t.source !== 'youtube');
  const q = query.value.trim().toLowerCase();
  if (q) list = list.filter((t) => `${t.title} ${t.artist} ${t.album || ''}`.toLowerCase().includes(q));
  const sorters = {
    added: (a, b) => b.addedAt - a.addedAt,
    title: (a, b) => a.title.localeCompare(b.title),
    artist: (a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title),
    plays: (a, b) => (b.playCount || 0) - (a.playCount || 0),
  };
  return [...list].sort(sorters[sort.value]);
});

const playlists = computed(() => {
  const q = query.value.trim().toLowerCase();
  return q ? library.playlists.filter((p) => p.name.toLowerCase().includes(q)) : library.playlists;
});

const totalSize = computed(() => library.tracks.reduce((s, t) => s + (t.size || 0), 0));
const totalTime = computed(() => library.tracks.reduce((s, t) => s + (t.duration || 0), 0));
const ctx = { type: 'library', name: 'Your Library' };
const playingHere = computed(() => player.playing && player.context?.type === 'library');

function playAll() {
  if (playingHere.value) return toggle();
  playList(songs.value.map((t) => t.id), 0, ctx);
}
const playPl = (pl) => pl.trackIds.length && playList(pl.trackIds, 0, { type: 'playlist', id: pl.id, name: pl.name });
const plPlaying = (pl) => player.playing && player.context?.type === 'playlist' && player.context.id === pl.id;
</script>

<template>
  <div class="page library">
    <header class="page-header" style="--tint: #1d3b4f">
      <h1 class="page-title">Your Library</h1>
      <p class="muted stats">
        {{ plural(library.tracks.length, 'song') }} · {{ plural(library.playlists.length, 'playlist') }}
        <template v-if="totalTime"> · {{ formatTotal(totalTime) }}</template>
        <template v-if="totalSize"> · {{ formatBytes(totalSize) }} on this device</template>
      </p>
      <div class="head-actions">
        <button class="btn btn-outline" @click="importFromDevice"><Icon name="upload" :size="16" /> Import from device</button>
        <button class="btn btn-outline" @click="newPlaylist()"><Icon name="plus" :size="16" /> New playlist</button>
      </div>
    </header>

    <div class="toolbar">
      <div class="chips">
        <button v-for="t in tabs" :key="t.key" class="chip" :class="{ on: tab === t.key }" @click="tab = t.key">{{ t.label }}</button>
      </div>
      <div class="tools">
        <div class="search-field find">
          <Icon name="search" :size="16" />
          <input v-model="query" class="input" :placeholder="tab === 'playlists' ? 'Find a playlist' : 'Find in your songs'" />
        </div>
        <select v-if="tab !== 'playlists'" v-model="sort" class="input sort" aria-label="Sort by">
          <option value="added">Recently added</option>
          <option value="title">Title</option>
          <option value="artist">Artist</option>
          <option value="plays">Most played</option>
        </select>
      </div>
    </div>

    <template v-if="tab === 'playlists'">
      <div class="card-grid">
        <MediaCard title="Liked Songs" :subtitle="plural(likedTracks.length, 'song')" liked @open="router.push('/liked')" @play="likedTracks.length && playList(likedTracks.map((t) => t.id), 0, { type: 'liked', name: 'Liked Songs' })" />
        <MediaCard
          v-for="pl in playlists"
          :key="pl.id"
          :title="pl.name"
          :subtitle="`Playlist · ${plural(pl.trackIds.length, 'song')}`"
          :playlist="pl"
          :playing="plPlaying(pl)"
          @open="router.push(`/playlist/${pl.id}`)"
          @play="plPlaying(pl) ? toggle() : playPl(pl)"
        />
        <button class="new-card" @click="newPlaylist()">
          <span class="plus"><Icon name="plus" :size="32" /></span>
          <span>Create playlist</span>
        </button>
      </div>
    </template>

    <template v-else>
      <div v-if="songs.length" class="actions">
        <PlayButton :playing="playingHere" :size="52" @click="playAll" />
        <button class="icon-btn big" :class="{ active: player.shuffle }" title="Shuffle play" @click="shufflePlay(songs.map((t) => t.id), ctx)">
          <Icon name="shuffle" :size="26" />
        </button>
        <span class="muted count">{{ plural(songs.length, 'song') }}</span>
      </div>
      <TrackList v-if="songs.length" :tracks="songs" :context="ctx" />
      <div v-else-if="query" class="empty">
        <h3>No songs match “{{ query }}”</h3>
      </div>
      <div v-else class="empty">
        <h3>{{ tab === 'device' ? 'No imported songs yet' : 'Songs you download will appear here' }}</h3>
        <p>{{ tab === 'device' ? 'Bring in MP3s that are already on this device.' : 'Find a song on YouTube and download it as an MP3.' }}</p>
        <button v-if="tab === 'device'" class="btn btn-white" @click="importFromDevice">Import from device</button>
        <router-link v-else to="/youtube" class="btn btn-white">Search YouTube</router-link>
      </div>
    </template>
  </div>
</template>

<style scoped>
.stats {
  margin-top: 8px;
  font-size: 14px;
}
.head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
}
.head-actions .btn {
  height: 36px;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 8px 0 18px;
}
.tools {
  display: flex;
  gap: 8px;
}
.find {
  width: 240px;
}
.find .input,
.sort {
  height: 38px;
}
.sort {
  width: auto;
  padding: 0 12px;
  border-radius: 999px;
  cursor: pointer;
}
.actions {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-bottom: 16px;
}
.icon-btn.big {
  width: 44px;
  height: 44px;
}
.count {
  font-size: 14px;
}
.new-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  border: 1px dashed #333;
  border-radius: 8px;
  min-height: 200px;
  font-weight: 700;
  color: var(--muted);
}
.new-card:hover {
  color: #fff;
  border-color: #666;
}
.plus {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: #1c1c1c;
  display: grid;
  place-items: center;
}
@media (max-width: 899px) {
  .tools {
    width: 100%;
  }
  .find {
    flex: 1;
    width: auto;
  }
}
</style>

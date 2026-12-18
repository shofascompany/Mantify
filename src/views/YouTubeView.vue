<script setup>
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import YtTopBar from '../components/YtTopBar.vue';
import VideoCard from '../components/VideoCard.vue';
import SongRow from '../components/SongRow.vue';
import SelectionBar from '../components/SelectionBar.vue';
import Icon from '../components/Icon.vue';
import { yt, searchYouTube, retrySearch } from '../store/youtube.js';
import { settings } from '../store/settings.js';
import { canReachServer, server } from '../store/net.js';
import { selection, isSelected, toggleSelect, addToSelection, removeFromSelection } from '../store/selection.js';
import { youtubeId, youtubePlaylistId } from '../lib/format.js';

const route = useRoute();
const router = useRouter();
const q = ref(String(route.query.q || yt.query || ''));
const type = computed({
  get: () => settings.searchType,
  set: (v) => (settings.searchType = v),
});
const state = computed(() => yt[type.value]);
const results = computed(() => state.value.results);

const suggestions = ['Top hits 2026', 'Afrobeats', 'Amapiano', 'Hip hop', 'Gospel', 'R&B love songs', 'Chill lo-fi', 'Workout mix', 'Dancehall', 'Reggae', 'Bongo flava', 'Rock classics'];

function submit(text) {
  const value = String(text || '').trim();
  if (!value) return;
  // Pasted YouTube links: one video opens its page; playlists / several links go to the download page.
  if (/youtu/i.test(value)) {
    const links = value.split(/\s+/).filter(Boolean);
    const id = links.length === 1 ? youtubeId(value) : null;
    if (id) return router.push(`/youtube/watch/${id}`);
    if (links.length > 1 || youtubePlaylistId(value)) return router.push({ path: '/convert', query: { url: value } });
  }
  q.value = value;
  router.replace({ query: { q: value } });
}

watch(
  () => route.query.q,
  (val) => {
    if (val) {
      q.value = String(val);
      searchYouTube(String(val), type.value);
    }
  },
  { immediate: true },
);

// Switching tabs: show the same search in the other tab (usually already preloaded).
watch(type, (t) => {
  if (yt.query && (yt[t].query !== yt.query || yt[t].error)) searchYouTube(yt.query, t);
});

const allSelected = computed(() => results.value.length > 0 && results.value.every((r) => isSelected(r.id)));
function toggleAll() {
  if (allSelected.value) results.value.forEach((r) => removeFromSelection(r.id));
  else addToSelection(results.value);
}

const open = (v) => router.push(`/youtube/watch/${v.id}`);
</script>

<template>
  <div class="ytpage">
    <YtTopBar v-model="q" @search="submit" />

    <div class="yt-body">
      <div v-if="!canReachServer && server.checked" class="notice warn offline">
        <Icon name="alert" />
        <span>
          {{ server.online ? "Can't reach the Mantify server right now." : "You're offline." }}
          Your downloaded music still plays in <router-link to="/library" class="accent-text">Your Library</router-link>.
        </span>
      </div>

      <div class="tabs-row">
        <div class="segmented tabs" role="tablist">
          <button role="tab" :class="{ on: type === 'songs' }" :aria-selected="type === 'songs'" @click="type = 'songs'">
            <Icon name="music" :size="15" /> Songs
          </button>
          <button role="tab" :class="{ on: type === 'videos' }" :aria-selected="type === 'videos'" @click="type = 'videos'">
            <Icon name="video" :size="15" /> Videos
          </button>
        </div>
        <span class="tab-hint muted desktop-only">{{ type === 'songs' ? 'Official audio with exact song names (YouTube Music)' : 'Music videos, live versions, covers' }}</span>
      </div>

      <div class="chips">
        <button v-for="s in suggestions" :key="s" class="chip" :class="{ on: yt.query === s }" @click="submit(s)">{{ s }}</button>
      </div>

      <div v-if="!yt.query && !route.query.q" class="intro">
        <div class="intro-icon"><Icon name="video" :size="40" /></div>
        <h1>Find any song on YouTube</h1>
        <p class="muted">Tap <strong class="grad-text">Select</strong> on as many songs as you like, then <strong>Download all</strong>. They download one by one to your phone.</p>
        <div v-if="settings.recentSearches.length" class="recent">
          <h3>Recent searches</h3>
          <div class="chips wrap">
            <button v-for="r in settings.recentSearches" :key="r" class="chip" @click="submit(r)"><Icon name="clock" :size="14" class="ri" /> {{ r }}</button>
          </div>
        </div>
      </div>

      <template v-else-if="state.loading">
        <div v-if="type === 'songs'" class="song-list">
          <div v-for="n in 8" :key="n" class="sk-row">
            <div class="skeleton sk-art"></div>
            <div class="sk-lines"><div class="skeleton sk-line"></div><div class="skeleton sk-line short"></div></div>
          </div>
        </div>
        <div v-else class="grid">
          <div v-for="n in 8" :key="n">
            <div class="skeleton sk-thumb"></div>
            <div class="skeleton sk-line"></div>
            <div class="skeleton sk-line short"></div>
          </div>
        </div>
      </template>

      <div v-else-if="state.error" class="notice error err">
        <Icon name="alert" />
        <span>{{ state.error }}</span>
        <button class="btn btn-outline retry" @click="retrySearch(type)">Try again</button>
      </div>

      <template v-else>
        <div class="results-head">
          <p class="muted">{{ results.length }} {{ type }} for “{{ state.query || yt.query }}”</p>
          <button v-if="results.length" class="btn btn-ghost sel-all" @click="toggleAll">
            <Icon :name="allSelected ? 'close' : 'check'" :size="16" /> {{ allSelected ? 'Unselect all' : 'Select all' }}
          </button>
        </div>

        <div v-if="type === 'songs'" class="song-list">
          <SongRow v-for="s in results" :key="s.id" :song="s" :selected="isSelected(s.id)" @open="open(s)" @toggle="toggleSelect(s)" />
        </div>
        <div v-else class="grid">
          <VideoCard v-for="v in results" :key="v.id" :video="v" :selected="isSelected(v.id)" @open="open(v)" @toggle="toggleSelect(v)" />
        </div>
        <div v-if="!results.length" class="empty">
          <h3>No results</h3>
          <p>Try different words{{ type === 'songs' ? ', or look in Videos' : '' }}.</p>
        </div>
      </template>

      <SelectionBar />
    </div>
  </div>
</template>

<style scoped>
.ytpage {
  min-height: 100%;
  display: flex;
  flex-direction: column;
}
.yt-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 16px 24px 24px;
}
.song-list,
.grid,
.intro,
.empty {
  margin-bottom: 24px;
}
.offline {
  margin-bottom: 14px;
}
.tabs-row {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 14px;
}
.tabs button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tab-hint {
  font-size: 13px;
}
.chips {
  margin-bottom: 18px;
}
.chips.wrap {
  flex-wrap: wrap;
}
.ri {
  display: inline-block;
  vertical-align: -2px;
  margin-right: 4px;
}
.results-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 14px;
}
.sel-all {
  height: 34px;
  padding: 0 10px;
}
.song-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-width: 960px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 24px 16px;
}
.intro {
  text-align: center;
  max-width: 520px;
  margin: 36px auto 0;
}
.intro-icon {
  width: 84px;
  height: 84px;
  border-radius: 24px;
  margin: 0 auto 20px;
  display: grid;
  place-items: center;
  background: var(--accent-grad);
  color: #000;
}
.intro h1 {
  font-size: 28px;
  font-weight: 800;
  margin-bottom: 10px;
}
.intro p {
  line-height: 1.5;
}
.recent {
  margin-top: 36px;
  text-align: left;
}
.recent h3 {
  font-size: 16px;
  margin-bottom: 12px;
}
.sk-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 10px;
}
.sk-art {
  width: 52px;
  height: 52px;
  border-radius: 6px;
}
.sk-lines {
  flex: 1;
}
.sk-thumb {
  aspect-ratio: 16 / 9;
  border-radius: 12px;
}
.sk-line {
  height: 14px;
  margin-top: 10px;
  width: 70%;
}
.sk-line.short {
  width: 40%;
}
.err {
  flex-wrap: wrap;
}
.retry {
  margin-left: auto;
  height: 34px;
}
@media (max-width: 899px) {
  .yt-body {
    padding: 12px 12px 16px;
  }
  .grid {
    grid-template-columns: 1fr;
    gap: 20px;
  }
}
@media (min-width: 600px) and (max-width: 899px) {
  .grid {
    grid-template-columns: 1fr 1fr;
  }
}
</style>

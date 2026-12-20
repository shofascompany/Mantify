<script setup>
// Search: browse tiles when empty. For a search: chips (All, Songs, Videos, Albums, Artists,
// Playlists), a top result and a list of everything found, named exactly as the catalog labels it.
// Playing a song or video from here queues similar songs by other musicians after it.
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import TrackList from '../components/TrackList.vue';
import VideoCard from '../components/VideoCard.vue';
import MediaCard from '../components/MediaCard.vue';
import CoverArt from '../components/CoverArt.vue';
import PlayButton from '../components/PlayButton.vue';
import DownloadButton from '../components/DownloadButton.vue';
import ArtistLinks from '../components/ArtistLinks.vue';
import SearchResultRow from '../components/SearchResultRow.vue';
import { searchState, runSearch, retrySearch, loadSearchTab } from '../store/catalog.js';
import { getTrack, trackFromItem, webId } from '../store/library.js';
import { canReachServer, server } from '../store/net.js';
import { settings, forgetSearch } from '../store/settings.js';
import { ui } from '../store/ui.js';
import { openItem, openItemMenu, openTrackMenu, playItem, isItemPlaying } from '../store/actions.js';
import { playWithSimilar } from '../store/radio.js';
import { plural } from '../lib/format.js';

const route = useRoute();
const router = useRouter();
const tab = ref('all'); // all | songs | videos | albums | artists | playlists
const CHIPS = [
  ['all', 'All'],
  ['songs', 'Songs'],
  ['videos', 'Videos'],
  ['albums', 'Albums'],
  ['artists', 'Artists'],
  ['playlists', 'Playlists'],
];
const mobileInput = ref(null);
const mobileFocused = ref(false);

const TILES = [
  ['Afrobeats', '#e8115b'],
  ['Amapiano', '#148a08'],
  ['Hip-Hop', '#bc5900'],
  ['Pop', '#477d95'],
  ['R&B', '#dc148c'],
  ['Gospel', '#8d67ab'],
  ['Dancehall', '#1e3264'],
  ['Bongo Flava', '#e91429'],
  ['Chill', '#503750'],
  ['Workout', '#777777'],
  ['Party', '#af2896'],
  ['Love songs', '#e13300'],
  ['Rock', '#e91429'],
  ['Reggae', '#27856a'],
  ['Jazz', '#8c1932'],
  ['Country', '#d84000'],
  ['Latin', '#0d73ec'],
  ['K-Pop', '#148a08'],
  ['Classical', '#7d4b32'],
  ['Focus', '#503750'],
  ['Throwback', '#ba5d07'],
  ['Kids & family', '#8d67ab'],
  ['Soul', '#dc148c'],
  ['Live sessions', '#1e3264'],
];

// ---------- the query comes from the address (?q=) ----------
watch(
  () => [route.name, route.query.q],
  ([name, q]) => {
    if (name !== 'search') return;
    q = typeof q === 'string' ? q.trim() : '';
    if (q) {
      runSearch(q, tab.value);
      if (!mobileFocused.value) ui.searchText = q;
    } else {
      tab.value = 'all';
    }
  },
  { immediate: true },
);
const query = computed(() => (route.name === 'search' && typeof route.query.q === 'string' ? route.query.q.trim() : ''));

function pick(t) {
  tab.value = t;
  loadSearchTab(t);
}

const state = computed(() => searchState[tab.value]);
const all = computed(() => searchState.all);
const top = computed(() => all.value.top || all.value.results[0] || null);
const rows = computed(() => all.value.results.filter((r) => !top.value || r.id !== top.value.id));
const topIsTrack = computed(() => top.value && (top.value.kind === 'song' || top.value.kind === 'video'));
const topSaved = computed(() => (topIsTrack.value ? getTrack(webId(top.value.id)) : null)); // in your library (has its own cover)
const topTrack = computed(() => (topIsTrack.value ? topSaved.value || top.value : null));
// Video stills come letterboxed in 4:3 ("hq"); the 16:9 one crops to a clean square.
const topPicture = computed(() => {
  const x = top.value;
  const url = x?.cover || x?.thumbnail || null;
  return url && /\/hqdefault\.jpg/.test(url) ? url.replace('hqdefault', 'mqdefault') : url;
});
const topLabel = computed(() => {
  const x = top.value;
  if (!x) return '';
  if (x.kind === 'artist') return 'Artist';
  if (x.kind === 'playlist') return 'Playlist';
  return x.label || 'Song';
});

// Songs tab: saved ones show their likes / downloads.
const asTrack = (r) => getTrack(webId(r.id)) || trackFromItem(r);
const songs = computed(() => searchState.songs.results.map(asTrack));
const context = computed(() => ({ type: 'search', id: query.value, name: `“${query.value}”` }));
const songRadio = (t) => playWithSimilar(t);

const cardSub = (x) => {
  if (x.kind === 'album') return [x.year, x.artist].filter(Boolean).join(' • ');
  if (x.kind === 'artist') return 'Artist';
  return [x.owner, x.count ? plural(x.count, 'song') : ''].filter(Boolean).join(' • ');
};

// ---------- phones: the search box on the page ----------
let typing = null;
function mobileType() {
  clearTimeout(typing);
  typing = setTimeout(() => submitMobile(false), 600);
}
function submitMobile(blur = true) {
  clearTimeout(typing);
  const q = ui.searchText.trim();
  if (blur) mobileInput.value?.blur();
  if ((route.query.q || '') === q) return;
  router.replace(q ? { name: 'search', query: { q } } : { name: 'search' });
}
function searchFor(q) {
  ui.searchText = q;
  mobileInput.value?.blur();
  router.push({ name: 'search', query: { q } });
}
function clearMobile() {
  ui.searchText = '';
  router.replace({ name: 'search' });
  mobileInput.value?.focus();
}
</script>

<template>
  <div class="page search-page">
    <!-- phones: search box -->
    <div class="m-search mobile-only">
      <div class="m-field">
        <Icon name="search" :size="22" class="m-icon" />
        <input
          ref="mobileInput"
          v-model="ui.searchText"
          type="search"
          enterkeyhint="search"
          placeholder="What do you want to listen to?"
          autocomplete="off"
          spellcheck="false"
          @input="mobileType"
          @keydown.enter.prevent="submitMobile()"
          @focus="mobileFocused = true"
          @blur="mobileFocused = false"
        />
        <button v-if="ui.searchText" class="icon-btn" aria-label="Clear" @mousedown.prevent @click="clearMobile"><Icon name="close" :size="20" /></button>
      </div>
    </div>

    <div v-if="server.checked && !canReachServer" class="notice warn top-notice">
      <Icon name="alert" :size="18" />
      <span>Searching needs the Mantify server. Your downloaded songs still play.</span>
    </div>

    <!-- nothing searched yet: recent searches and browse -->
    <template v-if="!query">
      <section v-if="settings.recentSearches.length" class="section recent">
        <div class="section-head"><h2 class="section-title">Recent searches</h2></div>
        <div class="recent-list">
          <div v-for="s in settings.recentSearches" :key="s" class="recent-row" role="button" tabindex="0" @click="searchFor(s)" @keydown.enter="searchFor(s)">
            <span class="recent-ic"><Icon name="search" :size="18" /></span>
            <span class="ellipsis">{{ s }}</span>
            <button class="icon-btn" aria-label="Remove" @click.stop="forgetSearch(s)"><Icon name="close" :size="16" /></button>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2 class="section-title">Browse all</h2></div>
        <div class="tiles">
          <button v-for="[name, color] in TILES" :key="name" class="tile" :style="{ background: color }" @click="searchFor(name)">
            <span class="tile-name">{{ name }}</span>
            <span class="tile-art"><Icon name="music" :size="40" /></span>
          </button>
        </div>
      </section>
    </template>

    <!-- results -->
    <template v-else>
      <div class="chips result-chips" role="tablist">
        <button v-for="[key, label] in CHIPS" :key="key" class="chip" role="tab" :aria-selected="tab === key" :class="{ on: tab === key }" @click="pick(key)">{{ label }}</button>
      </div>

      <div v-if="state.error && !state.loading" class="empty">
        <h3>Something went wrong</h3>
        <p class="muted">{{ state.error }}</p>
        <button class="btn btn-white" @click="retrySearch(tab)">Try again</button>
      </div>

      <!-- ALL: top result, then everything found -->
      <template v-else-if="tab === 'all'">
        <template v-if="all.loading && !all.results.length">
          <div class="top-card sk-top"><div class="skeleton sk-art"></div><div class="sk-lines"><div class="skeleton sk-line"></div><div class="skeleton sk-line short"></div></div></div>
          <div class="sk-rows"><div v-for="i in 8" :key="i" class="skeleton sk-row"></div></div>
        </template>
        <template v-else-if="top">
          <div
            class="top-card"
            role="button"
            tabindex="0"
            @click="openItem(top)"
            @keydown.enter="openItem(top)"
            @contextmenu.prevent="topIsTrack ? openTrackMenu($event, top, { context }) : openItemMenu($event, top)"
          >
            <CoverArt v-if="topSaved" :track="topSaved" big class="top-art" />
            <CoverArt v-else :src="topPicture" :round="top.kind === 'artist'" class="top-art" :class="{ round: top.kind === 'artist' }" />
            <div class="top-text">
              <div class="top-title clamp-2" :class="{ 'accent-text': topIsTrack && isItemPlaying(top) }">{{ top.title || top.name }}</div>
              <div class="top-sub ellipsis">
                <span v-if="top.explicit" class="explicit">E</span>{{ topLabel }}
                <template v-if="top.kind !== 'artist' && (top.artists?.length || top.artist || top.owner)">
                  •
                  <ArtistLinks v-if="top.kind !== 'playlist'" :item="top" class="white" />
                  <span v-else class="white">{{ top.owner }}</span>
                </template>
              </div>
            </div>
            <div class="top-actions" @click.stop>
              <DownloadButton v-if="topIsTrack" :track="topTrack" :size="26" />
              <PlayButton :playing="isItemPlaying(top)" :size="48" @click="playItem(top)" />
            </div>
          </div>
          <div class="rows">
            <SearchResultRow v-for="r in rows" :key="`${r.kind}:${r.id}`" :item="r" show-duration />
          </div>
        </template>
        <div v-else-if="!all.loading" class="empty">
          <h3>No results found for “{{ query }}”</h3>
          <p class="muted">Check the spelling, or try fewer or different words.</p>
        </div>
      </template>

      <!-- SONGS -->
      <section v-else-if="tab === 'songs'" class="section first">
        <div v-if="state.loading && !songs.length" class="sk-rows"><div v-for="i in 8" :key="i" class="skeleton sk-row"></div></div>
        <TrackList v-else-if="songs.length" :tracks="songs" :context="context" :show-added="false" :play-with="songRadio" download-pill />
        <div v-else class="empty"><h3>No songs found for “{{ query }}”</h3><p class="muted">Check the spelling, or try other words.</p></div>
      </section>

      <!-- VIDEOS -->
      <section v-else-if="tab === 'videos'" class="section first">
        <div v-if="state.loading && !state.results.length" class="video-grid"><div v-for="i in 8" :key="i" class="skeleton sk-video"></div></div>
        <div v-else-if="state.results.length" class="video-grid">
          <VideoCard v-for="v in state.results" :key="v.id" :video="v" @open="openItem(v)" @menu="openTrackMenu($event, v, { context })" />
        </div>
        <div v-else class="empty"><h3>No videos found for “{{ query }}”</h3><p class="muted">Try other words.</p></div>
      </section>

      <!-- ALBUMS, ARTISTS, PLAYLISTS: cards on a computer, rows on a phone -->
      <section v-else class="section first">
        <div v-if="state.loading && !state.results.length" :class="ui.isMobile ? 'sk-rows' : 'card-grid'">
          <div v-for="i in 10" :key="i" class="skeleton" :class="ui.isMobile ? 'sk-row' : 'sk-card'"></div>
        </div>
        <div v-else-if="state.results.length && ui.isMobile" class="rows">
          <SearchResultRow v-for="r in state.results" :key="r.id" :item="r" />
        </div>
        <div v-else-if="state.results.length" class="card-grid">
          <MediaCard
            v-for="r in state.results"
            :key="r.id"
            :title="r.title || r.name"
            :subtitle="cardSub(r)"
            :src="r.thumbnail"
            :round="r.kind === 'artist'"
            :explicit="r.explicit"
            :playing="isItemPlaying(r)"
            @open="openItem(r)"
            @play="playItem(r)"
            @menu="openItemMenu($event, r)"
          />
        </div>
        <div v-else class="empty"><h3>No {{ tab }} found for “{{ query }}”</h3><p class="muted">Try other words.</p></div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.search-page {
  padding-top: 16px;
  container-type: inline-size;
}
.top-notice {
  margin-bottom: 16px;
}
.result-chips {
  margin-bottom: 8px;
  position: sticky;
  top: 0;
  z-index: 5;
  background: var(--panel);
  padding: 8px 0 12px;
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: none;
}
.result-chips::-webkit-scrollbar {
  display: none;
}
.result-chips .chip {
  flex: none;
}

/* the top result: picture, big name, "Song • artists", play on the right */
.top-card {
  display: flex;
  align-items: center;
  gap: 20px;
  background: #1a1a1a;
  border-radius: 10px;
  padding: 16px;
  margin: 8px 0 16px;
  cursor: pointer;
  transition: background 0.25s;
}
.top-card:hover {
  background: #262626;
}
.top-art {
  width: 112px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.top-art :deep(.cover),
.top-art.cover {
  border-radius: 6px;
}
.top-art.round {
  border-radius: 50%;
}
.top-text {
  flex: 1;
  min-width: 0;
}
.top-title {
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.15;
  overflow-wrap: anywhere;
}
.top-sub {
  color: var(--muted);
  font-size: 14px;
  margin-top: 8px;
}
.white {
  color: #fff;
}
.top-actions {
  display: flex;
  align-items: center;
  gap: 14px;
  flex: none;
}
.rows {
  display: flex;
  flex-direction: column;
  margin: 0 -8px;
}
.sk-top {
  cursor: default;
}
.sk-top .sk-art {
  width: 112px;
  height: 112px;
  border-radius: 6px;
  flex: none;
}
.sk-lines {
  flex: 1;
}
.sk-line {
  height: 26px;
  width: 60%;
}
.sk-line.short {
  height: 14px;
  width: 35%;
  margin-top: 12px;
}
.sk-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sk-row {
  height: 56px;
}
.sk-card {
  aspect-ratio: 0.78;
  margin: 12px;
}
.sk-video {
  aspect-ratio: 16 / 11;
  margin: 12px;
}
.video-shelf {
  grid-auto-columns: minmax(240px, calc(100% / 4));
}
.video-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  margin: 0 -12px;
}
.section.first {
  margin-top: 8px;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 24px;
  margin-top: 8px;
}
.tile {
  position: relative;
  aspect-ratio: 1.6;
  border-radius: 8px;
  overflow: hidden;
  text-align: left;
  padding: 16px;
}
.tile-name {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.01em;
  position: relative;
  z-index: 1;
  display: block;
  max-width: 80%;
}
.tile-art {
  position: absolute;
  right: -14px;
  bottom: -6px;
  width: 86px;
  height: 86px;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.25);
  border-radius: 6px;
  transform: rotate(25deg);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
}
.recent-list {
  display: flex;
  flex-direction: column;
  margin: 0 -8px;
}
.recent-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 16px;
}
.recent-row:hover {
  background: rgba(255, 255, 255, 0.07);
}
.recent-row .icon-btn {
  margin-left: auto;
}
.recent-ic {
  width: 48px;
  height: 48px;
  border-radius: 4px;
  background: #282828;
  display: grid;
  place-items: center;
  flex: none;
  color: var(--muted);
}
.recent {
  max-width: 640px;
}

@media (max-width: 899px) {
  .search-page {
    padding-top: 0;
  }
  .m-search {
    position: sticky;
    top: calc(56px + var(--safe-t));
    z-index: 6;
    background: var(--bg);
    padding: 4px 0 12px;
  }
  .m-field {
    display: flex;
    align-items: center;
    height: 48px;
    border-radius: 6px;
    background: #fff;
    color: #000;
    padding: 0 6px 0 12px;
    gap: 10px;
  }
  .m-field input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: none;
    font-size: 16px;
    font-weight: 600;
    color: #121212;
  }
  .m-field input::placeholder {
    color: #5a5a5a;
  }
  .m-field input::-webkit-search-cancel-button {
    display: none;
  }
  .m-field .icon-btn {
    color: #121212;
  }
  .m-icon {
    color: #121212;
    flex: none;
  }
  .result-chips {
    top: calc(56px + var(--safe-t) + 64px);
    background: var(--bg);
  }
  .tiles {
    grid-template-columns: repeat(2, 1fr);
    gap: 12px;
  }
  .tile {
    aspect-ratio: 1.75;
    padding: 12px;
  }
  .tile-name {
    font-size: 16px;
  }
  .tile-art {
    width: 64px;
    height: 64px;
  }
  .top-card {
    gap: 14px;
    padding: 12px;
    margin: 4px 0 12px;
  }
  .top-art {
    width: 84px;
  }
  .top-title {
    font-size: 22px;
  }
  .top-sub {
    font-size: 13px;
    margin-top: 6px;
  }
  .top-actions {
    gap: 6px;
  }
  .rows {
    margin: 0;
  }
  .video-grid {
    grid-template-columns: 1fr;
    margin: 0;
    gap: 8px;
  }
}
</style>

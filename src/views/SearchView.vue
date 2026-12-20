<script setup>
// Search: browse tiles when empty; songs, videos and playlists for a search. Names are shown
// exactly as the catalog labels them. Every song and video can be played, added to a playlist
// (streams, no download needed) or downloaded with one tap.
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import TrackList from '../components/TrackList.vue';
import VideoCard from '../components/VideoCard.vue';
import MediaCard from '../components/MediaCard.vue';
import CoverArt from '../components/CoverArt.vue';
import PlayButton from '../components/PlayButton.vue';
import DownloadButton from '../components/DownloadButton.vue';
import { searchState, runSearch, retrySearch, getRemotePlaylist } from '../store/catalog.js';
import { getTrack, trackFromItem, webId } from '../store/library.js';
import { player, currentTrack, playTracks, toggle } from '../store/player.js';
import { canReachServer, server } from '../store/net.js';
import { settings, forgetSearch } from '../store/settings.js';
import { ui, toast } from '../store/ui.js';
import { openVideo, openTrackMenu, likeTrack } from '../store/actions.js';
import { plural } from '../lib/format.js';

const route = useRoute();
const router = useRouter();
const tab = ref('all'); // all | songs | videos | playlists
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
      runSearch(q);
      if (!mobileFocused.value) ui.searchText = q;
    } else {
      tab.value = 'all';
    }
  },
  { immediate: true },
);
const query = computed(() => (route.name === 'search' && typeof route.query.q === 'string' ? route.query.q.trim() : ''));

// Results as tracks (saved ones show their likes / downloads).
const asTrack = (r) => getTrack(webId(r.id)) || trackFromItem(r);
const songs = computed(() => searchState.songs.results.map(asTrack));
const videos = computed(() => searchState.videos.results);
const playlists = computed(() => searchState.playlists.results);
const top = computed(() => songs.value[0] || (videos.value[0] ? asTrack(videos.value[0]) : null));
const context = computed(() => ({ type: 'search', id: query.value, name: `“${query.value}”` }));
const loadingAny = computed(() => searchState.songs.loading || searchState.videos.loading || searchState.playlists.loading);
const errorAll = computed(() => searchState.songs.error && searchState.videos.error && searchState.playlists.error);

const isCurrent = (t) => t && currentTrack.value?.id === t.id;
function playTop() {
  const t = top.value;
  if (!t) return;
  if (isCurrent(t)) return toggle();
  if (t.kind === 'video' && !songs.value.length) return openVideo(videos.value[0], videos.value, context.value);
  playTracks(songs.value, 0, context.value);
}
const videoMenu = (e, v) => openTrackMenu(e, v, { list: videos.value, context: context.value });
const openVid = (v) => openVideo(v, videos.value, context.value);

async function playRemote(p) {
  try {
    toast('Loading playlist…');
    const remote = await getRemotePlaylist(p.id);
    if (!remote.items.length) return toast('This playlist is empty.');
    playTracks(remote.items, 0, { type: 'remote', id: p.id, name: remote.title });
  } catch (e) {
    toast(e.message);
  }
}
const isRemotePlaying = (p) => player.playing && player.context?.type === 'remote' && player.context.id === p.id;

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
      <div class="chips result-chips">
        <button class="chip" :class="{ on: tab === 'all' }" @click="tab = 'all'">All</button>
        <button class="chip" :class="{ on: tab === 'songs' }" @click="tab = 'songs'">Songs</button>
        <button class="chip" :class="{ on: tab === 'videos' }" @click="tab = 'videos'">Videos</button>
        <button class="chip" :class="{ on: tab === 'playlists' }" @click="tab = 'playlists'">Playlists</button>
      </div>

      <div v-if="errorAll && !loadingAny" class="empty">
        <h3>Something went wrong</h3>
        <p class="muted">{{ searchState.songs.error }}</p>
        <button class="btn btn-white" @click="retrySearch">Try again</button>
      </div>

      <template v-else>
        <!-- ALL -->
        <template v-if="tab === 'all'">
          <div class="all-top">
            <section class="top-col">
              <h2 class="section-title">Top result</h2>
              <div v-if="searchState.songs.loading && !top" class="top-card skeleton-card"><div class="skeleton sk-art"></div><div class="skeleton sk-line"></div></div>
              <div v-else-if="top" class="top-card" role="button" tabindex="0" @click="playTop" @keydown.enter="playTop" @contextmenu.prevent="openTrackMenu($event, top, { context })">
                <CoverArt :track="top" class="top-art" />
                <div class="top-title ellipsis" :class="{ 'accent-text': isCurrent(top) }">{{ top.title }}</div>
                <div class="top-sub ellipsis">
                  <span v-if="top.explicit" class="explicit">E</span>{{ top.kind === 'video' ? 'Video' : 'Song' }}<span class="sep">•</span><span class="white">{{ top.artist }}</span>
                </div>
                <div class="top-actions" @click.stop>
                  <DownloadButton :track="top" variant="pill" />
                  <button class="icon-btn" :class="{ liked: top.liked }" :title="top.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'" @click="likeTrack(top)">
                    <Icon :name="top.liked ? 'check-circle-fill' : 'plus-circle'" :size="22" />
                  </button>
                </div>
                <PlayButton class="top-play" :class="{ show: isCurrent(top) && player.playing }" :playing="isCurrent(top) && player.playing" :size="48" @click.stop="playTop" />
              </div>
            </section>
            <section class="songs-col">
              <div class="section-head">
                <h2 class="section-title"><a href="#" @click.prevent="tab = 'songs'">Songs</a></h2>
              </div>
              <div v-if="searchState.songs.loading && !songs.length" class="sk-rows"><div v-for="i in 4" :key="i" class="skeleton sk-row"></div></div>
              <TrackList v-else-if="songs.length" :tracks="songs.slice(0, 4)" :context="context" :show-header="false" :show-album="false" :show-added="false" download-pill />
              <p v-else class="muted">{{ searchState.songs.error || 'No songs found.' }}</p>
            </section>
          </div>

          <section v-if="videos.length || searchState.videos.loading" class="section">
            <div class="section-head">
              <h2 class="section-title"><a href="#" @click.prevent="tab = 'videos'">Videos</a></h2>
              <button class="section-link" @click="tab = 'videos'">Show all</button>
            </div>
            <div v-if="searchState.videos.loading && !videos.length" class="shelf video-shelf"><div v-for="i in 4" :key="i" class="skeleton sk-video"></div></div>
            <div v-else class="shelf video-shelf">
              <VideoCard v-for="v in videos.slice(0, 10)" :key="v.id" :video="v" @open="openVid(v)" @menu="videoMenu($event, v)" />
            </div>
          </section>

          <section v-if="playlists.length || searchState.playlists.loading" class="section">
            <div class="section-head">
              <h2 class="section-title"><a href="#" @click.prevent="tab = 'playlists'">Playlists</a></h2>
              <button class="section-link" @click="tab = 'playlists'">Show all</button>
            </div>
            <div v-if="searchState.playlists.loading && !playlists.length" class="shelf"><div v-for="i in 5" :key="i" class="skeleton sk-card"></div></div>
            <div v-else class="shelf">
              <MediaCard
                v-for="p in playlists.slice(0, 12)"
                :key="p.id"
                :title="p.title"
                :subtitle="[p.owner, p.count ? plural(p.count, 'song') : ''].filter(Boolean).join(' · ')"
                :src="p.thumbnail"
                :playing="isRemotePlaying(p)"
                @open="router.push(`/list/${p.id}`)"
                @play="isRemotePlaying(p) ? toggle() : playRemote(p)"
              />
            </div>
          </section>
        </template>

        <!-- SONGS -->
        <section v-else-if="tab === 'songs'" class="section first">
          <div v-if="searchState.songs.loading && !songs.length" class="sk-rows"><div v-for="i in 8" :key="i" class="skeleton sk-row"></div></div>
          <TrackList v-else-if="songs.length" :tracks="songs" :context="context" :show-added="false" download-pill />
          <div v-else class="empty"><h3>No songs found for “{{ query }}”</h3><p class="muted">{{ searchState.songs.error || 'Check the spelling, or try other words.' }}</p></div>
        </section>

        <!-- VIDEOS -->
        <section v-else-if="tab === 'videos'" class="section first">
          <div v-if="searchState.videos.loading && !videos.length" class="video-grid"><div v-for="i in 8" :key="i" class="skeleton sk-video"></div></div>
          <div v-else-if="videos.length" class="video-grid">
            <VideoCard v-for="v in videos" :key="v.id" :video="v" @open="openVid(v)" @menu="videoMenu($event, v)" />
          </div>
          <div v-else class="empty"><h3>No videos found for “{{ query }}”</h3><p class="muted">{{ searchState.videos.error || 'Try other words.' }}</p></div>
        </section>

        <!-- PLAYLISTS -->
        <section v-else class="section first">
          <div v-if="searchState.playlists.loading && !playlists.length" class="card-grid"><div v-for="i in 10" :key="i" class="skeleton sk-card"></div></div>
          <div v-else-if="playlists.length" class="card-grid">
            <MediaCard
              v-for="p in playlists"
              :key="p.id"
              :title="p.title"
              :subtitle="[p.owner, p.count ? plural(p.count, 'song') : ''].filter(Boolean).join(' · ')"
              :src="p.thumbnail"
              :playing="isRemotePlaying(p)"
              @open="router.push(`/list/${p.id}`)"
              @play="isRemotePlaying(p) ? toggle() : playRemote(p)"
            />
          </div>
          <div v-else class="empty"><h3>No playlists found for “{{ query }}”</h3><p class="muted">{{ searchState.playlists.error || 'Try other words.' }}</p></div>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.search-page {
  padding-top: 16px;
  container-type: inline-size;
}
@container (max-width: 980px) {
  .all-top {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  .video-shelf {
    grid-auto-columns: minmax(220px, calc(100% / 3)) !important;
  }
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
}
.all-top {
  display: grid;
  grid-template-columns: minmax(300px, 420px) minmax(0, 1fr);
  gap: 24px;
  margin-top: 8px;
}
.top-col .section-title,
.songs-col .section-title {
  margin-bottom: 16px;
}
.songs-col .section-head {
  margin-bottom: 0;
}
.top-card {
  position: relative;
  background: #181818;
  border-radius: 8px;
  padding: 20px;
  cursor: pointer;
  transition: background 0.25s;
  min-height: 234px;
}
.top-card:hover {
  background: #282828;
}
.top-art {
  width: 92px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.top-title {
  font-size: 32px;
  font-weight: 700;
  letter-spacing: -0.02em;
  margin: 20px 0 6px;
}
.top-sub {
  color: var(--muted);
  font-size: 14px;
}
.sep {
  margin: 0 6px;
}
.white {
  color: #fff;
}
.top-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
}
.top-play {
  position: absolute;
  right: 20px;
  bottom: 20px;
  opacity: 0;
  transform: translateY(8px);
  transition: opacity 0.25s, transform 0.25s;
}
.top-card:hover .top-play,
.top-play.show {
  opacity: 1;
  transform: none;
}
.skeleton-card .sk-art {
  width: 92px;
  height: 92px;
}
.skeleton-card .sk-line {
  height: 28px;
  width: 70%;
  margin-top: 24px;
}
.sk-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sk-row {
  height: 48px;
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

@media (max-width: 1100px) {
  .all-top {
    grid-template-columns: 1fr;
  }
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
    padding: 16px;
    min-height: 0;
  }
  .top-title {
    font-size: 24px;
    margin-top: 14px;
  }
  .top-play {
    display: none;
  }
  .video-shelf {
    grid-auto-columns: 260px;
  }
  .video-grid {
    grid-template-columns: 1fr;
    margin: 0;
    gap: 8px;
  }
}
</style>

<script setup>
// Home: quick tiles, recently played, your playlists, and shelves of popular music.
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import MediaCard from '../components/MediaCard.vue';
import VideoCard from '../components/VideoCard.vue';
import PlayButton from '../components/PlayButton.vue';
import MixCover from '../components/MixCover.vue';
import { library, likedTracks, downloadedTracks, recentlyPlayed, mostPlayed, getTrack, trackFromItem, webId } from '../store/library.js';
import { player, currentTrack, playList, playTracks, toggle } from '../store/player.js';
import { searchCatalog, getRemotePlaylist } from '../store/catalog.js';
import { canReachServer, onPhone } from '../store/net.js';
import { isLoggedIn, account } from '../store/account.js';
import { toast } from '../store/ui.js';
import { openTrackMenu, openPlaylistMenu, openVideo, newPlaylist, importFromDevice, openItem, playItem, isItemPlaying, openItemMenu } from '../store/actions.js';
import { releaseFeed } from '../store/artists.js';
import { mixes, madeForYou } from '../store/mixes.js';
import { plural } from '../lib/format.js';

const router = useRouter();
const filter = ref('all'); // all | music | videos

const greeting = computed(() => {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
});
const tint = computed(() => currentTrack.value?.color || recentlyPlayed.value[0]?.color || '#2a2a5a');

// ---------- quick tiles ----------
const tiles = computed(() => {
  const list = [
    { key: 'liked', name: 'Liked Songs', liked: true, ids: likedTracks.value.map((t) => t.id), ctx: { type: 'liked', name: 'Liked Songs' }, to: '/liked' },
    { key: 'downloads', name: 'Downloads', downloads: true, ids: downloadedTracks.value.map((t) => t.id), ctx: { type: 'downloads', name: 'Downloads' }, to: '/downloads' },
  ];
  const pls = [...library.playlists].sort((a, b) => (b.pinned - a.pinned) || b.updatedAt - a.updatedAt);
  for (const pl of pls.slice(0, 6)) list.push({ key: pl.id, name: pl.name, playlist: pl, ids: pl.trackIds, ctx: { type: 'playlist', id: pl.id, name: pl.name }, to: `/playlist/${pl.id}` });
  return list.slice(0, 8);
});
const isPlayingCtx = (ctx) => player.playing && player.context?.type === ctx.type && (ctx.id == null || player.context.id === ctx.id);
function playTile(tile) {
  if (isPlayingCtx(tile.ctx)) return toggle();
  if (tile.ids.length) playList(tile.ids, 0, tile.ctx);
  else router.push(tile.to);
}

// ---------- your music ----------
const recent = computed(() => recentlyPlayed.value.slice(0, 12));
const onRepeat = computed(() => mostPlayed.value.slice(0, 12));
const yourPlaylists = computed(() => library.playlists.slice(0, 12));
const newReleases = computed(() => releaseFeed.value.slice(0, 12).map((r) => ({ ...r, kind: 'album' })));
const isTrackPlaying = (t) => player.playing && currentTrack.value?.id === t.id;
function playFromList(list, i, ctx) {
  if (currentTrack.value?.id === list[i].id) return toggle();
  playTracks(list, i, ctx);
}

// ---------- made for you ----------
const mixCtx = (m) => ({ type: 'mix', id: m.id, name: m.title });
const playMix = (m) => (isPlayingCtx(mixCtx(m)) ? toggle() : playTracks(m.items, 0, mixCtx(m)));

// ---------- popular (from the catalog) ----------
const SHELVES = [
  { key: 'hits', title: 'Popular songs right now', type: 'songs', q: 'top hits this week' },
  { key: 'videos', title: 'Music videos', type: 'videos', q: 'new official music video' },
  { key: 'afro', title: 'Afrobeats & Amapiano', type: 'songs', q: 'afrobeats amapiano hits' },
  { key: 'lists', title: 'Popular playlists', type: 'playlists', q: 'top hits playlist' },
  { key: 'chill', title: 'Chill vibes', type: 'songs', q: 'chill rnb songs' },
];
const shelves = ref(Object.fromEntries(SHELVES.map((s) => [s.key, { items: [], loading: false, error: '' }])));
async function loadShelves() {
  for (const s of SHELVES) {
    const st = shelves.value[s.key];
    if (st.items.length || st.loading) continue;
    st.loading = true;
    searchCatalog(s.type, s.q)
      .then((r) => (st.items = r.slice(0, 16)))
      .catch((e) => (st.error = e.message))
      .finally(() => (st.loading = false));
  }
}
watch(canReachServer, (ok) => ok && loadShelves(), { immediate: true });
const asTrack = (r) => getTrack(webId(r.id)) || trackFromItem(r);
const shelfTracks = (key) => shelves.value[key].items.map(asTrack);
const showShelf = (s) => filter.value === 'all' || (filter.value === 'videos' ? s.type === 'videos' : s.type !== 'videos');

async function playRemote(p) {
  try {
    const remote = await getRemotePlaylist(p.id);
    if (!remote.items.length) return toast('This playlist is empty.');
    playTracks(remote.items, 0, { type: 'remote', id: p.id, name: remote.title });
  } catch (e) {
    toast(e.message);
  }
}
const isRemotePlaying = (p) => player.playing && player.context?.type === 'remote' && player.context.id === p.id;

const nothingYet = computed(() => !library.tracks.length && !library.playlists.length && !recent.value.length);
</script>

<template>
  <div class="page home">
    <header class="page-header home-head" :style="{ '--tint': tint }">
      <div class="chips">
        <button class="chip" :class="{ on: filter === 'all' }" @click="filter = 'all'">All</button>
        <button class="chip" :class="{ on: filter === 'music' }" @click="filter = 'music'">Music</button>
        <button class="chip" :class="{ on: filter === 'videos' }" @click="filter = 'videos'">Videos</button>
      </div>
      <h1 class="page-title desktop-only greet">{{ greeting }}{{ isLoggedIn && account.user?.name ? `, ${account.user.name.split(' ')[0]}` : '' }}</h1>
      <div class="tiles">
        <div v-for="t in tiles" :key="t.key" class="tile" role="button" tabindex="0" @click="router.push(t.to)" @keydown.enter="router.push(t.to)" @contextmenu.prevent="t.playlist && openPlaylistMenu($event, t.playlist)">
          <CoverArt :playlist="t.playlist" :liked="t.liked" :downloads="t.downloads" class="tile-cover" />
          <span class="tile-name">{{ t.name }}</span>
          <PlayButton v-if="t.ids.length" class="tile-play desktop-only" :class="{ show: isPlayingCtx(t.ctx) }" :playing="isPlayingCtx(t.ctx)" :size="32" @click.stop="playTile(t)" />
        </div>
      </div>
    </header>

    <div v-if="!isLoggedIn && !onPhone()" class="signin-banner">
      <div>
        <strong>Keep your music on every device</strong>
        <p>Sign in with just your email. Your playlists, Liked Songs and Downloads follow you.</p>
      </div>
      <router-link to="/account" class="btn btn-white btn-md">Sign in</router-link>
    </div>

    <section v-if="nothingYet && filter !== 'videos'" class="section start">
      <div class="start-card">
        <Icon name="search" :size="28" />
        <div>
          <h3>Find something to play</h3>
          <p class="muted">Search for any song, artist or video. Play it straight away, add it to a playlist, or tap Download to keep it.</p>
        </div>
        <router-link :to="{ name: 'search' }" class="btn btn-white btn-md">Search</router-link>
      </div>
      <div class="start-actions">
        <button class="btn btn-outline btn-md" @click="newPlaylist()"><Icon name="plus" :size="16" /> Create playlist</button>
        <button class="btn btn-outline btn-md" @click="importFromDevice"><Icon name="upload" :size="16" /> Import songs from this device</button>
      </div>
    </section>

    <section v-if="recent.length && filter !== 'videos'" class="section">
      <div class="section-head"><h2 class="section-title">Recently played</h2></div>
      <div class="shelf">
        <MediaCard
          v-for="(t, i) in recent"
          :key="t.id"
          :title="t.title"
          :subtitle="t.artist"
          :track="t"
          :explicit="t.explicit"
          :playing="isTrackPlaying(t)"
          @open="playFromList(recent, i, { type: 'recent', name: 'Recently played' })"
          @play="playFromList(recent, i, { type: 'recent', name: 'Recently played' })"
          @menu="openTrackMenu($event, t)"
        />
      </div>
    </section>

    <section v-if="madeForYou.length && filter !== 'videos'" class="section">
      <div class="section-head"><h2 class="section-title">Made for you</h2></div>
      <div class="shelf">
        <MediaCard
          v-for="m in madeForYou"
          :key="m.id"
          :title="m.title"
          :subtitle="m.description"
          :playing="isPlayingCtx(mixCtx(m))"
          @open="router.push(`/mix/${m.id}`)"
          @play="playMix(m)"
        >
          <template #cover><MixCover :mix="m" /></template>
        </MediaCard>
      </div>
    </section>

    <section v-if="yourPlaylists.length && filter !== 'videos'" class="section">
      <div class="section-head">
        <h2 class="section-title"><router-link to="/library">Your playlists</router-link></h2>
        <router-link to="/library" class="section-link">Show all</router-link>
      </div>
      <div class="shelf">
        <MediaCard
          v-for="pl in yourPlaylists"
          :key="pl.id"
          :title="pl.name"
          :subtitle="`${pl.owner || 'By you'} · ${plural(pl.trackIds.length, 'song')}`"
          :playlist="pl"
          :playing="isPlayingCtx({ type: 'playlist', id: pl.id })"
          @open="router.push(`/playlist/${pl.id}`)"
          @play="isPlayingCtx({ type: 'playlist', id: pl.id }) ? toggle() : playList(pl.trackIds, 0, { type: 'playlist', id: pl.id, name: pl.name })"
          @menu="openPlaylistMenu($event, pl)"
        />
      </div>
    </section>

    <section v-if="newReleases.length && filter !== 'videos'" class="section">
      <div class="section-head">
        <h2 class="section-title"><router-link to="/whats-new">New releases from artists you follow</router-link></h2>
        <router-link to="/whats-new" class="section-link">Show all</router-link>
      </div>
      <div class="shelf">
        <MediaCard
          v-for="r in newReleases"
          :key="r.id"
          :title="r.title"
          :subtitle="[r.label, r.artistName || r.artist].filter(Boolean).join(' • ')"
          :src="r.thumbnail || r.cover"
          :playing="isItemPlaying(r)"
          @open="openItem(r)"
          @play="playItem(r)"
          @menu="openItemMenu($event, r)"
        />
      </div>
    </section>

    <section v-if="library.artists.length && filter !== 'videos'" class="section">
      <div class="section-head">
        <h2 class="section-title">Artists you follow</h2>
      </div>
      <div class="shelf">
        <MediaCard
          v-for="a in library.artists.slice(0, 16)"
          :key="a.id"
          :title="a.name"
          subtitle="Artist"
          :src="a.picture"
          round
          :playing="isItemPlaying({ kind: 'artist', id: a.id })"
          @open="router.push(`/artist/${a.id}`)"
          @play="playItem({ kind: 'artist', id: a.id })"
          @menu="openItemMenu($event, { kind: 'artist', id: a.id, name: a.name, thumbnail: a.picture })"
        />
      </div>
    </section>

    <section v-if="mixes.playlists.length && filter !== 'videos'" class="section">
      <div class="section-head"><h2 class="section-title">Playlists for you</h2></div>
      <div class="shelf">
        <MediaCard
          v-for="p in mixes.playlists"
          :key="p.id"
          :title="p.title"
          :subtitle="`Because you like ${p.reason}`"
          :src="p.thumbnail"
          :playing="isRemotePlaying(p)"
          @open="openItem(p)"
          @play="isRemotePlaying(p) ? toggle() : playRemote(p)"
          @menu="openItemMenu($event, p)"
        />
      </div>
    </section>

    <section v-if="onRepeat.length && filter !== 'videos'" class="section">
      <div class="section-head"><h2 class="section-title">On repeat</h2></div>
      <div class="shelf">
        <MediaCard
          v-for="(t, i) in onRepeat"
          :key="t.id"
          :title="t.title"
          :subtitle="t.artist"
          :track="t"
          :playing="isTrackPlaying(t)"
          @open="playFromList(onRepeat, i, { type: 'repeat', name: 'On repeat' })"
          @play="playFromList(onRepeat, i, { type: 'repeat', name: 'On repeat' })"
          @menu="openTrackMenu($event, t)"
        />
      </div>
    </section>

    <template v-for="s in SHELVES" :key="s.key">
      <section v-if="showShelf(s) && (shelves[s.key].items.length || shelves[s.key].loading)" class="section">
        <div class="section-head">
          <h2 class="section-title">{{ s.title }}</h2>
          <router-link :to="{ name: 'search', query: { q: s.q } }" class="section-link">Show all</router-link>
        </div>

        <div v-if="shelves[s.key].loading && !shelves[s.key].items.length" class="shelf">
          <div v-for="i in 6" :key="i" class="skeleton sk-card"></div>
        </div>

        <div v-else-if="s.type === 'videos'" class="shelf video-shelf">
          <VideoCard
            v-for="v in shelves[s.key].items"
            :key="v.id"
            :video="v"
            @open="openVideo(v, shelves[s.key].items, { type: 'video', name: s.title })"
            @menu="openTrackMenu($event, v, { list: shelves[s.key].items, context: { type: 'video', name: s.title } })"
          />
        </div>

        <div v-else-if="s.type === 'playlists'" class="shelf">
          <MediaCard
            v-for="p in shelves[s.key].items"
            :key="p.id"
            :title="p.title"
            :subtitle="[p.owner, p.count ? plural(p.count, 'song') : ''].filter(Boolean).join(' · ')"
            :src="p.thumbnail"
            :playing="isRemotePlaying(p)"
            @open="router.push(`/list/${p.id}`)"
            @play="isRemotePlaying(p) ? toggle() : playRemote(p)"
          />
        </div>

        <div v-else class="shelf">
          <MediaCard
            v-for="(t, i) in shelfTracks(s.key)"
            :key="t.id"
            :title="t.title"
            :subtitle="t.artist"
            :track="t"
            :explicit="t.explicit"
            :playing="isTrackPlaying(t)"
            @open="playFromList(shelfTracks(s.key), i, { type: 'home', name: s.title })"
            @play="playFromList(shelfTracks(s.key), i, { type: 'home', name: s.title })"
            @menu="openTrackMenu($event, t, { list: shelfTracks(s.key), context: { type: 'home', name: s.title } })"
          />
        </div>
      </section>
    </template>

    <p v-if="!canReachServer" class="muted offline-note">Popular music shows up here when Mantify can reach its server.</p>
  </div>
</template>

<style scoped>
.home-head {
  padding-top: 16px;
  padding-bottom: 8px;
}
.greet {
  margin: 20px 0 16px;
  font-size: 32px;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-top: 16px;
}
.greet + .tiles {
  margin-top: 0;
}
.tile {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 64px;
  border-radius: 4px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.1);
  cursor: pointer;
  transition: background 0.2s;
  padding-right: 8px;
}
.tile:hover {
  background: rgba(255, 255, 255, 0.2);
}
.tile-cover {
  width: 64px;
  height: 64px;
  border-radius: 0;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.tile-name {
  flex: 1;
  min-width: 0;
  font-weight: 700;
  font-size: 14px;
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.tile-play {
  opacity: 0;
  transition: opacity 0.2s;
  flex: none;
}
.tile:hover .tile-play,
.tile-play.show {
  opacity: 1;
}
.signin-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 24px;
  padding: 16px 20px;
  border-radius: 8px;
  background: linear-gradient(90deg, #1f3d2a, #1c2a3d);
}
.signin-banner p {
  color: rgba(255, 255, 255, 0.8);
  font-size: 14px;
  margin-top: 4px;
}
.start-card {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 24px;
  border-radius: 8px;
  background: #1f1f1f;
}
.start-card h3 {
  font-size: 20px;
  font-weight: 700;
  margin-bottom: 4px;
}
.start-card > div {
  flex: 1;
}
.start-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.sk-card {
  aspect-ratio: 0.78;
  margin: 12px;
}
.video-shelf {
  grid-auto-columns: minmax(240px, calc(100% / 4));
}
.offline-note {
  margin-top: 32px;
  font-size: 14px;
}
@media (max-width: 1200px) {
  .tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 899px) {
  .home-head {
    padding-top: 4px;
    background: linear-gradient(180deg, color-mix(in srgb, var(--tint) 45%, #000) 0%, #000 100%);
  }
  .tiles {
    gap: 8px;
  }
  .tile {
    height: 56px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.12);
  }
  .tile-cover {
    width: 56px;
    height: 56px;
  }
  .tile-name {
    font-size: 13px;
  }
  .signin-banner {
    flex-direction: column;
    align-items: flex-start;
  }
  .start-card {
    flex-direction: column;
    align-items: flex-start;
  }
  .video-shelf {
    grid-auto-columns: 260px;
  }
}
</style>

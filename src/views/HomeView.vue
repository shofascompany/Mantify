<script setup>
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import MediaCard from '../components/MediaCard.vue';
import PlayButton from '../components/PlayButton.vue';
import { library, likedTracks, recentlyPlayed, mostPlayed } from '../store/library.js';
import { player, currentTrack, playList, toggle } from '../store/player.js';
import { newPlaylist, importFromDevice } from '../store/actions.js';
import { youtubeId, plural } from '../lib/format.js';

const router = useRouter();
const q = ref('');

const greeting = computed(() => {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
});

const tint = computed(() => currentTrack.value?.color || recentlyPlayed.value[0]?.color || '#3b2566');

// Quick-access tiles (like the top of a music app home screen)
const tiles = computed(() => {
  const list = [
    { key: 'liked', name: 'Liked Songs', liked: true, ids: likedTracks.value.map((t) => t.id), ctx: { type: 'liked', name: 'Liked Songs' }, to: '/liked' },
    { key: 'all', name: 'All Songs', all: true, ids: library.tracks.map((t) => t.id), ctx: { type: 'library', name: 'Your Library' }, to: '/library' },
  ];
  for (const pl of library.playlists.slice(0, 6)) {
    list.push({ key: pl.id, name: pl.name, playlist: pl, ids: pl.trackIds, ctx: { type: 'playlist', id: pl.id, name: pl.name }, to: `/playlist/${pl.id}` });
  }
  return list;
});

const isPlayingCtx = (ctx) => player.playing && player.context?.type === ctx.type && (ctx.id == null || player.context.id === ctx.id);
function playTile(tile) {
  if (isPlayingCtx(tile.ctx)) return toggle();
  if (tile.ids.length) playList(tile.ids, 0, tile.ctx);
}

function search() {
  const v = q.value.trim();
  if (!v) return router.push('/youtube');
  const id = /youtu/i.test(v) ? youtubeId(v) : null;
  if (id) router.push({ path: '/convert', query: { v: id } });
  else router.push({ path: '/youtube', query: { q: v } });
}

const recent = computed(() => recentlyPlayed.value.slice(0, 12));
const added = computed(() => library.tracks.slice(0, 12));
const onRepeat = computed(() => mostPlayed.value.slice(0, 12));

function playFrom(list, i, name) {
  playList(list.map((t) => t.id), i, { type: 'library', name });
}
const trackPlaying = (t) => player.playing && currentTrack.value?.id === t.id;
function cardPlay(list, i, name) {
  if (currentTrack.value?.id === list[i].id) toggle();
  else playFrom(list, i, name);
}
</script>

<template>
  <div class="page home">
    <header class="page-header" :style="{ '--tint': tint }">
      <h1 class="page-title">{{ greeting }}</h1>
      <div class="tiles">
        <div v-for="t in tiles" :key="t.key" class="tile" @click="router.push(t.to)">
          <CoverArt :track="null" :playlist="t.playlist" :liked="t.liked" :all="t.all" class="tile-cover" />
          <span class="tile-name ellipsis">{{ t.name }}</span>
          <PlayButton v-if="t.ids.length" class="tile-play" :class="{ show: isPlayingCtx(t.ctx) }" :playing="isPlayingCtx(t.ctx)" :size="40" @click.stop="playTile(t)" />
        </div>
      </div>
    </header>

    <section class="hero">
      <div class="hero-text">
        <span class="kicker">Get music</span>
        <h2>Any song from YouTube, as an MP3 on your phone</h2>
        <p class="muted">Search YouTube, tap <strong>Select</strong>, then <strong>Download</strong>. It's saved to your phone and ready to play here.</p>
      </div>
      <form class="hero-search" @submit.prevent="search">
        <div class="search-field">
          <Icon name="search" :size="18" />
          <input v-model="q" class="input" placeholder="Search YouTube or paste a link" enterkeyhint="search" />
        </div>
        <button class="btn btn-primary" type="submit">Search</button>
      </form>
    </section>

    <template v-if="library.ready && !library.tracks.length">
      <section class="welcome">
        <h2 class="section-title">Welcome to Mantify</h2>
        <div class="steps">
          <div class="step"><span>1</span><div><strong>Search YouTube</strong><p class="muted">Find any song or paste a link.</p></div></div>
          <div class="step"><span>2</span><div><strong>Tap Select</strong><p class="muted">The button at the top of the video page.</p></div></div>
          <div class="step"><span>3</span><div><strong>Download MP3</strong><p class="muted">Saved to your phone and your library.</p></div></div>
        </div>
        <div class="welcome-actions">
          <router-link to="/youtube" class="btn btn-primary"><Icon name="video" :size="18" /> Search YouTube</router-link>
          <button class="btn btn-outline" @click="importFromDevice"><Icon name="upload" :size="18" /> Import songs from this device</button>
        </div>
      </section>
    </template>

    <section v-if="recent.length" class="section">
      <div class="section-head"><h2 class="section-title">Recently played</h2></div>
      <div class="shelf">
        <MediaCard
          v-for="(t, i) in recent"
          :key="t.id"
          :title="t.title"
          :subtitle="t.artist"
          :track="t"
          :playing="trackPlaying(t)"
          @open="cardPlay(recent, i, 'Recently played')"
          @play="cardPlay(recent, i, 'Recently played')"
        />
      </div>
    </section>

    <section v-if="added.length" class="section">
      <div class="section-head">
        <h2 class="section-title">Recently added</h2>
        <router-link to="/library" class="section-link">Show all</router-link>
      </div>
      <div class="shelf">
        <MediaCard
          v-for="(t, i) in added"
          :key="t.id"
          :title="t.title"
          :subtitle="t.artist"
          :track="t"
          :playing="trackPlaying(t)"
          @open="cardPlay(added, i, 'Recently added')"
          @play="cardPlay(added, i, 'Recently added')"
        />
      </div>
    </section>

    <section v-if="library.tracks.length" class="section">
      <div class="section-head">
        <h2 class="section-title">Your playlists</h2>
        <button class="section-link" @click="newPlaylist()">+ New playlist</button>
      </div>
      <div class="shelf">
        <MediaCard
          title="Liked Songs"
          :subtitle="plural(likedTracks.length, 'song')"
          liked
          :playing="isPlayingCtx({ type: 'liked' })"
          @open="router.push('/liked')"
          @play="playTile(tiles[0])"
        />
        <MediaCard
          v-for="pl in library.playlists"
          :key="pl.id"
          :title="pl.name"
          :subtitle="pl.description || plural(pl.trackIds.length, 'song')"
          :playlist="pl"
          :playing="isPlayingCtx({ type: 'playlist', id: pl.id })"
          @open="router.push(`/playlist/${pl.id}`)"
          @play="playTile({ ids: pl.trackIds, ctx: { type: 'playlist', id: pl.id, name: pl.name } })"
        />
      </div>
    </section>

    <section v-if="onRepeat.length >= 3" class="section">
      <div class="section-head"><h2 class="section-title">On repeat</h2></div>
      <div class="shelf">
        <MediaCard
          v-for="(t, i) in onRepeat"
          :key="t.id"
          :title="t.title"
          :subtitle="`${t.artist} · ${plural(t.playCount, 'play')}`"
          :track="t"
          :playing="trackPlaying(t)"
          @open="cardPlay(onRepeat, i, 'On repeat')"
          @play="cardPlay(onRepeat, i, 'On repeat')"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.page-header {
  padding-bottom: 28px;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 10px;
  margin-top: 22px;
}
.tile {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
  height: 64px;
  border-radius: 6px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.08);
  cursor: pointer;
  transition: background 0.2s;
  padding-right: 60px;
}
.tile:hover {
  background: rgba(255, 255, 255, 0.16);
}
.tile-cover {
  width: 64px;
  height: 64px;
  border-radius: 0;
  box-shadow: 4px 0 16px rgba(0, 0, 0, 0.4);
}
.tile-name {
  font-weight: 700;
  font-size: 15px;
}
.tile-play {
  position: absolute;
  right: 12px;
  opacity: 0;
  transition: opacity 0.2s;
}
.tile:hover .tile-play,
.tile-play.show {
  opacity: 1;
}
.hero {
  margin-top: 8px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 420px);
  align-items: center;
  gap: 24px;
  padding: 26px 28px;
  border-radius: 16px;
  background: radial-gradient(120% 140% at 0% 0%, rgba(181, 123, 255, 0.28), transparent 55%),
    radial-gradient(120% 140% at 100% 100%, rgba(255, 95, 162, 0.2), transparent 55%), #121212;
  border: 1px solid #1f1f1f;
}
.kicker {
  font-size: 12px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  color: var(--accent);
}
.hero h2 {
  font-size: 24px;
  font-weight: 800;
  margin: 6px 0 8px;
  letter-spacing: -0.01em;
}
.hero p {
  line-height: 1.5;
  font-size: 14px;
}
.hero-search {
  display: flex;
  gap: 8px;
}
.hero-search .search-field {
  flex: 1;
}
.hero-search .btn {
  height: 44px;
}
.welcome {
  margin-top: 32px;
}
.steps {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  margin-top: 14px;
}
.step {
  display: flex;
  gap: 14px;
  padding: 18px;
  border-radius: 12px;
  background: #121212;
}
.step > span {
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 50%;
  background: var(--accent-grad);
  color: #000;
  font-weight: 800;
  display: grid;
  place-items: center;
}
.step p {
  font-size: 13.5px;
  margin-top: 4px;
}
.welcome-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 18px;
}
@media (max-width: 899px) {
  .tiles {
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 16px;
  }
  .tile {
    height: 56px;
    gap: 10px;
    padding-right: 8px;
  }
  .tile-cover {
    width: 56px;
    height: 56px;
  }
  .tile-name {
    font-size: 13px;
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .tile-play {
    display: none;
  }
  .hero {
    grid-template-columns: 1fr;
    padding: 20px;
  }
  .hero h2 {
    font-size: 20px;
  }
  .steps {
    grid-template-columns: 1fr;
  }
}
</style>

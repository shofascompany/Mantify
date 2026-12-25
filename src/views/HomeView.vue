<script setup>
// Home: your playlists first, then what you played recently, then recommendations (a featured mix,
// your mixes, the songs on your phone, new releases, playlists for you) and shelves of popular music.
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import MediaCard from '../components/MediaCard.vue';
import VideoCard from '../components/VideoCard.vue';
import PlayButton from '../components/PlayButton.vue';
import MixCover from '../components/MixCover.vue';
import { library, recentlyPlayed, phoneTracks, getTrack, trackFromItem, webId } from '../store/library.js';
import { player, currentTrack, playList, playTracks, toggle } from '../store/player.js';
import { searchCatalog, getRemotePlaylist } from '../store/catalog.js';
import { canReachServer } from '../store/net.js';
import { isLoggedIn, account } from '../store/account.js';
import { toast, toastError } from '../store/ui.js';
import { openTrackMenu, openPlaylistMenu, openVideo, newPlaylist, openItem, playItem, isItemPlaying, openItemMenu } from '../store/actions.js';
import { releaseFeed } from '../store/artists.js';
import { mixes, madeForYou, earlierMixes, mixDayLabel } from '../store/mixes.js';
import { wrappedOpen, canMakeWrapped } from '../store/stats.js';
import { phoneMusic, allowPhoneMusic } from '../store/phoneMusic.js';
import { plural } from '../lib/format.js';

const router = useRouter();
const filter = ref('all'); // all | music | videos

const greeting = computed(() => {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
});
const tint = computed(() => currentTrack.value?.color || recentlyPlayed.value[0]?.color || '#2a2a5a');
const isPlayingCtx = (ctx) => player.playing && player.context?.type === ctx.type && (ctx.id == null || player.context.id === ctx.id);

// ---------- featured: one of your mixes (a different one each day), else the last song you played ----------
const featured = computed(() => {
  const list = madeForYou.value;
  if (list.length) {
    const day = Math.floor(Date.now() / 864e5);
    return { mix: list[day % list.length] };
  }
  const t = recentlyPlayed.value[0];
  return t ? { track: t } : null;
});
const featuredPlaying = computed(() => {
  const f = featured.value;
  if (!f) return false;
  return f.mix ? isPlayingCtx(mixCtx(f.mix)) : player.playing && currentTrack.value?.id === f.track.id;
});
function openFeatured() {
  const f = featured.value;
  if (f?.mix) router.push(`/mix/${f.mix.id}`);
  else if (f?.track) playFeatured();
}
function playFeatured() {
  const f = featured.value;
  if (!f) return;
  if (f.mix) return playMix(f.mix);
  playFromList(recent.value, 0, { type: 'recent', name: 'Recently played' });
}

// ---------- your music ----------
const recent = computed(() => recentlyPlayed.value.slice(0, 12));
const yourPlaylists = computed(() => library.playlists.slice(0, 12));
const fromPhone = computed(() => phoneTracks.value.slice(0, 12));
const phoneCtx = { type: 'phone', name: 'On this phone' };
const playFromPhone = (i) => {
  const t = fromPhone.value[i];
  if (currentTrack.value?.id === t.id) return toggle();
  playList(phoneTracks.value.map((x) => x.id), i, phoneCtx);
};
// The songs on this phone are hidden until you allow it: a small card offers that (until dismissed).
const phoneOfferHidden = ref(localStorage.getItem('mantify.phoneOfferHidden') === '1');
const showPhoneOffer = computed(() => phoneMusic.supported && !phoneOfferHidden.value && !['granted', 'unknown'].includes(phoneMusic.access));
function hidePhoneOffer() {
  phoneOfferHidden.value = true;
  localStorage.setItem('mantify.phoneOfferHidden', '1');
}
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
// A pool of genres; a few are shown each day (rotating), so the recommendations keep changing.
const GENRE_POOL = [
  { key: 'afro', title: 'Afrobeats hits', type: 'songs', q: 'afrobeats hits' },
  { key: 'amapiano', title: 'Amapiano', type: 'playlists', q: 'amapiano playlist' },
  { key: 'amasongs', title: 'Amapiano heat', type: 'songs', q: 'amapiano hits' },
  { key: 'hiphop', title: 'Hip-Hop & Rap', type: 'songs', q: 'hip hop rap hits' },
  { key: 'rnb', title: 'R&B & chill', type: 'songs', q: 'chill rnb songs' },
  { key: 'dance', title: 'Dance & house', type: 'songs', q: 'dance house hits' },
  { key: 'reggae', title: 'Reggae & dancehall', type: 'songs', q: 'reggae dancehall hits' },
  { key: 'latin', title: 'Latin hits', type: 'songs', q: 'latin reggaeton hits' },
  { key: 'pop', title: 'Pop picks', type: 'songs', q: 'pop hits' },
  { key: 'rock', title: 'Rock', type: 'songs', q: 'rock hits' },
  { key: 'country', title: 'Country', type: 'songs', q: 'country hits' },
  { key: 'gospellists', title: 'Gospel & worship playlists', type: 'playlists', q: 'gospel worship playlist' },
];
const dow = new Date().getDay(); // 0 = Sunday
function pickGenres(n) {
  const start = (dow * 3) % GENRE_POOL.length;
  const out = [];
  for (let i = 0; i < GENRE_POOL.length && out.length < n; i++) out.push(GENRE_POOL[(start + i) % GENRE_POOL.length]);
  return out;
}
// On Sundays, lead with gospel / worship.
const SUNDAY = [
  { key: 'gospel', title: 'Sunday gospel', type: 'songs', q: 'gospel worship songs' },
  { key: 'worshiplists', title: 'Praise & worship playlists', type: 'playlists', q: 'praise worship gospel playlist' },
];
const SHELVES = (() => {
  const list = [
    { key: 'hits', title: 'Popular songs right now', type: 'songs', q: 'top hits this week' },
    ...(dow === 0 ? SUNDAY : []),
    ...pickGenres(6),
    { key: 'videos', title: 'Music videos', type: 'videos', q: 'new official music video' },
    { key: 'lists', title: 'Popular playlists', type: 'playlists', q: 'top hits playlist' },
  ];
  const seen = new Set();
  return list.filter((s) => !seen.has(s.key) && seen.add(s.key));
})();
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
    toastError(e.message);
  }
}
const isRemotePlaying = (p) => player.playing && player.context?.type === 'remote' && player.context.id === p.id;

const nothingYet = computed(() => !library.tracks.length && !library.playlists.length && !recent.value.length && !showPhoneOffer.value);

// Wrapped comes out at the end of November and stays through December.
const wrappedYear = new Date().getFullYear();
const wrappedTime = wrappedOpen(wrappedYear);

// Earlier days' mixes, grouped by the day they were made (newest day first).
const earlierByDay = computed(() => {
  const groups = [];
  for (const m of earlierMixes.value) {
    let g = groups.find((x) => x.day === m.made);
    if (!g) groups.push((g = { day: m.made, label: mixDayLabel(m.made), mixes: [] }));
    g.mixes.push(m);
  }
  return groups;
});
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

    </header>

    <!-- the songs on this phone, until you allow Mantify to show them -->
    <div v-if="showPhoneOffer && filter !== 'videos'" class="glass-card phone-offer">
      <span class="po-ic"><Icon name="phone" :size="22" /></span>
      <div class="po-text">
        <strong>Play the music on your phone</strong>
        <p>Every song on this phone, right here in Mantify. No voice notes or chat audio.</p>
      </div>
      <button class="btn btn-white btn-sm" @click="allowPhoneMusic">{{ phoneMusic.access === 'denied' ? 'Settings' : 'Allow' }}</button>
      <button class="icon-btn" aria-label="Not now" @click="hidePhoneOffer"><Icon name="close" :size="16" /></button>
    </div>

    <section v-if="nothingYet && filter !== 'videos'" class="section start">
      <div class="start-card">
        <Icon name="search" :size="28" />
        <div>
          <h3>Find something to play</h3>
          <p class="muted">Search for any song, artist or video. Play it straight away, add it to a playlist, or download it to keep it.</p>
        </div>
        <router-link :to="{ name: 'search' }" class="btn btn-white btn-md">Search</router-link>
      </div>
      <div class="start-actions">
        <button class="btn btn-outline btn-md" @click="newPlaylist()"><Icon name="plus" :size="16" /> Create playlist</button>
      </div>
    </section>

    <!-- 1. your playlists -->
    <section v-if="yourPlaylists.length && filter !== 'videos'" class="section first">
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

    <!-- 2. recently played -->
    <section v-if="recent.length && filter !== 'videos'" class="section">
      <div class="section-head">
        <h2 class="section-title"><router-link to="/recents">Recently played</router-link></h2>
        <router-link to="/recents" class="section-link">Show all</router-link>
      </div>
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

    <!-- Wrapped: in season, and only once there's enough listening to make one -->
    <RouterLink v-if="wrappedTime && canMakeWrapped && filter !== 'videos'" to="/wrapped" class="wrapped-banner">
      <span class="wb-shape a" aria-hidden="true"></span>
      <span class="wb-shape b" aria-hidden="true"></span>
      <span class="wb-text">
        <small>Mantify Wrapped</small>
        <strong>Your {{ wrappedYear }} in music is here</strong>
        <span>Your top songs, artists and genres of the year.</span>
      </span>
      <span class="wb-go">Let's go <Icon name="arrow-right" :size="16" /></span>
    </RouterLink>

    <!-- 3. recommendations: one of your mixes (a different one each day), then all of them -->
    <section v-if="featured && filter !== 'videos'" class="section">
      <div class="section-head"><h2 class="section-title">{{ featured.mix ? 'Picked for you today' : 'Jump back in' }}</h2></div>
      <div class="hero" :style="{ '--hero': featured.mix ? featured.mix.color : featured.track.color || tint }" role="button" tabindex="0" @click="openFeatured" @keydown.enter="openFeatured">
        <div class="hero-glow" aria-hidden="true"></div>
        <div class="hero-art">
          <MixCover v-if="featured.mix" :mix="featured.mix" />
          <CoverArt v-else :track="featured.track" big />
        </div>
        <div class="hero-text">
          <span class="hero-kicker">{{ featured.mix ? 'Made for you' : 'Played last' }}</span>
          <h2 class="hero-title clamp-2">{{ featured.mix ? featured.mix.title : featured.track.title }}</h2>
          <p class="hero-sub clamp-2">{{ featured.mix ? featured.mix.description : featured.track.artist }}</p>
          <div class="hero-actions">
            <PlayButton :playing="featuredPlaying" :size="48" @click.stop="playFeatured" />
            <span v-if="featured.mix" class="hero-count">{{ plural(featured.mix.items.length, 'song') }}</span>
          </div>
        </div>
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

    <section v-for="g in earlierByDay" :key="g.day" v-show="filter !== 'videos'" class="section">
      <div class="section-head"><h2 class="section-title">Mixes from {{ g.label.toLowerCase() }}</h2></div>
      <div class="shelf">
        <MediaCard
          v-for="m in g.mixes"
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

    <section v-if="fromPhone.length && filter !== 'videos'" class="section">
      <div class="section-head">
        <h2 class="section-title"><router-link to="/phone">From your phone</router-link></h2>
        <router-link to="/phone" class="section-link">Show all</router-link>
      </div>
      <div class="shelf">
        <MediaCard
          v-for="(t, i) in fromPhone"
          :key="t.id"
          :title="t.title"
          :subtitle="t.artist"
          :track="t"
          :playing="isTrackPlaying(t)"
          @open="playFromPhone(i)"
          @play="playFromPhone(i)"
          @menu="openTrackMenu($event, t)"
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

    <template v-for="s in SHELVES" :key="s.key">
      <section v-if="showShelf(s) && (shelves[s.key].items.length || shelves[s.key].loading)" class="section">
        <div class="section-head">
          <h2 class="section-title">{{ s.title }}</h2>
          <router-link :to="s.type === 'playlists' ? '/ready-made' : { name: 'search', query: { q: s.q } }" class="section-link">Show all</router-link>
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
/* Wrapped banner (December) */
.wrapped-banner {
  position: relative;
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 8px 0 28px;
  padding: 22px 20px;
  border-radius: 16px;
  overflow: hidden;
  isolation: isolate;
  color: #fff;
  text-decoration: none;
  background: linear-gradient(120deg, #2d46b9, #af2896 70%, #e8115b);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.35);
  transition: transform 0.2s;
}
.wrapped-banner:hover {
  transform: translateY(-2px);
}
.wb-shape {
  position: absolute;
  z-index: -1;
  border-radius: 50%;
}
.wb-shape.a {
  width: 220px;
  height: 220px;
  right: -60px;
  top: -90px;
  background: radial-gradient(circle, rgba(30, 215, 96, 0.75), transparent 65%);
}
.wb-shape.b {
  width: 160px;
  height: 160px;
  left: 30%;
  bottom: -110px;
  background: radial-gradient(circle, rgba(255, 200, 100, 0.6), transparent 65%);
}
.wb-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.wb-text small {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  opacity: 0.85;
}
.wb-text strong {
  font-size: 24px;
  font-weight: 900;
  letter-spacing: -0.02em;
  line-height: 1.1;
}
.wb-text span {
  font-size: 14px;
  opacity: 0.9;
}
.wb-go {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 40px;
  padding: 0 18px;
  border-radius: 20px;
  background: #fff;
  color: #000;
  font-weight: 700;
  font-size: 14px;
}
@media (max-width: 899px) {
  .wrapped-banner {
    flex-direction: column;
    align-items: flex-start;
  }
  .wb-text strong {
    font-size: 21px;
  }
}
/* featured mix: a frosted card lit by the mix's colour */
.hero {
  position: relative;
  display: flex;
  align-items: center;
  gap: 24px;
  margin-top: 4px;
  padding: 20px;
  border-radius: 16px;
  overflow: hidden;
  cursor: pointer;
  isolation: isolate;
  background: linear-gradient(120deg, color-mix(in srgb, var(--hero) 38%, rgba(255, 255, 255, 0.04)), rgba(255, 255, 255, 0.04) 70%);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 18px 50px rgba(0, 0, 0, 0.35);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  transition: transform 0.2s, border-color 0.2s;
}
.hero:hover {
  border-color: rgba(255, 255, 255, 0.18);
}
.hero:active {
  transform: scale(0.99);
}
.hero-glow {
  position: absolute;
  z-index: -1;
  width: 70%;
  aspect-ratio: 1;
  left: -15%;
  top: -60%;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--hero) 70%, transparent) 0%, transparent 65%);
  filter: blur(20px);
  opacity: 0.7;
  pointer-events: none;
}
.hero-art {
  width: 168px;
  flex: none;
  border-radius: 10px;
  overflow: hidden;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.5);
}
.hero-art :deep(.cover) {
  border-radius: 10px;
}
.hero-text {
  min-width: 0;
  flex: 1;
}
.hero-kicker {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.78);
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.hero-title {
  font-size: clamp(26px, 3.4vw, 44px);
  font-weight: 900;
  letter-spacing: -0.03em;
  line-height: 1.05;
  margin: 10px 0 6px;
}
.hero-sub {
  color: rgba(255, 255, 255, 0.75);
  font-size: 14px;
  line-height: 1.4;
}
.hero-actions {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 14px;
}
.hero-count {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
}
.phone-offer {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 20px;
  padding: 14px 12px 14px 16px;
}
.po-ic {
  width: 44px;
  height: 44px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: linear-gradient(135deg, #e8115b, #f59b23);
}
.po-text {
  flex: 1;
  min-width: 0;
}
.po-text p {
  color: rgba(255, 255, 255, 0.72);
  font-size: 13px;
  margin-top: 2px;
}
.start-card {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 24px;
  border-radius: 14px;
  background: var(--glass);
  border: 1px solid var(--glass-edge);
  box-shadow: var(--glass-shine);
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
@media (max-width: 899px) {
  .home-head {
    padding-top: 4px;
    background: none; /* the app's soft background colour shows through (App.vue .ambient) */
  }
  .hero {
    gap: 16px;
    padding: 14px;
    border-radius: 14px;
    margin-top: 4px;
  }
  .hero-art {
    width: 118px;
    border-radius: 8px;
  }
  .hero-title {
    font-size: 22px;
    margin: 8px 0 4px;
  }
  .hero-sub {
    font-size: 13px;
  }
  .hero-kicker {
    font-size: 10px;
    padding: 3px 8px;
  }
  .hero-actions {
    margin-top: 10px;
  }
  .phone-offer {
    margin-top: 16px;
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

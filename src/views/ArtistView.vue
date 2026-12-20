<script setup>
// An artist: picture, audience, Follow (their new releases show up in What's New), popular songs,
// albums, singles and EPs, videos, playlists they're on, artists fans also like, and About.
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import TrackList from '../components/TrackList.vue';
import MediaCard from '../components/MediaCard.vue';
import VideoCard from '../components/VideoCard.vue';
import PlayButton from '../components/PlayButton.vue';
import { getArtistPage } from '../store/catalog.js';
import { getTrack, trackFromItem, webId, isFollowing, refreshArtist } from '../store/library.js';
import { player, currentTrack, toggle, toggleShuffle, shufflePlay, idsFor } from '../store/player.js';
import { canReachServer } from '../store/net.js';
import { openMenu } from '../store/ui.js';
import { playArtist, openItem, playItem, isItemPlaying, openItemMenu, openTrackMenu } from '../store/actions.js';
import { toggleFollow } from '../store/artists.js';
import { startRadio } from '../store/radio.js';
import { usePageTop } from '../lib/pageTop.js';
import { prepareFirstSongs } from '../lib/intent.js';
import { colorOf } from '../lib/artColor.js';

const props = defineProps({ id: { type: String, required: true } });
const router = useRouter();

const page = ref(null);
const loading = ref(false);
const error = ref('');
const color = ref('#535353');
const showAll = ref(false);
const aboutOpen = ref(false);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const id = props.id;
    const data = await getArtistPage(id);
    if (id !== props.id) return;
    page.value = data;
    refreshArtist(id, { name: data.name, picture: data.picture });
    colorOf(data.picture).then((c) => c && id === props.id && (color.value = c));
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
watch(
  () => props.id,
  () => {
    page.value = null;
    showAll.value = false;
    aboutOpen.value = false;
    color.value = '#535353';
    load();
  },
  { immediate: true },
);

const songs = computed(() => (page.value?.topSongs || []).map((r) => getTrack(webId(r.id)) || trackFromItem(r)));
const shown = computed(() => songs.value.slice(0, showAll.value ? 10 : 5));
const ctx = computed(() => ({ type: 'artist', id: props.id, name: page.value?.name || 'Artist' }));
const following = computed(() => isFollowing(props.id));
const playingHere = computed(() => player.context?.type === 'artist' && player.context.id === props.id && !!currentTrack.value);
const stat = computed(() => page.value?.audience || page.value?.subscribers || '');
const discography = computed(() => (page.value ? [...page.value.albums, ...page.value.singles] : []));

function playAll() {
  if (playingHere.value) return toggle();
  playArtist(props.id);
}
function shuffleAll() {
  if (playingHere.value) return toggleShuffle();
  if (page.value?.topSongs.length) shufflePlay(idsFor(page.value.topSongs), ctx.value);
}
const follow = () => page.value && toggleFollow({ id: props.id, name: page.value.name, picture: page.value.picture }, page.value);
function more(e) {
  openMenu(
    e,
    [
      { label: following.value ? 'Unfollow' : 'Follow', icon: following.value ? 'check' : 'user', run: follow },
      songs.value[0] && { label: 'Go to artist radio', icon: 'radio', run: () => startRadio(page.value.topSongs[0]) },
    ],
    { title: page.value?.name, subtitle: 'Artist' },
  );
}
// Pages from the catalog play from the popular songs list.
const songRow = (t, i) => playArtist(props.id, i);

prepareFirstSongs(() => songs.value);
usePageTop(() => ({ title: page.value?.name || '', color: color.value, play: page.value ? playAll : null, playing: playingHere.value && player.playing }));
const albumSub = (a) => [a.year, a.label].filter(Boolean).join(' • ');
</script>

<template>
  <div class="page artist">
    <template v-if="page">
      <header class="ah" :style="{ '--tint': color }">
        <img v-if="page.banner || page.picture" class="ah-bg" :src="page.banner || page.picture" alt="" referrerpolicy="no-referrer" />
        <div class="ah-shade"></div>
        <div class="ah-info">
          <span class="ah-kind">Artist</span>
          <h1 class="ah-name" :class="{ long: page.name.length > 16, xlong: page.name.length > 30 }">{{ page.name }}</h1>
          <p v-if="stat" class="ah-stat">{{ stat }}</p>
        </div>
      </header>

      <div class="page-body" :style="{ '--tint': color }">
        <div class="actions">
          <PlayButton :playing="playingHere && player.playing" :size="56" :disabled="!songs.length" @click="playAll" />
          <button class="icon-btn big" :class="{ active: playingHere && player.shuffle }" :title="`Shuffle ${page.name}`" :disabled="!songs.length" @click="shuffleAll">
            <Icon :name="playingHere && player.smart ? 'shuffle-smart' : 'shuffle'" :size="28" />
          </button>
          <button class="btn btn-outline btn-sm follow" :class="{ on: following }" @click="follow">{{ following ? 'Following' : 'Follow' }}</button>
          <button class="icon-btn" :aria-label="`More options for ${page.name}`" @click="more"><Icon name="more" :size="24" /></button>
        </div>

        <section v-if="songs.length" class="section first">
          <h2 class="section-title">Popular</h2>
          <TrackList :tracks="shown" :context="ctx" :show-header="false" :show-album="false" :show-added="false" :play-with="songRow" download-pill />
          <button v-if="songs.length > 5" class="see-more" @click="showAll = !showAll">{{ showAll ? 'Show less' : 'See more' }}</button>
        </section>

        <section v-if="discography.length" class="section">
          <div class="section-head"><h2 class="section-title">Discography</h2></div>
          <div class="shelf">
            <MediaCard
              v-for="a in discography"
              :key="a.id"
              :title="a.title"
              :subtitle="albumSub(a)"
              :src="a.thumbnail"
              :explicit="a.explicit"
              :playing="isItemPlaying(a)"
              @open="openItem(a)"
              @play="playItem(a)"
              @menu="openItemMenu($event, a)"
            />
          </div>
        </section>

        <section v-if="page.videos.length" class="section">
          <div class="section-head"><h2 class="section-title">Videos</h2></div>
          <div class="shelf video-shelf">
            <VideoCard v-for="v in page.videos" :key="v.id" :video="v" @open="openItem({ ...v, kind: 'video' })" @menu="openTrackMenu($event, v)" />
          </div>
        </section>

        <section v-if="page.playlists.length" class="section">
          <div class="section-head"><h2 class="section-title">Featuring {{ page.name }}</h2></div>
          <div class="shelf">
            <MediaCard
              v-for="p in page.playlists"
              :key="p.id"
              :title="p.title"
              :subtitle="p.owner || 'Playlist'"
              :src="p.thumbnail"
              :playing="isItemPlaying(p)"
              @open="openItem(p)"
              @play="playItem(p)"
              @menu="openItemMenu($event, p)"
            />
          </div>
        </section>

        <section v-if="page.related.length" class="section">
          <div class="section-head"><h2 class="section-title">Fans also like</h2></div>
          <div class="shelf">
            <MediaCard
              v-for="a in page.related"
              :key="a.id"
              :title="a.name || a.title"
              subtitle="Artist"
              :src="a.thumbnail"
              round
              :playing="isItemPlaying(a)"
              @open="openItem(a)"
              @play="playItem(a)"
              @menu="openItemMenu($event, a)"
            />
          </div>
        </section>

        <section v-if="page.description" class="section">
          <h2 class="section-title">About</h2>
          <div class="about" role="button" tabindex="0" @click="aboutOpen = !aboutOpen" @keydown.enter="aboutOpen = !aboutOpen">
            <img v-if="page.picture" class="about-pic" :src="page.picture" alt="" referrerpolicy="no-referrer" />
            <div class="about-text">
              <p v-if="stat" class="about-stat">{{ stat }}</p>
              <p class="about-desc" :class="{ open: aboutOpen }">{{ page.description }}</p>
              <span class="about-more">{{ aboutOpen ? 'Show less' : 'Show more' }}</span>
            </div>
          </div>
        </section>
      </div>
    </template>

    <div v-else-if="loading" class="loading">
      <div class="skeleton sk-head"></div>
      <div v-for="i in 5" :key="i" class="skeleton sk-row"></div>
    </div>

    <div v-else class="empty" style="padding-top: 120px">
      <h3>Couldn't open this artist</h3>
      <p class="muted">{{ canReachServer ? error : 'Artists need a connection to the Mantify server.' }}</p>
      <button class="btn btn-white" @click="load">Try again</button>
      <button class="btn btn-ghost" @click="router.back()">Go back</button>
    </div>
  </div>
</template>

<style scoped>
.ah {
  position: relative;
  margin: 0 -24px;
  min-height: 340px;
  height: 40vh;
  max-height: 480px;
  display: flex;
  align-items: flex-end;
  overflow: hidden;
  background: var(--tint);
}
.ah-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 25%;
}
.ah-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 30%, rgba(0, 0, 0, 0.55) 100%);
}
.ah-info {
  position: relative;
  padding: 0 24px 24px;
  min-width: 0;
}
.ah-kind {
  font-size: 14px;
  font-weight: 600;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5);
}
.ah-name {
  font-size: clamp(40px, 7vw, 96px);
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.02;
  margin: 4px 0 10px;
  text-shadow: 0 2px 24px rgba(0, 0, 0, 0.35);
  word-break: break-word;
}
.ah-name.long {
  font-size: clamp(34px, 5vw, 72px);
}
.ah-name.xlong {
  font-size: clamp(28px, 3.5vw, 52px);
}
.ah-stat {
  font-size: 15px;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5);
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
.follow {
  height: 32px;
  font-weight: 700;
  border-color: #7c7c7c;
}
.follow.on {
  border-color: #fff;
}
.section.first {
  margin-top: 0;
}
.section.first .section-title {
  margin-bottom: 12px;
}
.see-more {
  margin: 12px 16px 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--muted);
}
.see-more:hover {
  color: #fff;
}
.video-shelf {
  grid-auto-columns: minmax(240px, calc(100% / 4));
}
.about {
  position: relative;
  display: flex;
  gap: 24px;
  margin-top: 16px;
  padding: 24px;
  border-radius: 8px;
  background: #1e1e1e;
  cursor: pointer;
  max-width: 820px;
  transition: background 0.2s;
}
.about:hover {
  background: #262626;
}
.about-pic {
  width: 160px;
  height: 160px;
  border-radius: 50%;
  object-fit: cover;
  flex: none;
}
.about-text {
  min-width: 0;
}
.about-stat {
  font-weight: 700;
  margin-bottom: 8px;
}
.about-desc {
  color: #cfcfcf;
  font-size: 15px;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-line;
}
.about-desc.open {
  -webkit-line-clamp: unset;
}
.about-more {
  display: inline-block;
  margin-top: 8px;
  font-weight: 700;
  font-size: 14px;
}
.loading {
  padding-top: 0;
}
.sk-head {
  height: 340px;
  margin: 0 -24px 24px;
  border-radius: 0;
}
.sk-row {
  height: 56px;
  margin-bottom: 8px;
}
@media (max-width: 899px) {
  .ah {
    margin: 0 -16px;
    min-height: 0;
    height: auto;
    aspect-ratio: 1.1;
    max-height: 70vh;
  }
  .ah-info {
    padding: 0 16px 16px;
  }
  .ah-kind {
    display: none;
  }
  .ah-name,
  .ah-name.long,
  .ah-name.xlong {
    font-size: clamp(30px, 10vw, 48px);
    margin-bottom: 4px;
  }
  .ah-stat {
    font-size: 13px;
  }
  .actions {
    gap: 16px;
    padding: 12px 0 16px;
  }
  .actions :deep(.play-btn) {
    order: 9;
    margin-left: auto;
  }
  .video-shelf {
    grid-auto-columns: 260px;
  }
  .about {
    flex-direction: column;
    padding: 16px;
  }
  .about-pic {
    width: 100%;
    height: auto;
    aspect-ratio: 1.4;
    border-radius: 6px;
  }
  .sk-head {
    margin: 0 -16px 16px;
  }
}
</style>

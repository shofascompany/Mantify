<script setup>
// Video page: the song's video in Mantify's own player, its details (names exactly as the catalog
// labels them), download / like / add to playlist, and what plays next.
import { ref, computed, watch, onActivated } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import VideoStage from '../components/VideoStage.vue';
import DownloadButton from '../components/DownloadButton.vue';
import { player, currentTrack, upNext, jumpTo, playVideos, setVideoMode, hasVideo, addToQueue } from '../store/player.js';
import { getVideoMeta, searchCatalog, catalog } from '../store/catalog.js';
import { canReachServer } from '../store/net.js';
import { pickPlaylist, toast } from '../store/ui.js';
import { likeTrack, openTrackMenu, openVideo } from '../store/actions.js';
import { formatTime, formatViews } from '../lib/format.js';

const props = defineProps({ id: { type: String, required: true } });
const route = useRoute();
const router = useRouter();
const error = ref('');

const t = computed(() => (currentTrack.value?.youtubeId === props.id ? currentTrack.value : null));
const meta = computed(() => catalog.meta[props.id] || null);

// Opened from an address (reload, shared link inside the app): start this video.
async function ensurePlaying() {
  if (route.name !== 'video') return;
  error.value = '';
  if (currentTrack.value?.youtubeId === props.id) {
    if (!player.video) setVideoMode(true);
    return;
  }
  try {
    const m = await getVideoMeta(props.id);
    if (route.name !== 'video' || currentTrack.value?.youtubeId === props.id) return;
    playVideos([{ ...m, id: props.id, kind: m.kind || 'video' }], 0, { type: 'video', name: 'Videos' });
  } catch (e) {
    error.value = canReachServer.value ? e.message : 'Videos need a connection to the Mantify server.';
  }
}
watch(() => props.id, ensurePlaying, { immediate: true });
onActivated(ensurePlaying);

// When the next song starts, follow it (and leave if it has no video).
watch(
  () => currentTrack.value?.id,
  () => {
    if (route.name !== 'video') return;
    const cur = currentTrack.value;
    if (!cur) return router.replace('/');
    if (cur.youtubeId && cur.youtubeId !== props.id) router.replace(`/video/${cur.youtubeId}`);
  },
);

// More videos from the same artist / channel when the queue is short.
const more = ref([]);
watch(
  () => t.value?.artist,
  async (artist) => {
    more.value = [];
    if (!artist || !canReachServer.value) return;
    try {
      const r = await searchCatalog('videos', artist);
      more.value = r.filter((v) => v.id !== props.id && !upNext.value.some((x) => x.track.youtubeId === v.id)).slice(0, 12);
    } catch {
      /* optional */
    }
  },
  { immediate: true },
);
const queueVideos = computed(() => upNext.value.slice(0, 20));
function playMore(v) {
  openVideo(v, more.value, { type: 'video', name: `${t.value?.artist || ''} videos`.trim() });
}
function queueMore(v) {
  addToQueue([v]);
  toast('Added to queue');
}
function back() {
  if (window.history.state?.back) router.back();
  else router.push('/');
}
</script>

<template>
  <div class="vpage">
    <header class="v-top mobile-only">
      <button class="icon-btn" aria-label="Go back" @click="back"><Icon name="chevron-down" :size="26" /></button>
      <span class="ellipsis v-top-title">{{ t?.title || meta?.title || 'Video' }}</span>
    </header>

    <div class="v-layout">
      <div class="v-main">
        <div class="v-stage">
          <VideoStage keys />
        </div>

        <div v-if="error" class="notice error v-err"><Icon name="alert" :size="18" /> {{ error }}</div>

        <div v-if="t" class="v-info">
          <h1 class="v-title">{{ t.title }}</h1>
          <div class="v-row">
            <div class="v-who">
              <CoverArt :track="t" round class="v-avatar" />
              <div class="v-who-text">
                <div class="v-artist ellipsis">{{ t.artist }}</div>
                <div class="v-sub muted">
                  <template v-if="meta?.views != null">{{ formatViews(meta.views) }} · </template>{{ formatTime(t.duration || player.duration) }}<template v-if="t.album"> · {{ t.album }}</template>
                </div>
              </div>
            </div>
            <div class="v-actions">
              <button class="icon-btn v-act" :class="{ liked: t.liked }" :title="t.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'" @click="likeTrack(t)">
                <Icon :name="t.liked ? 'check-circle-fill' : 'plus-circle'" :size="24" />
              </button>
              <button class="btn btn-dark btn-sm" @click="pickPlaylist([t])"><Icon name="plus" :size="16" /> Add to playlist</button>
              <DownloadButton :track="t" variant="pill" />
              <button class="icon-btn v-act" title="More" @click="openTrackMenu($event, t)"><Icon name="more" :size="22" /></button>
            </div>
          </div>
          <p class="v-note muted">Download saves this as a 320 kbps MP3. The video plays here at 360p.</p>
        </div>
      </div>

      <aside class="v-side">
        <template v-if="queueVideos.length">
          <h2 class="side-title">Up next<span v-if="player.context?.name" class="muted"> · {{ player.context.name }}</span></h2>
          <div v-for="item in queueVideos" :key="`${item.i}-${item.track.id}`" class="v-item" role="button" tabindex="0" @click="jumpTo(item.i)" @keydown.enter="jumpTo(item.i)" @contextmenu.prevent="openTrackMenu($event, item.track)">
            <div class="v-thumb">
              <img :src="hasVideo(item.track) ? `https://i.ytimg.com/vi/${item.track.youtubeId}/mqdefault.jpg` : item.track.artUrl" alt="" loading="lazy" referrerpolicy="no-referrer" />
              <span v-if="item.track.duration" class="badge">{{ formatTime(item.track.duration) }}</span>
            </div>
            <div class="v-item-text">
              <div class="clamp-2 v-item-title">{{ item.track.title }}</div>
              <div class="ellipsis muted small">{{ item.track.artist }}</div>
            </div>
          </div>
        </template>

        <template v-if="more.length">
          <h2 class="side-title">More from {{ t?.artist }}</h2>
          <div v-for="v in more" :key="v.id" class="v-item" role="button" tabindex="0" @click="playMore(v)" @keydown.enter="playMore(v)" @contextmenu.prevent="openTrackMenu($event, v, { list: more })">
            <div class="v-thumb">
              <img :src="v.thumbnail" alt="" loading="lazy" referrerpolicy="no-referrer" />
              <span v-if="v.duration" class="badge">{{ formatTime(v.duration) }}</span>
            </div>
            <div class="v-item-text">
              <div class="clamp-2 v-item-title">{{ v.title }}</div>
              <div class="ellipsis muted small">{{ v.channel }}<template v-if="v.views != null"> · {{ formatViews(v.views) }}</template></div>
            </div>
            <button class="icon-btn add-q" title="Add to queue" aria-label="Add to queue" @click.stop="queueMore(v)"><Icon name="queue" :size="16" /></button>
          </div>
        </template>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.vpage {
  padding: 24px;
  min-height: 100%;
  container-type: inline-size;
}
/* side by side only when there is room for a big video */
@container (max-width: 1100px) {
  .v-layout {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  .v-stage {
    max-width: calc((100vh - 260px) * 16 / 9);
    margin: 0 auto;
  }
}
.v-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 24px;
  max-width: 1600px;
  margin: 0 auto;
}
.v-stage {
  border-radius: 12px;
  overflow: hidden;
  background: #000;
}
.v-err {
  margin-top: 12px;
}
.v-title {
  font-size: 22px;
  font-weight: 700;
  margin: 16px 0 12px;
  line-height: 1.3;
}
.v-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.v-who {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.v-avatar {
  width: 44px;
}
.v-who-text {
  min-width: 0;
}
.v-artist {
  font-weight: 700;
  font-size: 16px;
}
.v-sub {
  font-size: 13px;
  margin-top: 2px;
}
.v-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.v-act {
  width: 40px;
  height: 40px;
}
.v-note {
  font-size: 12px;
  margin-top: 12px;
}
.side-title {
  font-size: 16px;
  font-weight: 700;
  margin: 0 0 8px;
}
.side-title:not(:first-child) {
  margin-top: 24px;
}
.v-item {
  position: relative;
  display: flex;
  gap: 10px;
  padding: 6px;
  margin: 0 -6px;
  border-radius: 8px;
  cursor: pointer;
}
.v-item:hover {
  background: rgba(255, 255, 255, 0.07);
}
.v-thumb {
  position: relative;
  width: 160px;
  aspect-ratio: 16 / 9;
  border-radius: 6px;
  overflow: hidden;
  background: #282828;
  flex: none;
}
.v-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.badge {
  position: absolute;
  right: 4px;
  bottom: 4px;
  background: rgba(0, 0, 0, 0.8);
  font-size: 11px;
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 3px;
}
.v-item-text {
  min-width: 0;
  flex: 1;
}
.v-item-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
}
.small {
  font-size: 12px;
  margin-top: 4px;
}
.add-q {
  position: absolute;
  right: 4px;
  bottom: 4px;
  opacity: 0;
}
.v-item:hover .add-q {
  opacity: 1;
}

@media (max-width: 899px) {
  .vpage {
    padding: 0 0 24px;
  }
  .v-top {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 8px;
    height: calc(48px + var(--safe-t));
    padding: var(--safe-t) 8px 0;
    background: #000;
  }
  .v-top .icon-btn {
    color: #fff;
  }
  .v-top-title {
    font-weight: 700;
    font-size: 14px;
  }
  .v-stage {
    border-radius: 0;
    position: sticky;
    top: calc(48px + var(--safe-t));
    z-index: 9;
  }
  .v-info,
  .v-side,
  .v-err {
    padding: 0 16px;
  }
  .v-title {
    font-size: 18px;
  }
  .add-q {
    opacity: 1;
  }
}
</style>

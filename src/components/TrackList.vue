<script setup>
import { ref, computed } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import EqBars from './EqBars.vue';
import DownloadButton from './DownloadButton.vue';
import ArtistLinks from './ArtistLinks.vue';
import GenreTag from './GenreTag.vue';
import { player, currentTrack, playTracks, toggle, prepareStreams } from '../store/player.js';
import { movePlaylistTrack } from '../store/library.js';
import { downloadStatus } from '../store/downloads.js';
import { ui } from '../store/ui.js';
import { likeTrack, openTrackMenu } from '../store/actions.js';
import { seen as vSeen } from '../lib/intent.js';
import { formatTime, relativeDate } from '../lib/format.js';

const props = defineProps({
  tracks: { type: Array, required: true },
  context: { type: Object, default: null },
  playlistId: { type: String, default: null },
  showAdded: { type: Boolean, default: true },
  showAlbum: { type: Boolean, default: true },
  showHeader: { type: Boolean, default: true },
  downloadPill: { type: Boolean, default: false }, // big "Download" button on every row
  startIndex: { type: Number, default: 0 },
  playWith: { type: Function, default: null }, // (track, index) instead of playing the list (search: song radio)
});

const isCurrent = (t) => currentTrack.value && currentTrack.value.id === t.id;
const selected = ref(null);
const cols = computed(() => {
  const last = props.downloadPill ? 'auto' : 'minmax(120px, 1fr)';
  const parts = ['16px', 'minmax(0, 6fr)'];
  if (props.showAlbum) parts.push('minmax(0, 4fr)');
  if (props.showAdded) parts.push('minmax(0, 3fr)');
  parts.push(last);
  return parts.join(' ');
});

function play(i) {
  const t = props.tracks[i];
  if (isCurrent(t)) return toggle();
  if (props.playWith) return props.playWith(t, i);
  playTracks(props.tracks, i, props.context);
}
function rowClick(i, t) {
  if (ui.isMobile) return play(i);
  selected.value = t.id;
}
const dl = (t) => downloadStatus(t.id);
// Pressing a song (the start of a tap or double-click) starts its lookup before the press ends.
const pressed = (e, t) => !e.button && !isCurrent(t) && prepareStreams([t], { now: true });

// Drag & drop reordering inside a playlist (desktop)
const dragFrom = ref(null);
const dragOver = ref(null);
function onDragStart(e, i) {
  dragFrom.value = i;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(i));
}
function onDrop(i) {
  if (dragFrom.value != null && props.playlistId) movePlaylistTrack(props.playlistId, dragFrom.value, i);
  dragFrom.value = dragOver.value = null;
}
const menu = (e, t, i) => openTrackMenu(e, t, { playlistId: props.playlistId, index: i, list: props.tracks, context: props.context });
</script>

<template>
  <div class="tracklist" :style="{ '--cols': cols }">
    <div v-if="showHeader" class="tl-head desktop-only">
      <span class="c-num">#</span>
      <span>Title</span>
      <span v-if="showAlbum">Album</span>
      <span v-if="showAdded">Date added</span>
      <span class="c-last"><Icon name="clock" :size="16" /></span>
    </div>
    <div
      v-for="(t, i) in tracks"
      :key="t.id"
      v-seen="t"
      class="tl-row"
      :class="{ current: isCurrent(t), selected: selected === t.id, over: dragOver === i && dragFrom !== i }"
      :draggable="!!playlistId && !ui.isMobile"
      tabindex="0"
      @pointerdown="pressed($event, t)"
      @click="rowClick(i, t)"
      @dblclick="play(i)"
      @keydown.enter="play(i)"
      @contextmenu.prevent="menu($event, t, i)"
      @dragstart="onDragStart($event, i)"
      @dragenter.prevent="dragOver = i"
      @dragover.prevent
      @drop.prevent="onDrop(i)"
      @dragend="dragFrom = dragOver = null"
    >
      <span class="c-num desktop-only">
        <EqBars v-if="isCurrent(t) && player.playing" class="bars" />
        <span v-else class="n" :class="{ 'accent-text': isCurrent(t) }">{{ startIndex + i + 1 }}</span>
        <button class="hover-play" :aria-label="isCurrent(t) && player.playing ? 'Pause' : `Play ${t.title}`" @click.stop="play(i)">
          <Icon :name="isCurrent(t) && player.playing ? 'pause' : 'play'" :size="14" />
        </button>
      </span>
      <div class="c-main">
        <CoverArt :track="t" class="tl-cover" />
        <div class="tl-text">
          <div class="tl-title with-tag" :class="{ 'accent-text': isCurrent(t) }" :title="t.title">
            <span class="tt"><EqBars v-if="isCurrent(t) && player.playing" class="mobile-only m-bars" />{{ t.title }}</span>
            <GenreTag :track="t" />
          </div>
          <div class="tl-artist ellipsis">
            <Icon v-if="dl(t).state === 'done'" name="download-done" :size="13" class="st done" />
            <span v-else-if="dl(t).state === 'working'" class="st dl-pct">{{ Math.round(dl(t).pct * 100) }}%</span>
            <span v-else-if="dl(t).state === 'queued'" class="st mini-spin"></span>
            <Icon v-if="t.kind === 'video'" name="video" :size="13" class="st vid" />
            <span v-if="t.explicit" class="explicit">E</span><ArtistLinks :item="t" class="ellipsis" />
          </div>
        </div>
      </div>
      <span v-if="showAlbum" class="c-album ellipsis desktop-only">
        <router-link v-if="t.albumId" :to="`/album/${t.albumId}`" class="alb" @click.stop>{{ t.album }}</router-link>
        <template v-else>{{ t.album }}</template>
      </span>
      <span v-if="showAdded" class="c-added ellipsis desktop-only">{{ relativeDate(t.addedAt) }}</span>
      <div class="c-last">
        <button
          class="icon-btn c-like desktop-only"
          :class="{ liked: t.liked }"
          :aria-label="t.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'"
          :title="t.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'"
          @click.stop="likeTrack(t)"
        >
          <Icon :name="t.liked ? 'check-circle-fill' : 'plus-circle'" :size="16" />
        </button>
        <DownloadButton v-if="downloadPill" :track="t" variant="pill" :size="16" />
        <span class="c-dur desktop-only">{{ t.duration ? formatTime(t.duration) : '' }}</span>
        <button class="icon-btn c-more" :aria-label="`More options for ${t.title}`" @click.stop="menu($event, t, i)">
          <Icon name="more" :size="16" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tracklist {
  container-type: inline-size;
}
.tl-head,
.tl-row {
  display: grid;
  grid-template-columns: var(--cols);
  align-items: center;
  gap: 16px;
  padding: 0 16px;
}
/* Narrow space (side panel open, small window): title and actions only. */
@container (max-width: 720px) {
  .tl-head,
  .tl-row {
    grid-template-columns: 16px minmax(0, 1fr) auto;
  }
  .c-album,
  .c-added,
  .tl-head > span:not(.c-num):not(.c-last):not(:nth-child(2)) {
    display: none !important;
  }
}
@container (max-width: 460px) {
  .tl-head,
  .tl-row {
    gap: 10px;
    padding: 0 8px;
  }
  .c-dur,
  .c-like {
    display: none !important;
  }
}
.tl-head {
  height: 36px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 16px;
  color: var(--muted);
  font-size: 14px;
}
.tl-row {
  height: 56px;
  border-radius: 4px;
  user-select: none;
  outline: none;
}
.tl-row:hover,
.tl-row:focus-visible {
  background: rgba(255, 255, 255, 0.1);
}
.tl-row.selected {
  background: rgba(255, 255, 255, 0.2);
}
.tl-row.over {
  box-shadow: inset 0 2px 0 var(--accent);
}
.c-num {
  position: relative;
  display: grid;
  place-items: center;
  color: var(--muted);
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}
.hover-play {
  position: absolute;
  inset: -8px;
  display: grid;
  place-items: center;
  color: #fff;
  opacity: 0;
}
.tl-row:hover .c-num .n,
.tl-row:hover .c-num .bars,
.tl-row.selected .c-num .n {
  opacity: 0;
}
.tl-row:hover .hover-play,
.tl-row.selected .hover-play {
  opacity: 1;
}
.c-main {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.tl-cover {
  width: 40px;
}
.tl-text {
  min-width: 0;
}
.tl-title {
  font-size: 16px;
  color: #fff;
}
.m-bars {
  margin-right: 6px;
  vertical-align: -1px;
}
.tl-artist {
  font-size: 14px;
  color: var(--muted);
  margin-top: 2px;
  display: flex;
  align-items: center;
}
.tl-row:hover .tl-artist,
.tl-row.selected .tl-artist,
.tl-row:hover .c-album,
.tl-row:hover .c-added {
  color: #fff;
}
.tl-artist .artist-links {
  min-width: 0;
}
.st {
  margin-right: 6px;
  flex: none;
}
.st.done {
  color: var(--accent);
}
.st.vid {
  color: var(--muted);
}
.dl-pct {
  color: var(--accent);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.mini-spin {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid rgba(30, 215, 96, 0.3);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}
.c-album,
.c-added {
  font-size: 14px;
  color: var(--muted);
}
.alb {
  color: inherit;
}
.alb:hover {
  text-decoration: underline;
}
.c-last {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
.c-dur {
  font-size: 14px;
  color: var(--muted);
  min-width: 40px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.c-like,
.c-more {
  opacity: 0;
}
.c-like.liked {
  opacity: 1;
}
.tl-row:hover .c-like,
.tl-row:hover .c-more,
.tl-row.selected .c-like,
.tl-row.selected .c-more,
.tl-row:focus-within .c-like,
.tl-row:focus-within .c-more {
  opacity: 1;
}

@media (max-width: 899px) {
  .tl-row {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    padding: 0;
    height: 64px;
  }
  .tl-row:hover {
    background: none;
  }
  .tl-row:active {
    background: rgba(255, 255, 255, 0.07);
  }
  .tl-cover {
    width: 48px;
  }
  .tl-title {
    font-size: 15px;
  }
  .tl-artist {
    font-size: 13px;
  }
  .c-more {
    opacity: 1;
    width: 40px;
    height: 40px;
  }
}
</style>

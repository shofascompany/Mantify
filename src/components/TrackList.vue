<script setup>
import { ref } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import EqBars from './EqBars.vue';
import { player, currentTrack, playList, toggle } from '../store/player.js';
import { movePlaylistTrack } from '../store/library.js';
import { ui } from '../store/ui.js';
import { likeTrack, openTrackMenu } from '../store/actions.js';
import { formatTime, relativeDate } from '../lib/format.js';

const props = defineProps({
  tracks: { type: Array, required: true },
  context: { type: Object, default: null },
  playlistId: { type: String, default: null },
  showAdded: { type: Boolean, default: true },
});

const isCurrent = (t) => currentTrack.value && currentTrack.value.id === t.id;

function rowClick(i, t) {
  if (isCurrent(t)) toggle();
  else playList(props.tracks.map((x) => x.id), i, props.context);
}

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
</script>

<template>
  <div class="tracklist" :class="{ 'no-added': !showAdded }">
    <div class="tl-head desktop-only">
      <span class="c-num">#</span>
      <span>Title</span>
      <span v-if="showAdded">Date added</span>
      <span></span>
      <span class="c-dur"><Icon name="clock" :size="16" /></span>
      <span></span>
    </div>
    <div
      v-for="(t, i) in tracks"
      :key="t.id"
      class="tl-row"
      :class="{ current: isCurrent(t), over: dragOver === i && dragFrom !== i }"
      :draggable="!!playlistId && !ui.isMobile"
      @click="rowClick(i, t)"
      @contextmenu.prevent="openTrackMenu($event, t, { playlistId, index: i })"
      @dragstart="onDragStart($event, i)"
      @dragenter.prevent="dragOver = i"
      @dragover.prevent
      @drop.prevent="onDrop(i)"
      @dragend="dragFrom = dragOver = null"
    >
      <span class="c-num desktop-only">
        <EqBars v-if="isCurrent(t) && player.playing" class="bars" />
        <span v-else class="n" :class="{ 'accent-text': isCurrent(t) }">{{ i + 1 }}</span>
        <Icon :name="isCurrent(t) && player.playing ? 'pause' : 'play'" :size="14" class="hover-play" />
      </span>
      <div class="c-main">
        <CoverArt :track="t" class="tl-cover" />
        <div class="tl-text">
          <div class="tl-title ellipsis" :class="{ 'accent-text': isCurrent(t) }">
            <EqBars v-if="isCurrent(t) && player.playing" class="mobile-only m-bars" />{{ t.title }}
          </div>
          <div class="tl-artist ellipsis">
            <Icon v-if="t.source === 'youtube'" name="download-circle" :size="13" class="src" />{{ t.artist }}
          </div>
        </div>
      </div>
      <span v-if="showAdded" class="c-added desktop-only">{{ relativeDate(t.addedAt) }}</span>
      <button class="icon-btn c-like" :class="{ liked: t.liked }" :aria-label="t.liked ? 'Unlike' : 'Like'" @click.stop="likeTrack(t)">
        <Icon :name="t.liked ? 'heart-fill' : 'heart'" :size="16" />
      </button>
      <span class="c-dur desktop-only">{{ formatTime(t.duration) }}</span>
      <button class="icon-btn c-more" aria-label="More options" @click.stop="openTrackMenu($event, t, { playlistId, index: i })">
        <Icon name="more" :size="18" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.tracklist {
  --cols: 40px minmax(0, 1fr) minmax(110px, 0.35fr) 40px 56px 40px;
}
.tracklist.no-added {
  --cols: 40px minmax(0, 1fr) 40px 56px 40px;
}
.tl-head,
.tl-row {
  display: grid;
  grid-template-columns: var(--cols);
  align-items: center;
  gap: 12px;
  padding: 0 12px;
}
.tl-head {
  height: 36px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 8px;
  color: var(--muted);
  font-size: 13px;
  position: sticky;
  top: var(--topbar-h);
  background: var(--panel);
  z-index: 5;
}
.tl-row {
  height: 56px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
}
.tl-row:hover {
  background: #1a1a1a;
}
.tl-row.over {
  box-shadow: inset 0 2px 0 var(--accent);
}
.c-num {
  position: relative;
  display: grid;
  place-items: center;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.hover-play {
  position: absolute;
  opacity: 0;
  color: #fff;
}
.tl-row:hover .c-num .n,
.tl-row:hover .c-num .bars {
  opacity: 0;
}
.tl-row:hover .hover-play {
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
  border-radius: 4px;
}
.tl-text {
  min-width: 0;
}
.tl-title {
  font-weight: 500;
}
.m-bars {
  margin-right: 6px;
  vertical-align: -1px;
}
.tl-artist {
  font-size: 13px;
  color: var(--muted);
  margin-top: 2px;
}
.src {
  display: inline-block;
  vertical-align: -2px;
  margin-right: 5px;
  color: var(--accent);
}
.c-added,
.c-dur {
  font-size: 13px;
  color: var(--muted);
}
.c-dur {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.c-like,
.c-more {
  width: 32px;
  height: 32px;
  opacity: 0;
}
.c-like.liked {
  opacity: 1;
}
.tl-row:hover .c-like,
.tl-row:hover .c-more {
  opacity: 1;
}

@media (max-width: 899px) {
  .tl-row {
    grid-template-columns: minmax(0, 1fr) 36px 36px;
    gap: 4px;
    padding: 0;
    height: 64px;
  }
  .tl-row:hover {
    background: none;
  }
  .tl-row:active {
    background: #151515;
  }
  .tl-cover {
    width: 48px;
  }
  .c-like,
  .c-more {
    opacity: 1;
    width: 36px;
    height: 36px;
  }
  .c-like:not(.liked) {
    opacity: 0.6;
  }
}
</style>

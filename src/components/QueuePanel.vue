<script setup>
// What plays next. Press and hold a song to move it.
import { ref } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import EqBars from './EqBars.vue';
import { player, currentTrack, upNext, jumpTo, removeFromQueue, moveInQueue, clearUpNext } from '../store/player.js';
import { openTrackMenu } from '../store/actions.js';
import { settings } from '../store/settings.js';
import { useReorder } from '../lib/reorder.js';

const box = ref(null);
const keyOf = (item) => `${item.i}-${item.track.id}`;
const { drag, hold, styleOf } = useReorder({
  box,
  keys: () => upNext.value.map(keyOf),
  move: (key, to) => moveInQueue(upNext.value.find((x) => keyOf(x) === key).i, upNext.value[to].i),
  still: (e, key) => openTrackMenu(e, upNext.value.find((x) => keyOf(x) === key).track), // held, but not moved
});
</script>

<template>
  <div ref="box" class="queue">
    <template v-if="currentTrack">
      <h3 class="q-label">Now playing</h3>
      <div class="q-row current" @contextmenu.prevent="openTrackMenu($event, currentTrack)">
        <CoverArt :track="currentTrack" class="q-cover" />
        <div class="q-meta">
          <div class="q-title ellipsis accent-text">{{ currentTrack.title }}</div>
          <div class="q-artist ellipsis">{{ currentTrack.artist }}</div>
        </div>
        <EqBars v-if="player.playing" />
      </div>

      <div class="q-head">
        <h3 class="q-label">
          Next<span v-if="player.context?.name"> from: {{ player.context.name }}</span>
          <span v-if="player.smart" class="shuf"> · Smart Shuffle</span>
          <span v-else-if="player.shuffle" class="shuf"> · shuffled</span>
        </h3>
        <button v-if="upNext.length" class="clear" @click="clearUpNext">Clear queue</button>
      </div>
      <div
        v-for="(item, n) in upNext"
        :key="keyOf(item)"
        class="q-row moves"
        :class="{ lifted: drag?.key === keyOf(item) }"
        :style="styleOf(keyOf(item), n)"
        title="Hold and move to change the order"
        @pointerdown="hold($event, keyOf(item))"
        @keydown.alt.up.prevent="moveInQueue(item.i, item.i - 1)"
        @keydown.alt.down.prevent="moveInQueue(item.i, item.i + 1)"
        role="button"
        tabindex="0"
        @click="jumpTo(item.i)"
        @keydown.enter="jumpTo(item.i)"
        @contextmenu.prevent="openTrackMenu($event, item.track)"
      >
        <div class="q-cover-wrap">
          <CoverArt :track="item.track" class="q-cover" />
          <span class="q-play"><Icon name="play" :size="16" /></span>
        </div>
        <div class="q-meta">
          <div class="q-title ellipsis">{{ item.track.title }}</div>
          <div class="q-artist ellipsis">
            <Icon v-if="player.recommended.includes(item.track.id)" name="sparkle" :size="12" class="accent-text dl" title="Recommended by Smart Shuffle" />
            <Icon v-if="item.track.downloaded" name="download-done" :size="12" class="accent-text dl" />{{ item.track.artist }}
          </div>
        </div>
        <button class="icon-btn rm" aria-label="Remove from queue" title="Remove from queue" @click.stop="removeFromQueue(item.i)"><Icon name="close" :size="16" /></button>
      </div>
      <p v-if="!upNext.length" class="muted none">
        {{ settings.autoplay ? 'Similar songs will keep playing after this one (Autoplay).' : 'Nothing else is queued. Use “Add to queue” in any song\u2019s menu.' }}
      </p>
    </template>
    <p v-else class="muted none">Play something and your queue will show up here.</p>
  </div>
</template>

<style scoped>
.q-label {
  font-size: 16px;
  font-weight: 700;
  padding: 12px 8px 8px;
  min-width: 0;
}
.q-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 16px;
}
.shuf {
  color: var(--accent);
  font-weight: 600;
}
.clear {
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
  white-space: nowrap;
  padding: 4px 8px;
}
.clear:hover {
  color: #fff;
  transform: scale(1.04);
}
.q-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border-radius: 6px;
  cursor: pointer;
  outline: none;
}
.q-row:hover,
.q-row:focus-visible {
  background: rgba(255, 255, 255, 0.1);
}
.q-row.moves {
  user-select: none;
  -webkit-touch-callout: none;
}
.q-row.lifted {
  background: #333;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
  cursor: grabbing;
}
.q-row.current {
  cursor: default;
}
.q-cover-wrap {
  position: relative;
  flex: none;
}
.q-cover {
  width: 48px;
}
.q-play {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.5);
  border-radius: 4px;
  opacity: 0;
}
.q-row:hover .q-play {
  opacity: 1;
}
.q-meta {
  flex: 1;
  min-width: 0;
}
.q-title {
  font-size: 16px;
}
.q-artist {
  color: var(--muted);
  font-size: 14px;
  margin-top: 2px;
  display: flex;
  align-items: center;
}
.dl {
  margin-right: 5px;
  flex: none;
}
.rm {
  opacity: 0;
}
.q-row:hover .rm,
.q-row:focus-within .rm {
  opacity: 1;
}
@media (pointer: coarse) {
  .rm {
    opacity: 1;
  }
}
.none {
  padding: 8px;
  font-size: 14px;
}
</style>

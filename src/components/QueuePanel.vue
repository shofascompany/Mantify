<script setup>
import { computed } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import EqBars from './EqBars.vue';
import { player, currentTrack, jumpTo, removeFromQueue, clearUpNext } from '../store/player.js';
import { getTrack } from '../store/library.js';
import { formatTime } from '../lib/format.js';

const next = computed(() =>
  player.queue
    .map((id, i) => ({ i, track: getTrack(id) }))
    .slice(player.index + 1)
    .filter((x) => x.track),
);
</script>

<template>
  <div class="queue">
    <template v-if="currentTrack">
      <h3 class="q-label">Now playing</h3>
      <div class="q-row current">
        <CoverArt :track="currentTrack" class="q-cover" />
        <div class="q-meta">
          <div class="q-title ellipsis accent-text">{{ currentTrack.title }}</div>
          <div class="q-artist ellipsis">{{ currentTrack.artist }}</div>
        </div>
        <EqBars :active="player.playing" />
      </div>

      <div class="q-head">
        <h3 class="q-label">
          Next up<span v-if="player.context"> from {{ player.context.name }}</span>
          <span v-if="player.shuffle" class="shuf"> · shuffled</span>
        </h3>
        <button v-if="next.length" class="btn btn-ghost clear" @click="clearUpNext">Clear</button>
      </div>
      <div v-for="item in next" :key="`${item.i}-${item.track.id}`" class="q-row" @click="jumpTo(item.i)">
        <CoverArt :track="item.track" class="q-cover" />
        <div class="q-meta">
          <div class="q-title ellipsis">{{ item.track.title }}</div>
          <div class="q-artist ellipsis">{{ item.track.artist }}</div>
        </div>
        <span class="q-dur">{{ formatTime(item.track.duration) }}</span>
        <button class="icon-btn rm" aria-label="Remove from queue" @click.stop="removeFromQueue(item.i)"><Icon name="close" :size="16" /></button>
      </div>
      <p v-if="!next.length" class="muted none">Nothing else is queued. Use “Add to queue” from any song's menu.</p>
    </template>
    <p v-else class="muted none">Play a song and your queue will show up here.</p>
  </div>
</template>

<style scoped>
.q-label {
  font-size: 15px;
  font-weight: 700;
  padding: 12px 8px 8px;
}
.q-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
}
.shuf {
  color: var(--accent);
  font-weight: 600;
}
.clear {
  height: 30px;
  padding: 0 10px;
  font-size: 13px;
}
.q-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border-radius: 8px;
  cursor: pointer;
}
.q-row:hover {
  background: #1c1c1c;
}
.q-row.current {
  cursor: default;
}
.q-cover {
  width: 44px;
}
.q-meta {
  flex: 1;
  min-width: 0;
}
.q-title {
  font-weight: 600;
  font-size: 14px;
}
.q-artist {
  color: var(--muted);
  font-size: 13px;
  margin-top: 2px;
}
.q-dur {
  font-size: 12px;
  color: var(--muted);
}
.rm {
  width: 30px;
  height: 30px;
  opacity: 0;
}
.q-row:hover .rm {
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

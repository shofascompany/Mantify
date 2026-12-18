<script setup>
import { computed } from 'vue';
import Icon from './Icon.vue';
import { findByYoutubeId } from '../store/library.js';
import { formatTime } from '../lib/format.js';

const props = defineProps({
  song: { type: Object, required: true },
  selected: { type: Boolean, default: false },
});
defineEmits(['open', 'toggle']);
const inLibrary = computed(() => !!findByYoutubeId(props.song.id));
</script>

<template>
  <div class="srow" :class="{ selected }" role="button" tabindex="0" @click="$emit('open')" @keydown.enter="$emit('open')">
    <div class="art">
      <img :src="song.thumbnail" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <span class="play"><Icon name="play" :size="18" /></span>
    </div>
    <div class="meta">
      <div class="title ellipsis">
        <span v-if="song.explicit" class="e" title="Explicit">E</span>{{ song.title }}
      </div>
      <div class="sub ellipsis">
        <span v-if="inLibrary" class="have"><Icon name="check-circle" :size="13" /> In library ·</span>
        {{ song.artist }}<template v-if="song.album"> · {{ song.album }}</template>
      </div>
    </div>
    <span class="dur">{{ formatTime(song.duration) }}</span>
    <button class="sel" :class="{ on: selected }" :aria-pressed="selected" :title="selected ? 'Remove from selection' : 'Select for download'" @click.stop="$emit('toggle')">
      <Icon :name="selected ? 'check' : 'plus'" :size="16" />
      <span>{{ selected ? 'Selected' : 'Select' }}</span>
    </button>
  </div>
</template>

<style scoped>
.srow {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
}
.srow:hover {
  background: #161616;
}
.srow.selected {
  background: rgba(181, 123, 255, 0.1);
}
.art {
  position: relative;
  width: 52px;
  height: 52px;
  flex: none;
  border-radius: 6px;
  overflow: hidden;
  background: #1c1c1c;
}
.art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.play {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.5);
  opacity: 0;
  transition: opacity 0.15s;
}
.srow:hover .play {
  opacity: 1;
}
.meta {
  flex: 1;
  min-width: 0;
}
.title {
  font-weight: 600;
}
.e {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  margin-right: 6px;
  border-radius: 3px;
  background: #b3b3b3;
  color: #000;
  font-size: 10px;
  font-weight: 800;
  vertical-align: 1px;
}
.sub {
  color: var(--muted);
  font-size: 13.5px;
  margin-top: 3px;
}
.have {
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.dur {
  color: var(--muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.sel {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid #555;
  font-weight: 700;
  font-size: 13px;
  flex: none;
  transition: all 0.12s;
}
.sel:hover {
  border-color: #fff;
}
.sel.on {
  background: var(--accent-grad);
  border-color: transparent;
  color: #000;
}
@media (max-width: 899px) {
  .srow {
    padding: 6px 2px;
    gap: 12px;
  }
  .srow:hover {
    background: none;
  }
  .dur {
    display: none;
  }
  .sel {
    width: 38px;
    height: 38px;
    padding: 0;
    justify-content: center;
  }
  .sel span {
    display: none;
  }
}
</style>

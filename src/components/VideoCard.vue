<script setup>
import { computed } from 'vue';
import Icon from './Icon.vue';
import { findByYoutubeId } from '../store/library.js';
import { formatTime, formatViews } from '../lib/format.js';

const props = defineProps({
  video: { type: Object, required: true },
  row: { type: Boolean, default: false }, // compact list layout
  selected: { type: Boolean, default: false },
});
defineEmits(['open', 'toggle']);

const inLibrary = computed(() => !!findByYoutubeId(props.video.id));
</script>

<template>
  <div class="vcard" :class="{ row, selected }" role="button" tabindex="0" @click="$emit('open')" @keydown.enter="$emit('open')">
    <div class="thumb">
      <img :src="video.thumbnail" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <span v-if="video.duration" class="badge">{{ formatTime(video.duration) }}</span>
      <span v-if="inLibrary" class="have"><Icon name="check" :size="12" /> In library</span>
    </div>
    <div class="info">
      <div class="title clamp-2">{{ video.title }}</div>
      <div class="sub ellipsis">{{ video.channel || video.artist }}</div>
      <div v-if="video.views != null && !row" class="sub">{{ formatViews(video.views) }}</div>
    </div>
    <button class="select-btn" :class="{ on: selected }" :aria-pressed="selected" :title="selected ? 'Remove from selection' : 'Select for download'" @click.stop="$emit('toggle')">
      <Icon :name="selected ? 'check' : 'plus'" :size="16" />
      <span>{{ selected ? 'Selected' : 'Select' }}</span>
    </button>
  </div>
</template>

<style scoped>
.vcard {
  position: relative;
  border-radius: 12px;
  cursor: pointer;
  min-width: 0;
}
.thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 12px;
  overflow: hidden;
  background: #1a1a1a;
  outline: 3px solid transparent;
  outline-offset: -3px;
  transition: outline-color 0.15s;
}
.selected .thumb {
  outline-color: var(--accent);
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.3s;
}
.vcard:hover .thumb img {
  transform: scale(1.04);
}
.badge {
  position: absolute;
  right: 6px;
  bottom: 6px;
  background: rgba(0, 0, 0, 0.8);
  font-size: 12px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
}
.have {
  position: absolute;
  left: 6px;
  top: 6px;
  display: flex;
  align-items: center;
  gap: 4px;
  background: rgba(0, 0, 0, 0.8);
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
  padding: 3px 7px;
  border-radius: 999px;
}
.info {
  padding: 10px 2px 0;
}
.title {
  font-weight: 600;
  line-height: 1.3;
  font-size: 15px;
}
.sub {
  color: var(--muted);
  font-size: 13px;
  margin-top: 4px;
}
.select-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.75);
  color: #fff;
  font-weight: 800;
  font-size: 13px;
  opacity: 0;
  transition: opacity 0.15s, background 0.15s;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
}
.select-btn.on {
  background: var(--accent-grad);
  color: #000;
  opacity: 1;
}
.vcard:hover .select-btn,
.vcard:focus-within .select-btn {
  opacity: 1;
}

/* compact row */
.vcard.row {
  display: flex;
  gap: 10px;
  padding: 6px;
  border-radius: 10px;
}
.vcard.row:hover {
  background: #151515;
}
.row .thumb {
  width: 168px;
  flex: none;
  border-radius: 8px;
}
.row .info {
  padding: 0;
  flex: 1;
  min-width: 0;
}
.row .title {
  font-size: 14px;
}
.row .select-btn {
  position: static;
  opacity: 1;
  align-self: center;
  flex: none;
  background: transparent;
  border: 1px solid #555;
  box-shadow: none;
}
.row .select-btn.on {
  background: var(--accent-grad);
  border-color: transparent;
}

@media (pointer: coarse) {
  .select-btn {
    opacity: 1;
  }
}
@media (max-width: 899px) {
  .row .thumb {
    width: 128px;
  }
  .row .select-btn span {
    display: none;
  }
  .row .select-btn {
    width: 36px;
    padding: 0;
    justify-content: center;
  }
}
</style>

<script setup>
// One-tap download for a song: converts, downloads and saves it. Shows progress, then a green
// "downloaded" mark. Tapping again cancels (while downloading) or removes the download.
import { computed } from 'vue';
import Icon from './Icon.vue';
import { webId } from '../store/library.js';
import { downloadStatus, cancelDownload } from '../store/downloads.js';
import { downloadTrack, removeDownload } from '../store/actions.js';

const props = defineProps({
  track: { type: Object, required: true }, // a saved/playing track or a search result
  variant: { type: String, default: 'icon' }, // icon | pill
  size: { type: Number, default: 20 },
});

const id = computed(() => (props.track.source ? props.track.id : webId(props.track.id)));
const status = computed(() => downloadStatus(id.value));
const busy = computed(() => status.value.state === 'queued' || status.value.state === 'working');
const label = computed(() => {
  const s = status.value;
  if (s.state === 'queued') return 'Waiting';
  if (s.state === 'working') return `${Math.round(s.pct * 100)}%`;
  if (s.state === 'done') return 'Downloaded';
  if (s.state === 'error') return 'Try again';
  return 'Download';
});
const title = computed(() => {
  const s = status.value;
  if (busy.value) return `${s.label} · tap to cancel`;
  if (s.state === 'done') return 'Remove download';
  if (s.state === 'error') return s.error || 'Download failed. Tap to try again';
  return 'Download';
});
const R = 10.5;
const C = 2 * Math.PI * R;
// The percentage sits inside the ring, so the ring is never too small to read it.
const ring = computed(() => Math.max(32, props.size));
const pct = computed(() => Math.round((status.value.pct || 0) * 100));

function click() {
  const s = status.value.state;
  if (busy.value) return cancelDownload(id.value);
  if (s === 'done') return removeDownload(props.track);
  downloadTrack(props.track);
}
</script>

<template>
  <button class="dlb" :class="[variant, status.state]" :title="title" :aria-label="title" @click.stop="click">
    <span v-if="busy" class="ring" :style="{ width: `${ring}px`, height: `${ring}px` }">
      <svg viewBox="0 0 24 24" :width="ring" :height="ring">
        <circle cx="12" cy="12" :r="R" class="track" />
        <circle
          cx="12"
          cy="12"
          :r="R"
          class="bar"
          :class="{ spin: status.state === 'queued' || status.pct < 0.02 }"
          :stroke-dasharray="C"
          :stroke-dashoffset="status.state === 'queued' || status.pct < 0.02 ? C * 0.75 : C * (1 - status.pct)"
        />
        <rect v-if="status.state === 'queued'" x="9" y="9" width="6" height="6" rx="1" class="stop" />
      </svg>
      <span v-if="status.state === 'working'" class="num">{{ pct }}%</span>
    </span>
    <Icon v-else-if="status.state === 'done'" name="download-done" :size="size" />
    <Icon v-else-if="status.state === 'error'" name="refresh" :size="size" />
    <Icon v-else name="download-circle" :size="size" />
    <span v-if="variant === 'pill' && status.state !== 'working'" class="lbl">{{ label }}</span>
  </button>
</template>

<style scoped>
.dlb {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--muted);
  flex: none;
  transition: color 0.12s, transform 0.1s, background 0.12s, border-color 0.12s;
}
.dlb.icon {
  width: 32px;
  height: 32px;
  border-radius: 50%;
}
.dlb:hover {
  color: #fff;
  transform: scale(1.04);
}
.dlb.done,
.dlb.queued,
.dlb.working {
  color: var(--accent);
}
.dlb.error {
  color: var(--danger);
}
.ring {
  position: relative;
  flex: none;
}
.num {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.ring svg {
  display: block;
  transform: rotate(-90deg);
}
.track {
  fill: none;
  stroke: rgba(255, 255, 255, 0.2);
  stroke-width: 2.2;
}
.bar {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2.2;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.3s;
}
.bar.spin {
  transform-origin: 12px 12px;
  animation: spin 1s linear infinite;
}
.stop {
  fill: var(--accent);
}

/* pill: the big "Download" button in search results */
.dlb.pill {
  height: 32px;
  min-width: 112px;
  padding: 0 14px 0 10px;
  border-radius: 999px;
  border: 1px solid #7c7c7c;
  color: #fff;
  font-weight: 700;
  font-size: 13px;
}
.dlb.pill:hover {
  border-color: #fff;
}
.dlb.pill.none {
  background: var(--accent);
  border-color: var(--accent);
  color: #000;
}
.dlb.pill.none:hover {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}
.dlb.pill.done {
  color: var(--accent);
  border-color: transparent;
}
.dlb.pill.queued,
.dlb.pill.working {
  color: #fff;
  border-color: #3e3e3e;
}
.lbl {
  font-variant-numeric: tabular-nums;
}
@media (max-width: 899px) {
  .dlb.pill {
    min-width: 0;
    width: 40px;
    height: 40px;
    padding: 0;
    border-radius: 50%;
  }
  .dlb.pill .lbl {
    display: none;
  }
}
</style>

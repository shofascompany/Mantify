<script setup>
// What the Auto DJ is doing, and going on to the next song right now.
import { computed } from 'vue';
import Icon from '../Icon.vue';
import { dj, mixName, mixNow } from '../../store/djBoard.js';
import { formatTime } from '../../lib/format.js';
import { COLORS } from './hands.js';

const front = computed(() => dj.decks[dj.front]);
const next = computed(() => dj.decks[1 - dj.front]);
const mixIn = computed(() => (dj.mixAt == null ? null : Math.max(0, (dj.mixAt - front.value.pos) / front.value.rate)));
const pct = (d) => (d.pct ? ` ${Math.round(d.pct * 100)}%` : '…');
const fit = computed(() => (!dj.mixing && dj.coming?.fit ? Math.round(dj.coming.fit * 100) : 0));
const status = computed(() => {
  if (dj.mixing) return `${mixName(dj.mixing)}${dj.mixing.pad ? '' : ' into the next song'}`;
  if (dj.waiting) return 'The next song is almost here…';
  if (dj.move) return `${dj.move.name}…`;
  if (front.value.status === 'loading') return `${front.value.step}${pct(front.value)}`;
  if (next.value.status === 'loading') return `Getting the next song ready${pct(next.value)}`;
  if (next.value.status !== 'ready') return !dj.seed ? 'Choose the first song' : dj.line.length ? 'Choosing the best next song…' : 'Finding songs with the same vibe…';
  if (!dj.decks.some((d) => d.playing)) return 'Paused';
  return mixIn.value == null ? '' : mixIn.value < 1 ? 'The next song comes in now' : `${dj.coming ? mixName(dj.coming) : 'Next song'}${dj.coming?.style === 'words' ? ` “${dj.coming.match.word}”` : ''} in ${formatTime(mixIn.value)}`;
});
</script>

<template>
  <div class="pilot">
    <span class="what" role="status"><Icon name="sparkle" :size="14" class="star" /><span class="ellipsis">{{ status }}</span></span>
    <span v-if="dj.mixing?.pad" class="hits" aria-hidden="true"><i v-for="k in 'kshv'" :key="k" :class="[k, { on: dj.tapped === k }]"></i></span>
    <span v-if="fit" class="fit" title="How well the next song fits this one: tempo, key, beat, sound and energy">{{ fit }}% match</span>
    <button class="mix" :disabled="!!dj.mixing || next.status !== 'ready'" title="Mix into the next song on the next bar" @click="mixNow"><Icon name="next" :size="14" /> Mix now</button>
    <span class="bar"><span :style="{ width: `${(dj.mixing?.p || 0) * 100}%`, background: `linear-gradient(90deg, ${COLORS[dj.mixing?.from ?? 0]}, ${COLORS[dj.mixing?.to ?? 1]})` }"></span></span>
  </div>
</template>

<style scoped>
.pilot {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  height: 36px;
  padding: 0 4px 0 12px;
  border-radius: 9px;
  background: rgba(30, 215, 96, 0.13);
  overflow: hidden;
}
.what {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.star {
  flex: none;
  color: var(--accent);
}
.fit {
  flex: none;
  font-size: 12px;
  font-weight: 700;
  color: var(--accent);
}
/* the pads the DJ drums on: kick, snare, hat, voice */
.hits {
  flex: none;
  display: flex;
  gap: 4px;
}
.hits i {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: var(--c);
  opacity: 0.22;
}
.hits .on {
  opacity: 1;
}
.k {
  --c: #ff5a5f;
}
.s {
  --c: #ffb02e;
}
.h {
  --c: #1ed760;
}
.v {
  --c: #a66bff;
}
.mix {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 12px;
  border-radius: 7px;
  background: var(--accent);
  color: #000;
  font-size: 13px;
  font-weight: 800;
}
.mix:hover:not(:disabled) {
  background: var(--accent-hover);
}
.bar {
  position: absolute;
  inset: auto 0 0;
  height: 3px;
}
.bar span {
  display: block;
  height: 100%;
}
</style>

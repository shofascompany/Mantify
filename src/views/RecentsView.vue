<script setup>
// Listening history: the songs you played on this device, newest first, by day (Today, Yesterday...).
import { computed } from 'vue';
import TrackList from '../components/TrackList.vue';
import { recentPlays } from '../store/library.js';
import { playTracks } from '../store/player.js';

const ctx = { type: 'recent', name: 'Listening history' };
const all = computed(() => recentPlays.value.map((x) => x.track));

function dayLabel(at) {
  if (!at) return 'Earlier';
  const d = new Date(at);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString('en', { weekday: 'long' });
  return d.toLocaleDateString('en', { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

/** [{ label, start (index in the whole history), tracks }] */
const groups = computed(() => {
  const out = [];
  recentPlays.value.forEach((x, i) => {
    const label = dayLabel(x.at);
    if (out.at(-1)?.label !== label) out.push({ label, start: i, tracks: [] });
    out.at(-1).tracks.push(x.track);
  });
  return out;
});
const playFrom = (start) => (t, i) => playTracks(all.value, start + i, ctx);
</script>

<template>
  <div class="page recents">
    <h1 class="page-title title">Listening history</h1>
    <section v-for="g in groups" :key="g.label" class="day">
      <h2 class="day-title">{{ g.label }}</h2>
      <TrackList :tracks="g.tracks" :context="ctx" :show-header="false" :show-added="false" :play-with="playFrom(g.start)" />
    </section>
    <div v-if="!groups.length" class="empty">
      <h3>Nothing here yet</h3>
      <p class="muted">Songs you play show up here.</p>
    </div>
  </div>
</template>

<style scoped>
.recents {
  padding-top: 24px;
}
.title {
  margin-bottom: 8px;
}
.day-title {
  font-size: 18px;
  font-weight: 700;
  margin: 24px 0 8px;
}
@media (max-width: 899px) {
  .recents {
    padding-top: calc(56px + var(--safe-t, 0px));
  }
  .title {
    font-size: 28px;
  }
  .day-title {
    margin-top: 20px;
  }
}
</style>

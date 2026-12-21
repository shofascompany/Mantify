<script setup>
// A made-for-you playlist (Daily Mix, Discover Weekly): play, shuffle, keep it in Your Library, and
// its songs.
import { computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import MixCover from '../components/MixCover.vue';
import TrackList from '../components/TrackList.vue';
import PlayButton from '../components/PlayButton.vue';
import { getTrack, trackFromItem, webId } from '../store/library.js';
import { player, currentTrack, toggle, toggleShuffle, shufflePlay, playTracks, idsFor, addToQueue } from '../store/player.js';
import { mixes, mixById, savedMix, saveMix, buildMixes } from '../store/mixes.js';
import { toast, toastError, openMenu } from '../store/ui.js';
import { usePageTop } from '../lib/pageTop.js';
import { prepareFirstSongs } from '../lib/intent.js';
import { plural, formatTotal } from '../lib/format.js';

const props = defineProps({ id: { type: String, required: true } });
const router = useRouter();

const mix = computed(() => mixById(props.id));
watch(mix, (m) => !m && buildMixes().catch(() => {}), { immediate: true });

const tracks = computed(() => (mix.value ? mix.value.items.map((r) => getTrack(webId(r.id)) || trackFromItem(r)) : []));
const ctx = computed(() => ({ type: 'mix', id: props.id, name: mix.value?.title || 'Mix' }));
const total = computed(() => tracks.value.reduce((s, t) => s + (t.duration || 0), 0));
const playingHere = computed(() => player.context?.type === 'mix' && player.context.id === props.id && !!currentTrack.value);
const saved = computed(() => savedMix(mix.value));

function playAll() {
  if (playingHere.value) return toggle();
  playTracks(mix.value.items, 0, ctx.value);
}
function shuffleAll() {
  if (playingHere.value) return toggleShuffle();
  shufflePlay(idsFor(mix.value.items), ctx.value);
}
const playFrom = (t, i) => playTracks(mix.value.items, i, ctx.value);
function save() {
  if (saved.value) return router.push(`/playlist/${saved.value.id}`);
  saveMix(mix.value).catch((e) => toastError(e.message));
}
function more(e) {
  openMenu(
    e,
    [
      { label: 'Add to queue', icon: 'queue', run: () => (addToQueue(mix.value.items), toast('Added to queue')) },
      { label: saved.value ? 'Open in Your Library' : 'Add to Your Library', icon: saved.value ? 'check-circle-fill' : 'plus-circle', run: save },
    ],
    { title: mix.value?.title, subtitle: 'Made for you' },
  );
}
prepareFirstSongs(() => tracks.value);
usePageTop(() => ({ title: mix.value?.title || '', color: mix.value?.color || '#535353', play: tracks.value.length ? playAll : null, playing: playingHere.value && player.playing }));
</script>

<template>
  <div class="page mix">
    <template v-if="mix">
      <header class="page-header ph" :style="{ '--tint': mix.color }">
        <div class="ph-cover"><MixCover :mix="mix" big /></div>
        <div class="ph-info">
          <span class="ph-kind desktop-only">Made for you</span>
          <h1 class="ph-name">{{ mix.title }}</h1>
          <p class="ph-desc muted">{{ mix.description }}</p>
          <p class="ph-meta">
            <strong>Mantify</strong>
            <span class="dot">•</span>
            <span>{{ plural(tracks.length, 'song') }}<template v-if="total">, <span class="muted">about {{ formatTotal(total) }}</span></template></span>
          </p>
        </div>
      </header>

      <div class="page-body" :style="{ '--tint': mix.color }">
        <div class="actions">
          <PlayButton :playing="playingHere && player.playing" :size="56" :disabled="!tracks.length" @click="playAll" />
          <button class="icon-btn big" :class="{ active: playingHere && player.shuffle }" title="Shuffle" :disabled="!tracks.length" @click="shuffleAll">
            <Icon :name="playingHere && player.smart ? 'shuffle-smart' : 'shuffle'" :size="28" />
          </button>
          <button class="icon-btn big" :class="{ liked: saved }" :title="saved ? 'In Your Library' : 'Add to Your Library'" @click="save">
            <Icon :name="saved ? 'check-circle-fill' : 'plus-circle'" :size="32" />
          </button>
          <button class="icon-btn" :aria-label="`More options for ${mix.title}`" @click="more"><Icon name="more" :size="24" /></button>
        </div>
        <TrackList :tracks="tracks" :context="ctx" :show-added="false" :play-with="playFrom" download-pill />
      </div>
    </template>

    <div v-else class="empty" style="padding-top: 120px">
      <h3>{{ mixes.building ? 'Making your mixes…' : 'This mix isn’t ready' }}</h3>
      <p class="muted">Mixes are made from the songs you play, like and download, and the artists you follow.</p>
      <button class="btn btn-ghost" @click="router.push('/')">Go home</button>
    </div>
  </div>
</template>

<style scoped>
.ph {
  display: flex;
  align-items: flex-end;
  gap: 24px;
  padding-top: 72px;
  padding-bottom: 24px;
  min-height: 340px;
}
.ph-cover {
  width: 232px;
  flex: none;
  box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5);
  border-radius: 6px;
}
.ph-info {
  min-width: 0;
  flex: 1;
}
.ph-kind {
  font-size: 14px;
}
.ph-name {
  font-size: clamp(32px, 5.5vw, 88px);
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.05;
  margin: 8px 0 12px;
}
.ph-desc {
  font-size: 14px;
  margin-bottom: 8px;
}
.ph-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 14px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 24px 0;
}
.icon-btn.big {
  width: 40px;
  height: 40px;
}
@media (max-width: 899px) {
  .ph {
    flex-direction: column;
    align-items: center;
    gap: 16px;
    padding-top: calc(56px + var(--safe-t));
    min-height: 0;
    padding-bottom: 8px;
  }
  .ph-cover {
    width: min(60vw, 260px);
  }
  .ph-info {
    width: 100%;
  }
  .ph-name {
    font-size: 24px;
    letter-spacing: -0.01em;
    margin: 0 0 6px;
  }
  .actions {
    gap: 16px;
    padding: 12px 0 16px;
  }
  .actions :deep(.play-btn) {
    order: 9;
    margin-left: auto;
  }
}
</style>

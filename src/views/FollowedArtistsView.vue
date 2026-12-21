<script setup>
// The folder of artists you follow (Your Library): all of them, newest first, with a way to find one.
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import MediaCard from '../components/MediaCard.vue';
import { library } from '../store/library.js';
import { playItem, isItemPlaying, openItemMenu } from '../store/actions.js';
import { usePageTop } from '../lib/pageTop.js';
import { plural } from '../lib/format.js';

const router = useRouter();
const query = ref('');
const artists = computed(() => {
  const q = query.value.trim().toLowerCase();
  return q ? library.artists.filter((a) => a.name.toLowerCase().includes(q)) : library.artists;
});
const item = (a) => ({ kind: 'artist', id: a.id, name: a.name, title: a.name, thumbnail: a.picture });
usePageTop(() => ({ title: 'Artists you follow', color: '#3b3f8f' }));
</script>

<template>
  <div class="page followed">
    <header class="page-header fa-head" style="--tint: #3b3f8f">
      <div class="fa-cover"><CoverArt artists /></div>
      <div class="fa-info">
        <span class="kind desktop-only">Folder</span>
        <h1 class="fa-name">Artists you follow</h1>
        <p class="fa-meta">{{ plural(library.artists.length, 'artist') }}</p>
      </div>
    </header>

    <div class="page-body" style="--tint: #3b3f8f">
      <div v-if="library.artists.length > 8" class="search-field find">
        <Icon name="search" :size="16" />
        <input v-model="query" class="input filled" placeholder="Find an artist" aria-label="Find an artist" />
      </div>

      <div v-if="artists.length" class="card-grid grid">
        <MediaCard
          v-for="a in artists"
          :key="a.id"
          :title="a.name"
          subtitle="Artist"
          :src="a.picture"
          round
          :playing="isItemPlaying(item(a))"
          @open="router.push(`/artist/${a.id}`)"
          @play="playItem(item(a))"
          @menu="openItemMenu($event, item(a))"
        />
      </div>
      <p v-else-if="query" class="muted none">No artist you follow matches “{{ query }}”.</p>
      <div v-else class="empty">
        <Icon name="user" :size="56" class="empty-icon" />
        <h3>Follow your first artist</h3>
        <p class="muted">Tap Follow on an artist's page. Their new songs show up in What's New.</p>
        <button class="btn btn-white" @click="router.push({ name: 'search' })">Find artists</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fa-head {
  display: flex;
  align-items: flex-end;
  gap: 24px;
  padding-top: 72px;
  padding-bottom: 24px;
  min-height: 300px;
}
.fa-cover {
  width: 200px;
  flex: none;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5);
}
.kind {
  font-size: 14px;
}
.fa-name {
  font-size: clamp(32px, 5vw, 72px);
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.05;
  margin: 8px 0 12px;
}
.fa-meta {
  font-size: 14px;
}
.find {
  width: min(320px, 100%);
  padding-top: 20px;
}
.grid {
  padding-top: 16px;
}
.none {
  padding: 24px 0;
}
@media (max-width: 899px) {
  .fa-head {
    flex-direction: column;
    align-items: flex-start;
    gap: 16px;
    padding-top: calc(56px + var(--safe-t));
    min-height: 0;
  }
  .fa-cover {
    width: 150px;
  }
  .fa-name {
    font-size: 26px;
    margin: 0 0 4px;
  }
}
</style>

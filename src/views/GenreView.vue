<script setup>
// A genre or mood from Search's "Browse all" (Afrobeats, Chill, Workout...): the catalog's shelves of
// playlists and albums for it. Each plays straight away or opens.
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import MediaCard from '../components/MediaCard.vue';
import { getGenre } from '../store/catalog.js';
import { canReachServer } from '../store/net.js';
import { openItem, playItem, isItemPlaying, openItemMenu } from '../store/actions.js';
import { usePageTop } from '../lib/pageTop.js';
import { plural } from '../lib/format.js';

const props = defineProps({ id: { type: String, required: true } });
const route = useRoute();
const router = useRouter();

const genre = ref(null);
const loading = ref(false);
const error = ref('');
// The tile's colour comes along from Search (?c=rrggbb).
const color = computed(() => (/^[0-9a-f]{6}$/i.test(route.query.c || '') ? `#${route.query.c}` : '#477d95'));
const title = computed(() => genre.value?.title || (typeof route.query.t === 'string' ? route.query.t : ''));

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const id = props.id;
    const data = await getGenre(id);
    if (id === props.id) genre.value = data;
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
watch(
  () => props.id,
  () => {
    genre.value = null;
    load();
  },
  { immediate: true },
);

const sub = (x) => (x.kind === 'album' ? [x.label || 'Album', x.artist].filter(Boolean).join(' • ') : [x.owner, x.count ? plural(x.count, 'song') : ''].filter(Boolean).join(' • '));
usePageTop(() => ({ title: title.value, color: color.value }));
</script>

<template>
  <div class="page genre">
    <header class="page-header gh" :style="{ '--tint': color }">
      <span class="gh-kind desktop-only">{{ genre ? 'Genre & mood' : '' }}</span>
      <h1 class="gh-name">{{ title }}</h1>
    </header>

    <div class="page-body" :style="{ '--tint': color }">
      <template v-if="genre">
        <section v-for="s in genre.shelves" :key="s.title" class="section">
          <div class="section-head"><h2 class="section-title">{{ s.title }}</h2></div>
          <div class="shelf">
            <MediaCard
              v-for="x in s.items"
              :key="`${x.kind}:${x.id}`"
              :title="x.title"
              :subtitle="sub(x)"
              :src="x.thumbnail"
              :playing="isItemPlaying(x)"
              @open="openItem(x)"
              @play="playItem(x)"
              @menu="openItemMenu($event, x)"
            />
          </div>
        </section>
      </template>

      <div v-else-if="loading" class="loading">
        <div v-for="i in 3" :key="i" class="sk-shelf">
          <div class="skeleton sk-title"></div>
          <div class="shelf"><div v-for="j in 6" :key="j" class="skeleton sk-card"></div></div>
        </div>
      </div>

      <div v-else class="empty">
        <h3>Couldn't open this page</h3>
        <p class="muted">{{ canReachServer ? error : 'Genres and moods need a connection to the Mantify server.' }}</p>
        <button class="btn btn-white" @click="load">Try again</button>
        <button class="btn btn-ghost" @click="router.back()">Go back</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.gh {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding-top: 72px;
  padding-bottom: 24px;
  min-height: 260px;
}
.gh-kind {
  font-size: 14px;
  min-height: 1em;
}
.gh-name {
  font-size: clamp(36px, 7vw, 96px);
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.05;
  margin-top: 8px;
}
.sk-title {
  height: 24px;
  width: 240px;
  margin: 32px 0 8px;
}
.sk-card {
  aspect-ratio: 0.78;
  margin: 12px;
}
@media (max-width: 899px) {
  .gh {
    padding-top: calc(72px + var(--safe-t));
    min-height: 200px;
  }
  .gh-name {
    font-size: 32px;
    letter-spacing: -0.02em;
  }
}
</style>

<script setup>
// What's New: new music from the artists you follow, and new releases to discover from artists you
// don't. New ones (found since you last looked) are marked; opening this page marks them as seen.
// The music service gives the release YEAR for albums and singles, not the exact day, so that's shown.
import { ref, computed, watch, onMounted, onActivated } from 'vue';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import PlayButton from '../components/PlayButton.vue';
import { library } from '../store/library.js';
import { canReachServer } from '../store/net.js';
import { searchCatalog } from '../store/catalog.js';
import { releases, releaseFeed, markReleasesRead, checkReleases } from '../store/artists.js';
import { openItem, playItem, isItemPlaying, openItemMenu } from '../store/actions.js';

const feed = computed(() => releaseFeed.value.map((r) => ({ ...r, kind: 'album' })));
const hasArtists = computed(() => library.artists.length > 0);

// Discover: new releases from artists you don't follow (so there's always new music to find).
const thisYear = new Date().getFullYear();
const discover = ref([]);
const loadingDiscover = ref(false);
async function loadDiscover() {
  if (discover.value.length || loadingDiscover.value || !canReachServer.value) return;
  loadingDiscover.value = true;
  try {
    const lists = await Promise.all([searchCatalog('albums', `new albums ${thisYear}`), searchCatalog('albums', `new singles ${thisYear}`)]);
    const followed = new Set(library.artists.map((a) => a.id));
    const inFeed = new Set(feed.value.map((r) => r.id));
    const seen = new Set();
    discover.value = lists
      .flat()
      .filter((r) => r && r.kind === 'album' && r.id && !inFeed.has(r.id) && !followed.has(r.artistId) && !seen.has(r.id) && seen.add(r.id))
      .filter((r) => !r.year || Number(r.year) >= thisYear - 1)
      .sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0))
      .slice(0, 24)
      .map((r) => ({ ...r, kind: 'album' }));
  } catch {
    /* discovery is optional */
  } finally {
    loadingDiscover.value = false;
  }
}

function seen() {
  // Keep the "new" marks visible while this page is open; they count as read from now on.
  setTimeout(markReleasesRead, 1500);
  checkReleases();
  loadDiscover();
}
onMounted(seen);
onActivated(seen);
watch(canReachServer, (ok) => ok && loadDiscover());
</script>

<template>
  <div class="page whats-new">
    <header class="wn-head">
      <h1 class="page-title">What's New</h1>
      <p class="muted">New music from artists you follow, and fresh releases to discover.</p>
    </header>

    <!-- new music from artists you follow -->
    <template v-if="hasArtists">
      <div v-if="releases.checking && !feed.length" class="sk-list"><div v-for="i in 4" :key="i" class="skeleton sk-row"></div></div>
      <section v-else-if="feed.length" class="wn-sec">
        <h2 class="wn-h2">From artists you follow</h2>
        <div class="wn-list">
          <div
            v-for="r in feed"
            :key="r.id"
            class="wn-row"
            role="button"
            tabindex="0"
            @click="openItem(r)"
            @keydown.enter="openItem(r)"
            @contextmenu.prevent="openItemMenu($event, r)"
          >
            <CoverArt :src="r.thumbnail || r.cover" class="wn-cover" />
            <div class="wn-text">
              <div class="wn-when"><span v-if="r.isNew" class="wn-new">New</span><span v-if="r.year">{{ r.year }}</span></div>
              <div class="wn-title ellipsis">{{ r.title }}</div>
              <div class="wn-sub ellipsis">
                <router-link :to="`/artist/${r.artistId}`" class="wn-artist" @click.stop>{{ r.artistName || r.artist }}</router-link>
                <span> • {{ r.label || 'Album' }}</span>
              </div>
            </div>
            <PlayButton class="wn-play" :playing="isItemPlaying(r)" :size="40" @click.stop="playItem(r)" />
          </div>
        </div>
      </section>
    </template>

    <!-- new releases to discover (artists you don't follow yet) -->
    <section v-if="discover.length" class="wn-sec">
      <h2 class="wn-h2">New releases to discover</h2>
      <div class="wn-list">
        <div
          v-for="r in discover"
          :key="r.id"
          class="wn-row"
          role="button"
          tabindex="0"
          @click="openItem(r)"
          @keydown.enter="openItem(r)"
          @contextmenu.prevent="openItemMenu($event, r)"
        >
          <CoverArt :src="r.thumbnail || r.cover" class="wn-cover" />
          <div class="wn-text">
            <div class="wn-when"><span v-if="r.year">{{ r.year }}</span></div>
            <div class="wn-title ellipsis">{{ r.title }}</div>
            <div class="wn-sub ellipsis"><span class="wn-artist">{{ r.artist }}</span><span> • {{ r.label || 'Album' }}</span></div>
          </div>
          <PlayButton class="wn-play" :playing="isItemPlaying(r)" :size="40" @click.stop="playItem(r)" />
        </div>
      </div>
    </section>

    <div v-if="loadingDiscover && !discover.length && !feed.length" class="sk-list"><div v-for="i in 4" :key="i" class="skeleton sk-row"></div></div>
    <div v-else-if="!hasArtists && !discover.length" class="empty">
      <Icon name="bell" :size="56" class="empty-icon" />
      <h3>Follow artists to see their new music here</h3>
      <p class="muted">Open an artist and tap Follow. When they release something new, it shows up here and the bell lights up. {{ canReachServer ? '' : 'New releases need a connection.' }}</p>
      <router-link to="/search" class="btn btn-white">Find artists</router-link>
    </div>
  </div>
</template>

<style scoped>
.whats-new {
  padding-top: 24px;
  max-width: 900px;
}
.wn-head {
  margin-bottom: 24px;
}
.wn-head .muted {
  margin-top: 6px;
}
.wn-sec {
  margin-bottom: 28px;
}
.wn-h2 {
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.01em;
  margin: 0 0 8px;
}
.wn-list {
  display: flex;
  flex-direction: column;
  margin: 0 -12px;
}
.wn-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px;
  border-radius: 8px;
  cursor: pointer;
  border-bottom: 1px solid var(--line);
}
.wn-row:hover {
  background: rgba(255, 255, 255, 0.06);
}
.wn-cover {
  width: 96px;
}
.wn-text {
  flex: 1;
  min-width: 0;
}
.wn-when {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--muted);
}
.wn-new {
  background: var(--accent);
  color: #000;
  font-weight: 800;
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 4px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.wn-title {
  font-size: 18px;
  font-weight: 700;
  margin: 6px 0 4px;
}
.wn-sub {
  font-size: 14px;
  color: var(--muted);
}
.wn-artist {
  color: #fff;
}
.wn-artist:hover {
  text-decoration: underline;
}
.sk-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sk-row {
  height: 96px;
}
@media (max-width: 899px) {
  .whats-new {
    padding-top: calc(56px + var(--safe-t));
  }
  .wn-list {
    margin: 0;
  }
  .wn-row {
    padding: 12px 0;
    gap: 12px;
  }
  .wn-row:hover {
    background: none;
  }
  .wn-cover {
    width: 72px;
  }
  .wn-title {
    font-size: 16px;
  }
}
</style>

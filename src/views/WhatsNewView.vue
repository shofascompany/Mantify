<script setup>
// What's New: the latest releases from the artists you follow. New ones (found since you last
// looked) are marked; opening this page marks them as seen.
import { computed, onMounted, onActivated } from 'vue';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import PlayButton from '../components/PlayButton.vue';
import { library } from '../store/library.js';
import { canReachServer } from '../store/net.js';
import { releases, releaseFeed, markReleasesRead, checkReleases } from '../store/artists.js';
import { openItem, playItem, isItemPlaying, openItemMenu } from '../store/actions.js';
import { relativeDate } from '../lib/format.js';

const feed = computed(() => releaseFeed.value.map((r) => ({ ...r, kind: 'album' })));
const hasArtists = computed(() => library.artists.length > 0);

function seen() {
  // Keep the "new" marks visible while this page is open; they count as read from now on.
  setTimeout(markReleasesRead, 1500);
  checkReleases();
}
onMounted(seen);
onActivated(seen);
</script>

<template>
  <div class="page whats-new">
    <header class="wn-head">
      <h1 class="page-title">What's New</h1>
      <p class="muted">The latest releases from artists you follow.</p>
    </header>

    <div v-if="!hasArtists" class="empty">
      <Icon name="bell" :size="56" class="empty-icon" />
      <h3>Follow artists to see their new music here</h3>
      <p class="muted">Open an artist and tap Follow. When they release something new, it shows up here and the bell lights up.</p>
      <router-link to="/search" class="btn btn-white">Find artists</router-link>
    </div>

    <template v-else>
      <div v-if="releases.checking && !feed.length" class="sk-list"><div v-for="i in 6" :key="i" class="skeleton sk-row"></div></div>
      <div v-else-if="feed.length" class="wn-list">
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
            <div class="wn-when">
              <span v-if="r.isNew" class="wn-new">New</span>
              <template v-if="r.foundAt">{{ relativeDate(r.foundAt) }}</template>
              <template v-else-if="r.year">{{ r.year }}</template>
            </div>
            <div class="wn-title ellipsis">{{ r.title }}</div>
            <div class="wn-sub ellipsis">
              <router-link :to="`/artist/${r.artistId}`" class="wn-artist" @click.stop>{{ r.artistName || r.artist }}</router-link>
              <span> • {{ r.label || 'Album' }}</span>
            </div>
          </div>
          <PlayButton class="wn-play" :playing="isItemPlaying(r)" :size="40" @click.stop="playItem(r)" />
        </div>
      </div>
      <div v-else class="empty">
        <h3>Nothing new yet</h3>
        <p class="muted">
          {{ canReachServer ? "We'll let you know when artists you follow release something." : 'New releases need a connection to the Mantify server.' }}
        </p>
      </div>
    </template>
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

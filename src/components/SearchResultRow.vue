<script setup>
// One search result of any kind (song, video, album, artist, playlist): picture, name, "Song • artists"
// exactly as the catalog labels it, and ⊕ on the right (like a song, save an album or playlist,
// follow an artist). Songs and videos also get the one-tap Download button.
import { computed } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import EqBars from './EqBars.vue';
import ArtistLinks from './ArtistLinks.vue';
import DownloadButton from './DownloadButton.vue';
import GenreTag from './GenreTag.vue';
import { getTrack, webId, isFollowing, findPlaylistByOrigin } from '../store/library.js';
import { player, currentTrack } from '../store/player.js';
import { toast, toastError } from '../store/ui.js';
import { openItem, openItemMenu, isItemPlaying, playItem, likeTrack, saveAlbum, unsaveOrigin, saveRemotePlaylist } from '../store/actions.js';
import { toggleFollow } from '../store/artists.js';
import { getRemotePlaylist } from '../store/catalog.js';
import { formatTime } from '../lib/format.js';
import { playIntent, seen as vSeen } from '../lib/intent.js';

const props = defineProps({
  item: { type: Object, required: true },
  showDuration: { type: Boolean, default: false },
});

const isTrack = computed(() => props.item.kind === 'song' || props.item.kind === 'video');
const saved = computed(() => (isTrack.value ? getTrack(webId(props.item.id)) : null));
const current = computed(() => isTrack.value && currentTrack.value?.youtubeId === props.item.id);
const playing = computed(() => isItemPlaying(props.item));
const title = computed(() => props.item.title || props.item.name || '');
const intent = playIntent(() => (isTrack.value ? props.item : null));

const added = computed(() => {
  const x = props.item;
  if (isTrack.value) return Boolean(saved.value?.liked);
  if (x.kind === 'artist') return isFollowing(x.id);
  return Boolean(findPlaylistByOrigin(x.id));
});
const addLabel = computed(() => {
  const k = props.item.kind;
  if (isTrack.value) return added.value ? 'Remove from Liked Songs' : 'Save to Liked Songs';
  if (k === 'artist') return added.value ? 'Unfollow' : 'Follow';
  return added.value ? 'Remove from Your Library' : 'Add to Your Library';
});

async function add() {
  const x = props.item;
  if (isTrack.value) return likeTrack(saved.value || x);
  if (x.kind === 'artist') return toggleFollow({ id: x.id, name: x.name || x.title, picture: x.thumbnail });
  if (added.value) return unsaveOrigin(x.id);
  try {
    if (x.kind === 'album') await saveAlbum(x);
    else await saveRemotePlaylist(await getRemotePlaylist(x.id));
  } catch (e) {
    toastError(e.message);
  }
}
</script>

<template>
  <div
    class="sr-row"
    :class="{ current }"
    role="button"
    tabindex="0"
    v-seen="item.kind === 'song' ? item : null"
    @click="openItem(item)"
    @keydown.enter="openItem(item)"
    @contextmenu.prevent="openItemMenu($event, item)"
    v-on="intent"
  >
    <div class="sr-art" :class="{ round: item.kind === 'artist' }">
      <CoverArt v-if="saved" :track="saved" />
      <CoverArt v-else :src="item.thumbnail" :round="item.kind === 'artist'" />
      <button class="sr-play" :aria-label="playing ? 'Pause' : `Play ${title}`" @click.stop="playItem(item)">
        <Icon :name="playing ? 'pause' : 'play'" :size="18" />
      </button>
    </div>
    <div class="sr-text">
      <div class="sr-title with-tag" :class="{ 'accent-text': current }" :title="title">
        <span class="tt"><EqBars v-if="current && player.playing" class="sr-bars" />{{ title }}</span>
        <GenreTag v-if="isTrack" :track="saved || item" />
      </div>
      <div class="sr-sub ellipsis">
        <span v-if="item.explicit" class="explicit">E</span>
        <template v-if="item.kind === 'artist'">Artist</template>
        <template v-else-if="item.kind === 'playlist'">Playlist<template v-if="item.owner"> • {{ item.owner }}</template></template>
        <template v-else>
          {{ item.label || (item.kind === 'album' ? 'Album' : 'Song') }}<template v-if="item.artists?.length || item.artist"> • </template><ArtistLinks :item="item" />
        </template>
      </div>
    </div>
    <div class="sr-actions" @click.stop>
      <span v-if="showDuration && item.duration" class="sr-dur desktop-only">{{ formatTime(item.duration) }}</span>
      <DownloadButton v-if="isTrack" :track="saved || item" variant="pill" :size="16" />
      <button class="icon-btn sr-add" :class="{ on: added }" :title="addLabel" :aria-label="addLabel" @click="add">
        <Icon :name="added ? 'check-circle-fill' : 'plus-circle'" :size="24" />
      </button>
      <button class="icon-btn sr-more desktop-only" :aria-label="`More options for ${title}`" @click="openItemMenu($event, item)">
        <Icon name="more" :size="18" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.sr-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
  outline: none;
  min-width: 0;
}
.sr-row:hover,
.sr-row:focus-visible {
  background: rgba(255, 255, 255, 0.08);
}
.sr-art {
  position: relative;
  width: 56px;
  flex: none;
}
.sr-art :deep(.cover) {
  border-radius: 4px;
}
.sr-art.round :deep(.cover) {
  border-radius: 50%;
}
.sr-play {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #fff;
  background: rgba(0, 0, 0, 0.5);
  border-radius: 4px;
  opacity: 0;
  transition: opacity 0.15s;
}
.sr-art.round .sr-play {
  border-radius: 50%;
}
.sr-row:hover .sr-play,
.sr-row:focus-within .sr-play {
  opacity: 1;
}
.sr-text {
  flex: 1;
  min-width: 0;
}
.sr-title {
  font-size: 16px;
  font-weight: 500;
  color: #fff;
}
.sr-bars {
  display: inline-flex;
  margin-right: 8px;
  vertical-align: -1px;
}
.sr-sub {
  font-size: 14px;
  color: var(--muted);
  margin-top: 3px;
}
.sr-row:hover .sr-sub {
  color: #cfcfcf;
}
.sr-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.sr-dur {
  color: var(--muted);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  min-width: 40px;
  text-align: right;
}
.sr-add {
  color: var(--muted);
}
.sr-add:hover {
  color: #fff;
}
.sr-add.on {
  color: var(--accent);
}
.sr-more {
  opacity: 0;
}
.sr-row:hover .sr-more,
.sr-row:focus-within .sr-more {
  opacity: 1;
}
@media (max-width: 899px), (pointer: coarse) {
  .sr-row {
    padding: 6px 0;
    gap: 12px;
  }
  .sr-row:hover {
    background: none;
  }
  .sr-row:active {
    background: rgba(255, 255, 255, 0.06);
  }
  .sr-art {
    width: 52px;
  }
  .sr-play {
    display: none;
  }
  .sr-title {
    font-size: 15px;
  }
  .sr-sub {
    font-size: 13px;
  }
  .sr-actions {
    gap: 2px;
  }
}
</style>

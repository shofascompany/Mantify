<script setup>
// A playlist, Liked Songs, Downloads or the songs on this phone. Songs in a playlist stream until
// you download them; the Download button downloads the whole playlist (and removes the downloads
// when tapped again).
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import TrackList from '../components/TrackList.vue';
import PlayButton from '../components/PlayButton.vue';
import UserAvatar from '../components/UserAvatar.vue';
import DownloadButton from '../components/DownloadButton.vue';
import { library, likedTracks, downloadedTracks, phoneTracks, getPlaylist, tracksFor, addToPlaylist, getTrack, trackFromItem, webId } from '../store/library.js';
import { phoneMusic, allowPhoneMusic, scanPhone } from '../store/phoneMusic.js';
import { player, currentTrack, playList, shufflePlay, toggle, toggleShuffle } from '../store/player.js';
import { downloads, downloadStatus, cancelAll } from '../store/downloads.js';
import { searchCatalog, getSimilar } from '../store/catalog.js';
import { songKey } from '../store/radio.js';
import { canReachServer } from '../store/net.js';
import { account, isLoggedIn } from '../store/account.js';
import { toast } from '../store/ui.js';
import { editPlaylist, openPlaylistMenu, changePlaylistCover, downloadAll, removeAllDownloads } from '../store/actions.js';
import { usePageTop } from '../lib/pageTop.js';
import { prepareFirstSongs } from '../lib/intent.js';
import { plural, formatTotal } from '../lib/format.js';

const props = defineProps({
  id: { type: String, default: null },
  special: { type: String, default: null }, // liked | downloads | phone
});
const router = useRouter();
const SPECIAL_NAMES = { liked: 'Liked Songs', downloads: 'Downloads', phone: 'On this phone' };
const SPECIAL_COLORS = { liked: '#5038a0', downloads: '#1b6b3f', phone: '#a8324a' };

const pl = computed(() => (props.special ? null : getPlaylist(props.id)));
const allTracks = computed(() => {
  if (props.special === 'liked') return likedTracks.value;
  if (props.special === 'downloads') return downloadedTracks.value;
  if (props.special === 'phone') return phoneTracks.value;
  return pl.value ? tracksFor(pl.value.trackIds) : [];
});
// "Find in ..." (long lists): only the songs whose title, artist or album match.
const filter = ref('');
const tracks = computed(() => {
  const q = filter.value.trim().toLowerCase();
  if (!q) return allTracks.value;
  return allTracks.value.filter((t) => `${t.title} ${t.artist} ${t.album || ''}`.toLowerCase().includes(q));
});
const name = computed(() => SPECIAL_NAMES[props.special] || pl.value?.name || '');
const ctx = computed(() => (props.special ? { type: props.special, name: name.value } : { type: 'playlist', id: props.id, name: name.value }));
const total = computed(() => allTracks.value.reduce((s, t) => s + (t.duration || 0), 0));
const color = computed(() => SPECIAL_COLORS[props.special] || tracks.value.find((t) => t.color)?.color || '#535353');

// Long lists (thousands of songs on a phone) show in steps as you scroll.
const STEP = 150;
const shown = ref(STEP);
const visible = computed(() => (tracks.value.length > shown.value ? tracks.value.slice(0, shown.value) : tracks.value));
const more = ref(null);
let io = null;
watch(more, (el) => {
  io?.disconnect();
  if (!el) return;
  io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && (shown.value += STEP), { rootMargin: '800px' });
  io.observe(el);
});
onBeforeUnmount(() => io?.disconnect());
watch([() => props.id, () => props.special, filter], () => (shown.value = STEP));
const playFrom = (t, i) => playList(tracks.value.map((x) => x.id), i, ctx.value);
const owner = computed(() => {
  if (pl.value?.owner) return pl.value.owner;
  return isLoggedIn.value ? account.user.name : 'You';
});
const playingHere = computed(() => player.context?.type === ctx.value.type && (props.special || player.context.id === props.id) && !!currentTrack.value);

function playAll() {
  if (playingHere.value) return toggle();
  if (tracks.value.length) playList(tracks.value.map((t) => t.id), 0, ctx.value);
}
function shuffleAll() {
  if (!tracks.value.length) return;
  if (playingHere.value) return toggleShuffle();
  shufflePlay(tracks.value.map((t) => t.id), ctx.value);
}
async function rescan() {
  await scanPhone();
  toast(phoneMusic.error || `${plural(phoneTracks.value.length, 'song')} on this phone`);
}
prepareFirstSongs(() => tracks.value);
usePageTop(() => ({ title: name.value, color: color.value, play: tracks.value.length ? playAll : null, playing: playingHere.value && player.playing }));

// ---------- downloading the whole list ----------
const downloadable = computed(() => tracks.value.filter((t) => t.youtubeId || t.inDownloads));
const doneCount = computed(() => tracks.value.filter((t) => t.downloaded).length);
const busyCount = computed(() => tracks.value.filter((t) => ['queued', 'working'].includes(downloadStatus(t.id).state)).length);
const allDone = computed(() => tracks.value.length > 0 && doneCount.value === tracks.value.length);
// The whole list's progress, counting how far the song downloading now has got.
const dlPct = computed(() => {
  const list = tracks.value;
  return list.length ? list.reduce((s, t) => s + (t.downloaded ? 1 : downloadStatus(t.id).pct || 0), 0) / list.length : 0;
});
function toggleDownload() {
  if (allDone.value || (busyCount.value === 0 && doneCount.value > 0 && doneCount.value === downloadable.value.length)) return removeAllDownloads(tracks.value, `“${name.value}”`);
  downloadAll(tracks.value);
}
const activeJobs = computed(() => downloads.jobs.filter((j) => j.phase !== 'done' && j.phase !== 'error' && j.phase !== 'cancelled').length);

// ---------- find songs to add (catalog + your library) ----------
const showFinder = ref(false);
const findQuery = ref('');
const findResults = ref([]);
const finding = ref(false);
const findError = ref('');
let findTimer = null;
let findToken = 0;
watch(findQuery, (q) => {
  clearTimeout(findTimer);
  findError.value = '';
  if (!q.trim()) {
    findResults.value = [];
    finding.value = false;
    return;
  }
  finding.value = true;
  findTimer = setTimeout(async () => {
    const mine = ++findToken;
    try {
      const r = canReachServer.value ? await searchCatalog('songs', q) : [];
      if (mine === findToken) findResults.value = r.slice(0, 12);
    } catch (e) {
      if (mine === findToken) findError.value = e.message;
    } finally {
      if (mine === findToken) finding.value = false;
    }
  }, 400);
});
const libraryMatches = computed(() => {
  if (!pl.value) return [];
  const q = findQuery.value.trim().toLowerCase();
  if (!q) return [];
  return library.tracks.filter((t) => !pl.value.trackIds.includes(t.id) && `${t.title} ${t.artist}`.toLowerCase().includes(q)).slice(0, 5);
});
const catalogTracks = computed(() => findResults.value.map((r) => getTrack(webId(r.id)) || trackFromItem(r)));
const inPlaylist = (t) => pl.value?.trackIds.includes(t.id);
async function add(t) {
  await addToPlaylist(pl.value.id, [t]);
  toast(`Added to ${pl.value.name}`);
}
watch(
  () => props.id,
  () => {
    findQuery.value = '';
    showFinder.value = false;
  },
);

// ---------- endless recommendations based on what's already in the playlist ----------
const recItems = ref([]);
const recAddedIds = ref(new Set());
const recLoading = ref(false);
const recDone = ref(false);
const recMore = ref(null);
let recSeedIdx = 0;
let recPool = [];
const recSeen = new Set();
let recIo = null;

const recFresh = (x) => {
  if (!x || !x.id || (x.kind && x.kind !== 'song' && x.kind !== 'video')) return false;
  const k = songKey(x);
  return k && !recSeen.has(k);
};

function resetRecs() {
  recItems.value = [];
  recAddedIds.value = new Set();
  recDone.value = false;
  recSeedIdx = 0;
  recPool = [];
  recSeen.clear();
  for (const t of allTracks.value) {
    const k = songKey(t);
    if (k) recSeen.add(k);
  }
}

async function loadMoreRecs() {
  if (recLoading.value || recDone.value || props.special || !pl.value || !canReachServer.value) return;
  const seeds = allTracks.value.filter((t) => t.youtubeId);
  if (!seeds.length) {
    recDone.value = true;
    return;
  }
  recLoading.value = true;
  try {
    // Pull similar songs from the playlist's songs in turn, until there's a fresh batch to show.
    let guard = 0;
    while (recPool.filter(recFresh).length < 12 && guard < seeds.length + 2) {
      const seed = seeds[recSeedIdx % seeds.length];
      recSeedIdx++;
      guard++;
      try {
        recPool.push(...(await getSimilar(seed.youtubeId)));
      } catch {}
    }
    const batch = [];
    const leftover = [];
    for (const x of recPool) {
      if (batch.length < 20 && recFresh(x)) {
        recSeen.add(songKey(x));
        batch.push(x);
      } else if (recFresh(x)) leftover.push(x);
    }
    recPool = leftover;
    if (batch.length) recItems.value.push(...batch.map((r) => getTrack(webId(r.id)) || trackFromItem(r)));
    else recDone.value = true;
  } finally {
    recLoading.value = false;
  }
}

function addRec(t) {
  addToPlaylist(pl.value.id, [t]);
  recAddedIds.value = new Set(recAddedIds.value).add(t.id); // stays in the list, marked "Added"
  toast(`Added to ${name.value}`);
}

watch(recMore, (el) => {
  recIo?.disconnect();
  if (!el) return;
  recIo = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMoreRecs(), { rootMargin: '700px' });
  recIo.observe(el);
});
watch(
  () => [props.id, props.special, allTracks.value.length > 0],
  () => {
    resetRecs();
    if (!props.special && pl.value && allTracks.value.length) loadMoreRecs();
  },
  { immediate: true },
);
onBeforeUnmount(() => recIo?.disconnect());
</script>

<template>
  <div v-if="special || pl" class="page playlist">
    <header class="page-header ph" :style="{ '--tint': color }">
      <button v-if="pl" class="ph-cover" title="Choose photo" @click="changePlaylistCover(pl)">
        <CoverArt :playlist="pl" />
        <span class="cover-edit"><Icon name="edit" :size="40" /><span>Choose photo</span></span>
      </button>
      <div v-else class="ph-cover"><CoverArt :liked="special === 'liked'" :downloads="special === 'downloads'" :phone="special === 'phone'" /></div>

      <div class="ph-info">
        <span class="ph-kind desktop-only">{{ pl?.origin?.type !== 'spotify' && pl?.origin ? 'Public playlist' : 'Playlist' }}</span>
        <h1 class="ph-name" :class="{ long: name.length > 18, xlong: name.length > 36 }" :title="pl ? 'Edit details' : ''" @click="pl && editPlaylist(pl)">{{ name }}</h1>
        <p v-if="pl?.description" class="ph-desc">{{ pl.description }}</p>
        <p v-else-if="special === 'downloads'" class="ph-desc">Songs you can play without internet. They're saved on this device{{ isLoggedIn ? ' and in your account' : '' }}.</p>
        <p v-else-if="special === 'phone'" class="ph-desc">The music saved on your phone. It plays without internet, and new songs show up here by themselves.</p>
        <p class="ph-meta">
          <UserAvatar v-if="!pl?.owner" :size="24" />
          <img v-else src="/icon.svg" alt="" class="ph-logo" />
          <strong>{{ owner }}</strong>
          <span class="dot">•</span>
          <span>{{ plural(allTracks.length, 'song') }}<template v-if="total">, <span class="muted">{{ formatTotal(total) }}</span></template></span>
        </p>
      </div>
    </header>

    <div class="page-body" :style="{ '--tint': color }">
      <div class="actions">
        <PlayButton :playing="playingHere && player.playing" :size="56" :disabled="!tracks.length" @click="playAll" />
        <button class="icon-btn big" :class="{ active: playingHere && player.shuffle }" :title="`Shuffle ${name}`" :disabled="!tracks.length" @click="shuffleAll">
          <Icon name="shuffle" :size="28" />
        </button>
        <button
          v-if="tracks.length && special !== 'downloads' && special !== 'phone'"
          class="icon-btn big dl-toggle"
          :class="{ done: allDone }"
          :title="allDone ? 'Remove download' : busyCount ? `Downloading ${doneCount} of ${tracks.length}` : 'Download'"
          @click="toggleDownload"
        >
          <svg v-if="busyCount" class="ring" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="15" class="ring-bg" />
            <circle cx="18" cy="18" r="15" class="ring-fg" :style="{ strokeDashoffset: 94.25 * (1 - dlPct) }" />
          </svg>
          <span v-if="busyCount" class="dl-num">{{ Math.round(dlPct * 100) }}%</span>
          <Icon v-else :name="allDone ? 'download-done' : 'download-circle'" :size="32" />
        </button>
        <button v-if="pl" class="icon-btn big" :title="`More options for ${name}`" @click="openPlaylistMenu($event, pl)"><Icon name="more" :size="32" /></button>
        <button
          v-if="special === 'phone' && phoneMusic.access === 'granted'"
          class="icon-btn big"
          :class="{ spinning: phoneMusic.scanning }"
          title="Look for new songs"
          aria-label="Look for new songs"
          :disabled="phoneMusic.scanning"
          @click="rescan"
        >
          <Icon name="refresh" :size="26" />
        </button>
        <span class="grow"></span>
        <span v-if="busyCount" class="dl-status">Downloading {{ doneCount }} of {{ tracks.length }}</span>
        <template v-if="special === 'downloads'">
          <button v-if="activeJobs" class="btn btn-outline btn-sm" @click="cancelAll">Cancel downloads</button>
        </template>
      </div>

      <div v-if="allTracks.length > 20" class="search-field list-find">
        <Icon name="search" :size="16" />
        <input v-model="filter" class="input filled" :placeholder="`Find in ${name}`" :aria-label="`Find in ${name}`" />
        <button v-if="filter" class="icon-btn clear" aria-label="Clear" @click="filter = ''"><Icon name="close" :size="14" /></button>
      </div>

      <TrackList
        v-if="tracks.length"
        :tracks="visible"
        :context="ctx"
        :playlist-id="pl && !filter ? pl.id : null"
        :download-pill="special === 'downloads'"
        :play-with="visible !== allTracks ? playFrom : null"
      />
      <div v-if="visible.length < tracks.length" ref="more" class="more-rows"><span class="spinner"></span></div>

      <p v-if="filter && !tracks.length" class="muted no-match">No songs in {{ name }} match “{{ filter }}”.</p>

      <div v-else-if="!tracks.length" class="empty">
        <template v-if="special === 'liked'">
          <Icon name="heart" :size="56" class="empty-icon" />
          <h3>Songs you like will appear here</h3>
          <p class="muted">Save songs by tapping the plus icon.</p>
          <button class="btn btn-white" @click="router.push({ name: 'search' })">Find songs</button>
        </template>
        <template v-else-if="special === 'downloads'">
          <Icon name="download-circle" :size="56" class="empty-icon" />
          <h3>Download songs to listen offline</h3>
          <p class="muted">Tap Download on any song or playlist to keep it on this device.</p>
          <button class="btn btn-white" @click="router.push({ name: 'search' })">Find songs</button>
        </template>
        <template v-else-if="special === 'phone'">
          <Icon name="phone" :size="56" class="empty-icon" />
          <template v-if="phoneMusic.access !== 'granted'">
            <h3>Play the music on your phone</h3>
            <p class="muted">Allow Mantify to use your music and every song on this phone shows up here. Voice notes, recordings and chat apps' audio are left out.</p>
            <button class="btn btn-white" @click="allowPhoneMusic">{{ phoneMusic.access === 'denied' ? 'Open settings' : 'Allow access' }}</button>
          </template>
          <template v-else-if="phoneMusic.scanning">
            <h3>Looking for songs…</h3>
            <span class="spinner"></span>
          </template>
          <template v-else>
            <h3>No songs on this phone yet</h3>
            <p class="muted">Songs you copy or download to your phone show up here by themselves.</p>
            <button class="btn btn-white" @click="rescan">Look again</button>
          </template>
        </template>
        <template v-else>
          <h3 class="small-empty">This playlist is empty</h3>
          <p class="muted">Find songs below and add them. They play straight away; download them whenever you like.</p>
        </template>
      </div>

      <!-- add songs -->
      <section v-if="pl" class="finder">
        <div v-if="!showFinder && tracks.length" class="finder-toggle">
          <button class="section-link" @click="showFinder = true">Find more</button>
        </div>
        <template v-if="showFinder || !tracks.length">
          <div class="finder-head">
            <div>
              <h2 class="section-title">Let's find something for your playlist</h2>
              <div class="search-field finder-field">
                <Icon name="search" :size="18" />
                <input v-model="findQuery" class="input filled" placeholder="Search for songs" />
                <button v-if="findQuery" class="icon-btn clear" aria-label="Clear" @click="findQuery = ''"><Icon name="close" :size="16" /></button>
              </div>
            </div>
            <button v-if="tracks.length" class="icon-btn" aria-label="Close" title="Close" @click="(showFinder = false), (findQuery = '')"><Icon name="close" :size="22" /></button>
          </div>

          <div v-if="libraryMatches.length" class="find-group">
            <div class="find-label">In your library</div>
            <div v-for="t in libraryMatches" :key="t.id" class="find-row">
              <CoverArt :track="t" class="find-cover" />
              <div class="find-text">
                <div class="ellipsis">{{ t.title }}</div>
                <div class="ellipsis muted small">{{ t.artist }}</div>
              </div>
              <button class="btn btn-outline btn-sm" @click="add(t)">Add</button>
            </div>
          </div>

          <div v-if="finding" class="find-loading"><span class="spinner"></span></div>
          <p v-else-if="findError" class="muted">{{ findError }}</p>
          <p v-else-if="findQuery && !canReachServer" class="muted">Searching needs the Mantify server.</p>
          <div v-else-if="catalogTracks.length" class="find-group">
            <div v-for="t in catalogTracks" :key="t.id" class="find-row">
              <CoverArt :track="t" class="find-cover" />
              <div class="find-text">
                <div class="ellipsis"><span v-if="t.explicit" class="explicit">E</span>{{ t.title }}</div>
                <div class="ellipsis muted small">{{ t.artist }}<template v-if="t.album"> · {{ t.album }}</template></div>
              </div>
              <DownloadButton :track="t" :size="20" class="desktop-only" />
              <button class="btn btn-outline btn-sm" :disabled="inPlaylist(t)" @click="add(t)">{{ inPlaylist(t) ? 'Added' : 'Add' }}</button>
            </div>
          </div>
        </template>
      </section>

      <!-- endless recommendations, based on the songs already in this playlist -->
      <section v-if="recItems.length" class="recs">
        <h2 class="section-title">Recommended</h2>
        <p class="muted small rec-sub">Based on what's in this playlist. Add as many as you like — more keep coming.</p>
        <div class="find-group">
          <div v-for="t in recItems" :key="t.id" class="find-row">
            <CoverArt :track="t" class="find-cover" />
            <div class="find-text">
              <div class="ellipsis"><span v-if="t.explicit" class="explicit">E</span>{{ t.title }}</div>
              <div class="ellipsis muted small">{{ t.artist }}</div>
            </div>
            <DownloadButton :track="t" :size="20" class="desktop-only" />
            <button class="btn btn-outline btn-sm" :disabled="recAddedIds.has(t.id) || inPlaylist(t)" @click="addRec(t)">
              {{ recAddedIds.has(t.id) || inPlaylist(t) ? 'Added' : 'Add' }}
            </button>
          </div>
        </div>
        <div ref="recMore" class="more-rows"><span v-if="recLoading" class="spinner"></span></div>
      </section>
    </div>
  </div>

  <div v-else class="page">
    <div class="empty" style="padding-top: 120px">
      <h3>Couldn't find that playlist</h3>
      <p class="muted">It may have been deleted on another device.</p>
      <button class="btn btn-white" @click="router.push('/')">Home</button>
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
  position: relative;
  width: 232px;
  flex: none;
  border-radius: 4px;
  overflow: hidden;
  box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5);
}
.ph-cover :deep(.cover) {
  border-radius: 4px;
}
.cover-edit {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: rgba(0, 0, 0, 0.7);
  opacity: 0;
  transition: opacity 0.15s;
  font-size: 15px;
}
.ph-cover:hover .cover-edit {
  opacity: 1;
}
.ph-info {
  min-width: 0;
  flex: 1;
}
.ph-kind {
  font-size: 14px;
}
.ph-name {
  font-size: clamp(32px, 6vw, 96px);
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.05;
  margin: 8px 0 12px;
  cursor: default;
  word-break: break-word;
}
.ph-name.long {
  font-size: clamp(32px, 4.5vw, 72px);
}
.ph-name.xlong {
  font-size: clamp(28px, 3vw, 48px);
}
.pl .ph-name,
.ph-cover + .ph-info .ph-name[title] {
  cursor: pointer;
}
.ph-desc {
  color: rgba(255, 255, 255, 0.7);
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
.ph-logo {
  width: 24px;
  height: 24px;
}
.dot {
  margin: 0 2px;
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
.grow {
  flex: 1;
}
.dl-toggle {
  position: relative;
}
.dl-toggle.done {
  color: var(--accent);
}
.dl-num {
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.ring {
  position: absolute;
  inset: 4px;
  transform: rotate(-90deg);
}
.ring-bg {
  fill: none;
  stroke: rgba(255, 255, 255, 0.25);
  stroke-width: 3;
}
.ring-fg {
  fill: none;
  stroke: var(--accent);
  stroke-width: 3;
  stroke-dasharray: 94.25;
  transition: stroke-dashoffset 0.3s;
}
.dl-status {
  color: var(--muted);
  font-size: 14px;
}
.small-empty {
  font-size: 20px;
}
.list-find {
  width: min(320px, 100%);
  margin: -8px 0 12px;
}
.list-find .clear {
  position: absolute;
  right: 4px;
}
.more-rows {
  display: flex;
  justify-content: center;
  padding: 24px;
}
.no-match {
  padding: 24px 0;
}
.spinning :deep(svg) {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.finder {
  margin-top: 32px;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}
.finder-toggle {
  display: flex;
  justify-content: flex-end;
}
.finder-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.finder-field {
  margin-top: 16px;
  width: min(380px, 100%);
}
.finder-field .clear {
  position: absolute;
  right: 4px;
}
.find-group {
  margin-bottom: 16px;
}
.find-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
  margin: 8px 0;
}
.find-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  margin: 0 -8px;
  border-radius: 4px;
}
.find-row:hover {
  background: rgba(255, 255, 255, 0.1);
}
.find-cover {
  width: 40px;
}
.find-text {
  flex: 1;
  min-width: 0;
}
.small {
  font-size: 14px;
  margin-top: 2px;
}
.find-loading {
  display: flex;
  justify-content: center;
  padding: 24px;
}
.recs {
  margin-top: 32px;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}
.rec-sub {
  margin: 4px 0 12px;
}

@media (max-width: 899px) {
  .ph {
    flex-direction: column;
    align-items: center;
    text-align: center;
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
    text-align: left;
  }
  .ph-name,
  .ph-name.long,
  .ph-name.xlong {
    font-size: 24px;
    letter-spacing: -0.01em;
    margin: 0 0 8px;
  }
  .actions {
    gap: 16px;
    padding: 12px 0 16px;
  }
  .actions :deep(.play-btn) {
    order: 9;
  }
  .grow {
    order: 5;
  }
  .dl-status {
    display: none;
  }
}
</style>

<script setup>
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import ToggleSwitch from '../components/ToggleSwitch.vue';
import { yt, getVideoMeta, server, thumbUrl } from '../store/youtube.js';
import { settings } from '../store/settings.js';
import { findByYoutubeId } from '../store/library.js';
import { playList } from '../store/player.js';
import { saveTrackToDevice } from '../store/actions.js';
import { getTrack } from '../store/library.js';
import {
  downloads,
  startDownload,
  cancelDownload,
  retryDownload,
  dismissDownload,
  clearFinished,
  PHASE_LABEL,
} from '../store/downloads.js';
import { formatTime, formatBytes, youtubeId } from '../lib/format.js';

const route = useRoute();
const router = useRouter();

const link = ref(route.query.v ? `https://www.youtube.com/watch?v=${route.query.v}` : String(route.query.url || ''));
const loading = ref(false);
const error = ref('');

const videoId = computed(() => youtubeId(link.value));
const meta = computed(() => (videoId.value ? yt.meta[videoId.value] : null));
const existing = computed(() => (videoId.value ? findByYoutubeId(videoId.value) : null));
const activeJob = computed(() => downloads.jobs.find((j) => j.videoId === videoId.value && !['done', 'error', 'cancelled'].includes(j.phase)));
const qualities = [
  { kbps: 128, label: '128', hint: 'Small' },
  { kbps: 192, label: '192', hint: 'Good' },
  { kbps: 256, label: '256', hint: 'Great' },
  { kbps: 320, label: '320', hint: 'Best' },
];
const estSize = computed(() => (meta.value?.duration ? formatBytes((meta.value.duration * settings.bitrate * 1000) / 8) : ''));

let infoToken = 0;
watch(
  videoId,
  async (id) => {
    error.value = '';
    if (!id) return;
    if (route.query.v !== id) router.replace({ query: { v: id } });
    if (yt.meta[id]?.title) return;
    const token = ++infoToken;
    loading.value = true;
    try {
      await getVideoMeta(id);
    } catch (e) {
      if (token === infoToken) error.value = e.message;
    } finally {
      if (token === infoToken) loading.value = false;
    }
  },
  { immediate: true },
);

async function paste() {
  try {
    const text = await navigator.clipboard.readText();
    if (text) link.value = text.trim();
  } catch {
    error.value = 'Your browser blocked reading the clipboard. Long-press the box and choose Paste.';
  }
}

function download() {
  if (!videoId.value) return;
  startDownload({
    videoId: videoId.value,
    title: meta.value?.title,
    channel: meta.value?.channel,
    bitrate: settings.bitrate,
    toDevice: settings.saveToDevice,
  });
}

function playJob(job) {
  if (getTrack(job.trackId)) playList([job.trackId], 0, { type: 'library', name: 'Your Library' });
}
function saveJob(job) {
  const t = getTrack(job.trackId);
  if (t) saveTrackToDevice(t);
}
function etaText(job) {
  if (job.phase !== 'downloading') return '';
  const parts = [];
  if (job.speed) parts.push(`${formatBytes(job.speed)}/s`);
  if (job.eta != null) parts.push(`${formatTime(job.eta)} left`);
  return parts.join(' · ');
}
</script>

<template>
  <div class="page convert">
    <header class="page-header" style="--tint: #3a2160">
      <h1 class="page-title">Convert & Download</h1>
      <p class="muted lead">Paste a YouTube link, or pick a song from YouTube search, then download it as an MP3.</p>
    </header>

    <div v-if="server.checked && !server.ok" class="notice error top-notice">
      <Icon name="alert" /> The Mantify server is not running. Start it on your computer with <code>npm start</code>.
    </div>
    <div v-else-if="server.checked && !server.ffmpeg" class="notice warn top-notice">
      <Icon name="alert" /> ffmpeg is not installed on the server, so MP3 conversion won't work yet.
    </div>

    <div class="layout">
      <section class="card">
        <label class="lbl" for="yt-link">YouTube link</label>
        <div class="link-row">
          <div class="link-field">
            <Icon name="link" :size="18" />
            <input id="yt-link" v-model="link" class="input" placeholder="https://www.youtube.com/watch?v=…" inputmode="url" autocomplete="off" />
            <button v-if="link" class="icon-btn clear" aria-label="Clear link" @click="link = ''"><Icon name="close" :size="16" /></button>
          </div>
          <button class="btn btn-outline" @click="paste"><Icon name="paste" :size="16" /> Paste</button>
        </div>
        <p v-if="link && !videoId" class="hint error-text">That doesn't look like a YouTube video link.</p>
        <router-link to="/youtube" class="find"><Icon name="search" :size="16" /> Search YouTube instead</router-link>

        <div v-if="videoId" class="preview">
          <div class="pv-thumb">
            <img :src="meta?.thumbnail || thumbUrl(videoId)" alt="" referrerpolicy="no-referrer" />
            <span v-if="meta?.duration" class="dur">{{ formatTime(meta.duration) }}</span>
          </div>
          <div class="pv-info">
            <template v-if="meta">
              <div class="pv-title clamp-2">{{ meta.title }}</div>
              <div class="muted pv-ch">{{ meta.channel }}</div>
            </template>
            <template v-else-if="loading">
              <div class="skeleton" style="height: 16px; width: 90%"></div>
              <div class="skeleton" style="height: 14px; width: 50%; margin-top: 10px"></div>
            </template>
            <div v-else-if="error" class="error-text">{{ error }}</div>
            <router-link :to="`/youtube/watch/${videoId}`" class="pv-link">Preview video</router-link>
          </div>
        </div>

        <div class="opt">
          <div class="opt-head">
            <span class="lbl">MP3 quality</span>
            <span v-if="estSize" class="muted small">about {{ estSize }}</span>
          </div>
          <div class="segmented quality">
            <button v-for="q in qualities" :key="q.kbps" :class="{ on: settings.bitrate === q.kbps }" @click="settings.bitrate = q.kbps">
              {{ q.label }} <small>kbps · {{ q.hint }}</small>
            </button>
          </div>
        </div>

        <div class="opt switch-row">
          <div>
            <div class="lbl">Save to this device</div>
            <div class="muted small">Puts the MP3 in your phone's Downloads folder, and in your Mantify library.</div>
          </div>
          <ToggleSwitch v-model="settings.saveToDevice" label="Save to this device" />
        </div>

        <div v-if="existing" class="notice good">
          <Icon name="check-circle" :size="18" />
          <span>“{{ existing.title }}” is already in your library.</span>
          <button class="btn btn-ghost play-ex" @click="playList([existing.id], 0, { type: 'library', name: 'Your Library' })">Play</button>
        </div>

        <button class="btn btn-primary btn-big dl" :disabled="!videoId || !!activeJob" @click="download">
          <template v-if="activeJob"><span class="spinner dark"></span> Working on it…</template>
          <template v-else><Icon name="download" /> {{ existing ? 'Download again' : 'Download MP3' }}</template>
        </button>
      </section>

      <section class="jobs">
        <div class="section-head">
          <h2 class="section-title">Downloads</h2>
          <button v-if="downloads.jobs.some((j) => ['done', 'error', 'cancelled'].includes(j.phase))" class="section-link" @click="clearFinished">Clear finished</button>
        </div>
        <div v-if="!downloads.jobs.length" class="no-jobs muted">
          <Icon name="download-circle" :size="36" />
          <p>Your downloads will show up here.</p>
        </div>
        <div v-for="job in downloads.jobs" :key="job.id" class="job" :class="job.phase">
          <img :src="job.thumbnail" alt="" class="job-thumb" referrerpolicy="no-referrer" />
          <div class="job-main">
            <div class="job-title ellipsis">{{ job.title }}</div>
            <div class="job-status">
              <span v-if="job.phase === 'done'" class="ok"><Icon name="check-circle" :size="14" /> {{ job.savedToDevice ? 'Saved to device & library' : 'Saved to library' }}</span>
              <span v-else-if="job.phase === 'error'" class="error-text">{{ job.error }}</span>
              <span v-else>{{ PHASE_LABEL[job.phase] }}<template v-if="etaText(job)"> · {{ etaText(job) }}</template></span>
            </div>
            <div v-if="!['done', 'error', 'cancelled'].includes(job.phase)" class="bar">
              <div class="bar-fill" :class="{ indeterminate: job.phase === 'queued' || job.phase === 'preparing' }" :style="{ width: `${Math.round(job.pct * 100)}%` }"></div>
            </div>
          </div>
          <div class="job-actions">
            <template v-if="job.phase === 'done'">
              <button class="icon-btn" title="Play" @click="playJob(job)"><Icon name="play" :size="18" /></button>
              <button class="icon-btn" title="Save to phone again" @click="saveJob(job)"><Icon name="download" :size="18" /></button>
            </template>
            <button v-else-if="job.phase === 'error' || job.phase === 'cancelled'" class="icon-btn" title="Retry" @click="retryDownload(job)"><Icon name="refresh" :size="18" /></button>
            <span v-else class="pct">{{ Math.round(job.pct * 100) }}%</span>
            <button v-if="!['done', 'error', 'cancelled'].includes(job.phase)" class="icon-btn" title="Cancel" @click="cancelDownload(job)"><Icon name="close" :size="18" /></button>
            <button v-else class="icon-btn" title="Remove from list" @click="dismissDownload(job)"><Icon name="close" :size="16" /></button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.lead {
  margin-top: 8px;
  max-width: 560px;
  line-height: 1.5;
}
.top-notice {
  margin: 0 0 16px;
}
.top-notice code {
  background: rgba(255, 255, 255, 0.1);
  padding: 1px 6px;
  border-radius: 4px;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.card {
  background: #121212;
  border-radius: 14px;
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.lbl {
  font-weight: 700;
  font-size: 14px;
}
.small {
  font-size: 13px;
}
.link-row {
  display: flex;
  gap: 8px;
}
.link-field {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
}
.link-field > .icon {
  position: absolute;
  left: 12px;
  color: var(--muted);
}
.link-field .input {
  padding-left: 40px;
  padding-right: 40px;
  height: 46px;
}
.clear {
  position: absolute;
  right: 4px;
}
.link-row .btn {
  height: 46px;
  border-radius: 8px;
}
.hint {
  font-size: 13px;
  margin-top: -6px;
}
.error-text {
  color: #ff8a96;
}
.find {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
  align-self: flex-start;
}
.find:hover {
  color: #fff;
}
.preview {
  display: flex;
  gap: 14px;
  padding: 12px;
  border-radius: 12px;
  background: #1a1a1a;
}
.pv-thumb {
  position: relative;
  width: 168px;
  flex: none;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
  background: #222;
}
.pv-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.dur {
  position: absolute;
  right: 5px;
  bottom: 5px;
  font-size: 11px;
  font-weight: 700;
  background: rgba(0, 0, 0, 0.8);
  padding: 1px 5px;
  border-radius: 4px;
}
.pv-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.pv-title {
  font-weight: 700;
  line-height: 1.3;
}
.pv-ch {
  font-size: 13px;
  margin-top: 4px;
}
.pv-link {
  margin-top: auto;
  padding-top: 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--accent);
}
.opt {
  margin-top: 4px;
}
.opt-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 8px;
}
.quality {
  display: flex;
  width: 100%;
}
.quality button {
  flex: 1;
  height: 48px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1.1;
  font-size: 16px;
}
.quality small {
  font-size: 10.5px;
  font-weight: 600;
  opacity: 0.75;
}
.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.play-ex {
  margin-left: auto;
  height: 30px;
  color: #fff;
}
.dl {
  width: 100%;
  margin-top: 6px;
}
.spinner.dark {
  border-color: rgba(0, 0, 0, 0.25);
  border-top-color: #000;
}

.no-jobs {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 0;
  border: 1px dashed #2a2a2a;
  border-radius: 14px;
}
.job {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border-radius: 12px;
  background: #121212;
  margin-bottom: 8px;
}
.job-thumb {
  width: 64px;
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: 6px;
  flex: none;
  background: #222;
}
.job-main {
  flex: 1;
  min-width: 0;
}
.job-title {
  font-weight: 600;
  font-size: 14px;
}
.job-status {
  font-size: 12.5px;
  color: var(--muted);
  margin-top: 3px;
}
.ok {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--accent);
}
.bar {
  margin-top: 8px;
  height: 5px;
  border-radius: 5px;
  background: #2a2a2a;
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 5px;
  background: var(--accent-grad);
  transition: width 0.3s;
  min-width: 4%;
}
.bar-fill.indeterminate {
  width: 30% !important;
  animation: slide 1.2s ease-in-out infinite;
}
@keyframes slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(340%);
  }
}
.job-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
.pct {
  font-size: 13px;
  font-weight: 700;
  min-width: 40px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 1100px) {
  .layout {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 899px) {
  .card {
    padding: 16px;
  }
  .pv-thumb {
    width: 120px;
  }
  .quality small {
    display: none;
  }
}
</style>

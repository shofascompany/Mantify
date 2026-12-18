<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import YtTopBar from '../components/YtTopBar.vue';
import VideoCard from '../components/VideoCard.vue';
import Icon from '../components/Icon.vue';
import { yt, getVideoMeta, searchYouTube } from '../store/youtube.js';
import { findByYoutubeId } from '../store/library.js';
import { player, pause } from '../store/player.js';
import { toast } from '../store/ui.js';
import { formatViews, youtubeId } from '../lib/format.js';

const props = defineProps({ id: { type: String, required: true } });
const router = useRouter();
const q = ref(yt.query);
const error = ref('');

const meta = computed(() => yt.meta[props.id] || null);
const inLibrary = computed(() => findByYoutubeId(props.id));
const more = computed(() => yt.results.filter((v) => v.id !== props.id));
const embed = computed(() => `https://www.youtube-nocookie.com/embed/${props.id}?autoplay=1&rel=0&playsinline=1&modestbranding=1`);

onMounted(async () => {
  // Don't play two things at once.
  if (player.playing) {
    pause();
    toast('Paused your music while you preview');
  }
  try {
    const m = await getVideoMeta(props.id);
    if (!yt.results.length && m?.title) searchYouTube(m.title);
  } catch (e) {
    error.value = e.message;
  }
});

function select() {
  router.push({ path: '/convert', query: { v: props.id } });
}

function search(text) {
  const value = String(text || '').trim();
  if (!value) return;
  const id = /youtu/i.test(value) ? youtubeId(value) : null;
  if (id) router.push(`/youtube/watch/${id}`);
  else router.push({ path: '/youtube', query: { q: value } });
}
</script>

<template>
  <div class="watch-page">
    <YtTopBar v-model="q" show-select @search="search" @select="select" />

    <div class="watch">
      <div class="primary">
        <div class="frame">
          <iframe
            :src="embed"
            title="YouTube video player"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerpolicy="strict-origin-when-cross-origin"
            allowfullscreen
          ></iframe>
        </div>

        <h1 class="v-title">{{ meta?.title || (error ? 'Video' : 'Loading…') }}</h1>
        <div class="v-sub">
          <span class="channel">{{ meta?.channel }}</span>
          <span v-if="meta?.views != null" class="muted">· {{ formatViews(meta.views) }}</span>
        </div>
        <div v-if="error" class="notice error"><Icon name="alert" /> {{ error }}</div>

        <div class="select-card">
          <div class="sc-text">
            <strong>Want this song?</strong>
            <span class="muted">Select it, then download it as a 320 kbps MP3 to your phone.</span>
            <span v-if="inLibrary" class="have"><Icon name="check-circle" :size="16" /> Already in your library</span>
          </div>
          <button class="btn btn-primary btn-big" @click="select"><Icon name="check" /> Select this song</button>
        </div>
      </div>

      <aside v-if="more.length" class="secondary">
        <h3>More results</h3>
        <VideoCard
          v-for="v in more"
          :key="v.id"
          :video="v"
          row
          @open="router.push(`/youtube/watch/${v.id}`)"
          @select="router.push({ path: '/convert', query: { v: v.id } })"
        />
      </aside>
    </div>
  </div>
</template>

<style scoped>
.watch {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 400px;
  gap: 24px;
  padding: 20px 24px 48px;
  max-width: 1500px;
  margin: 0 auto;
}
.frame {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 14px;
  overflow: hidden;
  background: #111;
}
.frame iframe {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}
.v-title {
  font-size: 21px;
  font-weight: 800;
  margin-top: 14px;
  line-height: 1.3;
}
.v-sub {
  margin-top: 6px;
  font-size: 14px;
}
.channel {
  font-weight: 700;
}
.select-card {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 18px;
  padding: 18px 20px;
  border-radius: 14px;
  background: linear-gradient(135deg, rgba(181, 123, 255, 0.16), rgba(255, 95, 162, 0.1));
  border: 1px solid rgba(181, 123, 255, 0.25);
}
.sc-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}
.sc-text strong {
  font-size: 16px;
}
.have {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--accent);
  font-weight: 600;
}
.secondary h3 {
  font-size: 16px;
  margin-bottom: 8px;
}
.secondary {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.notice {
  margin-top: 12px;
}
@media (max-width: 1200px) {
  .watch {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 899px) {
  .watch {
    padding: 0 0 32px;
    gap: 16px;
  }
  .frame {
    border-radius: 0;
  }
  .v-title,
  .v-sub,
  .notice {
    margin-left: 14px;
    margin-right: 14px;
  }
  .v-title {
    font-size: 18px;
  }
  .select-card {
    margin: 16px 12px 0;
    flex-direction: column;
    align-items: stretch;
    text-align: center;
  }
  .have {
    justify-content: center;
  }
  .secondary {
    padding: 0 8px;
  }
  .secondary h3 {
    padding: 0 6px;
  }
}
</style>

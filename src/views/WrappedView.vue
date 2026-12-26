<script setup>
// Mantify Wrapped: your year in music as full-screen stories (tap right for the next one, left
// for the one before, hold to pause), then a summary card. It comes out at the end of November each
// year and stays through December; past years can be opened then too. Built from your listening (see stats.js).
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import CoverArt from '../components/CoverArt.vue';
import UserAvatar from '../components/UserAvatar.vue';
import { account, isLoggedIn } from '../store/account.js';
import { library, getTrack, createPlaylist, findPlaylistByOrigin } from '../store/library.js';
import { statsFor, yearsWithListening, buildWrapped, wrappedOpen, wrappedOpensOn, WRAPPED_MIN_MINUTES, flush } from '../store/stats.js';
import { wantGenre } from '../store/genres.js';
import { playTracks, player, play, pause, prepareStreams } from '../store/player.js';
import { createSoundtrack } from '../lib/soundtrack.js';
import { getArtistPage } from '../store/catalog.js';
import { canReachServer } from '../store/net.js';
import { toast, toastError } from '../store/ui.js';

const props = defineProps({ year: { type: String, default: '' } });
const router = useRouter();
const now = new Date();
const thisYear = now.getFullYear();

const phase = ref('loading'); // loading | signin | soon | empty | story
const years = ref([]);
const year = ref(thisYear);
const data = ref(null);
const previous = ref(null);
const artistPic = ref(null);

const wrapped = computed(() => (data.value ? buildWrapped(data.value, previous.value) : null));
const firstName = computed(() => String(account.user?.name || '').split(' ')[0] || 'there');
const opensOn = computed(() => wrappedOpensOn(thisYear));
const daysToGo = computed(() => Math.max(1, Math.ceil((opensOn.value - now) / 86400000)));
const opensLabel = computed(() => opensOn.value.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }));
const soFarMinutes = ref(0);

async function open() {
  phase.value = 'loading';
  stopTimer();
  if (!isLoggedIn.value) {
    phase.value = 'signin';
    return;
  }
  await flush();
  years.value = await yearsWithListening();
  const asked = Number(props.year);
  if (asked >= 2000 && asked <= thisYear) year.value = asked;
  else year.value = thisYear;

  if (!wrappedOpen(year.value)) {
    year.value = thisYear; // out of season: only the next one is announced
    soFarMinutes.value = Math.round((await statsFor(thisYear)).ms / 60000);
    phase.value = 'soon';
    return;
  }
  const d = await statsFor(year.value);
  const before = await statsFor(year.value - 1).catch(() => null);
  previous.value = before && before.ms > 0 ? before : null;
  data.value = d;
  if (Math.round(d.ms / 60000) < WRAPPED_MIN_MINUTES) {
    phase.value = 'empty';
    return;
  }
  // Genres of the songs you played most (looked up once, newest first: the top songs go first).
  const top = buildWrapped(d).allSongs.slice(0, 40);
  for (const s of [...top].reverse()) if (!s.g) wantGenre({ title: s.t, artist: s.a, kind: s.k, source: s.src });
  findArtistPic();
  index.value = 0;
  progress.value = 0;
  phase.value = 'story';
  startMusic();
  startTimer();
}
onMounted(open);
watch(() => [props.year, isLoggedIn.value], open);

// ---------- pictures ----------
function trackFor(s) {
  return getTrack(s.id) || { id: s.id, title: s.t, artist: s.a, source: s.src, mediaId: s.mid, artUrl: s.art, youtubeId: s.yt, kind: s.k };
}
async function findArtistPic() {
  artistPic.value = null;
  const a = wrapped.value?.topArtists[0];
  if (!a) return;
  const followed = library.artists.find((x) => (a.id && x.id === a.id) || x.name.toLowerCase() === a.name.toLowerCase());
  if (followed?.picture) return (artistPic.value = followed.picture);
  if (a.id && canReachServer.value) {
    try {
      const page = await getArtistPage(a.id);
      if (page?.picture) return (artistPic.value = page.picture);
    } catch {}
  }
}
const topArtistSong = computed(() => {
  const a = wrapped.value?.topArtists[0];
  return a ? wrapped.value.allSongs.find((s) => s.a.toLowerCase().includes(a.name.toLowerCase())) : null;
});

// ---------- the quiz: which song did you play most? ----------
const answer = ref(null);
const quiz = computed(() => {
  const [best, ...others] = wrapped.value?.topSongs || [];
  if (!best || others.length < 2 || others[0].n >= best.n) return null; // needs one clear winner
  const list = [best, ...others.slice(0, 2)];
  const turn = best.t.length % 3; // the right answer isn't always in the same place
  return [...list.slice(turn), ...list.slice(0, turn)];
});
function guess(s) {
  if (answer.value) return;
  answer.value = s.id;
  progress.value = Math.min(progress.value, 0.6); // time to see the answer
}

// ---------- the slides ----------
const slides = computed(() => {
  const w = wrapped.value;
  if (!w) return [];
  const list = ['intro', 'minutes', 'plays', 'months'];
  if (w.bigDay) list.push('bigday');
  if (w.streak.days) list.push('streak');
  list.push('week', 'clock');
  if (w.genres.length) list.push('genres');
  if (w.newArtists > 0) list.push('discover');
  if (w.first) list.push('first');
  if (quiz.value) list.push('quiz');
  if (w.topSongs.length) list.push('song', 'songs');
  if (w.topArtists.length) list.push('artist', 'artists');
  list.push('personality', 'summary');
  return list;
});
const index = ref(0);
const progress = ref(0);
const paused = ref(false);
const current = computed(() => slides.value[index.value]);
const SLIDE_MS = 7000;

let raf = 0;
let waited = 0;
let lastT = 0;
function tick(t) {
  if (!lastT) lastT = t;
  const dt = t - lastT;
  lastT = t;
  // The intro waits a moment for the first song, so the music is there from the start.
  if (current.value === 'intro' && !musicReady.value) waited += dt;
  const hold = current.value === 'intro' && !musicReady.value && waited < 8000;
  if (!paused.value && !document.hidden && !hold && current.value !== 'summary') {
    progress.value += dt / (current.value === 'quiz' ? 11000 : SLIDE_MS);
    if (progress.value >= 1) go(1);
  }
  raf = requestAnimationFrame(tick);
}
function startTimer() {
  stopTimer();
  lastT = 0;
  raf = requestAnimationFrame(tick);
}
function stopTimer() {
  cancelAnimationFrame(raf);
  raf = 0;
}
function go(step) {
  const n = index.value + step;
  if (n < 0) {
    progress.value = 0;
    return;
  }
  if (n >= slides.value.length) {
    progress.value = 1;
    return;
  }
  index.value = n;
  progress.value = 0;
}
function restart() {
  index.value = 0;
  progress.value = 0;
  paused.value = false;
  answer.value = null;
}

// Tap left / right, hold to pause.
let downAt = 0;
let holdTimer = null;
function pointerDown(e) {
  if (e.target.closest('button, a')) return;
  downAt = Date.now();
  holdTimer = setTimeout(() => (paused.value = true), 220);
}
function pointerUp(e) {
  clearTimeout(holdTimer);
  if (!downAt) return;
  const held = Date.now() - downAt > 220;
  downAt = 0;
  if (held) {
    paused.value = false;
    return;
  }
  if (e.target.closest('button, a')) return;
  playHeard(); // if the browser wanted a tap before any sound, this was it
  const left = e.clientX < window.innerWidth * 0.3;
  go(left ? -1 : 1);
}
function onKey(e) {
  if (phase.value !== 'story') return;
  if (e.key === 'ArrowRight' || e.key === ' ') {
    e.preventDefault();
    go(1);
  } else if (e.key === 'ArrowLeft') go(-1);
  else if (e.key === 'Escape') close();
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  stopTimer();
});

function close() {
  if (window.history.state?.back) router.back();
  else router.push('/');
}

// ---------- the music: your own top songs play behind the stories ----------
const muted = ref(false);
const hidden = ref(document.hidden);
let resumeAfter = false; // something was playing when Wrapped opened: it goes on afterwards
const canSound = (s) => Boolean(s && (s.yt || (s.src === 'phone' && s.mid) || getTrack(s.id)?.downloaded));
const sounding = computed(() => (wrapped.value?.allSongs || []).slice(0, 15).filter(canSound));
/** The song behind a slide: your top song, first song and top artist play on their own slides; the other
 *  slides share the rest of your top songs, two slides each. (The quiz doesn't give its answer away.) */
function songFor(slide) {
  const top = sounding.value;
  const own = (s) => (canSound(s) ? s : null);
  if (slide === 'song' || slide === 'songs') return own(wrapped.value.topSongs[0]) || top[0] || null;
  if (slide === 'artist' || slide === 'artists') return own(topArtistSong.value) || top[0] || null;
  if (slide === 'first' && own(wrapped.value.first)) return wrapped.value.first;
  const others = top.slice(1);
  return others.length ? others[Math.floor(slides.value.indexOf(slide) / 2) % others.length] : top[0] || null;
}
const music = shallowRef(null);
const musicReady = computed(() => !music.value || music.value.state.ready);
const soundOn = computed(() => phase.value === 'story' && !paused.value && !muted.value && !hidden.value && !player.playing);
const heard = computed(() => (phase.value === 'story' && wrapped.value ? songFor(current.value)?.id || null : null));
function startMusic() {
  if (player.playing) {
    resumeAfter = true;
    pause();
  }
  music.value?.close();
  waited = 0;
  const songs = [...slides.value.map(songFor), ...sounding.value].filter(Boolean);
  const list = [...new Map(songs.map((s) => [s.id, trackFor(s)])).values()];
  prepareStreams(list.slice(0, 8));
  music.value = createSoundtrack(list);
  playHeard();
}
const playHeard = () => music.value?.set(heard.value, soundOn.value);
watch([heard, soundOn], playHeard);
const onHide = () => (hidden.value = document.hidden);
document.addEventListener('visibilitychange', onHide);
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onHide);
  music.value?.close();
  music.value = null;
  if (resumeAfter && !player.playing) play();
});

// ---------- words ----------
const fmt = (n) => Number(n || 0).toLocaleString();
const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Bar heights in percent, the tallest 100. */
const bars = (list) => {
  const max = Math.max(...list, 1);
  return list.map((v) => (v ? Math.max(4, Math.round((v / max) * 100)) : 2));
};
const songsADay = computed(() => Math.max(1, Math.round(wrapped.value.plays / Math.max(1, wrapped.value.activeDays))));
const growth = computed(() => {
  const w = wrapped.value;
  return w.minutesBefore >= WRAPPED_MIN_MINUTES ? Math.round((w.minutes / w.minutesBefore - 1) * 100) : null;
});
const dayLabel = (d) => d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
const timesLabel = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${fmt(n)} times`);

// ---------- your top songs ----------
function playable(s) {
  const known = getTrack(s.id);
  if (known) return known;
  if (s.yt) return { id: s.yt, kind: s.k === 'video' ? 'video' : 'song', title: s.t, artist: s.a, cover: s.art, duration: s.d };
  return null;
}
const topItems = computed(() => (wrapped.value?.allSongs || []).slice(0, 50).map(playable).filter(Boolean));
const savedList = computed(() => findPlaylistByOrigin(`wrapped-${year.value}`));

function playTop(startAt = 0) {
  if (!topItems.value.length) return;
  paused.value = true;
  resumeAfter = false;
  playTracks(topItems.value, startAt, { type: 'wrapped', name: `Your Top Songs ${year.value}` });
}
async function saveTop() {
  if (savedList.value) return router.push(`/playlist/${savedList.value.id}`);
  try {
    const pl = await createPlaylist(`Your Top Songs ${year.value}`, topItems.value, {
      owner: 'Mantify Wrapped',
      origin: { type: 'wrapped', id: `wrapped-${year.value}` },
      description: `The songs you played most in ${year.value}.`,
    });
    toast(`Saved “${pl.name}” to Your Library`);
  } catch (e) {
    toastError(e.message || "Couldn't save the playlist. Try again.");
  }
}
const canShare = typeof navigator.share === 'function';
function share() {
  const w = wrapped.value;
  if (!w) return;
  const parts = [`My ${w.year} on Mantify: ${fmt(w.minutes)} minutes of music.`];
  if (w.topArtists[0]) parts.push(`Top artist: ${w.topArtists[0].name}.`);
  if (w.topSongs[0]) parts.push(`Top song: ${w.topSongs[0].t} by ${w.topSongs[0].a}.`);
  if (w.genres[0]) parts.push(`Top genre: ${w.genres[0].name}.`);
  navigator.share({ title: `My Mantify Wrapped ${w.year}`, text: parts.join(' ') }).catch(() => {});
}
function pickYear(y) {
  router.replace(`/wrapped/${y}`);
}
const otherYears = computed(() => years.value.filter((y) => y !== year.value && wrappedOpen(y)));
</script>

<template>
  <!-- Shown over the whole app (above the player and the tabs; menus and messages still show on top). -->
  <Teleport to=".app">
  <div class="wrapped" :class="[`s-${current || phase}`]">
    <!-- the story -->
    <template v-if="phase === 'story' && wrapped">
      <div class="bars" :style="{ '--n': slides.length }">
        <span v-for="(s, i) in slides" :key="s" class="bar"><i :style="{ transform: `scaleX(${i < index ? 1 : i === index ? Math.min(1, progress) : 0})` }"></i></span>
      </div>
      <header class="w-head">
        <span class="w-brand"><img src="/icon.svg" alt="" /> Wrapped {{ year }}</span>
        <button v-if="sounding.length" class="w-btn" :aria-label="muted ? 'Turn the music on' : 'Turn the music off'" @click="muted = !muted"><Icon :name="muted ? 'volume-mute' : 'volume'" :size="18" /></button>
        <button class="w-btn" :aria-label="paused ? 'Resume' : 'Pause'" @click="paused = !paused"><Icon :name="paused ? 'play' : 'pause'" :size="18" /></button>
        <button class="w-btn" aria-label="Close" @click="close"><Icon name="close" :size="20" /></button>
      </header>

      <div class="stage" @pointerdown="pointerDown" @pointerup="pointerUp" @pointercancel="pointerUp" @contextmenu.prevent>
        <div class="shapes" aria-hidden="true"><i class="sh a"></i><i class="sh b"></i><i class="sh c"></i></div>

        <Transition name="slide" mode="out-in">
          <section :key="current" class="slide" aria-live="polite">
            <!-- intro -->
            <template v-if="current === 'intro'">
              <div class="center">
                <UserAvatar :size="96" class="a1 intro-avatar" />
                <p class="kicker a2">Hey {{ firstName }},</p>
                <h1 class="huge a3">Your {{ year }}<br />Wrapped<br />is here.</h1>
                <p class="lead a4">Let's look back at the music that made your year.</p>
                <p class="hint a5">{{ musicReady ? 'Tap to continue' : 'Getting your songs ready…' }}</p>
              </div>
            </template>

            <!-- minutes -->
            <template v-else-if="current === 'minutes'">
              <div class="center">
                <p class="kicker a1">This year you listened for</p>
                <h1 class="mega a2">{{ fmt(wrapped.minutes) }}</h1>
                <p class="unit a3">minutes</p>
                <p v-if="wrapped.minutes >= 1440" class="lead a4">That's {{ fmt(Math.round((wrapped.minutes / 1440) * 10) / 10) }} whole days of music.</p>
                <p v-else class="lead a4">Across {{ wrapped.activeDays }} {{ wrapped.activeDays === 1 ? 'day' : 'days' }} of the year.</p>
                <p v-if="growth > 0" class="note a5">That's {{ fmt(growth) }}% more than the year before.</p>
              </div>
            </template>

            <!-- plays -->
            <template v-else-if="current === 'plays'">
              <div class="center">
                <p class="kicker a1">You pressed play</p>
                <h1 class="mega a2">{{ fmt(wrapped.plays) }}</h1>
                <p class="unit a3">{{ wrapped.plays === 1 ? 'time' : 'times' }}</p>
                <p class="lead a4">On {{ fmt(wrapped.songCount) }} different {{ wrapped.songCount === 1 ? 'song' : 'songs' }}.</p>
                <p class="note a5">About {{ fmt(songsADay) }} {{ songsADay === 1 ? 'song' : 'songs' }} on every day you listened.</p>
              </div>
            </template>

            <!-- the year, month by month -->
            <template v-else-if="current === 'months'">
              <div class="top">
                <p class="kicker a1">Your year, month by month</p>
                <div class="chart a2" role="img" :aria-label="`Most music in ${MONTHS[wrapped.bigMonth]}`">
                  <span v-for="(h, i) in bars(wrapped.months)" :key="i" :class="{ best: i === wrapped.bigMonth }"><i :style="{ height: `${h}%`, animationDelay: `${0.2 + i * 0.05}s` }"></i><small>{{ MONTHS[i][0] }}</small></span>
                </div>
                <h1 class="title a3">{{ MONTHS[wrapped.bigMonth] }} was your loudest month.</h1>
              </div>
            </template>

            <!-- the biggest day -->
            <template v-else-if="current === 'bigday'">
              <div class="center">
                <p class="kicker a1">One day stood out</p>
                <h1 class="huge a2">{{ dayLabel(wrapped.bigDay.date) }}</h1>
                <p class="lead a3">You listened for {{ fmt(wrapped.bigDay.minutes) }} minutes that {{ WEEKDAYS[wrapped.bigDay.date.getDay()] }}.</p>
                <p class="note a5">Hope it was a good one.</p>
              </div>
            </template>

            <!-- days in a row -->
            <template v-else-if="current === 'streak'">
              <div class="center">
                <p class="kicker a1">Your longest streak</p>
                <h1 class="mega a2">{{ fmt(wrapped.streak.days) }}</h1>
                <p class="unit a3">{{ wrapped.streak.days === 1 ? 'day' : 'days in a row' }}</p>
                <p v-if="wrapped.streak.days > 1" class="lead a4">Music every single day, {{ dayLabel(wrapped.streak.from) }} to {{ dayLabel(wrapped.streak.to) }}.</p>
                <p class="note a5">{{ fmt(wrapped.activeDays) }} {{ wrapped.activeDays === 1 ? 'day' : 'days' }} with music in all.</p>
              </div>
            </template>

            <!-- days of the week -->
            <template v-else-if="current === 'week'">
              <div class="top">
                <p class="kicker a1">Your week in music</p>
                <div class="chart wide a2" role="img" :aria-label="`Most music on ${WEEKDAYS[wrapped.bigWeekday]}s`">
                  <span v-for="(h, i) in bars(wrapped.week)" :key="i" :class="{ best: i === wrapped.bigWeekday }"><i :style="{ height: `${h}%`, animationDelay: `${0.2 + i * 0.07}s` }"></i><small>{{ WEEKDAYS[i].slice(0, 3) }}</small></span>
                </div>
                <h1 class="title a3">{{ WEEKDAYS[wrapped.bigWeekday] }}s are your music day.</h1>
              </div>
            </template>

            <!-- the clock -->
            <template v-else-if="current === 'clock'">
              <div class="center">
                <p class="kicker a1">Your music hour</p>
                <svg class="clock a2" viewBox="-60 -60 120 120" role="img" :aria-label="`Most music at ${hourLabel(wrapped.peakHour)}`">
                  <line v-for="(h, i) in bars(wrapped.hours)" :key="i" x1="0" y1="-26" x2="0" :y2="-26 - h * 0.3" :transform="`rotate(${i * 15})`" :class="{ best: i === wrapped.peakHour }" />
                  <text y="7" text-anchor="middle">{{ hourLabel(wrapped.peakHour) }}</text>
                </svg>
                <p class="lead a4">That's when you listened the most.</p>
              </div>
            </template>

            <!-- genres -->
            <template v-else-if="current === 'genres'">
              <div class="top">
                <p class="kicker a1">Your top genres</p>
                <ol class="rank big-rank">
                  <li v-for="(g, i) in wrapped.genres" :key="g.name" class="a2" :style="{ animationDelay: `${0.15 + i * 0.12}s` }">
                    <span class="r-n">{{ i + 1 }}</span>
                    <span class="r-name">{{ g.name }}</span>
                    <span class="r-val">{{ g.share }}%</span>
                  </li>
                </ol>
                <p class="note a5">You explored {{ wrapped.genreCount }} {{ wrapped.genreCount === 1 ? 'genre' : 'genres' }} this year.</p>
              </div>
            </template>

            <!-- discoveries -->
            <template v-else-if="current === 'discover'">
              <div class="center">
                <p class="kicker a1">You found</p>
                <h1 class="mega a2">{{ fmt(wrapped.newArtists) }}</h1>
                <p class="unit a3">new {{ wrapped.newArtists === 1 ? 'artist' : 'artists' }}</p>
                <p v-if="wrapped.newArtistsTop.length" class="lead a4">Including {{ wrapped.newArtistsTop.map((a) => a.name).join(', ') }}.</p>
                <p class="note a5">{{ fmt(wrapped.artistCount) }} artists and {{ fmt(wrapped.songCount) }} songs in all.</p>
              </div>
            </template>

            <!-- where it started -->
            <template v-else-if="current === 'first'">
              <div class="center">
                <p class="kicker a1">It started with this one</p>
                <div class="hero-cover a2"><CoverArt :track="trackFor(wrapped.first)" big /></div>
                <h1 class="title a3">{{ wrapped.first.t }}</h1>
                <p class="lead a4">{{ wrapped.first.a }}</p>
                <p class="note a5">Your first song counted this year, on {{ dayLabel(new Date(wrapped.first.first)) }}.</p>
              </div>
            </template>

            <!-- quiz -->
            <template v-else-if="current === 'quiz'">
              <div class="top">
                <p class="kicker a1">Quick question</p>
                <h1 class="title a2">Which song did you play the most?</h1>
                <button
                  v-for="s in quiz"
                  :key="s.id"
                  class="choice a3"
                  :class="{ right: answer && s.id === wrapped.topSongs[0].id, wrong: answer === s.id && s.id !== wrapped.topSongs[0].id }"
                  :disabled="Boolean(answer)"
                  @click="guess(s)"
                >
                  <CoverArt :track="trackFor(s)" class="r-art" />
                  <span class="r-text"><strong>{{ s.t }}</strong><small>{{ s.a }}</small></span>
                </button>
                <p v-if="answer" class="lead" role="status">{{ answer === wrapped.topSongs[0].id ? 'You know yourself well.' : 'Surprised? So were we.' }}</p>
              </div>
            </template>

            <!-- top song -->
            <template v-else-if="current === 'song'">
              <div class="center">
                <p class="kicker a1">Your top song of {{ year }}</p>
                <div class="hero-cover a2"><CoverArt :track="trackFor(wrapped.topSongs[0])" big /></div>
                <h1 class="title a3">{{ wrapped.topSongs[0].t }}</h1>
                <p class="lead a4">{{ wrapped.topSongs[0].a }}</p>
                <p class="note a5">You played it {{ timesLabel(wrapped.topSongs[0].n) }}.</p>
                <button v-if="playable(wrapped.topSongs[0])" class="pill a5" @click="playTop(0)"><Icon name="play" :size="16" /> Play it</button>
              </div>
            </template>

            <!-- top songs -->
            <template v-else-if="current === 'songs'">
              <div class="top">
                <p class="kicker a1">Your top songs</p>
                <ol class="rank">
                  <li v-for="(s, i) in wrapped.topSongs" :key="s.id" class="a2" :style="{ animationDelay: `${0.15 + i * 0.12}s` }">
                    <span class="r-n">{{ i + 1 }}</span>
                    <CoverArt :track="trackFor(s)" class="r-art" />
                    <span class="r-text"><strong>{{ s.t }}</strong><small>{{ s.a }}</small></span>
                  </li>
                </ol>
              </div>
            </template>

            <!-- top artist -->
            <template v-else-if="current === 'artist'">
              <div class="center">
                <p class="kicker a1">Your top artist</p>
                <div class="hero-cover round a2">
                  <img v-if="artistPic" :src="artistPic" alt="" referrerpolicy="no-referrer" />
                  <CoverArt v-else-if="topArtistSong" :track="trackFor(topArtistSong)" big />
                  <span v-else class="initial">{{ wrapped.topArtists[0].name.charAt(0) }}</span>
                </div>
                <h1 class="title a3">{{ wrapped.topArtists[0].name }}</h1>
                <p class="lead a4">{{ fmt(Math.round(wrapped.topArtists[0].ms / 60000)) }} minutes together</p>
                <p class="note a5">{{ fmt(wrapped.topArtists[0].n) }} plays this year.</p>
              </div>
            </template>

            <!-- top artists -->
            <template v-else-if="current === 'artists'">
              <div class="top">
                <p class="kicker a1">Your top artists</p>
                <ol class="rank big-rank">
                  <li v-for="(a, i) in wrapped.topArtists" :key="a.name" class="a2" :style="{ animationDelay: `${0.15 + i * 0.12}s` }">
                    <span class="r-n">{{ i + 1 }}</span>
                    <span class="r-name">{{ a.name }}</span>
                    <span class="r-val">{{ fmt(Math.round(a.ms / 60000)) }} min</span>
                  </li>
                </ol>
              </div>
            </template>

            <!-- personality -->
            <template v-else-if="current === 'personality'">
              <div class="center">
                <p class="kicker a1">Your listening personality</p>
                <h1 class="huge a2">{{ wrapped.personality.name }}</h1>
                <p class="lead a3">{{ wrapped.personality.line }}</p>
                <div class="facts a4">
                  <span><small>Peak hour</small><strong>{{ hourLabel(wrapped.peakHour) }}</strong></span>
                  <span><small>Busiest month</small><strong>{{ MONTHS[wrapped.bigMonth] }}</strong></span>
                  <span><small>Plays</small><strong>{{ fmt(wrapped.plays) }}</strong></span>
                </div>
              </div>
            </template>

            <!-- summary -->
            <template v-else-if="current === 'summary'">
              <div class="summary">
                <div class="card">
                  <div class="card-top">
                    <div class="card-art">
                      <img v-if="artistPic" :src="artistPic" alt="" referrerpolicy="no-referrer" />
                      <CoverArt v-else-if="wrapped.topSongs[0]" :track="trackFor(wrapped.topSongs[0])" big />
                    </div>
                  </div>
                  <div class="cols">
                    <div>
                      <h3>Top Artists</h3>
                      <ol>
                        <li v-for="(a, i) in wrapped.topArtists" :key="a.name"><b>{{ i + 1 }}</b> {{ a.name }}</li>
                      </ol>
                    </div>
                    <div>
                      <h3>Top Songs</h3>
                      <ol>
                        <li v-for="(s, i) in wrapped.topSongs" :key="s.id"><b>{{ i + 1 }}</b> {{ s.t }}</li>
                      </ol>
                    </div>
                  </div>
                  <div class="cols stats">
                    <div>
                      <h3>Minutes Listened</h3>
                      <strong>{{ fmt(wrapped.minutes) }}</strong>
                    </div>
                    <div>
                      <h3>Top Genre</h3>
                      <strong>{{ wrapped.genres[0]?.name || '—' }}</strong>
                    </div>
                  </div>
                  <p class="card-foot"><img src="/icon.svg" alt="" /> MANTIFY WRAPPED {{ year }}</p>
                </div>

                <div class="actions">
                  <button v-if="topItems.length" class="pill white" @click="saveTop">
                    <Icon :name="savedList ? 'check' : 'plus'" :size="16" /> {{ savedList ? 'Open Your Top Songs' : 'Save Your Top Songs' }}
                  </button>
                  <button v-if="topItems.length" class="pill" @click="playTop(0)"><Icon :name="player.playing ? 'now-playing' : 'play'" :size="16" /> Play your top songs</button>
                  <button v-if="canShare" class="pill" @click="share"><Icon name="share" :size="16" /> Share</button>
                  <button class="pill" @click="restart"><Icon name="repeat" :size="16" /> Watch again</button>
                </div>
                <div v-if="otherYears.length" class="years">
                  <span>Your other years:</span>
                  <button v-for="y in otherYears" :key="y" class="chip-y" @click="pickYear(y)">{{ y }}</button>
                </div>
              </div>
            </template>
          </section>
        </Transition>

        <button v-if="index > 0" class="nav prev desktop-only" aria-label="Previous" @click="go(-1)"><Icon name="chevron-left" :size="26" /></button>
        <button v-if="index < slides.length - 1" class="nav next desktop-only" aria-label="Next" @click="go(1)"><Icon name="chevron-right" :size="26" /></button>
      </div>
    </template>

    <!-- not a story (yet) -->
    <div v-else class="state">
      <button class="w-btn state-close" aria-label="Close" @click="close"><Icon name="close" :size="20" /></button>
      <div class="shapes" aria-hidden="true"><i class="sh a"></i><i class="sh b"></i><i class="sh c"></i></div>
      <div class="state-body">
        <img src="/icon.svg" alt="" class="state-logo" />
        <template v-if="phase === 'loading'">
          <span class="spinner"></span>
        </template>
        <template v-else-if="phase === 'signin'">
          <h1>Your Wrapped is waiting</h1>
          <p>Log in to get your Mantify Wrapped: your top songs, artists and genres of the year, from every device you use. What you play before logging in still counts.</p>
          <RouterLink class="pill white" :to="{ path: '/account', query: { next: '/wrapped' } }">Log in</RouterLink>
        </template>
        <template v-else-if="phase === 'soon'">
          <p class="kicker">Mantify Wrapped {{ year }}</p>
          <h1>Coming {{ opensLabel }}</h1>
          <p>{{ daysToGo }} {{ daysToGo === 1 ? 'day' : 'days' }} to go. Keep listening: everything you play counts toward your Wrapped.</p>
          <p v-if="soFarMinutes" class="so-far"><strong>{{ fmt(soFarMinutes) }}</strong> minutes so far this year</p>
          <div v-if="otherYears.length" class="years">
            <span>Look back at:</span>
            <button v-for="y in otherYears" :key="y" class="chip-y" @click="pickYear(y)">Wrapped {{ y }}</button>
          </div>
        </template>
        <template v-else-if="phase === 'empty'">
          <p class="kicker">Mantify Wrapped {{ year }}</p>
          <h1>Not enough listening yet</h1>
          <p>Your Wrapped needs at least {{ WRAPPED_MIN_MINUTES }} minutes of music from {{ year }}. Play some songs and come back: it updates as you listen.</p>
          <RouterLink class="pill white" to="/">Find something to play</RouterLink>
          <div v-if="otherYears.length" class="years">
            <span>Look back at:</span>
            <button v-for="y in otherYears" :key="y" class="chip-y" @click="pickYear(y)">Wrapped {{ y }}</button>
          </div>
        </template>
      </div>
    </div>
  </div>
  </Teleport>
</template>

<style scoped>
.wrapped {
  --bg1: #1e3264;
  --bg2: #2d46b9;
  --fg: #fff;
  --s1: #1ed760;
  --s2: #f573a0;
  --s3: #ffc864;
  position: fixed;
  inset: 0;
  z-index: 85;
  color: var(--fg);
  background: linear-gradient(160deg, var(--bg1), var(--bg2));
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  transition: background 0.6s ease, color 0.4s;
}
/* one look per slide */
.s-minutes { --bg1: #ff4632; --bg2: #c1121f; --s1: #ffc864; --s2: #1e3264; --s3: #f573a0; }
.s-genres { --bg1: #509bf5; --bg2: #1e3264; --s1: #c4f031; --s2: #ff4632; --s3: #fff; }
.s-discover { --bg1: #af2896; --bg2: #5b1a6e; --s1: #ffc864; --s2: #1ed760; --s3: #509bf5; }
.s-song { --bg1: #1ed760; --bg2: #0f8a3c; --fg: #000; --s1: #fff; --s2: #1e3264; --s3: #c4f031; }
.s-songs { --bg1: #f59b23; --bg2: #c2410c; --s1: #ffe066; --s2: #af2896; --s3: #fff; }
.s-artist { --bg1: #8d67ab; --bg2: #3a1f5d; --s1: #f573a0; --s2: #c4f031; --s3: #ffc864; }
.s-artists { --bg1: #e8115b; --bg2: #7a0a33; --s1: #ffc864; --s2: #509bf5; --s3: #1ed760; }
.s-personality { --bg1: #4b917d; --bg2: #133a32; --s1: #c4f031; --s2: #f59b23; --s3: #fff; }
.s-plays { --bg1: #0d72ea; --bg2: #0a2a6b; --s1: #1ed760; --s2: #ff4632; --s3: #ffc864; }
.s-months { --bg1: #c4f031; --bg2: #6fae12; --fg: #000; --s1: #fff; --s2: #1e3264; --s3: #ff4632; }
.s-bigday { --bg1: #ff6437; --bg2: #8f1d4b; --s1: #ffe066; --s2: #509bf5; --s3: #fff; }
.s-streak { --bg1: #f573a0; --bg2: #9b1d5a; --s1: #ffc864; --s2: #1e3264; --s3: #c4f031; }
.s-week { --bg1: #477d95; --bg2: #14303d; --s1: #1ed760; --s2: #ffc864; --s3: #f573a0; }
.s-clock { --bg1: #2a1a5e; --bg2: #0b0b2b; --s1: #509bf5; --s2: #af2896; --s3: #ffc864; }
.s-first { --bg1: #ffc864; --bg2: #e07a1f; --fg: #000; --s1: #fff; --s2: #e8115b; --s3: #1e3264; }
.s-quiz { --bg1: #7358ff; --bg2: #2c1a8c; --s1: #1ed760; --s2: #ff4632; --s3: #ffc864; }
.s-summary { --bg1: #121212; --bg2: #2a2a2a; --s1: #1ed760; --s2: #af2896; --s3: #509bf5; }

/* progress bars */
.bars {
  position: absolute;
  top: calc(10px + var(--safe-t));
  left: 12px;
  right: 12px;
  display: flex;
  gap: 4px;
  z-index: 3;
}
.bar {
  flex: 1;
  height: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--fg) 30%, transparent);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--fg);
  transform-origin: left;
}
.w-head {
  position: absolute;
  top: calc(22px + var(--safe-t));
  left: 12px;
  right: 8px;
  display: flex;
  align-items: center;
  gap: 4px;
  z-index: 3;
}
.w-brand {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 800;
  font-size: 14px;
  letter-spacing: 0.02em;
}
.w-brand img {
  width: 22px;
  height: 22px;
}
.w-btn {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--fg);
  background: color-mix(in srgb, var(--fg) 12%, transparent);
}

.stage {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: stretch;
  justify-content: center;
}
.slide {
  position: relative;
  z-index: 2;
  width: min(520px, 100%);
  height: 100%;
  padding: calc(84px + var(--safe-t)) 28px calc(40px + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.center {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}
.top {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.kicker {
  font-size: 18px;
  font-weight: 700;
  opacity: 0.92;
}
.huge {
  font-size: clamp(40px, 11vw, 64px);
  font-weight: 900;
  line-height: 0.98;
  letter-spacing: -0.04em;
}
.mega {
  font-size: clamp(72px, 24vw, 140px);
  font-weight: 900;
  line-height: 0.9;
  letter-spacing: -0.05em;
}
.unit {
  font-size: 28px;
  font-weight: 800;
  margin-top: -4px;
}
.title {
  font-size: clamp(28px, 8vw, 44px);
  font-weight: 900;
  line-height: 1.05;
  letter-spacing: -0.03em;
  margin-top: 8px;
}
.lead {
  font-size: 18px;
  font-weight: 600;
  line-height: 1.4;
  max-width: 26em;
}
.note {
  font-size: 15px;
  line-height: 1.45;
  opacity: 0.88;
}
.hint {
  margin-top: 28px;
  font-size: 13px;
  opacity: 0.7;
  animation: pulse 1.6s ease-in-out infinite;
}
.intro-avatar {
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--fg) 30%, transparent);
  border-radius: 50%;
  margin-bottom: 10px;
}
.hero-cover {
  width: min(62vw, 280px);
  aspect-ratio: 1;
  border-radius: 6px;
  overflow: hidden;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
  margin: 10px 0 6px;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.25);
}
.hero-cover.round {
  border-radius: 50%;
}
.hero-cover img,
.hero-cover :deep(.cover) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.initial {
  font-size: 96px;
  font-weight: 900;
}
.pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 22px;
  border-radius: 22px;
  font-weight: 700;
  font-size: 15px;
  color: var(--fg);
  background: color-mix(in srgb, var(--fg) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--fg) 24%, transparent);
  text-decoration: none;
  margin-top: 8px;
  transition: transform 0.15s;
}
.pill:active {
  transform: scale(0.96);
}
.pill.white {
  background: #fff;
  color: #000;
  border-color: #fff;
}

/* ranked lists */
.rank {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.rank li {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}
.r-n {
  width: 28px;
  flex: none;
  font-size: 26px;
  font-weight: 900;
  text-align: right;
}
.r-art {
  width: 60px;
  height: 60px;
  flex: none;
  border-radius: 4px;
  overflow: hidden;
}
.r-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.r-text strong,
.r-text small,
.r-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.r-text strong {
  font-size: 18px;
}
.r-text small {
  font-size: 14px;
  opacity: 0.85;
}
.big-rank .r-name {
  flex: 1;
  min-width: 0;
  font-size: clamp(22px, 6.5vw, 32px);
  font-weight: 900;
  letter-spacing: -0.02em;
}
.r-val {
  flex: none;
  font-size: 15px;
  font-weight: 700;
  opacity: 0.85;
}
.facts {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  width: 100%;
  margin-top: 18px;
}
.facts span {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 8px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--fg) 12%, transparent);
}
.facts small {
  font-size: 12px;
  opacity: 0.85;
}
.facts strong {
  font-size: 17px;
}

/* charts */
.chart {
  height: min(38vh, 300px);
  display: flex;
  align-items: stretch;
  gap: 6px;
}
.chart span {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
.chart i {
  width: 100%;
  flex: 0 1 auto;
  border-radius: 6px 6px 2px 2px;
  background: color-mix(in srgb, var(--fg) 32%, transparent);
  transform-origin: bottom;
  animation: grow 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
.chart small {
  font-size: 13px;
  font-weight: 700;
  opacity: 0.8;
}
.chart .best i {
  background: var(--fg);
}
.chart .best small {
  opacity: 1;
}
.chart.wide {
  gap: 10px;
}
@keyframes grow {
  from {
    transform: scaleY(0);
  }
}
.clock {
  width: min(78vw, 340px);
  margin: 4px 0;
}
.clock line {
  stroke: color-mix(in srgb, var(--fg) 40%, transparent);
  stroke-width: 4;
  stroke-linecap: round;
}
.clock .best {
  stroke: var(--s3);
}
.clock text {
  fill: var(--fg);
  font-size: 15px;
  font-weight: 900;
}
.choice {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px;
  border-radius: 14px;
  text-align: left;
  color: var(--fg);
  background: color-mix(in srgb, var(--fg) 14%, transparent);
  border: 2px solid transparent;
}
.choice:disabled {
  opacity: 1;
}
.choice.right {
  background: #1ed760;
  color: #000;
}
.choice.wrong {
  border-color: #ff4632;
}

/* summary */
.summary {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-height: 100%;
  overflow-y: auto;
  scrollbar-width: none;
}
.card {
  border-radius: 16px;
  padding: 20px;
  color: #fff;
  background: radial-gradient(circle at 100% 0, color-mix(in srgb, var(--s2) 70%, transparent), transparent 55%), radial-gradient(circle at 0 100%, color-mix(in srgb, var(--s1) 60%, transparent), transparent 55%), #1b1b1f;
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5);
}
.card-top {
  display: flex;
  justify-content: center;
  margin-bottom: 18px;
}
.card-art {
  width: 46%;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 4px;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5);
}
.card-art img,
.card-art :deep(.cover) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  margin-bottom: 14px;
}
.cols h3 {
  font-size: 13px;
  font-weight: 700;
  opacity: 0.8;
  margin-bottom: 6px;
}
.cols ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cols li {
  font-size: 14px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cols li b {
  opacity: 0.6;
  margin-right: 6px;
}
.cols.stats strong {
  font-size: 26px;
  font-weight: 900;
  letter-spacing: -0.02em;
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.08em;
  margin-top: 4px;
}
.card-foot img {
  width: 20px;
  height: 20px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}
.actions .pill {
  margin-top: 0;
}
.years {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 14px;
  opacity: 0.95;
  margin-top: 6px;
}
.chip-y {
  height: 32px;
  padding: 0 14px;
  border-radius: 16px;
  font-weight: 700;
  color: var(--fg);
  background: color-mix(in srgb, var(--fg) 14%, transparent);
}

/* desktop arrows */
.nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 3;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--fg);
  background: color-mix(in srgb, var(--fg) 14%, transparent);
}
.nav.prev {
  left: max(16px, calc(50% - 340px));
}
.nav.next {
  right: max(16px, calc(50% - 340px));
}

/* moving shapes behind */
.shapes {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
}
.sh {
  position: absolute;
  display: block;
  border-radius: 50%;
  filter: blur(2px);
  opacity: 0.9;
  transition: background 0.6s;
}
.sh.a {
  width: 60vmax;
  height: 60vmax;
  left: -25vmax;
  top: -20vmax;
  background: radial-gradient(circle, color-mix(in srgb, var(--s1) 55%, transparent), transparent 65%);
  animation: drift 14s ease-in-out infinite alternate;
}
.sh.b {
  width: 50vmax;
  height: 50vmax;
  right: -22vmax;
  bottom: -18vmax;
  background: radial-gradient(circle, color-mix(in srgb, var(--s2) 55%, transparent), transparent 65%);
  animation: drift 18s ease-in-out infinite alternate-reverse;
}
.sh.c {
  width: 26vmax;
  height: 26vmax;
  right: 8vmax;
  top: 12vh;
  border-radius: 38% 62% 55% 45%;
  background: color-mix(in srgb, var(--s3) 22%, transparent);
  animation: spin 24s linear infinite;
}
@keyframes drift {
  to {
    transform: translate(6vmax, 5vmax) scale(1.08);
  }
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes pulse {
  50% {
    opacity: 0.35;
  }
}

/* entrance of each line */
.a1,
.a2,
.a3,
.a4,
.a5 {
  animation: rise 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
.a2 { animation-delay: 0.12s; }
.a3 { animation-delay: 0.26s; }
.a4 { animation-delay: 0.42s; }
.a5 { animation-delay: 0.6s; }
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
.slide-enter-active,
.slide-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.slide-enter-from {
  opacity: 0;
  transform: scale(0.98);
}
.slide-leave-to {
  opacity: 0;
  transform: scale(1.02);
}

/* states */
.state {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: calc(60px + var(--safe-t)) 28px 40px;
}
.state-close {
  position: absolute;
  top: calc(14px + var(--safe-t));
  right: 12px;
  z-index: 3;
}
.state-body {
  position: relative;
  z-index: 2;
  width: min(440px, 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 14px;
}
.state-logo {
  width: 56px;
  height: 56px;
}
.state-body h1 {
  font-size: clamp(32px, 9vw, 48px);
  font-weight: 900;
  line-height: 1.02;
  letter-spacing: -0.03em;
}
.state-body p {
  font-size: 16px;
  line-height: 1.5;
  opacity: 0.92;
}
.so-far {
  padding: 12px 18px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.12);
}
.so-far strong {
  font-size: 22px;
}

@media (prefers-reduced-motion: reduce) {
  .sh,
  .hint,
  .chart i,
  .a1,
  .a2,
  .a3,
  .a4,
  .a5 {
    animation: none !important;
  }
}
@media (min-width: 900px) {
  .slide {
    padding-top: 96px;
  }
}
</style>

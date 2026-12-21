import { reactive, watch } from 'vue';

const KEY = 'mantify.settings';
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(KEY) || '{}');
} catch {}

export const settings = reactive({
  saveToDevice: saved.saveToDevice ?? true, // also put each MP3 in the phone's Downloads folder
  recentSearches: saved.recentSearches ?? [],
  libraryFilter: saved.libraryFilter ?? 'all', // all | playlists | downloaded
  librarySort: saved.librarySort ?? 'recents', // recents | added | alpha
  autoplay: saved.autoplay ?? true, // when the queue runs out, keep playing similar songs
  videoAhead: saved.videoAhead ?? true, // get the video ready while a song plays, so switching to it is instant
  autoCache: saved.autoCache ?? true, // keep songs you play on this device, so they replay instantly and offline
  audioCacheMB: saved.audioCacheMB ?? 1024, // how much space the automatic cache may use
});

watch(settings, () => localStorage.setItem(KEY, JSON.stringify(settings)), { deep: true });

export function rememberSearch(q) {
  const list = settings.recentSearches.filter((s) => s.toLowerCase() !== q.toLowerCase());
  list.unshift(q);
  settings.recentSearches = list.slice(0, 10);
}

export function forgetSearch(q) {
  settings.recentSearches = settings.recentSearches.filter((s) => s !== q);
}

import { reactive, watch } from 'vue';

const KEY = 'mantify.settings';
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(KEY) || '{}');
} catch {}

export const settings = reactive({
  saveToDevice: saved.saveToDevice ?? true, // also put each MP3 in the phone's Downloads folder
  apiBase: saved.apiBase ?? '', // server address if different from the page's own address
  recentSearches: saved.recentSearches ?? [],
  libraryFilter: saved.libraryFilter ?? 'all', // all | playlists | downloaded
  librarySort: saved.librarySort ?? 'recents', // recents | added | alpha
  autoplay: saved.autoplay ?? true, // when the queue runs out, keep playing similar songs
  serverPrompted: saved.serverPrompted ?? false, // the Android app asked for the server address once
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

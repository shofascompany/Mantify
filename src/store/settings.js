import { reactive, watch } from 'vue';

const KEY = 'mantify.settings';
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(KEY) || '{}');
} catch {}

export const settings = reactive({
  bitrate: saved.bitrate ?? 320, // kbps
  saveToDevice: saved.saveToDevice ?? true, // also put the mp3 in the phone's Downloads
  searchType: saved.searchType ?? 'songs', // songs (YouTube Music) | videos (YouTube)
  apiBase: saved.apiBase ?? '', // server address if different from the page's own address
  recentSearches: saved.recentSearches ?? [],
});

watch(settings, () => localStorage.setItem(KEY, JSON.stringify(settings)), { deep: true });

export function rememberSearch(q) {
  const list = settings.recentSearches.filter((s) => s.toLowerCase() !== q.toLowerCase());
  list.unshift(q);
  settings.recentSearches = list.slice(0, 8);
}

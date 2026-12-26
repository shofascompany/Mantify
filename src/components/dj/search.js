// Searching the whole catalog while you type (the DJ page's song list and sets).
import { ref, watch, onBeforeUnmount } from 'vue';
import { searchCatalog } from '../../store/catalog.js';

/** q: ref with the text. started: called when a search begins. -> { found, busy, problem } */
export function useSongSearch(q, started = () => {}) {
  const found = ref([]);
  const busy = ref(false);
  const problem = ref('');
  let timer = null;
  let run = 0;
  watch(q, (text) => {
    clearTimeout(timer);
    const mine = ++run;
    problem.value = '';
    if (!text.trim()) {
      found.value = [];
      busy.value = false;
      return;
    }
    started();
    busy.value = true;
    timer = setTimeout(async () => {
      try {
        const r = await searchCatalog('songs', text);
        if (mine === run) found.value = r.filter((x) => x.kind === 'song' || x.kind === 'video');
      } catch (e) {
        if (mine === run) problem.value = e.message;
      } finally {
        if (mine === run) busy.value = false;
      }
    }, 350);
  });
  onBeforeUnmount(() => {
    clearTimeout(timer);
    run++;
  });
  return { found, busy, problem };
}

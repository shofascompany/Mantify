// A song you rest the mouse on, or start pressing, is looked up on the server straight away, so it
// starts sooner when the click or tap lands. Use as v-on="playIntent(() => item)".
import { watch } from 'vue';
import { prepareStreams } from '../store/player.js';
import { canReachServer } from '../store/net.js';

/** A page of songs (album, playlist, mix, artist): its first songs are looked up as soon as it opens
 * (or as soon as the server answers, when the app opens on that page), so Play starts at once. get
 * returns the page's tracks or catalog songs. */
export function prepareFirstSongs(get) {
  watch(
    () => canReachServer.value && (get() || []).slice(0, 6).map((t) => t?.id).join(),
    (ids) => ids && prepareStreams((get() || []).slice(0, 6)),
    { immediate: true },
  );
}

let hoverTimer = null;

function prepareFor(x, now) {
  if (!x) return;
  // Catalog videos open in the video player; songs and saved tracks play as audio.
  prepareStreams([x], { video: x.kind === 'video' && !('youtubeId' in x), now });
}

export function playIntent(get) {
  return {
    pointerenter(e) {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => prepareFor(get()), 300);
    },
    pointerleave() {
      clearTimeout(hoverTimer);
    },
    pointerdown(e) {
      if (e.button) return;
      clearTimeout(hoverTimer);
      prepareFor(get(), true);
    },
  };
}

// ---------- look songs up as soon as they scroll into view ----------
// Every song on screen is looked up (its stream resolved and kept ready), so tapping it starts almost
// at once, phone included. One shared observer watches all the rows; what scrolls in is gathered and
// looked up in small batches, so flinging through a long list stays cheap. The engine looks these up
// two at a time in the background and lets a song you actually tap jump the queue, so this never slows
// the song that's playing. Use as a directive: v-seen="track".
let seenObserver = null;
const seenGetters = new WeakMap(); // el -> () => item
const seenPending = new Set();
let seenTimer = null;

function flushSeen() {
  seenTimer = null;
  if (!seenPending.size) return;
  const items = [...seenPending];
  seenPending.clear();
  prepareStreams(items); // dedupes and batches; videos are got ready when their own page opens
}

function watchSeen(el, getItem) {
  if (!el || !('IntersectionObserver' in window)) return () => {};
  seenObserver ||= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const item = seenGetters.get(e.target)?.();
        seenObserver.unobserve(e.target); // once a song is seen, one lookup is enough
        seenGetters.delete(e.target);
        if (item) seenPending.add(item);
      }
      if (seenPending.size && !seenTimer) seenTimer = setTimeout(flushSeen, 250);
    },
    { rootMargin: '400px 0px' },
  );
  seenGetters.set(el, getItem);
  seenObserver.observe(el);
  return () => {
    seenGetters.delete(el);
    seenObserver?.unobserve(el);
  };
}

/** Directive: v-seen="track" looks a song up as soon as its row appears. */
export const seen = {
  mounted(el, binding) {
    el._seenStop = watchSeen(el, () => binding.value);
  },
  unmounted(el) {
    el._seenStop?.();
    el._seenStop = null;
  },
};

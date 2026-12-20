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
    () => canReachServer.value && (get() || []).slice(0, 2).map((t) => t?.id).join(),
    (ids) => ids && prepareStreams((get() || []).slice(0, 2)),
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

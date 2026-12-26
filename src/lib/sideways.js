// Phones on their side: the DJ page is made for that.
import { ref } from 'vue';
import { isNative, MantifyMedia } from './native.js';

/** A phone lying on its side (the same line is in the styles of the DJ parts). */
const mq = window.matchMedia('(orientation: landscape) and (max-height: 500px) and (max-width: 1100px)');
export const flat = ref(mq.matches);
mq.addEventListener('change', (e) => (flat.value = e.matches));

const PHONE = /Android|iPhone|iPod/i.test(navigator.userAgent);
let filled = false; // this page asked for the whole screen
/** Turns the screen. In a browser that needs the whole screen and a tap; an iPhone doesn't allow it at all. */
export async function lieDown() {
  if (isNative) return MantifyMedia.sideways({ on: true }).catch(() => {}); // (an older app can't)
  if (!PHONE || !screen.orientation?.lock) return;
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      filled = true;
    }
    await screen.orientation.lock('landscape');
  } catch {
    // not allowed here: the page works upright too
  }
}
export function standUp() {
  if (isNative) return void MantifyMedia.sideways({ on: false }).catch(() => {});
  try {
    screen.orientation?.unlock?.();
  } catch {}
  if (filled && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  filled = false;
}

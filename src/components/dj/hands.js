// Shared by the parts of the DJ page: drawing in step with the screen, scratching, and dragging songs.
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { hand, letRollsGo } from '../../store/dj.js';

/** The two decks' colours. */
export const COLORS = ['#1ed760', '#ffb02e'];
export const LETTERS = ['A', 'B'];

const drawers = new Set();
let running = false;
let turn = 0;
let slow = 0; // how long a frame takes lately (ms)
let was = 0;
function frame(t) {
  if (!drawers.size) return (running = false);
  requestAnimationFrame(frame);
  slow += (Math.min(100, t - was) - slow) * 0.05;
  was = t;
  // A busy computer draws every other frame: the sound goes first.
  if (slow > 24 && ++turn % 2) return;
  for (const fn of drawers) fn();
}
// A finger or key that is lost (another window, another tab) lets go of loop rolls.
window.addEventListener('blur', letRollsGo);
document.addEventListener('visibilitychange', () => document.hidden && letRollsGo());
/** Calls fn on every screen frame while the component is there. */
export function useFrames(fn) {
  onMounted(() => {
    drawers.add(fn);
    if (!running) {
      running = true;
      requestAnimationFrame(frame);
    }
  });
  onBeforeUnmount(() => drawers.delete(fn));
}

/** Makes a canvas as sharp as the screen. -> { g, w, h } in CSS pixels, or null while it has no size. */
export function sharp(canvas) {
  const w = canvas?.clientWidth;
  const h = canvas?.clientHeight;
  if (!w || !h) return null;
  const k = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) {
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
  }
  const g = canvas.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

/** A hand on the record. move(event, last) must return how many seconds of the song it moved. */
export function useScratch(deck, move) {
  const held = ref(false);
  let last = null;
  let moved = 0;
  let at = 0;
  useFrames(() => {
    if (!held.value) return;
    const now = performance.now();
    const dt = (now - at) / 1000;
    if (dt < 0.008) return;
    hand(deck(), Math.max(-12, Math.min(12, moved / dt)));
    moved = 0;
    at = now;
  });
  const down = (e) => {
    if (e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    held.value = true;
    last = { x: e.clientX, y: e.clientY };
    moved = 0;
    at = performance.now();
    hand(deck(), 0);
  };
  const go = (e) => {
    if (!held.value) return;
    moved += move(e, last);
    last = { x: e.clientX, y: e.clientY };
  };
  const up = () => {
    if (!held.value) return;
    held.value = false;
    hand(deck(), null);
  };
  onBeforeUnmount(up);
  return { held, on: { pointerdown: down, pointermove: go, pointerup: up, pointercancel: up } };
}

/** The song being dragged from the list to a deck. */
export const dragged = ref(null);

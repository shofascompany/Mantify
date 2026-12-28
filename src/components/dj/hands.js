// Shared by the parts of the DJ page: drawing in step with the screen, scratching, and dragging songs.
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { hand, letRollsGo } from '../../store/djBoard.js';
import { FX } from '../../lib/djEngine.js';

/** The two decks' colours. */
export const COLORS = ['#1ed760', '#ffb02e'];
export const LETTERS = ['A', 'B'];
/** Every kind of effect has its colour. */
export const HUES = { echo: '#4d8dff', space: '#a66bff', filter: '#2ed3e6', motion: '#1ed760', rhythm: '#ffb02e', grit: '#ff5a5f' };
export const hueOf = (type) => HUES[FX[type]?.[1]] || '#fff';

const drawers = new Set();
let running = false;
let turn = 0;
let half = false; // every other frame: it changes rarely, or the pictures would stutter
let slow = 0; // how long a frame takes lately (ms)
let was = 0;
function frame(t) {
  if (!drawers.size) return (running = false);
  requestAnimationFrame(frame);
  slow += (Math.min(100, t - was) - slow) * 0.05;
  was = t;
  // A busy computer draws every other frame: the sound goes first.
  if (half ? slow < 19 : slow > 30) half = !half;
  if (half && ++turn % 2) return;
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

// The size of each canvas, told when it changes: asking on every frame makes the browser lay out the page each time.
const sizes = new WeakMap();
const watcher = new ResizeObserver((list) => {
  for (const { target } of list) sizes.set(target, [target.clientWidth, target.clientHeight]);
});
function sizeOf(canvas) {
  if (!sizes.has(canvas)) {
    sizes.set(canvas, [canvas.clientWidth, canvas.clientHeight]);
    watcher.observe(canvas);
  }
  return sizes.get(canvas);
}
export const sharpness = () => Math.min(2, window.devicePixelRatio || 1);
/** Makes a canvas as sharp as the screen. -> { g, w, h } in CSS pixels, or null while it has no size.
 * measure: for something that is drawn only now and then. */
export function sharp(canvas, measure = false) {
  const [w, h] = !canvas ? [0, 0] : measure ? [canvas.clientWidth, canvas.clientHeight] : sizeOf(canvas);
  if (!w || !h) return null;
  const k = sharpness();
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

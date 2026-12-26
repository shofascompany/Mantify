// Moving rows in a list: press and hold a row (or, with a mouse, just drag it), move it, let go.
import { ref, watch, onBeforeUnmount } from 'vue';

const HOLD_MS = 320;
const EDGE = 48; // this close to the edge of the list it scrolls along (less in a short list)

/**
 * box: ref of an element around the rows. keys(): the rows' keys, in order (all rows are equally high).
 * move(key, to): puts the row there. lowest(): the first place it may go to (default 0).
 * outside(event, key): let go outside the list; true when that did something.
 * still(event, key): held with a finger and let go without moving.
 */
export function useReorder({ box, keys, move, lowest = () => 0, outside = null, still = null }) {
  const drag = ref(null); // { key, from, to, dy, h, out, x, y }
  let press = null;

  const scroller = (el) => {
    for (let p = el; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
    return document.scrollingElement;
  };
  function lift() {
    clearTimeout(press.timer);
    const from = keys().indexOf(press.key);
    if (from < 0) return end();
    const s = scroller(box.value);
    Object.assign(press, { scroll: s, top: s.scrollTop, y0: press.y, x0: press.x, went: false });
    drag.value = { key: press.key, from, to: from, dy: 0, h: press.row.offsetHeight, out: false, x: press.x, y: press.y };
    if (press.touch) navigator.vibrate?.(12);
    press.frame = requestAnimationFrame(roll);
  }
  function place() {
    const list = keys();
    const from = list.indexOf(press.key);
    if (from < 0) return end(); // it went away meanwhile
    const h = drag.value.h;
    const dy = press.y - press.y0 + press.scroll.scrollTop - press.top;
    const r = box.value.getBoundingClientRect();
    const out = Boolean(outside) && (press.y < r.top - 20 || press.x < r.left - 20 || press.x > r.right + 20 || press.y > r.bottom + 20);
    const to = out ? from : Math.max(lowest(), Math.min(list.length - 1, from + Math.round(dy / h)));
    Object.assign(drag.value, { from, to, dy, out, x: press.x, y: press.y });
  }
  function roll() {
    if (!drag.value) return;
    press.frame = requestAnimationFrame(roll);
    if (drag.value.out) return;
    const r = press.scroll === document.scrollingElement ? { top: 0, bottom: innerHeight } : press.scroll.getBoundingClientRect();
    const edge = Math.min(EDGE, (r.bottom - r.top) * 0.14);
    const by = press.y < r.top + edge ? press.y - r.top - edge : press.y > r.bottom - edge ? press.y - r.bottom + edge : 0;
    if (!by || !press.went) return;
    press.scroll.scrollTop += Math.max(-14, Math.min(14, by / 4));
    place();
  }
  function go(e) {
    if (e.pointerId !== press?.id) return;
    press.x = e.clientX;
    press.y = e.clientY;
    const far = Math.hypot(press.x - (press.x0 ?? press.x1), press.y - (press.y0 ?? press.y1));
    if (!drag.value) {
      if (far < (press.touch ? 10 : 6)) return;
      if (press.touch) return end(); // a finger that moves at once is scrolling
      press.y = press.y1;
      lift();
      press && ((press.y = e.clientY), (press.went = true));
      return press && place();
    }
    if (far > 6) press.went = true;
    if (press.went) place();
  }
  function up(e) {
    if (e.pointerId !== press?.id) return;
    const d = drag.value;
    const { key, went, touch } = press;
    end();
    if (!d) return;
    // The click that follows is not meant for the row.
    const eat = (c) => (c.preventDefault(), c.stopPropagation());
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, true), 60);
    if (!went) return touch && still?.(e, key);
    if (d.out) return outside(e, key);
    if (d.to !== d.from) move(key, d.to);
  }
  function end() {
    clearTimeout(press?.timer);
    cancelAnimationFrame(press?.frame);
    press = null;
    drag.value = null;
    window.removeEventListener('pointermove', go);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', end);
  }
  function hold(e, key) {
    if (e.button > 0 || press || e.target.closest('button, a, input')) return;
    const touch = e.pointerType !== 'mouse';
    press = { id: e.pointerId, key, row: e.currentTarget, touch, x: e.clientX, y: e.clientY, x1: e.clientX, y1: e.clientY };
    press.timer = setTimeout(lift, HOLD_MS);
    window.addEventListener('pointermove', go);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', end);
  }

  // While a row is held the list must not scroll under the finger, and no menu opens.
  const quiet = (e) => drag.value && (e.preventDefault(), e.stopPropagation());
  watch(
    box,
    (el, _, clean) => {
      if (!el) return;
      el.addEventListener('touchmove', quiet, { passive: false });
      el.addEventListener('contextmenu', quiet, true);
      clean(() => {
        el.removeEventListener('touchmove', quiet);
        el.removeEventListener('contextmenu', quiet, true);
      });
    },
    { immediate: true, flush: 'post' },
  );
  onBeforeUnmount(end);

  /** Where a row is drawn while one is being moved. */
  function styleOf(key, i) {
    const d = drag.value;
    if (!d) return null;
    if (d.key === key) return { transform: `translateY(${d.dy}px)`, position: 'relative', zIndex: 3, opacity: d.out ? 0.35 : 1 };
    const by = i > d.from && i <= d.to ? -d.h : i < d.from && i >= d.to ? d.h : 0;
    return { transform: `translateY(${by}px)`, transition: 'transform 0.15s' };
  }
  return { drag, hold, styleOf };
}

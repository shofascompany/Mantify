// UI state: toasts, dialogs, context menus, side panels.
import { reactive, watch } from 'vue';

const mq = window.matchMedia('(max-width: 899px)');
const PANEL_KEY = 'mantify.panel';

export const ui = reactive({
  isMobile: mq.matches,
  toasts: [],
  modal: null, // { kind, ...options, resolve }
  menu: null, // { x, y, title, subtitle, items }
  panel: localStorage.getItem(PANEL_KEY) || 'nowplaying', // right side: nowplaying | lyrics | queue | sound | null
  nowPlaying: false, // full-screen player
  devices: false, // the card with your devices
  drawer: false, // phones: the side menu that opens from your picture
  topTitle: '', // shown in the top of the page after scrolling past its header
  topColor: null, // tint of the page header
  topPlay: null, // play button shown next to that title (function)
  topPlaying: false,
  searchText: '', // the search box in the top bar
});
mq.addEventListener('change', (e) => (ui.isMobile = e.matches));
watch(
  () => ui.panel,
  (p) => localStorage.setItem(PANEL_KEY, p || ''),
);

let toastId = 0;
/** Messages also go to the DJ board that caused them (store/djBoard.js). */
let passOn = null;
export const passToasts = (fn) => (passOn = fn);
/** A short message at the bottom. type 'error' shows it the way Spotify shows errors (red). */
export function toast(message, { action = null, timeout = 3500, type = 'info' } = {}) {
  const t = { id: ++toastId, message, action, type };
  passOn?.(message, type);
  ui.toasts.push(t);
  if (ui.toasts.length > 3) ui.toasts.shift();
  setTimeout(() => dismissToast(t.id), timeout);
  return t.id;
}
export const toastError = (message, options = {}) => toast(message, { timeout: 5000, ...options, type: 'error' });
export function dismissToast(id) {
  const i = ui.toasts.findIndex((t) => t.id === id);
  if (i >= 0) ui.toasts.splice(i, 1);
}

function openModal(kind, options) {
  if (ui.modal) ui.modal.resolve(null);
  return new Promise((resolve) => {
    ui.modal = { kind, ...options, resolve };
  });
}
export function closeModal(value = null) {
  const m = ui.modal;
  ui.modal = null;
  if (m) m.resolve(value);
}

/** fields: [{ key, label, value, placeholder, multiline, type }] -> resolves to { key: value } or null */
export const promptForm = (options) => openModal('form', options);
export const confirmDialog = (options) => openModal('confirm', options).then(Boolean);
/** items: saved tracks or catalog search results */
export const pickPlaylist = (items) => openModal('playlist-picker', { items });

export function openMenu(event, items, header = {}) {
  let x = 0;
  let y = 0;
  if (event && (event.clientX || event.clientY)) {
    x = event.clientX;
    y = event.clientY;
  } else if (event && event.currentTarget && event.currentTarget.getBoundingClientRect) {
    const r = event.currentTarget.getBoundingClientRect();
    x = r.right;
    y = r.bottom;
  }
  ui.menu = { x, y, items: items.filter(Boolean), ...header };
}
export const closeMenu = () => (ui.menu = null);

export function togglePanel(name) {
  ui.panel = ui.panel === name ? null : name;
}

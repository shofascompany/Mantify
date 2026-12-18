// UI state: toasts, dialogs, context menus and side panels.
import { reactive } from 'vue';

const mq = window.matchMedia('(max-width: 899px)');

export const ui = reactive({
  isMobile: mq.matches,
  toasts: [],
  modal: null, // { kind, ...options, resolve }
  menu: null, // { x, y, title, subtitle, cover, items }
  panel: null, // 'queue' | 'sound' | null
  nowPlaying: false,
  topTitle: '', // shown in the top bar after scrolling past a page header
  topColor: null, // top bar tint, set by pages with a coloured header
});
mq.addEventListener('change', (e) => (ui.isMobile = e.matches));

let toastId = 0;
export function toast(message, { action = null, timeout = 3500 } = {}) {
  const t = { id: ++toastId, message, action };
  ui.toasts.push(t);
  setTimeout(() => dismissToast(t.id), timeout);
  return t.id;
}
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

/** fields: [{ key, label, value, placeholder, multiline }] -> resolves to { key: value } or null */
export const promptForm = (options) => openModal('form', options);
export const confirmDialog = (options) => openModal('confirm', options).then(Boolean);
export const pickPlaylist = (trackIds) => openModal('playlist-picker', { trackIds });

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

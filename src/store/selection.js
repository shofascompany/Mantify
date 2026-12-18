// Songs picked from YouTube that are waiting to be downloaded (kept across pages and reloads).
import { reactive, watch } from 'vue';

const KEY = 'mantify.selection';
let saved = [];
try {
  saved = JSON.parse(localStorage.getItem(KEY) || '[]');
} catch {}

export const selection = reactive({ items: Array.isArray(saved) ? saved : [] });
watch(() => selection.items, () => localStorage.setItem(KEY, JSON.stringify(selection.items)), { deep: true });

export function toItem(v) {
  return {
    id: v.id,
    kind: v.kind === 'song' ? 'song' : 'video',
    title: v.title || '',
    artist: v.artist || '',
    channel: v.channel || '',
    album: v.album || '',
    duration: v.duration ?? null,
    thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    cover: v.cover || null,
    explicit: Boolean(v.explicit),
  };
}

export const isSelected = (id) => selection.items.some((i) => i.id === id);

export function addToSelection(videos) {
  let added = 0;
  for (const v of videos) {
    const existing = selection.items.find((i) => i.id === v.id);
    if (existing) {
      // Fill in details that arrived later (e.g. title after a pasted link loads).
      if (!existing.title && v.title) Object.assign(existing, toItem({ ...existing, ...v }));
      continue;
    }
    selection.items.push(toItem(v));
    added++;
  }
  return added;
}

export function toggleSelect(video) {
  if (isSelected(video.id)) removeFromSelection(video.id);
  else addToSelection([video]);
}

export function removeFromSelection(id) {
  const i = selection.items.findIndex((x) => x.id === id);
  if (i >= 0) selection.items.splice(i, 1);
}

export function clearSelection() {
  selection.items = [];
}

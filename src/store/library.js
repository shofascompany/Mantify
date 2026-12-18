// The music library: songs (with their mp3 + cover stored in IndexedDB) and playlists.
import { reactive, computed, toRaw } from 'vue';
import * as db from '../lib/db.js';
import { uid } from '../lib/format.js';

export const library = reactive({
  ready: false,
  tracks: [], // newest first
  playlists: [],
});

const byId = computed(() => new Map(library.tracks.map((t) => [t.id, t])));
export const getTrack = (id) => byId.value.get(id) || null;
export const tracksFor = (ids) => ids.map(getTrack).filter(Boolean);

export const likedTracks = computed(() =>
  library.tracks.filter((t) => t.liked).sort((a, b) => (b.likedAt || 0) - (a.likedAt || 0)),
);
export const recentlyPlayed = computed(() =>
  library.tracks.filter((t) => t.lastPlayedAt).sort((a, b) => b.lastPlayedAt - a.lastPlayedAt),
);
export const mostPlayed = computed(() =>
  library.tracks.filter((t) => t.playCount > 0).sort((a, b) => b.playCount - a.playCount),
);

export async function initLibrary() {
  const [tracks, playlists] = await Promise.all([db.getAll('tracks'), db.getAll('playlists')]);
  library.tracks = tracks.sort((a, b) => b.addedAt - a.addedAt);
  library.playlists = playlists.sort((a, b) => b.createdAt - a.createdAt);
  library.ready = true;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

// ----- covers -----
const coverUrls = new Map();
export function coverUrl(track) {
  if (!track || !track.cover) return null;
  const raw = toRaw(track);
  let entry = coverUrls.get(raw.id);
  if (!entry || entry.blob !== raw.cover) {
    if (entry) URL.revokeObjectURL(entry.url);
    entry = { blob: raw.cover, url: URL.createObjectURL(raw.cover) };
    coverUrls.set(raw.id, entry);
  }
  return entry.url;
}

const playlistCovers = new Map();
export function playlistCoverUrl(pl) {
  if (!pl || !pl.cover) return null;
  const raw = toRaw(pl);
  let entry = playlistCovers.get(raw.id);
  if (!entry || entry.blob !== raw.cover) {
    if (entry) URL.revokeObjectURL(entry.url);
    entry = { blob: raw.cover, url: URL.createObjectURL(raw.cover) };
    playlistCovers.set(raw.id, entry);
  }
  return entry.url;
}

// ----- tracks -----
const saveTrack = (t) => db.put('tracks', { ...toRaw(t) });

export async function addTrack({ blob, title, artist, album = '', duration = null, cover = null, color = null, source = 'device', youtubeId = null, bitrate = null }) {
  const id = uid();
  const track = {
    id,
    title: title || 'Untitled',
    artist: artist || 'Unknown artist',
    album,
    duration,
    size: blob.size,
    source,
    youtubeId,
    bitrate,
    cover,
    color,
    addedAt: Date.now(),
    liked: false,
    likedAt: null,
    playCount: 0,
    lastPlayedAt: null,
  };
  await db.put('audio', { id, blob });
  try {
    await db.put('tracks', track);
  } catch (e) {
    await db.del('audio', id).catch(() => {});
    throw e;
  }
  library.tracks.unshift(track);
  return library.tracks[0];
}

export async function getAudio(id) {
  const rec = await db.get('audio', id);
  return rec ? rec.blob : null;
}

export async function updateTrack(id, patch) {
  const t = getTrack(id);
  if (!t) return;
  Object.assign(t, patch);
  await saveTrack(t);
}

export async function toggleLike(id) {
  const t = getTrack(id);
  if (!t) return false;
  await updateTrack(id, { liked: !t.liked, likedAt: t.liked ? null : Date.now() });
  return t.liked;
}

export async function markPlayed(id) {
  const t = getTrack(id);
  if (t) await updateTrack(id, { playCount: (t.playCount || 0) + 1, lastPlayedAt: Date.now() });
}

export async function deleteTrack(id) {
  await db.del('tracks', id);
  await db.del('audio', id);
  const i = library.tracks.findIndex((t) => t.id === id);
  if (i >= 0) library.tracks.splice(i, 1);
  for (const pl of library.playlists) {
    if (pl.trackIds.includes(id)) {
      pl.trackIds = pl.trackIds.filter((x) => x !== id);
      await savePlaylist(pl);
    }
  }
  const entry = coverUrls.get(id);
  if (entry) URL.revokeObjectURL(entry.url);
  coverUrls.delete(id);
}

export const findByYoutubeId = (vid) => library.tracks.find((t) => t.youtubeId === vid) || null;

// ----- playlists -----
const savePlaylist = (pl) => {
  const raw = toRaw(pl);
  return db.put('playlists', { ...raw, trackIds: [...toRaw(raw.trackIds)] });
};

export const getPlaylist = (id) => library.playlists.find((p) => p.id === id) || null;

export async function createPlaylist(name, trackIds = []) {
  const pl = {
    id: uid(),
    name: name?.trim() || `My Playlist #${library.playlists.length + 1}`,
    description: '',
    trackIds: [...new Set(trackIds)],
    cover: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await savePlaylist(pl);
  library.playlists.unshift(pl);
  return library.playlists[0];
}

export async function updatePlaylist(id, patch) {
  const pl = getPlaylist(id);
  if (!pl) return;
  Object.assign(pl, patch, { updatedAt: Date.now() });
  await savePlaylist(pl);
}

export async function deletePlaylist(id) {
  await db.del('playlists', id);
  const i = library.playlists.findIndex((p) => p.id === id);
  if (i >= 0) library.playlists.splice(i, 1);
}

/** Adds songs to a playlist, skipping ones already in it. Returns how many were added. */
export async function addToPlaylist(id, trackIds) {
  const pl = getPlaylist(id);
  if (!pl) return 0;
  const fresh = trackIds.filter((t) => !pl.trackIds.includes(t));
  if (fresh.length) await updatePlaylist(id, { trackIds: [...pl.trackIds, ...fresh] });
  return fresh.length;
}

export async function removeFromPlaylist(id, trackId) {
  const pl = getPlaylist(id);
  if (pl) await updatePlaylist(id, { trackIds: pl.trackIds.filter((t) => t !== trackId) });
}

export async function movePlaylistTrack(id, from, to) {
  const pl = getPlaylist(id);
  if (!pl || from === to || to < 0 || to >= pl.trackIds.length) return;
  const ids = [...pl.trackIds];
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  await updatePlaylist(id, { trackIds: ids });
}

export async function clearLibrary() {
  await Promise.all(['tracks', 'audio', 'playlists'].map((s) => db.clear(s)));
  library.tracks = [];
  library.playlists = [];
}

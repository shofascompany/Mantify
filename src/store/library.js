// The music library: saved songs (liked, in a playlist, or downloaded), playlists, and the
// "recently played" history. Song files live in IndexedDB on this device; when you are logged in,
// everything except the files themselves is synced with your account (see account.js).
//
// Every song has one id. Songs from the catalog use `yt:<videoId>` whether they are downloaded or
// only streamed, so a song is never listed twice. Songs imported from the device use a random id.
// The songs already on an Android phone use `phone:<id>` (see phoneMusic.js); they stay on that
// phone and are never sent to your account.
import { reactive, computed, toRaw } from 'vue';
import * as db from '../lib/db.js';
import { uid } from '../lib/format.js';
import { engine, engineUrl } from '../lib/phoneApi.js';

const SCHEMA = 2;
const HISTORY_KEY = 'mantify.history';

// Fields shared with your other devices. The rest (downloaded file, cover picture, play counts)
// belong to this device only.
export const SYNC_TRACK_FIELDS = ['id', 'youtubeId', 'kind', 'title', 'artist', 'artists', 'album', 'albumId', 'duration', 'explicit', 'artUrl', 'thumb', 'color', 'source', 'liked', 'likedAt', 'inDownloads', 'downloadedAt', 'addedAt', 'updatedAt', 'bitrate'];
export const SYNC_PLAYLIST_FIELDS = ['id', 'name', 'description', 'trackIds', 'cover', 'owner', 'origin', 'pinned', 'createdAt', 'updatedAt'];
export const SYNC_ARTIST_FIELDS = ['id', 'name', 'picture', 'followedAt', 'updatedAt'];
// Changing one of these counts as an edit your other devices should get.
const EDIT_FIELDS = ['title', 'artist', 'album', 'liked', 'likedAt', 'inDownloads', 'thumb'];

// Mantify and Mantify DJ use the same account, but each has its own playlists. A playlist made in
// Mantify DJ has an id that starts with "dj-"; that is how each app knows its own.
const DJ_MARK = 'dj-';
const isOurs = (p) => !p.id.startsWith(DJ_MARK);

export const library = reactive({
  ready: false,
  tracks: [], // saved songs, newest first
  playlists: [], // this app's own
  otherPlaylists: [], // made in Mantify DJ: never shown, only kept, so their songs are not cleaned up
  artists: [], // artists you follow, newest first: { id, name, picture, followedAt, updatedAt }
  tombstones: {}, // id -> time it was deleted, so deletions reach your other devices
});

/** Songs seen in search results or playing, but not saved to the library. */
export const transient = reactive({});

const byId = computed(() => new Map(library.tracks.map((t) => [t.id, t])));
export const getSaved = (id) => byId.value.get(id) || null;
export const getTrack = (id) => byId.value.get(id) || transient[id] || null;
export const tracksFor = (ids) => ids.map(getTrack).filter(Boolean);
export const webId = (videoId) => `yt:${videoId}`;

export const likedTracks = computed(() => library.tracks.filter((t) => t.liked).sort((a, b) => (b.likedAt || 0) - (a.likedAt || 0)));
export const downloadedTracks = computed(() =>
  library.tracks.filter((t) => t.inDownloads).sort((a, b) => (b.downloadedAt || b.addedAt) - (a.downloadedAt || a.addedAt)),
);
export const onDeviceCount = computed(() => library.tracks.filter((t) => t.downloaded).length);
/** The songs on this phone, newest first. */
export const phoneTracks = computed(() => library.tracks.filter((t) => t.source === 'phone'));
export const mostPlayed = computed(() => library.tracks.filter((t) => t.playCount > 0).sort((a, b) => b.playCount - a.playCount));

// ---------- change notifications (the account sync listens) ----------
const listeners = new Set();
export const onLibraryChange = (fn) => listeners.add(fn);
function changed() {
  for (const fn of listeners) fn();
}

const pick = (o, keys) => {
  const out = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = k === 'trackIds' ? [...toRaw(o[k])] : toRaw(o[k]);
  return out;
};
const plain = (t) => ({ ...toRaw(t) });
const persistTrack = (t) => db.put('tracks', plain(t));
const persistPlaylist = (pl) => db.put('playlists', { ...toRaw(pl), trackIds: [...toRaw(pl.trackIds)] });
const persistTombstones = () => db.setMeta('tombstones', { ...toRaw(library.tombstones) });

// ---------- catalog items -> tracks ----------
/**
 * A track from a search / playlist result. Names are kept exactly as the catalog labels them:
 * the song title and artist, or for videos the video title and channel name.
 */
export function trackFromItem(v) {
  const isSong = v.kind === 'song';
  const now = Date.now();
  return {
    id: webId(v.id),
    youtubeId: v.id,
    kind: isSong ? 'song' : 'video',
    title: v.title || 'Untitled',
    artist: (isSong ? v.artist : v.channel || v.artist) || 'Unknown artist',
    artists: Array.isArray(v.artists) && v.artists.length ? v.artists.map(({ id, name }) => ({ id, name })) : null,
    album: v.album || '',
    albumId: v.albumId || null,
    duration: v.duration || null,
    explicit: Boolean(v.explicit),
    artUrl: v.cover || v.thumbnail || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    thumb: null,
    color: null,
    source: 'web',
    liked: false,
    likedAt: null,
    inDownloads: false,
    downloadedAt: null,
    addedAt: now,
    updatedAt: now,
    downloaded: false,
    cover: null,
    size: null,
    bitrate: null,
    playCount: 0,
    lastPlayedAt: null,
  };
}

/** Saved track, transient track, or a fresh one for a catalog item. */
export function resolveTrack(x) {
  if (!x) return null;
  if (x.source) {
    const known = getTrack(x.id);
    if (known) return known;
    transient[x.id] = { ...plain(x) };
    return transient[x.id];
  }
  const id = webId(x.id);
  const known = getTrack(id);
  if (known) return known;
  transient[id] = trackFromItem(x);
  return transient[id];
}

/** Makes sure a song is in the library (and stored), then applies patch. Returns the saved record. */
export async function saveTrack(x, patch = {}) {
  const t = resolveTrack(x);
  let rec = getSaved(t.id);
  const now = Date.now();
  if (!rec) {
    library.tracks.unshift({ ...plain(t), ...patch, addedAt: now, updatedAt: now });
    rec = library.tracks[0];
    delete transient[t.id];
    delete library.tombstones[t.id];
  } else {
    Object.assign(rec, patch, { updatedAt: now });
  }
  await persistTrack(rec);
  changed();
  return rec;
}

/** Updates a song. Only real edits (title, like, downloads...) are sent to your other devices. */
export async function updateTrack(id, patch) {
  const rec = getSaved(id);
  if (!rec) {
    if (transient[id]) Object.assign(transient[id], patch);
    return;
  }
  const edit = Object.keys(patch).some((k) => EDIT_FIELDS.includes(k));
  Object.assign(rec, patch, edit ? { updatedAt: Date.now() } : {});
  await persistTrack(rec);
  if (edit) changed();
}

const allPlaylists = () => [...library.playlists, ...library.otherPlaylists];
function setPlaylists(list) {
  list.sort((a, b) => b.createdAt - a.createdAt);
  library.playlists = list.filter(isOurs);
  library.otherPlaylists = list.filter((p) => !isOurs(p));
}
const inAnyPlaylist = (id) => allPlaylists().some((p) => p.trackIds.includes(id));

/** Removes a song from the library once nothing uses it any more. */
async function collect(id) {
  const rec = getSaved(id);
  if (!rec || rec.liked || rec.inDownloads || rec.downloaded || rec.source === 'phone' || inAnyPlaylist(id)) return;
  library.tracks.splice(library.tracks.indexOf(rec), 1);
  transient[id] = { ...plain(rec), cover: null };
  library.tombstones[id] = Date.now();
  forgetCover(id);
  await db.del('tracks', id);
  await persistTombstones();
  changed();
}

export async function toggleLike(x) {
  const t = resolveTrack(x);
  if (t.source === 'remote') throw new Error('This song is only on your other device.');
  const liked = !t.liked;
  const rec = await saveTrack(t, { liked, likedAt: liked ? Date.now() : null });
  if (!liked) await collect(rec.id);
  return liked;
}

export async function markPlayed(id) {
  const t = getSaved(id);
  if (t) await updateTrack(id, { playCount: (t.playCount || 0) + 1, lastPlayedAt: Date.now() });
}

// ---------- files on this device ----------
export async function getAudio(id) {
  const rec = await db.get('audio', id);
  return rec ? rec.blob : null;
}

/** Stores a downloaded song file and puts the song in Downloads. */
export async function storeDownload(x, { blob, cover = null, color = null, bitrate = null, title, artist, album, duration }) {
  const t = resolveTrack(x);
  await db.put('audio', { id: t.id, blob });
  const now = Date.now();
  const patch = {
    downloaded: true,
    inDownloads: true,
    downloadedAt: t.downloadedAt || now,
    size: blob.size,
    bitrate: bitrate ?? t.bitrate,
    ...(cover ? { cover } : {}),
    ...(color ? { color } : {}),
    ...(title ? { title } : {}),
    ...(artist ? { artist } : {}),
    ...(album !== undefined && album !== null ? { album } : {}),
    ...(duration ? { duration } : {}),
  };
  try {
    return await saveTrack(t, patch);
  } catch (e) {
    await db.del('audio', t.id).catch(() => {});
    throw e;
  }
}

/** Adds a song file that was already on the device (Import). */
export async function addDeviceFile({ blob, title, artist, album = '', duration = null, cover = null, color = null, thumb = null }) {
  const now = Date.now();
  const id = uid();
  await db.put('audio', { id, blob });
  const track = {
    id,
    youtubeId: null,
    kind: 'file',
    title: title || 'Untitled',
    artist: artist || 'Unknown artist',
    album,
    duration,
    explicit: false,
    artUrl: null,
    thumb,
    color,
    source: 'device',
    liked: false,
    likedAt: null,
    inDownloads: true,
    downloadedAt: now,
    addedAt: now,
    updatedAt: now,
    downloaded: true,
    cover,
    size: blob.size,
    bitrate: null,
    playCount: 0,
    lastPlayedAt: null,
  };
  try {
    await persistTrack(track);
  } catch (e) {
    await db.del('audio', id).catch(() => {});
    throw e;
  }
  library.tracks.unshift(track);
  changed();
  return library.tracks[0];
}

// ---------- the songs on this phone (Android) ----------
const PHONE_FIELDS = ['title', 'artist', 'album', 'duration', 'modified', 'folder', 'track', 'year', 'genre'];

/** A library song for one song of the phone's list (android/.../LocalMusic.java). */
function phoneTrack(s, fields) {
  const now = Date.now();
  return {
    id: `phone:${s.id}`,
    mediaId: s.id,
    youtubeId: null,
    kind: 'file',
    ...fields,
    artists: null,
    albumId: null,
    explicit: false,
    artUrl: null,
    thumb: null,
    color: null,
    source: 'phone',
    liked: false,
    likedAt: null,
    inDownloads: false,
    downloadedAt: null,
    addedAt: s.added ? s.added * 1000 : now,
    updatedAt: now,
    downloaded: false,
    cover: null,
    size: null,
    bitrate: null,
    playCount: 0,
    lastPlayedAt: null,
  };
}

/**
 * Makes the library's phone songs match the phone: adds new songs, refreshes changed ones and
 * takes out the ones that were deleted. list: [{ id, added, ...fields }] (fields: PHONE_FIELDS).
 * Returns { added, removed }.
 */
export async function setPhoneSongs(list) {
  const have = new Map();
  for (const t of library.tracks) if (t.source === 'phone') have.set(t.id, t);
  const seen = new Set();
  const put = [];
  const fresh = [];
  for (const s of list) {
    const id = `phone:${s.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const fields = {};
    for (const k of PHONE_FIELDS) fields[k] = s[k] ?? null;
    const old = have.get(id);
    if (!old) {
      const t = phoneTrack(s, fields);
      fresh.push(t);
      put.push(t);
    } else if (old.modified !== fields.modified || (fields.genre && old.genre !== fields.genre)) {
      Object.assign(old, fields); // the file changed (new tags, for example)
      put.push(old);
    }
  }
  const gone = [...have.keys()].filter((id) => !seen.has(id));
  if (fresh.length || gone.length) {
    const goneSet = new Set(gone);
    const next = gone.length ? library.tracks.filter((t) => !goneSet.has(t.id)) : [...library.tracks];
    next.push(...fresh);
    library.tracks = next.sort((a, b) => b.addedAt - a.addedAt);
  }
  for (const id of gone) await db.del('tracks', id);
  if (put.length) await db.putMany('tracks', put.map(plain));
  return { added: fresh.length, removed: gone.length };
}

/** Deletes the file from this device only (the song stays in Downloads / your account). */
export async function removeLocalFile(id) {
  await db.del('audio', id);
  const rec = getSaved(id);
  if (rec) await updateTrack(id, { downloaded: false, size: null });
}

/** Takes a song out of Downloads everywhere and deletes the file from this device. */
export async function removeFromDownloads(id) {
  await db.del('audio', id);
  const rec = getSaved(id);
  if (!rec) return;
  await updateTrack(id, { downloaded: false, size: null, inDownloads: false, downloadedAt: null });
  await collect(id);
}

// ---------- covers ----------
const coverUrls = new Map();
function forgetCover(id) {
  const entry = coverUrls.get(id);
  if (entry) URL.revokeObjectURL(entry.url);
  coverUrls.delete(id);
}
/** A phone song's picture, read from its file by the app's engine (none until the engine runs). */
function phoneArtUrl(raw) {
  if (!engine.base) return null;
  return engineUrl(`/api/localart/${raw.mediaId}?v=${raw.modified || 0}`);
}

/** Best picture for a song: the stored cover, then its small synced thumbnail, then the web picture. */
export function coverUrl(track) {
  if (!track) return null;
  const raw = toRaw(track);
  if (raw.source === 'phone' && !raw.thumb) return phoneArtUrl(raw);
  if (raw.cover instanceof Blob) {
    let entry = coverUrls.get(raw.id);
    if (!entry || entry.blob !== raw.cover) {
      if (entry) URL.revokeObjectURL(entry.url);
      entry = { blob: raw.cover, url: URL.createObjectURL(raw.cover) };
      coverUrls.set(raw.id, entry);
    }
    return entry.url;
  }
  return raw.thumb || raw.artUrl || null;
}

/** A bigger picture for large views (falls back to coverUrl if the big one is missing). */
export function bigCoverUrl(track) {
  if (!track) return null;
  const raw = toRaw(track);
  if (raw.source === 'phone' || raw.cover instanceof Blob || raw.thumb) return coverUrl(track);
  return raw.artUrl || null;
}

/** A 16:9 picture for videos (hqdefault always exists; a 16:9 box crops its letterbox bars). */
export function widePictureUrl(track) {
  const raw = track && toRaw(track);
  return raw?.youtubeId ? `https://i.ytimg.com/vi/${raw.youtubeId}/hqdefault.jpg` : null;
}

export const playlistCoverUrl = (pl) => (pl && typeof pl.cover === 'string' ? pl.cover : null);

// ---------- playlists ----------
export const getPlaylist = (id) => library.playlists.find((p) => p.id === id) || null;

export async function createPlaylist(name, items = [], extra = {}) {
  const ids = [];
  for (const x of items) ids.push((await saveTrack(x)).id);
  const now = Date.now();
  const pl = {
    id: uid(),
    name: name?.trim() || `My Playlist #${library.playlists.length + 1}`,
    description: '',
    trackIds: [...new Set(ids)],
    cover: null,
    owner: null, // null = made by you
    origin: null, // { type: 'remote', id } when added from the catalog
    pinned: false,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
  await persistPlaylist(pl);
  library.playlists.unshift(pl);
  changed();
  return library.playlists[0];
}

export async function updatePlaylist(id, patch) {
  const pl = getPlaylist(id);
  if (!pl) return;
  Object.assign(pl, patch, { updatedAt: Date.now() });
  await persistPlaylist(pl);
  changed();
}

export async function deletePlaylist(id) {
  const pl = getPlaylist(id);
  if (!pl) return;
  library.playlists.splice(library.playlists.indexOf(pl), 1);
  library.tombstones[id] = Date.now();
  await db.del('playlists', id);
  await persistTombstones();
  changed();
  for (const t of pl.trackIds) await collect(t);
}

/** Adds songs (saved tracks or catalog items) to a playlist, skipping ones already in it. */
export async function addToPlaylist(id, items) {
  const pl = getPlaylist(id);
  if (!pl) return 0;
  const ids = [];
  for (const x of items) ids.push((await saveTrack(x)).id);
  const fresh = [...new Set(ids)].filter((t) => !pl.trackIds.includes(t));
  if (fresh.length) await updatePlaylist(id, { trackIds: [...pl.trackIds, ...fresh] });
  return fresh.length;
}

export async function removeFromPlaylist(id, trackId) {
  const pl = getPlaylist(id);
  if (!pl) return;
  await updatePlaylist(id, { trackIds: pl.trackIds.filter((t) => t !== trackId) });
  await collect(trackId);
}

export async function movePlaylistTrack(id, from, to) {
  const pl = getPlaylist(id);
  if (!pl || from === to || to < 0 || to >= pl.trackIds.length) return;
  const ids = [...pl.trackIds];
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  await updatePlaylist(id, { trackIds: ids });
}

export const findPlaylistByOrigin = (listId) => library.playlists.find((p) => p.origin?.id === listId) || null;

// ---------- artists you follow ----------
const persistArtists = () => db.setMeta('artists', library.artists.map((a) => ({ ...toRaw(a) })));
export const isFollowing = (id) => library.artists.some((a) => a.id === id);

export async function followArtist({ id, name, picture = null }) {
  if (!id || isFollowing(id)) return;
  const now = Date.now();
  library.artists.unshift({ id, name: name || 'Artist', picture: picture || null, followedAt: now, updatedAt: now });
  delete library.tombstones[id];
  await persistArtists();
  await persistTombstones();
  changed();
}

export async function unfollowArtist(id) {
  const i = library.artists.findIndex((a) => a.id === id);
  if (i < 0) return;
  library.artists.splice(i, 1);
  library.tombstones[id] = Date.now();
  await persistArtists();
  await persistTombstones();
  changed();
}

/** Keeps a followed artist's name and picture up to date (not a change worth syncing). */
export async function refreshArtist(id, { name, picture }) {
  const a = library.artists.find((x) => x.id === id);
  if (!a || (a.name === name && a.picture === picture)) return;
  Object.assign(a, { name: name || a.name, picture: picture || a.picture });
  await persistArtists();
}

// ---------- recently played (this device) ----------
function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export const history = reactive({ items: loadHistory() });
export function recordPlay(track) {
  if (!track) return;
  const entry = { ...pick(track, ['id', 'youtubeId', 'kind', 'title', 'artist', 'artists', 'album', 'albumId', 'duration', 'explicit', 'artUrl', 'thumb', 'color', 'source']), at: Date.now() };
  history.items = [entry, ...history.items.filter((h) => h.id !== entry.id)].slice(0, 100);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.items));
  } catch {}
}
/** Recently played songs that can still be played (catalog songs, or files still on this device), with when. */
export const recentPlays = computed(() =>
  history.items
    .map((h) => ({ at: h.at || null, track: getTrack(h.id) || (h.source === 'web' && h.youtubeId ? { ...trackFromItem({ id: h.youtubeId }), ...h } : null) }))
    .filter((x) => x.track),
);
export const recentlyPlayed = computed(() => recentPlays.value.map((x) => x.track));

// ---------- sync with your account ----------
/** Everything your other devices need to know, without song files or pictures. */
export function snapshot() {
  const tracks = {};
  for (const t of library.tracks) if (t.source !== 'phone') tracks[t.id] = pick(t, SYNC_TRACK_FIELDS);
  const playlists = {};
  for (const p of allPlaylists()) playlists[p.id] = pick(p, SYNC_PLAYLIST_FIELDS);
  const artists = {};
  for (const a of library.artists) artists[a.id] = pick(a, SYNC_ARTIST_FIELDS);
  return { tracks, playlists, artists, tombstones: { ...toRaw(library.tombstones) } };
}

/** True when the two libraries are not the same (so one side needs an update). */
export function libraryDiffers(a, b) {
  for (const kind of ['tracks', 'playlists', 'artists']) {
    const x = a[kind] || {};
    const y = b[kind] || {};
    const xs = Object.keys(x);
    if (xs.length !== Object.keys(y).length) return true;
    for (const id of xs) if (!y[id] || y[id].updatedAt !== x[id].updatedAt) return true;
  }
  const ta = a.tombstones || {};
  const tb = b.tombstones || {};
  if (Object.keys(ta).length !== Object.keys(tb).length) return true;
  return Object.keys(ta).some((id) => ta[id] !== tb[id]);
}

/** Merges the account's library into this device: for each song and playlist the newest change wins. */
export async function mergeRemote(remote) {
  const tomb = { ...toRaw(library.tombstones) };
  for (const [id, ts] of Object.entries(remote.tombstones || {})) tomb[id] = Math.max(tomb[id] || 0, Number(ts) || 0);
  const cutoff = Date.now() - 180 * 86400e3;
  for (const id of Object.keys(tomb)) if (tomb[id] < cutoff) delete tomb[id];

  // playlists first: a song a playlist still uses is never deleted
  const keepPlaylists = [];
  const putPlaylists = [];
  const delPlaylists = [];
  const localPl = new Map(allPlaylists().map((p) => [p.id, p]));
  const plIds = new Set([...localPl.keys(), ...Object.keys(remote.playlists || {})]);
  for (const id of plIds) {
    const l = localPl.get(id);
    const r = remote.playlists?.[id];
    const newest = Math.max(l?.updatedAt || 0, r?.updatedAt || 0);
    if ((tomb[id] || 0) >= newest) {
      if (l) delPlaylists.push(id);
      continue;
    }
    if (l && (!r || l.updatedAt >= r.updatedAt)) keepPlaylists.push(l);
    else {
      const next = l ? Object.assign(l, pick(r, SYNC_PLAYLIST_FIELDS)) : { ...pick(r, SYNC_PLAYLIST_FIELDS) };
      next.trackIds ||= [];
      keepPlaylists.push(next);
      putPlaylists.push(next);
    }
    delete tomb[id];
  }
  const used = new Set(keepPlaylists.flatMap((p) => p.trackIds));

  const keepTracks = [];
  const putTracks = [];
  const delTracks = [];
  const localTr = new Map(library.tracks.map((t) => [t.id, t]));
  const trIds = new Set([...localTr.keys(), ...Object.keys(remote.tracks || {})]);
  for (const id of trIds) {
    const l = localTr.get(id);
    const r = remote.tracks?.[id];
    const newest = Math.max(l?.updatedAt || 0, r?.updatedAt || 0);
    if ((tomb[id] || 0) >= newest && !used.has(id) && !l?.downloaded) {
      if (l) delTracks.push(id);
      continue;
    }
    let rec;
    if (l && (!r || l.updatedAt >= r.updatedAt)) rec = l;
    else if (l) {
      rec = Object.assign(l, pick(r, SYNC_TRACK_FIELDS));
      putTracks.push(rec);
    } else {
      rec = { ...pick(r, SYNC_TRACK_FIELDS), downloaded: false, cover: null, size: null, playCount: 0, lastPlayedAt: null };
      putTracks.push(rec);
    }
    if ((tomb[id] || 0) >= newest) {
      // Deleted elsewhere but still needed here: bring it back everywhere.
      rec.updatedAt = Date.now();
      if (!putTracks.includes(rec)) putTracks.push(rec);
    }
    delete tomb[id];
    keepTracks.push(rec);
  }

  // artists you follow: newest change wins, an unfollow wins over an older follow
  const keepArtists = [];
  const localAr = new Map(library.artists.map((a) => [a.id, a]));
  for (const id of new Set([...localAr.keys(), ...Object.keys(remote.artists || {})])) {
    const l = localAr.get(id);
    const r = remote.artists?.[id];
    const newest = Math.max(l?.updatedAt || 0, r?.updatedAt || 0);
    if ((tomb[id] || 0) >= newest) continue;
    keepArtists.push(l && (!r || l.updatedAt >= r.updatedAt) ? l : { ...pick(r, SYNC_ARTIST_FIELDS) });
    delete tomb[id];
  }

  setPlaylists(keepPlaylists);
  library.tracks = keepTracks.sort((a, b) => b.addedAt - a.addedAt);
  library.artists = keepArtists.sort((a, b) => (b.followedAt || 0) - (a.followedAt || 0));
  library.tombstones = tomb;
  await persistArtists();
  for (const id of delTracks) {
    forgetCover(id);
    await db.del('tracks', id);
    await db.del('audio', id);
  }
  for (const id of delPlaylists) await db.del('playlists', id);
  if (putTracks.length) await db.putMany('tracks', putTracks.map(plain));
  if (putPlaylists.length) await db.putMany('playlists', putPlaylists.map((p) => ({ ...toRaw(p), trackIds: [...toRaw(p.trackIds)] })));
  await persistTombstones();
}

// ---------- start-up ----------
function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => resolve(null);
    r.readAsDataURL(blob);
  });
}

/** One-time upgrade of libraries made by the first version of Mantify. */
async function migrate() {
  if ((await db.getMeta('schema')) >= SCHEMA) return;
  const [tracks, playlists] = await Promise.all([db.getAll('tracks'), db.getAll('playlists')]);
  const idMap = {};
  const done = new Set();
  for (const t of tracks.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0))) {
    if (t.downloaded !== undefined) {
      done.add(t.id);
      continue;
    }
    const newId = t.youtubeId ? webId(t.youtubeId) : t.id;
    idMap[t.id] = newId;
    const audio = newId !== t.id ? await db.get('audio', t.id) : null;
    if (newId !== t.id) {
      await db.del('tracks', t.id);
      await db.del('audio', t.id);
    }
    if (done.has(newId)) continue; // the same song downloaded twice
    const rec = {
      ...t,
      id: newId,
      kind: t.youtubeId ? 'song' : 'file',
      source: t.youtubeId ? 'web' : 'device',
      artUrl: t.youtubeId ? `https://i.ytimg.com/vi/${t.youtubeId}/mqdefault.jpg` : null,
      thumb: null,
      explicit: false,
      inDownloads: true,
      downloaded: true,
      downloadedAt: t.addedAt || Date.now(),
      updatedAt: t.addedAt || Date.now(),
    };
    if (audio) await db.put('audio', { id: newId, blob: audio.blob });
    await db.put('tracks', rec);
    done.add(newId);
  }
  for (const p of playlists) {
    const cover = p.cover instanceof Blob ? await blobToDataUrl(p.cover) : p.cover || null;
    await db.put('playlists', {
      ...p,
      trackIds: [...new Set((p.trackIds || []).map((id) => idMap[id] || id))],
      cover,
      owner: p.owner ?? null,
      origin: p.origin ?? null,
      pinned: Boolean(p.pinned),
      updatedAt: p.updatedAt || p.createdAt || Date.now(),
    });
  }
  // The saved play queue still uses the old ids.
  try {
    const s = JSON.parse(localStorage.getItem('mantify.player') || '{}');
    const remap = (list) => (Array.isArray(list) ? list.map((id) => idMap[id] || id) : list);
    s.queue = remap(s.queue);
    s.original = remap(s.original);
    localStorage.setItem('mantify.player', JSON.stringify(s));
  } catch {}
  localStorage.removeItem('mantify.downloads');
  localStorage.removeItem('mantify.selection');
  await db.setMeta('schema', SCHEMA);
}

export async function initLibrary() {
  await migrate();
  const [tracks, playlists, tombstones, audioKeys, artists] = await Promise.all([
    db.getAll('tracks'),
    db.getAll('playlists'),
    db.getMeta('tombstones'),
    db.getAllKeys('audio'),
    db.getMeta('artists'),
  ]);
  // Keep the "on this device" flag honest (files can be cleared by the browser).
  const files = new Set(audioKeys);
  const fix = [];
  for (const t of tracks) {
    const has = files.has(t.id);
    if (Boolean(t.downloaded) !== has) {
      t.downloaded = has;
      fix.push(t);
    }
  }
  if (fix.length) await db.putMany('tracks', fix);
  library.tracks = tracks.sort((a, b) => b.addedAt - a.addedAt);
  setPlaylists(playlists);
  library.artists = Array.isArray(artists) ? artists : [];
  library.tombstones = tombstones || {};
  library.ready = true;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

/** Empties the library on this device (used when logging out). */
export async function clearLibrary() {
  await Promise.all(['tracks', 'audio', 'playlists'].map((s) => db.clear(s)));
  await db.setMeta('tombstones', {});
  await db.setMeta('artists', []);
  for (const id of [...coverUrls.keys()]) forgetCover(id);
  library.tracks = [];
  library.playlists = [];
  library.otherPlaylists = [];
  library.artists = [];
  library.tombstones = {};
  history.items = [];
  localStorage.removeItem(HISTORY_KEY);
}

// User actions shared by many screens: song and playlist menus, playlist dialogs, downloads,
// importing files, videos, and logging out.
import { router } from '../router.js';
import {
  library,
  getTrack,
  getPlaylist,
  getAudio,
  addDeviceFile,
  toggleLike,
  saveTrack,
  updateTrack,
  createPlaylist,
  updatePlaylist,
  deletePlaylist,
  addToPlaylist,
  removeFromPlaylist,
  movePlaylistTrack,
  removeFromDownloads,
  removeLocalFile,
  resolveTrack,
  findPlaylistByOrigin,
  clearLibrary,
  tracksFor,
  isFollowing,
  webId,
} from './library.js';
import { getAlbumPage, getArtistPage, getRemotePlaylist } from './catalog.js';
import { playWithSimilar, startRadio } from './radio.js';
import { toggleFollow } from './artists.js';
import { player, playList, playTracks, playVideos, playNext, addToQueue, forgetTrack, resetPlayer, toggle, hasVideo, currentTrack, setVideoMode } from './player.js';
import { downloadTracks, downloadStatus, cancelDownload, cancelAll } from './downloads.js';
import { account, isLoggedIn, sync, endSession, deleteFromCloud } from './account.js';
import { openMenu, toast, promptForm, confirmDialog, pickPlaylist } from './ui.js';
import { id3Size, parseID3 } from '../lib/id3.js';
import { audioDuration, processCover, saveToDevice, safeFilename, imageDataUrl } from '../lib/media.js';
import { plural } from '../lib/format.js';
import { googleSignedOut } from '../lib/google.js';

// ---------- songs ----------
export async function likeTrack(x) {
  const liked = await toggleLike(x);
  toast(liked ? 'Added to Liked Songs' : 'Removed from Liked Songs');
}

export function downloadTrack(x) {
  return downloadTracks([x]);
}

/** Takes a song out of Downloads (this device and your account). */
export async function removeDownload(x) {
  const t = resolveTrack(x);
  cancelDownload(t.id);
  if (t.source === 'device') {
    // An imported file has no other copy: removing it deletes the song.
    const ok = await confirmDialog({
      title: 'Delete this song?',
      message: `“${t.title}” was imported from a device, so removing the download deletes it from Mantify${isLoggedIn.value ? ' and your account' : ''}.`,
      confirmText: 'Delete',
      danger: true,
    });
    if (!ok) return;
    forgetTrack(t.id);
    for (const pl of library.playlists) if (pl.trackIds.includes(t.id)) await removeFromPlaylist(pl.id, t.id);
    if (t.liked) await toggleLike(t);
  }
  await removeFromDownloads(t.id);
  await deleteFromCloud(t.id);
  toast('Removed from Downloads');
}

export async function saveTrackToDevice(track) {
  const blob = await getAudio(track.id);
  if (!blob) return toast('Download the song first.');
  toast('Saving to your device…');
  saveToDevice(blob, `${safeFilename(`${track.artist} - ${track.title}`)}.mp3`);
}

export async function shareTrack(track) {
  const blob = await getAudio(track.id);
  if (!blob) return;
  const file = new File([blob], `${safeFilename(`${track.artist} - ${track.title}`)}.mp3`, { type: blob.type || 'audio/mpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: track.title }).catch(() => {});
  else saveToDevice(blob, file.name);
}

export async function editTrack(x) {
  const track = resolveTrack(x);
  const v = await promptForm({
    title: 'Edit details',
    confirmText: 'Save',
    fields: [
      { key: 'title', label: 'Title', value: track.title },
      { key: 'artist', label: 'Artist', value: track.artist },
      { key: 'album', label: 'Album', value: track.album || '', placeholder: 'Optional' },
    ],
  });
  if (!v) return;
  const patch = { title: v.title.trim() || track.title, artist: v.artist.trim() || track.artist, album: v.album.trim() };
  if (library.tracks.some((t) => t.id === track.id)) await updateTrack(track.id, patch);
  else await saveTrack(track, patch);
}

/** Opens Mantify's video player for a song (and the songs after it). */
export function openVideo(x, list = null, context = null) {
  const items = list && list.length ? list : [x];
  const start = Math.max(0, items.indexOf(x));
  const t = resolveTrack(x);
  if (!hasVideo(t)) return toast('This song has no video.');
  const cur = currentTrack.value;
  if (cur && cur.id === t.id) {
    if (!player.video) setVideoMode(true);
  } else {
    playVideos(items, start, context || { type: 'video', name: 'Videos' });
  }
  router.push(`/video/${t.youtubeId}`);
}

export function openTrackMenu(event, x, { playlistId = null, index = -1, list = null, context = null } = {}) {
  const track = resolveTrack(x);
  const pl = playlistId ? getPlaylist(playlistId) : null;
  const dl = downloadStatus(track.id);
  const saved = library.tracks.some((t) => t.id === track.id);
  openMenu(
    event,
    [
      { label: 'Add to playlist', icon: 'plus', run: () => pickPlaylist([track]) },
      pl && { label: 'Remove from this playlist', icon: 'trash', run: () => removeFromPlaylist(pl.id, track.id) },
      { label: track.liked ? 'Remove from your Liked Songs' : 'Save to your Liked Songs', icon: track.liked ? 'check-circle-fill' : 'plus-circle', run: () => likeTrack(track) },
      { label: 'Add to queue', icon: 'queue', run: () => (addToQueue([track]), toast('Added to queue')) },
      { label: 'Play next', icon: 'play-next', run: () => (playNext([track]), toast('Will play next')) },
      { divider: true },
      dl.state === 'done' || (track.inDownloads && dl.state === 'none')
        ? { label: 'Remove download', icon: 'download-done', run: () => removeDownload(track) }
        : dl.state === 'queued' || dl.state === 'working'
          ? { label: 'Cancel download', icon: 'close', run: () => cancelDownload(track.id) }
          : track.youtubeId && { label: 'Download', icon: 'download-circle', run: () => downloadTrack(track) },
      hasVideo(track) && { label: 'Watch video', icon: 'video', run: () => openVideo(track, list, context) },
      track.youtubeId && { label: 'Go to song radio', icon: 'radio', run: () => startRadio(track) },
      (track.artists?.length || (track.artist && track.youtubeId)) && { label: 'Go to artist', icon: 'user', run: () => goToArtist(track) },
      track.albumId && { label: 'Go to album', icon: 'album', run: () => router.push(`/album/${track.albumId}`) },
      dl.state === 'done' && { label: 'Save MP3 to this device', icon: 'download', run: () => saveTrackToDevice(track) },
      dl.state === 'done' && navigator.canShare && { label: 'Share', icon: 'share', run: () => shareTrack(track) },
      saved && { label: 'Edit details', icon: 'edit', run: () => editTrack(track) },
      pl && index > 0 && { label: 'Move up', icon: 'arrow-up', run: () => movePlaylistTrack(pl.id, index, index - 1) },
      pl && index >= 0 && index < pl.trackIds.length - 1 && { label: 'Move down', icon: 'arrow-down', run: () => movePlaylistTrack(pl.id, index, index + 1) },
    ],
    { title: track.title, subtitle: track.artist, track },
  );
}

// ---------- playlists ----------
export async function newPlaylist(items = [], { navigate = true } = {}) {
  const v = await promptForm({
    title: 'Create playlist',
    confirmText: 'Create',
    fields: [
      { key: 'name', label: 'Name', value: '', placeholder: `My Playlist #${library.playlists.length + 1}` },
      { key: 'description', label: 'Description', value: '', placeholder: 'Add an optional description', multiline: true },
    ],
  });
  if (!v) return null;
  const pl = await createPlaylist(v.name, items);
  if (v.description.trim()) await updatePlaylist(pl.id, { description: v.description.trim() });
  toast(items.length ? `Added to ${pl.name}` : `Created “${pl.name}”`);
  if (navigate) router.push(`/playlist/${pl.id}`);
  return pl;
}

export async function editPlaylist(pl) {
  const v = await promptForm({
    title: 'Edit details',
    confirmText: 'Save',
    fields: [
      { key: 'name', label: 'Name', value: pl.name },
      { key: 'description', label: 'Description', value: pl.description || '', placeholder: 'Add an optional description', multiline: true },
    ],
  });
  if (v) await updatePlaylist(pl.id, { name: v.name.trim() || pl.name, description: v.description.trim() });
}

function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files || [])]);
    input.click();
  });
}

export async function changePlaylistCover(pl) {
  const [file] = await pickFile('image/*');
  if (!file) return;
  const cover = await imageDataUrl(file, 320, 0.8);
  if (!cover) return toast('That image could not be used.');
  await updatePlaylist(pl.id, { cover });
}

export async function removePlaylist(pl) {
  const ok = await confirmDialog({
    title: 'Delete from Your Library?',
    message: `This will delete “${pl.name}” from Your Library${isLoggedIn.value ? ' and your account' : ''}. Downloaded songs stay in Downloads.`,
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  await deletePlaylist(pl.id);
  toast('Removed from Your Library');
  if (router.currentRoute.value.params.id === pl.id) router.push('/');
}

/** Downloads every song of a list (playlist, Liked Songs...). */
export function downloadAll(tracks) {
  const todo = tracks.filter((t) => t.youtubeId || t.inDownloads);
  if (!todo.length) return toast('Nothing to download here.');
  downloadTracks(todo);
}

/** Removes the downloads of every song of a list. */
export async function removeAllDownloads(tracks, name = 'these songs') {
  const list = tracks.filter((t) => t.inDownloads && t.source !== 'device');
  if (!list.length) return;
  const ok = await confirmDialog({
    title: 'Remove from Downloads?',
    message: `You won't be able to play ${name} offline any more. You can still stream ${list.length === 1 ? 'it' : 'them'}.`,
    confirmText: 'Remove',
    danger: true,
  });
  if (!ok) return;
  for (const t of list) {
    cancelDownload(t.id);
    await removeFromDownloads(t.id);
    await deleteFromCloud(t.id);
  }
  toast(`${plural(list.length, 'song')} removed from Downloads`);
}

export function openPlaylistMenu(event, pl) {
  const tracks = tracksFor(pl.trackIds);
  const allDown = tracks.length && tracks.every((t) => t.downloaded);
  openMenu(
    event,
    [
      { label: 'Play', icon: 'play', run: () => playList(pl.trackIds, 0, { type: 'playlist', id: pl.id, name: pl.name }) },
      { label: 'Add to queue', icon: 'queue', run: () => (addToQueue(tracks), toast('Added to queue')) },
      allDown
        ? { label: 'Remove download', icon: 'download-done', run: () => removeAllDownloads(tracks, `“${pl.name}”`) }
        : tracks.length && { label: 'Download', icon: 'download-circle', run: () => downloadAll(tracks) },
      { divider: true },
      { label: 'Edit details', icon: 'edit', run: () => editPlaylist(pl) },
      { label: 'Change cover image', icon: 'image', run: () => changePlaylistCover(pl) },
      pl.cover && { label: 'Remove cover image', icon: 'close', run: () => updatePlaylist(pl.id, { cover: null }) },
      { label: pl.pinned ? 'Unpin playlist' : 'Pin playlist', icon: 'pin', run: () => updatePlaylist(pl.id, { pinned: !pl.pinned }) },
      { divider: true },
      { label: 'Delete', icon: 'trash', danger: true, run: () => removePlaylist(pl) },
    ],
    { title: pl.name, subtitle: 'Playlist', playlist: pl },
  );
}

/** Adds a catalog playlist to Your Library (its songs stream until you download them). */
export async function saveRemotePlaylist(remote) {
  const existing = findPlaylistByOrigin(remote.id);
  if (existing) return existing;
  const pl = await createPlaylist(remote.title, remote.items, {
    owner: remote.owner || 'Mantify',
    origin: { type: 'remote', id: remote.id },
    description: remote.description || '',
  });
  toast('Added to Your Library');
  return pl;
}

/** Adds an album, single or EP to Your Library as a playlist (its songs stream until downloaded). */
export async function saveAlbum(album) {
  const existing = findPlaylistByOrigin(album.id);
  if (existing) return existing;
  const page = album.items ? album : await getAlbumPage(album.id);
  const pl = await createPlaylist(page.title, page.items, {
    owner: page.artist || '',
    origin: { type: 'album', id: page.id },
    description: [page.label, page.year].filter(Boolean).join(' • '),
  });
  toast('Added to Your Library');
  return pl;
}

/** Removes a saved album or catalog playlist from Your Library. */
export async function unsaveOrigin(id) {
  const pl = findPlaylistByOrigin(id);
  if (!pl) return;
  await deletePlaylist(pl.id);
  toast('Removed from Your Library');
}

// ---------- catalog items (search results, artist and album pages) ----------
/** Plays an album, single or EP from the start. */
export async function playAlbum(id, startIndex = 0) {
  try {
    const page = await getAlbumPage(id);
    if (!page.items.length) return toast('Nothing to play here.');
    playTracks(page.items, startIndex, { type: 'album', id, name: page.title });
  } catch (e) {
    toast(e.message);
  }
}

/** Plays an artist's popular songs, then more of their songs (Autoplay carries on after that). */
export async function playArtist(id, startIndex = 0) {
  try {
    const page = await getArtistPage(id);
    if (!page.topSongs?.length) return toast('Nothing to play here.');
    const ctx = { type: 'artist', id, name: page.name };
    playTracks(page.topSongs, startIndex, ctx);
    if (!page.topSongsList) return;
    const more = await getRemotePlaylist(page.topSongsList).catch(() => null);
    if (!more?.items?.length || player.context?.type !== 'artist' || player.context.id !== id) return;
    const have = new Set(player.queue);
    const rest = more.items.filter((x) => !have.has(webId(x.id))).slice(0, 60);
    if (rest.length) addToQueue(rest);
  } catch (e) {
    toast(e.message);
  }
}

/** Plays a catalog playlist. */
export async function playRemote(id) {
  try {
    const remote = await getRemotePlaylist(id);
    if (!remote.items.length) return toast('This playlist is empty.');
    playTracks(remote.items, 0, { type: 'remote', id, name: remote.title });
  } catch (e) {
    toast(e.message);
  }
}

/** True when this item (song, video, album, artist or playlist) is what is playing now. */
export function isItemPlaying(item) {
  if (!item || !player.playing) return false;
  if (item.kind === 'song' || item.kind === 'video') return currentTrack.value?.youtubeId === item.id;
  const type = { album: 'album', artist: 'artist', playlist: 'remote' }[item.kind];
  return player.context?.type === type && player.context.id === item.id;
}

/** True when this item is loaded in the player (playing or paused). */
function isItemLoaded(item) {
  if (item.kind === 'song' || item.kind === 'video') return currentTrack.value?.youtubeId === item.id;
  const type = { album: 'album', artist: 'artist', playlist: 'remote' }[item.kind];
  return Boolean(currentTrack.value) && player.context?.type === type && player.context.id === item.id;
}

/** The play button of an item: pause/resume if it is loaded, otherwise play it (songs bring similar songs). */
export function playItem(item) {
  if (!item) return;
  if (isItemLoaded(item)) return toggle();
  if (item.kind === 'song' || item.kind === 'video') return playWithSimilar(item);
  if (item.kind === 'album') return playAlbum(item.id);
  if (item.kind === 'artist') return playArtist(item.id);
  if (item.kind === 'playlist') return playRemote(item.id);
}

/** Opening an item: songs play (with similar songs after), videos open in the video player. */
export function openItem(item) {
  if (!item) return;
  if (item.kind === 'song') return isItemLoaded(item) ? toggle() : playWithSimilar(item);
  if (item.kind === 'video') {
    if (!isItemLoaded(item)) playWithSimilar(item, { video: true });
    else if (!player.video) setVideoMode(true);
    return router.push(`/video/${item.id}`);
  }
  if (item.kind === 'album') return router.push(`/album/${item.id}`);
  if (item.kind === 'artist') return router.push(`/artist/${item.id}`);
  if (item.kind === 'playlist') return router.push(`/list/${item.id}`);
}

/** Goes to a song's artist (by id when known, otherwise by searching the name). */
export function goToArtist(x) {
  const a = (x.artists || []).find((a) => /^UC[\w-]{22}$/.test(a.id || ''));
  if (a) return router.push(`/artist/${a.id}`);
  const name = String(x.artist || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0];
  if (name) router.push({ name: 'search', query: { q: name } });
}

/** The menu of an album, artist or catalog playlist. */
export function openItemMenu(event, item) {
  if (item.kind === 'song' || item.kind === 'video') return openTrackMenu(event, item);
  const saved = !!findPlaylistByOrigin(item.id);
  const following = item.kind === 'artist' && isFollowing(item.id);
  openMenu(
    event,
    [
      { label: 'Play', icon: 'play', run: () => playItem(item) },
      item.kind === 'artist' && { label: following ? 'Unfollow' : 'Follow', icon: following ? 'check' : 'user', run: () => toggleFollow({ id: item.id, name: item.name || item.title, picture: item.thumbnail }) },
      item.kind === 'album' && { label: saved ? 'Remove from Your Library' : 'Add to Your Library', icon: saved ? 'check-circle-fill' : 'plus-circle', run: () => (saved ? unsaveOrigin(item.id) : saveAlbum(item)) },
      item.kind === 'playlist' && {
        label: saved ? 'Remove from Your Library' : 'Add to Your Library',
        icon: saved ? 'check-circle-fill' : 'plus-circle',
        run: async () => (saved ? unsaveOrigin(item.id) : saveRemotePlaylist(await getRemotePlaylist(item.id))),
      },
      item.kind !== 'artist' && item.artists?.some((a) => a.id) && { label: 'Go to artist', icon: 'user', run: () => goToArtist(item) },
      item.kind !== 'artist' && { label: 'Open', icon: 'arrow-right', run: () => openItem(item) },
    ],
    { title: item.title || item.name, subtitle: item.label || item.subtitle || '' },
  );
}

// ---------- import songs already on the device ----------
export async function importFromDevice() {
  const files = await pickFile('audio/*,.mp3,.m4a,.aac,.ogg,.wav,.flac,.opus', true);
  if (!files.length) return;
  toast(`Importing ${plural(files.length, 'song')}…`);
  let ok = 0;
  for (const file of files) {
    try {
      let tags = {};
      const size = id3Size(await file.slice(0, 10).arrayBuffer());
      if (size) tags = parseID3(await file.slice(0, size).arrayBuffer());
      const { cover, color } = await processCover(tags.picture);
      const blob = new Blob([file], { type: file.type || 'audio/mpeg' });
      await addDeviceFile({
        blob,
        title: tags.title || file.name.replace(/\.[^.]+$/, ''),
        artist: tags.artist || 'Unknown artist',
        album: tags.album || '',
        duration: await audioDuration(blob),
        cover,
        color,
        thumb: await imageDataUrl(cover, 120, 0.7),
      });
      ok++;
    } catch (e) {
      console.error(e);
      if (e.name === 'QuotaExceededError') {
        toast('Out of storage space.');
        break;
      }
    }
  }
  toast(`Imported ${ok} of ${plural(files.length, 'song')}`);
  if (ok && isLoggedIn.value) sync();
}

// ---------- playing ----------
export function playContext(tracks, index, context) {
  playTracks(tracks, index, context);
}

export const isContextPlaying = (type, id = null) =>
  player.playing && player.context && player.context.type === type && (id == null || player.context.id === id);

/** Play / pause button of a page or card: resumes if this list is already playing. */
export function playOrPause(tracks, context, startIndex = 0) {
  if (player.context?.type === context.type && (context.id == null || player.context.id === context.id) && currentTrack.value) return toggle();
  if (tracks.length) playTracks(tracks, startIndex, context);
}

// ---------- account ----------
export async function logout() {
  const pending = account.status === 'offline' || account.status === 'error';
  const ok = await confirmDialog({
    title: 'Sign out?',
    message:
      'Your playlists, Liked Songs and Downloads are saved in your account. They will be removed from this device until you sign in again with the same email.' +
      (pending ? ' Some changes have not reached your account yet and will be lost.' : ''),
    confirmText: 'Sign out',
  });
  if (!ok) return;
  try {
    await sync();
  } catch {}
  cancelAll();
  resetPlayer();
  await endSession();
  googleSignedOut();
  await clearLibrary();
  router.push('/');
  toast('Signed out');
}

export { tracksFor, getTrack };

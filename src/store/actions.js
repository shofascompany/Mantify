// User actions shared by many screens: song/playlist menus, playlist dialogs, importing files.
import { router } from '../router.js';
import {
  library,
  getPlaylist,
  getAudio,
  addTrack,
  toggleLike,
  updateTrack,
  deleteTrack,
  createPlaylist,
  updatePlaylist,
  deletePlaylist,
  removeFromPlaylist,
  movePlaylistTrack,
  tracksFor,
} from './library.js';
import { player, playList, playNext, addToQueue, forgetTrack } from './player.js';
import { openMenu, toast, promptForm, confirmDialog, pickPlaylist } from './ui.js';
import { id3Size, parseID3 } from '../lib/id3.js';
import { audioDuration, processCover, saveToDevice, safeFilename } from '../lib/media.js';

export async function likeTrack(track) {
  const liked = await toggleLike(track.id);
  toast(liked ? 'Added to Liked Songs' : 'Removed from Liked Songs');
}

export async function saveTrackToDevice(track) {
  const blob = await getAudio(track.id);
  if (!blob) return toast("This song's file is missing.");
  saveToDevice(blob, `${safeFilename(`${track.artist} - ${track.title}`)}.mp3`);
  toast('Saving to your device…');
}

export async function shareTrack(track) {
  const blob = await getAudio(track.id);
  if (!blob) return;
  const file = new File([blob], `${safeFilename(`${track.artist} - ${track.title}`)}.mp3`, { type: 'audio/mpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: track.title }).catch(() => {});
  } else {
    saveToDevice(blob, file.name);
  }
}

export async function editTrack(track) {
  const v = await promptForm({
    title: 'Edit song details',
    confirmText: 'Save',
    fields: [
      { key: 'title', label: 'Title', value: track.title },
      { key: 'artist', label: 'Artist', value: track.artist },
      { key: 'album', label: 'Album', value: track.album || '', placeholder: 'Optional' },
    ],
  });
  if (v) await updateTrack(track.id, { title: v.title.trim() || track.title, artist: v.artist.trim() || track.artist, album: v.album.trim() });
}

export async function removeTrack(track) {
  const ok = await confirmDialog({
    title: 'Delete from library?',
    message: `“${track.title}” will be removed from Mantify and all your playlists. Copies saved in your phone's Downloads are not touched.`,
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  forgetTrack(track.id);
  await deleteTrack(track.id);
  toast('Deleted from your library');
}

export function openTrackMenu(event, track, { playlistId = null, index = -1 } = {}) {
  const pl = playlistId ? getPlaylist(playlistId) : null;
  openMenu(
    event,
    [
      { label: 'Play next', icon: 'play-next', run: () => (playNext([track.id]), toast('Will play next')) },
      { label: 'Add to queue', icon: 'queue', run: () => (addToQueue([track.id]), toast('Added to queue')) },
      { label: 'Add to playlist', icon: 'plus', run: () => pickPlaylist([track.id]) },
      { label: track.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs', icon: track.liked ? 'heart-fill' : 'heart', run: () => likeTrack(track) },
      pl && { label: 'Remove from this playlist', icon: 'minus', run: () => removeFromPlaylist(pl.id, track.id) },
      pl && index > 0 && { label: 'Move up', icon: 'arrow-up', run: () => movePlaylistTrack(pl.id, index, index - 1) },
      pl && index >= 0 && index < pl.trackIds.length - 1 && { label: 'Move down', icon: 'arrow-down', run: () => movePlaylistTrack(pl.id, index, index + 1) },
      { divider: true },
      { label: 'Save to phone', icon: 'download', run: () => saveTrackToDevice(track) },
      navigator.canShare && { label: 'Share', icon: 'share', run: () => shareTrack(track) },
      { label: 'Edit details', icon: 'edit', run: () => editTrack(track) },
      track.youtubeId && { label: 'Open on YouTube', icon: 'external', run: () => window.open(`https://www.youtube.com/watch?v=${track.youtubeId}`, '_blank', 'noopener') },
      { label: 'Delete from library', icon: 'trash', danger: true, run: () => removeTrack(track) },
    ],
    { title: track.title, subtitle: track.artist, track },
  );
}

// ----- playlists -----
export async function newPlaylist(trackIds = [], { navigate = true } = {}) {
  const v = await promptForm({
    title: 'Create playlist',
    confirmText: 'Create',
    fields: [
      { key: 'name', label: 'Name', value: '', placeholder: `My Playlist #${library.playlists.length + 1}` },
      { key: 'description', label: 'Description', value: '', placeholder: 'Add an optional description', multiline: true },
    ],
  });
  if (!v) return null;
  const pl = await createPlaylist(v.name, trackIds);
  if (v.description.trim()) await updatePlaylist(pl.id, { description: v.description.trim() });
  toast(`Created “${pl.name}”`);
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
  const { cover } = await processCover(file, 600);
  if (!cover) return toast('That image could not be used.');
  await updatePlaylist(pl.id, { cover });
}

export async function removePlaylist(pl) {
  const ok = await confirmDialog({
    title: 'Delete playlist?',
    message: `“${pl.name}” will be deleted. The songs stay in your library.`,
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  await deletePlaylist(pl.id);
  toast('Playlist deleted');
  if (router.currentRoute.value.params.id === pl.id) router.push('/library');
}

export function openPlaylistMenu(event, pl) {
  openMenu(
    event,
    [
      { label: 'Play', icon: 'play', run: () => playList(pl.trackIds, 0, { type: 'playlist', id: pl.id, name: pl.name }) },
      { label: 'Add to queue', icon: 'queue', run: () => (addToQueue(pl.trackIds), toast('Added to queue')) },
      { label: 'Edit details', icon: 'edit', run: () => editPlaylist(pl) },
      { label: 'Change cover image', icon: 'image', run: () => changePlaylistCover(pl) },
      pl.cover && { label: 'Remove cover image', icon: 'close', run: () => updatePlaylist(pl.id, { cover: null }) },
      { divider: true },
      { label: 'Delete playlist', icon: 'trash', danger: true, run: () => removePlaylist(pl) },
    ],
    { title: pl.name, subtitle: 'Playlist', playlist: pl },
  );
}

// ----- import songs already on the device -----
export async function importFromDevice() {
  const files = await pickFile('audio/*,.mp3,.m4a,.aac,.ogg,.wav,.flac,.opus', true);
  if (!files.length) return;
  toast(`Importing ${files.length} song${files.length > 1 ? 's' : ''}…`);
  let ok = 0;
  for (const file of files) {
    try {
      let tags = {};
      const size = id3Size(await file.slice(0, 10).arrayBuffer());
      if (size) tags = parseID3(await file.slice(0, size).arrayBuffer());
      const { cover, color } = await processCover(tags.picture);
      const blob = new Blob([file], { type: file.type || 'audio/mpeg' });
      await addTrack({
        blob,
        title: tags.title || file.name.replace(/\.[^.]+$/, ''),
        artist: tags.artist || 'Unknown artist',
        album: tags.album || '',
        duration: await audioDuration(blob),
        cover,
        color,
        source: 'device',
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
  toast(`Imported ${ok} of ${files.length} song${files.length > 1 ? 's' : ''}`);
}

export function playContext(tracks, index, context) {
  playList(tracks.map((t) => t.id), index, context);
}

export const isContextPlaying = (type, id = null) =>
  player.playing && player.context && player.context.type === type && (id == null || player.context.id === id);

export { tracksFor };

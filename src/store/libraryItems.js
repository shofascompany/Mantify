// What "Your Library" lists (the sidebar on a computer, the Library page on phones): Liked Songs,
// Downloads, the songs on this phone (Android), your playlists, saved albums and the artists you
// follow, with the chosen filter and order.
import { computed } from 'vue';
import { library, likedTracks, downloadedTracks, phoneTracks, tracksFor } from './library.js';
import { phoneMusic } from './phoneMusic.js';
import { settings } from './settings.js';
import { isLoggedIn, account } from './account.js';
import { plural } from '../lib/format.js';

export const LIBRARY_FILTERS = [
  ['playlists', 'Playlists'],
  ['artists', 'Artists'],
  ['albums', 'Albums'],
  ['downloaded', 'Downloaded'],
];

export const fullyDownloaded = (pl) => pl.trackIds.length > 0 && tracksFor(pl.trackIds).every((t) => t.downloaded);
const isAlbum = (pl) => pl.origin?.type === 'album';

export const libraryItems = computed(() => {
  const f = settings.libraryFilter;
  const special = [];
  const rest = [];
  const lists = f === 'all' || f === 'playlists' || f === 'downloaded';
  if (lists && (f !== 'downloaded' || likedTracks.value.some((t) => t.downloaded)))
    special.push({ key: 'liked', to: '/liked', name: 'Liked Songs', sub: `Playlist · ${plural(likedTracks.value.length, 'song')}`, liked: true, pinned: true, type: 'liked', ctx: { type: 'liked', name: 'Liked Songs' }, ids: likedTracks.value.map((t) => t.id) });
  if (lists && (f !== 'playlists' || downloadedTracks.value.length))
    special.push({ key: 'downloads', to: '/downloads', name: 'Downloads', sub: `Playlist · ${plural(downloadedTracks.value.length, 'song')}`, downloads: true, pinned: true, type: 'downloads', ctx: { type: 'downloads', name: 'Downloads' }, ids: downloadedTracks.value.map((t) => t.id) });
  // The songs on this phone play with no connection, so they count as downloaded.
  if (phoneMusic.supported && lists && (f === 'all' || phoneTracks.value.length)) {
    const n = phoneTracks.value.length;
    const sub = n ? `Playlist · ${plural(n, 'song')}` : phoneMusic.access === 'granted' ? 'No songs found yet' : 'Tap to show your music';
    special.push({ key: 'phone', to: '/phone', name: 'On this phone', sub, phone: true, pinned: true, type: 'phone', ctx: { type: 'phone', name: 'On this phone' }, ids: phoneTracks.value.map((t) => t.id) });
  }

  for (const pl of library.playlists) {
    const album = isAlbum(pl);
    if (f === 'downloaded' && !fullyDownloaded(pl)) continue;
    if (f === 'playlists' && album) continue;
    if (f === 'albums' && !album) continue;
    if (f === 'artists') continue;
    rest.push({
      key: pl.id,
      to: `/playlist/${pl.id}`,
      name: pl.name,
      sub: album ? `Album · ${pl.owner || 'Unknown artist'}` : `Playlist · ${pl.owner || (isLoggedIn.value ? account.user.name : 'You')}`,
      playlist: pl,
      pinned: pl.pinned,
      type: 'playlist',
      id: pl.id,
      ctx: { type: 'playlist', id: pl.id, name: pl.name },
      ids: pl.trackIds,
      t: settings.librarySort === 'added' ? pl.createdAt : pl.updatedAt,
    });
  }
  // Every artist you follow sits in one folder (the Artists filter lists them one by one).
  if (f === 'all' && library.artists.length) {
    const n = library.artists.length;
    special.push({ key: 'artists', to: '/artists', name: 'Artists you follow', sub: `Folder · ${plural(n, 'artist')}`, artists: true, pinned: true, type: 'artists', ctx: { type: 'artists', name: 'Artists you follow' }, ids: [] });
  }
  if (f === 'artists') {
    for (const a of library.artists) {
      rest.push({ key: `artist:${a.id}`, to: `/artist/${a.id}`, name: a.name, sub: 'Artist', picture: a.picture, round: true, type: 'artist', id: a.id, ctx: { type: 'artist', id: a.id, name: a.name }, ids: [], t: a.followedAt });
    }
  }
  // Liked Songs and Downloads stay on top, then pinned playlists, then the rest in the chosen order.
  rest.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return settings.librarySort === 'alpha' ? a.name.localeCompare(b.name) : (b.t || 0) - (a.t || 0);
  });
  return [...special, ...rest];
});

export function filterItems(list, q) {
  q = String(q || '').trim().toLowerCase();
  return q ? list.filter((x) => x.name.toLowerCase().includes(q)) : list;
}

/** The menu target for a followed artist in the list. */
export const artistItem = (x) => ({ kind: 'artist', id: x.id, name: x.name, title: x.name, thumbnail: x.picture });

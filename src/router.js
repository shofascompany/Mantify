import { createRouter, createWebHistory } from 'vue-router';
import HomeView from './views/HomeView.vue';
import SearchView from './views/SearchView.vue';
import LibraryView from './views/LibraryView.vue';
import PlaylistView from './views/PlaylistView.vue';
import RemotePlaylistView from './views/RemotePlaylistView.vue';
import VideoView from './views/VideoView.vue';
import SettingsView from './views/SettingsView.vue';
import AccountView from './views/AccountView.vue';
import ArtistView from './views/ArtistView.vue';
import AlbumView from './views/AlbumView.vue';
import MixView from './views/MixView.vue';
import RecentsView from './views/RecentsView.vue';
import GenreView from './views/GenreView.vue';
import WhatsNewView from './views/WhatsNewView.vue';
import FollowedArtistsView from './views/FollowedArtistsView.vue';
import WrappedView from './views/WrappedView.vue';
import ReadyMadeView from './views/ReadyMadeView.vue';
import SpotifyView from './views/SpotifyView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/search', name: 'search', component: SearchView, meta: { keepAlive: true } },
    { path: '/library', name: 'library', component: LibraryView, meta: { title: 'Your Library' } },
    { path: '/liked', name: 'liked', component: PlaylistView, props: { special: 'liked' } },
    { path: '/downloads', name: 'downloads', component: PlaylistView, props: { special: 'downloads' } },
    { path: '/phone', name: 'phone', component: PlaylistView, props: { special: 'phone' } },
    { path: '/artists', name: 'artists', component: FollowedArtistsView },
    { path: '/wrapped/:year?', name: 'wrapped', component: WrappedView, props: true, meta: { fullBleed: true } },
    { path: '/playlist/:id', name: 'playlist', component: PlaylistView, props: true },
    { path: '/list/:listId', name: 'list', component: RemotePlaylistView, props: true },
    { path: '/artist/:id', name: 'artist', component: ArtistView, props: true },
    { path: '/album/:id', name: 'album', component: AlbumView, props: true },
    { path: '/whats-new', name: 'whats-new', component: WhatsNewView, meta: { title: "What's New" } },
    { path: '/mix/:id', name: 'mix', component: MixView, props: true },
    { path: '/recents', name: 'recents', component: RecentsView, meta: { title: 'Listening history' } },
    { path: '/genre/:id', name: 'genre', component: GenreView, props: true },
    { path: '/video/:id', name: 'video', component: VideoView, props: true, meta: { keepAlive: true, fullBleed: true } },
    { path: '/dj', name: 'dj', component: () => import('./views/DjView.vue'), meta: { fullBleed: true } },
    { path: '/dj-board', name: 'dj-board', component: () => import('./views/DjBoardView.vue'), meta: { fullBleed: true } },
    { path: '/ready-made', name: 'ready-made', component: ReadyMadeView, meta: { title: 'Ready-made playlists' } },
    { path: '/my-playlists', name: 'my-playlists', component: SpotifyView, meta: { title: 'Bring your playlists' } },
    { path: '/settings', name: 'settings', component: SettingsView, meta: { title: 'Settings' } },
    { path: '/account', name: 'account', component: AccountView, meta: { title: 'Account' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

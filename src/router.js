import { createRouter, createWebHistory } from 'vue-router';
import HomeView from './views/HomeView.vue';
import YouTubeView from './views/YouTubeView.vue';
import WatchView from './views/WatchView.vue';
import ConvertView from './views/ConvertView.vue';
import LibraryView from './views/LibraryView.vue';
import PlaylistView from './views/PlaylistView.vue';
import SettingsView from './views/SettingsView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView, meta: { tab: true } },
    { path: '/youtube', name: 'youtube', component: YouTubeView, meta: { tab: true, ytbar: true } },
    { path: '/youtube/watch/:id', name: 'watch', component: WatchView, props: true, meta: { ytbar: true } },
    { path: '/convert', name: 'convert', component: ConvertView, meta: { tab: true, title: 'Convert & Download' } },
    { path: '/library', name: 'library', component: LibraryView, meta: { tab: true, title: 'Your Library' } },
    { path: '/liked', name: 'liked', component: PlaylistView, props: { liked: true } },
    { path: '/playlist/:id', name: 'playlist', component: PlaylistView, props: true },
    { path: '/settings', name: 'settings', component: SettingsView, meta: { title: 'Settings' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

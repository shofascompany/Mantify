import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router.js';
import { checkServer } from './store/net.js';
import { initLibrary } from './store/library.js';
import { initPlayer } from './store/player.js';
import { initDownloads } from './store/downloads.js';
import { initAccount } from './store/account.js';
import { initArtists } from './store/artists.js';
import { initMixes } from './store/mixes.js';
import { initPhoneMusic } from './store/phoneMusic.js';
import { initAudioOutput } from './store/audioOutput.js';
import { initDevices } from './store/devices.js';
import { initPhoneVideos } from './store/phoneVideos.js';
import { initStats } from './store/stats.js';
import { initSongStore } from './store/songStore.js';
import { initSpotify } from './store/spotify.js';
import { initUpdates } from './store/update.js';
import './store/radio.js'; // song radio, Autoplay and Smart Shuffle
import './styles.css';

createApp(App).use(router).mount('#app');

checkServer();
initUpdates();
initLibrary()
  .then(() => {
    initPlayer();
    initDownloads();
    initAccount();
    initArtists();
    initMixes();
    initPhoneMusic();
    initAudioOutput();
    initDevices();
    initPhoneVideos();
    initStats();
    initSongStore();
    initSpotify();
  })
  .catch((e) => {
    console.error(e);
    alert('Mantify could not open its storage on this browser. Private/incognito mode may block it.');
  });

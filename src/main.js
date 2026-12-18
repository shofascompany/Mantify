import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router.js';
import { initLibrary } from './store/library.js';
import { initPlayer } from './store/player.js';
import { checkServer } from './store/youtube.js';
import './styles.css';

createApp(App).use(router).mount('#app');

checkServer();
initLibrary()
  .then(initPlayer)
  .catch((e) => {
    console.error(e);
    alert('Mantify could not open its storage on this browser. Private/incognito mode may block it.');
  });

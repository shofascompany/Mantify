// The songs on this phone (Android app). The first time Mantify opens it asks Android for access to
// your music; then every song on the phone appears in Your Library ("On this phone") and plays
// straight from its file, with no connection. The list is brought up to date each time the app
// opens or comes back to the front: new songs appear, deleted ones go.
// Voice notes, call recordings, ringtones, chat apps' audio (WhatsApp, Telegram...) and clips
// shorter than 30 seconds are left out (android/.../LocalMusic.java).
import { reactive } from 'vue';
import { MantifyDevice } from '../lib/native.js';
import { library, setPhoneSongs } from './library.js';
import { toast } from './ui.js';
import { plural } from '../lib/format.js';

const ASKED_KEY = 'mantify.musicAsked';
const RESCAN_MS = 60 * 1000;

export const phoneMusic = reactive({
  supported: Boolean(MantifyDevice),
  access: 'unknown', // granted | denied | prompt | prompt-with-rationale
  scanning: false,
  scannedAt: 0,
  error: '',
});

// ---------- tidy names ----------
const EXT = /\.[a-z0-9]{2,5}$/i;
// Folder names Android uses as the "album" of songs with no album of their own.
const NOT_ALBUMS = /^(music|audio|audios|download|downloads|mantify|songs|my music|bluetooth|xender|shareit|sdcard|0|media)$/i;
const key = (title, artist) => `${String(title || '').toLowerCase().replace(/\W+/g, '')}|${String(artist || '').toLowerCase().replace(/\W+/g, '')}`;

function tidy(s) {
  const file = String(s.name || '').replace(EXT, '').trim();
  let title = String(s.title || '').trim() || file;
  let artist = s.artist || '';
  const untagged = title === file;
  if (untagged) title = title.replace(/^\d{1,3}\s*[-._)]\s+/, '').replace(/_/g, ' ');
  if (!artist && title.includes(' - ')) {
    const [a, ...rest] = title.split(' - ');
    artist = a.trim();
    title = rest.join(' - ').trim() || title;
  }
  const folder = String(s.folder || '').replace(/\/+$/, '');
  const lastFolder = folder.split('/').pop() || '';
  let album = s.album || '';
  if (album && (NOT_ALBUMS.test(album) || (untagged && album.toLowerCase() === lastFolder.toLowerCase()))) album = '';
  return {
    id: s.id,
    added: s.added,
    title: title || 'Untitled',
    artist: artist || 'Unknown artist',
    album,
    duration: s.duration ? Math.round(s.duration) : null,
    modified: s.modified || 0,
    folder: s.folder || '',
    track: s.track || null,
    year: s.year || null,
    // Tag genres can be numbers from old ID3 tags ("(13)"): those are dropped.
    genre: /^\(?\d+\)?$/.test(String(s.genre || '').trim()) ? null : String(s.genre || '').trim().slice(0, 40) || null,
  };
}

// ---------- access ----------
async function readAccess() {
  try {
    const { state } = await MantifyDevice.musicAccess();
    phoneMusic.access = state || 'prompt';
  } catch {
    phoneMusic.access = 'prompt';
  }
  return phoneMusic.access;
}

/** Asks Android for access to the music (or, once that was refused for good, opens Mantify's settings). */
export async function allowPhoneMusic() {
  if (!MantifyDevice) return;
  localStorage.setItem(ASKED_KEY, '1');
  if (phoneMusic.access === 'denied') {
    toast('Turn on “Music and audio” under Permissions');
    await MantifyDevice.openAppSettings().catch(() => {});
    return; // coming back to the app checks again
  }
  try {
    const { state } = await MantifyDevice.requestMusicAccess();
    phoneMusic.access = state || 'prompt';
  } catch (e) {
    phoneMusic.error = e?.message || '';
  }
  if (phoneMusic.access === 'granted') await scanPhone({ announce: true });
}

// ---------- the list ----------
let scanning = null;

/** Reads the phone's songs and brings Your Library up to date. */
export function scanPhone({ announce = false } = {}) {
  if (!MantifyDevice) return Promise.resolve();
  scanning ||= (async () => {
    phoneMusic.scanning = true;
    try {
      const { songs = [] } = await MantifyDevice.listMusic();
      // Songs Mantify saved to Music/Mantify that are also in Downloads would show twice.
      const offline = new Set(library.tracks.filter((t) => t.source !== 'phone' && t.downloaded).map((t) => key(t.title, t.artist)));
      const list = songs.map(tidy).filter((s) => !(/^music\/mantify\//i.test(s.folder) && offline.has(key(s.title, s.artist))));
      const { added } = await setPhoneSongs(list);
      phoneMusic.scannedAt = Date.now();
      phoneMusic.error = '';
      if (announce) toast(added ? `${plural(added, 'song')} from your phone added to Your Library` : 'No songs found on your phone');
    } catch (e) {
      if (e?.code === 'NO_ACCESS') phoneMusic.access = 'prompt';
      else phoneMusic.error = e?.message || 'Could not read the songs on this phone.';
    } finally {
      phoneMusic.scanning = false;
      scanning = null;
    }
  })();
  return scanning;
}

async function cameBack() {
  if (document.hidden) return;
  const before = phoneMusic.access;
  const now = await readAccess();
  if (now === 'granted' && (before !== 'granted' || Date.now() - phoneMusic.scannedAt > RESCAN_MS)) scanPhone({ announce: before !== 'granted' });
}

/** Called once the library is open. */
export async function initPhoneMusic() {
  if (!MantifyDevice) return;
  const state = await readAccess();
  document.addEventListener('visibilitychange', cameBack);
  if (state === 'granted') return scanPhone();
  // The first time: Android's own "Allow Mantify to access music and audio?" question.
  if (!localStorage.getItem(ASKED_KEY)) return allowPhoneMusic();
}

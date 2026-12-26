// The music behind Wrapped's stories: parts of your own top songs, faded into each other. It has its own
// audio elements, so the player's queue stays as it was and these clips don't count as plays.
// It never waits in silence: a song plays as soon as any one is loaded, and goes on until the song that
// belongs to the slide is loaded too.
import { reactive } from 'vue';
import { getAudio } from '../store/library.js';
import { getCached, isCached } from '../store/audioCache.js';
import { apiUrl } from '../store/net.js';

const FADE_MS = 700;
const LEVEL = 0.85;
const ENOUGH = 7; // songs loaded
const AT_ONCE = 2;
const GIVE_UP_MS = 30000;

/** A song's file on this device, or null. */
async function ownFile(t) {
  return (t.downloaded && (await getAudio(t.id).catch(() => null))) || (await getCached(t.youtubeId));
}

/** tracks: the songs to use, most wanted first. */
export function createSoundtrack(tracks) {
  const state = reactive({ ready: false }); // true once a song can be heard (or none can be loaded)
  const clips = new Map(); // song id -> { el, ok, fade }
  let wanted = null; // the slide's song
  let on = false;
  let playing = null; // id of the clip heard now
  let closed = false;

  function fadeTo(c, level, then) {
    clearInterval(c.fade);
    const from = c.el.volume;
    const start = Date.now();
    c.fade = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / FADE_MS);
      c.el.volume = Math.max(0, Math.min(1, from + (level - from) * p));
      if (p < 1) return;
      clearInterval(c.fade);
      then?.();
    }, 40);
  }
  const hush = (keep) => {
    for (const [id, c] of clips) if (id !== keep && !c.el.paused) fadeTo(c, 0, () => c.el.pause());
  };

  /** Plays the best song there is right now. */
  function choose() {
    if (closed) return;
    if (!on) {
      playing = null;
      return hush(null);
    }
    const usable = (id) => clips.get(id)?.ok;
    const id = usable(wanted) ? wanted : usable(playing) ? playing : [...clips.keys()].find(usable);
    if (!id || (id === playing && !clips.get(id).el.paused)) return;
    const c = clips.get(id);
    playing = id;
    c.el.play().then(
      () => {
        if (closed || playing !== id) return c.el.pause();
        hush(id);
        fadeTo(c, LEVEL);
      },
      () => playing === id && (playing = null), // the browser wants a tap first: the next one tries again
    );
  }

  /** Loads one song. -> true when it can play. */
  async function load(t) {
    const el = new Audio();
    el.preload = 'auto';
    el.loop = true;
    el.volume = 0;
    const c = { el, ok: false, fade: null };
    clips.set(t.id, c);
    const file = await ownFile(t);
    const src = file ? URL.createObjectURL(file) : t.source === 'phone' && t.mediaId ? apiUrl(`/api/local/${t.mediaId}`) : t.youtubeId ? apiUrl(`/api/stream/${t.youtubeId}`) : null;
    if (closed || !src) return false;
    return new Promise((done) => {
      const giveUp = setTimeout(() => done(false), GIVE_UP_MS);
      // Start a little way in, where the song has got going.
      el.addEventListener('loadedmetadata', () => el.duration > 90 && Number.isFinite(el.duration) && (el.currentTime = Math.min(45, el.duration / 3)), { once: true });
      el.addEventListener(
        'canplay',
        () => {
          clearTimeout(giveUp);
          if (closed) return done(false);
          c.ok = true;
          state.ready = true;
          choose();
          done(true);
        },
        { once: true },
      );
      el.addEventListener('error', () => {
        c.ok = false;
        clearTimeout(giveUp);
        done(false);
      });
      el.src = src;
      el.load();
    });
  }

  (async () => {
    // Songs already on this device can be heard at once: they go first.
    const own = [];
    const rest = [];
    for (const t of tracks) (t.downloaded || t.source === 'phone' || (await isCached(t.youtubeId)) ? own : rest).push(t);
    const queue = [...own, ...rest];
    let loaded = 0;
    const worker = async () => {
      while (queue.length && (loaded < ENOUGH || own.includes(queue[0])) && !closed) if (await load(queue.shift())) loaded++;
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    state.ready = true;
  })().catch(() => (state.ready = true));

  return {
    state,
    /** Sets the slide's song and whether there should be sound. Safe to call again and again. */
    set(id, sound) {
      wanted = id;
      on = sound;
      choose();
    },
    close() {
      closed = true;
      for (const c of clips.values()) {
        clearInterval(c.fade);
        c.el.pause();
        if (c.el.src.startsWith('blob:')) URL.revokeObjectURL(c.el.src);
        c.el.removeAttribute('src');
        c.el.load();
      }
      clips.clear();
    },
  };
}

// The music behind Wrapped's stories: short parts of your own top songs, faded into each other. It has
// its own audio elements, so the player's queue stays as it was and these clips don't count as plays.
import { getAudio } from '../store/library.js';
import { getCached } from '../store/audioCache.js';
import { apiUrl } from '../store/net.js';

const FADE_MS = 700;
const LEVEL = 0.8;

/** Where a song's sound comes from: its file on this device if there is one, else streaming. */
async function sourceOf(t) {
  if (t.source === 'phone' && t.mediaId) return apiUrl(`/api/local/${t.mediaId}`);
  const blob = (t.downloaded && (await getAudio(t.id).catch(() => null))) || (await getCached(t.youtubeId));
  if (blob) return URL.createObjectURL(blob);
  return t.youtubeId ? apiUrl(`/api/stream/${t.youtubeId}`) : null;
}

export function createSoundtrack() {
  const clips = new Map(); // song id -> { el, ready, fade }
  let wanted = null; // id of the song that should be heard now
  let closed = false;

  function clipOf(t) {
    let c = clips.get(t.id);
    if (c) return c;
    const el = new Audio();
    el.preload = 'auto';
    el.loop = true;
    el.volume = 0;
    c = { el, fade: null, ready: null };
    c.ready = sourceOf(t).then((src) => {
      if (closed || !src) return false;
      // Start a little way in, past the intro.
      el.addEventListener('loadedmetadata', () => el.duration > 90 && (el.currentTime = Math.min(45, el.duration / 3)), { once: true });
      el.src = src;
      return true;
    });
    clips.set(t.id, c);
    return c;
  }

  function fadeTo(c, level, then) {
    clearInterval(c.fade);
    const from = c.el.volume;
    const start = Date.now();
    c.fade = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / FADE_MS);
      c.el.volume = Math.max(0, Math.min(1, from + (level - from) * p));
      if (p >= 1) {
        clearInterval(c.fade);
        then?.();
      }
    }, 40);
  }

  return {
    /** Gets the songs ready, one after the other, so each part starts on time. */
    async prepare(tracks) {
      for (const t of tracks) {
        if (closed) return;
        const { el, ready } = clipOf(t);
        if (!(await ready) || el.readyState >= 3) continue;
        await new Promise((r) => {
          for (const e of ['canplay', 'error']) el.addEventListener(e, r, { once: true });
          setTimeout(r, 20000);
        });
      }
    },
    /** Plays this song (null: silence). The one before keeps playing until the new one has started. */
    async show(t) {
      wanted = t?.id || null;
      const others = () => {
        for (const [id, c] of clips) if (id !== wanted && !c.el.paused) fadeTo(c, 0, () => c.el.pause());
      };
      if (!t) return others();
      const c = clipOf(t);
      try {
        if (!(await c.ready)) return;
        await c.el.play();
      } catch {
        return; // not allowed yet, or it can't be loaded: the stories go on without it
      }
      if (closed) return c.el.pause();
      if (wanted !== t.id) return wanted === null || clips.get(wanted)?.el.paused === false ? fadeTo(c, 0, () => c.el.pause()) : undefined;
      others();
      fadeTo(c, LEVEL);
    },
    close() {
      closed = true;
      wanted = null;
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

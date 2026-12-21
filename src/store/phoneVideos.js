// Songs on your phone don't come with a video, so Mantify quietly looks one up for each of them in
// the background (by title and artist) and remembers it. Once matched, the song shows a Song / Video
// switch like any other, and you can watch the video when you're online. Looked up a few seconds
// apart, newest first, so it never floods the music service.
import { watch } from 'vue';
import { phoneTracks, updateTrack } from './library.js';
import { searchCatalog } from './catalog.js';
import { canReachServer } from './net.js';

const GAP_MS = 3500;
const MAX_QUEUE = 300;
const asked = new Set();
const queue = [];
let timer = null;

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*[([{].*?[)\]}]/g, ' ')
    .replace(/\s+(ft|feat|featuring)\.?\s.*$/, '')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

function want(t) {
  if (!t || t.youtubeId || t.videoId || t.videoTried || asked.has(t.id)) return;
  if (!t.artist || t.artist === 'Unknown artist' || !t.title) return;
  asked.add(t.id);
  queue.push(t.id);
  if (queue.length > MAX_QUEUE) queue.shift();
  pump();
}

function pump() {
  if (timer || !queue.length || !canReachServer.value) return;
  timer = setTimeout(async () => {
    timer = null;
    const id = queue.shift();
    const t = phoneTracks.value.find((x) => x.id === id);
    if (t && !t.youtubeId && !t.videoId) await match(t);
    pump();
  }, GAP_MS);
}

async function match(t) {
  const a = norm(t.artist);
  const s = norm(t.title);
  if (!a || !s) {
    updateTrack(t.id, { videoTried: true });
    return;
  }
  try {
    const results = await searchCatalog('songs', `${t.artist} ${t.title}`);
    const hit = (results || []).find((r) => {
      if (!r?.id || !ID_RE.test(r.id)) return false;
      const rt = norm(r.title || r.name);
      const ra = norm(r.artist || r.artists?.[0]?.name || r.channel || '');
      const titleOk = rt === s || rt.includes(s) || s.includes(rt);
      const artistOk = !a || ra.includes(a) || a.includes(ra);
      return titleOk && artistOk;
    });
    updateTrack(t.id, hit ? { videoId: hit.id } : { videoTried: true });
  } catch {
    asked.delete(t.id); // no answer (offline/timeout): let it be tried again later
  }
}

export function initPhoneVideos() {
  watch(
    phoneTracks,
    (list) => {
      for (const t of list.slice(0, MAX_QUEUE)) want(t);
    },
    { immediate: true },
  );
  watch(canReachServer, (ok) => ok && pump());
}

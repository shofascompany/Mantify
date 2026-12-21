// Downloads: one tap on Download and the song is converted to a 320 kbps MP3 on the server, then
// saved on this device (Mantify + the phone's Downloads folder) and, when logged in, in your
// account. Songs already in your account are copied from there instead (no converting).
// Songs are done one by one, in order; the queue waits while offline and survives reloads.
import { reactive, computed, watch } from 'vue';
import { getTrack, saveTrack, storeDownload } from './library.js';
import { inCloud, cloudAudioUrl, markInCloud, isLoggedIn } from './account.js';
import { settings } from './settings.js';
import { toast, toastError } from './ui.js';
import { canReachServer, apiUrl, checkServer, auth } from './net.js';
import { id3Size, parseID3 } from '../lib/id3.js';
import { processCover, saveToDevice, audioDuration, safeFilename } from '../lib/media.js';
import { uid, plural } from '../lib/format.js';

const KEY = 'mantify.downloads2';
const FINISHED = ['done', 'error', 'cancelled'];
const MAX_NETWORK_RETRIES = 4;

export const PHASE_LABEL = {
  queued: 'Waiting to download',
  preparing: 'Getting ready',
  downloading: 'Downloading',
  tagging: 'Adding cover art',
  transferring: 'Saving to this device',
  saving: 'Saving',
  done: 'Downloaded',
  error: 'Download failed',
  cancelled: 'Cancelled',
};
const PHASE_RANGE = {
  queued: [0, 0],
  preparing: [0, 0.05],
  downloading: [0.05, 0.85],
  tagging: [0.85, 0.9],
  transferring: [0.9, 0.98],
  saving: [0.98, 1],
  done: [1, 1],
};

function restore() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    // Anything that was in progress when the app closed goes back in line.
    return list.filter((j) => !FINISHED.includes(j.phase)).map((j) => ({ ...j, phase: 'queued', pct: 0 }));
  } catch {
    return [];
  }
}

export const downloads = reactive({ jobs: restore() });
export const activeDownloads = computed(() => downloads.jobs.filter((j) => !FINISHED.includes(j.phase)).length);

/** The latest job of each song. */
const latestJob = computed(() => {
  const m = new Map();
  for (const j of downloads.jobs) if (j.phase !== 'cancelled') m.set(j.trackId, j);
  return m;
});

/**
 * Download state of a song for buttons and icons:
 * { state: 'none' | 'queued' | 'working' | 'done' | 'error', pct, label, error }
 */
export function downloadStatus(id) {
  const t = getTrack(id);
  const j = latestJob.value.get(id);
  if (j && !FINISHED.includes(j.phase)) return { state: j.phase === 'queued' ? 'queued' : 'working', pct: j.pct || 0, label: PHASE_LABEL[j.phase] };
  if (t?.downloaded) return { state: 'done', pct: 1, label: 'Downloaded' };
  if (j?.phase === 'error') return { state: 'error', pct: 0, label: 'Download failed', error: j.error };
  return { state: 'none', pct: 0, label: 'Download' };
}

let persistTimer = null;
watch(
  () => downloads.jobs.map((j) => j.phase + j.id).join(),
  () => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      localStorage.setItem(KEY, JSON.stringify(downloads.jobs.filter((j) => !FINISHED.includes(j.phase))));
      // Forget finished jobs after a while so the list stays small.
      if (downloads.jobs.length > 300) downloads.jobs = downloads.jobs.filter((j) => !FINISHED.includes(j.phase) || j.phase === 'error').slice(-300);
    }, 300);
  },
);

function setPhase(job, phase, p = null) {
  job.phase = phase;
  const [a, b] = PHASE_RANGE[phase] || [job.pct, job.pct];
  job.pct = Math.max(job.pct || 0, p == null ? a : a + (b - a) * p);
}

/**
 * Downloads songs (saved tracks, playing tracks or search results). They go into Downloads right
 * away and show their progress everywhere they appear. Returns how many were queued.
 */
export async function downloadTracks(list, { toDevice = settings.saveToDevice, quiet = false } = {}) {
  // Anyone can listen; downloading needs an account.
  if (!isLoggedIn.value) {
    const next = location.pathname + location.search;
    toast('Sign in to download songs', {
      timeout: 6000,
      action: { label: 'Sign in', run: () => import('../router.js').then(({ router }) => router.push({ path: '/account', query: { next } })) },
    });
    return 0;
  }
  let added = 0;
  let already = 0;
  for (const x of list) {
    const current = x.source ? getTrack(x.id) : getTrack(`yt:${x.id}`);
    const t = await saveTrack(x, current?.inDownloads ? {} : { inDownloads: true, downloadedAt: Date.now() });
    if (t.downloaded) {
      already++;
      continue;
    }
    if (!t.youtubeId && !inCloud(t.id)) continue; // an imported file that's no longer anywhere
    if (downloads.jobs.some((j) => j.trackId === t.id && !FINISHED.includes(j.phase))) continue;
    downloads.jobs.push({ id: uid(), trackId: t.id, title: t.title, toDevice, phase: 'queued', pct: 0, error: '', attempts: 0, retryAt: 0 });
    added++;
  }
  batchCount += added;
  if (!quiet) {
    if (added === 1 && list.length === 1) toast(canReachServer.value ? 'Downloading…' : "Will download when you're back online");
    else if (added) toast(canReachServer.value ? `Downloading ${plural(added, 'song')}` : `${plural(added, 'song')} will download when you're back online`);
    else if (already) toast(already === 1 ? 'Already downloaded' : 'Already downloaded');
  }
  pump();
  return added;
}

// ---------- the queue runner ----------
const controls = new Map(); // jobId -> { es, abort, reject }
let converting = null; // the job currently converting on the server
let batchCount = 0;
let batchDone = 0;

watch(canReachServer, (ok) => ok && pump());

function pump() {
  updateWakeLock();
  if (converting || !canReachServer.value) return;
  const next = downloads.jobs.find((j) => j.phase === 'queued' && !(j.retryAt > Date.now()));
  if (!next) {
    const later = downloads.jobs.find((j) => j.phase === 'queued');
    if (later) setTimeout(pump, Math.max(500, later.retryAt - Date.now()));
    return;
  }
  converting = next;
  run(next);
}

function networkError(message) {
  const e = new Error(message);
  e.network = true;
  return e;
}

function convertOnServer(job, t) {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({
      id: t.youtubeId,
      kind: t.kind === 'song' ? 'song' : 'video',
      title: t.title,
      artist: t.artist,
      channel: t.artist,
      album: t.album || '',
      key: t.id,
      ...(t.artUrl ? { cover: t.artUrl } : {}),
      ...(t.duration ? { duration: Math.round(t.duration) } : {}),
      ...(auth.token ? { t: auth.token } : {}),
    });
    const es = new EventSource(apiUrl(`/api/convert?${params}`));
    controls.set(job.id, { ...controls.get(job.id), es, reject });
    es.addEventListener('progress', (e) => {
      const d = JSON.parse(e.data);
      if (d.phase === 'downloading') setPhase(job, 'downloading', d.pct);
      else if (d.phase !== 'queued') setPhase(job, d.phase);
    });
    es.addEventListener('done', (e) => {
      es.close();
      resolve(JSON.parse(e.data));
    });
    es.addEventListener('fail', (e) => {
      es.close();
      reject(new Error(JSON.parse(e.data).error));
    });
    es.onerror = () => {
      es.close();
      reject(networkError('Lost connection to the Mantify server.'));
    };
  });
}

async function fetchFile(job, url, expectedSize, fallbackType = 'audio/mpeg') {
  const abort = new AbortController();
  controls.set(job.id, { ...controls.get(job.id), abort });
  let res;
  try {
    res = await fetch(url, { signal: abort.signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw networkError('Lost connection while saving the song.');
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not get the song from the server.');
  const type = (res.headers.get('Content-Type') || fallbackType).split(';')[0];
  const total = Number(res.headers.get('Content-Length')) || expectedSize || 0;
  if (!res.body || !total) return new Blob([await res.blob()], { type });
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      setPhase(job, 'transferring', Math.min(1, got / total));
    }
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw networkError('Lost connection while saving the song.');
  }
  if (got < total) throw networkError('The download was cut off.');
  return new Blob(chunks, { type });
}

async function readTags(blob) {
  try {
    const size = id3Size(await blob.slice(0, 10).arrayBuffer());
    return size ? parseID3(await blob.slice(0, size).arrayBuffer()) : {};
  } catch {
    return {};
  }
}

const extFor = (type) => ({ 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/flac': 'flac', 'audio/webm': 'webm' })[type] || 'mp3';

async function run(job) {
  try {
    const t = getTrack(job.trackId);
    if (!t) throw new Error('This song is no longer in your library.');
    setPhase(job, 'preparing');
    let blob;
    let bitrate = t.bitrate || null;
    if (inCloud(t.id)) {
      // Already in your account: copy it from there.
      if (converting === job) converting = null;
      pump();
      setPhase(job, 'transferring', 0);
      blob = await fetchFile(job, cloudAudioUrl(t.id), 0);
    } else {
      const result = await convertOnServer(job, t);
      if (result.cloud) markInCloud(t.id);
      bitrate = result.meta?.bitrate || 320;
      // The server is free: start converting the next song while this one is saved.
      if (converting === job) converting = null;
      pump();
      setPhase(job, 'transferring', 0);
      blob = await fetchFile(job, apiUrl(`/api/file/${result.fileId}`), result.size);
    }
    if (job.phase === 'cancelled') return;
    setPhase(job, 'saving');

    const tags = await readTags(blob);
    let art = tags.picture;
    if (!art && t.youtubeId) art = await fetch(apiUrl(`/api/thumb/${t.youtubeId}`)).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
    const { cover, color } = await processCover(art);
    const track = await storeDownload(t, {
      blob,
      cover,
      color,
      bitrate,
      duration: t.duration || (await audioDuration(blob)),
    });
    if (job.phase === 'cancelled') return;
    if (job.toDevice) saveToDevice(blob, `${safeFilename(`${track.artist} - ${track.title}`)}.${extFor(blob.type)}`);
    setPhase(job, 'done');
    batchDone++;
  } catch (e) {
    if (job.phase === 'cancelled') return;
    if (e.network && (job.attempts || 0) < MAX_NETWORK_RETRIES) {
      // Connection hiccup: put it back in line and try again shortly (or when back online).
      job.attempts = (job.attempts || 0) + 1;
      job.retryAt = Date.now() + 3000 * job.attempts;
      Object.assign(job, { phase: 'queued', pct: 0 });
      checkServer();
    } else {
      job.phase = 'error';
      job.error = e.name === 'QuotaExceededError' ? 'This device is out of storage space for Mantify.' : e.message;
      if (batchCount <= 1) toastError(`Couldn't download “${job.title}”. ${job.error}`, { timeout: 6000 });
    }
  } finally {
    controls.delete(job.id);
    if (converting === job) converting = null;
    pump();
    announceIfFinished();
  }
}

function announceIfFinished() {
  if (activeDownloads.value || !batchCount) return;
  const n = batchDone;
  const failed = batchCount - batchDone;
  batchCount = batchDone = 0;
  if (!n) return;
  toast(n === 1 && !failed ? 'Downloaded' : `${plural(n, 'song')} downloaded${failed ? `, ${failed} failed` : ''}`);
}

// ---------- user actions ----------
export function cancelDownload(trackId) {
  for (const job of downloads.jobs) {
    if (job.trackId !== trackId || FINISHED.includes(job.phase)) continue;
    const c = controls.get(job.id);
    job.phase = 'cancelled';
    if (c?.es) c.es.close();
    if (c?.abort) c.abort.abort();
    if (c?.reject) c.reject(new Error('cancelled'));
    if (converting === job) converting = null;
    batchCount = Math.max(0, batchCount - 1);
  }
  pump();
}

export function cancelAll() {
  for (const j of downloads.jobs) if (!FINISHED.includes(j.phase)) cancelDownload(j.trackId);
  downloads.jobs = [];
  batchCount = batchDone = 0;
}

export function retryDownload(trackId) {
  const t = getTrack(trackId);
  if (t) downloadTracks([t]);
}

// ---------- keep the screen awake while downloading (phones pause hidden pages) ----------
let wakeLock = null;
async function updateWakeLock() {
  const busy = downloads.jobs.some((j) => !FINISHED.includes(j.phase));
  try {
    if (busy && !wakeLock && navigator.wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    } else if (!busy && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') updateWakeLock();
});

/** Called once at start-up: resumes songs that were waiting when the app was closed. */
export function initDownloads() {
  downloads.jobs = downloads.jobs.filter((j) => getTrack(j.trackId));
  batchCount = downloads.jobs.length;
  pump();
}

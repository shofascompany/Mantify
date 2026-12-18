// Download queue: YouTube -> MP3 on the server -> this device (library + Downloads folder).
// Songs are processed one by one, in order. While one song is being saved, the next one
// is already converting on the server. The queue waits while offline and survives reloads.
import { reactive, computed, watch } from 'vue';
import { addTrack } from './library.js';
import { playList } from './player.js';
import { settings } from './settings.js';
import { toast } from './ui.js';
import { canReachServer, apiUrl, checkServer } from './net.js';
import { id3Size, parseID3 } from '../lib/id3.js';
import { processCover, saveToDevice, audioDuration } from '../lib/media.js';
import { uid, plural } from '../lib/format.js';

const KEY = 'mantify.downloads';
const FINISHED = ['done', 'error', 'cancelled'];
const MAX_NETWORK_RETRIES = 4;

export const PHASE_LABEL = {
  queued: 'Waiting',
  preparing: 'Finding the best audio…',
  downloading: 'Downloading & converting',
  tagging: 'Adding cover art & song info',
  transferring: 'Sending to this device',
  saving: 'Saving to your library',
  done: 'Ready',
  error: 'Failed',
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
    return list.map((j) => (FINISHED.includes(j.phase) ? j : { ...j, phase: 'queued', pct: 0, speed: null, eta: null }));
  } catch {
    return [];
  }
}

export const downloads = reactive({ jobs: restore() });
export const activeDownloads = computed(() => downloads.jobs.filter((j) => !FINISHED.includes(j.phase)).length);
export const queueSummary = computed(() => {
  const jobs = downloads.jobs.filter((j) => j.phase !== 'cancelled');
  const done = jobs.filter((j) => j.phase === 'done').length;
  const failed = jobs.filter((j) => j.phase === 'error').length;
  const pending = jobs.filter((j) => !FINISHED.includes(j.phase));
  const total = jobs.length;
  const pct = total ? jobs.reduce((s, j) => s + (j.phase === 'done' || j.phase === 'error' ? 1 : j.pct || 0), 0) / total : 0;
  return { total, done, failed, pending: pending.length, pct };
});
export const queuePosition = (job) => downloads.jobs.filter((j) => j.phase === 'queued').indexOf(job) + 1;

let persistTimer = null;
watch(
  () => downloads.jobs.map((j) => j.phase + j.id).join(),
  () => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      const keep = downloads.jobs.filter((j) => !FINISHED.includes(j.phase)).concat(downloads.jobs.filter((j) => FINISHED.includes(j.phase)).slice(-60));
      const order = new Map(downloads.jobs.map((j, i) => [j.id, i]));
      keep.sort((a, b) => order.get(a.id) - order.get(b.id));
      localStorage.setItem(KEY, JSON.stringify(keep));
    }, 300);
  },
);

function setPhase(job, phase, p = null) {
  job.phase = phase;
  const [a, b] = PHASE_RANGE[phase] || [job.pct, job.pct];
  job.pct = Math.max(job.pct || 0, p == null ? a : a + (b - a) * p);
}

/** Adds songs to the queue. items come from the selection (see selection.js). */
export function queueDownloads(items, { bitrate = settings.bitrate, toDevice = settings.saveToDevice } = {}) {
  let added = 0;
  for (const it of items) {
    const dup = downloads.jobs.find((j) => j.videoId === it.id && j.bitrate === bitrate && !FINISHED.includes(j.phase));
    if (dup) continue;
    downloads.jobs.push({
      id: uid(),
      videoId: it.id,
      kind: it.kind || 'video',
      title: it.title || 'YouTube video',
      artist: it.artist || '',
      channel: it.channel || '',
      album: it.album || '',
      duration: it.duration ?? null,
      thumbnail: it.thumbnail || `https://i.ytimg.com/vi/${it.id}/mqdefault.jpg`,
      cover: it.cover || null,
      bitrate,
      toDevice,
      phase: 'queued',
      pct: 0,
      speed: null,
      eta: null,
      error: '',
      attempts: 0,
      trackId: null,
      savedToDevice: false,
    });
    added++;
  }
  batchCount += added;
  pump();
  return added;
}

// ---------- the queue runner ----------
const controls = new Map(); // jobId -> { es, abort, reject }
let converting = null; // the job currently converting on the server
let batchCount = 0;
let batchDone = 0;
let lastTrackId = null;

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

function convertOnServer(job) {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({
      url: job.videoId,
      bitrate: job.bitrate,
      kind: job.kind,
      title: job.title,
      artist: job.artist,
      channel: job.channel,
      album: job.album,
      ...(job.cover ? { cover: job.cover } : {}),
      ...(job.duration ? { duration: job.duration } : {}),
    });
    const es = new EventSource(apiUrl(`/api/convert?${params}`));
    controls.set(job.id, { ...controls.get(job.id), es, reject });
    es.addEventListener('progress', (e) => {
      const d = JSON.parse(e.data);
      if (d.phase === 'downloading') {
        setPhase(job, 'downloading', d.pct);
        job.speed = d.speed ?? job.speed;
        job.eta = d.eta ?? job.eta;
      } else if (d.phase !== 'queued') {
        setPhase(job, d.phase);
      }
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

async function fetchFile(job, fileId, expectedSize) {
  const abort = new AbortController();
  controls.set(job.id, { ...controls.get(job.id), abort });
  let res;
  try {
    res = await fetch(apiUrl(`/api/file/${fileId}`), { signal: abort.signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw networkError('Lost connection while receiving the MP3.');
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not get the MP3 from the server.');
  const total = Number(res.headers.get('Content-Length')) || expectedSize || 0;
  if (!res.body || !total) return new Blob([await res.blob()], { type: 'audio/mpeg' });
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
    throw networkError('Lost connection while receiving the MP3.');
  }
  if (got < total) throw networkError('The download was cut off.');
  return new Blob(chunks, { type: 'audio/mpeg' });
}

async function readTags(blob) {
  try {
    const size = id3Size(await blob.slice(0, 10).arrayBuffer());
    return size ? parseID3(await blob.slice(0, size).arrayBuffer()) : {};
  } catch {
    return {};
  }
}

async function run(job) {
  try {
    setPhase(job, 'preparing');
    const result = await convertOnServer(job);
    // The server is free: start converting the next song while this one is saved.
    if (converting === job) converting = null;
    pump();

    const { meta } = result;
    setPhase(job, 'transferring', 0);
    const blob = await fetchFile(job, result.fileId, result.size);
    setPhase(job, 'saving');

    const tags = await readTags(blob);
    let art = tags.picture;
    if (!art) art = await fetch(apiUrl(`/api/thumb/${meta.id}`)).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
    const { cover, color } = await processCover(art);
    const track = await addTrack({
      blob,
      title: meta.title || tags.title || job.title,
      artist: meta.artist || tags.artist || job.channel || 'Unknown artist',
      album: meta.album || tags.album || '',
      duration: meta.duration || job.duration || (await audioDuration(blob)),
      cover,
      color,
      source: 'youtube',
      youtubeId: meta.id,
      bitrate: meta.bitrate,
    });
    if (job.phase === 'cancelled') return;
    job.title = track.title;
    job.trackId = track.id;
    if (job.toDevice) {
      saveToDevice(blob, result.name);
      job.savedToDevice = true;
    }
    setPhase(job, 'done');
    batchDone++;
    lastTrackId = track.id;
  } catch (e) {
    if (job.phase === 'cancelled') return;
    if (e.network && (job.attempts || 0) < MAX_NETWORK_RETRIES) {
      // Connection hiccup: put it back in line and try again shortly (or when back online).
      job.attempts = (job.attempts || 0) + 1;
      job.retryAt = Date.now() + 3000 * job.attempts;
      Object.assign(job, { phase: 'queued', pct: 0, speed: null, eta: null });
      checkServer();
    } else {
      job.phase = 'error';
      job.error = e.name === 'QuotaExceededError' ? 'This device is out of storage space for Mantify.' : e.message;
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
  if (!n && !failed) return;
  const id = lastTrackId;
  toast(n === 1 && !failed ? 'Your song is ready' : `${plural(n, 'song')} downloaded${failed ? `, ${failed} failed` : ''}`, {
    action: n && id ? { label: 'Play', run: () => playList([id], 0, { type: 'library', name: 'Your Library' }) } : null,
    timeout: 6000,
  });
}

// ---------- user actions ----------
export function cancelDownload(job) {
  const c = controls.get(job.id);
  job.phase = 'cancelled';
  if (c?.es) c.es.close();
  if (c?.abort) c.abort.abort();
  if (c?.reject) c.reject(new Error('cancelled'));
  if (converting === job) converting = null;
  batchCount = Math.max(0, batchCount - 1);
  pump();
}

export function cancelAll() {
  for (const j of downloads.jobs) if (!FINISHED.includes(j.phase)) cancelDownload(j);
}

export function retryDownload(job) {
  Object.assign(job, { phase: 'queued', pct: 0, error: '', speed: null, eta: null, attempts: 0, retryAt: 0 });
  batchCount++;
  pump();
}

export function retryFailed() {
  for (const j of downloads.jobs) if (j.phase === 'error') retryDownload(j);
}

export function dismissDownload(job) {
  const i = downloads.jobs.indexOf(job);
  if (i >= 0) downloads.jobs.splice(i, 1);
}

export function clearFinished() {
  downloads.jobs = downloads.jobs.filter((j) => !FINISHED.includes(j.phase));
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
  batchCount = downloads.jobs.filter((j) => !FINISHED.includes(j.phase)).length;
  pump();
}

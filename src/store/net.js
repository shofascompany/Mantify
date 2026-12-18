// Connection status: is the device online, and can it reach the Mantify server?
// Playing music never needs either; searching and downloading need both.
import { reactive, computed } from 'vue';
import { settings } from './settings.js';

export const server = reactive({
  checked: false,
  online: navigator.onLine, // device has a network connection
  ok: false, // Mantify server answered
  ffmpeg: true,
  ytdlp: '',
  urls: { http: [], https: [] },
});

/** True when searching and downloading are possible. */
export const canReachServer = computed(() => server.online && server.ok);

export function apiUrl(path) {
  const base = String(settings.apiBase || '').trim().replace(/\/+$/, '');
  return base + path;
}

function timeoutSignal(ms) {
  if (AbortSignal.timeout) return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

let timer = null;
let inflight = null;
export function checkServer() {
  if (inflight) return inflight;
  inflight = (async () => {
    server.online = navigator.onLine;
    if (!server.online) {
      server.ok = false;
    } else {
      try {
        const res = await fetch(apiUrl('/api/health'), { cache: 'no-store', signal: timeoutSignal(6000) });
        const h = await res.json();
        Object.assign(server, { ok: Boolean(h.ok), ffmpeg: h.ffmpeg, ytdlp: h.ytdlp, urls: h.urls || server.urls });
      } catch {
        server.ok = false;
      }
    }
    server.checked = true;
    clearTimeout(timer);
    // Re-check often while disconnected so downloads resume quickly.
    timer = setTimeout(checkServer, server.ok ? 60000 : 8000);
  })().finally(() => (inflight = null));
  return inflight;
}

window.addEventListener('online', checkServer);
window.addEventListener('offline', () => {
  server.online = false;
  server.ok = false;
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkServer();
});

/** JSON request to the Mantify server with friendly errors. */
export async function api(path, { timeout = 30000 } = {}) {
  if (!navigator.onLine) throw new Error("You're offline. Connect to the internet to search and download.");
  let res;
  try {
    res = await fetch(apiUrl(path), { signal: timeoutSignal(timeout) });
  } catch (e) {
    server.ok = false;
    checkServer();
    throw new Error(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'The server took too long to answer. Try again.' : 'Cannot reach the Mantify server.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
  server.ok = true;
  return data;
}

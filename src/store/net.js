// Connection status (is the device online, can it reach the Mantify server?) and API requests.
// Playing downloaded music never needs either; searching, streaming and downloading need both.
// In the Android app the "server" is Mantify's own engine on the phone (src/lib/phoneApi.js), unless
// the address of a Mantify server on a computer was typed in Settings.
import { reactive, computed } from 'vue';
import { settings } from './settings.js';
import { isNative } from '../lib/native.js';
import { engine, engineUrl, startEngine, catalog, isCatalogPath, isAccountPath } from '../lib/phoneApi.js';

/** True when this phone does everything itself (the Android app with no computer server set). */
export const onPhone = () => isNative && !String(settings.apiBase || '').trim();
const PHONE_NO_ACCOUNTS = 'Accounts need a Mantify server on a computer. Your music is kept on this phone.';

const TOKEN_KEY = 'mantify.token';

export const server = reactive({
  checked: false,
  online: navigator.onLine, // device has a network connection
  ok: false, // Mantify server answered
  ffmpeg: true,
  urls: { http: [], https: [] },
});

/** The logged-in account's key (set by account.js). */
export const auth = reactive({ token: localStorage.getItem(TOKEN_KEY) || '' });
export function setToken(token) {
  auth.token = token || '';
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

/** True when searching, streaming and downloading are possible. */
export const canReachServer = computed(() => server.online && server.ok);

/** Full address of an API path. withAuth adds the account key (for <audio>/<video> and EventSource). */
export function apiUrl(path, { withAuth = false } = {}) {
  if (onPhone()) return engineUrl(path);
  const base = String(settings.apiBase || '').trim().replace(/\/+$/, '');
  let url = base + path;
  if (withAuth && auth.token) url += `${url.includes('?') ? '&' : '?'}t=${encodeURIComponent(auth.token)}`;
  return url;
}

function timeoutSignal(ms) {
  if (AbortSignal.timeout) return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

/** Waits for promise, but gives up when signal fires (a timeout, or the caller cancelling). */
function withTimeout(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const stop = () => {
      const e = signal.reason instanceof Error ? signal.reason : new Error('Cancelled');
      if (e.name === 'TimeoutError') reject(new Error('The music service took too long to answer. Try again.'));
      else reject(e);
    };
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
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
        if (onPhone()) await startEngine();
        const res = await fetch(apiUrl('/api/health'), { cache: 'no-store', signal: timeoutSignal(6000) });
        const h = await res.json();
        Object.assign(server, { ok: Boolean(h.ok), ffmpeg: h.ffmpeg, urls: h.urls || server.urls });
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

/**
 * JSON request to the Mantify server with friendly errors.
 * options: { method, body (object, sent as JSON), timeout, auth (send the account key) }
 */
export async function api(path, { method = 'GET', body, timeout = 30000, auth: withAuth = false, signal } = {}) {
  if (!navigator.onLine) throw new Error("You're offline. Connect to the internet and try again.");
  if (onPhone()) {
    if (isAccountPath(path)) {
      const err = new Error(PHONE_NO_ACCOUNTS);
      err.status = 503;
      throw err;
    }
    if (isCatalogPath(path)) {
      // Made on the phone itself (no request to a server).
      const data = await withTimeout(catalog(path), signal || timeoutSignal(timeout));
      server.ok = true;
      return data;
    }
    await startEngine().catch(() => {
      throw new Error(engine.error || 'Mantify’s engine did not start. Close the app and open it again.');
    });
  }
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (withAuth && auth.token) headers.Authorization = `Bearer ${auth.token}`;
  let res;
  try {
    res = await fetch(apiUrl(path), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: signal || timeoutSignal(timeout),
      cache: 'no-store',
    });
  } catch (e) {
    if (e.name === 'AbortError' && signal?.aborted) throw e;
    server.ok = false;
    checkServer();
    throw new Error(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'The server took too long to answer. Try again.' : 'Cannot reach the Mantify server.');
  }
  const data = await res.json().catch(() => ({}));
  server.ok = true;
  if (!res.ok) {
    const err = new Error(data.error || `Server error (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

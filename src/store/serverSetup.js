// Finding the Mantify server from the Android app: the app itself is on the phone, but searching,
// streaming and downloads go through the Mantify server on your computer (same Wi-Fi).
import { settings } from './settings.js';
import { checkServer } from './net.js';
import { MantifyDevice } from '../lib/native.js';

export const DEFAULT_PORT = '5000';

/** "192.168.1.20" -> "http://192.168.1.20:5000"; full addresses are kept as typed. */
export function normalizeAddress(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const hadScheme = /^https?:\/\//i.test(raw);
  try {
    const u = new URL(hadScheme ? raw : `http://${raw}`);
    const local = /^(\d{1,3}\.){3}\d{1,3}$/.test(u.hostname) || !u.hostname.includes('.') || /\.(local|lan|home)$/i.test(u.hostname);
    if (!hadScheme && !u.port && local) u.port = DEFAULT_PORT;
    return u.origin;
  } catch {
    return '';
  }
}

function timeout(ms) {
  if (AbortSignal.timeout) return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

/** True when a Mantify server answers at this address. */
export async function probe(base, ms = 3000) {
  try {
    const res = await fetch(`${base}/api/health`, { cache: 'no-store', signal: timeout(ms) });
    if (!res.ok) return false;
    const h = await res.json();
    return h?.app === 'mantify' || (Boolean(h?.ok) && 'ffmpeg' in h);
  } catch {
    return false;
  }
}

/** Saves the address and starts using it. */
export function useServer(base) {
  settings.apiBase = base;
  settings.serverPrompted = true;
  return checkServer();
}

/**
 * Looks for the Mantify server on this Wi-Fi (the phone's own network, port 5000).
 * onProgress(0..1). Returns the address found, or null.
 */
export async function scanNetwork({ onProgress, signal } = {}) {
  let addresses = [];
  try {
    addresses = (await MantifyDevice?.localAddresses())?.addresses || [];
  } catch {}
  const hosts = new Set();
  for (const a of addresses) {
    const p = String(a).split('/')[0].split('.').map(Number);
    if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) continue;
    // Home networks are almost always x.y.z.1-254 around the phone's own address.
    for (let i = 1; i < 255; i++) if (i !== p[3]) hosts.add(`${p[0]}.${p[1]}.${p[2]}.${i}`);
  }
  const queue = [...hosts];
  const total = queue.length || 1;
  let done = 0;
  let found = null;
  const worker = async () => {
    while (queue.length && !found && !signal?.aborted) {
      const base = `http://${queue.shift()}:${DEFAULT_PORT}`;
      if (await probe(base, 1500)) found ||= base;
      onProgress?.(++done / total);
    }
  };
  await Promise.all(Array.from({ length: 40 }, worker));
  return found;
}

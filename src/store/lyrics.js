// The words of a song, line by line in time with the music where the timing is known. They come from
// LRCLIB (lrclib.net), a free public lyrics library: only the artist and title are sent. What was found
// is kept on this device, so it shows at once the next time and works offline.
import { reactive } from 'vue';
import * as db from '../lib/db.js';
import { songParts } from './genres.js';

const TRY_AGAIN_MS = 14 * 864e5; // songs without words may get them later
const open = reactive({}); // track id -> { state: loading | ready | none | error, lines, synced }

function parse(text) {
  const lines = [];
  for (const row of String(text || '').split(/\r?\n/)) {
    const times = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const words = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of times) lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text: words });
  }
  return lines.sort((a, b) => a.t - b.t);
}

function best(results, track) {
  const usable = results.filter((r) => r.syncedLyrics || r.plainLyrics);
  const off = (r) => (track.duration && r.duration ? Math.abs(r.duration - track.duration) : 5);
  // Timed words only fit a recording of the same length.
  return usable.filter((r) => r.syncedLyrics && off(r) <= 4).sort((a, b) => off(a) - off(b))[0] || usable.sort((a, b) => off(a) - off(b))[0] || null;
}

async function load(track) {
  const key = `lyrics:${track.id}`;
  const kept = await db.getMeta(key).catch(() => null);
  if (kept && (!kept.none || Date.now() - kept.at < TRY_AGAIN_MS)) return kept;
  const p = songParts(track);
  if (!p) return { none: true };
  const res = await fetch(`https://lrclib.net/api/search?track_name=${encodeURIComponent(p.s)}&artist_name=${encodeURIComponent(p.a)}`, {
    signal: AbortSignal.timeout(15000),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok) throw new Error(String(res.status));
  const found = best(await res.json(), track);
  const fits = found && found.syncedLyrics && (!track.duration || !found.duration || Math.abs(found.duration - track.duration) <= 4);
  const out = !found
    ? { none: true, at: Date.now() }
    : { at: Date.now(), synced: Boolean(fits), lines: fits ? parse(found.syncedLyrics) : String(found.plainLyrics || parse(found.syncedLyrics).map((l) => l.text).join('\n')).split(/\r?\n/).map((text) => ({ t: null, text })) };
  db.setMeta(key, out).catch(() => {});
  return out;
}

/** The lyrics of a song: loads them the first time. Reactive. */
export function lyricsOf(track) {
  if (!track?.id) return { state: 'none' };
  return open[track.id] || { state: 'loading' };
}
export async function wantLyrics(track, again = false) {
  if (!track?.id || (open[track.id] && !again)) return;
  open[track.id] = { state: 'loading' };
  try {
    const r = await load({ ...track });
    open[track.id] = r.none || !r.lines?.length ? { state: 'none' } : { state: 'ready', lines: r.lines, synced: r.synced };
  } catch {
    open[track.id] = { state: 'error' };
  }
}

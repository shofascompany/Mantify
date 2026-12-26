// Telling songs and musicians apart.
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The musicians on a song or catalog item (names, lower case). */
export function artistNames(x) {
  if (!x) return [];
  if (Array.isArray(x.artists) && x.artists.length) return x.artists.map((a) => norm(a.name)).filter(Boolean);
  return String(x.artist || x.channel || '')
    .split(/\s*(?:,|&|\+|\bx\b|\bfeat\.?|\bft\.?|\bwith\b|•)\s*/i)
    .map((s) => norm(s.replace(/\s*-\s*topic$/i, '')))
    .filter(Boolean);
}

/** The same song in another version (official video, lyrics, audio...) gets the same key. */
export function songKey(x) {
  return norm(x?.title)
    .replace(/\s*[([{].*?[)\]}]/g, ' ')
    .replace(/\s+[-|]\s+.*(official|lyric|audio|video|visuali[sz]er).*$/, '')
    .replace(/\s+(ft|feat)\.?\s.*$/, '')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const catalogId = (x) => x?.youtubeId || (x?.source ? null : x?.id) || null;

/**
 * Picks a varied set from recommendations (most similar first): one song per musician, then two if
 * there are not enough; the musicians you are already hearing come last; no repeats, and never the
 * same musician twice in a row.
 */
export function diversify(items, { avoidArtists = [], avoidSongs = [], avoidIds = [], max = 25 } = {}) {
  const seed = new Set(avoidArtists.map(norm));
  const songs = new Set(avoidSongs.filter(Boolean));
  const ids = new Set(avoidIds.filter(Boolean));
  const pool = [];
  for (const x of items || []) {
    const id = catalogId(x);
    const key = songKey(x);
    if (!id || ids.has(id) || !key || songs.has(key)) continue;
    if (x.kind && x.kind !== 'song' && x.kind !== 'video') continue;
    ids.add(id);
    songs.add(key);
    pool.push({ x, artists: artistNames(x), taken: false });
  }
  const out = [];
  const used = new Map();
  const take = (limit, allowSeed) => {
    for (const p of pool) {
      if (out.length >= max) return;
      if (p.taken) continue;
      if (!allowSeed && p.artists.some((a) => seed.has(a))) continue;
      if (p.artists.some((a) => (used.get(a) || 0) >= limit)) continue;
      p.taken = true;
      out.push(p);
      for (const a of p.artists) used.set(a, (used.get(a) || 0) + 1);
    }
  };
  take(1, false);
  take(2, false);
  take(1, true);
  // Space out the musicians who appear twice.
  const clash = (a, b) => a && b && a.artists.some((n) => b.artists.includes(n));
  for (let i = 1; i < out.length; i++) {
    if (!clash(out[i - 1], out[i])) continue;
    const j = out.findIndex((p, k) => k > i && !clash(out[i - 1], p) && !clash(p, out[i + 1]));
    if (j > 0) [out[i], out[j]] = [out[j], out[i]];
  }
  return out.map((p) => p.x);
}

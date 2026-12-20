// The main colour of a catalog picture (for page headers), read through the Mantify server.
import { apiUrl } from '../store/net.js';
import { processCover } from './media.js';

const cache = new Map();

export function colorOf(url) {
  if (!url) return Promise.resolve(null);
  if (!cache.has(url)) {
    cache.set(
      url,
      (async () => {
        try {
          const res = await fetch(apiUrl(`/api/art?u=${encodeURIComponent(url)}`));
          if (!res.ok) return null;
          return (await processCover(await res.blob(), 64)).color;
        } catch {
          return null;
        }
      })(),
    );
    if (cache.size > 100) cache.delete(cache.keys().next().value);
  }
  return cache.get(url);
}

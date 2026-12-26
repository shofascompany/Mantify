// Songs with the same vibe as one song: other songs and other words, but the same feel. Used by song
// radio, Autoplay, Smart Shuffle and the DJ's endless mix.
//
// One list of similar songs always has a few odd ones in it. So several are asked for: the song's own,
// and those of the songs closest to it. What they agree on belongs together. Genre, tempo and key (when
// they are known) then lift what fits and push down what doesn't. The first song stays the measure, so a
// long queue doesn't wander off.
import { getSimilar } from './catalog.js';
import { genreOf, wantGenre } from './genres.js';
import { djSongs, tempoRatio, keyDistance } from './djSongs.js';
import { artistNames, songKey } from './songs.js';

const NEIGHBOURS = 5;

// Genres that sit well next to each other.
const FAMILIES = [
  ['piano', /amapiano|gqom|kwaito|afro.?house/],
  ['afro', /afro|dancehall|reggae|highlife|bongo|african|kizomba|soca|naija|worldwide/],
  ['hiphop', /hip|rap|trap|drill|grime/],
  ['soul', /r&b|soul|funk|gospel soul|neo/],
  ['dance', /dance|house|techno|electro|edm|trance|garage|drum|disco/],
  ['pop', /pop|singer|k-pop|vocal/],
  ['rock', /rock|metal|punk|alternative|indie|grunge/],
  ['faith', /christian|gospel|worship|religious|inspirational/],
  ['calm', /ambient|classical|jazz|lounge|new age|instrumental|acoustic|easy/],
  ['latin', /latin|reggaeton|salsa|bachata|sertanejo|urbano|mexican/],
  ['country', /country|folk|americana|bluegrass/],
];
const CLOSE = { piano: ['dance'], afro: ['soul', 'hiphop', 'dance'], hiphop: ['soul', 'afro'], soul: ['hiphop', 'afro', 'pop'], dance: ['pop', 'afro'], pop: ['soul', 'dance'], latin: ['pop'], rock: ['pop'], country: ['rock'] };
const familyOf = (t) => {
  const g = genreOf(t).toLowerCase();
  return g ? FAMILIES.find(([, re]) => re.test(g))?.[0] || '' : '';
};

// Other versions and things that aren't songs: out, unless the first song is one itself.
const ODD = /\b(karaoke|instrumental|sped[ -]?up|slowed|reverb|8d|nightcore|reaction|tutorial|cover|live|acoustic|mashup|megamix|mixtape|full album|interview|trailer|lullaby|remix)\b/i;

const idOf = (x) => x?.youtubeId || (x?.source ? null : x?.id) || null;

/**
 * seed: the song that sets the vibe. also: more songs to ask (so an endless queue keeps finding new
 * ones). quick: only the song's own list (the first songs of a queue, at once). avoidIds / avoidSongs: what was already queued. before: the artists just heard.
 * -> catalog items, the closest first, never the same artist twice in a row.
 */
export async function similarVibe(seed, { also = [], avoidIds = [], avoidSongs = [], before = [], max = 25, quick = false } = {}) {
  const seedId = idOf(seed);
  if (!seedId) return [];
  const own = await getSimilar(seedId);
  const firstArtists = new Set(artistNames(seed));
  const near = [];
  const from = new Set(firstArtists);
  for (const x of own) {
    if (quick || near.length >= NEIGHBOURS) break;
    if (idOf(x) === seedId || artistNames(x).some((a) => from.has(a))) continue; // one per artist: they each know others
    artistNames(x).forEach((a) => from.add(a));
    near.push(x);
  }
  const asked = [...near.map((x, i) => [x, 0.6 - i * 0.05]), ...also.filter((x) => idOf(x) && idOf(x) !== seedId).map((x) => [x, 0.4])];
  const lists = [[own, 1]];
  // Two at a time: the music service answers bursts with a bot check.
  for (let i = 0; i < asked.length; i += 2) {
    const got = await Promise.allSettled(asked.slice(i, i + 2).map(([x]) => getSimilar(idOf(x))));
    got.forEach((r, k) => r.status === 'fulfilled' && lists.push([r.value, asked[i + k][1], asked[i + k][0]]));
  }
  // A song whose own list has little in common with this one was the odd one out: it counts for less, and
  // so do the songs it brings.
  const ours = new Set(own.map(songKey));
  const shared = lists.map(([items]) => items.filter((x) => ours.has(songKey(x))).length / (items.length || 1));
  const most = Math.max(0.01, ...shared.slice(1));
  const odd = new Map();
  lists.forEach((l, i) => {
    if (!i) return;
    const like = shared[i] / most;
    l[1] *= 0.25 + 0.75 * like;
    odd.set(songKey(l[2]), 0.35 + 0.65 * like);
  });

  const found = new Map(); // song -> { x, score, votes }
  for (const [items, weight] of lists) {
    items.forEach((x, rank) => {
      const key = songKey(x);
      if (!key || !idOf(x)) return;
      const f = found.get(key) || { x, key, score: 0, votes: 0, own: false };
      f.score += weight * (1 - rank / (items.length + 12));
      f.votes++;
      if (items === own) f.own = true;
      found.set(key, f);
    });
  }

  const ids = new Set([seedId, ...avoidIds]);
  const songs = new Set([songKey(seed), ...avoidSongs]);
  const family = familyOf(seed);
  const oddSeed = ODD.test(seed.title || '');
  const long = (seed.duration || 200) > 600;
  const mine = djSongs[seed.id] || djSongs[`yt:${seedId}`];
  const pool = [];
  for (const f of found.values()) {
    const { x } = f;
    if (ids.has(idOf(x)) || songs.has(f.key)) continue;
    if (x.kind && x.kind !== 'song' && x.kind !== 'video') continue;
    if (!oddSeed && ODD.test(x.title || '')) continue;
    if (!long && x.duration && (x.duration < 75 || x.duration > 540)) continue;
    // Only one list knows it, and not the song's own: probably somebody else's vibe.
    if (!f.own && f.votes < 2) continue;
    let score = f.score * (1 + 0.25 * (f.votes - 1)) * (odd.get(f.key) ?? 1);
    const theirs = familyOf(x);
    if (family && theirs) score *= theirs === family ? 1.35 : CLOSE[family]?.includes(theirs) ? 0.7 : 0.15;
    const info = djSongs[`yt:${idOf(x)}`];
    if (mine && info) {
      const off = Math.abs(tempoRatio(mine.bpm, info.bpm) - 1);
      score *= off < 0.05 ? 1.25 : off < 0.12 ? 1 : 0.6;
      if (keyDistance(mine.camelot, info.camelot) <= 1) score *= 1.1;
      if (Math.abs((mine.energy || 5) - (info.energy || 5)) > 4) score *= 0.7;
    }
    pool.push({ x, score, artists: artistNames(x) });
  }
  pool.sort((a, b) => b.score - a.score);
  // Learn the genres of the best ones, for the next time round.
  if (!family) wantGenre(seed);
  pool.slice(0, 12).forEach((p) => wantGenre(p.x));
  return spread(pool, before, max);
}

/** Best first, but the same artist not again within four songs (or, if there's no other way, not twice in a row). */
function spread(pool, before, max) {
  const out = [];
  const recent = before.map((a) => [a]);
  const left = [...pool];
  while (left.length && out.length < max) {
    const free = (gap) => left.findIndex((p) => !recent.slice(-gap).some((r) => r.some((a) => p.artists.includes(a))));
    let i = free(4);
    if (i < 0) i = free(1);
    if (i < 0) break;
    const [p] = left.splice(i, 1);
    recent.push(p.artists);
    out.push(p.x);
  }
  return out;
}

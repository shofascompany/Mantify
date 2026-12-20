// Artists you follow and their new releases ("What's New"). The list of artists syncs with your
// account; which releases this device has already seen stays on the device. Every few hours the app
// asks the server for each followed artist's latest albums and singles, and anything it has not
// seen before shows up in What's New, with a dot on the bell.
import { reactive, computed, watch } from 'vue';
import { library, followArtist, unfollowArtist, isFollowing, refreshArtist } from './library.js';
import { api, canReachServer } from './net.js';
import { toast } from './ui.js';
import { plural } from '../lib/format.js';
import { router } from '../router.js';

const KEY = 'mantify.releases';
const EVERY = 6 * 3600e3;

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      seen: s.seen && typeof s.seen === 'object' ? s.seen : {}, // artistId -> release ids already known
      latest: s.latest && typeof s.latest === 'object' ? s.latest : {}, // artistId -> { name, picture, releases }
      items: Array.isArray(s.items) ? s.items : [], // new releases found, newest first
      readAt: s.readAt || 0, // What's New was last opened
      checkedAt: s.checkedAt || 0,
    };
  } catch {
    return { seen: {}, latest: {}, items: [], readAt: 0, checkedAt: 0 };
  }
}

export const releases = reactive({ ...load(), checking: false });
const save = () => {
  const { checking, ...keep } = releases;
  try {
    localStorage.setItem(KEY, JSON.stringify(keep));
  } catch {}
};

const year = (r) => Number(r?.year) || 0;
const byYear = (list) => [...list].sort((a, b) => year(b) - year(a));

/** The artists you follow, newest first. */
export const followedArtists = computed(() => library.artists);

/** Releases for What's New and the Home page: new ones first, then the latest from each artist. */
export const releaseFeed = computed(() => {
  const followed = new Map(library.artists.map((a) => [a.id, a]));
  const seen = new Set();
  const fresh = [];
  for (const r of releases.items) {
    if (!followed.has(r.artistId) || seen.has(r.id)) continue;
    seen.add(r.id);
    fresh.push({ ...r, isNew: r.foundAt > releases.readAt });
  }
  const thisYear = new Date().getFullYear();
  const latest = [];
  for (const a of library.artists) {
    const info = releases.latest[a.id];
    for (const r of info?.releases?.slice(0, 3) || []) {
      if (seen.has(r.id) || (year(r) && year(r) < thisYear - 1)) continue;
      seen.add(r.id);
      latest.push({ ...r, artistId: a.id, artistName: info.name || a.name, isNew: false });
    }
  }
  return [...fresh, ...byYear(latest)];
});

export const unreadCount = computed(() => {
  const followed = new Set(library.artists.map((a) => a.id));
  return releases.items.filter((r) => followed.has(r.artistId) && r.foundAt > releases.readAt).length;
});

export function markReleasesRead() {
  releases.readAt = Date.now();
  save();
}

/** Remembers an artist's current releases, so only later ones count as new. */
function baseline(id, info) {
  const list = byYear(info.releases || []);
  releases.seen[id] = list.map((r) => r.id);
  releases.latest[id] = { name: info.name, picture: info.picture, releases: list.slice(0, 8) };
}

/** Follow or unfollow. page: the artist page if it is open (its releases become the starting point). */
export async function toggleFollow(artist, page = null) {
  if (!artist?.id) return;
  if (isFollowing(artist.id)) {
    await unfollowArtist(artist.id);
    delete releases.seen[artist.id];
    delete releases.latest[artist.id];
    releases.items = releases.items.filter((r) => r.artistId !== artist.id);
    save();
    toast(`Unfollowed ${artist.name}`);
    return;
  }
  await followArtist({ id: artist.id, name: artist.name, picture: artist.picture || artist.thumbnail || null });
  if (page) {
    baseline(artist.id, { name: page.name, picture: page.picture, releases: [...(page.singles || []), ...(page.albums || [])] });
    save();
  } else {
    checkReleases({ ids: [artist.id] });
  }
  toast(`Following ${artist.name}. Their new releases will show up in What's New.`);
}

/** Asks the server for the latest releases of the artists you follow (at most every 6 hours). */
export async function checkReleases({ force = false, ids = null } = {}) {
  const want = (ids || library.artists.map((a) => a.id)).filter((id) => isFollowing(id));
  if (!want.length || !canReachServer.value || releases.checking) return;
  if (!ids && !force && Date.now() - releases.checkedAt < EVERY) return;
  releases.checking = true;
  let found = 0;
  try {
    for (let i = 0; i < want.length; i += 60) {
      const chunk = want.slice(i, i + 60);
      const data = await api(`/api/releases?ids=${chunk.join(',')}`, { timeout: 180000 });
      const now = Date.now();
      const thisYear = new Date().getFullYear();
      for (const [id, info] of Object.entries(data.artists || {})) {
        if (!isFollowing(id)) continue;
        refreshArtist(id, { name: info.name, picture: info.picture });
        const known = releases.seen[id];
        if (!known) {
          baseline(id, info); // followed on another device or from search: start from here
          continue;
        }
        const list = byYear(info.releases || []);
        const fresh = list.filter((r) => !known.includes(r.id) && (!year(r) || year(r) >= thisYear - 1));
        for (const r of fresh.reverse()) releases.items.unshift({ ...r, artistId: id, artistName: info.name, foundAt: now });
        found += fresh.length;
        releases.seen[id] = [...new Set([...known, ...list.map((r) => r.id)])].slice(-300);
        releases.latest[id] = { name: info.name, picture: info.picture, releases: list.slice(0, 8) };
      }
    }
    releases.items = releases.items.slice(0, 150);
    if (!ids) releases.checkedAt = Date.now();
    save();
    if (found) toast(`${plural(found, 'new release')} from artists you follow`, { action: { label: 'Show', run: () => router.push('/whats-new') }, timeout: 6000 });
  } catch {
    /* tried again later */
  } finally {
    releases.checking = false;
  }
}

/** Starts checking for new releases now and every few hours while the app is open. */
export function initArtists() {
  setTimeout(() => checkReleases(), 4000);
  setInterval(() => checkReleases(), 30 * 60e3);
  watch(canReachServer, (ok) => ok && checkReleases());
  // Artists followed on another device: start their releases from now.
  watch(
    () => library.artists.map((a) => a.id).join(),
    () => {
      const missing = library.artists.filter((a) => !releases.seen[a.id]).map((a) => a.id);
      if (missing.length) checkReleases({ ids: missing });
    },
  );
}

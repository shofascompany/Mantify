// Fast song / video / playlist search through the provider's own web API (no yt-dlp start-up cost).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WEB = { clientName: 'WEB', clientVersion: '2.20251201.01.00', hl: 'en' };
const MUSIC = { clientName: 'WEB_REMIX', clientVersion: '1.20251201.01.00', hl: 'en' };
const VIDEOS_ONLY = 'EgIQAQ==';
const PLAYLISTS_ONLY = 'EgIQAw==';
const SONGS_ONLY = 'EgWKAQIIAWoKEAkQBRAKEAMQBA==';

// The Android app runs this file too (src/lib/phoneApi.js) and passes its own fetch, which sends the
// requests out through the app; the server uses the global fetch.
let request = (...args) => fetch(...args);
export function useFetch(fn) {
  request = fn;
}

async function innertube(host, client, endpoint, body, timeout = 10000) {
  try {
    return await innertubeOnce(host, client, endpoint, body, timeout);
  } catch (e) {
    // One quick retry: slow or flaky networks often succeed on the second try.
    return innertubeOnce(host, client, endpoint, body, timeout + 5000);
  }
}

async function innertubeOnce(host, client, endpoint, body, timeout) {
  const res = await request(`https://${host}/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': UA,
      origin: `https://${host}`,
      'x-youtube-client-name': client === WEB ? '1' : '67',
      'x-youtube-client-version': client.clientVersion,
    },
    body: JSON.stringify({ context: { client }, ...body }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`The music service answered with an error (${res.status}).`);
  return res.json();
}

const text = (t) => (t ? t.simpleText ?? (t.runs || []).map((r) => r.text).join('') : '');
export function parseDuration(s) {
  if (!s || !/^\d+(:\d+){1,2}$/.test(s.trim())) return null;
  return s.trim().split(':').reduce((a, n) => a * 60 + Number(n), 0);
}
const parseViews = (s) => Number(String(s || '').replace(/[^\d]/g, '')) || null;
const ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** YouTube videos (music videos, lyrics videos, live versions, covers...). */
export async function searchVideos(q) {
  const j = await innertube('www.youtube.com', WEB, 'search', { query: q, params: VIDEOS_ONLY });
  const sections = j?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  const out = [];
  for (const s of sections) {
    for (const it of s.itemSectionRenderer?.contents || []) {
      const v = it.videoRenderer;
      if (!v || !ID_RE.test(v.videoId || '')) continue;
      const duration = parseDuration(text(v.lengthText));
      if (!duration) continue; // live streams and premieres can't be converted
      out.push({
        id: v.videoId,
        kind: 'video',
        title: text(v.title),
        channel: text(v.ownerText || v.longBylineText),
        duration,
        views: parseViews(text(v.viewCountText)),
        thumbnail: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
      });
    }
  }
  return out;
}

/** Playlists (community and official), opened later with /api/playlist. */
export async function searchPlaylists(q) {
  const j = await innertube('www.youtube.com', WEB, 'search', { query: q, params: PLAYLISTS_ONLY });
  const sections = j?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  const out = [];
  const seen = new Set();
  const add = (p) => {
    // Mixes (RD...) are endless radio lists, not real playlists.
    if (!p.id || seen.has(p.id) || /^RD/.test(p.id) || !/^[\w-]{10,}$/.test(p.id)) return;
    seen.add(p.id);
    out.push(p);
  };
  for (const s of sections) {
    for (const it of s.itemSectionRenderer?.contents || []) {
      const l = it.lockupViewModel;
      if (l) {
        if (l.contentType && !/PLAYLIST|ALBUM/.test(l.contentType)) continue;
        const meta = l.metadata?.lockupMetadataViewModel;
        const thumbVm = l.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel;
        const sources = thumbVm?.image?.sources || [];
        let count = null;
        for (const o of thumbVm?.overlays || []) {
          for (const b of o.thumbnailOverlayBadgeViewModel?.thumbnailBadges || []) {
            const n = parseViews(b.thumbnailBadgeViewModel?.text);
            if (n) count = n;
          }
        }
        add({
          id: l.contentId,
          kind: 'playlist',
          title: meta?.title?.content || 'Playlist',
          owner: meta?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content || '',
          count,
          thumbnail: sources.length ? sources[sources.length - 1].url : null,
        });
        continue;
      }
      const p = it.playlistRenderer;
      if (p) {
        const thumbs = p.thumbnails?.[0]?.thumbnails || p.thumbnail?.thumbnails || [];
        add({
          id: p.playlistId,
          kind: 'playlist',
          title: text(p.title) || 'Playlist',
          owner: text(p.shortBylineText || p.longBylineText),
          count: Number(p.videoCount) || null,
          thumbnail: thumbs.length ? thumbs[thumbs.length - 1].url : null,
        });
      }
    }
  }
  return out;
}

const resizeArt = (url, size) => url.replace(/=w\d+-h\d+[^/]*$/, `=w${size}-h${size}-l90-rj`);

/** YouTube Music "Songs": official audio with the real title, artist and album. */
export async function searchSongs(q) {
  const j = await innertube('music.youtube.com', MUSIC, 'search', { query: q, params: SONGS_ONLY });
  const tabs = j?.contents?.tabbedSearchResultsRenderer?.tabs || [];
  const sections = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  const out = [];
  for (const s of sections) {
    for (const it of s.musicShelfRenderer?.contents || []) {
      const r = it.musicResponsiveListItemRenderer;
      if (!r) continue;
      const id =
        r.playlistItemData?.videoId ||
        r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
      if (!ID_RE.test(id || '')) continue;
      const cols = r.flexColumns || [];
      const title = text(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text);
      const runs = cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
      const groups = runs.map((x) => x.text).join('').split(' • ').map((g) => g.trim());
      if (/^(song|video)$/i.test(groups[0])) groups.shift();
      const albumRun = runs.find(
        (x) => x.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ALBUM',
      );
      const durationText = groups.find((g) => /^\d+(:\d+){1,2}$/.test(g));
      const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const art = thumbs.length ? thumbs[thumbs.length - 1].url : null;
      const explicit = (r.badges || []).some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE');
      out.push({
        id,
        kind: 'song',
        title,
        artist: groups[0] || 'Unknown artist',
        artists: artistsOf(runs),
        album: albumRun ? albumRun.text : '',
        albumId: albumRun?.navigationEndpoint?.browseEndpoint?.browseId || null,
        duration: parseDuration(durationText),
        explicit,
        thumbnail: art ? resizeArt(art, 226) : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        cover: art ? resizeArt(art, 600) : null,
      });
    }
  }
  return out;
}

// ---------- the music catalog: mixed results, artists, albums, playlists, similar songs ----------
const ALBUMS_ONLY = 'EgWKAQIYAWoKEAkQBRAKEAMQBA==';
const ARTISTS_ONLY = 'EgWKAQIgAWoKEAkQBRAKEAMQBA==';
const LABELS = /^(Song|Video|Single|Album|EP|Artist|Playlist|Profile|Episode|Podcast|Station)$/;
const pageType = (e) => e?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
const videoType = (e) => e?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType || '';
const thumbsOf = (t) => t?.musicThumbnailRenderer?.thumbnail?.thumbnails || t?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails || t?.thumbnail?.thumbnails || t?.thumbnails || [];
const isGoogleArt = (url) => /googleusercontent\.com|ggpht\.com/.test(url || '');
/** The largest picture, resized when the image service allows it (crop = square, for artists). */
function picture(thumbs, size, crop = false) {
  const url = thumbs?.length ? thumbs[thumbs.length - 1].url : null;
  if (!url) return null;
  if (!isGoogleArt(url)) return url.split('?')[0];
  return url.replace(/=w\d+-h\d+[^/]*$/, `=w${size}-h${size}${crop ? '-p' : ''}-l90-rj`);
}
const groupsOf = (runs) =>
  (runs || [])
    .map((r) => r.text)
    .join('')
    .split(' • ')
    .map((g) => g.trim())
    .filter(Boolean);
function artistsOf(runs) {
  const out = [];
  for (const r of runs || []) {
    const t = pageType(r.navigationEndpoint);
    if (t === 'MUSIC_PAGE_TYPE_ARTIST' || t === 'MUSIC_PAGE_TYPE_USER_CHANNEL') out.push({ id: r.navigationEndpoint.browseEndpoint.browseId, name: r.text });
  }
  return out;
}
const albumRunOf = (runsList) => runsList.flat().find((x) => pageType(x?.navigationEndpoint) === 'MUSIC_PAGE_TYPE_ALBUM');
const countOf = (s) => Number(String(s || '').match(/([\d,]+)\s+(songs?|tracks?|videos?)/i)?.[1]?.replace(/,/g, '')) || null;
const isStat = (g) => /\b(views|plays|monthly audience|subscribers)$/i.test(g);
const isYear = (g) => /^\d{4}$/.test(g);
const isDuration = (g) => /^\d+(:\d+){1,2}$/.test(g);

/**
 * One catalog entry from its parts (search rows, top result cards, carousels and queues all use it).
 * Returns a song, video, album, artist or playlist, or null for things Mantify doesn't show.
 */
function makeItem({ title, runs = [], allRuns = [], browse = null, watch = null, videoId = null, thumbs = [], explicit = false, extra = '', fixed = '' }) {
  const groups = groupsOf(runs);
  const label = LABELS.test(groups[0] || '') ? groups.shift() : '';
  const artists = artistsOf(runs);
  const stat = extra || groups.find(isStat) || '';
  const id = videoId || watch?.watchEndpoint?.videoId;
  if (!browse?.browseEndpoint && ID_RE.test(id || '')) {
    const vt = videoType(watch);
    if (/PODCAST/.test(vt) || label === 'Episode') return null;
    const isSong = label === 'Song' || (!label && vt === 'MUSIC_VIDEO_TYPE_ATV');
    const by = groups.find((g) => !isStat(g) && !isDuration(g) && !isYear(g)) || artists.map((a) => a.name).join(', ');
    const albumRun = albumRunOf([runs, ...allRuns]);
    const art = thumbs.length ? thumbs[thumbs.length - 1].url : null;
    const google = isGoogleArt(art);
    return {
      id,
      kind: isSong ? 'song' : 'video',
      label: isSong ? 'Song' : 'Video',
      title,
      artist: by || 'Unknown artist',
      channel: by || '',
      artists,
      album: albumRun ? albumRun.text : '',
      albumId: albumRun?.navigationEndpoint?.browseEndpoint?.browseId || null,
      duration: parseDuration(groups.find(isDuration) || fixed),
      explicit,
      extra: stat,
      thumbnail: google ? picture(thumbs, 226) : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      cover: google ? picture(thumbs, 600) : null,
    };
  }
  const b = browse?.browseEndpoint;
  if (!b) return null;
  const type = pageType(browse);
  if (type === 'MUSIC_PAGE_TYPE_ALBUM') {
    return {
      id: b.browseId,
      kind: 'album',
      label: label || 'Album',
      title,
      artist: groups.find((g) => !isYear(g) && !isStat(g)) || artists.map((a) => a.name).join(', '),
      artists,
      year: groups.find(isYear) || '',
      explicit,
      thumbnail: picture(thumbs, 300),
      cover: picture(thumbs, 600),
    };
  }
  if (type === 'MUSIC_PAGE_TYPE_ARTIST') {
    return { id: b.browseId, kind: 'artist', label: 'Artist', title, name: title, subtitle: groups.filter((g) => g !== title).join(' • '), thumbnail: picture(thumbs, 300, true) };
  }
  if (type === 'MUSIC_PAGE_TYPE_PLAYLIST') {
    const listId = b.browseId.replace(/^VL/, '');
    if (!/^[\w-]{10,}$/.test(listId)) return null;
    return {
      id: listId,
      kind: 'playlist',
      label: 'Playlist',
      title,
      owner: groups.find((g) => !isStat(g) && !/\d+\s+(songs?|tracks?)$/i.test(g)) || '',
      count: countOf(groups.join(' • ')),
      thumbnail: picture(thumbs, 300),
    };
  }
  return null;
}

/** A row of a list (search results, top songs, album tracks, playlist songs). */
function listItem(r) {
  if (!r) return null;
  const cols = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text);
  const play = r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint;
  const titleNav = cols[0]?.runs?.[0]?.navigationEndpoint;
  return makeItem({
    title: text(cols[0]),
    runs: cols[1]?.runs || [],
    allRuns: cols.slice(2).map((c) => c?.runs || []),
    browse: r.navigationEndpoint?.browseEndpoint ? r.navigationEndpoint : null,
    watch: titleNav?.watchEndpoint ? titleNav : play?.watchEndpoint ? play : null,
    videoId: r.playlistItemData?.videoId,
    thumbs: thumbsOf(r.thumbnail),
    explicit: (r.badges || []).some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE'),
    extra: cols.slice(2).map(text).find(isStat) || '',
    fixed: text(r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text),
  });
}

/** A card of a carousel (albums, singles, videos, related artists, playlists). */
function cardItem(x) {
  if (!x) return null;
  const nav = x.navigationEndpoint;
  return makeItem({
    title: text(x.title),
    runs: x.subtitle?.runs || [],
    browse: nav?.browseEndpoint ? nav : null,
    watch: nav?.watchEndpoint ? nav : null,
    thumbs: thumbsOf(x.thumbnailRenderer),
    explicit: (x.subtitleBadges || []).some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE'),
  });
}

const compact = (list) => list.filter(Boolean);
const uniqueBy = (list) => {
  const seen = new Set();
  return list.filter((x) => {
    const k = `${x.kind}:${x.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** Everything for a search, like the catalog's own "All" view: the top result, then a mixed list. */
export async function searchAll(q) {
  const j = await innertube('music.youtube.com', MUSIC, 'search', { query: q });
  const sections = j?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  let top = null;
  const items = [];
  for (const s of sections) {
    const card = s.musicCardShelfRenderer;
    if (card) {
      const t = card.title?.runs?.[0]?.navigationEndpoint || card.onTap;
      top = makeItem({
        title: text(card.title),
        runs: card.subtitle?.runs || [],
        browse: t?.browseEndpoint ? t : null,
        watch: t?.watchEndpoint ? t : null,
        thumbs: thumbsOf(card.thumbnail),
      });
      for (const c of card.contents || []) items.push(listItem(c.musicResponsiveListItemRenderer));
      continue;
    }
    for (const c of s.itemSectionRenderer?.contents || s.musicShelfRenderer?.contents || []) items.push(listItem(c.musicResponsiveListItemRenderer));
  }
  if (top?.kind === 'video' || top?.kind === 'song') top.thumbnail = top.cover || `https://i.ytimg.com/vi/${top.id}/hqdefault.jpg`;
  const list = uniqueBy(compact(items)).filter((x) => !(top && x.kind === top.kind && x.id === top.id));
  return { top, results: list };
}

async function filteredSearch(q, params) {
  const j = await innertube('music.youtube.com', MUSIC, 'search', { query: q, params });
  const sections = j?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  return uniqueBy(compact(sections.flatMap((s) => (s.musicShelfRenderer?.contents || []).map((c) => listItem(c.musicResponsiveListItemRenderer)))));
}
export const searchAlbums = (q) => filteredSearch(q, ALBUMS_ONLY).then((l) => l.filter((x) => x.kind === 'album'));
export const searchArtists = (q) => filteredSearch(q, ARTISTS_ONLY).then((l) => l.filter((x) => x.kind === 'artist'));

/** An artist's page: picture, listeners, top songs, albums, singles, videos, and artists fans also like. */
export async function getArtist(id) {
  const j = await innertube('music.youtube.com', MUSIC, 'browse', { browseId: id });
  const h = j?.header?.musicImmersiveHeaderRenderer || j?.header?.musicVisualHeaderRenderer || j?.header?.musicHeaderRenderer || {};
  const name = text(h.title);
  if (!name) throw new Error('Artist not found.');
  const thumbs = thumbsOf(h.thumbnail || h.foregroundThumbnail);
  const sections = j?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  const out = {
    id,
    name,
    audience: text(h.monthlyListenerCount),
    subscribers: text(h.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText),
    picture: picture(thumbs, 544, true),
    banner: thumbs.length ? thumbs[thumbs.length - 1].url : null,
    description: '',
    topSongs: [],
    topSongsList: null,
    albums: [],
    singles: [],
    videos: [],
    playlists: [],
    related: [],
  };
  for (const s of sections) {
    if (s.musicShelfRenderer) {
      const shelf = s.musicShelfRenderer;
      out.topSongs = compact((shelf.contents || []).map((c) => listItem(c.musicResponsiveListItemRenderer))).filter((x) => x.kind === 'song' || x.kind === 'video');
      for (const t of out.topSongs) t.kind = 'song';
      const more = shelf.bottomEndpoint?.browseEndpoint?.browseId || shelf.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;
      if (more) out.topSongsList = more.replace(/^VL/, '');
    } else if (s.musicCarouselShelfRenderer) {
      const c = s.musicCarouselShelfRenderer;
      const title = text(c.header?.musicCarouselShelfBasicHeaderRenderer?.title);
      const items = compact((c.contents || []).map((x) => cardItem(x.musicTwoRowItemRenderer)));
      if (/^albums$/i.test(title)) out.albums = items.filter((x) => x.kind === 'album');
      else if (/^singles/i.test(title)) out.singles = items.filter((x) => x.kind === 'album').map((x) => ({ ...x, label: x.label === 'Album' ? 'Single' : x.label }));
      else if (/^videos$/i.test(title)) out.videos = items.filter((x) => x.kind === 'video' || x.kind === 'song');
      else if (/also like/i.test(title)) out.related = items.filter((x) => x.kind === 'artist');
      else if (/^(featured on|playlists)/i.test(title)) out.playlists.push(...items.filter((x) => x.kind === 'playlist'));
    } else if (s.musicDescriptionShelfRenderer) {
      out.description = text(s.musicDescriptionShelfRenderer.description).slice(0, 1200);
    }
  }
  for (const a of [...out.albums, ...out.singles]) if (!a.artist) a.artist = name;
  return out;
}

/** The catalog's moods and genres: [{ id, title, group: 'mood' | 'genre' }] (id opens it with getMood). */
export async function getMoods() {
  const j = await innertube('music.youtube.com', MUSIC, 'browse', { browseId: 'FEmusic_moods_and_genres' });
  const sections = j?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  const out = [];
  for (const s of sections) {
    const g = s.gridRenderer;
    if (!g) continue;
    const group = /genre/i.test(text(g.header?.gridHeaderRenderer?.title)) ? 'genre' : 'mood';
    for (const i of g.items || []) {
      const b = i.musicNavigationButtonRenderer;
      const ep = b?.clickCommand?.browseEndpoint;
      if (ep?.params && text(b.buttonText)) out.push({ id: ep.params, title: text(b.buttonText), group });
    }
  }
  if (!out.length) throw new Error('Genres and moods could not be loaded.');
  return out;
}

/** One mood or genre: its name and shelves of playlists ({ title, items }). */
export async function getMood(params) {
  const j = await innertube('music.youtube.com', MUSIC, 'browse', { browseId: 'FEmusic_moods_and_genres_category', params });
  const sections = j?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  const shelves = [];
  for (const s of sections) {
    const c = s.musicCarouselShelfRenderer || s.gridRenderer;
    if (!c) continue;
    const title = text(c.header?.musicCarouselShelfBasicHeaderRenderer?.title) || text(c.header?.gridHeaderRenderer?.title);
    const items = compact((c.contents || c.items || []).map((x) => cardItem(x.musicTwoRowItemRenderer))).filter((x) => x.kind === 'playlist' || x.kind === 'album');
    if (items.length) shelves.push({ title, items });
  }
  if (!shelves.length) throw new Error('Nothing was found for this genre.');
  return { id: params, title: text(j?.header?.musicHeaderRenderer?.title), shelves };
}

/** An album, single or EP with all its songs. */
export async function getAlbum(id) {
  const j = await innertube('music.youtube.com', MUSIC, 'browse', { browseId: id });
  const two = j?.contents?.twoColumnBrowseResultsRenderer;
  const h = two?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer;
  if (!h) throw new Error('Album not found.');
  const groups = groupsOf(h.subtitle?.runs);
  const strap = h.straplineTextOne?.runs || [];
  const artists = artistsOf(strap);
  const artist = text(h.straplineTextOne) || artists.map((a) => a.name).join(', ');
  const thumbs = thumbsOf(h.thumbnail);
  const cover = picture(thumbs, 600);
  let playlistId = null;
  for (const b of h.buttons || []) {
    const e = b.musicPlayButtonRenderer?.playNavigationEndpoint;
    playlistId ||= e?.watchPlaylistEndpoint?.playlistId || e?.watchEndpoint?.playlistId || null;
  }
  const title = text(h.title);
  const sections = two?.secondaryContents?.sectionListRenderer?.contents || [];
  const items = [];
  const more = [];
  for (const s of sections) {
    for (const c of s.musicShelfRenderer?.contents || []) {
      const t = listItem(c.musicResponsiveListItemRenderer);
      if (!t || (t.kind !== 'song' && t.kind !== 'video')) continue;
      Object.assign(t, {
        kind: 'song',
        label: 'Song',
        artist: t.artist && t.artist !== 'Unknown artist' ? t.artist : artist,
        artists: t.artists.length ? t.artists : artists,
        album: title,
        albumId: id,
        thumbnail: picture(thumbs, 226) || t.thumbnail,
        cover: cover || t.cover,
      });
      items.push(t);
    }
    const car = s.musicCarouselShelfRenderer;
    if (car) more.push(...compact((car.contents || []).map((x) => cardItem(x.musicTwoRowItemRenderer))).filter((x) => x.kind === 'album'));
  }
  return {
    id,
    kind: 'album',
    label: LABELS.test(groups[0] || '') ? groups[0] : 'Album',
    title,
    artist,
    artists,
    year: groups.find(isYear) || '',
    info: text(h.secondSubtitle),
    description: text(h.description?.musicDescriptionShelfRenderer?.description).slice(0, 600),
    thumbnail: picture(thumbs, 300),
    cover,
    playlistId,
    items,
    more: more.filter((a) => a.id !== id).map((a) => ({ ...a, artist: a.artist || artist })),
  };
}

/** A playlist with its songs (real song names, artists and lengths), up to `limit` songs. */
export async function getPlaylistSongs(listId, limit = 300) {
  const j = await innertube('music.youtube.com', MUSIC, 'browse', { browseId: `VL${listId}` });
  const two = j?.contents?.twoColumnBrowseResultsRenderer;
  const head = two?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0];
  const h = head?.musicResponsiveHeaderRenderer || head?.musicEditablePlaylistDetailHeaderRenderer?.header?.musicResponsiveHeaderRenderer;
  const shelf = two?.secondaryContents?.sectionListRenderer?.contents?.find((s) => s.musicPlaylistShelfRenderer)?.musicPlaylistShelfRenderer;
  if (!h || !shelf) throw new Error('Playlist not found.');
  const items = [];
  let rows = shelf.contents || [];
  for (let page = 0; page < 10; page++) {
    let token = null;
    for (const c of rows) {
      if (c.continuationItemRenderer) token = c.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token;
      const t = listItem(c.musicResponsiveListItemRenderer);
      if (t && (t.kind === 'song' || t.kind === 'video')) items.push(t);
    }
    if (!token || items.length >= limit) break;
    const more = await innertube('music.youtube.com', MUSIC, 'browse', { continuation: token });
    rows = more?.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems || [];
    if (!rows.length) break;
  }
  const thumbs = thumbsOf(h.thumbnail);
  return {
    id: listId,
    title: text(h.title) || 'Playlist',
    owner:
      text(h.straplineTextOne) ||
      h.facepile?.avatarStackViewModel?.text?.content ||
      groupsOf(h.subtitle?.runs).find((g) => !/^playlist$/i.test(g) && !isYear(g) && !isStat(g)) ||
      '',
    description: text(h.description?.musicDescriptionShelfRenderer?.description).slice(0, 300),
    thumbnail: picture(thumbs, 544) || (items[0] ? `https://i.ytimg.com/vi/${items[0].id}/hqdefault.jpg` : null),
    items: uniqueBy(items).slice(0, limit),
  };
}

/** Songs like this one (the catalog's radio for it), most similar first. */
export async function getRadio(videoId) {
  const j = await innertube('music.youtube.com', MUSIC, 'next', {
    videoId,
    playlistId: `RDAMVM${videoId}`,
    params: 'wAEB',
    isAudioOnly: true,
    enablePersistentPlaylistPanel: true,
    tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
  });
  const panel =
    j?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content
      ?.playlistPanelRenderer;
  const out = [];
  for (const c of panel?.contents || []) {
    const v = c.playlistPanelVideoRenderer || c.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    if (!v || !ID_RE.test(v.videoId || '')) continue;
    const vt = videoType(v.navigationEndpoint);
    if (/PODCAST/.test(vt)) continue;
    const thumbs = thumbsOf(v.thumbnail);
    const art = thumbs.length ? thumbs[thumbs.length - 1].url : null;
    const google = isGoogleArt(art);
    const by = text(v.shortBylineText);
    const albumRun = albumRunOf([v.longBylineText?.runs || []]);
    out.push({
      id: v.videoId,
      kind: vt === 'MUSIC_VIDEO_TYPE_ATV' ? 'song' : 'video',
      title: text(v.title),
      artist: by || 'Unknown artist',
      channel: by,
      artists: artistsOf(v.longBylineText?.runs),
      album: albumRun ? albumRun.text : '',
      albumId: albumRun?.navigationEndpoint?.browseEndpoint?.browseId || null,
      duration: parseDuration(text(v.lengthText)),
      explicit: (v.badges || []).some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE'),
      thumbnail: google ? picture(thumbs, 226) : `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
      cover: google ? picture(thumbs, 600) : null,
    });
  }
  return out;
}

/** Search-as-you-type suggestions. */
export async function suggest(q) {
  const res = await request(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=en&q=${encodeURIComponent(q)}`, {
    headers: { 'user-agent': UA },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return [];
  const charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') || '')?.[1] || 'utf-8';
  const json = JSON.parse(new TextDecoder(charset).decode(await res.arrayBuffer()));
  return (json[1] || []).filter((s) => typeof s === 'string').slice(0, 8);
}

/** Title + channel of one video, quickly. */
export async function oembed(id) {
  const res = await request(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'This video is private or unavailable.' : 'Video not found.');
  const j = await res.json();
  return { title: j.title || '', channel: j.author_name || '' };
}

/** Opens connections early so the first search is quick. */
export function warmUp() {
  for (const host of ['www.youtube.com', 'music.youtube.com', 'i.ytimg.com']) request(`https://${host}/`, { method: 'HEAD' }).catch(() => {});
}

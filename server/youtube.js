// Fast song / video / playlist search through the provider's own web API (no yt-dlp start-up cost).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WEB = { clientName: 'WEB', clientVersion: '2.20251201.01.00', hl: 'en' };
const MUSIC = { clientName: 'WEB_REMIX', clientVersion: '1.20251201.01.00', hl: 'en' };
const VIDEOS_ONLY = 'EgIQAQ==';
const PLAYLISTS_ONLY = 'EgIQAw==';
const SONGS_ONLY = 'EgWKAQIIAWoKEAkQBRAKEAMQBA==';

async function innertube(host, client, endpoint, body, timeout = 10000) {
  try {
    return await innertubeOnce(host, client, endpoint, body, timeout);
  } catch (e) {
    // One quick retry: slow or flaky networks often succeed on the second try.
    return innertubeOnce(host, client, endpoint, body, timeout + 5000);
  }
}

async function innertubeOnce(host, client, endpoint, body, timeout) {
  const res = await fetch(`https://${host}/youtubei/v1/${endpoint}?prettyPrint=false`, {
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
        album: albumRun ? albumRun.text : '',
        duration: parseDuration(durationText),
        explicit,
        thumbnail: art ? resizeArt(art, 226) : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        cover: art ? resizeArt(art, 600) : null,
      });
    }
  }
  return out;
}

/** Search-as-you-type suggestions. */
export async function suggest(q) {
  const res = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=en&q=${encodeURIComponent(q)}`, {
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
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'This video is private or unavailable.' : 'Video not found.');
  const j = await res.json();
  return { title: j.title || '', channel: j.author_name || '' };
}

/** Opens connections early so the first search is quick. */
export function warmUp() {
  for (const host of ['www.youtube.com', 'music.youtube.com', 'i.ytimg.com']) fetch(`https://${host}/`, { method: 'HEAD' }).catch(() => {});
}

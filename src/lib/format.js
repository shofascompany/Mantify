export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatTotal(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h) return `${h} hr ${m} min`;
  return m ? `${m} min` : `${Math.round(sec)} sec`;
}

export function formatViews(n) {
  if (n == null) return '';
  return `${new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)} views`;
}

export function formatBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i > 1 ? 1 : 0)} ${u[i]}`;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function relativeDate(ts) {
  if (!ts) return '';
  const diff = (ts - Date.now()) / 1000;
  const steps = [
    [60, 'second'],
    [3600, 'minute', 60],
    [86400, 'hour', 3600],
    [86400 * 7, 'day', 86400],
    [86400 * 30, 'week', 86400 * 7],
  ];
  const abs = Math.abs(diff);
  if (abs < 60) return 'just now';
  for (const [limit, unit, div] of steps.slice(1)) {
    if (abs < limit) return rtf.format(Math.round(diff / div), unit);
  }
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// "Burna Boy - Last Last (Official Music Video)" -> { artist: "Burna Boy", title: "Last Last" }
const NOISE =
  /\s*[([](?:official\s*)?(?:music\s*|lyrics?\s*|lyric\s*|audio\s*|hd\s*|4k\s*|hq\s*|visuali[sz]er\s*|video\s*|clip\s*|explicit\s*|remastered\s*|\d{4}\s*)+[)\]]\s*/gi;
export function cleanTitle(title) {
  return String(title || '')
    .replace(NOISE, ' ')
    .replace(/\s*\|\s*official.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitArtistTitle(rawTitle, fallbackArtist) {
  const t = cleanTitle(rawTitle);
  const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: fallbackArtist || 'Unknown artist', title: t || rawTitle };
}

export function uid() {
  return (crypto.randomUUID && crypto.randomUUID()) || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

export function youtubeId(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else id = (u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/) || [])[1];
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

// Reads playlists out of a file from another music app: the "download your data" file (a .zip, or the
// Playlist1.json inside it), or a .csv with one song per line (the playlist is named after the file).
// -> [{ name, description, songs: [{ id, title, artist, seconds }] }]

const songId = (uri, title, artist) => /track[:/]([A-Za-z0-9]{22})/.exec(uri || '')?.[1] || `${title}|${artist}`.toLowerCase();

function fromJson(text) {
  const d = JSON.parse(text);
  return (Array.isArray(d?.playlists) ? d.playlists : []).map((p) => ({
    name: String(p.name || 'Playlist'),
    description: String(p.description || ''),
    songs: (p.items || [])
      .map((i) => i?.track)
      .filter((t) => t?.trackName)
      .map((t) => ({ id: songId(t.trackUri, t.trackName, t.artistName), title: t.trackName, artist: t.artistName || '', seconds: 0 })),
  }));
}

function csvRows(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      rows.at(-1).push(cell.replace(/\r$/, ''));
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.some(Boolean));
}
function fromCsv(text, name) {
  const [head = [], ...rows] = csvRows(text.replace(/^\uFEFF/, ''));
  const col = (re) => head.findIndex((h) => re.test(h.trim()));
  const [title, artist, ms, uri] = [col(/^(track name|title|song|name)$/i), col(/^artist( name)?(\(s\)|s)?$/i), col(/duration.*ms/i), col(/^(track|spotify) (uri|id)$/i)];
  if (title < 0) return [];
  const songs = rows
    .filter((r) => r[title])
    .map((r) => {
      const who = (r[artist] || '').split(/[,;]/)[0].trim();
      return { id: songId(/^\w{22}$/.test(r[uri] || '') ? `track:${r[uri]}` : r[uri], r[title], who), title: r[title], artist: who, seconds: Math.round((Number(r[ms]) || 0) / 1000) };
    });
  return [{ name: name.replace(/\.csv$/i, '').replace(/_/g, ' '), description: '', songs }];
}

/** The files in a .zip whose name matches: [{ name, text }]. */
async function unzip(blob, wanted) {
  const v = new DataView(await blob.arrayBuffer());
  let end = v.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('That file could not be opened.');
  const out = [];
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0 && v.getUint32(at, true) === 0x02014b50; n--) {
    const nameLen = v.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(v.buffer, at + 46, nameLen)).replace(/\\/g, '/');
    if (wanted.test(name)) {
      const local = v.getUint32(at + 42, true);
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      let data = new Blob([new Uint8Array(v.buffer, start, v.getUint32(at + 20, true))]).stream();
      if (v.getUint16(at + 10, true) === 8) data = data.pipeThrough(new DecompressionStream('deflate-raw'));
      out.push({ name: name.split('/').pop(), text: await new Response(data).text() });
    }
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

export async function readPlaylistFiles(files) {
  const texts = [];
  for (const f of files) {
    if ((await f.slice(0, 2).text()) === 'PK') texts.push(...(await unzip(f, /(^|\/)(playlist\d*\.json|[^/]+\.csv)$/i)));
    else texts.push({ name: f.name, text: await f.text() });
  }
  const lists = [];
  for (const { name, text } of texts) {
    try {
      lists.push(...(/^\s*[{[]/.test(text) ? fromJson(text) : fromCsv(text, name)));
    } catch {}
  }
  const found = lists.filter((p) => p.songs.length);
  if (!found.length) throw new Error('No playlists were found in that file. Choose the .zip you downloaded, or the Playlist1.json inside it.');
  return found;
}

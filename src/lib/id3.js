// Minimal ID3v2 reader: title, artist, album and embedded cover picture.

const synchsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
const uint32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

function decode(bytes, enc) {
  const label = enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : enc === 3 ? 'utf-8' : 'windows-1252';
  try {
    return new TextDecoder(label).decode(bytes).replace(/\u0000+$/g, '').replace(/\u0000/g, ' / ').trim();
  } catch {
    return '';
  }
}

// Index just past the text terminator that starts at `from` (1 zero byte, or 2 for UTF-16).
function skipTerminated(bytes, from, enc) {
  if (enc === 1 || enc === 2) {
    for (let i = from; i + 1 < bytes.length; i += 2) if (bytes[i] === 0 && bytes[i + 1] === 0) return i + 2;
  } else {
    for (let i = from; i < bytes.length; i++) if (bytes[i] === 0) return i + 1;
  }
  return bytes.length;
}

function readPicture(data, v22) {
  const enc = data[0];
  let i = 1;
  let mime;
  if (v22) {
    const fmt = String.fromCharCode(data[1], data[2], data[3]).toLowerCase();
    mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
    i = 4;
  } else {
    const end = skipTerminated(data, 1, 0);
    mime = new TextDecoder('windows-1252').decode(data.subarray(1, end - 1)) || 'image/jpeg';
    i = end;
  }
  i += 1; // picture type
  i = skipTerminated(data, i, enc); // description
  if (i >= data.length) return null;
  if (!mime.includes('/')) mime = `image/${mime.toLowerCase()}`;
  return new Blob([data.slice(i)], { type: mime });
}

/** Returns how many bytes the ID3 tag at the start of the file uses (0 if none). */
export function id3Size(head) {
  const b = new Uint8Array(head);
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;
  return 10 + synchsafe(b, 6);
}

export function parseID3(buffer) {
  const b = new Uint8Array(buffer);
  const out = {};
  if (!id3Size(buffer)) return out;
  const major = b[3];
  const flags = b[5];
  const end = Math.min(10 + synchsafe(b, 6), b.length);
  let off = 10;
  if (flags & 0x40) off += major === 4 ? synchsafe(b, off) : uint32(b, off) + 4;

  const v22 = major === 2;
  const headerLen = v22 ? 6 : 10;
  while (off + headerLen <= end) {
    const id = String.fromCharCode(...b.subarray(off, off + (v22 ? 3 : 4)));
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
    let size = v22 ? (b[off + 3] << 16) | (b[off + 4] << 8) | b[off + 5] : major === 4 ? synchsafe(b, off + 4) : uint32(b, off + 4);
    const fflags = v22 ? 0 : (b[off + 8] << 8) | b[off + 9];
    off += headerLen;
    if (size <= 0 || off + size > end) break;
    let data = b.subarray(off, off + size);
    if (major === 4 && fflags & 0x0001) data = data.subarray(4); // data length indicator
    off += size;

    const key = { TT2: 'TIT2', TP1: 'TPE1', TAL: 'TALB', PIC: 'APIC' }[id] || id;
    if (key === 'TIT2' || key === 'TPE1' || key === 'TALB') {
      if (!out[key]) out[key] = decode(data.subarray(1), data[0]);
    } else if (key === 'APIC' && !out.picture) {
      try {
        out.picture = readPicture(data, v22);
      } catch {}
    }
  }
  return { title: out.TIT2 || '', artist: out.TPE1 || '', album: out.TALB || '', picture: out.picture || null };
}

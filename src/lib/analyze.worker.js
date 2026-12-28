// Unpacks a song and listens to it, away from the page: in small pieces, so a phone or an old computer never
// has to hold the whole unpacked song twice, and nothing on the screen or in the sound has to wait for it.
//
// in:  { id, bytes, rate, deck, study, most }  (rate: the sound engine's; most: seconds it may be)
//      { id, mono, rate }                      (only listening: Int16Array)
// out: { id, sound: { left, right, hot } }, then { id, info } | { id, error, plain } (plain: unpack it the old way)
import { analyzing, hotSpot } from './analyze.js';

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

/** The boxes of an MP4 file between two places. */
function* boxes(v, from, to) {
  for (let o = from; o + 8 <= to; ) {
    let size = v.getUint32(o);
    let head = 8;
    if (size === 1) {
      size = v.getUint32(o + 8) * 2 ** 32 + v.getUint32(o + 12);
      head = 16;
    } else if (!size) size = to - o;
    if (size < head) return;
    yield { type: text(v, o + 4), at: o + head, end: Math.min(to, o + size), start: o };
    o += size;
  }
}
const find = (v, box, ...path) => {
  for (const type of path) {
    if (!box) return null;
    let hit = null;
    for (const b of boxes(v, box.at, box.end)) if (b.type === type && !hit) hit = b;
    box = hit;
  }
  return box;
};

/** Where the pieces of sound are in an M4A file: { config, description, spots: [offset, size, ...], skip }. */
function openM4a(buffer) {
  const v = new DataView(buffer);
  if (buffer.byteLength < 16 || text(v, 4) !== 'ftyp') return null;
  const whole = { at: 0, end: buffer.byteLength };
  const moov = find(v, whole, 'moov');
  if (!moov) return null;
  let trak = null;
  for (const t of boxes(v, moov.at, moov.end)) {
    if (t.type !== 'trak') continue;
    const hdlr = find(v, t, 'mdia', 'hdlr');
    if (hdlr && text(v, hdlr.at + 8) === 'soun') trak = t;
  }
  const stbl = find(v, trak, 'mdia', 'minf', 'stbl');
  const stsd = find(v, stbl, 'stsd');
  if (!stsd) return null;
  const [entry] = boxes(v, stsd.at + 8, stsd.end);
  if (entry?.type !== 'mp4a') return null;
  const channels = v.getUint16(entry.at + 16);
  const esds = find(v, { at: entry.at + 28, end: entry.end }, 'esds');
  if (!esds) return null;
  // The description sits inside three nested descriptors.
  let o = esds.at + 4;
  const open = () => {
    const tag = v.getUint8(o++);
    let size = 0;
    for (let b = 0x80; b & 0x80; ) size = (size << 7) | ((b = v.getUint8(o++)) & 0x7f);
    return { tag, size };
  };
  if (open().tag !== 3) return null;
  const flags = v.getUint8(o + 2);
  o += 3 + (flags & 0x80 ? 2 : 0) + (flags & 0x20 ? 2 : 0);
  if (open().tag !== 4 || v.getUint8(o) !== 0x40) return null;
  o += 13;
  const own = open();
  if (own.tag !== 5) return null;
  const description = new Uint8Array(buffer.slice(o, o + own.size));
  const kind = description[0] >> 3;
  if (kind !== 2) return null; // plain AAC only; the others go the old way
  const sampleRate = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000][((description[0] & 7) << 1) | (description[1] >> 7)];
  if (!sampleRate) return null;

  const spots = [];
  const stsz = find(v, stbl, 'stsz');
  const count = stsz ? v.getUint32(stsz.at + 8) : 0;
  if (count) {
    // An ordinary file: one list with all the sizes, one with where each group begins.
    const same = v.getUint32(stsz.at + 4);
    const stsc = find(v, stbl, 'stsc');
    const stco = find(v, stbl, 'stco');
    const co64 = stco ? null : find(v, stbl, 'co64');
    if (!stsc || !(stco || co64)) return null;
    const groups = v.getUint32((stco || co64).at + 4);
    const rules = v.getUint32(stsc.at + 4);
    let n = 0;
    let rule = 0;
    for (let g = 0; g < groups && n < count; g++) {
      while (rule + 1 < rules && v.getUint32(stsc.at + 8 + (rule + 1) * 12) <= g + 1) rule++;
      let at = stco ? v.getUint32(stco.at + 8 + g * 4) : v.getUint32(co64.at + 8 + g * 8) * 2 ** 32 + v.getUint32(co64.at + 12 + g * 8);
      for (let k = v.getUint32(stsc.at + 12 + rule * 12); k > 0 && n < count; k--, n++) {
        const size = same || v.getUint32(stsz.at + 12 + n * 4);
        spots.push(at, size);
        at += size;
      }
    }
  } else {
    // A file made for streaming: every few seconds have their own list.
    const trex = find(v, moov, 'mvex', 'trex');
    const usual = trex ? v.getUint32(trex.at + 16) : 0;
    for (const moof of boxes(v, 0, buffer.byteLength)) {
      if (moof.type !== 'moof') continue;
      for (const traf of boxes(v, moof.at, moof.end)) {
        if (traf.type !== 'traf') continue;
        const tfhd = find(v, traf, 'tfhd');
        const f = v.getUint32(tfhd.at) & 0xffffff;
        let p = tfhd.at + 8;
        let base = moof.start;
        if (f & 1) {
          base = v.getUint32(p) * 2 ** 32 + v.getUint32(p + 4);
          p += 8;
        }
        if (f & 2) p += 4;
        if (f & 8) p += 4;
        const normal = f & 16 ? v.getUint32(p) : usual;
        let at = null;
        for (const trun of boxes(v, traf.at, traf.end)) {
          if (trun.type !== 'trun') continue;
          const g = v.getUint32(trun.at) & 0xffffff;
          let q = trun.at + 8;
          if (g & 1) {
            at = base + v.getInt32(q);
            q += 4;
          }
          at ??= moof.end + 8;
          if (g & 4) q += 4;
          for (let n = v.getUint32(trun.at + 4); n > 0; n--) {
            if (g & 0x100) q += 4;
            let size = normal;
            if (g & 0x200) {
              size = v.getUint32(q);
              q += 4;
            }
            if (g & 0x400) q += 4;
            if (g & 0x800) q += 4;
            if (at + size <= buffer.byteLength) spots.push(at, size);
            at += size;
          }
        }
      }
    }
  }
  if (!spots.length) return null;
  // The first bit is only the encoder warming up: the file says how much of it to leave out.
  const elst = find(v, trak, 'edts', 'elst');
  let skip = 0;
  if (elst && v.getUint32(elst.at + 4)) skip = v.getUint8(elst.at) ? v.getInt32(elst.at + 20) : v.getInt32(elst.at + 12);
  const mdhd = find(v, trak, 'mdia', 'mdhd');
  const scale = v.getUint32(mdhd.at + (v.getUint8(mdhd.at) ? 20 : 12)) || sampleRate;
  skip = skip > 0 ? Math.min(8192, Math.round((skip * sampleRate) / scale)) : 0;
  return { skip, config: { codec: 'mp4a.40.2', sampleRate, numberOfChannels: channels || 2, description }, spots, sampleRate };
}

const FRAME = 1024; // samples in one piece of AAC
const small = (x) => (x > 1 ? 32767 : x < -1 ? -32767 : x * 32767);
/** -> { left, right, mono (half the rate), rate } or null when this file has to be unpacked the old way. */
async function unpack(bytes, rate, deck, most) {
  if (typeof AudioDecoder === 'undefined') return null;
  const file = openM4a(bytes);
  if (!file || (deck && file.sampleRate !== rate)) return null;
  const total = (file.spots.length / 2) * FRAME - file.skip;
  if (total < rate) return null;
  if (total / file.sampleRate > most) throw Object.assign(new Error('long'), { long: true });
  const ok = await AudioDecoder.isConfigSupported(file.config).catch(() => null);
  if (!ok?.supported) return null;
  let left = deck ? new Int16Array(total) : null;
  let right = null;
  let mono = new Int16Array(total >> 1);
  let n = -file.skip;
  let a = new Float32Array(FRAME * 2);
  let b = new Float32Array(FRAME * 2);
  let failed = null;
  const decoder = new AudioDecoder({
    error: (e) => (failed = e),
    output(data) {
      try {
        if (data.sampleRate !== file.sampleRate) throw new Error('rate');
        const len = data.numberOfFrames;
        if (a.length < len) {
          a = new Float32Array(len);
          b = new Float32Array(len);
        }
        const two = data.numberOfChannels > 1;
        data.copyTo(a.subarray(0, len), { planeIndex: 0, format: 'f32-planar' });
        if (two) data.copyTo(b.subarray(0, len), { planeIndex: 1, format: 'f32-planar' });
        if (two && deck) right ||= new Int16Array(total);
        const end = Math.min(len, total - n);
        for (let i = Math.max(0, -n); i < end; i++) {
          const x = a[i];
          const y = two ? b[i] : x;
          if (left) {
            left[n + i] = small(x);
            if (right) right[n + i] = small(y);
          }
          // Two samples together: half the rate is plenty for finding the beat.
          mono[Math.min(mono.length - 1, (n + i) >> 1)] += small((x + y) / 2) / 2;
        }
        n += end;
      } catch (e) {
        failed ||= e;
      } finally {
        data.close();
      }
    },
  });
  decoder.configure(file.config);
  const count = file.spots.length / 2;
  for (let k = 0; k < count && !failed; k++) {
    decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round((k * FRAME * 1e6) / file.sampleRate), data: new Uint8Array(bytes, file.spots[k * 2], file.spots[k * 2 + 1]) }));
    // A little at a time: whatever is playing always comes first.
    if (k % 128 === 127) while (decoder.decodeQueueSize > 48 && !failed) await rest(2);
    if (k % 512 === 511) await rest(4);
  }
  if (!failed) await decoder.flush().catch((e) => (failed ||= e));
  if (decoder.state !== 'closed') decoder.close();
  if (failed || n < total * 0.9) return null;
  if (n < total) {
    left &&= left.slice(0, n);
    right &&= right.slice(0, n);
    mono = mono.slice(0, n >> 1);
  }
  return { left, right, mono, rate: file.sampleRate / 2 };
}

async function work({ id, bytes, mono, rate, deck, study, most }) {
  try {
    let own = rate;
    if (bytes) {
      const got = await unpack(bytes, rate, deck, most);
      bytes = null;
      if (!got) return self.postMessage({ id, plain: true });
      mono = got.mono;
      own = got.rate;
      if (deck) self.postMessage({ id, sound: { left: got.left, right: got.right, hot: study ? hotSpot(mono, own) : 0 } }, [got.left.buffer, ...(got.right ? [got.right.buffer] : [])]);
    }
    if (bytes === null && !study) return self.postMessage({ id, info: null });
    const steps = analyzing(mono, own);
    for (;;) {
      const began = performance.now();
      const s = steps.next();
      if (s.done) {
        mono.buffer.transfer?.(0); // its memory is free again at once
        return self.postMessage({ id, info: s.value }, [s.value.wave.buffer]);
      }
      // (a slow computer gets longer breaks: whatever plays always comes first)
      await rest(Math.max(3, Math.min(60, (performance.now() - began) * 0.25)));
    }
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e), long: Boolean(e?.long) });
  }
}
// One song at a time.
let turn = Promise.resolve();
self.onmessage = ({ data }) => (turn = turn.then(() => work(data)));

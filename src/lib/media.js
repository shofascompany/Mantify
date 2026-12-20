// Image + audio helpers used when adding songs to the library.
import { MantifyDevice } from './native.js';
import { toast } from '../store/ui.js';

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Bad image'));
    };
    img.src = url;
  });
}

function toHex(r, g, b) {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

// Average colour of the image, nudged to be rich but dark enough for white text.
function pickColor(ctx, size) {
  const { data } = ctx.getImageData(0, 0, size, size);
  let r = 0, g = 0, b = 0, w = 0;
  for (let i = 0; i < data.length; i += 4) {
    const max = Math.max(data[i], data[i + 1], data[i + 2]);
    const min = Math.min(data[i], data[i + 1], data[i + 2]);
    const weight = 1 + ((max - min) / 255) * 4; // favour colourful pixels
    r += data[i] * weight;
    g += data[i + 1] * weight;
    b += data[i + 2] * weight;
    w += weight;
  }
  r /= w; g /= w; b /= w;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const scale = lum > 120 ? 120 / lum : lum < 40 ? Math.min(2.2, 40 / Math.max(lum, 1)) : 1;
  return toHex(Math.min(255, r * scale), Math.min(255, g * scale), Math.min(255, b * scale));
}

/** Center-crops an image blob to a square JPEG cover and finds its main colour. */
export async function processCover(blob, size = 512) {
  if (!blob) return { cover: null, color: null };
  try {
    const img = await loadImage(blob);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    const cover = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
    const small = document.createElement('canvas');
    small.width = small.height = 24;
    const sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(canvas, 0, 0, 24, 24);
    return { cover, color: pickColor(sctx, 24) };
  } catch {
    return { cover: null, color: null };
  }
}

/** A small square JPEG as a data URL (synced with your account, so it must stay small). */
export async function imageDataUrl(blob, size = 160, quality = 0.72) {
  if (!blob) return null;
  try {
    const img = await loadImage(blob);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
}

/** Reads the duration of an audio blob (seconds), or null. */
export function audioDuration(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const a = new Audio();
    const done = (v) => {
      URL.revokeObjectURL(url);
      a.removeAttribute('src');
      resolve(v);
    };
    const t = setTimeout(() => done(null), 8000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      clearTimeout(t);
      done(Number.isFinite(a.duration) ? a.duration : null);
    };
    a.onerror = () => {
      clearTimeout(t);
      done(null);
    };
    a.src = url;
  });
}

function blobBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => reject(r.error || new Error('Could not read the file'));
    r.readAsDataURL(blob);
  });
}

// The Android app writes the file into Music/Mantify in pieces (the bridge carries text, not files).
const saving = []; // one save at a time keeps memory low on phones
async function saveNative(blob, filename) {
  const { id } = await MantifyDevice.saveStart({ name: filename, mime: blob.type || 'audio/mpeg' });
  try {
    const CHUNK = 1024 * 1024;
    for (let at = 0; at < blob.size; at += CHUNK) {
      await MantifyDevice.saveChunk({ id, data: await blobBase64(blob.slice(at, at + CHUNK)) });
    }
    return await MantifyDevice.saveEnd({ id });
  } catch (e) {
    MantifyDevice.saveAbort({ id }).catch(() => {});
    throw e;
  }
}

/**
 * Saves a blob to the device: the Music/Mantify folder in the Android app, otherwise the browser's
 * Downloads (Files app on iPhone).
 */
export function saveToDevice(blob, filename) {
  if (MantifyDevice) {
    const job = (saving.at(-1) || Promise.resolve())
      .catch(() => {})
      .then(() => saveNative(blob, filename))
      .then(
        (r) => toast(`Saved to ${r?.folder || 'Music/Mantify'}`),
        (e) => toast(`Could not save "${filename}" to your phone${e?.message ? `: ${e.message}` : ''}`),
      )
      .finally(() => saving.splice(saving.indexOf(job), 1));
    saving.push(job);
    return job;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function safeFilename(name) {
  return (
    String(name || 'track')
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 150) || 'track'
  );
}

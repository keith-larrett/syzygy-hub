// Photos and receipts in file storage (Firebase Storage; demo mode keeps them for the session).
// Records keep only the path plus a small inline thumbnail, so lists still show pictures offline.
import * as store from './store.js';
import { newId } from '../lib/ids.js';

const urls = new Map(); // path -> Promise<url>

/** A download URL for a stored file (cached for the session). */
export function fileUrl(path) {
  if (!urls.has(path)) {
    const p = store.files()?.url(path) ?? Promise.reject(new Error('No file storage'));
    p.catch(() => urls.delete(path));
    urls.set(path, p);
  }
  return urls.get(path);
}

export async function putFile(path, blob, type) {
  const fs = store.files();
  if (!fs) throw new Error('No file storage');
  await fs.put(path, blob, type);
  urls.delete(path);
}

export async function removeFile(path) {
  urls.delete(path);
  await store.files()?.remove(path);
}

/** Load an image file or blob into an <img>. */
function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res({ img: i, done: () => URL.revokeObjectURL(url) });
    i.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That picture could not be read.')); };
    i.src = url;
  });
}
function draw(img, max) {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/**
 * Prepare a photo for storage: a 2000 px JPEG to upload plus a 240 px thumbnail (data URL)
 * that goes in the record. Returns { blob, thumb, w, h }.
 */
export async function preparePhoto(file, max = 2000) {
  const { img, done } = await loadImage(file);
  try {
    const big = draw(img, max);
    const blob = await new Promise((res) => big.toBlob(res, 'image/jpeg', 0.85));
    const thumb = draw(img, 240).toDataURL('image/jpeg', 0.65);
    return { blob, thumb, w: big.width, h: big.height };
  } finally { done(); }
}

/** A small thumbnail data URL from an image blob. */
export async function thumbFrom(blob, max = 240) {
  const { img, done } = await loadImage(blob);
  try { return draw(img, max).toDataURL('image/jpeg', 0.72); } finally { done(); }
}

export const newFileId = () => newId(12);

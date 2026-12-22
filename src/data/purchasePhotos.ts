import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { arrayBufferToBase64 } from '@/print/pdfKit';
import * as cloud from '@/sync/cloud';
import { isPhotoName } from '@/utils/purchaseUtils';

/**
 * Purchase bill photos on the phone (22 Dec 2026), as in Mauli Bhoj:
 * - "Take photo" uses the camera and also keeps the photo in the gallery.
 * - Every photo is kept in the app and sent to the private cloud folder, where
 *   the lodge PC picks it up.
 * - Without internet, sending waits and is tried again with the next sync.
 * Photos are base64 JPEG here.
 */
const DIR = 'purchase-photos/';
const PENDING = 'purchase_photo_uploads_v1';
const mem = new Map<string, string>(); // browser preview: no device folder

const pending = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(PENDING) || '[]') as string[];
  } catch {
    return [];
  }
};
const setPending = (l: string[]) => localStorage.setItem(PENDING, JSON.stringify([...new Set(l)]));
export const waitingUploads = () => pending().length;

export function toBlob(b64: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'image/jpeg' });
}

async function readLocal(name: string): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return mem.get(name) ?? null;
  try {
    const r = await Filesystem.readFile({ path: DIR + name, directory: Directory.Data });
    return typeof r.data === 'string' ? r.data : null;
  } catch {
    return null;
  }
}

async function writeLocal(name: string, b64: string) {
  if (!Capacitor.isNativePlatform()) {
    mem.set(name, b64);
    return;
  }
  await Filesystem.writeFile({ path: DIR + name, data: b64, directory: Directory.Data, recursive: true });
}

export async function deleteLocalPhoto(name: string) {
  mem.delete(name);
  setPending(pending().filter((n) => n !== name));
  if (Capacitor.isNativePlatform()) await Filesystem.deleteFile({ path: DIR + name, directory: Directory.Data }).catch(() => undefined);
}

/** Keeps a new photo on the phone and queues it; it goes up at once when online. */
export async function keepPhoto(name: string, b64: string) {
  await writeLocal(name, b64);
  setPending([...pending(), name]);
}

let sending = false;
/** Sends the photos that are waiting. Safe to call often. */
export async function retryPhotoUploads(): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    for (const name of pending()) {
      const b64 = await readLocal(name);
      if (b64) await cloud.uploadPurchasePhoto(name, toBlob(b64));
      setPending(pending().filter((n) => n !== name));
    }
  } catch (e) {
    console.warn('[purchase-photo] upload waits for the next sync', e);
  } finally {
    sending = false;
  }
}

/** From the phone, else from the cloud while it is still there. */
export async function loadPhoto(name: string): Promise<string | null> {
  const here = await readLocal(name);
  if (here || !isPhotoName(name)) return here;
  const blob = await cloud.downloadPurchasePhoto(name).catch(() => null);
  if (!blob) return null;
  const b64 = arrayBufferToBase64(await blob.arrayBuffer());
  await writeLocal(name, b64).catch(() => undefined);
  return b64;
}

export function usePurchasePhoto(name?: string): string | null | 'missing' {
  const [src, setSrc] = useState<string | null | 'missing'>(name ? null : 'missing');
  useEffect(() => {
    if (!name) {
      setSrc('missing');
      return;
    }
    let on = true;
    setSrc(null);
    void loadPhoto(name).then((b64) => on && setSrc(b64 ? `data:image/jpeg;base64,${b64}` : 'missing'));
    return () => {
      on = false;
    };
  }, [name]);
  return src;
}

async function toJpeg(src: Blob): Promise<string> {
  const url = URL.createObjectURL(src);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('That photo could not be read. Please try another.'));
      i.src = url;
    });
    const s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * s));
    c.height = Math.max(1, Math.round(img.naturalHeight * s));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72).split(',')[1] || '';
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Opens the camera; the photo is also saved in the gallery. null when cancelled. */
export async function takeBillPhoto(): Promise<string | null> {
  const { Camera } = await import('@capacitor/camera');
  try {
    const r = await Camera.takePhoto({ quality: 80, saveToGallery: true, correctOrientation: true });
    const src = r.webPath || (r.uri ? Capacitor.convertFileSrc(r.uri) : '');
    if (!src) return null;
    return await toJpeg(await (await fetch(src)).blob());
  } catch (e) {
    if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return null;
    throw e;
  }
}

/** Photos picked from the gallery. */
export async function filesToJpegs(files: FileList | null, max: number): Promise<string[]> {
  const out: string[] = [];
  for (const f of Array.from(files || []).filter((x) => x.type.startsWith('image/')).slice(0, max)) out.push(await toJpeg(f));
  return out;
}

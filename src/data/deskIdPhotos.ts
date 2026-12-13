import { Directory, Filesystem } from '@capacitor/filesystem';
import { Capacitor } from '@capacitor/core';
import { arrayBufferToBase64 } from '@/print/pdfKit';
import * as cloud from '@/sync/cloud';
import { getLocalDb } from '@/db';

/**
 * ID photos taken at the desk on the phone's New booking (14 Dec 2026).
 *
 * Saved first in the app's private folder on the phone (not the gallery), then
 * uploaded to the private 'guest-id-photos' cloud folder and linked to the
 * booking. The lodge PC copies them onto the booking for good and removes the
 * cloud copy after the stay, as with guest form photos. Offline, they wait on
 * the phone and go up on the next sync. The phone's copy is removed 30 days
 * after the upload. No Aadhaar number is typed or stored.
 */

const DIR = 'id-photos';
const QUEUE_KEY = 'desk_id_photo_queue_v1';
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export interface DeskPhotoJob {
  bookingId: string;
  /** Unique per batch: `desk-<booking>-<time>`. Also the cloud folder name. */
  token: string;
  files: string[];
  roomNos: string[];
  checkIn: string;
  days: number;
  hotelName: string;
  identityProofType?: string;
  uploadedAt?: number;
}

const readQueue = (): DeskPhotoJob[] => {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]') as DeskPhotoJob[];
  } catch {
    return [];
  }
};
const writeQueue = (q: DeskPhotoJob[]) => localStorage.setItem(QUEUE_KEY, JSON.stringify(q));

/** Shrinks a photo to at most 1600 px on the long side, as JPEG. */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.82));
    if (!blob) throw new Error('That photo could not be read. Please try another.');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function readLocal(path: string): Promise<Blob> {
  const { data } = await Filesystem.readFile({ path, directory: Directory.Data });
  if (data instanceof Blob) return data;
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'image/jpeg' });
}

/** Saves the photos on the phone and queues them for the cloud. Call after the booking is saved. */
export async function saveDeskIdPhotos(
  photos: (Blob | null)[],
  booking: { id: string; roomNos: string[]; checkIn: string; days: number; identityProofType?: string },
  hotelName: string,
): Promise<void> {
  const shots = photos.map((p, i) => ({ p, name: i === 0 ? 'front.jpg' : 'back.jpg' })).filter((x): x is { p: Blob; name: string } => !!x.p);
  if (!shots.length) return;
  const token = `desk-${booking.id}-${Date.now()}`;
  const files: string[] = [];
  for (const s of shots) {
    const path = `${DIR}/${token}/${s.name}`;
    if (Capacitor.isNativePlatform()) {
      await Filesystem.writeFile({ path, data: arrayBufferToBase64(await s.p.arrayBuffer()), directory: Directory.Data, recursive: true });
    } else {
      memory.set(path, s.p); // browser preview: no device folder
    }
    files.push(path);
  }
  writeQueue([
    ...readQueue(),
    { bookingId: booking.id, token, files, roomNos: booking.roomNos, checkIn: booking.checkIn, days: booking.days, hotelName, identityProofType: booking.identityProofType },
  ]);
  void flushDeskIdPhotos();
}

const memory = new Map<string, Blob>();
let flushing = false;

/** Uploads waiting photos and links them to their bookings. Safe to call often. */
export async function flushDeskIdPhotos(now = Date.now()): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const queue = readQueue();
    const keep: DeskPhotoJob[] = [];
    for (const job of queue) {
      if (job.uploadedAt) {
        // Uploaded: the phone's copy goes after 30 days.
        if (now - job.uploadedAt < KEEP_MS) keep.push(job);
        else if (Capacitor.isNativePlatform()) await Filesystem.rmdir({ path: `${DIR}/${job.token}`, directory: Directory.Data, recursive: true }).catch(() => undefined);
        continue;
      }
      try {
        const paths: string[] = [];
        for (const f of job.files) {
          const blob = Capacitor.isNativePlatform() ? await readLocal(f) : memory.get(f);
          if (!blob) continue;
          paths.push(await cloud.uploadDeskIdPhoto(job.token, f.split('/').pop()!, blob));
        }
        const { deviceId } = await getLocalDb();
        await cloud.linkIdPhotos({
          token: job.token,
          bookingId: job.bookingId,
          photoPaths: paths,
          kind: 'desk',
          data: job.identityProofType ? { identity_proof_type: job.identityProofType } : {},
          hotelName: job.hotelName,
          roomNos: job.roomNos,
          checkIn: job.checkIn,
          days: job.days,
          device: deviceId,
        });
        keep.push({ ...job, uploadedAt: now });
        sent++;
      } catch (e) {
        console.warn('[id-photo] upload waits for the next sync', e);
        keep.push(job);
      }
    }
    // Merge with jobs added while uploading.
    const done = new Set(keep.map((j) => j.token));
    writeQueue([...keep, ...readQueue().filter((j) => !done.has(j.token) && !queue.some((q) => q.token === j.token))]);
  } finally {
    flushing = false;
  }
  return sent;
}

/** How many bookings still have ID photos waiting to go up. */
export const pendingDeskIdPhotos = (): number => readQueue().filter((j) => !j.uploadedAt).length;

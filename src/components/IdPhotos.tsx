import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import * as cloud from '@/sync/cloud';

/** ID photos in the private cloud folder, shown with short-lived links; tap to zoom. */
export function IdPhotos({ paths, archived }: { paths: string[]; archived?: boolean }) {
  const [urls, setUrls] = useState<string[]>([]);
  const [zoom, setZoom] = useState<string | null>(null);
  const key = archived ? '' : paths.join('|');
  useEffect(() => {
    if (!key) return setUrls([]);
    let gone = false;
    cloud.guestIdPhotoLinks(key.split('|')).then((u) => !gone && setUrls(u), () => !gone && setUrls([]));
    return () => {
      gone = true;
    };
  }, [key]);
  useEffect(() => {
    if (!zoom) return undefined;
    const back = () => setZoom(null);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [zoom]);

  if (paths.length === 0) return <p className="px-4 py-3 text-sm text-muted-foreground">No ID photo sent.</p>;
  if (archived) return <p className="px-4 py-3 text-sm text-muted-foreground">ID photo saved on the lodge PC.</p>;
  return (
    <div className="grid grid-cols-2 gap-2 p-3">
      {urls.length === 0 && <p className="col-span-2 text-sm text-muted-foreground">Loading ID photo…</p>}
      {urls.map((u, i) => (
        <button key={u} type="button" onClick={() => setZoom(u)} className="block overflow-hidden rounded-lg border">
          <img src={u} alt={i === 0 ? 'ID front' : 'ID back'} className="aspect-[4/3] w-full object-cover" />
        </button>
      ))}
      {zoom &&
        createPortal(
          <button type="button" aria-label="Close the photo" onClick={() => setZoom(null)} className="screen-in fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-3">
            <img src={zoom} alt="Guest ID" className="max-h-full max-w-full rounded-lg object-contain" />
          </button>,
          document.body,
        )}
    </div>
  );
}

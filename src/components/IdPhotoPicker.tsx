import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Image as ImageIcon, X } from 'lucide-react';
import { compressPhoto } from '@/data/deskIdPhotos';

/**
 * ID proof photos at the desk: two tiles (front, back). Tapping one asks
 * "Open camera" or "Upload from gallery" (14 Dec 2026).
 */
export function IdPhotoPicker({ value, onChange }: { value: (Blob | null)[]; onChange: (v: (Blob | null)[]) => void }) {
  const [asking, setAsking] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const slot = useRef(0);
  const [urls, setUrls] = useState<(string | null)[]>([null, null]);

  useEffect(() => {
    const next = [0, 1].map((i) => (value[i] ? URL.createObjectURL(value[i]!) : null));
    setUrls(next);
    return () => next.forEach((u) => u && URL.revokeObjectURL(u));
  }, [value]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const blob = await compressPhoto(file);
      const next = [value[0] ?? null, value[1] ?? null];
      next[slot.current] = blob;
      onChange(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That photo could not be read.');
    }
  };
  const remove = (i: number) => {
    const next = [value[0] ?? null, value[1] ?? null];
    next[i] = null;
    onChange(next);
  };

  return (
    <div>
      <span className="mb-1.5 block text-sm font-semibold">
        ID proof photo <span className="font-normal text-muted-foreground">optional</span>
      </span>
      <div className="grid grid-cols-2 gap-3">
        {[0, 1].map((i) => (
          <div key={i} className="relative">
            <button
              type="button"
              onClick={() => {
                slot.current = i;
                setAsking(i);
              }}
              className="press-scale flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border-2 border-dashed bg-secondary/40 text-sm text-muted-foreground active:bg-secondary"
            >
              {urls[i] ? (
                <img src={urls[i]!} alt={i === 0 ? "ID front" : "ID back"} className="screen-in h-full w-full object-cover" />
              ) : (
                <>
                  <Camera size={22} aria-hidden />
                  {i === 0 ? 'Add front side' : 'Add back side'}
                </>
              )}
            </button>
            {urls[i] && (
              <button type="button" aria-label="Remove photo" onClick={() => remove(i)} className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1.5 text-white">
                <X size={14} aria-hidden />
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">Kept on this phone, then saved on the lodge PC through the cloud. Don't photograph or type the Aadhaar number anywhere else.</p>
      {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void pick(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
      <input ref={gal} type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
      {asking !== null &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-end bg-black/50" onClick={() => setAsking(null)}>
            <div style={{ animation: "sheet-slide-up .25s cubic-bezier(.2,.8,.2,1)" }} className="w-full space-y-2 rounded-t-2xl bg-card p-3 pb-[calc(12px+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="flex min-h-[56px] w-full items-center gap-3 rounded-xl bg-secondary px-4 text-base font-semibold"
                onClick={() => {
                  setAsking(null);
                  cam.current?.click();
                }}
              >
                <Camera size={20} aria-hidden /> Open camera
              </button>
              <button
                type="button"
                className="flex min-h-[56px] w-full items-center gap-3 rounded-xl bg-secondary px-4 text-base font-semibold"
                onClick={() => {
                  setAsking(null);
                  gal.current?.click();
                }}
              >
                <ImageIcon size={20} aria-hidden /> Upload from gallery
              </button>
              <button type="button" className="min-h-[48px] w-full text-muted-foreground" onClick={() => setAsking(null)}>
                Cancel
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

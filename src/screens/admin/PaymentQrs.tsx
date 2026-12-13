import { useEffect, useState } from 'react';
import { getLocalDb } from '@/db';
import { ImagePlus, Plus, Star, Trash2 } from 'lucide-react';
import { Button, Notice, Section, Sheet } from '@/components/ui';
import { Switch, TextField } from '@/components/fields';
import { useData } from '@/data/store';
import { deletePaymentQr, savePaymentQr } from '@/data/adminWrites';
import type { PaymentQrRow } from '@/data/cloudRows';
import { getShowQrOnGuestForm, paymentQrUrl, removePaymentQrImage, setShowQrOnGuestForm, uploadPaymentQr } from '@/sync/cloud';

/** Keeps QR photos under the 2 MB cloud limit while staying sharp enough to scan. */
async function shrinkIfLarge(file: File): Promise<Blob> {
  if (file.size <= 1_800_000) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read the photo.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Admin > Payment QR codes: shown on the advance and check-in forms and the guest's pay page. */
/** One switch for the guest's pay page (Reserve booking link): show the QR codes or not. */
function QrOnGuestFormSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void getShowQrOnGuestForm().then(setOn, () => setOn(true));
  }, []);
  const change = async (v: boolean) => {
    const old = on;
    setOn(v);
    setError(null);
    try {
      await setShowQrOnGuestForm(v, (await getLocalDb()).deviceId);
    } catch (e) {
      setOn(old);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Section title="Guest form">
      <div className="p-3">
        <Switch
          label="Show QR on the guest's form"
          checked={on ?? true}
          onChange={(v) => void change(v)}
          hint={on === false ? 'Off: the guest is asked to pay the advance to the reception.' : 'On: the guest sees the QR and a UPI pay button.'}
        />
        {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
      </div>
    </Section>
  );
}

export function PaymentQrs() {
  const qrs = useData((s) => s.paymentQrs);
  const [editing, setEditing] = useState<PaymentQrRow | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <Notice>These QR codes show on the advance and check-in forms, and on the pay page guests get with a booking request. The starred one shows first.</Notice>
      <QrOnGuestFormSwitch />
      <Section title="Payment QR codes">
        {qrs.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No QR codes yet.</p>}
        {qrs.map((q) => {
          const url = paymentQrUrl(q.image_path);
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => setEditing(q)}
              className="flex w-full items-center gap-3 border-b px-4 py-3 text-left last:border-b-0 active:bg-secondary"
            >
              <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
                {url ? <img src={url} alt="" className="h-full w-full object-contain" /> : <ImagePlus size={20} className="text-muted-foreground" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-semibold">
                  {q.label}
                  {q.is_default && <Star size={14} className="fill-amber-500 text-amber-500" aria-label="Default" />}
                </span>
                <span className="block truncate text-sm text-muted-foreground">{q.upi_id || q.payee_name || 'QR photo only'}</span>
              </span>
            </button>
          );
        })}
      </Section>
      <Button className="w-full" onClick={() => setEditing('new')}>
        <Plus size={18} aria-hidden /> Add a QR code
      </Button>
      <QrSheet qr={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function QrSheet({ qr, onClose }: { qr: PaymentQrRow | 'new' | null; onClose: () => void }) {
  const existing = qr && qr !== 'new' ? qr : null;
  const key = existing?.id ?? (qr ? 'new' : 'closed');
  return (
    <Sheet open={!!qr} onClose={onClose} title={existing ? 'Edit QR code' : 'Add a QR code'}>
      {qr && <QrForm key={key} existing={existing} onDone={onClose} />}
    </Sheet>
  );
}

function QrForm({ existing, onDone }: { existing: PaymentQrRow | null; onDone: () => void }) {
  const [label, setLabel] = useState(existing?.label ?? '');
  const [upiId, setUpiId] = useState(existing?.upi_id ?? '');
  const [payee, setPayee] = useState(existing?.payee_name ?? '');
  const [isDefault, setIsDefault] = useState(!!existing?.is_default);
  const [imagePath, setImagePath] = useState<string | null>(existing?.image_path ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = paymentQrUrl(imagePath);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const pickPhoto = (file: File | undefined) =>
    file &&
    void run(async () => {
      const blob = await shrinkIfLarge(file);
      setImagePath(await uploadPaymentQr(existing?.id ?? 'qr', blob));
    });

  return (
    <div className="space-y-3">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground active:bg-secondary">
        {preview ? <img src={preview} alt="QR" className="aspect-square w-48 rounded-lg bg-white object-contain p-1" /> : <ImagePlus size={28} aria-hidden />}
        {busy ? 'Uploading…' : preview ? 'Tap to change the QR photo' : 'Tap to add the QR photo (screenshot from GPay / PhonePe / bank)'}
        <input type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
      </label>
      <TextField label="Name" hint='e.g. "GPay – Divyesh"' value={label} onChange={setLabel} />
      <TextField label="UPI ID" hint="optional, e.g. mauli@okaxis" value={upiId} onChange={setUpiId} />
      <TextField label="Account name" hint="optional, shown under the QR" value={payee} onChange={setPayee} />
      <Switch label="Show this one first" checked={isDefault} onChange={setIsDefault} />
      {error && <div className="text-sm text-destructive">{error}</div>}
      <Button
        className="min-h-[52px] w-full"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await savePaymentQr({ id: existing?.id, label, upiId, payeeName: payee, imagePath, isDefault });
            onDone();
          })
        }
      >
        Save
      </Button>
      {existing && (
        <Button
          variant="danger"
          className="w-full"
          disabled={busy}
          onClick={() =>
            window.confirm(`Delete "${existing.label}"?`) &&
            void run(async () => {
              const old = await deletePaymentQr(existing.id);
              if (old?.image_path) await removePaymentQrImage(old.image_path).catch(() => undefined);
              onDone();
            })
          }
        >
          <Trash2 size={16} aria-hidden /> Delete
        </Button>
      )}
    </div>
  );
}

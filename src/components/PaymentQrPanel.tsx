import { useState } from 'react';
import { ChevronDown, QrCode } from 'lucide-react';
import { useData } from '@/data/store';
import { paymentQrUrl } from '@/sync/cloud';

/**
 * The lodge's payment QR codes (Admin > Payment QR codes), for the guest to
 * scan at the desk. Collapsed by default; the default QR shows first.
 */
export function PaymentQrPanel({ startOpen = false }: { startOpen?: boolean }) {
  const qrs = useData((s) => s.paymentQrs);
  const [open, setOpen] = useState(startOpen);
  const [pick, setPick] = useState(0);
  if (!qrs.length) return null;
  const qr = qrs[Math.min(pick, qrs.length - 1)];
  const url = paymentQrUrl(qr.image_path);
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-touch w-full items-center gap-2 px-4 text-left text-sm font-semibold active:bg-secondary"
      >
        <QrCode size={18} className="text-accent" aria-hidden />
        {open ? 'Payment QR' : 'Show payment QR'}
        <ChevronDown size={18} className={`ml-auto text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="screen-in space-y-3 border-t px-4 pb-4 pt-3 text-center">
          {qrs.length > 1 && (
            <div className="flex flex-wrap justify-center gap-2">
              {qrs.map((q, i) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setPick(i)}
                  className={`rounded-full border px-3 py-1.5 text-sm ${i === pick ? 'border-accent bg-accent/15 font-semibold' : 'bg-background'}`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          )}
          {url ? (
            <img src={url} alt={`QR: ${qr.label}`} className="mx-auto aspect-square w-full max-w-[280px] rounded-xl bg-white object-contain p-2" />
          ) : (
            <p className="text-sm text-muted-foreground">No QR photo for this one.</p>
          )}
          <div>
            <div className="font-semibold">{qr.payee_name || qr.label}</div>
            {qr.upi_id && <div className="text-sm text-muted-foreground">UPI: {qr.upi_id}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

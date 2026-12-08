import { useState } from 'react';
import { MessageCircle, Printer, Share2 } from 'lucide-react';
import { printPdf, sendPdfOnWhatsApp, sharePdf, type PdfJob } from '@/print/deliver';
import { whatsAppNumber } from '@/print/whatsapp';
import { SheetOption } from './ui';

/**
 * "Share PDF" (primary) and "Print" (secondary) for one document. Nothing is
 * shared or printed until the user taps (PRD, PRINTING AND SHARING).
 */
export function PdfActions({
  job,
  onBusyChange,
  to,
}: {
  job: PdfJob;
  onBusyChange?: (busy: boolean) => void;
  /** The guest: "Send on WhatsApp" opens their own chat with the PDF attached. */
  to?: { name: string; mobile: string; message: string };
}) {
  const [busy, setBusy] = useState<'whatsapp' | 'share' | 'print' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const phone = whatsAppNumber(to?.mobile);

  const go = async (kind: 'whatsapp' | 'share' | 'print') => {
    if (busy) return;
    setBusy(kind);
    onBusyChange?.(true);
    setError(null);
    try {
      if (kind === 'whatsapp' && phone && to) await sendPdfOnWhatsApp(job, phone, to.message);
      else await (kind === 'print' ? printPdf(job) : sharePdf(job));
    } catch (e) {
      setError(`Could not ${kind === 'whatsapp' ? 'open WhatsApp for' : kind} the PDF. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
      onBusyChange?.(false);
    }
  };

  return (
    <>
      {to && phone && (
        <SheetOption
          icon={<MessageCircle size={24} />}
          title={busy === 'whatsapp' ? 'Opening WhatsApp…' : `WhatsApp to ${to.name.split(' ')[0] || 'guest'}`}
          description={`Opens ${to.mobile}'s chat with the PDF attached`}
          disabled={!!busy}
          onClick={() => void go('whatsapp')}
        />
      )}
      {to && !phone && <p className="text-sm text-muted-foreground">No valid mobile on this booking, so it can't go straight to WhatsApp. Use Share.</p>}
      <SheetOption
        icon={<Share2 size={24} />}
        title={busy === 'share' ? 'Preparing PDF…' : 'Share PDF'}
        description="Any app or contact"
        disabled={!!busy}
        onClick={() => void go('share')}
      />
      <SheetOption
        icon={<Printer size={24} />}
        title={busy === 'print' ? 'Preparing PDF…' : 'Print'}
        description="Wi-Fi printer, or save as PDF"
        disabled={!!busy}
        onClick={() => void go('print')}
        tone="muted"
      />
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          {error}
        </div>
      )}
    </>
  );
}

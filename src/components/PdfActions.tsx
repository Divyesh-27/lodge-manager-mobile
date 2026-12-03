import { useState } from 'react';
import { Printer, Share2 } from 'lucide-react';
import { printPdf, sharePdf, type PdfJob } from '@/print/deliver';
import { SheetOption } from './ui';

/**
 * "Share PDF" (primary) and "Print" (secondary) for one document. Nothing is
 * shared or printed until the user taps (PRD, PRINTING AND SHARING).
 */
export function PdfActions({ job, onBusyChange }: { job: PdfJob; onBusyChange?: (busy: boolean) => void }) {
  const [busy, setBusy] = useState<'share' | 'print' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const go = async (kind: 'share' | 'print') => {
    if (busy) return;
    setBusy(kind);
    onBusyChange?.(true);
    setError(null);
    try {
      await (kind === 'share' ? sharePdf(job) : printPdf(job));
    } catch (e) {
      setError(`Could not ${kind} the PDF. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
      onBusyChange?.(false);
    }
  };

  return (
    <>
      <SheetOption
        icon={<Share2 size={24} />}
        title={busy === 'share' ? 'Preparing PDF…' : 'Share PDF'}
        description="WhatsApp, Gmail, Drive and other apps"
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

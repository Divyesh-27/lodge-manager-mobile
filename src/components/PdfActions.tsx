import { useEffect, useState } from 'react';
import { Building2, MessageCircle, Printer, Share2 } from 'lucide-react';
import { printAtLodge, printPdf, sendPdfOnWhatsApp, sharePdf, type PdfJob } from '@/print/deliver';
import { watchPrintJob, type PrintJobState, type PrintKind } from '@/sync/cloud';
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
  printKind,
}: {
  job: PdfJob;
  /** Shows "Print at the lodge": the lodge PC prints it on its printer (18 Dec 2026). */
  printKind?: PrintKind;
  onBusyChange?: (busy: boolean) => void;
  /** The guest: "Send on WhatsApp" opens their own chat with the PDF attached. */
  to?: { name: string; mobile: string; message: string };
}) {
  const [busy, setBusy] = useState<'whatsapp' | 'share' | 'print' | 'lodge' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [lodge, setLodge] = useState<PrintJobState | null>(null);

  useEffect(() => {
    if (!jobId) return undefined;
    return watchPrintJob(jobId, setLodge);
  }, [jobId]);

  const sendToLodge = async () => {
    if (busy || !printKind) return;
    setBusy('lodge');
    onBusyChange?.(true);
    setError(null);
    setLodge(null);
    try {
      const id = await printAtLodge(job, printKind);
      setLodge({ status: 'waiting', error: null, printer: null });
      setJobId(id);
    } catch (e) {
      setError(`Could not send it to the lodge. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
      onBusyChange?.(false);
    }
  };
  const lodgeLine = !lodge
    ? null
    : lodge.status === 'printed'
      ? { text: `Printed at the lodge${lodge.printer ? ` (${lodge.printer})` : ''}.`, tone: 'ok' as const }
      : lodge.status === 'failed'
        ? { text: `The lodge PC could not print: ${lodge.error ?? 'unknown reason'}.`, tone: 'bad' as const }
        : lodge.status === 'printing'
          ? { text: 'Printing at the lodge…', tone: 'wait' as const }
          : { text: 'Sent. Waiting for the lodge PC… (it must be on with the app open)', tone: 'wait' as const };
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
      {printKind && (
        <SheetOption
          icon={<Building2 size={24} />}
          title={busy === 'lodge' ? 'Sending to the lodge…' : 'Print at the lodge'}
          description="Prints on the lodge PC's printer"
          disabled={!!busy || lodge?.status === 'waiting' || lodge?.status === 'printing'}
          onClick={() => void sendToLodge()}
        />
      )}
      {lodgeLine && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm font-semibold ${
            lodgeLine.tone === 'ok'
              ? 'border-status-available/50 bg-status-available/10 text-status-available'
              : lodgeLine.tone === 'bad'
                ? 'border-destructive/40 bg-destructive/10 text-destructive'
                : 'border-status-reserved/40 bg-status-reserved/10'
          }`}
        >
          {lodgeLine.text}
        </div>
      )}
      <SheetOption
        icon={<Share2 size={24} />}
        title={busy === 'share' ? 'Preparing PDF…' : 'Share PDF'}
        description="Any app or contact"
        disabled={!!busy}
        onClick={() => void go('share')}
      />
      <SheetOption
        icon={<Printer size={24} />}
        title={busy === 'print' ? 'Preparing PDF…' : 'Print from this phone'}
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

import { useMemo, useState } from 'react';
import { useData } from '@/data/store';
import { formatRupees } from '@/lib/format';
import { buildAdvanceReceipt, type ReceiptBooking } from '@/print/advanceReceipt';
import { receiptJob } from '@/print/deliver';
import { PdfActions } from './PdfActions';
import { guestMessage } from '@/print/whatsapp';
import { Notice, Sheet } from './ui';

/**
 * Share or print one advance receipt. Opened by the user only: after saving
 * a booking with an advance, or from an advance in Booking details. Nothing
 * prints by itself (PRD).
 */
export function ReceiptSheet({
  booking,
  receiptId,
  onClose,
}: {
  booking: ReceiptBooking | null;
  receiptId: string | null;
  onClose: () => void;
}) {
  const snapshot = useData((s) => (booking ? s.bookingRateSnapshots[booking.id] : undefined));
  const settings = useData((s) => s.invoiceSettings);
  const [busy, setBusy] = useState(false);

  const receipt = useMemo(() => {
    if (!booking || !receiptId) return null;
    try {
      return buildAdvanceReceipt(booking, receiptId, snapshot, settings);
    } catch {
      return null;
    }
  }, [booking, receiptId, snapshot, settings]);

  return (
    <Sheet open={!!booking && !!receiptId} onClose={() => !busy && onClose()} title="Advance receipt">
      {!receipt ? (
        <Notice tone="warn">This advance payment was not found on the booking.</Notice>
      ) : (
        <>
          <div className="rounded-xl border bg-card px-4 py-3">
            <div className="text-base font-semibold">
              {formatRupees(receipt.amount)} · {receipt.payMode}
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">
              {receipt.guestName} · Room {receipt.roomNos}
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">
              {receipt.receiptId} · {receipt.date}
            </div>
          </div>
          <PdfActions
            job={receiptJob(receipt)}
            printKind="advance"
            onBusyChange={setBusy}
            to={{ name: receipt.guestName, mobile: receipt.mobile, message: guestMessage('receipt', receipt.guestName, settings?.hotel_name ?? '') }}
          />
          {receipt.roomTotal === null && (
            <Notice>This booking has no locked room rates, so the receipt leaves out the room total and balance.</Notice>
          )}
        </>
      )}
    </Sheet>
  );
}

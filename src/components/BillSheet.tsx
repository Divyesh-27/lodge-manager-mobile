import { useState } from 'react';
import { formatRupees } from '@/lib/format';
import { formatDateTime } from '@/lib/datetime';
import type { BillDoc } from '@/print/billPdf';
import { billJob } from '@/print/deliver';
import { PdfActions } from './PdfActions';
import { Sheet } from './ui';
import { useData } from '@/data/store';
import { guestMessage } from '@/print/whatsapp';

/** Share or print a final bill: right after checkout, or again from History. Never printed by itself. */
export function BillSheet({ bill, title = 'Bill', onClose }: { bill: BillDoc | null; title?: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const hotelName = useData((d) => d.invoiceSettings.hotel_name ?? '');
  return (
    <Sheet open={!!bill} onClose={() => !busy && onClose()} title={title}>
      {bill && (
        <>
          <div className="rounded-xl border bg-card px-4 py-3">
            <div className="text-base font-semibold">
              {formatRupees(bill.totals.totalAmount)} · Bill {bill.billNo}
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">
              {bill.booking.guestName} · Room {bill.booking.roomNos.join(', ')}
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">
              {formatDateTime(bill.opts.checkInTime)} → {formatDateTime(bill.opts.checkOutTime)}
            </div>
          </div>
          <PdfActions
            job={billJob(bill)}
            printKind="bill"
            onBusyChange={setBusy}
            to={{ name: bill.booking.guestName, mobile: bill.booking.mobile, message: guestMessage('bill', bill.booking.guestName, hotelName) }}
          />
        </>
      )}
    </Sheet>
  );
}

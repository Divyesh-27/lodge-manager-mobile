import { peopleLabel, peopleOf } from '@/data/people';
import { useEditBooking } from '@/data/editBooking';
import { confirmMissingDetails } from '@/screens/booking/validate';
import { useState } from 'react';
import { Ban, CloudUpload, FileText, LogIn, LogOut, Pencil, Plus, Printer } from 'lucide-react';
import { ChipSelect, NumberField, TextField } from '@/components/fields';
import { billLabel, type MobileBooking, type MobileHistoryRecord } from '@/data/mappers';
import { useData } from '@/data/store';
import { addAdvance, cancelBooking, convertToCheckIn, toLocalInput } from '@/data/writes';
import { formatRupees } from '@/lib/format';
import { formatDateTime } from '@/lib/datetime';
import { useToday } from '@/lib/useToday';
import { getCheckoutDayStr, normalizeToDayStr } from '@/utils/availabilityUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { PAY_MODES } from '@/screens/booking/validate';
import type { ReceiptBooking } from '@/print/advanceReceipt';
import { computeBill, defaultBillOptions } from '@/billing/bill';
import { makeBillDoc, type BillDoc } from '@/print/billPdf';
import { CheckoutScreen } from '@/screens/checkout/CheckoutScreen';
import { BillSheet } from './BillSheet';
import { ReceiptSheet } from './ReceiptSheet';
import { Button, Notice, Row, Sheet, StatusPill } from './ui';
import { GuestFormPanel } from './GuestFormPanel';
import { CallButton } from './CallButton';

type Action = 'advance' | 'cancel' | 'edit' | 'receipt' | 'checkout' | 'bill' | null;

export function BookingDetailsSheet({
  booking,
  fromHistory,
  onClose,
}: {
  booking: (MobileBooking | MobileHistoryRecord) | null;
  fromHistory?: boolean;
  onClose: () => void;
}) {
  const today = useToday();
  const pendingIds = useData((s) => s.pendingIds);
  const rooms = useData((s) => s.rooms);
  const bookingRateSnapshots = useData((s) => s.bookingRateSnapshots);
  const invoiceSettings = useData((s) => s.invoiceSettings);
  // A bill to share/print: just checked out (closing ends everything) or reprinted from History (closing goes back).
  const [bill, setBill] = useState<{ doc: BillDoc; back: boolean } | null>(null);
  const [action, setAction] = useState<Action>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Advance form
  const [amount, setAmount] = useState(0);
  const [payMode, setPayMode] = useState<(typeof PAY_MODES)[number]>('Cash');
  const [note, setNote] = useState('');
  // Receipt: which one, and whether closing it goes back to the details or closes everything.
  const [receipt, setReceipt] = useState<{ booking: ReceiptBooking; receiptId: string; back: boolean } | null>(null);
  // Cancel form
  const [reason, setReason] = useState('');
  // Edit form

  const b = booking;
  const state = !b ? 'free' : fromHistory ? 'occupied' : b.isReservation ? 'reserved' : 'occupied';
  const inDay = b ? normalizeToDayStr(b.checkIn) : '';
  const outDay = b ? getCheckoutDayStr(b.checkIn, b.days || 1) : '';
  const advance = b ? (b.advancePayments?.length ? b.advancePayments.reduce((s, p) => s + (Number(p.amount) || 0), 0) : b.advance) : 0;
  const pending = !!b && pendingIds.includes(b.id);
  const canConvert = !!b && !fromHistory && b.isReservation && inDay <= today;
  const lastAdvance = b?.advancePayments?.length ? b.advancePayments[b.advancePayments.length - 1] : null;

  const openLatestReceipt = () => {
    if (!b || !lastAdvance) return;
    setReceipt({ booking: b, receiptId: lastAdvance.receiptId, back: true });
    setAction('receipt');
  };

  /** History: the bill again, from the totals stored at checkout (the desktop's reprint mode). */
  const reprintBill = () => {
    if (!b) return;
    const opts = defaultBillOptions(b, invoiceSettings, toLocalInput(new Date()));
    const totals = computeBill(b, opts, { rooms, bookingRateSnapshots, invoiceSettings });
    setBill({ doc: makeBillDoc(b, billLabel(b), opts, totals, invoiceSettings?.gst_number), back: true });
    setAction('bill');
  };

  const closeAll = () => {
    setAction(null);
    setError(null);
    setAmount(0);
    setNote('');
    setReason('');
    onClose();
  };

  const run = async (fn: () => Promise<void>, done?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      done?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  /** The full edit form: every field, for a reservation, a stay or a past bill. */
  const openEdit = () => {
    if (!b) return;
    const booking = b;
    closeAll();
    useEditBooking.getState().open(booking);
  };

  // Most that can still be paid in advance: what the stay's bill comes to now
  // minus what is already paid. Keeps the checkout balance from going negative.
  const advanceRoom = (() => {
    if (!b || !('isReservation' in b)) return 0;
    const t = computeBill(b as MobileBooking, defaultBillOptions(b as MobileBooking, invoiceSettings, toLocalInput(new Date())), { rooms, bookingRateSnapshots, invoiceSettings });
    return Math.max(0, t.remaining);
  })();

  return (
    <>
      <Sheet open={!!b && action === null} onClose={closeAll} title={b?.guestName ?? ''}>
        {b && (
          <>
            <div className="flex items-center justify-between">
              {fromHistory ? (
                <span className="rounded-full bg-muted px-3 py-1 text-sm font-semibold text-muted-foreground">Checked out</span>
              ) : (
                <StatusPill state={state} />
              )}
              <span className="text-sm text-muted-foreground">
                {fromHistory ? 'Checked out' : b.isReservation ? 'Reservation' : 'Checked in'}
                {billLabel(b) ? ` · Bill ${billLabel(b)}` : ''}
              </span>
            </div>

            {pending && (
              <div className="flex items-center gap-2 rounded-lg bg-status-reserved/10 px-3 py-2 text-sm text-status-reserved">
                <CloudUpload size={16} aria-hidden /> Waiting to sync to the desktop.
              </div>
            )}

            {/* Status actions first, so Check In / Check Out are visible without scrolling. */}
            {!fromHistory && (
              <div className="space-y-2">
                {b.isReservation ? (
                  <>
                    <Button
                      className="min-h-[56px] w-full text-base"
                      disabled={busy || !canConvert}
                      onClick={() => {
                        if (!window.confirm(`Check in ${b.guestName} now?`)) return;
                        if (!confirmMissingDetails(b)) return;
                        void run(() => convertToCheckIn(b.id), closeAll);
                      }}
                    >
                      <LogIn size={20} aria-hidden /> Check In
                    </Button>
                    {!canConvert && <p className="px-1 text-sm text-muted-foreground">Check-in opens on {formatDayLabel(inDay)}.</p>}
                  </>
                ) : (
                  <Button className="min-h-[56px] w-full text-base" disabled={busy} onClick={() => setAction('checkout')}>
                    <LogOut size={20} aria-hidden /> Check Out
                  </Button>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => setAction('advance')}>
                    <Plus size={18} aria-hidden /> Add Advance
                  </Button>
                  <Button variant="secondary" disabled={!lastAdvance} onClick={openLatestReceipt}>
                    <Printer size={18} aria-hidden /> Print Receipt
                  </Button>
                </div>
                {!lastAdvance && <p className="px-1 text-sm text-muted-foreground">No advance yet, so there is no receipt to print.</p>}
                <div className="grid grid-cols-2 gap-2 border-t pt-3">
                  <Button variant="outline" className="text-sm" onClick={openEdit}>
                    <Pencil size={16} aria-hidden /> Edit booking
                  </Button>
                  <Button variant="outline" className="text-sm text-destructive" onClick={() => setAction('cancel')}>
                    <Ban size={16} aria-hidden /> Cancel {b.isReservation ? 'reservation' : 'booking'}
                  </Button>
                </div>
              </div>
            )}

            {!fromHistory && <GuestFormPanel booking={b as MobileBooking} canCheckIn={!!canConvert} onCheckedIn={closeAll} />}

            {fromHistory && (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={reprintBill}>
                  <FileText size={18} aria-hidden /> Share or print
                </Button>
                <Button variant="outline" onClick={openEdit}>
                  <Pencil size={16} aria-hidden /> Edit bill
                </Button>
              </div>
            )}

            <div className="overflow-hidden rounded-xl border bg-card">
              <Row label="Rooms">{b.roomNos.join(', ') || '-'}</Row>
              <Row label="Check-in">
                {formatDateTime(b.checkIn)}
              </Row>
              {fromHistory && 'checkoutDate' in b && b.checkoutDate ? (
                <>
                  <Row label="Check-out">{formatDateTime(b.checkoutDate)}</Row>
                  <Row label="Nights">{b.days}</Row>
                </>
              ) : (
                <Row label="Nights">
                  {b.days} · until {formatDayLabel(outDay)}
                </Row>
              )}
              <Row label="Persons">
                {b.adults != null ? peopleLabel(peopleOf(b)) : b.persons}
                {b.otherPersons ? ` (${b.otherPersons})` : ''}
              </Row>
              <Row label="Mobile">
                <span className="inline-flex items-center gap-3">
                  {b.mobile || '-'}
                  <CallButton mobile={b.mobile} name={b.guestName} />
                </span>
              </Row>
              {(b as MobileBooking).bookingNo && <Row label="Booking no.">{(b as MobileBooking).bookingNo}</Row>}
              {(b as MobileBooking).holdUntil && (
                <Row label="Room held till">
                  <span className="text-amber-500">{formatDateTime((b as MobileBooking).holdUntil)} · awaiting advance</span>
                </Row>
              )}
              <Row label="Address">{b.address || '-'}</Row>
              {(b.coming || b.going) && (
                <Row label="Travel">
                  {b.coming || '-'} → {b.going || '-'}
                </Row>
              )}
              {b.identityProofType && <Row label="ID proof">{b.identityProofType}</Row>}
              {b.carNo && <Row label="Vehicle">{[b.carNo, b.carModel].filter(Boolean).join(' · ')}</Row>}
              <Row label="Advance paid">
                {formatRupees(advance)}
                {b.payMode ? ` (${b.payMode})` : ''}
              </Row>
              {b.discount > 0 && <Row label="Discount">{formatRupees(b.discount)}{b.discountReason ? ` (${b.discountReason})` : ''}</Row>}
              {fromHistory && 'finalAmount' in b && (
                <Row label="Total bill">
                  <span className="font-semibold">{formatRupees(b.finalAmount)}</span>
                </Row>
              )}
              {b.idPending && <Row label="ID photo">Pending on the desktop</Row>}
            </div>

            {(b.advancePayments?.length ?? 0) > 0 && (
              <div className="overflow-hidden rounded-xl border bg-card">
                <div className="px-4 pt-3 text-sm font-semibold text-muted-foreground">Advance receipts</div>
                {b.advancePayments.map((p) => (
                  <button
                    key={p.receiptId}
                    type="button"
                    onClick={() => {
                      setReceipt({ booking: b, receiptId: p.receiptId, back: true });
                      setAction('receipt');
                    }}
                    className="flex min-h-touch w-full items-center gap-3 border-t px-4 py-2 text-left first-of-type:border-t-0 active:bg-secondary"
                  >
                    <FileText size={20} className="shrink-0 text-accent" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-medium">
                        {formatRupees(p.amount)} · {p.payMode}
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">{formatDateTime(p.date)}</span>
                    </span>
                    <span className="text-sm font-semibold text-accent">Receipt</span>
                  </button>
                ))}
              </div>
            )}


            {error && (
              <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
                {error}
              </div>
            )}
          </>
        )}
      </Sheet>

      <Sheet open={!!b && action === 'advance'} onClose={() => setAction(null)} title="Add an advance">
        <NumberField
          label="Amount"
          prefix="₹"
          value={amount}
          onChange={setAmount}
          hint={`up to ${formatRupees(advanceRoom)}`}
          error={amount > advanceRoom ? `The bill so far is covered except ${formatRupees(advanceRoom)}.` : undefined}
        />
        <ChipSelect label="Paid by" value={payMode} options={PAY_MODES} onChange={(v) => v && setPayMode(v)} />
        <TextField label="Note" hint="transaction id, optional" value={note} onChange={setNote} />
        {error && <div className="text-sm text-destructive">{error}</div>}
        <Button
          className="min-h-[56px] w-full"
          disabled={busy || amount <= 0 || amount > advanceRoom}
          onClick={() =>
            b &&
            void run(async () => {
              const added = await addAdvance(b.id, { amount, payMode, note });
              setAmount(0);
              setNote('');
              // Offer its receipt straight away; never print by itself.
              setReceipt({ booking: { ...b, advancePayments: [...(b.advancePayments ?? []), added] }, receiptId: added.receiptId, back: false });
              setAction('receipt');
            })
          }
        >
          {busy ? 'Saving…' : `Add ${formatRupees(amount)}`}
        </Button>
      </Sheet>

      <Sheet open={!!b && action === 'cancel'} onClose={() => setAction(null)} title={`Cancel ${b?.isReservation ? 'reservation' : 'booking'}`}>
        <Notice tone="warn">
          The booking for {b?.guestName} in room {b?.roomNos.join(', ')} moves to History › Cancelled on every device and the room is freed. You can restore it from there.
        </Notice>
        <TextField label="Reason" hint="required" value={reason} onChange={setReason} multiline />
        {error && <div className="text-sm text-destructive">{error}</div>}
        <Button
          variant="danger"
          className="min-h-[56px] w-full"
          disabled={busy || !reason.trim()}
          onClick={() => b && void run(() => cancelBooking(b.id, reason), closeAll)}
        >
          {busy ? 'Cancelling…' : 'Cancel this booking'}
        </Button>
      </Sheet>

      {b && action === 'checkout' && !fromHistory && (
        <CheckoutScreen
          booking={b as MobileBooking}
          onClose={() => setAction(null)}
          onDone={(_message, doc) => {
            setBill({ doc, back: false });
            setAction('bill');
          }}
        />
      )}
      <BillSheet
        bill={action === 'bill' ? (bill?.doc ?? null) : null}
        title={bill?.back ? 'Bill' : 'Checked out · Bill'}
        onClose={() => {
          const back = bill?.back;
          setBill(null);
          if (back) setAction(null);
          else closeAll();
        }}
      />

      <ReceiptSheet
        booking={action === 'receipt' ? (receipt?.booking ?? null) : null}
        receiptId={action === 'receipt' ? (receipt?.receiptId ?? null) : null}
        onClose={() => {
          const back = receipt?.back;
          setReceipt(null);
          if (back) setAction(null);
          else closeAll();
        }}
      />
    </>
  );
}

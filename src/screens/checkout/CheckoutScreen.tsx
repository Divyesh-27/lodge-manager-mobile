import { PaymentQrPanel } from '@/components/PaymentQrPanel';
import { useMemo, useState, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { DateTimeField } from '@/components/DateTimeField';
import { ChipSelect, NumberField, Stepper, Switch, TextField } from '@/components/fields';
import { Button, Section, Sheet } from '@/components/ui';
import { computeBill, checkoutColumns, daysBetween, defaultBillOptions, DISCOUNT_REASONS, type BillOptions } from '@/billing/bill';
import { billLabel, type MobileBooking } from '@/data/mappers';
import { useData } from '@/data/store';
import { addAdvance, checkoutBooking, toLocalInput } from '@/data/writes';
import { useBackHandler } from '@/lib/backStack';
import { formatDateTime } from '@/lib/datetime';
import { formatRupees } from '@/lib/format';
import { makeBillDoc, type BillDoc } from '@/print/billPdf';
import { PAY_MODES } from '@/screens/booking/validate';

/**
 * Checkout and the final bill: the desktop's BillingModal on a phone. Same
 * inputs (check-in/out times, nights, GST invoice, show discount, discount
 * reason, other guests, more advances), same maths (src/billing/bill.ts),
 * same confirmation. After checkout the bill is offered to share or print;
 * it is never printed by itself.
 */
export function CheckoutScreen({
  booking: initial,
  onClose,
  onDone,
}: {
  booking: MobileBooking;
  onClose: () => void;
  onDone: (message: string, bill: BillDoc) => void;
}) {
  // The live booking, so an advance added here shows straight away.
  const booking = useData((s) => s.bookings.find((b) => b.id === initial.id)) ?? initial;
  const rooms = useData((s) => s.rooms);
  const bookingRateSnapshots = useData((s) => s.bookingRateSnapshots);
  const settings = useData((s) => s.invoiceSettings);

  const [opts, setOpts] = useState<BillOptions>(() => defaultBillOptions(initial, settings, toLocalInput(new Date())));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [refundMode, setRefundMode] = useState<(typeof PAY_MODES)[number]>('Cash');

  useBackHandler(!advanceOpen, onClose);

  const set = <K extends keyof BillOptions>(k: K, v: BillOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));
  // As BillingModal.handleTimeChange: changing either time recounts the nights.
  const setTime = (k: 'checkInTime' | 'checkOutTime', v: string) =>
    setOpts((o) => {
      const next = { ...o, [k]: v };
      const d = daysBetween(next.checkInTime, next.checkOutTime);
      return d === null ? next : { ...next, days: d };
    });

  const t = useMemo(
    () => computeBill(booking, opts, { rooms, bookingRateSnapshots, invoiceSettings: settings }),
    [booking, opts, rooms, bookingRateSnapshots, settings],
  );
  const showDiscount = booking.discount > 0 && opts.showDiscountOnInvoice;
  const billNo = billLabel(booking);

  const confirm = async () => {
    if (saving) return;
    setError(null);
    const refund = t.remaining < 0 ? Math.abs(t.remaining) : 0;
    const question = refund
      ? `Give back ${formatRupees(refund)} (${refundMode}) to ${booking.guestName} and check out?`
      : `Confirm payment of remaining ${formatRupees(t.remaining)} and check out ${booking.guestName}?`;
    if (!window.confirm(question)) return;
    setSaving(true);
    try {
      const now = new Date();
      await checkoutBooking(booking.id, checkoutColumns(opts, t, now), now, refund ? { amount: refund, payMode: refundMode } : undefined);
      onDone(
        `${booking.guestName} checked out of room ${booking.roomNos.join(', ')}. Bill ${billNo || ''} ${formatRupees(t.totalAmount)}.`.replace('  ', ' '),
        makeBillDoc(booking, billNo, opts, t, settings?.gst_number),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pt-safe pb-safe fixed inset-0 z-30 flex flex-col bg-background">
      <header className="border-b">
        <div className="flex min-h-touch items-center gap-1 px-2">
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
            <X size={22} />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-bold">Check out</h1>
            <div className="truncate text-sm text-muted-foreground">
              {booking.guestName} · Room {booking.roomNos.join(', ')}
              {billNo ? ` · Bill ${billNo}` : ''}
            </div>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <Section title="Stay">
          <div className="space-y-3 p-3">
            <DateTimeField label="Check-in" value={opts.checkInTime} onChange={(v) => setTime('checkInTime', v)} />
            <DateTimeField label="Check-out" value={opts.checkOutTime} onChange={(v) => setTime('checkOutTime', v)} />
            <Stepper label="Nights" value={opts.days} onChange={(v) => set('days', Math.max(1, Math.floor(v) || 1))} min={1} max={365} />
          </div>
        </Section>

        <Section
          title="Advances"
          action={
            <button type="button" onClick={() => setAdvanceOpen(true)} className="flex min-h-touch items-center gap-1 px-2 text-sm font-semibold text-accent">
              <Plus size={16} aria-hidden /> Add advance
            </button>
          }
        >
          {(booking.advancePayments?.length ?? 0) === 0 ? (
            <div className="px-4 py-3 text-sm text-muted-foreground">No advance paid.</div>
          ) : (
            booking.advancePayments.map((p) => (
              <div key={p.receiptId} className="flex items-center justify-between gap-3 border-b px-4 py-3 last:border-b-0">
                <span className="min-w-0">
                  <span className="block truncate text-sm text-muted-foreground">{p.receiptId}</span>
                  <span className="block text-sm">
                    {formatDateTime(p.date)} · {p.payMode}
                    {p.note ? ` (${p.note})` : ''}
                  </span>
                </span>
                <span className="shrink-0 text-base font-semibold text-status-available">{formatRupees(p.amount)}</span>
              </div>
            ))
          )}
        </Section>

        <Section title="Bill options">
          <div className="space-y-2 p-3">
            <Switch label="GST invoice" hint={t.gstEnabled ? undefined : 'GST is off in the desktop settings'} checked={opts.enableGstInvoice} onChange={(v) => set('enableGstInvoice', v)} />
            {booking.discount > 0 && (
              <>
                <Switch label="Show discount on bill" checked={opts.showDiscountOnInvoice} onChange={(v) => set('showDiscountOnInvoice', v)} />
                <ChipSelect
                  label="Discount reason"
                  value={(DISCOUNT_REASONS as readonly string[]).includes(opts.discountReason) ? (opts.discountReason as (typeof DISCOUNT_REASONS)[number]) : ''}
                  options={DISCOUNT_REASONS}
                  onChange={(v) => v && set('discountReason', v)}
                />
              </>
            )}
            {booking.otherPersons && (
              <Switch label="Print other guests" hint={booking.otherPersons} checked={opts.showOtherPersons} onChange={(v) => set('showOtherPersons', v)} />
            )}
          </div>
        </Section>

        <Section title="Bill">
          <div className="space-y-1.5 px-4 py-3 text-base">
            <Line label={`Room rent · ${opts.days} night${opts.days === 1 ? '' : 's'}`} value={formatRupees(t.originalRoomTotal)} muted />
            {t.showBreakupFinal ? (
              <>
                {showDiscount && <Line label={`Discount (${opts.discountReason})`} value={`− ${formatRupees(booking.discount)}`} danger />}
                {t.extrasTotal > 0 && <Line label={t.extrasLabel} value={`+ ${formatRupees(t.extrasTotal)}`} muted />}
                <Line label={`CGST (${t.gstInfo.cgstRate}%)`} value={formatRupees(t.gstInfo.cgstAmount)} muted />
                <Line label={`SGST (${t.gstInfo.sgstRate}%)`} value={formatRupees(t.gstInfo.sgstAmount)} muted />
              </>
            ) : (
              <>
                {showDiscount && <Line label={`Discount (${opts.discountReason})`} value={`− ${formatRupees(booking.discount)}`} danger />}
                {t.extrasTotal > 0 && <Line label={t.extrasLabel} value={`+ ${formatRupees(t.extrasTotal)}`} muted />}
              </>
            )}
            {!showDiscount && booking.discount > 0 && <Line label="Discount (not shown on bill)" value={`− ${formatRupees(booking.discount)}`} muted />}
            <div className="border-t pt-1.5">
              <Line label="Grand total" value={formatRupees(t.totalAmount)} bold />
            </div>
            <Line label="Advance paid" value={`− ${formatRupees(t.totalAdvancePaid)}`} muted />
            <div className="border-t pt-2">
              {t.remaining < 0 ? (
                <Line label="Refund to guest" value={formatRupees(Math.abs(t.remaining))} big danger />
              ) : (
                <Line label="To collect now" value={formatRupees(t.remaining)} big />
              )}
            </div>
            {t.remaining < 0 && (
              <div className="pt-2">
                <p className="mb-2 text-sm text-muted-foreground">The advance is more than the bill. Give the difference back to the guest.</p>
                <ChipSelect label="Refund by" value={refundMode} options={PAY_MODES} onChange={(v) => v && setRefundMode(v)} />
              </div>
            )}
          </div>
        </Section>

        {error && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            {error}
          </div>
        )}
      </div>

      <div className="border-t bg-card p-4">
        <Button className="min-h-[56px] w-full text-base" disabled={saving} onClick={() => void confirm()}>
          {saving ? 'Checking out…' : t.remaining < 0 ? `Refund ${formatRupees(Math.abs(t.remaining))} · Check out` : `Collect ${formatRupees(t.remaining)} · Check out`}
        </Button>
      </div>

      <AddAdvanceSheet open={advanceOpen} bookingId={booking.id} max={Math.max(0, t.remaining)} onClose={() => setAdvanceOpen(false)} />
    </div>
  );
}

function Line({ label, value, muted, danger, bold, big }: { label: ReactNode; value: ReactNode; muted?: boolean; danger?: boolean; bold?: boolean; big?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${danger ? 'text-destructive' : muted ? 'text-muted-foreground' : ''} ${bold ? 'font-semibold' : ''} ${big ? 'text-xl font-bold' : ''}`}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

function AddAdvanceSheet({ open, bookingId, max, onClose }: { open: boolean; bookingId: string; max: number; onClose: () => void }) {
  const [amount, setAmount] = useState(0);
  const [payMode, setPayMode] = useState<(typeof PAY_MODES)[number]>('Cash');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await addAdvance(bookingId, { amount, payMode, note });
      setAmount(0);
      setNote('');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Add an advance">
      <NumberField
        label="Amount"
        prefix="₹"
        value={amount}
        onChange={setAmount}
        hint={`up to ${formatRupees(max)}`}
        error={amount > max ? `Only ${formatRupees(max)} is left to pay.` : undefined}
      />
      <ChipSelect label="Paid by" value={payMode} options={PAY_MODES} onChange={(v) => v && setPayMode(v)} />
      <TextField label="Note" hint="transaction id, optional" value={note} onChange={setNote} />
      <PaymentQrPanel startOpen={payMode !== 'Cash'} />
      {error && <div className="text-sm text-destructive">{error}</div>}
      <Button className="min-h-[56px] w-full" disabled={busy || amount <= 0 || amount > max} onClick={() => void save()}>
        {busy ? 'Saving…' : `Add ${formatRupees(amount)}`}
      </Button>
    </Sheet>
  );
}

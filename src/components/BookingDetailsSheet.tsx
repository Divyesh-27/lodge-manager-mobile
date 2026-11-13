import { useState } from 'react';
import { Ban, CloudUpload, LogIn, Pencil, Phone, Plus } from 'lucide-react';
import { ChipSelect, NumberField, TextField } from '@/components/fields';
import { billLabel, type MobileBooking, type MobileHistoryRecord } from '@/data/mappers';
import { useData } from '@/data/store';
import { addAdvance, cancelBooking, convertToCheckIn, editGuestDetails } from '@/data/writes';
import { formatRupees, timeOf } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { getCheckoutDayStr, normalizeToDayStr } from '@/utils/availabilityUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { PAY_MODES } from '@/screens/booking/validate';
import { Button, Notice, Row, Sheet, StatusPill } from './ui';

type Action = 'advance' | 'cancel' | 'edit' | null;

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
  const pendingIds = useData((s) => s.pendingBookingIds);
  const [action, setAction] = useState<Action>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Advance form
  const [amount, setAmount] = useState(0);
  const [payMode, setPayMode] = useState<(typeof PAY_MODES)[number]>('Cash');
  const [note, setNote] = useState('');
  // Cancel form
  const [reason, setReason] = useState('');
  // Edit form
  const [guestName, setGuestName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');

  const b = booking;
  const state = !b ? 'free' : fromHistory ? 'occupied' : b.isReservation ? 'reserved' : 'occupied';
  const inDay = b ? normalizeToDayStr(b.checkIn) : '';
  const outDay = b ? getCheckoutDayStr(b.checkIn, b.days || 1) : '';
  const advance = b ? (b.advancePayments?.length ? b.advancePayments.reduce((s, p) => s + (Number(p.amount) || 0), 0) : b.advance) : 0;
  const tel = (b?.mobile ?? '').replace(/[^\d+]/g, '');
  const pending = !!b && pendingIds.includes(b.id);
  const canConvert = !!b && !fromHistory && b.isReservation && inDay <= today;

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

  const openEdit = () => {
    if (!b) return;
    setGuestName(b.guestName);
    setMobile(b.mobile);
    setAddress(b.address);
    setAction('edit');
  };

  return (
    <>
      <Sheet open={!!b && action === null} onClose={closeAll} title={b?.guestName ?? ''}>
        {b && (
          <>
            <div className="flex items-center justify-between">
              <StatusPill state={fromHistory ? 'occupied' : state} />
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

            <div className="overflow-hidden rounded-xl border bg-card">
              <Row label="Rooms">{b.roomNos.join(', ') || '-'}</Row>
              <Row label="Check-in">
                {formatDayLabel(inDay)}
                {timeOf(b.checkIn) ? ` ${timeOf(b.checkIn)}` : ''}
              </Row>
              <Row label="Nights">
                {b.days} · until {formatDayLabel(outDay)}
              </Row>
              <Row label="Persons">
                {b.persons}
                {b.otherPersons ? ` (${b.otherPersons})` : ''}
              </Row>
              <Row label="Mobile">{b.mobile || '-'}</Row>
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
              {fromHistory && 'finalAmount' in b && <Row label="Final bill">{formatRupees(b.finalAmount)}</Row>}
              {b.idPending && <Row label="ID photo">Pending on the desktop</Row>}
            </div>

            {tel && (
              <a
                href={`tel:${tel}`}
                className="flex min-h-[56px] items-center justify-center gap-2 rounded-lg bg-accent text-base font-semibold text-accent-foreground active:opacity-90"
              >
                <Phone size={20} aria-hidden /> Call {b.mobile}
              </a>
            )}

            {!fromHistory && (
              <div className="grid grid-cols-2 gap-2">
                {canConvert && (
                  <Button
                    className="col-span-2"
                    onClick={() => {
                      if (!window.confirm(`Convert the reservation for ${b.guestName} to a check-in now?`)) return;
                      void run(() => convertToCheckIn(b.id), closeAll);
                    }}
                    disabled={busy}
                  >
                    <LogIn size={18} aria-hidden /> Check in now
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setAction('advance')}>
                  <Plus size={18} aria-hidden /> Add advance
                </Button>
                <Button variant="secondary" onClick={openEdit}>
                  <Pencil size={18} aria-hidden /> Edit details
                </Button>
                <Button variant="outline" className="col-span-2 text-destructive" onClick={() => setAction('cancel')}>
                  <Ban size={18} aria-hidden /> Cancel {b.isReservation ? 'reservation' : 'booking'}
                </Button>
              </div>
            )}

            {error && (
              <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
                {error}
              </div>
            )}
            <Notice>Checkout, the bill and the PDF arrive in Phase 4.</Notice>
          </>
        )}
      </Sheet>

      <Sheet open={!!b && action === 'advance'} onClose={() => setAction(null)} title="Add an advance">
        <NumberField label="Amount" prefix="₹" value={amount} onChange={setAmount} />
        <ChipSelect label="Paid by" value={payMode} options={PAY_MODES} onChange={(v) => v && setPayMode(v)} />
        <TextField label="Note" hint="transaction id, optional" value={note} onChange={setNote} />
        {error && <div className="text-sm text-destructive">{error}</div>}
        <Button
          className="min-h-[56px] w-full"
          disabled={busy || amount <= 0}
          onClick={() => b && void run(() => addAdvance(b.id, { amount, payMode, note }), closeAll)}
        >
          {busy ? 'Saving…' : `Add ${formatRupees(amount)}`}
        </Button>
      </Sheet>

      <Sheet open={!!b && action === 'edit'} onClose={() => setAction(null)} title="Edit details">
        <TextField label="Guest name" value={guestName} onChange={setGuestName} autoCapitalize="words" />
        <TextField label="Mobile" value={mobile} onChange={setMobile} type="tel" inputMode="tel" />
        <TextField label="Address" value={address} onChange={setAddress} multiline />
        {error && <div className="text-sm text-destructive">{error}</div>}
        <Button
          className="min-h-[56px] w-full"
          disabled={busy || !guestName.trim()}
          onClick={() => b && void run(() => editGuestDetails(b.id, { guestName, mobile, address }), closeAll)}
        >
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
      </Sheet>

      <Sheet open={!!b && action === 'cancel'} onClose={() => setAction(null)} title={`Cancel ${b?.isReservation ? 'reservation' : 'booking'}`}>
        <Notice tone="warn">
          This removes the booking for {b?.guestName} in room {b?.roomNos.join(', ')} from the phone and the desktop. It cannot be undone here.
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
    </>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Clock, Hotel, Send, X } from 'lucide-react';
import { Button, Empty, Notice, Row, Section, Sheet } from '@/components/ui';
import { ChipSelect, NumberField, TextField } from '@/components/fields';
import { DateTimeField } from '@/components/DateTimeField';
import { CallButton } from '@/components/CallButton';
import { PaymentQrPanel } from '@/components/PaymentQrPanel';
import { useData } from '@/data/store';
import {
  confirmationMessage,
  holdUntil,
  HOLD_HOURS,
  matchRooms,
  NO_REFUND,
  paymentRequestMessage,
  ratesForTotal,
  requestedCheckIn,
  requestedNights,
  requestedRooms,
  requestLink,
  requirementsLine,
  suggestedAdvance,
  type BookingRequestRow,
  type RequestOffer,
} from '@/data/bookingRequest';
import { addAdvance, cancelBooking, confirmHeldBooking, createBooking, snapshotForNewBooking } from '@/data/writes';
import { getLocalDb } from '@/db';
import * as cloud from '@/sync/cloud';
import { whatsAppNumber } from '@/print/whatsapp';
import { receiptJob, sendPdfOnWhatsApp, sendTextOnWhatsApp, shareText } from '@/print/deliver';
import { buildAdvanceReceipt } from '@/print/advanceReceipt';
import { formatDateTime, formatTimeOf } from '@/lib/datetime';
import { formatRupees } from '@/lib/format';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { getBookingRoomTotal } from '@/utils/rateModeUtils';
import { PAY_MODES } from '@/screens/booking/validate';

const STATUS_TEXT: Record<BookingRequestRow['status'], string> = {
  pending: 'Link sent, waiting for the guest',
  submitted: 'Filled: pick a room',
  offered: 'Awaiting advance',
  confirmed: 'Confirmed',
  expired: 'Expired',
  declined: 'Declined',
  cancelled: 'Cancelled',
};
const STATUS_TONE: Record<BookingRequestRow['status'], string> = {
  pending: 'text-muted-foreground',
  submitted: 'text-accent font-semibold',
  offered: 'text-amber-500 font-semibold',
  confirmed: 'text-status-available font-semibold',
  expired: 'text-muted-foreground',
  declined: 'text-muted-foreground',
  cancelled: 'text-muted-foreground',
};

const nameOf = (r: BookingRequestRow) => r.data?.guest_name || r.prefill?.guest_name || 'Guest';
const mobileOf = (r: BookingRequestRow) => r.data?.mobile || r.mobile || '';
const stayText = (checkIn: string, days: number) =>
  `${formatDayLabel(checkIn.slice(0, 10))}${formatTimeOf(checkIn) ? `, ${formatTimeOf(checkIn)}` : ''} · ${days} night${days === 1 ? '' : 's'}`;

async function sendTo(mobile: string, text: string) {
  const phone = whatsAppNumber(mobile);
  if (phone) await sendTextOnWhatsApp(phone, text);
  else await shareText(text);
}

/** Booking requests: the list, and one request's screen (pick room, price, hold, confirm). */
export function RequestsSheet({ open, onClose, startId }: { open: boolean; onClose: () => void; startId?: string | null }) {
  const requests = useData((s) => s.bookingRequests);
  const [live, setLive] = useState<Record<string, BookingRequestRow>>({});
  const [openId, setOpenId] = useState<string | null>(null);

  // Live changes (a guest submitting) show at once, ahead of the next sync.
  useEffect(() => {
    if (!open) return undefined;
    return cloud.watchBookingRequests((row) => setLive((m) => ({ ...m, [row.id]: row })));
  }, [open]);
  useEffect(() => {
    if (open) setOpenId(startId ?? null);
  }, [open, startId]);

  const all = useMemo(() => {
    const map = new Map(requests.map((r) => [r.id, r]));
    for (const r of Object.values(live)) {
      const old = map.get(r.id);
      if (!old || r.updated_at >= old.updated_at) map.set(r.id, r);
    }
    return [...map.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }, [requests, live]);
  const upsert = (row: BookingRequestRow) => setLive((m) => ({ ...m, [row.id]: row }));

  const current = openId ? all.find((r) => r.id === openId) ?? null : null;
  const needs = all.filter((r) => r.status === 'submitted' || r.status === 'offered');
  const others = all.filter((r) => !(r.status === 'submitted' || r.status === 'offered')).slice(0, 30);

  return (
    <Sheet open={open} onClose={onClose} title={current ? nameOf(current) : 'Booking requests'}>
      {current ? (
        <div className="space-y-4">
          <button type="button" onClick={() => setOpenId(null)} className="flex items-center gap-1 text-sm font-semibold text-accent">
            <ArrowLeft size={16} aria-hidden /> All requests
          </button>
          <RequestDetail key={current.id} req={current} onChange={upsert} />
        </div>
      ) : (
        <div className="space-y-4">
          {all.length === 0 && <Empty>No booking requests yet. Use + → Reserve booking to send a link.</Empty>}
          {needs.length > 0 && (
            <Section title="Needs you">
              {needs.map((r) => (
                <RequestRow key={r.id} r={r} onOpen={() => setOpenId(r.id)} />
              ))}
            </Section>
          )}
          {others.length > 0 && (
            <Section title="Recent">
              {others.map((r) => (
                <RequestRow key={r.id} r={r} onOpen={() => setOpenId(r.id)} />
              ))}
            </Section>
          )}
        </div>
      )}
    </Sheet>
  );
}

function RequestRow({ r, onOpen }: { r: BookingRequestRow; onOpen: () => void }) {
  const checkIn = r.offer?.check_in || requestedCheckIn(r.data);
  const days = r.offer?.days || requestedNights(r.data);
  return (
    <div className="flex items-center gap-2 border-b px-3 py-2 last:border-b-0">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-1 text-left active:bg-secondary">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">
            {nameOf(r)}
            {r.booking_no ? ` · ${r.booking_no}` : ''}
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            {r.data ? stayText(checkIn, days) : `Sent ${formatDateTime(r.created_at)}`}
            {r.offer ? ` · Room ${r.offer.room_nos.join(', ')}` : ''}
          </span>
          <span className={`block text-sm ${STATUS_TONE[r.status]}`}>{STATUS_TEXT[r.status]}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden />
      </button>
      <CallButton mobile={mobileOf(r)} name={nameOf(r)} />
    </div>
  );
}

function RequestDetail({ req, onChange }: { req: BookingRequestRow; onChange: (r: BookingRequestRow) => void }) {
  const { rooms, bookings, roomStatus, invoiceSettings, bookingRateSnapshots } = useData();
  const hotel = invoiceSettings.hotel_name ?? '';
  const d = req.data;
  const [checkIn, setCheckIn] = useState(req.offer?.check_in || requestedCheckIn(d));
  const [days, setDays] = useState(req.offer?.days || requestedNights(d));
  const [picked, setPicked] = useState<string[]>(req.offer?.room_nos ?? []);
  const [total, setTotal] = useState(req.offer?.total ?? 0);
  const [advance, setAdvance] = useState(req.offer?.advance_due ?? 0);
  const [advanceTouched, setAdvanceTouched] = useState(false);
  const [paid, setPaid] = useState(req.offer?.advance_due ?? 0);
  const [payMode, setPayMode] = useState<(typeof PAY_MODES)[number]>('UPI' as (typeof PAY_MODES)[number]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matches = useMemo(
    () => matchRooms({ ...d, check_in_date: checkIn.slice(0, 10), check_in_time: checkIn.slice(11, 16), nights: String(days) }, rooms, bookings, roomStatus),
    [d, checkIn, days, rooms, bookings, roomStatus],
  );
  // The app's own price for the picked rooms (season, weekend, rate periods), as a hint.
  const hint = useMemo(() => {
    if (!picked.length || !checkIn) return 0;
    const snap = snapshotForNewBooking(picked, undefined, {}, { checkIn, days });
    return getBookingRoomTotal('hint', picked, checkIn, days, { rooms, bookingRateSnapshots: { ...bookingRateSnapshots, hint: snap } });
  }, [picked, checkIn, days, rooms, bookingRateSnapshots]);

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
  const device = async () => (await getLocalDb()).deviceId;
  const toggle = (roomNo: string) => setPicked((p) => (p.includes(roomNo) ? p.filter((x) => x !== roomNo) : [...p, roomNo]));
  const setTotalAndAdvance = (v: number) => {
    setTotal(v);
    if (!advanceTouched) setAdvance(suggestedAdvance(v));
  };

  // Desk picks rooms + total -> hold the rooms as a reservation and send the payment request.
  const holdAndSend = () =>
    run(async () => {
      if (!picked.length) throw new Error('Pick at least one room.');
      if (!(total > 0)) throw new Error('Enter the total amount.');
      if (!(advance > 0) || advance > total) throw new Error('The advance must be more than zero and not more than the total.');
      const until = holdUntil(new Date());
      const booking = await createBooking({
        guestName: d?.guest_name || nameOf(req),
        mobile: mobileOf(req),
        address: d?.address ?? '',
        persons: d?.persons ?? '',
        checkIn,
        days,
        roomNos: picked,
        isReservation: true,
        advance: 0,
        advancePayMode: 'Cash',
        payMode: 'Cash',
        discount: 0,
        extras: [],
        rateOverrides: ratesForTotal(picked, days, total),
        holdUntil: until,
        requestId: req.id,
      });
      const offer: RequestOffer = { room_nos: picked, check_in: checkIn, days, total, advance_due: advance };
      const saved = await cloud.updateBookingRequest(
        req.id,
        { status: 'offered', offer, offered_at: new Date().toISOString(), hold_until: until, booking_id: booking.id },
        await device(),
      );
      onChange(saved);
      await sendTo(mobileOf(req), paymentRequestMessage(nameOf(req), hotel, offer, until, requestLink(req.token)));
    });

  const resend = () =>
    run(async () => {
      if (!req.offer || !req.hold_until) return;
      await sendTo(mobileOf(req), paymentRequestMessage(nameOf(req), hotel, req.offer, req.hold_until, requestLink(req.token)));
    });

  // Advance in -> confirmed booking with a booking number; WhatsApp confirmation with the receipt link.
  const confirm = () =>
    run(async () => {
      if (!req.offer || !req.booking_id) throw new Error('This request has no held room.');
      const b = bookings.find((x) => x.id === req.booking_id);
      if (!b) throw new Error('The held booking is not on this phone. Sync and try again (the hold may have run out).');
      if (!(paid > 0)) throw new Error('Enter the advance received.');
      const added = await addAdvance(b.id, { amount: paid, payMode, note });
      const bookingNo = await cloud.nextBookingNo();
      await confirmHeldBooking(b.id, bookingNo);
      const saved = await cloud.updateBookingRequest(req.id, { status: 'confirmed', booking_no: bookingNo, confirmed_at: new Date().toISOString() }, await device());
      onChange(saved);
      const text = confirmationMessage(nameOf(req), hotel, bookingNo, req.offer, paid);
      const phone = whatsAppNumber(mobileOf(req));
      const withAdvance = { ...b, advancePayments: [...(b.advancePayments ?? []), added] };
      try {
        const receipt = buildAdvanceReceipt(withAdvance, added.receiptId, bookingRateSnapshots[b.id], invoiceSettings);
        if (phone) await sendPdfOnWhatsApp(receiptJob(receipt), phone, text);
        else await shareText(text);
      } catch {
        await sendTo(mobileOf(req), text);
      }
    });

  const cancelReq = (status: 'declined' | 'cancelled') =>
    run(async () => {
      if (!window.confirm(status === 'declined' ? 'Decline this request?' : 'Cancel this request and free the held room?')) return;
      if (req.booking_id && bookings.some((x) => x.id === req.booking_id)) await cancelBooking(req.booking_id, 'Booking request cancelled before the advance');
      onChange(await cloud.updateBookingRequest(req.id, { status }, await device()));
    });

  return (
    <div className="space-y-4">
      <div className={`text-sm ${STATUS_TONE[req.status]}`}>{STATUS_TEXT[req.status]}</div>

      {d ? (
        <Section title="Guest">
          <Row label="Name">{d.guest_name || '-'}</Row>
          <Row label="Mobile">
            <span className="inline-flex items-center gap-3">
              {mobileOf(req) || '-'}
              <CallButton mobile={mobileOf(req)} name={nameOf(req)} />
            </span>
          </Row>
          <Row label="Address">{d.address || '-'}</Row>
          <Row label="Persons">{d.persons || '-'}</Row>
          <Row label="Wants">{requirementsLine(d)}</Row>
          <Row label="Stay">{requestedCheckIn(d) ? stayText(requestedCheckIn(d), requestedNights(d)) : '-'}</Row>
          {d.notes && <Row label="Notes">{d.notes}</Row>}
        </Section>
      ) : (
        <Notice>The guest hasn't filled the form yet. Sent {formatDateTime(req.created_at)} to {req.mobile}.</Notice>
      )}

      {req.status === 'submitted' && (
        <>
          <Section title="Stay">
            <div className="space-y-3 p-3">
              <DateTimeField label="Check-in" value={checkIn} onChange={setCheckIn} />
              <NumberField label="Nights" value={days} min={1} empty={1} onChange={(v) => setDays(Math.max(1, Math.floor(v) || 1))} />
            </div>
          </Section>

          <Section title={`Free rooms · pick ${requestedRooms(d)}`}>
            {matches.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No room is free for the whole stay.</p>}
            <div className="grid grid-cols-3 gap-2 p-3">
              {matches.map((m) => {
                const on = picked.includes(m.room.roomNo);
                const best = m.misses.length === 0;
                return (
                  <button
                    key={m.room.roomNo}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(m.room.roomNo)}
                    className={`press-scale flex min-h-[64px] flex-col items-center justify-center rounded-xl border px-1 text-center ${
                      on ? 'border-accent bg-accent/15 ring-2 ring-accent' : best ? 'border-status-available/50 bg-status-available/10' : 'bg-background'
                    }`}
                  >
                    <span className="text-lg font-bold tabular-nums">{m.room.roomNo}</span>
                    <span className="line-clamp-1 text-[11px] text-muted-foreground">{best ? `${m.room.category} ✓` : m.misses.join(', ')}</span>
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Price">
            <div className="space-y-3 p-3">
              <NumberField
                label="Total amount"
                prefix="₹"
                value={total}
                onChange={setTotalAndAdvance}
                hint={hint > 0 ? `app's rate: ${formatRupees(hint)} (tap to use)` : 'for the whole stay'}
              />
              {hint > 0 && total !== hint && (
                <Button variant="outline" className="w-full text-sm" onClick={() => setTotalAndAdvance(hint)}>
                  Use {formatRupees(hint)}
                </Button>
              )}
              <NumberField
                label="Advance to confirm"
                prefix="₹"
                value={advance}
                onChange={(v) => {
                  setAdvanceTouched(true);
                  setAdvance(v);
                }}
                hint="50% of the total"
                error={advance > total && total > 0 ? 'More than the total.' : undefined}
              />
              <p className="text-xs text-muted-foreground">
                The room{picked.length === 1 ? ' is' : 's are'} held for {HOLD_HOURS} hours. The guest's message says: confirmed only after the advance. {NO_REFUND}
              </p>
            </div>
          </Section>
          {error && <div className="text-sm text-destructive">{error}</div>}
          <Button className="min-h-[56px] w-full" disabled={busy || !picked.length || !(total > 0)} onClick={() => void holdAndSend()}>
            <Send size={18} aria-hidden /> {busy ? 'Holding…' : `Hold ${picked.length ? `room ${picked.join(', ')}` : 'room'} & send payment request`}
          </Button>
          <Button variant="outline" className="w-full" disabled={busy} onClick={() => void cancelReq('declined')}>
            <X size={16} aria-hidden /> Decline request
          </Button>
        </>
      )}

      {(req.status === 'offered' || req.status === 'confirmed') && req.offer && (
        <Section title={req.booking_no ? `Booking ${req.booking_no}` : 'Offered'}>
          <Row label="Room">{req.offer.room_nos.join(', ')}</Row>
          <Row label="Stay">{stayText(req.offer.check_in, req.offer.days)}</Row>
          <Row label="Total">{formatRupees(req.offer.total)}</Row>
          <Row label="Advance due">{formatRupees(req.offer.advance_due)}</Row>
          {req.status === 'offered' && req.hold_until && (
            <Row label="Held till">
              <span className="inline-flex items-center gap-1 text-amber-500">
                <Clock size={14} aria-hidden /> {formatDateTime(req.hold_until)}
              </span>
            </Row>
          )}
        </Section>
      )}

      {req.status === 'offered' && (
        <>
          <PaymentQrPanel />
          <Section title="Advance received">
            <div className="space-y-3 p-3">
              <NumberField label="Amount received" prefix="₹" value={paid} onChange={setPaid} />
              <ChipSelect label="Paid by" value={payMode} options={PAY_MODES} onChange={(v) => v && setPayMode(v)} />
              <TextField label="Note" hint="UPI ref, optional" value={note} onChange={setNote} />
            </div>
          </Section>
          {error && <div className="text-sm text-destructive">{error}</div>}
          <Button className="min-h-[56px] w-full" disabled={busy || !(paid > 0)} onClick={() => void confirm()}>
            <Check size={18} aria-hidden /> {busy ? 'Confirming…' : 'Advance received: confirm booking'}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={busy} onClick={() => void resend()}>
              <Send size={16} aria-hidden /> Resend
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void cancelReq('cancelled')}>
              <X size={16} aria-hidden /> Cancel
            </Button>
          </div>
        </>
      )}

      {req.status === 'confirmed' && (
        <Notice>
          <Hotel size={14} className="mr-1 inline" aria-hidden />
          Confirmed {req.confirmed_at ? formatDateTime(req.confirmed_at) : ''}. The booking is under Bookings → Future.
        </Notice>
      )}
      {req.status === 'pending' && (
        <Button variant="outline" className="w-full" disabled={busy} onClick={() => void sendTo(mobileOf(req), `${requestLink(req.token)}`)}>
          <Send size={16} aria-hidden /> Send the link again
        </Button>
      )}
    </div>
  );
}

import type { AdvancePayment, BookingRateSnapshot, ExtraCharge } from '@/types';
import { checkoutColumns, computeBill, defaultBillOptions } from '@/billing/bill';
import { buildNightRates, buildRateSnapshot, getActiveRateMode, NORMAL_RATE_MODE_ID } from '@/utils/rateModeUtils';
import { snapshotWithOverrides } from '@/screens/booking/rates';
import { findFirstConflictDate } from '@/utils/roomDayStatus';
import { guestStillIn, stillInMessage } from '@/utils/availabilityUtils';
import { advanceReceiptId, nextBillNumber } from './billNumber';
import type { BookingRow } from './cloudRows';
import { bookingToRow, historyFromRow, type MobileBooking } from './mappers';
import { setRoomsCleaning } from './roomStatusWrites';
import { useData } from './store';
import { applyFormToRow, type GuestFormData } from './guestForm';
import { cachedRow, commitRow, toLocalInput, writeContext, type WriteContext } from './writeCore';

export { setPublisher, setWriteContext, toLocalInput, type WriteContext } from './writeCore';

/**
 * Every booking change the phone makes. Each one writes the local row and its
 * outbox entry in ONE transaction, so a kill between them is impossible
 * (offline-first: save locally, then queue). Nothing here touches the network;
 * src/sync/sender.ts drains the outbox.
 */

export const BOOKING_ENTITY = 'booking';

export interface NewBookingInput {
  guestName: string;
  mobile: string;
  address: string;
  persons: string;
  adults?: number;
  children?: number;
  otherPersons?: string;
  age?: string;
  occupation?: string;
  identityProofType?: string;
  carNo?: string;
  carModel?: string;
  coming?: string;
  going?: string;
  /** Local "YYYY-MM-DDTHH:mm". */
  checkIn: string;
  days: number;
  roomNos: string[];
  isReservation: boolean;
  advance: number;
  advancePayMode: AdvancePayment['payMode'];
  advanceNote?: string;
  payMode: string;
  discount: number;
  discountReason?: string;
  discountNote?: string;
  showDiscountOnInvoice?: boolean;
  extras: ExtraCharge[];
  /** Season picked at the desk; the active one when not given. */
  rateModeId?: string;
  /** roomNo -> hand-typed per-night rate. */
  rateOverrides?: Record<string, number>;
  /** Booking requests: hold the room until this time (ISO) and link the request. */
  holdUntil?: string;
  requestId?: string;
  customerGstin?: string;
}

const ctx = writeContext;

/**
 * The per-night rates to lock into a new booking (the desktop's
 * buildRateSnapshot). With the season in use and a stay given, weekend and
 * rate-period nights are priced too (the desktop's Registration does the
 * same). Hand-typed rates drop them: the desk's price is the price.
 */
export function snapshotForNewBooking(
  roomNos: string[],
  modeId?: string,
  overrides: Record<string, number> = {},
  stay?: { checkIn: string; days: number },
): BookingRateSnapshot {
  const { rooms, rateModes, activeRateModeId, roomModeRates, rateRules } = useData.getState();
  const state = { rooms, rateModes: rateModes ?? undefined, activeRateModeId, roomModeRates };
  // Without the rate_modes table the phone can only know the Normal rate
  // (rooms.rent), so it locks that and says so (PRD / contract 3).
  const picked = modeId && rateModes ? rateModes.find((m) => m.id === modeId) : undefined;
  const mode = picked ?? (rateModes ? getActiveRateMode(state) : { id: NORMAL_RATE_MODE_ID, name: 'Normal' });
  let base = buildRateSnapshot(roomNos, mode, state);
  if (stay && rateModes && mode.id === getActiveRateMode(state).id) {
    const nights = buildNightRates(roomNos, stay.checkIn, stay.days, base.rates, base.modeId, rateRules, state);
    if (Object.keys(nights).length) base = { ...base, nights };
  }
  return snapshotWithOverrides(base, overrides);
}

const commit = (c: WriteContext, row: BookingRow, op: 'insert' | 'update' | 'delete', extra?: Record<string, unknown>) =>
  commitRow(c, { table: 'bookings', entity: BOOKING_ENTITY, row, op, extra });

/** New reservation or check-in. Returns the saved booking. */
export async function createBooking(input: NewBookingInput, now: Date = new Date()): Promise<MobileBooking> {
  // No check-in into a room whose last guest is still in (14 Dec 2026). A reservation is fine.
  if (!input.isReservation) {
    const hit = guestStillIn(input.roomNos, useData.getState().bookings, undefined, now);
    if (hit) throw new Error(stillInMessage(hit));
  }
  const c = await ctx();
  const id = crypto.randomUUID();
  const bill = await nextBillNumber(c.db);
  const advancePayments: AdvancePayment[] = [];
  if (input.advance > 0) {
    advancePayments.push({
      receiptId: advanceReceiptId(bill, 1),
      date: now.toISOString(),
      amount: input.advance,
      payMode: input.advancePayMode,
      note: input.advanceNote || undefined,
    });
  }

  const booking: MobileBooking = {
    id,
    billNo: bill.billNo,
    billDate: bill.billDate,
    billPrefix: bill.billPrefix,
    guestName: input.guestName.trim(),
    mobile: input.mobile.trim(),
    address: input.address,
    persons: input.persons,
    ...(input.adults != null ? { adults: input.adults, children: input.children ?? 0 } : {}),
    otherPersons: input.otherPersons,
    age: input.age ?? '',
    occupation: input.occupation,
    identityProofType: input.identityProofType,
    carNo: input.carNo,
    carModel: input.carModel,
    coming: input.coming ?? '',
    going: input.going ?? '',
    checkIn: input.checkIn,
    days: input.days,
    roomNos: input.roomNos,
    advance: input.advance,
    advancePayments,
    payMode: input.payMode,
    extras: input.extras,
    discount: input.discount,
    discountReason: input.discountReason,
    discountNote: input.discountNote,
    showDiscountOnInvoice: input.showDiscountOnInvoice ?? true,
    customerGstin: input.customerGstin?.trim().toUpperCase() || undefined,
    isReservation: input.isReservation,
    holdUntil: input.holdUntil,
    requestId: input.requestId,
    updated_at: now.toISOString(),
    version: 1,
    source: 'mobile',
  };

  const snapshot = snapshotForNewBooking(input.roomNos, input.rateModeId, input.rateOverrides, { checkIn: input.checkIn, days: input.days });
  const row = bookingToRow(booking, { deviceId: c.deviceId, snapshot });
  await commit(c, row, 'insert');
  return booking;
}

/** The cached cloud row of a booking, which carries the version last pulled. */
const currentRow = (c: WriteContext, id: string) => cachedRow<BookingRow>(c, 'bookings', id);

type RowPatch = (row: BookingRow) => BookingRow;

async function patch(id: string, fn: RowPatch, now: Date): Promise<void> {
  const c = await ctx();
  const row = await currentRow(c, id);
  if (!row) throw new Error('That booking is no longer on this phone.');
  const next: BookingRow = {
    ...fn(row),
    updated_at: now.toISOString(),
    device: c.deviceId,
    source: 'mobile',
    // version stays as pulled: the phone never bumps it (CLAUDE.md).
    version: row.version ?? 1,
  };
  await commit(c, next, 'update');
}

/**
 * Checkout (contract 2.4): the booking row becomes COMPLETED with the bill's
 * check-in/out, nights, totals and GST fields, as the desktop's
 * printFinalBill + pushHistoryToCloud do. Compute the columns with
 * src/billing/bill.ts checkoutColumns(). Only a checked-in booking can be
 * checked out. Its rooms are then set to cleaning, as the desktop's
 * checkout does (src/data/roomStatusWrites.ts).
 */
export async function checkoutBooking(
  id: string,
  columns: ReturnType<typeof checkoutColumns>,
  now: Date = new Date(),
  /** When the advance is more than the bill: money handed back at checkout. */
  refund?: { amount: number; payMode: AdvancePayment['payMode'] },
): Promise<void> {
  let roomNos: string[] = [];
  await patch(
    id,
    (row) => {
      if (row.status !== 'CHECKED_IN') throw new Error(row.status === 'COMPLETED' ? 'This booking is already checked out.' : 'Only a checked-in booking can be checked out.');
      roomNos = (row.room_nos ?? []).map(String);
      if (!refund || !(refund.amount > 0)) return { ...row, ...columns };
      // Saved as a negative advance dated at checkout, in the same row write as
      // the checkout. The desktop's revenue sums every advance by its day and
      // mode, so the refund comes off that day's cash/online and the advances
      // then equal the bill (balance 0).
      const list = (row.advance_payments ?? []) as AdvancePayment[];
      const entry: AdvancePayment = {
        receiptId: advanceReceiptId({ billNo: row.bill_no ?? 0, billDate: row.bill_date ?? '', billPrefix: row.bill_prefix ?? undefined }, list.length + 1),
        date: now.toISOString(),
        amount: -refund.amount,
        payMode: refund.payMode,
        note: 'Refund to guest',
      };
      return { ...row, ...columns, advance_payments: [...list, entry], advance_total: (Number(row.advance_total) || 0) - refund.amount };
    },
    now,
  );
  await setRoomsCleaning(roomNos, now);
}

/** Reservation -> check-in, as the desktop's convertReservationToCheckIn does. */
export async function convertToCheckIn(id: string, now: Date = new Date()): Promise<void> {
  const b = useData.getState().bookings.find((x) => x.id === id);
  if (b) {
    const hit = guestStillIn(b.roomNos, useData.getState().bookings, id, now);
    if (hit) throw new Error(stillInMessage(hit));
  }
  await patch(id, (row) => ({ ...row, status: 'CHECKED_IN', check_in: toLocalInput(now) }), now);
}

/** Adds an advance payment, as the desktop's addAdvancePayment does. */
export async function addAdvance(
  id: string,
  payment: { amount: number; payMode: AdvancePayment['payMode']; note?: string },
  now: Date = new Date(),
): Promise<AdvancePayment> {
  let added: AdvancePayment | null = null;
  await patch(
    id,
    (row) => {
      const list = (row.advance_payments ?? []) as AdvancePayment[];
      const entry: AdvancePayment = {
        receiptId: advanceReceiptId({ billNo: row.bill_no ?? 0, billDate: row.bill_date ?? '', billPrefix: row.bill_prefix ?? undefined }, list.length + 1),
        date: now.toISOString(),
        amount: payment.amount,
        payMode: payment.payMode,
        note: payment.note || undefined,
      };
      added = entry;
      return { ...row, advance_payments: [...list, entry], advance_total: (Number(row.advance_total) || 0) + payment.amount };
    },
    now,
  );
  if (!added) throw new Error('The advance was not added.');
  return added;
}

/** Edits the guest's contact details and notes. */
export async function editGuestDetails(
  id: string,
  fields: { guestName?: string; mobile?: string; address?: string; otherPersons?: string; discountNote?: string },
  now: Date = new Date(),
): Promise<void> {
  await patch(
    id,
    (row) => ({
      ...row,
      guest_name: fields.guestName?.trim() ?? row.guest_name,
      mobile: fields.mobile?.trim() ?? row.mobile,
      address: fields.address ?? row.address,
      other_persons: fields.otherPersons ?? row.other_persons,
      discount_note: fields.discountNote ?? row.discount_note,
    }),
    now,
  );
}

/**
 * Fills a booking with the details a guest sent through the form link and,
 * when asked, checks a reservation in at the same time. Money, rooms and
 * dates are never touched (src/data/guestForm.ts applyFormToRow).
 */
export async function applyGuestForm(
  id: string,
  formId: string,
  data: GuestFormData,
  checkIn: boolean,
  now: Date = new Date(),
): Promise<void> {
  if (checkIn) {
    const b = useData.getState().bookings.find((x) => x.id === id);
    const hit = b ? guestStillIn(b.roomNos, useData.getState().bookings, id, now) : null;
    if (hit) throw new Error(stillInMessage(hit));
  }
  await patch(
    id,
    (row) => {
      const next = applyFormToRow(row, data, formId);
      return checkIn && row.status === 'RESERVED' ? { ...next, status: 'CHECKED_IN', check_in: toLocalInput(now) } : next;
    },
    now,
  );
}

/** A requested booking's advance came in: give it its booking number and end the hold. */
export async function confirmHeldBooking(id: string, bookingNo: string, now: Date = new Date()): Promise<void> {
  await patch(id, (row) => ({ ...row, booking_no: bookingNo, hold_until: null }), now);
}

/** Moves a checked-out bill to the 30-day Deleted bin, on every device. */
export async function deleteBill(id: string, now: Date = new Date()): Promise<void> {
  await patch(
    id,
    (row) => {
      if (row.status !== 'COMPLETED') throw new Error('Only a checked-out bill can be deleted here.');
      return { ...row, status: 'DELETED', deleted_at: now.toISOString() };
    },
    now,
  );
}

/** Brings a bill back from the Deleted bin into History. */
export async function restoreDeletedBill(id: string, now: Date = new Date()): Promise<void> {
  await patch(
    id,
    (row) => {
      if (row.status !== 'DELETED') throw new Error('That bill is not in the Deleted bin.');
      return { ...row, status: 'COMPLETED', deleted_at: null };
    },
    now,
  );
}

export interface BookingEdit {
  guestName: string;
  mobile: string;
  address: string;
  persons: string;
  adults?: number;
  children?: number;
  otherPersons: string;
  age: string;
  occupation: string;
  identityProofType: string;
  carNo: string;
  carModel: string;
  coming: string;
  going: string;
  customerGstin: string;
  /** Local "YYYY-MM-DDTHH:mm". */
  checkIn: string;
  days: number;
  roomNos: string[];
  rateModeId?: string;
  /** roomNo -> per-night rate typed at the desk. */
  rateOverrides?: Record<string, number>;
  /** The booking's advances as edited; an amount of 0 removes one. */
  advancePayments: AdvancePayment[];
  payMode: string;
  extras: ExtraCharge[];
  discount: number;
  discountReason: string;
  discountNote: string;
  showDiscountOnInvoice: boolean;
  /** Checked-out bills only: local "YYYY-MM-DDTHH:mm" of the checkout. */
  checkoutAt?: string;
}

/**
 * Edits every field of a booking, in any state (the owner's rule, 5 Dec 2026):
 * a reservation, a checked-in guest or a checked-out bill. A changed room or
 * date is re-checked against the other bookings. For a checked-out bill the
 * totals and GST are recomputed exactly as at checkout.
 */
export async function updateBooking(id: string, edit: BookingEdit, now: Date = new Date()): Promise<void> {
  const { bookings, rooms, invoiceSettings, bookingRateSnapshots } = useData.getState();
  if (!edit.guestName.trim()) throw new Error('Please enter the guest name.');
  if (edit.roomNos.length === 0) throw new Error('Select at least one room.');
  if (!(edit.days >= 1)) throw new Error('A stay is at least one night.');
  const snapshot = snapshotForNewBooking(edit.roomNos, edit.rateModeId, edit.rateOverrides, { checkIn: edit.checkIn, days: edit.days });
  const advances = edit.advancePayments.filter((p) => p.amount !== 0);
  await patch(
    id,
    (row) => {
      const completed = row.status === 'COMPLETED';
      if (!completed) {
        const others = bookings.filter((b) => b.id !== id);
        for (const roomNo of edit.roomNos) {
          const clash = findFirstConflictDate(roomNo, edit.checkIn, edit.days, others);
          if (clash) throw new Error(`Room ${roomNo} is booked by someone else on ${clash}.`);
        }
      }
      let next: BookingRow = {
        ...row,
        guest_name: edit.guestName.trim(),
        mobile: edit.mobile.trim(),
        address: edit.address,
        persons: edit.persons,
        ...(edit.adults != null ? { adults: edit.adults, children: edit.children ?? 0 } : {}),
        other_persons: edit.otherPersons,
        age: edit.age,
        occupation: edit.occupation,
        identity_proof_type: edit.identityProofType,
        car_no: edit.carNo,
        car_model: edit.carModel,
        coming_from: edit.coming,
        going_to: edit.going,
        customer_gstin: edit.customerGstin.trim().toUpperCase() || null,
        check_in: edit.checkIn,
        days: edit.days,
        room_nos: edit.roomNos,
        room_rates: snapshot.rates,
        room_night_rates: snapshot.nights && Object.keys(snapshot.nights).length ? snapshot.nights : null,
        rate_mode: snapshot.modeId,
        rate_mode_name: snapshot.modeName,
        advance_payments: advances,
        advance_total: advances.reduce((s, p) => s + p.amount, 0),
        pay_mode: edit.payMode,
        extras: edit.extras,
        discount: edit.discount,
        discount_reason: edit.discountReason,
        discount_note: edit.discountNote,
        show_discount_on_invoice: edit.showDiscountOnInvoice,
      };
      if (completed) {
        const record = historyFromRow(next);
        const opts = {
          ...defaultBillOptions(record, invoiceSettings, toLocalInput(now)),
          checkInTime: edit.checkIn,
          checkOutTime: edit.checkoutAt || toLocalInput(new Date(row.check_out ?? now.toISOString())),
          days: edit.days,
          showDiscountOnInvoice: edit.showDiscountOnInvoice,
          discountReason: edit.discountReason,
        };
        const t = computeBill(record, opts, { rooms, invoiceSettings, bookingRateSnapshots: { ...bookingRateSnapshots, [id]: snapshot } });
        next = { ...next, ...checkoutColumns(opts, t, now) };
      }
      return next;
    },
    now,
  );
}

/** Changes the rooms and/or dates of a booking. The sender re-checks the overlap. */
export async function changeStay(
  id: string,
  stay: { roomNos?: string[]; checkIn?: string; days?: number },
  now: Date = new Date(),
): Promise<void> {
  await patch(
    id,
    (row) => ({
      ...row,
      room_nos: stay.roomNos ?? row.room_nos,
      check_in: stay.checkIn ?? row.check_in,
      days: stay.days ?? row.days,
    }),
    now,
  );
}

/**
 * The user cancels a booking. This is the ONLY delete that syncs
 * (PRD: SYNC AND OFFLINE > Deletes). A reason is required.
 */
export async function cancelBooking(id: string, reason: string, now: Date = new Date()): Promise<void> {
  const trimmed = reason.trim();
  if (!trimmed) throw new Error('A cancellation needs a reason.');
  // Kept, not deleted: it moves to History > Cancelled and can be restored.
  await patch(
    id,
    (row) => {
      if (row.status === 'COMPLETED') throw new Error('A checked-out bill cannot be cancelled.');
      return { ...row, status: 'CANCELLED', cancelled_at: now.toISOString(), cancel_reason: trimmed };
    },
    now,
  );
}

/**
 * Brings a cancelled booking back as a reservation (check it in from there).
 * Refused if its room is taken for those nights in the meantime.
 */
export async function restoreBooking(id: string, now: Date = new Date()): Promise<void> {
  const { bookings } = useData.getState();
  await patch(
    id,
    (row) => {
      if (row.status !== 'CANCELLED') throw new Error('Only a cancelled booking can be restored.');
      const checkIn = row.check_in ?? '';
      const days = Number(row.days) || 1;
      for (const roomNo of (row.room_nos ?? []).map(String)) {
        const clash = findFirstConflictDate(roomNo, checkIn, days, bookings.filter((b) => b.id !== id));
        if (clash) throw new Error(`Room ${roomNo} is booked by someone else on ${clash}. Free it first, then restore.`);
      }
      return { ...row, status: 'RESERVED', cancelled_at: null, cancel_reason: null };
    },
    now,
  );
}

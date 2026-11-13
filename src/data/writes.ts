import type { AdvancePayment, BookingRateSnapshot, ExtraCharge } from '@/types';
import { buildRateSnapshot, getActiveRateMode, NORMAL_RATE_MODE_ID } from '@/utils/rateModeUtils';
import { getLocalDb } from '@/db';
import { enqueue } from '@/db/outbox';
import type { SqlDb } from '@/db/types';
import { upsertRows } from './cache';
import { advanceReceiptId, nextBillNumber } from './billNumber';
import type { BookingRow } from './cloudRows';
import { bookingToRow, type MobileBooking } from './mappers';
import { useData } from './store';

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
  customerGstin?: string;
}

export interface WriteContext {
  db: SqlDb;
  deviceId: string;
  userId?: string;
}

/** Where writes land. Swapped in tests so they never open the device database. */
let contextProvider: () => Promise<WriteContext> = async () => {
  const { db, deviceId } = await getLocalDb();
  return { db, deviceId };
};

export function setWriteContext(fn: () => Promise<WriteContext>) {
  contextProvider = fn;
}

const ctx = (): Promise<WriteContext> => contextProvider();

/** The per-night rates to lock into a new booking (the desktop's buildRateSnapshot). */
export function snapshotForNewBooking(roomNos: string[]): BookingRateSnapshot {
  const { rooms, rateModes, activeRateModeId, roomModeRates } = useData.getState();
  const state = { rooms, rateModes: rateModes ?? undefined, activeRateModeId, roomModeRates };
  // Without the rate_modes table the phone can only know the Normal rate
  // (rooms.rent), so it locks that and says so (PRD / contract 3).
  const mode = rateModes ? getActiveRateMode(state) : { id: NORMAL_RATE_MODE_ID, name: 'Normal' };
  return buildRateSnapshot(roomNos, mode, state);
}

/**
 * Writes the row and its outbox item together, then republishes the store.
 * `publish` is injected by the engine so this module stays free of sync code.
 */
let publish: () => void = () => undefined;
export function setPublisher(fn: () => void) {
  publish = fn;
}

async function commit(c: WriteContext, row: BookingRow, op: 'insert' | 'update' | 'delete', extra?: Record<string, unknown>) {
  await c.db.transaction(async () => {
    if (op === 'delete') {
      await c.db.run('DELETE FROM cloud_cache WHERE tbl = ? AND id = ?', ['bookings', row.id]);
    } else {
      await upsertRows(c.db, 'bookings', [row], Date.now());
    }
    await enqueue(c.db, {
      entity: BOOKING_ENTITY,
      entityId: row.id,
      op,
      // The row is the payload: an upsert of it is idempotent by id.
      payload: { row, baseVersion: row.version ?? 1, ...extra },
    });
  });
  publish();
}

/** New reservation or check-in. Returns the saved booking. */
export async function createBooking(input: NewBookingInput, now: Date = new Date()): Promise<MobileBooking> {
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
    updated_at: now.toISOString(),
    version: 1,
    source: 'mobile',
    createdBy: c.userId,
  };

  const snapshot = snapshotForNewBooking(input.roomNos);
  const row = bookingToRow(booking, { deviceId: c.deviceId, snapshot, createdBy: c.userId });
  await commit(c, row, 'insert');
  return booking;
}

/** The cached cloud row of a booking, which carries the version last pulled. */
async function currentRow(c: WriteContext, id: string): Promise<BookingRow | null> {
  const rows = await c.db.query<{ row: string }>(`SELECT row FROM cloud_cache WHERE tbl = 'bookings' AND id = ?`, [id]);
  return rows[0] ? (JSON.parse(rows[0].row) as BookingRow) : null;
}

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

/** Reservation -> check-in, as the desktop's convertReservationToCheckIn does. */
export async function convertToCheckIn(id: string, now: Date = new Date()): Promise<void> {
  await patch(id, (row) => ({ ...row, status: 'CHECKED_IN', check_in: toLocalInput(now) }), now);
}

/** Adds an advance payment, as the desktop's addAdvancePayment does. */
export async function addAdvance(
  id: string,
  payment: { amount: number; payMode: AdvancePayment['payMode']; note?: string },
  now: Date = new Date(),
): Promise<void> {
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
      return { ...row, advance_payments: [...list, entry], advance_total: (Number(row.advance_total) || 0) + payment.amount };
    },
    now,
  );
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
  const c = await ctx();
  const row = await currentRow(c, id);
  if (!row) throw new Error('That booking is no longer on this phone.');
  await commit(
    c,
    { ...row, cancelled_at: now.toISOString(), cancel_reason: trimmed, device: c.deviceId, source: 'mobile' },
    'delete',
    { reason: trimmed },
  );
}

/** Local "YYYY-MM-DDTHH:mm" of an instant, the format the desktop stores check-ins in. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

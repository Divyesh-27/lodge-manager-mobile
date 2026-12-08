import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqlJsDb } from '@/db/sqljs';
import { migrate } from '@/db/schema';
import { counts, listByStatus } from '@/db/outbox';
import type { SqlDb } from '@/db/types';
import type { BookingRow } from '@/data/cloudRows';
import { loadTable, replaceTable } from '@/data/cache';
import { useData } from '@/data/store';
import { createBooking, setWriteContext, type NewBookingInput } from '@/data/writes';
import type { Room } from '@/types';
import { sendOutbox } from './sender';
import type { WriteOutcome } from './cloud';
import { FakeCloud } from './testFakeCloud';

/**
 * The Phase 2 acceptance test: two phones, one cloud, no double-booking.
 * Each device has its own local database and outbox; they share one fake
 * Supabase. Everything below the network boundary is the real code.
 */

let SQL: SqlJsStatic;

const rooms: Room[] = [
  { roomNo: '101', category: 'AC', bedType: 'Double Bed', rent: 1600 },
  { roomNo: '102', category: 'AC', bedType: 'Double Bed', rent: 1600 },
];

// ---------- devices ----------

interface Device {
  id: string;
  db: SqlDb;
}

async function makeDevice(id: string): Promise<Device> {
  const db = createSqlJsDb(new SQL.Database());
  await migrate(db);
  return { id, db };
}

/** Points the write path at this device and loads its cached bookings into the store. */
async function use(device: Device) {
  setWriteContext(async () => ({ db: device.db, deviceId: device.id }));
  const bookings = await loadTable<BookingRow>(device.db, 'bookings');
  useData.setState({ rooms, bookings: [], rateModes: null, roomModeRates: {}, deviceId: device.id });
  return bookings;
}

const booking = (p: Partial<NewBookingInput> = {}): NewBookingInput => ({
  guestName: 'Asha Patil',
  mobile: '9876543210',
  address: 'Nanded',
  persons: '2',
  checkIn: '2026-11-20T12:00',
  days: 3,
  roomNos: ['101'],
  isReservation: true,
  advance: 0,
  advancePayMode: 'Cash',
  payMode: 'Cash',
  discount: 0,
  extras: [],
  ...p,
});

let cloud: FakeCloud;
let a: Device;
let b: Device;

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(async () => {
  // Bills are dated the day they are issued, so the clock is pinned.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 10, 14, 10, 0));
  cloud = new FakeCloud();
  a = await makeDevice('device-a');
  b = await makeDevice('device-b');
});
afterEach(() => vi.useRealTimers());

describe('two devices cannot double-book a room', () => {
  it('the second phone to sync is refused and nothing is overwritten', async () => {
    // Both phones are offline and both book room 101 over the same nights.
    await use(a);
    const bookingA = await createBooking(booking({ guestName: 'Asha Patil' }));
    await use(b);
    const bookingB = await createBooking(booking({ guestName: 'Ravi Kumar', checkIn: '2026-11-22T12:00', days: 2 }));

    // Phone A comes online first.
    const reportA = await sendOutbox(a.db, a.id, cloud.deps());
    expect(reportA).toMatchObject({ sent: 1, conflicts: 0, failed: 0 });
    expect(cloud.bookings.size).toBe(1);

    // Phone B comes online second. It refreshes, sees A's booking, and stops.
    const reportB = await sendOutbox(b.db, b.id, cloud.deps());
    expect(reportB).toMatchObject({ sent: 0, conflicts: 1, failed: 0 });

    // The cloud still holds only A's booking: nothing merged, nothing replaced.
    expect(cloud.bookings.size).toBe(1);
    expect(cloud.bookings.get(bookingA.id)?.guest_name).toBe('Asha Patil');
    expect(cloud.bookings.has(bookingB.id)).toBe(false);

    // B's write is waiting for the user, with the room and day named.
    const attention = await listByStatus(b.db, 'needs_attention');
    expect(attention).toHaveLength(1);
    expect(attention[0].conflict).toMatchObject({ kind: 'room_taken', roomNo: '101', day: '2026-11-22', otherGuest: 'Asha Patil' });
    expect((await counts(b.db)).pending).toBe(0);
  });

  it('a different room on the same days goes through on both phones', async () => {
    await use(a);
    await createBooking(booking({ roomNos: ['101'] }));
    await use(b);
    await createBooking(booking({ guestName: 'Ravi Kumar', roomNos: ['102'] }));

    expect(await sendOutbox(a.db, a.id, cloud.deps())).toMatchObject({ sent: 1, conflicts: 0 });
    expect(await sendOutbox(b.db, b.id, cloud.deps())).toMatchObject({ sent: 1, conflicts: 0 });
    expect(cloud.bookings.size).toBe(2);
  });

  it('a desktop booking made while the phone was offline wins', async () => {
    await use(a);
    await createBooking(booking());
    // The desktop books the same room meanwhile.
    cloud.bookings.set('desktop-1', {
      ...([...cloud.bookings.values()][0] ?? {}),
      id: 'desktop-1',
      status: 'CHECKED_IN',
      guest_name: 'Desktop Guest',
      room_nos: ['101'],
      check_in: '2026-11-21T12:00',
      days: 1,
      source: 'desktop',
      version: 2,
    } as BookingRow);

    expect(await sendOutbox(a.db, a.id, cloud.deps())).toMatchObject({ sent: 0, conflicts: 1 });
    expect(cloud.bookings.size).toBe(1);
    const [item] = await listByStatus(a.db, 'needs_attention');
    expect(item.conflict).toMatchObject({ kind: 'room_taken', otherGuest: 'Desktop Guest' });
  });

  it('two bookings queued on one phone are checked against each other', async () => {
    await use(a);
    await createBooking(booking({ guestName: 'First' }));
    await createBooking(booking({ guestName: 'Second', checkIn: '2026-11-21T12:00', days: 1 }));

    const report = await sendOutbox(a.db, a.id, cloud.deps());
    expect(report).toMatchObject({ sent: 1, conflicts: 1 });
    expect(cloud.bookings.size).toBe(1);
    expect([...cloud.bookings.values()][0].guest_name).toBe('First');
  });

  it('refreshes before sending, every time', async () => {
    await use(a);
    await createBooking(booking());
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.fetches).toBe(1);
  });

  it('sends nothing when the refresh fails, and keeps the item queued', async () => {
    await use(a);
    await createBooking(booking());
    const deps = cloud.deps();
    const report = await sendOutbox(a.db, a.id, { ...deps, fetchBookings: async () => ({ ok: false, missing: false, error: 'offline' }) });
    expect(report.skipped).toBe('offline');
    expect(cloud.bookings.size).toBe(0);
    expect((await counts(a.db)).pending).toBe(1);
  });
});

describe('outbox behaviour while sending', () => {
  it('a network failure is retried later, not turned into a conflict', async () => {
    await use(a);
    await createBooking(booking());
    cloud.failNext = { ok: false, retry: true, error: 'fetch failed' };

    expect(await sendOutbox(a.db, a.id, cloud.deps())).toMatchObject({ sent: 0, failed: 1, conflicts: 0 });
    const [queued] = await listByStatus(a.db, 'pending');
    expect(queued).toMatchObject({ status: 'pending', attempts: 1, lastError: 'fetch failed' });

    // When the network comes back the same write goes out unchanged.
    expect(await sendOutbox(a.db, a.id, { ...cloud.deps(), now: () => Date.now() + 60_000 })).toMatchObject({ sent: 1 });
    expect(cloud.bookings.size).toBe(1);
  });

  it('a write the server refuses goes to Needs attention instead of looping', async () => {
    await use(a);
    await createBooking(booking());
    cloud.failNext = { ok: false, retry: false, error: '42501: new row violates row-level security policy' };

    expect(await sendOutbox(a.db, a.id, cloud.deps())).toMatchObject({ conflicts: 1, sent: 0 });
    const [item] = await listByStatus(a.db, 'needs_attention');
    expect(item.conflict).toMatchObject({ kind: 'rejected' });
    expect(String((item.conflict as { message: string }).message)).toContain('42501');
  });

  it('sending the same booking twice cannot create two rows', async () => {
    await use(a);
    const saved = await createBooking(booking());
    await sendOutbox(a.db, a.id, cloud.deps());
    // The cloud already has it; a resend (app killed before the ack) is a no-op.
    await replaceTable(a.db, 'bookings', [...cloud.bookings.values()], Date.now());
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.bookings.size).toBe(1);
    expect(cloud.bookings.has(saved.id)).toBe(true);
  });

  it('a cancel keeps the booking as CANCELLED, and a restore brings it back', async () => {
    await use(a);
    const saved = await createBooking(booking());
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.bookings.size).toBe(1);

    const { cancelBooking, restoreBooking } = await import('@/data/writes');
    await cancelBooking(saved.id, 'Guest cancelled by phone');
    expect(await sendOutbox(a.db, a.id, cloud.deps())).toMatchObject({ sent: 1 });
    expect(cloud.bookings.get(saved.id)).toMatchObject({ status: 'CANCELLED', cancel_reason: 'Guest cancelled by phone' });

    await restoreBooking(saved.id);
    expect(await sendOutbox(a.db, a.id, cloud.deps())).toMatchObject({ sent: 1 });
    expect(cloud.bookings.get(saved.id)).toMatchObject({ status: 'RESERVED', cancelled_at: null });
  });
});

describe('the local write itself', () => {
  it('saves the booking and its outbox entry together, with the M bill number and locked rates', async () => {
    await use(a);
    const saved = await createBooking(booking({ roomNos: ['101', '102'], advance: 500, advancePayMode: 'UPI' }));

    expect(saved).toMatchObject({ billNo: 1, billPrefix: 'M', source: 'mobile', version: 1 });
    expect(saved.advancePayments[0]).toMatchObject({ receiptId: 'ADV-2026-11-14-M-1-1', amount: 500, payMode: 'UPI' });

    const [row] = await loadTable<BookingRow>(a.db, 'bookings');
    expect(row).toMatchObject({
      id: saved.id,
      status: 'RESERVED',
      bill_prefix: 'M',
      room_nos: ['101', '102'],
      room_rates: { '101': 1600, '102': 1600 },
      rate_mode: 'normal',
      device: 'device-a',
      source: 'mobile',
      version: 1,
    });
    // The slim payload: no base64 image, no signature, no invoice HTML.
    expect(row).not.toHaveProperty('identity_proof');
    expect(row).not.toHaveProperty('digital_signature');
    expect(row).not.toHaveProperty('digital_signature_url');

    const [queued] = await listByStatus(a.db, 'pending');
    expect(queued).toMatchObject({ entity: 'booking', entityId: saved.id, op: 'insert' });
  });

  it('checkout turns a checked-in booking into COMPLETED with the bill columns, and sets its rooms to cleaning', async () => {
    await use(a);
    const saved = await createBooking(booking({ isReservation: false, checkIn: '2026-11-14T09:00', days: 2 }));
    const { checkoutBooking } = await import('@/data/writes');
    const cols = {
      status: 'COMPLETED' as const,
      check_in: '2026-11-14T03:30:00.000Z',
      check_out: '2026-11-16T04:30:00.000Z',
      days: 2,
      final_amount: 3360,
      total_paid: 3360,
      enable_gst_invoice: true,
      show_discount_on_invoice: true,
      discount_reason: 'Normal Discount',
      gst_rate: 5,
      cgst_amount: 80,
      sgst_amount: 80,
      total_gst: 160,
      grand_total_with_gst: 3360,
    };
    await checkoutBooking(saved.id, cols);

    const [row] = await loadTable<BookingRow>(a.db, 'bookings');
    expect(row).toMatchObject({ ...cols, id: saved.id, bill_prefix: 'M', source: 'mobile', device: 'device-a', version: 1 });
    const queued = await listByStatus(a.db, 'pending');
    // The booking update first, then the room status, as the desktop's checkout does.
    expect(queued.map((q) => [q.entity, q.op])).toEqual([
      ['booking', 'insert'],
      ['booking', 'update'],
      ['room_statuses', 'insert'],
    ]);
    expect(await loadTable(a.db, 'room_statuses')).toEqual([
      expect.objectContaining({ id: '101', room_no: '101', status: 'cleaning', source: 'mobile', device: 'device-a', version: null }),
    ]);

    // Twice, or a reservation, is refused.
    await expect(checkoutBooking(saved.id, cols)).rejects.toThrow(/already checked out/);
    const reservation = await createBooking(booking({ roomNos: ['102'] }));
    await expect(checkoutBooking(reservation.id, cols)).rejects.toThrow(/Only a checked-in booking/);
  });

  it('a full edit changes every field of a reservation, and a checked-out bill is recalculated', async () => {
    await use(a);
    const { updateBooking, checkoutBooking } = await import('@/data/writes');
    const saved = await createBooking(booking({ discount: 0, advance: 1500 }));
    const base = {
      guestName: 'Asha Patil',
      mobile: '9876543210',
      address: '',
      persons: '',
      otherPersons: '',
      age: '',
      occupation: '',
      identityProofType: '',
      carNo: '',
      carModel: '',
      coming: '',
      going: '',
      customerGstin: '',
      checkIn: '2026-11-20T12:00',
      days: 2,
      roomNos: ['102'],
      rateOverrides: { '102': 1800 },
      advancePayments: saved.advancePayments,
      payMode: 'Cash',
      extras: [],
      discount: 200,
      discountReason: 'Normal Discount',
      discountNote: '',
      showDiscountOnInvoice: true,
    };
    await updateBooking(saved.id, base);
    let [row] = (await loadTable<BookingRow>(a.db, 'bookings')).filter((r) => r.id === saved.id);
    expect(row).toMatchObject({ status: 'RESERVED', room_nos: ['102'], days: 2, discount: 200, show_discount_on_invoice: true, advance_total: 1500, rate_mode: 'custom' });
    expect(row.room_rates).toEqual({ '102': 1800 });

    // Check in, check out, then fix the discount on the past bill.
    const { convertToCheckIn } = await import('@/data/writes');
    await convertToCheckIn(saved.id);
    await checkoutBooking(saved.id, {
      status: 'COMPLETED', check_in: '2026-11-20T06:30:00.000Z', check_out: '2026-11-22T05:30:00.000Z', days: 2,
      final_amount: 3000, total_paid: 3000, enable_gst_invoice: false, show_discount_on_invoice: true,
      discount_reason: 'Normal Discount', gst_rate: 0, cgst_amount: 0, sgst_amount: 0, total_gst: 0, grand_total_with_gst: 3000,
    });
    useData.setState({ invoiceSettings: { ...useData.getState().invoiceSettings, gst_enabled: false } });
    await updateBooking(saved.id, { ...base, checkIn: '2026-11-20T12:00', discount: 500, checkoutAt: '2026-11-22T11:00' });
    [row] = (await loadTable<BookingRow>(a.db, 'bookings')).filter((r) => r.id === saved.id);
    // 1800 x 2 nights - 500 discount, no GST.
    expect(row).toMatchObject({ status: 'COMPLETED', discount: 500, final_amount: 3100, total_paid: 3100, days: 2 });
  });

  it('a checked-out bill can be deleted to the bin and restored', async () => {
    await use(a);
    const { deleteBill, restoreDeletedBill, convertToCheckIn, checkoutBooking } = await import('@/data/writes');
    const saved = await createBooking(booking());
    await convertToCheckIn(saved.id);
    await expect(deleteBill(saved.id)).rejects.toThrow(/checked-out/);
    await checkoutBooking(saved.id, {
      status: 'COMPLETED', check_in: '2026-11-20T06:30:00.000Z', check_out: '2026-11-21T05:30:00.000Z', days: 1,
      final_amount: 1500, total_paid: 1500, enable_gst_invoice: false, show_discount_on_invoice: true,
      discount_reason: 'Normal Discount', gst_rate: 0, cgst_amount: 0, sgst_amount: 0, total_gst: 0, grand_total_with_gst: 1500,
    });
    await deleteBill(saved.id);
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.bookings.get(saved.id)).toMatchObject({ status: 'DELETED' });
    expect(cloud.bookings.get(saved.id)?.deleted_at).toBeTruthy();
    await restoreDeletedBill(saved.id);
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.bookings.get(saved.id)).toMatchObject({ status: 'COMPLETED', deleted_at: null });
  });

  it('a cancel needs a reason', async () => {
    await use(a);
    const saved = await createBooking(booking());
    const { cancelBooking } = await import('@/data/writes');
    await expect(cancelBooking(saved.id, '   ')).rejects.toThrow(/reason/i);
  });
});

describe('room statuses: checkout sets cleaning, mark clean clears it', () => {
  it('the desktop sees cleaning after a phone checkout, and the row is cleared when the phone marks it clean', async () => {
    await use(a);
    const saved = await createBooking(booking({ isReservation: false, checkIn: '2026-11-14T09:00', days: 1 }));
    const { checkoutBooking } = await import('@/data/writes');
    await checkoutBooking(saved.id, { status: 'COMPLETED', days: 1 } as never);
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.rows('room_statuses')).toEqual([expect.objectContaining({ id: '101', status: 'cleaning' })]);

    const { markRoomsClean } = await import('@/data/roomStatusWrites');
    expect(await markRoomsClean(['101'])).toEqual(['101']);
    // Gone locally at once (offline-first), then from the cloud on send.
    expect(await loadTable(a.db, 'room_statuses')).toEqual([]);
    expect(await sendOutbox(a.db, a.id, cloud.deps())).toMatchObject({ sent: 1, conflicts: 0, failed: 0 });
    expect(cloud.rows('room_statuses')).toEqual([]);
  });

  it('mark clean leaves rooms that are not being cleaned alone', async () => {
    await use(a);
    await replaceTable(a.db, 'room_statuses', [{ id: '102', room_no: '102', status: 'maintenance' } as never], Date.now());
    const { markRoomsClean } = await import('@/data/roomStatusWrites');
    expect(await markRoomsClean(['101', '102'])).toEqual([]);
    expect((await counts(a.db)).pending).toBe(0);
  });

  it('never clears a maintenance flag the desktop set after the phone marked the room clean', async () => {
    await use(a);
    cloud.table('room_statuses').set('101', { id: '101', room_no: '101', status: 'cleaning' } as never);
    await replaceTable(a.db, 'room_statuses', cloud.rows('room_statuses'), Date.now());
    const { markRoomsClean } = await import('@/data/roomStatusWrites');
    await markRoomsClean(['101']);
    // Meanwhile the desktop puts the room under maintenance.
    cloud.table('room_statuses').set('101', { id: '101', room_no: '101', status: 'maintenance' } as never);
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.rows('room_statuses')).toEqual([expect.objectContaining({ status: 'maintenance' })]);
  });

  it('a pull before the clean is sent does not bring the cleaning flag back', async () => {
    await use(a);
    cloud.table('room_statuses').set('101', { id: '101', room_no: '101', status: 'cleaning' } as never);
    await replaceTable(a.db, 'room_statuses', cloud.rows('room_statuses'), Date.now());
    const { markRoomsClean } = await import('@/data/roomStatusWrites');
    await markRoomsClean(['101']);
    const { unresolvedEntityIds } = await import('@/db/outbox');
    await replaceTable(a.db, 'room_statuses', cloud.rows('room_statuses'), Date.now(), await unresolvedEntityIds(a.db, 'room_statuses'));
    expect(await loadTable(a.db, 'room_statuses')).toEqual([]);
  });
});

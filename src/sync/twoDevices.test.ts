import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqlJsDb } from '@/db/sqljs';
import { migrate } from '@/db/schema';
import { counts, listByStatus } from '@/db/outbox';
import type { SqlDb } from '@/db/types';
import type { BookingRow } from '@/data/cloudRows';
import { loadTable, mergeBookings } from '@/data/cache';
import { useData } from '@/data/store';
import { createBooking, setWriteContext, type NewBookingInput } from '@/data/writes';
import type { Room } from '@/types';
import { sendOutbox, type SenderDeps } from './sender';
import type { WriteOutcome } from './cloud';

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

// ---------- the fake cloud ----------

class FakeCloud {
  rows = new Map<string, BookingRow>();
  /** Set to make the next write fail. */
  failNext: WriteOutcome | null = null;
  fetches = 0;

  deps(now = () => Date.now()): SenderDeps {
    return {
      fetchBookings: async () => {
        this.fetches++;
        return { ok: true as const, rows: [...this.rows.values()] };
      },
      upsertBooking: async (row) => {
        const fail = this.failNext;
        if (fail) {
          this.failNext = null;
          return fail;
        }
        this.rows.set(row.id, { ...row });
        return { ok: true };
      },
      deleteBooking: async (id) => {
        this.rows.delete(id);
        return { ok: true };
      },
      now,
    };
  }
}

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
    expect(cloud.rows.size).toBe(1);

    // Phone B comes online second. It refreshes, sees A's booking, and stops.
    const reportB = await sendOutbox(b.db, b.id, cloud.deps());
    expect(reportB).toMatchObject({ sent: 0, conflicts: 1, failed: 0 });

    // The cloud still holds only A's booking: nothing merged, nothing replaced.
    expect(cloud.rows.size).toBe(1);
    expect(cloud.rows.get(bookingA.id)?.guest_name).toBe('Asha Patil');
    expect(cloud.rows.has(bookingB.id)).toBe(false);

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
    expect(cloud.rows.size).toBe(2);
  });

  it('a desktop booking made while the phone was offline wins', async () => {
    await use(a);
    await createBooking(booking());
    // The desktop books the same room meanwhile.
    cloud.rows.set('desktop-1', {
      ...([...cloud.rows.values()][0] ?? {}),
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
    expect(cloud.rows.size).toBe(1);
    const [item] = await listByStatus(a.db, 'needs_attention');
    expect(item.conflict).toMatchObject({ kind: 'room_taken', otherGuest: 'Desktop Guest' });
  });

  it('two bookings queued on one phone are checked against each other', async () => {
    await use(a);
    await createBooking(booking({ guestName: 'First' }));
    await createBooking(booking({ guestName: 'Second', checkIn: '2026-11-21T12:00', days: 1 }));

    const report = await sendOutbox(a.db, a.id, cloud.deps());
    expect(report).toMatchObject({ sent: 1, conflicts: 1 });
    expect(cloud.rows.size).toBe(1);
    expect([...cloud.rows.values()][0].guest_name).toBe('First');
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
    expect(cloud.rows.size).toBe(0);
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
    expect(cloud.rows.size).toBe(1);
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
    await mergeBookings(a.db, [...cloud.rows.values()], Date.now());
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.rows.size).toBe(1);
    expect(cloud.rows.has(saved.id)).toBe(true);
  });

  it('a cancel removes the booking from the cloud', async () => {
    await use(a);
    const saved = await createBooking(booking());
    await sendOutbox(a.db, a.id, cloud.deps());
    expect(cloud.rows.size).toBe(1);

    const { cancelBooking } = await import('@/data/writes');
    await cancelBooking(saved.id, 'Guest cancelled by phone');
    expect(await sendOutbox(a.db, a.id, cloud.deps())).toMatchObject({ sent: 1 });
    expect(cloud.rows.size).toBe(0);
    expect(await loadTable(a.db, 'bookings')).toEqual([]);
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

  it('a cancel needs a reason', async () => {
    await use(a);
    const saved = await createBooking(booking());
    const { cancelBooking } = await import('@/data/writes');
    await expect(cancelBooking(saved.id, '   ')).rejects.toThrow(/reason/i);
  });
});

import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSqlJsDb } from '@/db/sqljs';
import { migrate } from '@/db/schema';
import type { SqlDb } from '@/db/types';
import type { BookingRow } from './cloudRows';
import { clearCache, loadTable, longMissingBookingIds, mergeBookings, pruneHistory, removeRow, replaceTable, upsertRows } from './cache';
import { desktopRow } from './testFixtures';

let SQL: SqlJsStatic;
let db: SqlDb;
const T0 = 1_700_000_000_000;

beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  db = createSqlJsDb(new SQL.Database());
  await migrate(db);
});

describe('snapshot tables', () => {
  it('replaceTable removes rows that are no longer in the pull', async () => {
    await replaceTable(db, 'rooms', [{ id: '101' }, { id: '102' }], T0);
    await replaceTable(db, 'rooms', [{ id: '102' }], T0 + 1);
    expect((await loadTable<{ id: string }>(db, 'rooms')).map((r) => r.id)).toEqual(['102']);
  });
  it('upsertRows replaces an existing row in place', async () => {
    await upsertRows(db, 'room_statuses', [{ id: '101', status: 'cleaning' } as never], T0);
    await upsertRows(db, 'room_statuses', [{ id: '101', status: 'maintenance' } as never], T0 + 1);
    expect(await loadTable(db, 'room_statuses')).toEqual([{ id: '101', status: 'maintenance' }]);
  });
});

describe('bookings merge', () => {
  it('never removes a booking that is missing from a pull, but remembers since when', async () => {
    await mergeBookings(db, [desktopRow({ id: 'a' }), desktopRow({ id: 'b' })], T0);
    await mergeBookings(db, [desktopRow({ id: 'a' })], T0 + 10);
    expect((await loadTable<BookingRow>(db, 'bookings')).map((r) => r.id).sort()).toEqual(['a', 'b']);
    expect(await longMissingBookingIds(db, T0 + 11)).toEqual(['b']);
    expect(await longMissingBookingIds(db, T0 + 10)).toEqual([]);
  });
  it('a row that comes back clears its missing mark', async () => {
    await mergeBookings(db, [desktopRow({ id: 'a' })], T0);
    await mergeBookings(db, [], T0 + 10);
    await mergeBookings(db, [desktopRow({ id: 'a' })], T0 + 20);
    expect(await longMissingBookingIds(db, T0 + 100)).toEqual([]);
  });
  it('keeps the local version of a row with an unsent change, and never marks it missing', async () => {
    // A booking made offline is not in the cloud yet.
    await upsertRows(db, 'bookings', [desktopRow({ id: 'mine', guest_name: 'Local Edit', source: 'mobile' })], T0);
    await mergeBookings(db, [desktopRow({ id: 'mine', guest_name: 'Cloud Version' })], T0 + 10, new Set(['mine']));
    const [row] = await loadTable<BookingRow>(db, 'bookings');
    expect(row.guest_name).toBe('Local Edit');
    expect(await longMissingBookingIds(db, T0 + 1000)).toEqual([]);
  });

  it('a cancelled booking is not resurrected by the refresh that follows it', async () => {
    await mergeBookings(db, [desktopRow({ id: 'gone' })], T0);
    await removeRow(db, 'bookings', 'gone'); // the user cancelled it
    // The cloud still returns it until the delete is sent.
    await mergeBookings(db, [desktopRow({ id: 'gone' })], T0 + 10, new Set(['gone']));
    expect(await loadTable(db, 'bookings')).toEqual([]);
  });

  it('an explicit DELETE event removes the row', async () => {
    await mergeBookings(db, [desktopRow({ id: 'a' })], T0);
    await removeRow(db, 'bookings', 'a');
    expect(await loadTable(db, 'bookings')).toEqual([]);
  });
});

describe('retention', () => {
  it('prunes only checked-out stays older than the cutoff', async () => {
    await mergeBookings(
      db,
      [
        desktopRow({ id: 'old', status: 'COMPLETED', checkout_date: '2026-09-01T11:00:00+00:00' }),
        desktopRow({ id: 'recent', status: 'COMPLETED', checkout_date: '2026-11-10T11:00:00+00:00' }),
        desktopRow({ id: 'active', status: 'CHECKED_IN', checkout_date: null }),
        desktopRow({ id: 'res', status: 'RESERVED', checkout_date: null }),
      ],
      T0,
    );
    expect(await pruneHistory(db, '2026-10-14T00:00:00.000Z')).toBe(1);
    expect((await loadTable<BookingRow>(db, 'bookings')).map((r) => r.id).sort()).toEqual(['active', 'recent', 'res']);
  });
  it('clearCache empties everything', async () => {
    await replaceTable(db, 'rooms', [{ id: '101' }], T0);
    await mergeBookings(db, [desktopRow()], T0);
    await clearCache(db);
    expect(await loadTable(db, 'rooms')).toEqual([]);
    expect(await loadTable(db, 'bookings')).toEqual([]);
  });
});

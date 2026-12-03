import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSqlJsDb } from '@/db/sqljs';
import { migrate } from '@/db/schema';
import type { SqlDb } from '@/db/types';
import type { BookingRow } from './cloudRows';
import { clearCache, loadTable, pruneHistory, removeRow, replaceTable, upsertRows } from './cache';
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

describe('full replace on every pull', () => {
  it('a booking the cloud no longer has is removed (cancelled on the desktop while the phone was offline)', async () => {
    await replaceTable(db, 'bookings', [desktopRow({ id: 'a' }), desktopRow({ id: 'b' })], T0);
    await replaceTable(db, 'bookings', [desktopRow({ id: 'a' })], T0 + 10);
    expect((await loadTable<BookingRow>(db, 'bookings')).map((r) => r.id)).toEqual(['a']);
  });
  it('a cleaning status cleared on the desktop does not linger', async () => {
    await replaceTable(db, 'room_statuses', [{ id: '101', room_no: '101', status: 'cleaning' } as never], T0);
    await replaceTable(db, 'room_statuses', [], T0 + 10);
    expect(await loadTable(db, 'room_statuses')).toEqual([]);
  });
  it('keeps the local version of a row with an unsent change', async () => {
    // A booking made offline is not in the cloud yet.
    await upsertRows(db, 'bookings', [desktopRow({ id: 'mine', guest_name: 'Local Edit', source: 'mobile' })], T0);
    await replaceTable(db, 'bookings', [desktopRow({ id: 'other' })], T0 + 10, new Set(['mine']));
    expect((await loadTable<BookingRow>(db, 'bookings')).map((r) => [r.id, r.guest_name])).toEqual([
      ['mine', 'Local Edit'],
      ['other', 'Asha Patil'],
    ]);
    // ...and does not take the cloud's copy of it either.
    await replaceTable(db, 'bookings', [desktopRow({ id: 'mine', guest_name: 'Cloud Version' })], T0 + 20, new Set(['mine']));
    expect((await loadTable<BookingRow>(db, 'bookings'))[0].guest_name).toBe('Local Edit');
  });
  it('a cancel (or mark clean) is not undone by the refresh that follows it', async () => {
    await replaceTable(db, 'bookings', [desktopRow({ id: 'gone' })], T0);
    await removeRow(db, 'bookings', 'gone'); // the user cancelled it
    // The cloud still returns it until the delete is sent.
    await replaceTable(db, 'bookings', [desktopRow({ id: 'gone' })], T0 + 10, new Set(['gone']));
    expect(await loadTable(db, 'bookings')).toEqual([]);
  });
  it('an explicit DELETE event removes the row', async () => {
    await replaceTable(db, 'bookings', [desktopRow({ id: 'a' })], T0);
    await removeRow(db, 'bookings', 'a');
    expect(await loadTable(db, 'bookings')).toEqual([]);
  });
});

describe('retention', () => {
  it('prunes only checked-out stays older than the cutoff', async () => {
    await replaceTable(
      db,
      'bookings',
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
    await replaceTable(db, 'bookings', [desktopRow()], T0);
    await clearCache(db);
    expect(await loadTable(db, 'rooms')).toEqual([]);
    expect(await loadTable(db, 'bookings')).toEqual([]);
  });
});

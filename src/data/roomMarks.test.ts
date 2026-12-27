import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { listByStatus } from '@/db/outbox';
import { migrate } from '@/db/schema';
import { createSqlJsDb } from '@/db/sqljs';
import type { SqlDb } from '@/db/types';
import { daysFromQuery, stayCoversDay } from '@/utils/bookingDateSearch';
import { checkMark, markDayLabel, markOn, roomCardViewOf, type RoomMark } from '@/utils/roomMarks';
import { loadTable } from './cache';
import { emptyRoomMark, markRoom } from './roomMarkWrites';
import { useData } from './store';
import { setWriteContext } from './writeCore';

const m = (o: Partial<RoomMark>): RoomMark => ({ id: 'a', room_no: '101', start_date: '2026-12-30', days: 3, mark: 'Reserved', ...o });

describe('room marks', () => {
  it('covers its days across the new year, then the room is empty', () => {
    const l = [m({})];
    expect(['2026-12-29', '2026-12-30', '2027-01-01', '2027-01-02'].map((d) => !!markOn(l, '101', d))).toEqual([false, true, true, false]);
    expect(markOn(l, '102', '2026-12-30')).toBeUndefined();
    expect(markDayLabel(l[0], '2027-01-01')).toBe('Day 3 of 3');
  });
  it('days that run into another mark are refused; its own are not', () => {
    const l = [m({})];
    expect(checkMark(l, '101', '2026-12-28', 2)).toBeNull();
    expect(checkMark(l, '101', '2026-12-28', 3)).toMatch(/already marked Reserved from 30-12-2026/);
    expect(checkMark(l, '101', '2026-12-30', 5, 'a')).toBeNull();
    expect(checkMark(l, '101', '2027-02-01', 91)).toMatch(/1 to 90/);
  });
  it('an unknown setting shows both', () => expect(roomCardViewOf(undefined)).toBe('both'));
});

describe('room mark writes', () => {
  let SQL: SqlJsStatic;
  let db: SqlDb;
  beforeAll(async () => void (SQL = await initSqlJs()));
  beforeEach(async () => {
    db = createSqlJsDb(new SQL.Database());
    await migrate(db);
    setWriteContext(async () => ({ db, deviceId: 'dev' }));
    useData.setState({ roomMarks: [], roomMarksSynced: true });
  });
  it('mark and empty are queued, and no booking is written', async () => {
    await markRoom({ room_no: '101', start_date: '2026-12-30', days: 2, mark: 'Occupied' });
    const [row] = await loadTable<RoomMark>(db, 'room_marks');
    expect(row).toMatchObject({ room_no: '101', days: 2, mark: 'Occupied', source: 'mobile' });
    await emptyRoomMark(row);
    expect((await loadTable<RoomMark>(db, 'room_marks'))[0].deleted_at).toBeTruthy();
    expect((await listByStatus(db, 'pending')).every((q) => q.entity === 'room_marks')).toBe(true);
    expect(await loadTable(db, 'bookings')).toHaveLength(0);
  });
});

describe('finding bookings by date', () => {
  it('reads the ways a date is typed', () => {
    for (const q of ['29-12-2026', '29/12/26', '29.12.2026', '29 dec 2026', '29th December 2026', 'dec 29 2026', '2026-12-29']) expect(daysFromQuery(q, '2026-12-27')).toEqual(['2026-12-29']);
    expect(daysFromQuery('2-1', '2026-12-27')).toContain('2027-01-02');
  });
  it('names, rooms, mobiles and impossible dates are not dates', () => {
    for (const q of ['', '101', 'h1', '9876500000', 'ravi', '31-02-2026', '12 marble']) expect(daysFromQuery(q, '2026-12-27')).toEqual([]);
  });
  it('a stay counts on every night, not on the checkout day', () => {
    const b = { checkIn: '2026-12-28T12:00', days: 2 };
    expect(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30'].map((d) => stayCoversDay(b, d))).toEqual([false, true, true, false]);
  });
});

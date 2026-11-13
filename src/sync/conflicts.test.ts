import { describe, expect, it } from 'vitest';
import { desktopRow } from '@/data/testFixtures';
import { blockingRows, checkBooking, conflictSummary, findOverlap } from './conflicts';

const ME = 'device-a';
const row = desktopRow;
const freshMap = (...rows: ReturnType<typeof row>[]) => new Map(rows.map((r) => [r.id, r]));

// A 3-night stay in room 101 from 20-11-2026 (blocks 20, 21, 22).
const stay = (p: Parameters<typeof row>[0] = {}) =>
  row({ id: 'mine', room_nos: ['101'], check_in: '2026-11-20T12:00', days: 3, status: 'RESERVED', source: 'mobile', device: ME, version: 1, ...p });

describe('findOverlap', () => {
  it('finds the first night another booking already has the room', () => {
    const other = row({ id: 'other', room_nos: ['101'], check_in: '2026-11-22T12:00', days: 2, guest_name: 'Ravi' });
    const c = findOverlap(stay(), [other]);
    expect(c).toMatchObject({ kind: 'room_taken', roomNo: '101', day: '2026-11-22', otherGuest: 'Ravi' });
    expect(c?.message).toContain('22-11-2026');
  });
  it('back-to-back stays do not overlap', () => {
    const before = row({ id: 'b', room_nos: ['101'], check_in: '2026-11-17T12:00', days: 3 }); // 17,18,19
    const after = row({ id: 'a', room_nos: ['101'], check_in: '2026-11-23T12:00', days: 2 }); // 23,24
    expect(findOverlap(stay(), [before, after])).toBeNull();
  });
  it('checks every room of a multi-room booking', () => {
    const other = row({ id: 'other', room_nos: ['102'], check_in: '2026-11-21T12:00', days: 1 });
    expect(findOverlap(stay({ room_nos: ['101', '102'] }), [other])).toMatchObject({ roomNo: '102', day: '2026-11-21' });
  });
  it('a reservation blocks even though nobody has checked in', () => {
    const res = row({ id: 'other', room_nos: ['101'], check_in: '2026-11-21T12:00', days: 1, status: 'RESERVED' });
    expect(findOverlap(stay(), [res])?.kind).toBe('room_taken');
  });
});

describe('blockingRows', () => {
  it('ignores the booking itself, checked-out stays and cancelled rows', () => {
    const rows = [
      stay(),
      row({ id: 'done', status: 'COMPLETED' }),
      row({ id: 'cancelled', cancelled_at: '2026-11-14T10:00:00Z' }),
      row({ id: 'live', status: 'CHECKED_IN' }),
    ];
    expect(blockingRows(rows, 'mine').map((r) => r.id)).toEqual(['live']);
  });
});

describe('checkBooking', () => {
  it('sends a new booking when the rooms are free', () => {
    expect(checkBooking({ row: stay(), baseVersion: 1, op: 'insert' }, freshMap(), [], ME)).toEqual({ action: 'send' });
  });

  it('refuses a new booking whose room was taken in the cloud meanwhile', () => {
    const taken = row({ id: 'desktop-one', room_nos: ['101'], check_in: '2026-11-21T12:00', days: 1, guest_name: 'Asha' });
    const res = checkBooking({ row: stay(), baseVersion: 1, op: 'insert' }, freshMap(taken), [], ME);
    expect(res).toMatchObject({ action: 'conflict', conflict: { kind: 'room_taken', roomNo: '101' } });
  });

  it('refuses a second queued booking that clashes with one accepted earlier in the same run', () => {
    const first = stay({ id: 'first' });
    const second = stay({ id: 'second', check_in: '2026-11-22T12:00', days: 1 });
    expect(checkBooking({ row: second, baseVersion: 1, op: 'insert' }, freshMap(), [first], ME)).toMatchObject({
      action: 'conflict',
      conflict: { kind: 'room_taken', day: '2026-11-22' },
    });
  });

  it("treats our own row coming back as already applied, so a resend cannot duplicate it", () => {
    const mine = stay();
    expect(checkBooking({ row: mine, baseVersion: 1, op: 'insert' }, freshMap(mine), [], ME)).toEqual({ action: 'already_applied' });
  });

  it('an update is refused when the desktop touched the booking afterwards', () => {
    const cloudRow = stay({ version: 4, source: 'desktop' });
    const res = checkBooking({ row: stay({ version: 2 }), baseVersion: 2, op: 'update' }, freshMap(cloudRow), [], ME);
    expect(res).toMatchObject({ action: 'conflict', conflict: { kind: 'changed_on_desktop' } });
  });

  it('an update goes out when the cloud row is still the one we edited', () => {
    expect(checkBooking({ row: stay({ version: 2 }), baseVersion: 2, op: 'update' }, freshMap(stay({ version: 2 })), [], ME)).toEqual({ action: 'send' });
  });

  it('an update to a booking that is no longer in the cloud is never re-created silently', () => {
    expect(checkBooking({ row: stay(), baseVersion: 1, op: 'update' }, freshMap(), [], ME)).toMatchObject({
      action: 'conflict',
      conflict: { kind: 'not_in_cloud' },
    });
  });

  it('a cancel always goes out, with no overlap check', () => {
    const taken = row({ id: 'x', room_nos: ['101'], check_in: '2026-11-21T12:00', days: 1 });
    expect(checkBooking({ row: stay(), baseVersion: 1, op: 'delete' }, freshMap(taken), [], ME)).toEqual({ action: 'send' });
  });
});

describe('conflictSummary', () => {
  it('names the room, the day and the other guest', () => {
    expect(conflictSummary({ kind: 'room_taken', roomNo: '101', day: '2026-11-21', otherGuest: 'Asha', message: 'x' })).toBe(
      'Room 101 was already booked on 21-11-2026 by Asha.',
    );
  });
  it('falls back to the message', () => {
    expect(conflictSummary({ kind: 'rejected', message: 'The server refused this change: 42501' })).toContain('42501');
  });
});

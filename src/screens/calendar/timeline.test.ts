import { describe, expect, it } from 'vitest';
import { booking, history, rooms } from '@/shared/testFixtures';
import { roomStatusForDay } from '@/utils/roomDayStatus';
import { rangeLabel, rowSegments, windowDays } from './timeline';

const room = rooms[0];
const statuses = (days: string[], bookings: ReturnType<typeof booking>[], hist: ReturnType<typeof history>[] = [], roomStatus = {}) =>
  days.map((d) => roomStatusForDay(room, d, bookings, hist, roomStatus));

describe('windowDays', () => {
  it('lists consecutive days across a month and year end', () => {
    expect(windowDays('2026-12-29', 5)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(windowDays('2026-12-02', 30)).toHaveLength(30);
  });
});

describe('rowSegments', () => {
  const days = windowDays('2026-12-02', 7);

  it('draws one bar per stay, spanning every night in view', () => {
    const b = booking({ id: 'a', checkIn: '2026-12-03T12:00', days: 3, roomNos: [room.roomNo] });
    const segs = rowSegments(days, statuses(days, [b]));
    expect(segs.map((s) => s.kind)).toEqual(['free', 'booking', 'free', 'free', 'free']);
    const bar = segs[1];
    expect(bar).toMatchObject({ kind: 'booking', start: 1, span: 3, continuesBefore: false, continuesAfter: false });
  });

  it('marks stays cut off by the window edges', () => {
    const before = booking({ id: 'a', checkIn: '2026-11-30T12:00', days: 4, roomNos: [room.roomNo] });
    const after = booking({ id: 'b', checkIn: '2026-12-07T12:00', days: 5, roomNos: [room.roomNo] });
    const segs = rowSegments(days, statuses(days, [before, after]));
    expect(segs[0]).toMatchObject({ kind: 'booking', start: 0, span: 2, continuesBefore: true, continuesAfter: false });
    const last = segs[segs.length - 1];
    expect(last).toMatchObject({ kind: 'booking', start: 5, span: 2, continuesBefore: false, continuesAfter: true });
  });

  it('keeps back-to-back stays as separate bars', () => {
    const a = booking({ id: 'a', checkIn: '2026-12-02T12:00', days: 2, roomNos: [room.roomNo] });
    const b = booking({ id: 'b', checkIn: '2026-12-04T12:00', days: 2, roomNos: [room.roomNo] });
    const bars = rowSegments(days, statuses(days, [a, b])).filter((s) => s.kind === 'booking');
    expect(bars.map((s) => [s.start, s.span])).toEqual([
      [0, 2],
      [2, 2],
    ]);
  });

  it('turns maintenance into one block and leaves free days tappable one by one', () => {
    const segs = rowSegments(days, statuses(days, [], [], { [room.roomNo]: 'maintenance' }));
    expect(segs).toEqual([{ kind: 'blocked', start: 0, span: 7 }]);
    const free = rowSegments(days, statuses(days, []));
    expect(free).toHaveLength(7);
    expect(free.every((s) => s.kind === 'free')).toBe(true);
    expect(free[3]).toMatchObject({ kind: 'free', start: 3, date: '2026-12-05' });
  });
});

describe('rangeLabel', () => {
  const m = (n: number) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][n - 1];
  it('shortens within a month, and spells out month and year changes', () => {
    expect(rangeLabel(windowDays('2026-12-02', 7), m)).toBe('02 – 08 Dec 2026');
    expect(rangeLabel(windowDays('2026-11-28', 7), m)).toBe('28 Nov – 04 Dec 2026');
    expect(rangeLabel(windowDays('2026-12-29', 7), m)).toBe('29 Dec 2026 – 04 Jan 2027');
  });
});

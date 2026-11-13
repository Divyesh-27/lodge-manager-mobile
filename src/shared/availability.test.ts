import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAvailableRoomsForPeriod,
  getCheckoutDayStr,
  getRoomStatusOnDate,
  isDateOverlap,
  normalizeToDayStr,
} from '@/utils/availabilityUtils';
import { booking, rooms } from './testFixtures';

// "Today" is 13-11-2026, 10:00 IST (tests run with TZ=Asia/Kolkata).
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 13, 10, 0));
});
afterEach(() => vi.useRealTimers());

describe('environment', () => {
  it('runs in IST', () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-330);
  });
});

describe('getCheckoutDayStr', () => {
  it('adds the nights to the check-in day', () => {
    expect(getCheckoutDayStr('2026-11-20', 1)).toBe('2026-11-21');
    expect(getCheckoutDayStr('2026-11-20', 3)).toBe('2026-11-23');
  });
  it('rolls over months and years', () => {
    expect(getCheckoutDayStr('2026-11-29', 3)).toBe('2026-12-02');
    expect(getCheckoutDayStr('2026-12-30', 3)).toBe('2027-01-02');
    expect(getCheckoutDayStr('2028-02-28', 1)).toBe('2028-02-29'); // leap year
  });
  it('ignores the time of a local check-in', () => {
    expect(getCheckoutDayStr('2026-11-20T23:45', 2)).toBe('2026-11-22');
  });
});

describe('normalizeToDayStr (no UTC shift)', () => {
  it('maps a UTC ISO time to the IST calendar day', () => {
    // 19 Nov 20:00 UTC = 20 Nov 01:30 IST
    expect(normalizeToDayStr('2026-11-19T20:00:00.000Z')).toBe('2026-11-20');
  });
  it('keeps a local check-in day as written', () => {
    expect(normalizeToDayStr('2026-11-20T00:15')).toBe('2026-11-20');
  });
});

describe('isDateOverlap', () => {
  it('back-to-back stays do not overlap (checkout day is free)', () => {
    expect(isDateOverlap('2026-11-20', 3, '2026-11-23', 2)).toBe(false);
    expect(isDateOverlap('2026-11-23', 2, '2026-11-20', 3)).toBe(false);
  });
  it('partial overlap at either end', () => {
    expect(isDateOverlap('2026-11-18', 3, '2026-11-20', 3)).toBe(true); // 18,19,20 vs 20,21,22
    expect(isDateOverlap('2026-11-22', 2, '2026-11-20', 3)).toBe(true); // 22,23 vs 20,21,22
  });
  it('one stay inside another', () => {
    expect(isDateOverlap('2026-11-21', 1, '2026-11-20', 5)).toBe(true);
    expect(isDateOverlap('2026-11-15', 15, '2026-11-20', 2)).toBe(true);
  });
  it('same check-in day', () => {
    expect(isDateOverlap('2026-11-20', 1, '2026-11-20', 1)).toBe(true);
  });
  it('accepts a checkout date instead of nights', () => {
    expect(isDateOverlap('2026-11-20', '2026-11-23', '2026-11-22', 1)).toBe(true);
    expect(isDateOverlap('2026-11-20', '2026-11-23', '2026-11-23', 1)).toBe(false);
  });
});

describe('getRoomStatusOnDate — multi-day reservation', () => {
  // Future reservation: 20, 21, 22 Nov (3 nights), free again on 23 Nov.
  const res = booking({ roomNos: ['101'], checkIn: '2026-11-20T12:00', days: 3, isReservation: true });

  it.each([
    ['2026-11-19', 'available'],
    ['2026-11-20', 'reserved'],
    ['2026-11-21', 'reserved'],
    ['2026-11-22', 'reserved'],
    ['2026-11-23', 'available'],
  ])('%s is %s', (day, expected) => {
    expect(getRoomStatusOnDate('101', day, [res], {})).toBe(expected);
  });

  it('blocks every night even before the guest checks in', () => {
    // Today is 13 Nov; the reservation is a week away and still blocks its stay.
    expect(getRoomStatusOnDate('101', '2026-11-21', [res], {})).toBe('reserved');
  });

  it('does not touch other rooms', () => {
    expect(getRoomStatusOnDate('102', '2026-11-21', [res], {})).toBe('available');
  });

  it('a checked-in stay is occupied, not reserved', () => {
    const stay = booking({ roomNos: ['102'], checkIn: '2026-11-12T14:00', days: 3 });
    expect(getRoomStatusOnDate('102', '2026-11-13', [stay], {})).toBe('occupied');
    expect(getRoomStatusOnDate('102', '2026-11-15', [stay], {})).toBe('available');
  });

  it('a multi-room booking blocks all its rooms', () => {
    const group = booking({ roomNos: ['101', '102'], checkIn: '2026-11-25', days: 2, isReservation: true });
    expect(getRoomStatusOnDate('101', '2026-11-26', [group], {})).toBe('reserved');
    expect(getRoomStatusOnDate('102', '2026-11-26', [group], {})).toBe('reserved');
  });

  it('a booking beats manual maintenance', () => {
    expect(getRoomStatusOnDate('101', '2026-11-21', [res], { '101': 'maintenance' })).toBe('reserved');
  });
});

describe('getRoomStatusOnDate — manual status', () => {
  it('maintenance applies on any day', () => {
    expect(getRoomStatusOnDate('201', '2026-11-01', [], { '201': 'Maintenance' })).toBe('maintenance');
  });
  it('cleaning applies only to today and later', () => {
    expect(getRoomStatusOnDate('201', '2026-11-13', [], { '201': 'cleaning' })).toBe('cleaning');
    expect(getRoomStatusOnDate('201', '2026-11-14', [], { '201': 'dirty' })).toBe('cleaning');
    expect(getRoomStatusOnDate('201', '2026-11-12', [], { '201': 'cleaning' })).toBe('available');
  });
});

describe('getAvailableRoomsForPeriod', () => {
  const res = booking({ roomNos: ['101'], checkIn: '2026-11-20', days: 3, isReservation: true });
  const ids = (list: { roomNo: string }[]) => list.map((r) => r.roomNo);

  it('excludes rooms whose bookings overlap the new stay', () => {
    expect(ids(getAvailableRoomsForPeriod(rooms, [res], {}, '2026-11-21', 1))).toEqual(['102', '201', 'H1']);
    expect(ids(getAvailableRoomsForPeriod(rooms, [res], {}, '2026-11-18', 3))).toEqual(['102', '201', 'H1']);
  });
  it('allows a stay that starts on the checkout day or ends on the check-in day', () => {
    expect(ids(getAvailableRoomsForPeriod(rooms, [res], {}, '2026-11-23', 2))).toContain('101');
    expect(ids(getAvailableRoomsForPeriod(rooms, [res], {}, '2026-11-18', 2))).toContain('101');
  });
  it('excludes maintenance always and cleaning only for a same-day check-in', () => {
    const st = { '102': 'maintenance', '201': 'cleaning' };
    expect(ids(getAvailableRoomsForPeriod(rooms, [], st, '2026-11-13', 1))).toEqual(['101', 'H1']);
    expect(ids(getAvailableRoomsForPeriod(rooms, [], st, '2026-11-14', 1))).toEqual(['101', '201', 'H1']);
  });
});

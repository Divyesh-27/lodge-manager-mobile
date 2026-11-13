import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  addMonths,
  daysBetween,
  findFirstConflictDate,
  formatDayLabel,
  roomStatusForDay,
  stayOverlapMessage,
  todayStr,
} from '@/utils/roomDayStatus';
import { booking, history } from './testFixtures';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 13, 10, 0)); // 13-11-2026 10:00 IST
});
afterEach(() => vi.useRealTimers());

describe('day helpers', () => {
  it('todayStr is the local day, also just after midnight', () => {
    expect(todayStr()).toBe('2026-11-13');
    vi.setSystemTime(new Date(2026, 10, 14, 0, 30)); // 00:30 IST = 19:00 UTC previous day
    expect(todayStr()).toBe('2026-11-14');
  });
  it('addDays / daysBetween across month ends', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-11-28', '2026-12-02')).toBe(4);
  });
  it('addMonths clamps to the month length', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
  });
  it('formats DD-MM-YYYY', () => {
    expect(formatDayLabel('2026-11-05')).toBe('05-11-2026');
  });
});

describe('roomStatusForDay — multi-day reservation', () => {
  const res = booking({ roomNos: ['101'], checkIn: '2026-11-20T12:00', days: 3, isReservation: true, guestName: 'Asha' });

  it('reports day N of M on each night of the stay', () => {
    expect(roomStatusForDay({ roomNo: '101' }, '2026-11-20', [res], [], {})).toMatchObject({ state: 'reserved', dayIndex: 1, nights: 3 });
    expect(roomStatusForDay({ roomNo: '101' }, '2026-11-22', [res], [], {})).toMatchObject({ state: 'reserved', dayIndex: 3, nights: 3 });
    expect(roomStatusForDay({ roomNo: '101' }, '2026-11-21', [res], [], {}).booking?.guestName).toBe('Asha');
  });
  it('is free on the checkout day', () => {
    expect(roomStatusForDay({ roomNo: '101' }, '2026-11-23', [res], [], {})).toEqual({ state: 'free' });
  });
  it('maps maintenance and cleaning', () => {
    expect(roomStatusForDay({ roomNo: '102' }, '2026-11-14', [], [], { '102': 'maintenance' })).toEqual({ state: 'maintenance' });
    expect(roomStatusForDay({ roomNo: '102' }, '2026-11-14', [], [], { '102': 'cleaning' })).toEqual({ state: 'free', cleaning: true });
  });
  it('past days show checked-out history as occupied', () => {
    const past = history({ roomNos: ['201'], checkIn: '2026-11-08T13:00', checkoutDate: '2026-11-10T11:00' });
    expect(roomStatusForDay({ roomNo: '201' }, '2026-11-09', [], [past], {})).toMatchObject({ state: 'occupied', fromHistory: true, dayIndex: 2, nights: 2 });
    expect(roomStatusForDay({ roomNo: '201' }, '2026-11-10', [], [past], {})).toEqual({ state: 'free' });
  });
});

describe('findFirstConflictDate — overlap check for a new stay', () => {
  const res = booking({ roomNos: ['101'], checkIn: '2026-11-20', days: 3, isReservation: true });
  const stay = booking({ roomNos: ['102'], checkIn: '2026-11-12', days: 2 }); // occupied 12, 13

  it('finds the first clashing night', () => {
    expect(findFirstConflictDate('101', '2026-11-18', 4, [res])).toBe('2026-11-20');
    expect(findFirstConflictDate('101', '2026-11-21', 5, [res])).toBe('2026-11-21');
  });
  it('allows back-to-back stays', () => {
    expect(findFirstConflictDate('101', '2026-11-23', 2, [res])).toBeNull();
    expect(findFirstConflictDate('101', '2026-11-17', 3, [res])).toBeNull();
  });
  it('checks occupied stays too', () => {
    expect(findFirstConflictDate('102', '2026-11-13', 1, [stay])).toBe('2026-11-13');
    expect(findFirstConflictDate('102', '2026-11-14', 1, [stay])).toBeNull();
  });
  it('treats bad night counts as 1 night', () => {
    expect(findFirstConflictDate('101', '2026-11-19', 0, [res])).toBeNull();
    expect(findFirstConflictDate('101', '2026-11-20', NaN, [res])).toBe('2026-11-20');
  });
  it('message shows the date as DD-MM-YYYY', () => {
    expect(stayOverlapMessage('101', '2026-11-20')).toContain('20-11-2026');
  });
});

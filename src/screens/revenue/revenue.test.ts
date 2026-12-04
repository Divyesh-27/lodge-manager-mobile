import { describe, expect, it } from 'vitest';
import { revenueDayFromRow, type RevenueDay } from '@/data/revenueMappers';
import { revenueFor, sharePercent, yearOptions } from './revenue';

const day = (d: string, cash: number, online: number, bookingIds: string[] | null = [], bookingCount = bookingIds?.length ?? 0): RevenueDay => ({
  day: d,
  cash,
  online,
  bookingIds,
  bookingCount,
});

// A booking that paid an advance on 3 Nov and settled at checkout on 5 Nov,
// plus another guest on 5 Nov and one in December.
const days: RevenueDay[] = [
  day('2026-11-03', 1000, 0, ['b1']),
  day('2026-11-05', 2200, 1500, ['b1', 'b2']),
  day('2026-12-01', 0, 900, ['b3']),
  day('2025-12-31', 500, 0, ['b0']),
];

describe('revenueFor', () => {
  it('daily: one day only', () => {
    expect(revenueFor(days, 'daily', '2026-11-05')).toEqual({ cash: 2200, online: 1500, total: 3700, bookings: 2, bookingsExact: true, days: 1 });
  });
  it('monthly: a booking with money on two days counts once, like the desktop', () => {
    expect(revenueFor(days, 'monthly', '2026-11')).toMatchObject({ cash: 3200, online: 1500, total: 4700, bookings: 2 });
  });
  it('yearly', () => {
    expect(revenueFor(days, 'yearly', '2026')).toMatchObject({ total: 5600, bookings: 3, days: 3 });
    expect(revenueFor(days, 'yearly', '2025')).toMatchObject({ total: 500, bookings: 1 });
  });
  it('total is always cash + online', () => {
    const r = revenueFor(days, 'yearly', '2026');
    expect(r.total).toBe(r.cash + r.online);
  });
  it('an empty period is all zero', () => {
    expect(revenueFor(days, 'daily', '2026-11-04')).toEqual({ cash: 0, online: 0, total: 0, bookings: 0, bookingsExact: true, days: 0 });
  });
  it('rounds to paise once, so summing days leaves no float dust', () => {
    const r = revenueFor([day('2026-11-01', 0.1, 0), day('2026-11-02', 0.2, 0)], 'monthly', '2026-11');
    expect(r.cash).toBe(0.3);
  });
  it('with counts only, the month adds them up and says it may not be exact', () => {
    const r = revenueFor([day('2026-11-03', 1000, 0, null, 1), day('2026-11-05', 2200, 0, null, 2)], 'monthly', '2026-11');
    expect(r).toMatchObject({ bookings: 3, bookingsExact: false });
  });
});

describe('desktop presentation', () => {
  it('breakdown percentages round like Revenue.tsx', () => {
    expect(sharePercent(3200, 4700)).toBe(68);
    expect(sharePercent(1500, 4700)).toBe(32);
    expect(sharePercent(0, 0)).toBe(0);
  });
  it('offers this year and the nine before', () => {
    expect(yearOptions(2026)).toEqual(['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017']);
  });
});

describe('revenueDayFromRow', () => {
  it('reads the contract columns and coerces numerics', () => {
    expect(revenueDayFromRow({ id: '2026-11-05', day: '2026-11-05', cash: '2200', online: 1500, booking_ids: ['b1', 'b2', 'b1'] })).toEqual({
      day: '2026-11-05',
      cash: 2200,
      online: 1500,
      bookingIds: ['b1', 'b2', 'b1'],
      bookingCount: 2,
    });
  });
  it('falls back to date or id for the day, and to booking_count', () => {
    expect(revenueDayFromRow({ id: 'x', date: '2026-11-05', cash: 1, online: 0, booking_count: 4 })).toMatchObject({ day: '2026-11-05', bookingIds: null, bookingCount: 4 });
    expect(revenueDayFromRow({ id: '2026-11-06', cash: null, online: null })).toMatchObject({ day: '2026-11-06', cash: 0, online: 0 });
  });
  it('reads the real desktop row, where day holds the weekday name', () => {
    expect(
      revenueDayFromRow({ id: '2026-11-11', day: 'Wednesday', date: '2026-11-11', cash: '11550', online: '0', total: '11550', booking_ids: ['a', 'b', 'c'], booking_count: 3 }),
    ).toMatchObject({ day: '2026-11-11', cash: 11550, online: 0, bookingCount: 3 });
  });
  it('skips a row without a readable day', () => {
    expect(revenueDayFromRow({ id: 'today', cash: 5, online: 0 })).toBeNull();
  });
});

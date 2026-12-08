import { describe, expect, it } from 'vitest';
import {
  buildNightRates,
  getBookingRoomTotal,
  getBookingStayDailyRate,
  isWeekendNight,
  modeIdForNight,
  stayNights,
} from '@/utils/rateModeUtils';
import type { BookingRateSnapshot, RateRule } from '@/types';

// 2026-12-04 is a Friday, 05 Saturday, 06 Sunday, 07 Monday.
const rooms = [
  { roomNo: '101', category: 'AC', bedType: 'Double', rent: 1600 },
  { roomNo: '102', category: 'AC', bedType: 'Double', rent: 1200 },
];
const rateModes = [
  { id: 'normal', name: 'Normal' },
  { id: 'weekend', name: 'Weekend' },
  { id: 'diwali', name: 'Diwali' },
];
const roomModeRates = { weekend: { '101': 2000 }, diwali: { '101': 3000, '102': 2500 } };
const state = { rooms, rateModes, roomModeRates };
const weekend: RateRule = { id: 'weekend', kind: 'weekend', modeId: 'weekend', isActive: true };
const diwali: RateRule = { id: 'p1', kind: 'period', modeId: 'diwali', startDate: '2026-12-06', endDate: '2026-12-07', isActive: true };

describe('rate periods and weekends', () => {
  it('lists the nights of a stay and spots Saturday and Sunday nights', () => {
    expect(stayNights('2026-12-04T12:00', 3)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06']);
    expect(stayNights('2026-12-31T12:00', 2)).toEqual(['2026-12-31', '2027-01-01']);
    expect(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'].map(isWeekendNight)).toEqual([false, true, true, false]);
  });

  it('a rate period beats the weekend; off rules and deleted seasons are ignored', () => {
    const rules = [weekend, diwali];
    expect(modeIdForNight('2026-12-04', 'normal', rules)).toBe('normal');
    expect(modeIdForNight('2026-12-05', 'normal', rules)).toBe('weekend');
    expect(modeIdForNight('2026-12-06', 'normal', rules)).toBe('diwali');
    expect(modeIdForNight('2026-12-07', 'normal', rules)).toBe('diwali');
    expect(modeIdForNight('2026-12-05', 'normal', [{ ...weekend, isActive: false }])).toBe('normal');
    expect(modeIdForNight('2026-12-05', 'normal', [weekend], ['normal', 'diwali'])).toBe('normal');
  });

  it('locks only the nights whose price differs', () => {
    const nights = buildNightRates(['101', '102'], '2026-12-04T12:00', 4, { '101': 1600, '102': 1200 }, 'normal', [weekend, diwali], state);
    // Sat: 101 at the weekend rate; 102 has no weekend rate so keeps 1200.
    expect(nights).toEqual({
      '2026-12-05': { '101': 2000 },
      '2026-12-06': { '101': 3000, '102': 2500 },
      '2026-12-07': { '101': 3000, '102': 2500 },
    });
    expect(buildNightRates(['101'], '2026-12-01T12:00', 2, { '101': 1600 }, 'normal', [weekend], state)).toEqual({});
    expect(buildNightRates(['101'], '2026-12-05T12:00', 1, { '101': 1600 }, 'normal', undefined, state)).toEqual({});
  });

  it('sums each night for the bill and spreads it evenly', () => {
    const snap: BookingRateSnapshot = {
      modeId: 'normal',
      modeName: 'Normal',
      rates: { '101': 1600, '102': 1200 },
      nights: { '2026-12-05': { '101': 2000 }, '2026-12-06': { '101': 2000 } },
      created_at: '',
    };
    const s = { rooms, bookingRateSnapshots: { b: snap } };
    // Fri 2800 + Sat 3200 + Sun 3200
    expect(getBookingRoomTotal('b', ['101', '102'], '2026-12-04T12:00', 3, s)).toBe(9200);
    expect(getBookingStayDailyRate('b', ['101', '102'], '2026-12-04T12:00', 3, s) * 3).toBeCloseTo(9200, 9);
    // A stay cut to one night (Friday only) bills the plain rate.
    expect(getBookingRoomTotal('b', ['101', '102'], '2026-12-04T12:00', 1, s)).toBe(2800);
    // Without per-night prices nothing changes.
    const plain = { rooms, bookingRateSnapshots: { b: { ...snap, nights: undefined } } };
    expect(getBookingStayDailyRate('b', ['101', '102'], '2026-12-04T12:00', 3, plain)).toBe(2800);
  });
});

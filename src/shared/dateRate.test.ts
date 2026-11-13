import { describe, expect, it } from 'vitest';
import { toLocalDateString, toLocalDateTimeString } from '@/utils/dateUtils';
import {
  buildRateSnapshot,
  getActiveRateMode,
  getActiveRoomRate,
  getBookingDailyRate,
  getBookingRoomRate,
  getRoomRateForMode,
  NORMAL_RATE_MODE_ID,
} from '@/utils/rateModeUtils';
import type { BookingRateSnapshot } from '@/types';
import { rooms } from './testFixtures';

describe('dateUtils (IST, no UTC midnight shift)', () => {
  it('local date-time strings pass through', () => {
    expect(toLocalDateTimeString('2026-11-13T09:05')).toBe('2026-11-13T09:05');
    expect(toLocalDateTimeString('2026-11-13T09:05:30')).toBe('2026-11-13T09:05');
  });
  it('UTC instants convert to IST', () => {
    expect(toLocalDateTimeString('2026-11-12T19:00:00Z')).toBe('2026-11-13T00:30');
    expect(toLocalDateString('2026-11-12T19:00:00Z')).toBe('2026-11-13');
  });
  it('empty and invalid input', () => {
    expect(toLocalDateTimeString(null)).toBe('');
    expect(toLocalDateString('not a date')).toBe('');
  });
});

describe('rateModeUtils', () => {
  const state = {
    rooms,
    rateModes: [
      { id: NORMAL_RATE_MODE_ID, name: 'Normal' },
      { id: 'diwali', name: 'Diwali' },
    ],
    activeRateModeId: 'diwali',
    roomModeRates: { diwali: { '101': 2200, '201': 0 } },
  };

  it('active mode falls back to Normal for a stale id', () => {
    expect(getActiveRateMode(state).id).toBe('diwali');
    expect(getActiveRateMode({ ...state, activeRateModeId: 'gone' }).id).toBe(NORMAL_RATE_MODE_ID);
  });
  it('a mode rate falls back to Room.rent when missing or invalid', () => {
    expect(getRoomRateForMode(rooms[0], 'diwali', state.roomModeRates)).toBe(2200);
    expect(getRoomRateForMode(rooms[1], 'diwali', state.roomModeRates)).toBe(1600);
    expect(getRoomRateForMode(rooms[2], 'diwali', state.roomModeRates)).toBe(1000); // 0 is not a valid rate
    expect(getActiveRoomRate(rooms[0], state)).toBe(2200);
  });
  it('a booking keeps its locked rates when the mode changes', () => {
    const snap: BookingRateSnapshot = buildRateSnapshot(['101', '102'], { id: 'diwali', name: 'Diwali' }, state);
    expect(snap.rates).toEqual({ '101': 2200, '102': 1600 });
    const withSnap = { ...state, activeRateModeId: NORMAL_RATE_MODE_ID, bookingRateSnapshots: { b1: snap } };
    expect(getBookingRoomRate('b1', '101', withSnap)).toBe(2200);
    expect(getBookingDailyRate('b1', ['101', '102'], withSnap)).toBe(3800);
  });
  it('a booking without a snapshot uses the Normal rate, never the active mode', () => {
    expect(getBookingRoomRate('old', '101', state)).toBe(1600);
  });
});

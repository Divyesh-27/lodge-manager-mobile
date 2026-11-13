import { describe, expect, it } from 'vitest';
import { canSelect, freeCardActions, selectionCheckIn, selectionLabel, swipeDecision, toggleSelection } from './rules';

const today = '2026-11-13';
const free = { state: 'free' as const };
const cleaning = { state: 'free' as const, cleaning: true };

describe('freeCardActions', () => {
  it('today: both reserve and check-in', () => {
    expect(freeCardActions(today, today, free)).toEqual({ reserve: { enabled: true }, checkIn: { enabled: true } });
  });
  it('future: reserve only, with the reason on check-in', () => {
    const a = freeCardActions('2026-11-20', today, free);
    expect(a.reserve.enabled).toBe(true);
    expect(a.checkIn).toEqual({ enabled: false, reason: 'Check-in is only for today' });
  });
  it('past: nothing', () => {
    const a = freeCardActions('2026-11-12', today, free);
    expect(a.reserve.enabled).toBe(false);
    expect(a.checkIn.enabled).toBe(false);
  });
  it('cleaning today blocks both; cleaning on a future date still allows a reservation', () => {
    expect(freeCardActions(today, today, cleaning).reserve).toEqual({ enabled: false, reason: 'Room is being cleaned' });
    expect(freeCardActions('2026-11-20', today, cleaning).reserve.enabled).toBe(true);
    expect(freeCardActions('2026-11-20', today, cleaning).checkIn.enabled).toBe(false);
  });
  it('a booked card has no free actions', () => {
    expect(freeCardActions(today, today, { state: 'reserved' }).reserve.enabled).toBe(false);
  });
  it('a room another device is booking is refused, with that reason', () => {
    const a = freeCardActions(today, today, free, true);
    expect(a.reserve).toEqual({ enabled: false, reason: 'Another device is booking this room' });
    expect(a.checkIn.enabled).toBe(false);
  });
});

describe('selection', () => {
  it('only free, non-cleaning rooms on today or later can be selected', () => {
    expect(canSelect(today, today, free)).toBe(true);
    expect(canSelect('2026-11-20', today, free)).toBe(true);
    expect(canSelect('2026-11-12', today, free)).toBe(false);
    expect(canSelect(today, today, cleaning)).toBe(false);
    expect(canSelect(today, today, { state: 'reserved' })).toBe(false);
    expect(canSelect(today, today, { state: 'occupied' })).toBe(false);
    expect(canSelect(today, today, { state: 'maintenance' })).toBe(false);
    expect(canSelect(today, today, free, true)).toBe(false);
  });
  it('toggle adds and removes without mutating', () => {
    const a = new Set(['101']);
    const b = toggleSelection(a, '102');
    expect([...b]).toEqual(['101', '102']);
    expect([...toggleSelection(b, '101')]).toEqual(['102']);
    expect([...a]).toEqual(['101']);
  });
  it('check-in from the bar follows the future-date rule', () => {
    expect(selectionCheckIn(today, today).enabled).toBe(true);
    expect(selectionCheckIn('2026-11-20', today)).toEqual({ enabled: false, reason: 'Check-in is only for today' });
  });
  it('labels', () => {
    expect(selectionLabel(1)).toBe('1 room selected');
    expect(selectionLabel(3)).toBe('3 rooms selected');
  });
});

describe('swipeDecision', () => {
  const W = 400;
  it('left is next, right is previous', () => {
    expect(swipeDecision({ x: 300, y: 100 }, { x: 200, y: 110 }, W)).toBe('next');
    expect(swipeDecision({ x: 100, y: 100 }, { x: 220, y: 90 }, W)).toBe('prev');
  });
  it('ignores swipes that start within 24 dp of either edge', () => {
    expect(swipeDecision({ x: 10, y: 100 }, { x: 200, y: 100 }, W)).toBeNull();
    expect(swipeDecision({ x: 23, y: 100 }, { x: 200, y: 100 }, W)).toBeNull();
    expect(swipeDecision({ x: 24, y: 100 }, { x: 200, y: 100 }, W)).toBe('prev');
    expect(swipeDecision({ x: 390, y: 100 }, { x: 100, y: 100 }, W)).toBeNull();
  });
  it('ignores short or mostly vertical moves', () => {
    expect(swipeDecision({ x: 200, y: 100 }, { x: 150, y: 100 }, W)).toBeNull();
    expect(swipeDecision({ x: 200, y: 100 }, { x: 120, y: 200 }, W)).toBeNull();
  });
});

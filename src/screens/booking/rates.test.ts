import { describe, expect, it } from 'vitest';
import { CUSTOM_RATE_MODE_ID, lastCustomRate, maxAdvance, snapshotWithOverrides } from './rates';

const base = { modeId: 'normal', modeName: 'Normal', rates: { '201': 1500, '202': 1500 }, created_at: '2026-12-01T00:00:00.000Z' };

describe('snapshotWithOverrides', () => {
  it('keeps the season when nothing changes', () => {
    expect(snapshotWithOverrides(base, { '201': 1500 })).toEqual(base);
  });
  it('becomes a Custom booking when a rate is typed', () => {
    const s = snapshotWithOverrides(base, { '201': 2200 }, new Date('2026-12-05T00:00:00Z'));
    expect(s.modeId).toBe(CUSTOM_RATE_MODE_ID);
    expect(s.rates).toEqual({ '201': 2200, '202': 1500 });
  });
  it('ignores rooms not in the booking and zero rates', () => {
    expect(snapshotWithOverrides(base, { '999': 5000, '202': 0 })).toEqual(base);
  });
});

describe('lastCustomRate', () => {
  const snaps = {
    a: { modeId: CUSTOM_RATE_MODE_ID, modeName: 'Custom', rates: { '201': 1800 }, created_at: '2026-11-01T00:00:00Z' },
    b: { modeId: CUSTOM_RATE_MODE_ID, modeName: 'Custom', rates: { '201': 2100 }, created_at: '2026-11-20T00:00:00Z' },
    c: { modeId: 'diwali', modeName: 'Diwali', rates: { '201': 3000 }, created_at: '2026-11-25T00:00:00Z' },
  };
  it('returns the newest custom rate for the room', () => {
    expect(lastCustomRate('201', snaps)).toBe(2100);
  });
  it('is null when the room never had one', () => {
    expect(lastCustomRate('202', snaps)).toBeNull();
  });
});

describe('maxAdvance', () => {
  it('is rent for the stay minus discount', () => {
    expect(maxAdvance(3000, 2, 500)).toBe(5500);
  });
  it('never goes below zero', () => {
    expect(maxAdvance(1000, 1, 5000)).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import { formatDateTime, formatInstant, formatTimeOf, fromTimeParts, joinDateTime, splitDateTime, toTimeParts } from './datetime';
import { relativeTime } from './format';

describe('12-hour clock', () => {
  it('converts both ways, including the midnight and noon edges', () => {
    expect(toTimeParts('05:02')).toEqual({ hour: 5, minute: 2, meridiem: 'AM' });
    expect(toTimeParts('00:30')).toEqual({ hour: 12, minute: 30, meridiem: 'AM' });
    expect(toTimeParts('12:00')).toEqual({ hour: 12, minute: 0, meridiem: 'PM' });
    expect(toTimeParts('23:59')).toEqual({ hour: 11, minute: 59, meridiem: 'PM' });

    expect(fromTimeParts({ hour: 12, minute: 30, meridiem: 'AM' })).toBe('00:30');
    expect(fromTimeParts({ hour: 12, minute: 0, meridiem: 'PM' })).toBe('12:00');
    expect(fromTimeParts({ hour: 5, minute: 2, meridiem: 'PM' })).toBe('17:02');
  });
  it('round-trips every minute of the day', () => {
    for (let h = 0; h < 24; h++) {
      for (const m of [0, 1, 30, 59]) {
        const hhmm = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        expect(fromTimeParts(toTimeParts(hhmm))).toBe(hhmm);
      }
    }
  });
});

describe('display', () => {
  it('shows DD-MM-YYYY with a 12-hour time, never the device locale', () => {
    expect(formatDateTime('2026-11-14T05:02')).toBe('14-11-2026, 5:02 AM');
    expect(formatDateTime('2026-11-14T17:45')).toBe('14-11-2026, 5:45 PM');
    expect(formatDateTime('2026-11-14T00:05')).toBe('14-11-2026, 12:05 AM');
  });
  it('reads UTC instants in local time (IST)', () => {
    // 13 Nov 23:32 UTC is 14 Nov 05:02 IST.
    expect(formatDateTime('2026-11-13T23:32:00.000Z')).toBe('14-11-2026, 5:02 AM');
    expect(formatInstant(Date.UTC(2026, 10, 13, 23, 32))).toBe('14-11-2026, 5:02 AM');
  });
  it('a plain date shows no time', () => {
    expect(formatDateTime('2026-11-14')).toBe('14-11-2026');
    expect(formatTimeOf('2026-11-14')).toBe('');
    expect(formatDateTime('')).toBe('-');
  });
  it('splits and joins the stored value', () => {
    expect(splitDateTime('2026-11-14T05:02')).toEqual({ date: '2026-11-14', time: '05:02' });
    expect(joinDateTime('2026-11-14', '17:02')).toBe('2026-11-14T17:02');
  });
  it('an old "last sync" falls back to the same format, not dd/mm/yyyy', () => {
    const then = Date.UTC(2026, 10, 13, 23, 32);
    expect(relativeTime(then, then + 3 * 86_400_000)).toBe('14-11-2026, 5:02 AM');
  });
});

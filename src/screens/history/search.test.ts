import { describe, expect, it } from 'vitest';
import { matchesSearch } from './search';

const rec = { guestName: 'Asha Patil', mobile: '9876543210', roomNos: ['101', '102'], billNo: 7, billPrefix: 'M' };
const desk = { guestName: 'Ravi Kumar', mobile: '98220 11223', roomNos: ['205'], billNo: 1043, billPrefix: '' };

describe('history search', () => {
  it('everything matches an empty query', () => {
    expect(matchesSearch(rec, '  ')).toBe(true);
  });
  it('guest name, any part and case', () => {
    expect(matchesSearch(rec, 'patil')).toBe(true);
    expect(matchesSearch(rec, 'ASHA')).toBe(true);
    expect(matchesSearch(rec, 'kumar')).toBe(false);
  });
  it('mobile by digits, spaces and +91 ignored', () => {
    expect(matchesSearch(rec, '98765 43210')).toBe(true);
    expect(matchesSearch(rec, '+91 9876543210')).toBe(true);
    expect(matchesSearch(rec, '43210')).toBe(true);
    expect(matchesSearch(desk, '9822011223')).toBe(true);
  });
  it('room number', () => {
    expect(matchesSearch(rec, '102')).toBe(true);
    expect(matchesSearch(desk, '205')).toBe(true);
    expect(matchesSearch(desk, '101')).toBe(false);
  });
  it('bill number, phone bills with or without the M- prefix', () => {
    expect(matchesSearch(rec, 'M-7')).toBe(true);
    expect(matchesSearch(rec, 'm7')).toBe(true);
    expect(matchesSearch(rec, '7')).toBe(true);
    expect(matchesSearch(desk, '1043')).toBe(true);
    expect(matchesSearch(desk, '#1043')).toBe(true);
    expect(matchesSearch(desk, 'M-1043')).toBe(false);
  });
});

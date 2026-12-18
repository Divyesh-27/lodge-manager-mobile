import { describe, expect, it } from 'vitest';
import { isConvertedToNonAc, roomDetail, roomsWithDetails } from '@/utils/roomLabel';

describe('room details on bills (18 Dec 2026)', () => {
  const rooms = [
    { roomNo: '201', floor: '1st', category: 'AC', bedType: 'Double Bed' },
    { roomNo: '215', floor: 'Ground', category: 'Hall', bedType: '9 Bed Hall (AC)' },
    { roomNo: '216', floor: '', category: 'Air Cooled', bedType: '3 Bed' },
  ];
  it('shows floor, type and beds, without repeating the type', () => {
    expect(roomDetail(rooms[0])).toBe('1st floor, AC, Double Bed');
    expect(roomDetail(rooms[1])).toBe('Ground floor, 9 Bed Hall (AC)');
    expect(roomDetail(rooms[2])).toBe('Air Cooled, 3 Bed');
    expect(roomDetail(undefined)).toBe('');
    expect(roomDetail({ floor: 'SECOND FLOOR', category: 'Hall', bedType: '8 Bed Hall (Non-AC)' })).toBe('Second floor, 8 Bed Hall (Non-AC)');
  });
  it('lists every room', () => {
    expect(roomsWithDetails(['201', '999'], rooms)).toBe('201 (1st floor, AC, Double Bed), 999');
  });
});

describe('room given as Non-AC (18 Dec 2026)', () => {
  const r = (category: string, bedType: string) => ({ roomNo: '1', floor: 'FIRST FLOOR', category, bedType });
  it('says Non-AC in place of AC or Air Cooled, and only when converted', () => {
    expect(roomDetail(r('AC', 'Double Bed'), { asNonAc: true })).toBe('First floor, Non-AC, Double Bed');
    expect(roomDetail(r('Air Cooled', '5 Bed'))).toBe('First floor, Air Cooled, 5 Bed');
    expect(roomDetail(r('Air Cooled', '5 Bed'), { asNonAc: true })).toBe('First floor, Non-AC, 5 Bed');
    expect(roomDetail(r('Hall', '9 Bed Hall (AC)'), { asNonAc: true })).toBe('First floor, 9 Bed Hall (Non-AC)');
    expect(roomDetail(r('Hall', '8 Bed Hall (Non-AC)'), { asNonAc: true })).toBe('First floor, 8 Bed Hall (Non-AC)');
    expect(isConvertedToNonAc({ discountReason: 'AC to Non AC Conversion' })).toBe(true);
    expect(isConvertedToNonAc({ discountReason: 'Normal Discount' })).toBe(false);
  });
});

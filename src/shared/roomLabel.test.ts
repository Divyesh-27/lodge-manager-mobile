import { describe, expect, it } from 'vitest';
import { roomDetail, roomsWithDetails } from '@/utils/roomLabel';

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

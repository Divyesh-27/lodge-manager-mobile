import { describe, expect, it } from 'vitest';
import type { Booking, Room } from '@/types';
import {
  bedsOf,
  confirmationMessage,
  floorOf,
  matchRooms,
  paymentRequestMessage,
  ratesForTotal,
  requestedCheckIn,
  requestLink,
  requestMessage,
  requirementsLine,
  suggestedAdvance,
} from './bookingRequest';

const room = (roomNo: string, category: string, floor: string, bedType: string): Room => ({ roomNo, category, floor, bedType, rent: 1600 });
const rooms = [room('101', 'AC', 'Ground', 'Double'), room('201', 'AC', '1st', 'Double'), room('202', 'Air Cooled', 'Ground', 'Single'), room('203', 'AC', 'Ground', 'Triple'), room('204', 'AC', 'Ground', 'Double')];
const booked = { id: 'x', roomNos: ['204'], checkIn: '2026-12-20T12:00', days: 2, isReservation: true } as unknown as Booking;

describe('booking request helpers', () => {
  it('reads beds and floors from room fields', () => {
    expect([bedsOf('Single'), bedsOf('Double'), bedsOf('Triple'), bedsOf('3 beds'), bedsOf('')]).toEqual([1, 2, 3, 3, null]);
    expect([floorOf('G'), floorOf('Ground floor'), floorOf('1'), floorOf('First'), floorOf('2nd'), floorOf('')]).toEqual(['Ground', 'Ground', '1st', '1st', '2nd', null]);
  });

  it('ranks free rooms: type, then floor, then beds; booked and maintenance rooms are left out', () => {
    const d = { check_in_date: '2026-12-21', check_in_time: '14:00', nights: '1', room_type: 'AC', floor: 'Ground', beds_per_room: '2' };
    const m = matchRooms(d, rooms, [booked], { '203': 'maintenance' });
    expect(m.map((x) => [x.room.roomNo, x.score, x.misses])).toEqual([
      ['101', 7, []],
      ['201', 5, ['1st floor']],
      ['202', 2, ['Air Cooled', '1 bed']],
    ]);
    expect(matchRooms({ ...d, room_type: 'Non-AC' }, rooms, [], {})[0].room.roomNo).toBe('202');
    expect(matchRooms({}, rooms, [], {})).toEqual([]);
  });

  it('builds the stay, advance, rates and messages', () => {
    expect(requestedCheckIn({ check_in_date: '2026-12-21', check_in_time: '9:30' })).toBe('2026-12-21T09:30');
    expect(requestedCheckIn({ check_in_date: '2026-12-21' })).toBe('2026-12-21T12:00');
    expect(suggestedAdvance(3201)).toBe(1601);
    expect(ratesForTotal(['101', '102'], 2, 5000)).toEqual({ '101': 1250, '102': 1250 });
    expect(requirementsLine({ rooms_needed: '2', room_type: 'AC', beds_per_room: '2', floor: 'Ground' })).toBe('2 rooms · AC · 2 beds per room · Ground floor');
    const link = requestLink('tok');
    expect(link).toContain('#r=tok');
    expect(requestMessage('Asha Patil', 'Hotel Mauli', link)).toContain('No refund on cancellation.');
    const offer = { room_nos: ['101'], check_in: '2026-12-21T14:00', days: 2, total: 3200, advance_due: 1600 };
    const pay = paymentRequestMessage('Asha Patil', 'Hotel Mauli', offer, '2026-12-13T12:00:00.000Z', link);
    expect(pay).toContain('Room 101 · 21-12-2026, 2:00 PM · 2 nights');
    expect(pay).toContain('Advance to confirm: ₹1,600');
    const ok = confirmationMessage('Asha Patil', 'Hotel Mauli', 'HM-0042', offer, 1600);
    expect(ok).toContain('Booking no. HM-0042');
    expect(ok).toContain('Balance at check-in: ₹1,600');
  });
});

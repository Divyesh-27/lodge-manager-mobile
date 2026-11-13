import { describe, expect, it } from 'vitest';
import { bookingFromRow } from '@/data/mappers';
import { desktopRow } from '@/data/testFixtures';
import { filterBookings } from './BookingsScreen';

const today = '2026-11-13';
const list = [
  bookingFromRow(desktopRow({ id: 'a', status: 'CHECKED_IN', guest_name: 'Asha Patil', mobile: '9876500000', room_nos: ['101'], check_in: '2026-11-12T14:00' })),
  bookingFromRow(desktopRow({ id: 'b', status: 'RESERVED', guest_name: 'Ravi Kumar', mobile: '9000011111', room_nos: ['102', 'H1'], check_in: '2026-11-20T12:00' })),
  bookingFromRow(desktopRow({ id: 'c', status: 'CHECKED_IN', guest_name: 'Meena', mobile: '9111122222', room_nos: ['201'], check_in: '2026-11-13T09:30' })),
  bookingFromRow(desktopRow({ id: 'd', status: 'RESERVED', guest_name: 'Arriving Today', mobile: '9222233333', room_nos: ['202'], check_in: '2026-11-13T18:00' })),
];
const ids = (l: { id: string }[]) => l.map((b) => b.id);

describe('filterBookings', () => {
  it('Active = checked in, Future = reservations', () => {
    expect(ids(filterBookings(list, 'active', '', today))).toEqual(['a', 'c']);
    expect(ids(filterBookings(list, 'future', '', today))).toEqual(['b', 'd']);
  });
  it("Today's arrivals = check-in day is today, reservation or not", () => {
    expect(ids(filterBookings(list, 'arrivals', '', today))).toEqual(['c', 'd']);
  });
  it('searches name, mobile and room within the filter', () => {
    expect(ids(filterBookings(list, 'active', 'asha', today))).toEqual(['a']);
    expect(ids(filterBookings(list, 'future', '90000', today))).toEqual(['b']);
    expect(ids(filterBookings(list, 'future', 'h1', today))).toEqual(['b']);
    expect(ids(filterBookings(list, 'active', 'h1', today))).toEqual([]);
  });
});

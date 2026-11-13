import type { Booking, HistoryRecord, Room } from '@/types';

let seq = 0;

/** A minimal valid Booking. Ids are UUID-like strings, never array indexes. */
export function booking(p: Partial<Booking> & Pick<Booking, 'checkIn' | 'days' | 'roomNos'>): Booking {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    billNo: seq,
    billDate: '2026-11-13',
    guestName: 'Test Guest',
    mobile: '9800000000',
    address: '',
    persons: '2',
    age: '30',
    coming: '',
    going: '',
    advance: 0,
    advancePayments: [],
    payMode: 'Cash',
    extras: [],
    discount: 0,
    ...p,
  };
}

export function history(p: Partial<HistoryRecord> & Pick<HistoryRecord, 'checkIn' | 'checkoutDate' | 'roomNos'>): HistoryRecord {
  const b = booking({ days: 1, ...p });
  return { finalAmount: 0, totalPaid: 0, ...b, checkoutDate: p.checkoutDate };
}

export const rooms: Room[] = [
  { roomNo: '101', category: 'AC', bedType: 'Double Bed', rent: 1600 },
  { roomNo: '102', category: 'AC', bedType: 'Double Bed', rent: 1600 },
  { roomNo: '201', category: 'Air Cooled', bedType: 'Single Bed', rent: 1000 },
  { roomNo: 'H1', category: 'Hall', bedType: '6 Bed', rent: 3500 },
];

import { describe, expect, it } from 'vitest';
import { getCheckoutClashes, getRoomStatusNow, isStayDueOut } from '@/utils/availabilityUtils';
import type { Booking } from '@/types';

const bk = (over: Partial<Booking>): Booking => ({ id: 'x', guestName: 'G', mobile: '', roomNos: ['207'], checkIn: '2026-12-10T10:00', days: 1, isReservation: false, advances: [], extras: [], ...over }) as unknown as Booking;

// Friday 11 Dec 2026, afternoon.
const now = new Date(2026, 11, 11, 14, 42);

describe('live room status', () => {
  it('keeps a room occupied while its guest is due out but not checked out', () => {
    const omkar = bk({ id: 'omkar' });
    expect(isStayDueOut(omkar, '2026-12-11')).toBe(true);
    expect(getRoomStatusNow('207', [omkar], {}, now)).toBe('occupied');
    // Even with the next guest reserved for today.
    const sunil = bk({ id: 'sunil', isReservation: true, checkIn: '2026-12-11T14:00' });
    expect(getRoomStatusNow('207', [omkar, sunil], {}, now)).toBe('occupied');
    // Once checked out (no longer an open booking), the reservation shows.
    expect(getRoomStatusNow('207', [sunil], {}, now)).toBe('reserved');
    // A guest with nights left is occupied as before; an empty room is available.
    expect(getRoomStatusNow('207', [bk({ days: 3 })], {}, now)).toBe('occupied');
    expect(getRoomStatusNow('208', [omkar], {}, now)).toBe('available');
  });
});

describe('checkout clashes', () => {
  it('flags a room whose guest is not out and the next guest arrives today or tomorrow', () => {
    const omkar = bk({ id: 'omkar' });
    const today = bk({ id: 'a', isReservation: true, checkIn: '2026-12-11T14:00' });
    const tomorrow = bk({ id: 'b', isReservation: true, roomNos: ['208'], checkIn: '2026-12-12T12:00' });
    const stay208 = bk({ id: 's208', roomNos: ['208'], checkIn: '2026-12-08T10:00', days: 2 }); // 2 days overdue
    const clashes = getCheckoutClashes([omkar, today, tomorrow, stay208], now);
    expect(clashes.map((c) => [c.roomNo, c.staying.id, c.arriving.id, c.overdueDays])).toEqual([
      ['207', 'omkar', 'a', 0],
      ['208', 's208', 'b', 1],
    ]);
  });

  it('flags tomorrow’s normal change-over, but not a later arrival or a guest with nights left', () => {
    const outTomorrow = bk({ id: 's', days: 2 }); // checks out 12 Dec
    const nextTomorrow = bk({ id: 'n', isReservation: true, checkIn: '2026-12-12T12:00' });
    expect(getCheckoutClashes([outTomorrow, nextTomorrow], now).length).toBe(1);
    const nextLater = bk({ id: 'n', isReservation: true, checkIn: '2026-12-14T12:00' });
    expect(getCheckoutClashes([bk({ id: 'o' }), nextLater], now)).toEqual([]);
    const longStay = bk({ id: 'l', days: 5 });
    expect(getCheckoutClashes([longStay, bk({ id: 'n2', isReservation: true, checkIn: '2026-12-12T12:00' })], now)).toEqual([]);
  });
});

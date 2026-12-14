import { describe, expect, it, vi, afterEach } from 'vitest';
import type { Booking } from '@/types';
import { guestStillIn } from '@/utils/availabilityUtils';
import { roomStatusForDay } from '@/utils/roomDayStatus';
import { freeCardActions } from '@/screens/roomCards/rules';

const bk = (over: Partial<Booking>): Booking =>
  ({ id: 'x', billNo: 1, billDate: '', guestName: 'G', mobile: '', address: '', persons: '1', age: '', coming: '', going: '', checkIn: '2026-12-13T12:00', days: 1, roomNos: ['201'], advance: 0, advancePayments: [], payMode: 'Cash', extras: [], discount: 0, ...over }) as Booking;

afterEach(() => vi.useRealTimers());

describe('guest still in after the checkout day (14 Dec 2026)', () => {
  const staying = bk({ id: 's', guestName: 'Shobha', isReservation: false });
  const next = bk({ id: 'n', guestName: 'Raghav', isReservation: true, checkIn: '2026-12-14T14:00' });

  it('keeps the room occupied today with a due-out flag and the next arrival', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 14, 9, 0));
    const st = roomStatusForDay({ roomNo: '201' }, '2026-12-14', [staying, next], [], {});
    expect(st.state).toBe('occupied');
    expect(st.dueOut).toBe(true);
    expect(st.booking?.id).toBe('s');
    expect(st.arriving?.id).toBe('n');
    // Tomorrow is not affected.
    expect(roomStatusForDay({ roomNo: '201' }, '2026-12-15', [staying], [], {}).state).toBe('free');
  });

  it('lets the room be reserved but not checked into', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 14, 9, 0));
    const st = roomStatusForDay({ roomNo: '201' }, '2026-12-14', [staying], [], {});
    const a = freeCardActions('2026-12-14', '2026-12-14', st);
    expect(a.reserve.enabled).toBe(true);
    expect(a.checkIn.enabled).toBe(false);
    expect(a.checkIn.reason).toContain('Shobha');
  });

  it('finds the guest still in for a new check-in, not for the same booking', () => {
    const now = new Date(2026, 11, 14, 9, 0);
    expect(guestStillIn(['201'], [staying], undefined, now)?.booking.id).toBe('s');
    expect(guestStillIn(['201'], [staying], 's', now)).toBeNull();
    expect(guestStillIn(['202'], [staying], undefined, now)).toBeNull();
    expect(guestStillIn(['201'], [next], undefined, now)).toBeNull();
  });
});

import { checkoutTimeLabel, getCheckoutFirst, parseCheckoutTime } from '@/utils/availabilityUtils';

describe('Checkout first with the lodge checkout time (14 Dec 2026)', () => {
  // Shobha: 201–204, checked in 13-12, one night: due out 14-12.
  const shobha = bk({ id: 'sh', guestName: 'Shobha', roomNos: ['201', '202', '203', '204'], checkIn: '2026-12-13T15:00', days: 1, isReservation: false });
  const on = { enabled: true, time: '12:00' };

  it('lists every room after the checkout time on the last day, not before', () => {
    expect(getCheckoutFirst([shobha], new Date(2026, 11, 14, 11, 59), on)).toEqual([]);
    const at = getCheckoutFirst([shobha], new Date(2026, 11, 14, 13, 14), on);
    expect(at.map((c) => c.roomNo)).toEqual(['201', '202', '203', '204']);
    expect(at.every((c) => c.pastTime && c.overdueDays === 0)).toBe(true);
  });

  it('always lists a guest past the checkout day, and not when the time rule is off on the day', () => {
    const off = { enabled: false, time: '12:00' };
    expect(getCheckoutFirst([shobha], new Date(2026, 11, 14, 22, 0), off)).toEqual([]);
    const next = getCheckoutFirst([shobha], new Date(2026, 11, 15, 8, 0), off);
    expect(next).toHaveLength(4);
    expect(next[0].overdueDays).toBe(1);
  });

  it('keeps the next-guest rule and does not list reservations or future stays', () => {
    const arriving = bk({ id: 'n', guestName: 'Raghav', roomNos: ['201'], checkIn: '2026-12-14T16:00', isReservation: true });
    const list = getCheckoutFirst([shobha, arriving], new Date(2026, 11, 14, 9, 0), on);
    expect(list.map((c) => c.roomNo)).toEqual(['201']);
    expect(list[0].arriving?.id).toBe('n');
    const later = bk({ id: 'l', roomNos: ['205'], checkIn: '2026-12-14T10:00', days: 2, isReservation: false });
    expect(getCheckoutFirst([later], new Date(2026, 11, 14, 23, 0), on)).toEqual([]);
  });

  it('reads and shows the time', () => {
    expect(parseCheckoutTime('11:30')).toEqual([11, 30]);
    expect(parseCheckoutTime('bad')).toEqual([12, 0]);
    expect(checkoutTimeLabel('00:15')).toBe('12:15 AM');
    expect(checkoutTimeLabel('13:05')).toBe('1:05 PM');
  });
});

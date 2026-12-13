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

import { describe, expect, it } from 'vitest';
import type { MobileBooking } from '@/data/mappers';
import { alertId, checkoutAt, DEFAULT_ALERTS, guestFormAlert, newBookingAlert, newFromOthers, parseLocal, planAlerts } from './plan';

const b = (over: Partial<MobileBooking>): MobileBooking =>
  ({ id: 'b1', guestName: 'Asha Patil', mobile: '9876543210', roomNos: ['201'], checkIn: '2026-12-11T14:00', days: 2, isReservation: true, ...over }) as MobileBooking;

// Thursday 10 Dec 2026, 9 PM local.
const now = new Date(2026, 11, 10, 21, 0);

describe('alert planning', () => {
  it('parses local times and works out checkout at the check-in time', () => {
    expect(parseLocal('2026-12-11T14:00')).toEqual(new Date(2026, 11, 11, 14, 0));
    expect(parseLocal('2026-12-11')).toEqual(new Date(2026, 11, 11, 12, 0));
    expect(parseLocal('')).toBeNull();
    expect(checkoutAt({ checkIn: '2026-12-30T11:30', days: 3 })).toEqual(new Date(2027, 0, 2, 11, 30));
  });

  it('plans an arrival an hour early, a checkout when due, and the 8 AM summary', () => {
    const plan = planAlerts(
      [b({}), b({ id: 'b2', guestName: 'Ravi', roomNos: ['101', '102'], checkIn: '2026-12-09T12:00', days: 2, isReservation: false })],
      now,
    );
    expect(plan.map((a) => [a.kind, a.at.toString()])).toEqual([
      ['summary', new Date(2026, 11, 11, 8, 0).toString()],
      ['checkout', new Date(2026, 11, 11, 12, 0).toString()],
      ['arrival', new Date(2026, 11, 11, 13, 0).toString()],
    ]);
    expect(plan[0].body).toBe('1 arrival · 1 checkout');
    expect(plan[1].title).toBe('Checkout due: Room 101, 102');
    expect(plan[2].title).toBe('Arriving at 2:00 PM: Asha Patil');
    expect(plan[2].body).toBe('Room 201 · 2 nights · 9876543210');
  });

  it('skips the past, far future and switched-off kinds', () => {
    expect(planAlerts([b({ checkIn: '2026-12-10T21:30' })], now)).toEqual([]); // alert time already passed
    expect(planAlerts([b({ checkIn: '2026-12-30T12:00' })], now)).toEqual([]); // beyond 7 days
    const off = planAlerts([b({})], now, { ...DEFAULT_ALERTS, arrival: false, summary: false });
    expect(off).toEqual([]);
  });

  it('gives each alert a stable positive id', () => {
    expect(alertId('arrival:b1')).toBe(alertId('arrival:b1'));
    expect(alertId('arrival:b1')).not.toBe(alertId('arrival:b2'));
    expect(alertId('x')).toBeGreaterThan(0);
    expect(alertId('x')).toBeLessThan(2 ** 31);
  });

  it('announces only bookings other devices made since the last look', () => {
    const list = [b({ id: 'a', device: 'phone-1' }), b({ id: 'c', device: 'desktop-9' }), b({ id: 'd', device: 'desktop-9' })];
    expect(newFromOthers(list, null, 'phone-1')).toEqual([]); // first run only remembers
    expect(newFromOthers(list, new Set(['d']), 'phone-1').map((x) => x.id)).toEqual(['c']);
    expect(newBookingAlert(list[1], now).title).toBe('New reservation: Asha Patil');
    expect(guestFormAlert({ id: 'f', booking_id: 'c', room_nos: ['201'], data: { guest_name: 'Asha' } }, now).title).toBe('Guest form filled: Asha');
  });
});

describe('checkout-first alerts', () => {
  it('reminds at 9, 12, 3, 6 and 9 until the arrival day ends, only while the guest is not out', () => {
    // Friday 11 Dec, 2:42 PM. Omkar was due out today; Sunil arrives tomorrow.
    const at = new Date(2026, 11, 11, 14, 42);
    const omkar = b({ id: 'o', guestName: 'Omkar', roomNos: ['207'], checkIn: '2026-12-10T10:00', days: 1, isReservation: false });
    const sunil = b({ id: 's', guestName: 'Sunil', roomNos: ['207'], checkIn: '2026-12-12T14:00', days: 1, isReservation: true });
    const only = { arrival: false, checkout: false, summary: false, newBooking: false, guestForm: false, clash: true, request: false };
    const plan = planAlerts([omkar, sunil], at, only);
    expect(plan.map((a) => `${a.at.getDate()} ${a.at.getHours()}`)).toEqual(['11 15', '11 18', '11 21', '12 9', '12 12', '12 15', '12 18', '12 21']);
    expect(plan[0].title).toBe('Room 207: check out Omkar first');
    expect(plan[0].body).toBe('Omkar is not checked out. Sunil arrives tomorrow, 2:00 PM.');
    // Checked out (no longer an open booking): nothing to remind.
    expect(planAlerts([sunil], at, only)).toEqual([]);
  });
});


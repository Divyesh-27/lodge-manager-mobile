import { describe, expect, it } from 'vitest';
import { bookingFieldsFromRequest, defaultRequestCheckIn, paymentRequestMessage, requestMessage, requirementsLine } from './bookingRequest';
import { applyFormToRow } from './guestForm';
import type { BookingRow } from './cloudRows';

describe('Reserve booking v2 (14 Dec 2026)', () => {
  it('turns the guest answers into booking fields', () => {
    const f = bookingFieldsFromRequest({ guest_name: 'A', adults: '2', children: '1', car_no: 'mh26 ab 1', address: ' Pune ' });
    expect(f).toMatchObject({ adults: 2, children: 1, persons: '3', carNo: 'MH26 AB 1', address: 'Pune' });
    expect(bookingFieldsFromRequest({ persons: '4' })).toMatchObject({ adults: 4, children: 0, persons: '4' });
  });
  it('has no requirements line for a v2 request', () => {
    expect(requirementsLine({ guest_name: 'A', adults: '2' })).toBe('');
    expect(requirementsLine({ room_type: 'AC', rooms_needed: '1' })).toContain('AC');
  });
  it('defaults the check-in to tomorrow noon', () => {
    expect(defaultRequestCheckIn(new Date(2026, 11, 31, 22, 0))).toBe('2027-01-01T12:00');
  });
  it('puts the policy in bold in the messages', () => {
    expect(requestMessage('Ravi Patil', '', 'L')).toContain('*Booking will be confirmed after the advance payment only.*\n*No refund on cancellation.*');
    const m = paymentRequestMessage('Ravi', 'Hotel', { room_nos: ['101'], check_in: '2026-12-20T12:00', days: 2, total: 2000, advance_due: 1000 }, '2026-12-14T15:00:00Z', 'L');
    expect(m).toContain('*No refund on cancellation.*');
  });
  it('applies adults and children from a guest form', () => {
    const row = { id: 'b1', persons: '1', guest_name: 'X' } as unknown as BookingRow;
    const next = applyFormToRow(row, { adults: '2', children: '2', persons: '4' }, 'f1');
    expect(next).toMatchObject({ adults: 2, children: 2, persons: '4' });
    expect(applyFormToRow(row, { persons: '3' }, 'f1').persons).toBe('3');
  });
});

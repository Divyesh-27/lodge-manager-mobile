import { describe, expect, it } from 'vitest';
import type { BookingRow } from './cloudRows';
import {
  applyFormToRow,
  formAnswers,
  formDeadline,
  formIsLive,
  formLink,
  formMessage,
  formStatusText,
  formsForBooking,
  latestForm,
  newFormToken,
  type GuestFormRow,
} from './guestForm';

const form = (over: Partial<GuestFormRow> = {}): GuestFormRow => ({
  id: 'f1',
  token: 't'.repeat(43),
  booking_id: 'b1',
  hotel_name: 'Hotel Mauli',
  room_nos: ['201'],
  check_in: '2026-12-09T12:00',
  days: 1,
  prefill: {},
  status: 'pending',
  opened_at: null,
  first_input_at: null,
  submitted_at: null,
  applied_at: null,
  data: null,
  photo_paths: [],
  photos_archived_at: null,
  created_at: '2026-12-08T10:00:00.000Z',
  updated_at: '2026-12-08T10:00:00.000Z',
  device: null,
  source: 'mobile',
  ...over,
});

describe('guest form link', () => {
  it('makes a 43-character url-safe token', () => {
    const t = newFormToken(new Uint8Array(32).fill(255));
    expect(t).toHaveLength(43);
    expect(t).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(newFormToken()).not.toBe(newFormToken());
  });

  it('puts the token after # and in the message', () => {
    const link = formLink('abc');
    expect(link).toBe('https://divyesh-27.github.io/lodge-manager-releases/#t=abc');
    const msg = formMessage('Asha Patil', 'Hotel Mauli', link);
    expect(msg).toContain('Namaste Asha');
    expect(msg).toContain(link);
  });
});

describe('guest form timing', () => {
  it('follows the server rule: 24 h unopened, 5 min opened, 30 min once typing', () => {
    expect(formDeadline(form()).toISOString()).toBe('2026-12-09T10:00:00.000Z');
    expect(formDeadline(form({ opened_at: '2026-12-08T11:00:00.000Z' })).toISOString()).toBe('2026-12-08T11:05:00.000Z');
    expect(
      formDeadline(form({ opened_at: '2026-12-08T11:00:00.000Z', first_input_at: '2026-12-08T11:02:00.000Z' })).toISOString(),
    ).toBe('2026-12-08T11:32:00.000Z');
  });

  it('describes each stage', () => {
    const now = new Date('2026-12-08T11:03:00.000Z');
    expect(formStatusText(form(), now)).toMatch(/waiting/);
    expect(formStatusText(form({ opened_at: '2026-12-08T11:00:00.000Z' }), now)).toMatch(/opened/);
    expect(formStatusText(form({ opened_at: '2026-12-08T10:00:00.000Z' }), now)).toMatch(/expired/);
    expect(formStatusText(form({ status: 'submitted' }), now)).toMatch(/check and apply/);
    expect(formIsLive(form({ opened_at: '2026-12-08T11:00:00.000Z' }), now)).toBe(true);
    expect(formIsLive(form({ status: 'submitted' }), now)).toBe(false);
  });

  it('picks the newest form of a booking', () => {
    const a = form({ id: 'a', created_at: '2026-12-08T09:00:00.000Z' });
    const b = form({ id: 'b', created_at: '2026-12-08T10:30:00.000Z' });
    const other = form({ id: 'c', booking_id: 'x', created_at: '2026-12-08T12:00:00.000Z' });
    expect(latestForm([a, b, other], 'b1')?.id).toBe('b');
    expect(latestForm([other], 'b1')).toBeNull();
  });
});

describe('forms of a booking', () => {
  it('keeps showing the filled form when a newer link was sent', () => {
    const filled = form({ id: 'f', status: 'applied', created_at: '2026-12-08T10:00:00.000Z' });
    const newer = form({ id: 'n', status: 'revoked', created_at: '2026-12-08T11:00:00.000Z' });
    const r = formsForBooking([newer, filled], 'b1');
    expect(r.filled?.id).toBe('f');
    expect(r.link?.id).toBe('n');
    expect(formsForBooking([], 'b1')).toEqual({ filled: null, link: null });
  });
});

describe('applying a form', () => {
  const row = {
    id: 'b1',
    guest_name: 'Asha',
    mobile: '9876543210',
    address: 'Old address',
    advance_total: 500,
    room_nos: ['201'],
    customer_gstin: null,
    car_no: null,
  } as unknown as BookingRow;

  it('fills the guest fields, keeps blanks, never touches money or rooms', () => {
    const next = applyFormToRow(row, { guest_name: 'Asha Patil', address: ' ', car_no: 'mh26 ab 1234', customer_gstin: '27abcde1234f1z5' }, 'f1');
    expect(next.guest_name).toBe('Asha Patil');
    expect(next.address).toBe('Old address');
    expect(next.mobile).toBe('9876543210');
    expect(next.car_no).toBe('MH26 AB 1234');
    expect(next.customer_gstin).toBe('27ABCDE1234F1Z5');
    expect(next.advance_total).toBe(500);
    expect(next.room_nos).toEqual(['201']);
    expect(next.guest_submission_id).toBe('f1');
  });

  it('lists answers in form order without blanks', () => {
    expect(formAnswers({ mobile: '1', guest_name: 'A', address: '' }).map((a) => a.label)).toEqual(['Name', 'Mobile']);
    expect(formAnswers(null)).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_INVOICE_SETTINGS } from '@/types';
import type { BookingRow, RoomRow } from './cloudRows';
import { billLabel, bookingFromRow, historyFromRow, invoiceSettingsFromRow, roomFromRow, snapshotFromRow } from './mappers';
import { deriveData } from './derive';

/** A bookings row exactly as the desktop's pushBookingToCloud writes it (snake_case). */
export const desktopRow = (p: Partial<BookingRow> = {}): BookingRow => ({
  id: 'b1',
  status: 'RESERVED',
  bill_no: 7,
  bill_date: '2026-11-13',
  guest_name: 'Asha Patil',
  mobile: '9876543210',
  address: 'Nanded',
  persons: '2',
  other_persons: 'Ravi',
  age: '34',
  occupation: 'Business',
  identity_proof_type: 'Driving Licence',
  coming_from: 'Pune',
  going_to: 'Mahur',
  car_no: 'MH20AB1234',
  car_model: 'Swift',
  check_in: '2026-11-20T12:00',
  check_out: null,
  checkout_date: null,
  days: '3',
  room_nos: ['101', '102'],
  room_rates: { '101': 2200, '102': 1600 },
  rate_mode: 'diwali',
  rate_mode_name: 'Diwali',
  advance_total: '500',
  advance_payments: [{ receiptId: 'ADV-20261113-7-1', date: '2026-11-13', amount: 500, payMode: 'UPI' }],
  pay_mode: 'UPI',
  extras: [{ desc: 'Extra Bed', amt: 300 }],
  discount: 100,
  discount_note: '',
  discount_reason: 'Corporate',
  show_discount_on_invoice: true,
  enable_gst_invoice: null,
  customer_gstin: null,
  gst_rate: null,
  cgst_amount: null,
  sgst_amount: null,
  total_gst: null,
  grand_total_with_gst: null,
  final_amount: null,
  total_paid: null,
  identity_proof_url: 'bookings/b1/id.jpg',
  digital_signature_url: null,
  guest_submission_id: null,
  updated_at: '2026-11-13T10:00:00Z',
  version: 3,
  source: 'desktop',
  ...p,
});

describe('bookingFromRow (matches desktop realtimeSync mapping)', () => {
  it('maps every field and coerces numbers', () => {
    const b = bookingFromRow(desktopRow());
    expect(b).toMatchObject({
      id: 'b1',
      billNo: 7,
      guestName: 'Asha Patil',
      coming: 'Pune',
      going: 'Mahur',
      days: 3,
      roomNos: ['101', '102'],
      advance: 500,
      isReservation: true,
      discount: 100,
      version: 3,
      source: 'desktop',
      identityProofUrl: 'bookings/b1/id.jpg',
    });
    expect(b.advancePayments).toHaveLength(1);
    expect(b.extras[0]).toEqual({ desc: 'Extra Bed', amt: 300 });
  });
  it('applies the desktop defaults for blank fields', () => {
    const b = bookingFromRow(desktopRow({ guest_name: null, persons: null, pay_mode: null, days: null, room_nos: null, status: 'CHECKED_IN' }));
    expect(b).toMatchObject({ guestName: 'Guest', persons: '1', payMode: 'Cash', days: 1, roomNos: [], isReservation: false });
  });
  it('history rows carry checkout, final and paid', () => {
    const h = historyFromRow(desktopRow({ status: 'COMPLETED', check_out: '2026-11-23T11:00', final_amount: '4200', total_paid: 4200 }));
    expect(h).toMatchObject({ checkoutDate: '2026-11-23T11:00', finalAmount: 4200, totalPaid: 4200, isReservation: false });
  });
  it('reads the contract columns when present', () => {
    const b = bookingFromRow(desktopRow({ bill_prefix: 'M', id_pending: true, created_by: 'u1' }));
    expect(b).toMatchObject({ billPrefix: 'M', idPending: true, createdBy: 'u1' });
    expect(bookingFromRow(desktopRow()).billPrefix).toBeUndefined();
  });
});

describe('snapshotFromRow', () => {
  it('builds the locked-rate snapshot', () => {
    expect(snapshotFromRow(desktopRow())).toMatchObject({ modeId: 'diwali', modeName: 'Diwali', rates: { '101': 2200, '102': 1600 } });
  });
  it('is null when the desktop has not filled room_rates', () => {
    expect(snapshotFromRow(desktopRow({ room_rates: null }))).toBeNull();
    expect(snapshotFromRow(desktopRow({ room_rates: {} }))).toBeNull();
  });
});

describe('roomFromRow / invoiceSettingsFromRow', () => {
  it('maps a room with defaults', () => {
    const row: RoomRow = { id: '101', room_no: '101', category: null, bed_type: null, rent: '1600', room_name: null, room_type: null, floor: null, description: null };
    expect(roomFromRow(row)).toMatchObject({ roomNo: '101', category: 'AC', bedType: 'Double Bed', rent: 1600 });
  });
  it('falls back to the desktop defaults', () => {
    expect(invoiceSettingsFromRow(undefined)).toBe(DEFAULT_INVOICE_SETTINGS);
    const s = invoiceSettingsFromRow({ id: 'default-settings', gst_enabled: false, slab2_gst: 12 } as never);
    expect(s.gst_enabled).toBe(false);
    expect(s.slab2_gst).toBe(12);
    expect(s.slab1_limit).toBe(1000);
  });
});

describe('billLabel', () => {
  it('prefixes phone bills and leaves desktop bills plain', () => {
    expect(billLabel({ billNo: 7, billPrefix: 'M' })).toBe('M-7');
    expect(billLabel({ billNo: 7 })).toBe('7');
    expect(billLabel({ billNo: 0 })).toBe('');
  });
});

describe('deriveData', () => {
  it('splits bookings and history, collects snapshots and statuses', () => {
    const d = deriveData({
      rooms: [{ id: '102', room_no: '102', category: 'AC', bed_type: 'Double Bed', rent: 1600, room_name: null, room_type: null, floor: null, description: null },
              { id: '101', room_no: '101', category: 'AC', bed_type: 'Double Bed', rent: 1600, room_name: null, room_type: null, floor: null, description: null }],
      room_statuses: [{ id: '101', room_no: '101', status: 'Cleaning' }, { id: '102', room_no: '102', status: 'available' }],
      bookings: [desktopRow(), desktopRow({ id: 'h1', status: 'COMPLETED', check_out: '2026-11-10T11:00', room_rates: null })],
    });
    expect(d.rooms.map((r) => r.roomNo)).toEqual(['101', '102']);
    expect(d.roomStatus).toEqual({ '101': 'cleaning' });
    expect(d.bookings.map((b) => b.id)).toEqual(['b1']);
    expect(d.history.map((h) => h.id)).toEqual(['h1']);
    expect(Object.keys(d.bookingRateSnapshots)).toEqual(['b1']);
  });
  it('rate modes are null while the table is missing, active mode read when present', () => {
    expect(deriveData({}, new Set(['rate_modes'])).rateModes).toBeNull();
    const d = deriveData({
      rate_modes: [{ id: 'normal', name: 'Normal', is_active: false, sort_order: 0 }, { id: 'summer', name: 'Summer', is_active: true, sort_order: 1 }],
      room_mode_rates: [{ id: 'summer:101', mode_id: 'summer', room_no: '101', rate: '1900' }, { id: 'summer:102', mode_id: 'summer', room_no: '102', rate: 0 }],
    });
    expect(d.rateModes?.map((m) => m.id)).toEqual(['normal', 'summer']);
    expect(d.activeRateModeId).toBe('summer');
    expect(d.roomModeRates).toEqual({ summer: { '101': 1900 } });
  });
});

import { describe, expect, it } from 'vitest';
import { buildAdvanceReceipt, receiptFileName, receiptMoney, type ReceiptBooking } from './advanceReceipt';

const booking = (p: Partial<ReceiptBooking> = {}): ReceiptBooking => ({
  id: 'b1',
  guestName: 'Asha Patil',
  mobile: '9876543210',
  roomNos: ['101', '102'],
  persons: '2',
  checkIn: '2026-11-20T12:00',
  days: 3,
  advancePayments: [
    { receiptId: 'ADV-20261113-M-7-1', date: '2026-11-13T09:30', amount: 500, payMode: 'UPI' },
    { receiptId: 'ADV-20261113-M-7-2', date: '2026-11-14T17:05', amount: 1000.5, payMode: 'Cash' },
  ],
  ...p,
});
const snapshot = { modeId: 'normal', modeName: 'Normal', rates: { '101': 2200, '102': 1600 }, created_at: '' };
const settings = { gst_enabled: true, gst_number: '27ABCDE1234F1Z5', show_gstin_advance: true };

describe('buildAdvanceReceipt', () => {
  it('matches the desktop maths: rates x nights, minus advance paid', () => {
    const r = buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-1', snapshot, settings);
    expect(r.roomTotal).toBe(11400); // (2200 + 1600) x 3
    expect(r.amount).toBe(500);
    expect(r.totalAdvancePaid).toBe(500);
    expect(r.balance).toBe(10900);
    expect(r.payMode).toBe('UPI');
    expect(r.roomNos).toBe('101, 102');
  });

  it('counts payments up to and including this one, so old receipts reprint unchanged', () => {
    const r = buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-2', snapshot, settings);
    expect(r.amount).toBe(1000.5);
    expect(r.totalAdvancePaid).toBe(1500.5);
    expect(r.balance).toBe(9899.5);
  });

  it('shows dates as DD-MM-YYYY with a 12-hour time', () => {
    const r = buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-2', snapshot, settings);
    expect(r.date).toBe('14-11-2026, 5:05 PM');
    expect(r.checkIn).toBe('20-11-2026, 12:00 PM');
  });

  it('always shows the GSTIN when a number is set (18 Dec 2026)', () => {
    expect(buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-1', snapshot, settings).gstin).toBe('27ABCDE1234F1Z5');
    expect(buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-1', snapshot, { ...settings, gst_enabled: false }).gstin).toBe('27ABCDE1234F1Z5');
    expect(buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-1', snapshot, { ...settings, show_gstin_advance: false }).gstin).toBe('27ABCDE1234F1Z5');
    // Never a placeholder GSTIN.
    expect(buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-1', snapshot, { ...settings, gst_number: '  ' }).gstin).toBeNull();
  });

  it('leaves out the total and balance when the booking has no locked rates', () => {
    const r = buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-1', null, settings);
    expect(r.roomTotal).toBeNull();
    expect(r.balance).toBeNull();
    expect(r.totalAdvancePaid).toBe(500);
    // A rate missing for one room is not a total either.
    expect(buildAdvanceReceipt(booking(), 'ADV-20261113-M-7-1', { ...snapshot, rates: { '101': 2200 } }, settings).roomTotal).toBeNull();
  });

  it('refuses an unknown receipt id', () => {
    expect(() => buildAdvanceReceipt(booking(), 'nope', snapshot, settings)).toThrow(/No advance payment/);
  });
});

describe('receipt formatting', () => {
  it('writes money with two decimals and Indian grouping', () => {
    expect(receiptMoney(11400)).toBe('₹ 11,400.00');
    expect(receiptMoney(-250.5)).toBe('-₹ 250.50');
  });
  it('makes a safe file name', () => {
    expect(receiptFileName('ADV-20261113-M-7-1')).toBe('Advance-Receipt-ADV-20261113-M-7-1.pdf');
    expect(receiptFileName('ADV/1 2')).toBe('Advance-Receipt-ADV_1_2.pdf');
  });
});

describe('AC room given as Non-AC', () => {
  it('prints Non-AC in the room details, never AC', async () => {
    const { useData } = await import('@/data/store');
    useData.setState({ rooms: [{ roomNo: '201', floor: 'FIRST FLOOR', category: 'AC', bedType: 'Double Bed', rent: 1600 }] } as never);
    const b = { ...booking(), roomNos: ['201'] };
    expect(buildAdvanceReceipt(b, 'ADV-20261113-M-7-1', snapshot, settings).roomDetails).toBe('201 (First floor, AC, Double Bed)');
    expect(buildAdvanceReceipt({ ...b, discountReason: 'AC to Non AC Conversion' }, 'ADV-20261113-M-7-1', snapshot, settings).roomDetails).toBe('201 (First floor, Non-AC, Double Bed)');
  });
});

import { describe, expect, it } from 'vitest';
import type { Booking, InvoiceSettings } from '@/types';
import { DEFAULT_INVOICE_SETTINGS } from '@/types';
import { checkoutColumns, computeBill, daysBetween, defaultBillOptions, type BillContext } from './bill';

/** The desktop's slab layout: up to 1000 -> 0 %, 1001-7500 -> 5 %, 7501+ -> 18 %. */
const settings: InvoiceSettings = {
  ...DEFAULT_INVOICE_SETTINGS,
  gst_enabled: true,
  gst_number: '27ABCDE1234F1Z5',
  slab1_limit: 1000, slab1_gst: 0, slab1_cgst: 0, slab1_sgst: 0,
  slab2_from: 1001, slab2_to: 7500, slab2_gst: 5, slab2_cgst: 2.5, slab2_sgst: 2.5,
  slab3_from: 7501, slab3_gst: 18, slab3_cgst: 9, slab3_sgst: 9,
  show_gstin_final: true,
  show_breakup_final: true,
};

const booking = (p: Partial<Booking> = {}): Booking => ({
  id: 'b1', billNo: 7, billDate: '2026-12-01', guestName: 'Asha Patil', mobile: '9876543210', address: 'Nanded',
  persons: '2', age: '34', coming: '', going: '', checkIn: '2026-12-01T12:00', days: 3, roomNos: ['101', '102'],
  advance: 500, advancePayments: [{ receiptId: 'ADV-20261201-7-1', date: '2026-12-01T12:00', amount: 500, payMode: 'UPI' }],
  payMode: 'UPI', extras: [{ desc: 'Extra Bed', amt: 300 }], discount: 100,
  ...p,
});

const ctx = (p: Partial<BillContext> = {}): BillContext => ({
  rooms: [
    { roomNo: '101', category: 'AC', bedType: 'Double', rent: 2000 },
    { roomNo: '102', category: 'AC', bedType: 'Double', rent: 1500 },
  ],
  bookingRateSnapshots: { b1: { modeId: 'diwali', modeName: 'Diwali', rates: { '101': 2200, '102': 1600 }, created_at: '' } },
  invoiceSettings: settings,
  ...p,
});

const opts = (b: Booking, p = {}) => ({ ...defaultBillOptions(b, settings, '2026-12-04T10:00'), ...p });

describe('computeBill (desktop BillingModal maths)', () => {
  it('uses the locked rates, discount, 5 % slab, extras and advances', () => {
    const b = booking();
    const t = computeBill(b, opts(b), ctx());
    expect(t.dailyRent).toBe(3800); // locked 2200 + 1600, not today's 2000 + 1500
    expect(t.originalRoomTotal).toBe(11400);
    expect(t.netRoomTotal).toBe(11300);
    // per room per night 11300 / 3 / 2 = 1883.33 -> slab 2 (5 %)
    expect(t.gstInfo).toMatchObject({ gstRate: 5, cgstRate: 2.5, sgstRate: 2.5, cgstAmount: 282.5, sgstAmount: 282.5, totalGST: 565, grandTotal: 11865 });
    expect(t.extrasTotal).toBe(300);
    expect(t.extrasLabel).toBe('Extra Bed');
    expect(t.totalAmount).toBe(12165);
    expect(t.totalAdvancePaid).toBe(500);
    expect(t.remaining).toBe(11665);
    expect(t.showBreakupFinal).toBe(true);
    expect(t.showGstin).toBe(true);
  });

  it('charges no GST when the GST invoice is switched off', () => {
    const b = booking();
    const t = computeBill(b, opts(b, { enableGstInvoice: false }), ctx());
    expect(t.gstInfo.totalGST).toBe(0);
    expect(t.totalAmount).toBe(11600); // 11300 + 300 extras
    expect(t.showBreakupFinal).toBe(false);
    expect(t.showGstin).toBe(false);
  });

  it('applies 0 % up to the slab 1 limit and 18 % above slab 3, rounding like the desktop', () => {
    const cheap = booking({ roomNos: ['101'], days: 2, discount: 0, extras: [] });
    const lowCtx = ctx({ bookingRateSnapshots: { b1: { modeId: 'n', modeName: 'N', rates: { '101': 900 }, created_at: '' } } });
    expect(computeBill(cheap, opts(cheap), lowCtx).gstInfo).toMatchObject({ gstRate: 0, totalGST: 0, grandTotal: 1800 });

    const lux = booking({ roomNos: ['101'], days: 1, discount: 0, extras: [], advancePayments: [], advance: 0 });
    const luxCtx = ctx({ bookingRateSnapshots: { b1: { modeId: 'n', modeName: 'N', rates: { '101': 8333.33 }, created_at: '' } } });
    const t = computeBill(lux, opts(lux), luxCtx);
    // 8333.33 * 9 % = 749.9997 -> 750.00 each, round2 like the desktop
    expect(t.gstInfo).toMatchObject({ gstRate: 18, cgstAmount: 750, sgstAmount: 750, totalGST: 1500, grandTotal: 9833.33 });
    expect(t.remaining).toBe(9833.33);
  });

  it('keeps GST already stored on the booking instead of recomputing it', () => {
    const b = booking({ gst_rate: 12, cgst_amount: 600, sgst_amount: 600, total_gst: 1200, grand_total_with_gst: 12500 });
    const t = computeBill(b, opts(b), ctx());
    expect(t.gstInfo).toMatchObject({ gstRate: 12, cgstRate: 6, sgstRate: 6, totalGST: 1200, grandTotal: 12500 });
    expect(t.totalAmount).toBe(12800);
  });

  it("falls back to each room's Normal rate when the booking has no locked rates", () => {
    const b = booking();
    expect(computeBill(b, opts(b), ctx({ bookingRateSnapshots: {} })).dailyRent).toBe(3500);
  });

  it('follows the GST setting: off means no breakup and no GSTIN, and no GSTIN when none is set', () => {
    const b = booking();
    const off = computeBill(b, opts(b), ctx({ invoiceSettings: { ...settings, gst_enabled: false } }));
    expect(off.gstInfo.totalGST).toBe(0);
    expect(off.showBreakupFinal).toBe(false);
    expect(computeBill(b, opts(b), ctx({ invoiceSettings: { ...settings, gst_number: '' } })).showGstin).toBe(false);
  });

  it('counts advances from the payment list, or the total when there is no list', () => {
    const b = booking({ advancePayments: [], advance: 750 });
    expect(computeBill(b, opts(b), ctx()).totalAdvancePaid).toBe(750);
  });
});

describe('defaultBillOptions', () => {
  it("starts from the booking's own choices, like BillingModal, with GST ON at checkout", () => {
    const o = defaultBillOptions(booking({ enableGstInvoice: false, showDiscountOnInvoice: false, discountReason: 'Corporate Discount' }), settings, '2026-12-04T10:00');
    expect(o).toMatchObject({ checkInTime: '2026-12-01T12:00', checkOutTime: '2026-12-04T10:00', days: 3, enableGstInvoice: true, showDiscountOnInvoice: false, discountReason: 'Corporate Discount' });
    // A finished bill keeps what it was printed with.
    const done = { ...booking({ enableGstInvoice: false }), checkoutDate: '2026-12-04T10:00:00', finalAmount: 0, totalPaid: 0 };
    expect(defaultBillOptions(done, settings, '2026-12-20T10:00').enableGstInvoice).toBe(false);
    expect(defaultBillOptions(booking(), settings, '2026-12-04T10:00')).toMatchObject({ enableGstInvoice: true, showDiscountOnInvoice: true, discountReason: 'Normal Discount' });
  });

  it('reads a UTC check-in as local time (IST)', () => {
    expect(defaultBillOptions(booking({ checkIn: '2026-12-01T06:30:00.000Z' }), settings, 'x').checkInTime).toBe('2026-12-01T12:00');
  });
});

describe('daysBetween', () => {
  it('rounds part days up, at least one night, and ignores check-out before check-in', () => {
    expect(daysBetween('2026-12-01T12:00', '2026-12-04T10:00')).toBe(3);
    expect(daysBetween('2026-12-01T12:00', '2026-12-04T13:00')).toBe(4);
    expect(daysBetween('2026-12-01T12:00', '2026-12-01T18:00')).toBe(1);
    expect(daysBetween('2026-12-04T12:00', '2026-12-01T12:00')).toBeNull();
  });
});

describe('checkoutColumns', () => {
  it('writes what the desktop pushes for a checked-out booking', () => {
    const b = booking();
    const o = opts(b);
    const cols = checkoutColumns(o, computeBill(b, o, ctx()), new Date('2026-12-04T04:30:00Z'));
    expect(cols).toEqual({
      status: 'COMPLETED',
      check_in: '2026-12-01T06:30:00.000Z',
      check_out: '2026-12-04T04:30:00.000Z',
      days: 3,
      final_amount: 12165,
      total_paid: 12165,
      enable_gst_invoice: true,
      show_discount_on_invoice: true,
      discount_reason: 'Normal Discount',
      gst_rate: 5,
      cgst_amount: 282.5,
      sgst_amount: 282.5,
      total_gst: 565,
      grand_total_with_gst: 12165,
    });
  });
});

describe('computeBill with weekend nights', () => {
  it('bills each night at its own price', () => {
    // Fri 4 Dec to Mon 7 Dec: Fri at 3800, Sat and Sun at 4800.
    const b = booking({ checkIn: '2026-12-04T12:00', discount: 0, extras: [] });
    const c = ctx({
      bookingRateSnapshots: {
        b1: {
          modeId: 'diwali',
          modeName: 'Diwali',
          rates: { '101': 2200, '102': 1600 },
          nights: { '2026-12-05': { '101': 2700, '102': 2100 }, '2026-12-06': { '101': 2700, '102': 2100 } },
          created_at: '',
        },
      },
    });
    const t = computeBill(b, opts(b, { days: 3 }), c);
    expect(t.originalRoomTotal).toBeCloseTo(13400, 9);
    expect(t.gstInfo.baseRent).toBeCloseTo(13400, 9);
    expect(t.gstInfo.totalGST).toBe(670); // 5 % slab: 13400 / 3 / 2 = 2233.33 per room-night
  });
});


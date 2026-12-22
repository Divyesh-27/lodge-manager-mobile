import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Booking, InvoiceSettings } from '@/types';
import { DEFAULT_INVOICE_SETTINGS } from '@/types';
import { computeBill, defaultBillOptions } from '@/billing/bill';
import { renderBillPdf } from './billPdf';
import { buildAdvanceReceipt } from './advanceReceipt';
import { renderAdvanceReceiptPdf } from './receiptPdf';

const asset = (name: string) => readFileSync(join(__dirname, 'assets', name)).toString('base64');
const assets = { interRegular: asset('Inter-Regular.ttf'), interBold: asset('Inter-Bold.ttf'), logoPng: null };
const settings: InvoiceSettings = { ...DEFAULT_INVOICE_SETTINGS, gst_enabled: true, gst_number: '27ABCDE1234F1Z5', show_breakup_final: false };

// Room 209 on 22-12-2026: custom rate 2500 a night, 2 nights, given as Non-AC for 1600 off.
const b: Booking = {
  id: 'b209', billNo: 9, billDate: '2026-12-22', guestName: 'Guest', mobile: '9876543210', address: '', occupation: '',
  persons: '2', otherPersons: '', age: '', coming: '', going: '', checkIn: '2026-12-22T15:00', days: 2, roomNos: ['209'],
  advance: 3400, advancePayments: [{ receiptId: 'ADV-1', date: '2026-12-20T20:00', amount: 3400, payMode: 'UPI' }],
  payMode: 'UPI', extras: [], discount: 1600, discountReason: 'AC to Non AC Conversion', showDiscountOnInvoice: true,
};
const snapshot = { modeId: 'c', modeName: 'Custom', rates: { '209': 2500 }, created_at: '' };
const ctx = { rooms: [], bookingRateSnapshots: { b209: snapshot }, invoiceSettings: settings };
const out = process.env.PDF_OUT;

describe('AC to Non-AC discount on paper (room 209)', { timeout: 30_000 }, () => {
  it('advance receipt: 5000 - 1600 = 3400 shown; hidden = 3400 total; balance 0 either way', async () => {
    const on = buildAdvanceReceipt(b, 'ADV-1', snapshot, settings);
    expect([on.roomTotal, on.discount, on.balance]).toEqual([5000, 1600, 0]);
    const off = buildAdvanceReceipt({ ...b, showDiscountOnInvoice: false }, 'ADV-1', snapshot, settings);
    expect([off.roomTotal, off.discount, off.balance]).toEqual([3400, 0, 0]);
    if (out) {
      writeFileSync(join(out, 'receipt-on.pdf'), Buffer.from(await renderAdvanceReceiptPdf(on, assets)));
      writeFileSync(join(out, 'receipt-off.pdf'), Buffer.from(await renderAdvanceReceiptPdf(off, assets)));
    }
  });

  it('advance receipt: extra charges are listed and added to the balance', async () => {
    const r = buildAdvanceReceipt({ ...b, adults: 2, children: 1, extras: [{ desc: 'Extra bed', amt: 300 }, { desc: 'Hot water and breakfast for the whole family', amt: 250 }] }, 'ADV-1', snapshot, settings);
    expect([r.persons, r.days]).toEqual(['3 (2 adults, 1 child)', '2 days']);
    // 5000 - 1600 + 550 - 3400 paid
    expect([r.estimatedTotal, r.balance]).toEqual([3950, 550]);
    const buf = await renderAdvanceReceiptPdf(r, assets);
    if (out) writeFileSync(join(out, 'receipt-extras.pdf'), Buffer.from(buf));
    const opts = { ...defaultBillOptions({ ...b, extras: r.extras }, settings, '2026-12-24T10:00') };
    const bb = { ...b, adults: 2, children: 1, extras: r.extras };
    const t = computeBill(bb, opts, ctx);
    if (out) writeFileSync(join(out, 'bill-extras.pdf'), Buffer.from(await renderBillPdf({ booking: bb, billNo: 'M-9', opts, totals: t, gstin: settings.gst_number }, assets)));
  });

  it('final bill: discount shown or the room reads 1700 a night', async () => {
    for (const show of [true, false]) {
      const opts = { ...defaultBillOptions(b, settings, '2026-12-24T10:00'), showDiscountOnInvoice: show, enableGstInvoice: false };
      const t = computeBill(b, opts, ctx);
      expect(t.originalRoomTotal).toBe(5000);
      expect(t.netRoomTotal).toBe(3400);
      const buf = await renderBillPdf({ booking: b, billNo: 'M-9', opts, totals: t, gstin: settings.gst_number }, assets);
      if (out) writeFileSync(join(out, `bill-${show ? 'on' : 'off'}.pdf`), Buffer.from(buf));
    }
  });
});

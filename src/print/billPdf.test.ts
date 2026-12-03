import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Booking, InvoiceSettings } from '@/types';
import { DEFAULT_INVOICE_SETTINGS } from '@/types';
import { computeBill, defaultBillOptions } from '@/billing/bill';
import { billFileName, renderBillPdf } from './billPdf';

const asset = (name: string) => readFileSync(join(__dirname, 'assets', name)).toString('base64');
const assets = { interRegular: asset('Inter-Regular.ttf'), interBold: asset('Inter-Bold.ttf'), logoPng: `data:image/png;base64,${asset('mauli-logo.png')}` };

const settings: InvoiceSettings = {
  ...DEFAULT_INVOICE_SETTINGS, gst_enabled: true, gst_number: '27ABCDE1234F1Z5',
  slab1_limit: 1000, slab1_gst: 0, slab1_cgst: 0, slab1_sgst: 0,
  slab2_from: 1001, slab2_to: 7500, slab2_gst: 5, slab2_cgst: 2.5, slab2_sgst: 2.5,
  slab3_from: 7501, slab3_gst: 18, slab3_cgst: 9, slab3_sgst: 9, show_gstin_final: true, show_breakup_final: true,
};
const b: Booking = {
  id: 'b1', billNo: 7, billDate: '2026-12-01', guestName: 'Asha Patil', mobile: '9876543210',
  address: 'Plot 12, Shivaji Nagar, Near Bus Stand, Nanded, Maharashtra 431602', occupation: 'Business',
  persons: '2', otherPersons: 'Ravi Patil', age: '34', coming: '', going: '', checkIn: '2026-12-01T12:00', days: 3,
  roomNos: ['101', '102'], advance: 500, advancePayments: [{ receiptId: 'ADV-20261201-M-7-1', date: '2026-12-01T12:00', amount: 500, payMode: 'UPI' }],
  payMode: 'UPI', extras: [{ desc: 'Extra Bed', amt: 300 }], discount: 100, customerGstin: '27xyzab1234c1z9',
};
const ctx = { rooms: [], bookingRateSnapshots: { b1: { modeId: 'n', modeName: 'N', rates: { '101': 2200, '102': 1600 }, created_at: '' } }, invoiceSettings: settings };

describe('renderBillPdf', { timeout: 30_000 }, () => {
  it('makes a one-page A4 bill', async () => {
    const opts = { ...defaultBillOptions(b, settings, '2026-12-04T10:00'), showOtherPersons: true };
    const totals = computeBill(b, opts, ctx);
    const buf = await renderBillPdf({ booking: b, billNo: 'M-7', opts, totals, gstin: settings.gst_number }, assets);
    const text = Buffer.from(buf).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.match(/\/Type \/Page\b/g)?.length).toBe(1);
    if (process.env.RECEIPT_PDF_OUT) writeFileSync(join(process.env.RECEIPT_PDF_OUT, 'bill-sample.pdf'), Buffer.from(buf));

    const plain = { ...opts, enableGstInvoice: false, showOtherPersons: false };
    const buf2 = await renderBillPdf({ booking: b, billNo: 'M-7', opts: plain, totals: computeBill(b, plain, ctx), gstin: null }, assets);
    if (process.env.RECEIPT_PDF_OUT) writeFileSync(join(process.env.RECEIPT_PDF_OUT, 'bill-sample-nogst.pdf'), Buffer.from(buf2));
  });

  it('continues on a second page when the extras do not fit', async () => {
    const many = { ...b, extras: Array.from({ length: 30 }, (_, i) => ({ desc: `Extra item ${i + 1}`, amt: 100 })) };
    const opts = defaultBillOptions(many, settings, '2026-12-04T10:00');
    const buf = await renderBillPdf({ booking: many, billNo: 'M-7', opts, totals: computeBill(many, opts, ctx), gstin: null }, assets);
    expect(Buffer.from(buf).toString('latin1').match(/\/Type \/Page\b/g)?.length).toBe(2);
  });

  it('names the file after the bill number', () => {
    expect(billFileName('M-7')).toBe('Bill-M-7.pdf');
  });
});

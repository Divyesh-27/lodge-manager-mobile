import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAdvanceReceipt } from './advanceReceipt';
import { arrayBufferToBase64, renderAdvanceReceiptPdf } from './receiptPdf';

const asset = (name: string) => readFileSync(join(__dirname, 'assets', name)).toString('base64');
const assets = {
  interRegular: asset('Inter-Regular.ttf'),
  interBold: asset('Inter-Bold.ttf'),
  logoPng: `data:image/png;base64,${asset('mauli-logo.png')}`,
};

const receipt = buildAdvanceReceipt(
  {
    id: 'b1',
    guestName: 'Asha Patil',
    mobile: '9876543210',
    roomNos: ['101', '102'],
    persons: '2',
    checkIn: '2026-11-20T12:00',
    days: 3,
    advancePayments: [{ receiptId: 'ADV-20261113-M-7-1', date: '2026-11-13T09:30', amount: 500, payMode: 'UPI' }],
  },
  'ADV-20261113-M-7-1',
  { modeId: 'normal', modeName: 'Normal', rates: { '101': 2200, '102': 1600 }, created_at: '' },
  { gst_enabled: true, gst_number: '27ABCDE1234F1Z5', show_gstin_advance: true },
);

// Embedding two 400 KB TTFs takes a few seconds under Vitest.
describe('renderAdvanceReceiptPdf', { timeout: 30_000 }, () => {
  it('makes a one-page A4 PDF with the fonts embedded', async () => {
    const buf = await renderAdvanceReceiptPdf(receipt, assets);
    const text = Buffer.from(buf).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.match(/\/Type \/Page\b/g)?.length).toBe(1);
    expect(text).toMatch(/\/MediaBox \[0 0 595\.2\d* 841\.8\d*\]/); // A4 in points
    expect(text).toContain('Inter');
    expect(text).toContain('/Subtype /Image');
    if (process.env.RECEIPT_PDF_OUT) writeFileSync(join(process.env.RECEIPT_PDF_OUT || tmpdir(), 'receipt-sample.pdf'), Buffer.from(buf));
  });

  it('draws the rupee sign with a real glyph, not a missing-glyph box', async () => {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    doc.addFileToVFS('Inter-Regular.ttf', assets.interRegular);
    doc.addFont('Inter-Regular.ttf', 'Inter', 'normal');
    doc.setFont('Inter', 'normal');
    // A glyph the font lacks has zero width in jsPDF's metrics.
    expect(doc.getTextWidth('₹')).toBeGreaterThan(0);
  });

  it('base64-encodes large buffers', () => {
    const big = new Uint8Array(100_000).map((_, i) => i % 256);
    expect(Buffer.from(arrayBufferToBase64(big.buffer), 'base64').equals(Buffer.from(big))).toBe(true);
  });
});

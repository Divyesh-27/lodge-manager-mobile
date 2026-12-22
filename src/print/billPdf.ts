import { isConvertedToNonAc, roomsWithDetails } from '@/utils/roomLabel';
import { useData } from '@/data/store';
import { daysLabel, personsForBill } from '@/data/people';
import type { Booking, HistoryRecord } from '@/types';
import type { BillOptions, BillTotals } from '@/billing/bill';
import { formatDateTime } from '@/lib/datetime';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { receiptMoney, shortDiscountLabel } from './advanceReceipt';
import { CENTER, CONTENT_W, drawHotelHeader, labelled, MARGIN, newPdf, PAGE_W, PT, type PdfAssets } from './pdfKit';

/**
 * The final bill as an A4 PDF, laid out like the desktop's
 * BillingModal.generateBillHTML: hotel header, guest and stay details, the
 * charges table, the totals block (with the GST breakup when it is shown),
 * advances, signature, thank-you line. Money as on the phone's receipt.
 */

export interface BillDoc {
  booking: Booking | HistoryRecord;
  /** "M-7", "7", or the id's tail when there is no number (desktop). */
  billNo: string;
  opts: BillOptions;
  totals: BillTotals;
  /** The hotel GSTIN to print, or null. */
  gstin: string | null;
}

const RED: [number, number, number] = [217, 83, 79]; // the desktop's #d9534f
const m = (n: number) => receiptMoney(n);

export async function renderBillPdf(bill: BillDoc, assets: PdfAssets): Promise<ArrayBuffer> {
  const { booking: b, opts, totals: t } = bill;
  const pdf = await newPdf(assets, `Bill ${bill.billNo}`);
  const { doc, font } = pdf;
  const right = PAGE_W - MARGIN;
  const showDiscount = b.discount > 0 && opts.showDiscountOnInvoice;
  // A long list of extras can need a second page: break before running off the bottom.
  const BOTTOM = 297 - 10;
  const room = (h: number) => {
    if (y + h > BOTTOM) {
      doc.addPage();
      y = MARGIN + 6;
    }
  };

  // ---- Header ----
  let y = drawHotelHeader(pdf, assets, { logoW: 28, nameSize: 26, gstin: bill.gstin });
  y += 4;
  doc.setLineWidth(0.7);
  doc.line(MARGIN, y, right, y);
  y += 10;

  // ---- Guest (left 55 %) and bill (right 40 %) ----
  const lineH = 11 * PT * 1.6;
  const leftW = CONTENT_W * 0.55;
  const leftRows: [string, string][] = [['Guest Name:', b.guestName || '-']];
  if (b.customerGstin && b.customerGstin.trim()) leftRows.push(['GSTIN:', b.customerGstin.trim().toUpperCase()]);
  leftRows.push(['Mobile:', b.mobile || '-'], ['Address:', b.address || '-']);
  if (b.occupation) leftRows.push(['Occupation:', b.occupation]);
  leftRows.push(['No. of Persons:', personsForBill(b)]);
  // Each charge has its own row above; the totals carry one short label.
  const extrasLabel = b.extras.length === 1 && b.extras[0].desc.length <= 24 ? b.extras[0].desc : 'Extra Charges';

  let ly = y;
  for (const [label, value] of leftRows) {
    font(11, true);
    const lw = doc.getTextWidth(`${label} `);
    font(11);
    const lines = doc.splitTextToSize(value, leftW - lw) as string[];
    font(11, true);
    doc.text(`${label} `, MARGIN, ly);
    font(11);
    lines.forEach((ln, i) => doc.text(ln, MARGIN + lw, ly + i * lineH));
    ly += lines.length * lineH;
  }
  if (opts.showOtherPersons && b.otherPersons) {
    ly += 1;
    font(10, true);
    const lw = doc.getTextWidth('Other Guests: ');
    doc.text('Other Guests: ', MARGIN, ly);
    font(10);
    const lines = doc.splitTextToSize(b.otherPersons, leftW - lw) as string[];
    lines.forEach((ln, i) => doc.text(ln, MARGIN + lw, ly + i * 10 * PT * 1.5));
    ly += lines.length * 10 * PT * 1.5;
  }

  const rightRows: [string, string][] = [
    ['Bill No:', bill.billNo],
    ['Date:', formatDayLabel(opts.checkOutTime.slice(0, 10))],
    ['Check-In:', formatDateTime(opts.checkInTime)],
    ['Check-Out:', formatDateTime(opts.checkOutTime)],
    ['No. of Days:', daysLabel(opts.days)],
    ['Room No(s):', b.roomNos.join(', ')],
  ];
  rightRows.forEach(([l, v], i) => labelled(pdf, l, v, right, y + i * lineH, 'right'));
  y = Math.max(ly, y + rightRows.length * lineH) + 4;

  // Room details (floor, type, beds) always on the bill (18 Dec 2026).
  const details = roomsWithDetails(b.roomNos, useData.getState().rooms, { asNonAc: isConvertedToNonAc({ discountReason: opts.discountReason }) });
  if (details !== b.roomNos.join(', ')) {
    font(10, true);
    const lw = doc.getTextWidth('Room details: ');
    doc.text('Room details: ', MARGIN, y);
    font(10);
    const lines = doc.splitTextToSize(details, CONTENT_W - lw) as string[];
    lines.forEach((ln, i) => doc.text(ln, MARGIN + lw, y + i * 10 * PT * 1.5));
    y += lines.length * 10 * PT * 1.5 + 4;
  }

  // ---- Charges table ----
  doc.setLineWidth(0.7);
  doc.line(MARGIN, y, right, y);
  y += 6;
  font(11, true);
  doc.text('Description', MARGIN, y);
  doc.text('Amount (₹)', right, y, { align: 'right' });
  y += 3;
  doc.line(MARGIN, y, right, y);
  y += 7;
  const row = (desc: string, amount: string, color: 'black' | [number, number, number] = 'black') => {
    font(11, false, color);
    const lines = doc.splitTextToSize(desc, CONTENT_W - 40) as string[];
    room(lines.length * 11 * PT * 1.4 + 3.5);
    lines.forEach((ln, i) => doc.text(ln, MARGIN, y + i * 11 * PT * 1.4));
    doc.text(amount, right, y, { align: 'right' });
    y += lines.length * 11 * PT * 1.4 + 3.5;
  };
  // 20 Dec 2026: with the discount hidden, the room reads as the discounted rate from the start.
  const roomAmount = showDiscount ? t.originalRoomTotal : t.netRoomTotal;
  const perNight = opts.days > 0 ? roomAmount / opts.days : 0;
  const rateText = perNight > 0 ? ` @ ₹${perNight.toLocaleString("en-IN", { maximumFractionDigits: 2 })}/night` : '';
  row(`Room Rent (${b.roomNos.map((r) => `Room ${r}`).join(', ')}) - ${opts.days} Night(s)${rateText}`, roomAmount.toFixed(2));
  if (showDiscount) row(`Discount (${opts.discountReason})`, `- ${b.discount.toFixed(2)}`, RED);
  for (const e of b.extras) row(e.desc, e.amt.toFixed(2));
  y += 4;

  // ---- Totals (right half) ----
  const tx = right - CONTENT_W / 2;
  const step = 11 * PT * 1.8;
  const total = (label: string, value: string, o: { bold?: boolean; color?: [number, number, number]; size?: number } = {}) => {
    room(step);
    font(o.size ?? 11, o.bold ?? false, o.color ?? 'black');
    doc.text(label, tx, y);
    doc.text(value, right, y, { align: 'right' });
    y += step;
  };
  const rule = (w: number) => {
    doc.setLineWidth(w);
    doc.line(tx, y - step * 0.55, right, y - step * 0.55);
    y += 1;
  };

  if (t.showBreakupFinal) {
    total('Base Room Rent:', m(showDiscount ? t.originalRoomTotal : t.gstInfo.baseRent));
    if (showDiscount) total(`${shortDiscountLabel(opts.discountReason)}:`, `(-) ${m(b.discount)}`, { color: RED });
    if (t.extrasTotal > 0) total(`${extrasLabel}:`, `+ ${m(t.extrasTotal)}`);
    total(`CGST (${t.gstInfo.cgstRate}%):`, m(t.gstInfo.cgstAmount));
    total(`SGST (${t.gstInfo.sgstRate}%):`, m(t.gstInfo.sgstAmount));
    rule(0.3);
    total('Grand Total:', m(t.totalAmount), { bold: true });
  } else {
    total('Room Charges:', m(showDiscount ? t.originalRoomTotal : t.netRoomTotal));
    if (showDiscount) total(`${shortDiscountLabel(opts.discountReason)}:`, `(-) ${m(b.discount)}`, { color: RED });
    if (t.extrasTotal > 0) total(`${extrasLabel}:`, `+ ${m(t.extrasTotal)}`);
    rule(0.3);
    total('Total Amount:', m(t.totalAmount), { bold: true });
  }
  y += 2;
  total('Less: Advance Paid:', `(-) ${m(t.totalAdvancePaid)}`);
  if (t.remaining < 0) total('Refunded to Guest:', m(Math.abs(t.remaining)));
  else total('Remaining Paid:', m(t.remaining));
  y += 1;
  doc.setLineWidth(0.7);
  doc.line(tx, y - step * 0.4, right, y - step * 0.4);
  y += 3;
  total('Final Total:', m(t.totalAmount), { bold: true, size: 14 });

  // ---- Signature and thank-you ----
  room(24);
  y += 10;
  const sigW = 40;
  doc.setLineWidth(0.3);
  doc.line(right - sigW, y, right, y);
  font(10, true);
  doc.text('Manager Signature', right - sigW / 2, y + 5, { align: 'center' });
  y += 12;
  font(9, true);
  doc.text('THANK YOU FOR STAYING WITH US!', CENTER, y, { align: 'center' });

  return doc.output('arraybuffer');
}

export const billFileName = (billNo: string) => `Bill-${billNo.replace(/[^A-Za-z0-9-]/g, '_')}.pdf`;

/** The bill to print for a booking and the options/totals on screen. */
export function makeBillDoc(
  booking: Booking | HistoryRecord,
  billNo: string,
  opts: BillOptions,
  totals: BillTotals,
  gstNumber: string | null | undefined,
): BillDoc {
  return {
    booking,
    // Desktop: booking.billNo || booking.id.slice(-6); the phone keeps the M- prefix (PRD, BILL NUMBERS).
    billNo: billNo || booking.id.slice(-6),
    opts,
    totals,
    gstin: totals.showGstin ? (gstNumber ?? '').trim() || null : null,
  };
}

import { RECEIPT_FOOTNOTE, receiptMoney, type AdvanceReceipt } from './advanceReceipt';
import { CENTER, CONTENT_W, drawHotelHeader, labelled, MARGIN, newPdf, PAGE_W, PT, type PdfAssets } from './pdfKit';

export { arrayBufferToBase64 } from './pdfKit';
export type ReceiptAssets = PdfAssets;

/**
 * Draws the advance receipt as an A4 PDF, laid out like the desktop's
 * printAdvanceReceipt.ts HTML (same blocks, order and type sizes).
 */
export async function renderAdvanceReceiptPdf(r: AdvanceReceipt, assets: PdfAssets): Promise<ArrayBuffer> {
  const pdf = await newPdf(assets, `Advance Receipt ${r.receiptId}`);
  const { doc, font } = pdf;

  // ---- Header ----
  let y = drawHotelHeader(pdf, assets, { logoW: 26, nameSize: 24, gstin: r.gstin });
  font(18, true);
  y += 18 * PT + 4;
  const title = 'ADVANCE PAYMENT RECEIPT';
  doc.text(title, CENTER, y, { align: 'center' });
  const tw = doc.getTextWidth(title);
  doc.setLineWidth(0.4);
  doc.line(CENTER - tw / 2, y + 1, CENTER + tw / 2, y + 1);
  y += 5;
  doc.setLineWidth(0.7);
  doc.line(MARGIN, y, PAGE_W - MARGIN, y);
  y += 10;

  // ---- Guest (left) and receipt (right) ----
  const lineH = 11 * PT * 1.6;
  const left: [string, string][] = [
    ['Guest Name:', r.guestName],
    ['Mobile:', r.mobile],
    ['Room No(s):', r.roomNos],
    ['No. of Persons:', r.persons],
    ['No. of Days:', r.days],
  ];
  const right: [string, string][] = [
    ['Receipt No:', r.receiptId],
    ['Date:', r.date],
    ['Check-In:', r.checkIn],
  ];
  left.forEach(([l, v], i) => labelled(pdf, l, v, MARGIN, y + i * lineH, 'left'));
  right.forEach(([l, v], i) => labelled(pdf, l, v, PAGE_W - MARGIN, y + i * lineH, 'right'));
  y += Math.max(left.length, right.length) * lineH + 4;
  if (r.roomDetails) {
    const doc = pdf.doc;
    doc.setFont('Inter', 'bold');
    doc.setFontSize(10);
    const lw = doc.getTextWidth('Room details: ');
    doc.text('Room details: ', MARGIN, y);
    doc.setFont('Inter', 'normal');
    const lines = doc.splitTextToSize(r.roomDetails, CONTENT_W - lw) as string[];
    lines.forEach((ln, i) => doc.text(ln, MARGIN + lw, y + i * 10 * PT * 1.5));
    y += lines.length * 10 * PT * 1.5 + 4;
  }

  // ---- Amount table ----
  const boxTop = y;
  const pad = 5;
  font(11, true);
  y += pad + 11 * PT;
  doc.text('Description', MARGIN + pad, y);
  doc.text('Amount', PAGE_W - MARGIN - pad, y, { align: 'right' });
  y += 2.5;
  doc.setDrawColor(204);
  doc.setLineWidth(0.2);
  doc.line(MARGIN + pad, y, PAGE_W - MARGIN - pad, y);
  doc.setDrawColor(0);
  y += 7;
  font(11);
  doc.text(`Advance Payment Received (${r.payMode})`, MARGIN + pad, y);
  font(11, true);
  doc.text(receiptMoney(r.amount), PAGE_W - MARGIN - pad, y, { align: 'right' });
  y += pad;
  doc.setLineWidth(0.3);
  doc.rect(MARGIN, boxTop, CONTENT_W, y - boxTop);
  y += 10;

  // ---- Totals (right half) ----
  const tx = PAGE_W - MARGIN - CONTENT_W / 2;
  const tRight = PAGE_W - MARGIN;
  const totalLine = (label: string, value: string, bold: boolean, color: 'black' | [number, number, number] = 'black') => {
    font(11, bold, color);
    doc.text(label, tx, y);
    doc.text(value, tRight, y, { align: 'right' });
    y += 11 * PT * 1.8;
  };
  if (r.roomTotal !== null) totalLine(`Room Total (${r.days}):`, receiptMoney(r.roomTotal), false);
  if (r.roomTotal !== null && r.discount > 0) {
    totalLine(`${r.discountLabel}:`, `(-) ${receiptMoney(r.discount)}`, false, [200, 30, 30]);
  }
  for (const e of r.extras) {
    // A long description is cut so it never runs into the amount.
    const amount = `(+) ${receiptMoney(e.amt)}`;
    font(11);
    const maxW = tRight - tx - doc.getTextWidth(amount) - 4;
    let label = `${e.desc}:`;
    while (doc.getTextWidth(label) > maxW && label.length > 4) label = `${label.replace(/…?:$/, '').slice(0, -1).trimEnd()}…:`;
    totalLine(label, amount, false);
  }
  if (r.estimatedTotal !== null && (r.extras.length > 0 || r.discount > 0)) {
    doc.setDrawColor(150);
    doc.setLineWidth(0.2);
    doc.line(tx, y - 11 * PT * 1.25, tRight, y - 11 * PT * 1.25);
    doc.setDrawColor(0);
    totalLine('Estimated Total:', receiptMoney(r.estimatedTotal), true);
  }
  totalLine('Total Advance Paid:', `(-) ${receiptMoney(r.totalAdvancePaid)}`, true);
  if (r.balance !== null) {
    doc.setLineWidth(0.3);
    doc.line(tx, y - 11 * PT * 1.1, tRight, y - 11 * PT * 1.1);
    y += 1;
    totalLine('Balance Due:', receiptMoney(r.balance), false);
  }

  // ---- Signature ----
  y += 18;
  const sigW = 40;
  doc.setLineWidth(0.3);
  doc.line(tRight - sigW, y, tRight, y);
  font(10, true);
  doc.text('Manager Signature', tRight - sigW / 2, y + 5, { align: 'center' });

  // ---- Footnote ----
  y += 18;
  font(9, false, 'grey');
  doc.text(RECEIPT_FOOTNOTE, CENTER, y, { align: 'center', maxWidth: CONTENT_W });

  return doc.output('arraybuffer');
}

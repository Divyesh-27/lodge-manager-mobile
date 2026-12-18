import type { ShortSlip } from '@/data/staffPayout';
import { HOTEL } from './advanceReceipt';
import { CENTER, newPdf, PAGE_W, PT, type PdfAssets } from './pdfKit';

/**
 * The short salary slip (18 Dec 2026): the top half of an A4 sheet, big
 * clear text, the same rows as the PC's short slip. 14 mm side margins keep
 * it inside what an old office printer can print.
 */
const SIDE = 14;
const W = PAGE_W - SIDE * 2;

const rs = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const days = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} day${n === 1 ? '' : 's'}`;

export function slipRows(s: ShortSlip): [string, string, boolean?][] {
  return [
    ['Days worked', `${days(s.daysWorked)} of ${s.totalDays}`],
    ['Monthly salary', rs(s.monthlySalary)],
    [`Absent days cut (${days(s.absentDays)})`, s.absentCut > 0 ? `- ${rs(s.absentCut)}` : rs(0)],
    ['Advance taken', s.advance > 0 ? `- ${rs(s.advance)}` : rs(0)],
    [s.isPaid ? 'Amount given' : 'Amount to give', rs(s.final), true],
  ];
}

export async function renderSalarySlipPdf(s: ShortSlip, assets: PdfAssets): Promise<ArrayBuffer> {
  const pdf = await newPdf(assets, `Salary slip ${s.name}`);
  const { doc, font } = pdf;
  const top = 12;
  let y = top + 8;

  font(20, true);
  doc.text(HOTEL.name.toUpperCase(), CENTER, y + 20 * PT * 0.3, { align: 'center', maxWidth: W - 8 });
  y += 9;
  font(14);
  doc.text(s.isPaid ? 'Salary Slip' : 'Salary Slip (not paid yet)', CENTER, y, { align: 'center' });
  y += 6;

  // Name and dates between two rules.
  doc.setLineWidth(0.5);
  doc.line(SIDE + 6, y, PAGE_W - SIDE - 6, y);
  y += 7;
  font(15, true);
  doc.text(s.role ? `${s.name} (${s.role})` : s.name, SIDE + 7, y, { maxWidth: W / 2 });
  doc.text(`${s.from} to ${s.to}`, PAGE_W - SIDE - 7, y, { align: 'right' });
  y += 4;
  doc.line(SIDE + 6, y, PAGE_W - SIDE - 6, y);
  y += 8;

  // The five rows.
  doc.setLineDashPattern([1, 1], 0);
  doc.setLineWidth(0.2);
  for (const [label, value, strong] of slipRows(s)) {
    const size = strong ? 19 : 15;
    font(size, !!strong);
    doc.text(label, SIDE + 7, y);
    font(size, true);
    doc.text(value, PAGE_W - SIDE - 7, y, { align: 'right' });
    y += 3;
    if (!strong) doc.line(SIDE + 6, y, PAGE_W - SIDE - 6, y);
    y += strong ? 9 : 7.5;
  }
  doc.setLineDashPattern([], 0);

  font(14);
  if (s.isPaid) {
    const how = s.paidBy ? `Paid in ${s.paidBy === 'Cash' ? 'cash' : 'online'}` : 'Paid';
    doc.text(`${how}${s.paidOn ? ` on ${s.paidOn}` : ''}${s.slipNo && s.slipNo !== '-' ? `   ·   Slip ${s.slipNo}` : ''}`, SIDE + 7, y);
  } else {
    doc.text('Not paid yet', SIDE + 7, y);
  }
  y += 16;

  font(13);
  doc.setLineWidth(0.3);
  doc.line(SIDE + 7, y, SIDE + 67, y);
  doc.line(PAGE_W - SIDE - 67, y, PAGE_W - SIDE - 7, y);
  y += 5;
  doc.text('Worker signature', SIDE + 7, y);
  doc.text('Owner signature', PAGE_W - SIDE - 7, y, { align: 'right' });
  y += 5;

  doc.setLineWidth(0.7);
  doc.rect(SIDE, top, W, y - top);
  return doc.output('arraybuffer');
}

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShortSlip } from '@/data/staffPayout';
import { renderSalarySlipPdf, slipRows } from './salarySlipPdf';

const asset = (name: string) => readFileSync(join(__dirname, 'assets', name)).toString('base64');
const assets = { interRegular: asset('Inter-Regular.ttf'), interBold: asset('Inter-Bold.ttf'), logoPng: null };

const slip: ShortSlip = {
  slipNo: 'SLIP-2026-0004',
  name: 'Ramesh Patil',
  role: 'Room boy',
  from: '05-11-2026',
  to: '04-12-2026',
  totalDays: 30,
  daysWorked: 27.5,
  absentDays: 2.5,
  monthlySalary: 12000,
  absentCut: 1000,
  advance: 1500,
  final: 9500,
  paidBy: 'Cash',
  paidOn: '05-12-2026',
  isPaid: true,
};

describe('short salary slip PDF', () => {
  it('has only the five simple rows', () => {
    expect(slipRows(slip)).toEqual([
      ['Days worked', '27.5 days of 30'],
      ['Monthly salary', '₹12,000'],
      ['Absent days cut (2.5 days)', '- ₹1,000'],
      ['Advance taken', '- ₹1,500'],
      ['Amount given', '₹9,500', true],
    ]);
  });

  it('renders one A4 page', async () => {
    const buf = await renderSalarySlipPdf(slip, assets);
    const text = Buffer.from(buf).toString('latin1');
    expect(text.startsWith('%PDF')).toBe(true);
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
    if (process.env.WRITE_PDF) writeFileSync(process.env.WRITE_PDF, Buffer.from(buf));
  });
});

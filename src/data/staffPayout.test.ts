import { describe, expect, it } from 'vitest';
import type { AttendanceRecord, Employee, SalaryAdjustment, SalaryAdvance, SalaryPayment } from '@/types';
import { cyclesOf, payableCycle, payoutRecords, planPayout, shortSlipFromPayment, shortSlipFromPlan } from './staffPayout';

const today = '2026-12-18';
const emp: Employee = {
  id: 'e1',
  name: 'Ramesh',
  roleId: 'r1',
  shiftId: '',
  monthlySalary: 12000,
  joiningDate: '2026-10-05',
  status: 'active',
  created_at: '',
  updated_at: '',
};
const att = (date: string, status: AttendanceRecord['status']): AttendanceRecord => ({ id: `a-${date}`, employeeId: 'e1', date, status, created_at: '', updated_at: '' });
const adv = (id: string, date: string, amount: number, extra: Partial<SalaryAdvance> = {}): SalaryAdvance => ({
  id,
  employeeId: 'e1',
  amount,
  deducted_amount: 0,
  date,
  transactionDate: date,
  status: 'Open',
  kind: 'advance',
  created_at: '',
  updated_at: '',
  ...extra,
});

let n = 0;
const uuid = () => `id-${++n}`;
const now = new Date(2026, 11, 18, 10, 0, 0);
const fmt = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;

function data(over: Partial<{ attendance: AttendanceRecord[]; salaryAdvances: SalaryAdvance[]; salaryPayments: SalaryPayment[]; salaryAdjustments: SalaryAdjustment[] }> = {}) {
  return { attendance: [], salaryAdvances: [], borrows: [], salaryPayments: [], salaryAdjustments: [], ...over };
}

describe('phone salary payout (copy of the desktop payout window + executeCyclePayout)', () => {
  it('pays the oldest Due month first', () => {
    const d = data();
    const cycles = cyclesOf(emp, d, today);
    expect(cycles.map((c) => [c.startDate, c.endDate, c.status])).toEqual([
      ['2026-10-05', '2026-11-04', 'Due'],
      ['2026-11-05', '2026-12-04', 'Due'],
      ['2026-12-05', '2027-01-04', 'Running'],
    ]);
    expect(payableCycle(emp, d, today)?.startDate).toBe('2026-10-05');
  });

  it('cuts absent days (monthly / 30 each, half day = half) and the month’s advances', () => {
    const d = data({
      attendance: [att('2026-11-10', 'Absent'), att('2026-11-11', 'Absent'), att('2026-11-12', 'Half Day')],
      salaryAdvances: [adv('v1', '2026-11-20', 1500)],
      salaryPayments: [],
    });
    const cycle = cyclesOf(emp, d, today)[1];
    const plan = planPayout(emp, cycle, d, today);
    expect(plan.fin.deductionAmount).toBe(1000); // 2.5 days x 400
    expect(plan.fin.earnedAmount).toBe(11000);
    expect(plan.thisCycleAdvances).toBe(1500);
    expect(plan.fin.netPayable).toBe(9500);
  });

  it('creates the same records as the desktop: payment, settled advances, applied adjustments', () => {
    n = 0;
    const adjustments: SalaryAdjustment[] = [
      { id: 'adj1', employeeId: 'e1', amount: 200, reason: 'Bonus', type: 'manual', status: 'Open', created_at: '', updated_at: '' } as SalaryAdjustment,
    ];
    const d = data({ salaryAdvances: [adv('v1', '2026-10-20', 1000), adv('v2', '2026-11-20', 500)], salaryAdjustments: adjustments });
    const cycle = payableCycle(emp, d, today)!;
    const plan = planPayout(emp, cycle, d, today);
    expect(plan.fin.netPayable).toBe(11200); // 12000 - 1000 + 200
    const rec = payoutRecords(plan, d, { paymentRef: 'Cash', paidOn: today, uuid, now });

    expect(rec.payment).toMatchObject({
      id: 'id-1',
      employeeId: 'e1',
      month: '2026-10',
      slipNumber: 'SLIP-2026-0001',
      cycleStart: '2026-10-05',
      cycleEnd: '2026-11-04',
      cycleDays: 31,
      gross: 12000,
      advance_deducted: 1000,
      carriedForwardAdvanceIn: 0,
      carriedForwardAdvanceOut: 0,
      borrow_deducted: 0,
      adjustmentsTotal: 200,
      net_paid: 11200,
      payment_ref: 'Cash',
      paid_on: today,
      status: 'Paid',
      isFinalSettlement: false,
    });
    // Only advances dated up to the cycle end are settled.
    expect(rec.settledAdvances.map((a) => [a.id, a.status, a.payoutId, a.deducted_amount])).toEqual([['v1', 'Settled', 'id-1', 1000]]);
    expect(rec.appliedAdjustments.map((a) => [a.id, a.status, a.payoutId])).toEqual([['adj1', 'Applied', 'id-1']]);
    expect(rec.newDebt).toBeNull();
  });

  it('carries a negative payable forward as Debt, and the next month cuts it', () => {
    n = 0;
    const d = data({ salaryAdvances: [adv('v1', '2026-10-20', 13000)] });
    const cycle = payableCycle(emp, d, today)!;
    const plan = planPayout(emp, cycle, d, today);
    expect(plan.fin.payable).toBe(-1000);
    expect(plan.fin.netPayable).toBe(0);
    const rec = payoutRecords(plan, d, { paymentRef: 'Online', paidOn: today, uuid, now });
    expect(rec.newDebt).toMatchObject({ amount: 1000, kind: 'debt', status: 'Open', date: '2026-11-04', sourcePayoutId: 'id-1', reason: 'Debt carried forward from cycle #1' });

    // Next month, after this payout is stored.
    const d2 = data({ salaryAdvances: [...rec.settledAdvances, rec.newDebt!], salaryPayments: [rec.payment] });
    const next = payableCycle(emp, d2, today)!;
    expect(next.startDate).toBe('2026-11-05');
    const plan2 = planPayout(emp, next, d2, today);
    expect(plan2.debtInTotal).toBe(1000);
    expect(plan2.fin.netPayable).toBe(11000);
    const rec2 = payoutRecords(plan2, d2, { paymentRef: 'Cash', paidOn: today, uuid, now });
    expect(rec2.payment.slipNumber).toBe('SLIP-2026-0002');
    expect(rec2.settledAdvances.map((a) => a.id)).toEqual([rec.newDebt!.id]);
  });

  it('short slip: days worked, absent cut, advance, final and Cash/Online', () => {
    n = 0;
    const d = data({ attendance: [att('2026-10-10', 'Absent'), att('2026-10-11', 'Half Day')], salaryAdvances: [adv('v1', '2026-10-20', 2000)] });
    const plan = planPayout(emp, payableCycle(emp, d, today)!, d, today);
    const unpaid = shortSlipFromPlan(plan, 'Room boy', fmt);
    expect(unpaid).toMatchObject({ from: '05-10-2026', to: '04-11-2026', totalDays: 31, daysWorked: 29.5, absentDays: 1.5, absentCut: 600, advance: 2000, final: 9400, isPaid: false });

    const rec = payoutRecords(plan, d, { paymentRef: 'Online', paidOn: today, uuid, now });
    const paid = shortSlipFromPayment(rec.payment, emp, 'Room boy', fmt);
    expect(paid).toMatchObject({ slipNo: 'SLIP-2026-0001', daysWorked: 29.5, absentDays: 1.5, absentCut: 600, advance: 2000, final: 9400, paidBy: 'Online', paidOn: '18-12-2026', isPaid: true });
  });
});

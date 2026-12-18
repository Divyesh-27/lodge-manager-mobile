import { describe, expect, it } from 'vitest';
import type { AttendanceRecord, Employee, SalaryAdjustment, SalaryAdvance, SalaryPayment } from '@/types';
import { reversePayment } from '@/utils/salaryReverse';
import { cyclesOf, planPayout } from './staffPayout';

// Ambadas, 18-12-2026: month 23-11 to 22-12 marked paid on 26-11 by mistake, then
// two advances and an absence were added inside it (as corrections).
const E = 'amb';
const emp: Employee = { id: E, name: 'Ambadas', roleId: '', shiftId: '', monthlySalary: 8000, joiningDate: '2026-10-23', status: 'active', created_at: '', updated_at: '' };
const pay = (id: string, start: string, end: string, net: number, slip: string): SalaryPayment =>
  ({ id, employeeId: E, month: start.slice(0, 7), slipNumber: slip, cycleStart: start, cycleEnd: end, cycleDays: 31, salaryUsed: 8000, gross: 8000, advance_deducted: 0, borrow_deducted: 0, net_paid: net, paid_on: '2026-11-26', status: 'Paid', created_at: '', updated_at: '' }) as SalaryPayment;
const payments = [pay('p0', '2026-10-23', '2026-11-22', 0, 'SLIP-2026-0002'), pay('p1', '2026-11-23', '2026-12-22', 8000, 'SLIP-2026-0006')];
const late = (id: string, date: string, amount: number): SalaryAdvance => ({ id, employeeId: E, amount, deducted_amount: amount, date, transactionDate: date, status: 'Settled', created_at: '', updated_at: '' });
const advances = [late('v1', '2026-12-04', 3000), late('v2', '2026-12-14', 2000), { ...late('v0', '2026-11-06', 2000), payoutId: 'p0' }];
const adj = (id: string, amount: number, type: SalaryAdjustment['type']): SalaryAdjustment =>
  ({ id, employeeId: E, cycleId: `${E}_cycle_1`, amount, reason: '', type, status: 'Open', created_at: '', updated_at: '' }) as SalaryAdjustment;
const adjustments = [adj('j1', -3000, 'late_advance'), adj('j2', -2000, 'late_advance'), adj('j3', -266.67, 'auto_attendance_change')];
const attendance: AttendanceRecord[] = [{ id: 'a1', employeeId: E, date: '2026-12-07', status: 'Absent', created_at: '', updated_at: '' }];
const base = { employee: emp, payments, advances, borrows: [], adjustments, attendance, today: '2026-12-18', now: '2026-12-18T10:00:00.000Z' };

describe('undo a salary payment (shared with the PC)', () => {
  it('undoes the month, cancels its corrections and reopens its late advances', () => {
    const res = reversePayment({ ...base, paymentId: 'p1', reason: 'Marked paid by mistake' });
    if ('error' in res) throw new Error(res.error);
    expect(res.payment).toMatchObject({ id: 'p1', status: 'Reversed', reversed_reason: 'Marked paid by mistake' });
    expect(res.advances.map((a) => [a.id, a.status, a.deducted_amount])).toEqual([
      ['v1', 'Open', 0],
      ['v2', 'Open', 0],
    ]);
    expect(res.adjustments.map((a) => [a.id, a.status])).toEqual([
      ['j1', 'Voided'],
      ['j2', 'Voided'],
      ['j3', 'Voided'],
    ]);

    // After the undo the month is running again, and is worked out once:
    // 8000 - one absent day (266.67) - advances 5000 = 2733.33 on pay day.
    const data = {
      attendance,
      salaryAdvances: advances.map((a) => res.advances.find((x) => x.id === a.id) ?? a),
      borrows: [],
      salaryPayments: [payments[0], res.payment],
      salaryAdjustments: adjustments.map((a) => res.adjustments.find((x) => x.id === a.id) ?? a),
    };
    const cycles = cyclesOf(emp, data, '2026-12-18');
    expect(cycles.map((c) => [c.startDate, c.status])).toEqual([
      ['2026-10-23', 'Paid'],
      ['2026-11-23', 'Running'],
    ]);
    const due = cyclesOf(emp, data, '2026-12-23')[1];
    expect(due.status).toBe('Due');
    const plan = planPayout(emp, due, data, '2026-12-23');
    expect(plan.fin.netPayable).toBe(2733.33);
  });

  it('only the latest paid month can be undone, and a reason is needed', () => {
    expect(reversePayment({ ...base, paymentId: 'p0', reason: 'x' })).toEqual({ ok: false, error: 'Undo the later month first (slip SLIP-2026-0006).' });
    expect(reversePayment({ ...base, paymentId: 'p1', reason: ' ' })).toMatchObject({ ok: false });
  });
});

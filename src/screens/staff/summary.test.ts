import { describe, expect, it } from 'vitest';
import type { AttendanceRecord, BorrowRecord, Employee, SalaryAdjustment, SalaryAdvance, SalaryPayment } from '@/types';
import { employeeCycleSummaries, openAdvanceBalance, openBorrowBalance, payableNow, type StaffInput } from './summary';

/**
 * The numbers are worked out by hand from the desktop's documented rules
 * (salaryCycleUtils): per-day = monthly / 30 for every cycle length,
 * deduction = round(monthly x (absent + 0.5 x half) / 30) capped at gross,
 * earned = gross - deduction, payable = earned - advances - debt brought in
 * +/- open adjustments. If the phone fed the shared functions the wrong
 * inputs, these would not match.
 */

const TODAY = '2026-11-14';

// Joined on the 10th, so cycles run 10th to 9th. Salary 12,000 -> 400 a day.
const employee: Employee = {
  id: 'emp-1',
  name: 'Ramesh',
  roleId: 'role-1',
  shiftId: 'shift-1',
  monthlySalary: 12000,
  joiningDate: '2026-01-10',
  status: 'active',
  created_at: '',
  updated_at: '',
};

const att = (date: string, status: AttendanceRecord['status'], p: Partial<AttendanceRecord> = {}): AttendanceRecord => ({
  id: `a-${date}-${status}`,
  employeeId: employee.id,
  date,
  status,
  created_at: '',
  updated_at: '',
  ...p,
});

const adv = (date: string, amount: number, p: Partial<SalaryAdvance> = {}): SalaryAdvance => ({
  id: `adv-${date}-${amount}`,
  employeeId: employee.id,
  amount,
  deducted_amount: 0,
  date,
  transactionDate: date,
  status: 'Open',
  kind: 'advance',
  created_at: '',
  updated_at: '',
  ...p,
});

const borrow = (date: string, amount: number, p: Partial<BorrowRecord> = {}): BorrowRecord => ({
  id: `bor-${date}-${amount}`,
  employeeId: employee.id,
  amount,
  repaid_amount: 0,
  status: 'outstanding',
  date,
  transactionDate: date,
  created_at: '',
  updated_at: '',
  ...p,
});

const data = (p: Partial<StaffInput> = {}): StaffInput => ({
  attendance: [],
  salaryAdvances: [],
  borrows: [],
  salaryAdjustments: [],
  salaryPayments: [],
  ...p,
});

const cycleOf = (summaries: ReturnType<typeof employeeCycleSummaries>, startDate: string) => summaries.find((s) => s.cycle.startDate === startDate)!;

describe('cycle boundaries', () => {
  it('runs from the joining day of the month to the day before the next', () => {
    const list = employeeCycleSummaries(employee, data(), TODAY);
    // Newest first: the running cycle contains today.
    expect(list[0].cycle).toMatchObject({ startDate: '2026-11-10', endDate: '2026-12-09', status: 'Running' });
    expect(list[1].cycle).toMatchObject({ startDate: '2026-10-10', endDate: '2026-11-09', status: 'Due' });
    expect(list[list.length - 1].cycle.startDate).toBe('2026-01-10');
  });
});

describe('an unmarked day is never an absence', () => {
  it('counts every unmarked past day of the cycle as present, with no deduction', () => {
    const due = cycleOf(employeeCycleSummaries(employee, data(), TODAY), '2026-10-10');
    expect(due.attendance.absentDays).toBe(0);
    expect(due.attendance.deductedDays).toBe(0);
    expect(due.attendance.presentDays).toBe(31); // 10 Oct to 9 Nov inclusive
    expect(due.attendance.defaultPresentDays).toBe(31);
    expect(due.deduction).toBe(0);
    expect(due.earned).toBe(12000);
  });

  it('counts only the days still to come as unmarked in a running cycle', () => {
    const running = cycleOf(employeeCycleSummaries(employee, data(), TODAY), '2026-11-10');
    // 10 to 14 November have passed, so five days count as present.
    expect(running.attendance.presentDays).toBe(5);
    expect(running.deduction).toBe(0);
  });
});

describe('deductions', () => {
  it('absent costs a day and half day costs half, at monthly / 30', () => {
    const list = employeeCycleSummaries(
      employee,
      data({ attendance: [att('2026-10-12', 'Absent'), att('2026-10-13', 'Absent'), att('2026-10-20', 'Half Day')] }),
      TODAY,
    );
    const due = cycleOf(list, '2026-10-10');
    expect(due.attendance).toMatchObject({ absentDays: 2, halfDays: 1, deductedDays: 2.5 });
    expect(due.deduction).toBe(1000); // 12000 x 2.5 / 30
    expect(due.earned).toBe(11000);
    expect(due.payable).toBe(11000);
    expect(due.netPayable).toBe(11000);
  });

  it('legacy Paid Leave counts as present and Unpaid Leave as absent', () => {
    const list = employeeCycleSummaries(employee, data({ attendance: [att('2026-10-12', 'Paid Leave'), att('2026-10-13', 'Unpaid Leave')] }), TODAY);
    const due = cycleOf(list, '2026-10-10');
    expect(due.attendance).toMatchObject({ absentDays: 1, legacyPaidLeaveDays: 1, legacyUnpaidLeaveDays: 1 });
    expect(due.deduction).toBe(400);
  });

  it('a deduction never exceeds the gross', () => {
    // Every one of the 31 days of 10 Oct - 9 Nov marked Absent: 31 x 400 = 12,400,
    // which is capped at the 12,000 gross.
    const october = Array.from({ length: 22 }, (_, i) => att(`2026-10-${String(i + 10).padStart(2, '0')}`, 'Absent'));
    const november = Array.from({ length: 9 }, (_, i) => att(`2026-11-0${i + 1}`, 'Absent'));
    const list = employeeCycleSummaries(employee, data({ attendance: [...october, ...november] }), TODAY);
    const due = cycleOf(list, '2026-10-10');
    expect(due.deduction).toBe(12000);
    expect(due.earned).toBe(0);
  });

  it('ignores a soft-deleted (unmarked) record', () => {
    const list = employeeCycleSummaries(employee, data({ attendance: [att('2026-10-12', 'Absent', { deleted_at: '2026-10-13T00:00:00Z' })] }), TODAY);
    expect(cycleOf(list, '2026-10-10').deduction).toBe(0);
  });
});

describe('advances, debt and borrows', () => {
  it('an advance is deducted in the cycle its date falls in', () => {
    const list = employeeCycleSummaries(employee, data({ salaryAdvances: [adv('2026-10-15', 2000)] }), TODAY);
    const due = cycleOf(list, '2026-10-10');
    expect(due.advances).toBe(2000);
    expect(due.payable).toBe(10000);
    // The running cycle is not touched by it.
    expect(cycleOf(list, '2026-11-10').advances).toBe(0);
  });

  it('a backdated advance lands in the earlier cycle, not today', () => {
    const list = employeeCycleSummaries(employee, data({ salaryAdvances: [adv('2026-09-20', 1500)] }), TODAY);
    expect(cycleOf(list, '2026-09-10').advances).toBe(1500);
    expect(cycleOf(list, '2026-10-10').advances).toBe(0);
  });

  it('advances larger than the pay leave a debt that the next Due cycle carries in', () => {
    const list = employeeCycleSummaries(employee, data({ salaryAdvances: [adv('2026-09-20', 15000)] }), TODAY);
    const sept = cycleOf(list, '2026-09-10');
    expect(sept.payable).toBe(-3000);
    expect(sept.netPayable).toBe(0); // nothing is handed over
    expect(cycleOf(list, '2026-10-10').debtIn).toBe(3000);
    expect(cycleOf(list, '2026-10-10').payable).toBe(9000);
  });

  it('a running cycle has no payable figure, because the desktop never pays one', () => {
    const running = cycleOf(employeeCycleSummaries(employee, data(), TODAY), '2026-11-10');
    expect(running.payable).toBeNull();
    expect(running.netPayable).toBeNull();
    expect(running.debtIn).toBeNull();
    expect(running.gross).toBe(12000);
  });

  it('open adjustments are applied once, on the first Due cycle', () => {
    const adjustment: SalaryAdjustment = {
      id: 'adj-1',
      employeeId: employee.id,
      amount: -500,
      reason: 'Damage',
      type: 'manual',
      status: 'Open',
      created_at: '',
      updated_at: '',
    };
    const list = employeeCycleSummaries(employee, data({ salaryAdjustments: [adjustment] }), TODAY);
    expect(cycleOf(list, '2026-01-10').payable).toBe(11500);
    expect(cycleOf(list, '2026-02-10').payable).toBe(12000);
  });

  it('balances add up only what is still open', () => {
    const advances = [adv('2026-10-15', 2000), adv('2026-10-16', 1000, { deducted_amount: 400 }), adv('2026-10-17', 500, { status: 'Settled' })];
    expect(openAdvanceBalance(employee.id, advances)).toBe(2600);
    const borrows = [borrow('2026-10-15', 3000), borrow('2026-10-16', 1000, { repaid_amount: 250 }), borrow('2026-10-17', 500, { status: 'settled' })];
    expect(openBorrowBalance(employee.id, borrows)).toBe(3750);
  });
});

describe('paid cycles', () => {
  const payment: SalaryPayment = {
    id: 'pay-1',
    employeeId: employee.id,
    month: '2026-10',
    slipNumber: 'SLIP-2026-0001',
    cycleStart: '2026-10-10',
    cycleEnd: '2026-11-09',
    cycleDays: 31,
    gross: 12000,
    // The slip was paid with one absence counted.
    absentDays: 1,
    halfDays: 0,
    attendanceDeduction: 400,
    earnedAmount: 11600,
    advance_deducted: 1000,
    carriedForwardAdvanceIn: 0,
    payableAmount: 10600,
    borrow_deducted: 0,
    net_paid: 10600,
    paid_on: '2026-11-10',
    status: 'Paid',
    created_at: '',
    updated_at: '',
  };

  it('shows what the slip says and never recomputes it', () => {
    const list = employeeCycleSummaries(employee, data({ salaryPayments: [payment], attendance: [att('2026-10-12', 'Absent'), att('2026-10-13', 'Absent')] }), TODAY);
    const paid = cycleOf(list, '2026-10-10');
    expect(paid.cycle.status).toBe('Paid');
    // Attendance now shows two absences, but the slip's own numbers stand.
    expect(paid.attendance.absentDays).toBe(2);
    expect(paid.deduction).toBe(400);
    expect(paid.netPayable).toBe(10600);
    expect(paid.cycle.hasAttendanceChangedAfter).toBe(true);
  });

  it('a paid cycle is left out of what is payable now', () => {
    // January to September are still Due; October is paid and excluded.
    expect(payableNow(employee, data({ salaryPayments: [payment] }), TODAY)).toBe(9 * 12000);
    expect(payableNow(employee, data(), TODAY)).toBe(10 * 12000);
  });
});

describe('payableNow', () => {
  it('adds up every Due cycle, carrying debt between them', () => {
    // Ten Due cycles from January to October, 12,000 each, less a 2,000 advance.
    const total = payableNow(employee, data({ salaryAdvances: [adv('2026-10-15', 2000)] }), TODAY);
    expect(total).toBe(10 * 12000 - 2000);
  });
  it('is zero for former staff', () => {
    expect(payableNow({ ...employee, status: 'inactive' }, data(), TODAY)).toBe(0);
  });
});

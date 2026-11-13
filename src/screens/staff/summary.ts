import type { AttendanceRecord, BorrowRecord, Employee, SalaryAdjustment, SalaryAdvance, SalaryPayment } from '@/types';
import {
  calculateCycleAttendance,
  cycleGrossSalary,
  generateEmployeeCycles,
  PAY_BASIS_DAYS,
  projectDuePayouts,
  type CycleAttendanceSummary,
  type SalaryCycle,
} from '@/utils/salaryCycleUtils';
import { toLocalDateString } from '@/utils/dateUtils';

/**
 * The read-only cycle summary. Every number comes from the desktop's
 * salaryCycleUtils, called the way the desktop's payout window calls it, so
 * the phone cannot drift: attendance from calculateCycleAttendance, and the
 * money for Due cycles from projectDuePayouts, which is also what the
 * desktop's "Payable Now" uses.
 *
 * A Running cycle gets NO payable figure. The desktop only ever pays a cycle
 * that has ended, so a mid-cycle payable would be a number this app invented.
 * Paid cycles show what the stored slip says, never a recomputation.
 */

export interface StaffInput {
  attendance: AttendanceRecord[];
  salaryAdvances: SalaryAdvance[];
  borrows: BorrowRecord[];
  salaryAdjustments: SalaryAdjustment[];
  salaryPayments: SalaryPayment[];
}

export interface CycleSummary {
  cycle: SalaryCycle;
  attendance: CycleAttendanceSummary;
  /** Gross for the cycle (the monthly salary, or by days in a transition cycle). */
  gross: number;
  /** Pay lost to marked absences and half days, so far in a running cycle. */
  deduction: number;
  earned: number;
  /** Advances dated inside this cycle. */
  advances: number;
  /** Debt brought in from earlier cycles. Null while the cycle is still running. */
  debtIn: number | null;
  /** Signed; negative means the employee owes. Null while the cycle is running. */
  payable: number | null;
  /** What a payout would hand over: max(0, payable). Null while the cycle is running. */
  netPayable: number | null;
}

const live = <T extends { deleted_at?: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
const dateOf = (a: SalaryAdvance) => a.transactionDate || a.date;

/** Open adjustments: the total the desktop's payout projection applies. */
export function openAdjustmentsTotal(employeeId: string, adjustments: SalaryAdjustment[]): number {
  return live(adjustments)
    .filter((a) => a.employeeId === employeeId && a.status === 'Open')
    .reduce((s, a) => s + (Number(a.amount) || 0), 0);
}

/** Advances (not debt, not voided) dated inside a cycle, as projectDuePayouts counts them. */
function advancesIn(employeeId: string, cycle: Pick<SalaryCycle, 'startDate' | 'endDate'>, advances: SalaryAdvance[]): number {
  return live(advances)
    .filter((a) => a.employeeId === employeeId && a.kind !== 'debt' && a.status !== 'Voided' && dateOf(a) >= cycle.startDate && dateOf(a) <= cycle.endDate)
    .reduce((s, a) => s + (Number(a.amount) || 0), 0);
}

/** Pay lost so far: the same arithmetic as calculateCycleFinancials, in paise. */
function deductionFor(monthlySalary: number, gross: number, deductedDays: number): number {
  const salaryPaise = Math.round((Number(monthlySalary) || 0) * 100);
  const grossPaise = Math.round(gross * 100);
  const paise = Math.min(grossPaise, Math.max(0, Math.round((salaryPaise * (Number(deductedDays) || 0)) / PAY_BASIS_DAYS)));
  return paise / 100;
}

/** Every cycle of an employee, newest first, with its numbers. */
export function employeeCycleSummaries(employee: Employee, data: StaffInput, todayStr: string = toLocalDateString()): CycleSummary[] {
  const cycles = generateEmployeeCycles(employee, todayStr, data.salaryPayments, data.attendance);
  const adjustments = openAdjustmentsTotal(employee.id, data.salaryAdjustments);

  // Exactly the desktop's Payable Now chain: Due cycles only, oldest first.
  const due = cycles.filter((c) => c.status === 'Due');
  const projection = projectDuePayouts(employee, due, data.attendance, data.salaryAdvances, adjustments, todayStr);
  const byIndex = new Map(projection.cycles.map((c) => [c.cycleIndex, c]));

  return cycles
    .map((cycle): CycleSummary => {
      const attendance = calculateCycleAttendance(employee, cycle, data.attendance, todayStr);
      const gross = cycleGrossSalary(employee.monthlySalary, cycle);
      const paid = cycle.payment;

      if (paid && cycle.status === 'Paid') {
        const storedGross = Number(paid.gross) || gross;
        return {
          cycle,
          attendance,
          gross: storedGross,
          deduction: Number(paid.attendanceDeduction) || 0,
          earned: paid.earnedAmount ?? storedGross - (Number(paid.attendanceDeduction) || 0),
          advances: Number(paid.advance_deducted) || 0,
          debtIn: Number(paid.carriedForwardAdvanceIn) || 0,
          payable: paid.payableAmount ?? (Number(paid.net_paid) || 0),
          netPayable: Number(paid.net_paid) || 0,
        };
      }

      const deduction = deductionFor(employee.monthlySalary, gross, attendance.deductedDays);
      const projected = byIndex.get(cycle.cycleIndex);
      return {
        cycle,
        attendance,
        gross,
        deduction,
        earned: Math.round((gross - deduction) * 100) / 100,
        advances: advancesIn(employee.id, cycle, data.salaryAdvances),
        debtIn: projected?.debtIn ?? null,
        payable: projected?.payable ?? null,
        netPayable: projected?.netPayable ?? null,
      };
    })
    .reverse();
}

/** What paying every Due cycle of this employee would hand over right now. */
export function payableNow(employee: Employee, data: StaffInput, todayStr: string = toLocalDateString()): number {
  if (employee.status !== 'active' || employee.deleted_at) return 0;
  const due = generateEmployeeCycles(employee, todayStr, data.salaryPayments, data.attendance).filter((c) => c.status === 'Due');
  return projectDuePayouts(employee, due, data.attendance, data.salaryAdvances, openAdjustmentsTotal(employee.id, data.salaryAdjustments), todayStr).total;
}

/** Open (not yet deducted) advance and debt balance of an employee. */
export function openAdvanceBalance(employeeId: string, advances: SalaryAdvance[]): number {
  return live(advances)
    .filter((a) => a.employeeId === employeeId && a.status === 'Open')
    .reduce((s, a) => s + Math.max(0, (Number(a.amount) || 0) - (Number(a.deducted_amount) || 0)), 0);
}

/** Outstanding borrow balance of an employee. */
export function openBorrowBalance(employeeId: string, borrows: BorrowRecord[]): number {
  return live(borrows)
    .filter((b) => b.employeeId === employeeId && b.status !== 'settled' && b.status !== 'Voided')
    .reduce((s, b) => s + Math.max(0, (Number(b.amount) || 0) - (Number(b.repaid_amount) || 0)), 0);
}

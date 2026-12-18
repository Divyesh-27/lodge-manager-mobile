import type { Employee, SalaryAdjustment, SalaryAdvance, SalaryPayment } from '@/types';
import {
  calculateCycleAttendance,
  calculateCycleFinancials,
  cycleGrossSalary,
  generateEmployeeCycles,
  generateSlipNumber,
  PAY_BASIS_DAYS,
  type CycleFinancialSummary,
  type SalaryCycle,
} from '@/utils/salaryCycleUtils';
import type { StaffInput } from '@/screens/staff/summary';

/**
 * Paying one salary month from the phone (18 Dec 2026).
 *
 * A line-for-line copy of the desktop: the numbers are what its payout window
 * (Staff.tsx CyclePayoutModal) passes to useStore.executeCyclePayout, and the
 * record changes are what executeCyclePayout makes. The only choice the PC
 * window offers that the phone does not is recovering a borrow, which is off
 * by default there too; so borrows are never touched here.
 */

export interface PayoutPlan {
  employee: Employee;
  cycle: SalaryCycle;
  fin: CycleFinancialSummary;
  /** Open advances/debt from before this cycle (the "Debt brought in"). */
  debtInTotal: number;
  /** Advances given in this cycle. */
  thisCycleAdvances: number;
  adjustmentsTotal: number;
  openAdjustments: SalaryAdjustment[];
  presentDays: number;
  absentDays: number;
  halfDays: number;
}

const live = <T extends { deleted_at?: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
const dateOf = (a: SalaryAdvance) => a.transactionDate || a.date;

/** The cycles of an employee, oldest first, exactly as the desktop lists them. */
export function cyclesOf(employee: Employee, data: StaffInput, today: string): SalaryCycle[] {
  return generateEmployeeCycles(employee, today, data.salaryPayments, data.attendance);
}

/** The only cycle that can be paid now: the oldest Due one (the desktop pays in order). */
export function payableCycle(employee: Employee, data: StaffInput, today: string): SalaryCycle | null {
  return cyclesOf(employee, data, today).find((c) => c.status === 'Due') ?? null;
}

/** What paying `cycle` would do, computed the way the desktop's payout window does. */
export function planPayout(employee: Employee, cycle: SalaryCycle, data: StaffInput, today: string): PayoutPlan {
  const att = calculateCycleAttendance(employee, cycle, data.attendance, today);

  const cycleAdvances = live(data.salaryAdvances).filter((a) => {
    const d = dateOf(a);
    return a.employeeId === employee.id && a.kind !== 'debt' && a.status !== 'Voided' && d >= cycle.startDate && d <= cycle.endDate;
  });
  const thisCycleAdvances = cycleAdvances.reduce((s, a) => s + (Number(a.amount) || 0), 0);

  const priorAdvances = live(data.salaryAdvances).filter((a) => a.employeeId === employee.id && dateOf(a) < cycle.startDate && a.status === 'Open');
  const debtInTotal = priorAdvances.map((a) => Math.max(0, a.amount - (a.deducted_amount || 0))).filter((n) => n > 0).reduce((s, n) => s + n, 0);

  const openAdjustments = live(data.salaryAdjustments).filter((a) => a.employeeId === employee.id && a.status === 'Open');
  const adjustmentsTotal = openAdjustments.reduce((s, a) => s + Number(a.amount || 0), 0);

  const fin = calculateCycleFinancials(
    employee.monthlySalary,
    cycle.cycleDays,
    att.deductedDays,
    thisCycleAdvances,
    debtInTotal,
    0, // borrow recovery: off, as the desktop window starts
    adjustmentsTotal,
    cycleGrossSalary(employee.monthlySalary, cycle),
  );

  return {
    employee,
    cycle,
    fin,
    debtInTotal,
    thisCycleAdvances,
    adjustmentsTotal,
    openAdjustments,
    presentDays: att.presentDays,
    absentDays: att.absentDays,
    halfDays: att.halfDays,
  };
}

export interface PayoutRecords {
  payment: SalaryPayment;
  /** Open advances (and debt) up to the cycle end, now Settled. */
  settledAdvances: SalaryAdvance[];
  appliedAdjustments: SalaryAdjustment[];
  /** A negative payable is carried to the next cycle as a Debt record. */
  newDebt: SalaryAdvance | null;
}

export interface PayoutChoice {
  paymentRef: 'Cash' | 'Online';
  paidOn: string;
  note?: string;
  /** For ids; injectable in tests. */
  uuid?: () => string;
  now?: Date;
}

/** The records executeCyclePayout creates and changes, for `plan`. */
export function payoutRecords(plan: PayoutPlan, data: StaffInput, choice: PayoutChoice): PayoutRecords {
  const uuid = choice.uuid ?? (() => crypto.randomUUID());
  const nowDate = choice.now ?? new Date();
  const now = nowDate.toISOString();
  const { employee, cycle, fin } = plan;
  const paymentId = uuid();
  const slipNumber = generateSlipNumber(live(data.salaryPayments), nowDate.getFullYear());

  const settledAdvances = data.salaryAdvances
    .filter((a) => a.employeeId === employee.id && !a.deleted_at && a.status === 'Open' && a.date <= cycle.endDate)
    .map((a) => ({ ...a, status: 'Settled' as const, payoutId: paymentId, deducted_amount: a.amount, updated_at: now }));

  const appliedAdjustments = plan.openAdjustments.map((a) => ({ ...a, status: 'Applied' as const, payoutId: paymentId, updated_at: now }));

  const payment: SalaryPayment = {
    id: paymentId,
    employeeId: employee.id,
    month: cycle.startDate.slice(0, 7),
    slipNumber,
    cycleStart: cycle.startDate,
    cycleEnd: cycle.endDate,
    cycleDays: cycle.cycleDays,
    salaryUsed: fin.salaryUsed,
    perDay: fin.perDayAmount,
    gross: Number(employee.monthlySalary),
    presentDays: plan.presentDays,
    absentDays: plan.absentDays,
    paidLeaveDays: 0,
    unpaidLeaveDays: 0,
    notMarkedDays: 0,
    halfDays: plan.halfDays,
    payBasisDays: fin.payBasisDays ?? PAY_BASIS_DAYS,
    payableAmount: fin.payable,
    attendanceDeduction: Number(fin.deductionAmount || 0),
    earnedAmount: Number(fin.earnedAmount || 0),
    advance_deducted: Number(fin.advanceDeducted || 0),
    carriedForwardAdvanceIn: Number(plan.debtInTotal || 0),
    carriedForwardAdvanceOut: Number(fin.carriedForwardAdvanceOut || 0),
    borrow_deducted: 0,
    adjustmentsTotal: Number(plan.adjustmentsTotal || 0),
    net_paid: Number(fin.netPayable),
    paid_on: choice.paidOn,
    payment_ref: choice.paymentRef,
    note: choice.note || undefined,
    status: 'Paid',
    isLegacy: false,
    isFinalSettlement: false,
    isTransitionCycle: !!cycle.isTransition,
    created_at: now,
    updated_at: now,
  } as SalaryPayment;

  const debtAmount = Math.round(Number(fin.carriedForwardAdvanceOut || 0) * 100) / 100;
  const newDebt: SalaryAdvance | null =
    debtAmount > 0
      ? {
          id: uuid(),
          employeeId: employee.id,
          amount: debtAmount,
          deducted_amount: 0,
          date: cycle.endDate,
          transactionDate: cycle.endDate,
          status: 'Open',
          kind: 'debt',
          sourcePayoutId: paymentId,
          debtFromCycleIndex: cycle.cycleIndex,
          reason: 'Debt carried forward from cycle #' + ((cycle.cycleIndex ?? 0) + 1),
          created_at: now,
          updated_at: now,
        }
      : null;

  return { payment, settledAdvances, appliedAdjustments, newDebt };
}

/** The short slip's numbers (same as the desktop's simpleSlipFrom). */
export interface ShortSlip {
  slipNo: string;
  name: string;
  role: string;
  from: string;
  to: string;
  totalDays: number;
  daysWorked: number;
  absentDays: number;
  monthlySalary: number;
  absentCut: number;
  advance: number;
  final: number;
  paidBy: 'Cash' | 'Online' | '';
  paidOn: string;
  isPaid: boolean;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function paidByOf(ref?: string | null): ShortSlip['paidBy'] {
  const r = (ref ?? '').trim();
  if (!r || r === '-') return '';
  return /cash/i.test(r) ? 'Cash' : 'Online';
}

/** From a stored payment (a paid month). Dates come in as YYYY-MM-DD; `fmt` turns them into DD-MM-YYYY. */
export function shortSlipFromPayment(p: SalaryPayment, employee: Employee, role: string, fmt: (d: string) => string): ShortSlip {
  const absentDays = round1((p.absentDays || 0) + (p.halfDays || 0) * 0.5 + (p.unpaidLeaveDays || 0));
  const cycleDays = p.cycleDays || 0;
  return {
    slipNo: p.slipNumber || '-',
    name: employee.name,
    role,
    from: p.cycleStart ? fmt(p.cycleStart) : '-',
    to: p.cycleEnd ? fmt(p.cycleEnd) : '-',
    totalDays: cycleDays,
    daysWorked: round1(Math.max(0, cycleDays - absentDays)),
    absentDays,
    monthlySalary: p.salaryUsed || p.gross,
    absentCut: p.attendanceDeduction || 0,
    advance: Math.max(0, (p.advance_deducted || 0) + (p.borrow_deducted || 0)),
    final: p.net_paid,
    paidBy: paidByOf(p.payment_ref),
    paidOn: p.paid_on ? fmt(p.paid_on) : '',
    isPaid: true,
  };
}

/** From a plan (a month not paid yet). */
export function shortSlipFromPlan(plan: PayoutPlan, role: string, fmt: (d: string) => string): ShortSlip {
  const absentDays = round1(plan.absentDays + plan.halfDays * 0.5);
  return {
    slipNo: '-',
    name: plan.employee.name,
    role,
    from: fmt(plan.cycle.startDate),
    to: fmt(plan.cycle.endDate),
    totalDays: plan.cycle.cycleDays,
    daysWorked: round1(Math.max(0, plan.cycle.cycleDays - absentDays)),
    absentDays,
    monthlySalary: plan.fin.salaryUsed,
    absentCut: plan.fin.deductionAmount,
    advance: Math.max(0, plan.fin.advanceDeducted),
    final: plan.fin.netPayable,
    paidBy: '',
    paidOn: '',
    isPaid: false,
  };
}

import type {
  AttendanceRecord,
  BorrowRecord,
  Employee,
  SalaryAdjustment,
  SalaryAdvance,
  SalaryPayment,
  Shift,
  StaffRole,
} from '@/types';
import type {
  AttendanceRow,
  BorrowRow,
  EmployeeRow,
  SalaryAdjustmentRow,
  SalaryAdvanceRow,
  SalaryPaymentRow,
  ShiftRow,
  StaffRoleRow,
} from './cloudRows';

/**
 * Cloud rows <-> the desktop's staff types, field for field (snake_case <->
 * camelCase, docs/BACKEND_CONTRACT.md 4). No Aadhaar and no address: those
 * never leave the desktop.
 */

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const nul = <T>(v: T | null | undefined): T | undefined => (v == null ? undefined : v);

export const staffRoleFromRow = (r: StaffRoleRow): StaffRole => ({
  id: r.id,
  name: r.name,
  created_at: r.created_at ?? '',
  updated_at: r.updated_at ?? '',
  deleted_at: r.deleted_at ?? null,
});

export const shiftFromRow = (r: ShiftRow): Shift => ({
  id: r.id,
  name: r.name,
  startTime: nul(r.start_time),
  endTime: nul(r.end_time),
  created_at: r.created_at ?? '',
  updated_at: r.updated_at ?? '',
  deleted_at: r.deleted_at ?? null,
});

export const employeeFromRow = (r: EmployeeRow): Employee => ({
  id: r.id,
  name: r.name,
  roleId: r.role_id ?? '',
  shiftId: r.shift_id ?? '',
  monthlySalary: num(r.monthly_salary),
  joiningDate: r.joining_date,
  status: r.status === 'inactive' ? 'inactive' : 'active',
  phone: nul(r.phone),
  lastWorkingDate: nul(r.last_working_date),
  created_at: r.created_at ?? '',
  updated_at: r.updated_at ?? '',
  deleted_at: r.deleted_at ?? null,
});

export const attendanceFromRow = (r: AttendanceRow): AttendanceRecord => ({
  id: r.id,
  employeeId: r.employee_id,
  date: r.date,
  status: r.status as AttendanceRecord['status'],
  created_at: r.created_at ?? '',
  updated_at: r.updated_at ?? '',
  deleted_at: r.deleted_at ?? null,
});

export const advanceFromRow = (r: SalaryAdvanceRow): SalaryAdvance => ({
  id: r.id,
  employeeId: r.employee_id,
  amount: num(r.amount),
  deducted_amount: num(r.deducted_amount),
  date: r.date,
  transactionDate: nul(r.transaction_date),
  status: nul(r.status) as SalaryAdvance['status'],
  payoutId: r.payout_id ?? null,
  reason: nul(r.reason),
  kind: nul(r.kind) as SalaryAdvance['kind'],
  sourcePayoutId: r.source_payout_id ?? null,
  debtFromCycleIndex: nul(r.debt_from_cycle_index),
  owedByEmployee: nul(r.owed_by_employee),
  resolutions: (r.resolutions ?? undefined) as SalaryAdvance['resolutions'],
  created_at: r.created_at ?? '',
  updated_at: r.updated_at ?? '',
  deleted_at: r.deleted_at ?? null,
});

export const borrowFromRow = (r: BorrowRow): BorrowRecord => ({
  id: r.id,
  employeeId: r.employee_id,
  amount: num(r.amount),
  repaid_amount: num(r.repaid_amount),
  status: r.status as BorrowRecord['status'],
  date: r.date,
  transactionDate: nul(r.transaction_date),
  payoutId: r.payout_id ?? null,
  reason: nul(r.reason),
  created_at: r.created_at ?? '',
  updated_at: r.updated_at ?? '',
  deleted_at: r.deleted_at ?? null,
});

export const adjustmentFromRow = (r: SalaryAdjustmentRow): SalaryAdjustment => ({
  id: r.id,
  employeeId: r.employee_id,
  cycleId: nul(r.cycle_id),
  amount: num(r.amount),
  reason: r.reason,
  type: r.type as SalaryAdjustment['type'],
  status: r.status as SalaryAdjustment['status'],
  payoutId: r.payout_id ?? null,
  created_at: r.created_at ?? '',
  updated_at: r.updated_at ?? '',
  deleted_at: r.deleted_at ?? null,
});

export const paymentFromRow = (r: SalaryPaymentRow): SalaryPayment => ({
  id: r.id,
  employeeId: r.employee_id,
  month: r.month,
  slipNumber: nul(r.slip_number),
  cycleStart: nul(r.cycle_start),
  cycleEnd: nul(r.cycle_end),
  cycleDays: nul(r.cycle_days),
  salaryUsed: nul(r.salary_used) == null ? undefined : num(r.salary_used),
  perDay: nul(r.per_day) == null ? undefined : num(r.per_day),
  gross: num(r.gross),
  presentDays: nul(r.present_days) == null ? undefined : num(r.present_days),
  absentDays: nul(r.absent_days) == null ? undefined : num(r.absent_days),
  paidLeaveDays: nul(r.paid_leave_days) == null ? undefined : num(r.paid_leave_days),
  unpaidLeaveDays: nul(r.unpaid_leave_days) == null ? undefined : num(r.unpaid_leave_days),
  notMarkedDays: nul(r.not_marked_days) == null ? undefined : num(r.not_marked_days),
  halfDays: nul(r.half_days) == null ? undefined : num(r.half_days),
  payBasisDays: nul(r.pay_basis_days),
  payableAmount: nul(r.payable_amount) == null ? undefined : num(r.payable_amount),
  isTransitionCycle: nul(r.is_transition_cycle),
  attendanceDeduction: nul(r.attendance_deduction) == null ? undefined : num(r.attendance_deduction),
  earnedAmount: nul(r.earned_amount) == null ? undefined : num(r.earned_amount),
  advance_deducted: num(r.advance_deducted),
  carriedForwardAdvanceIn: nul(r.carried_forward_advance_in) == null ? undefined : num(r.carried_forward_advance_in),
  carriedForwardAdvanceOut: nul(r.carried_forward_advance_out) == null ? undefined : num(r.carried_forward_advance_out),
  borrow_deducted: num(r.borrow_deducted),
  adjustmentsTotal: nul(r.adjustments_total) == null ? undefined : num(r.adjustments_total),
  net_paid: num(r.net_paid),
  paid_on: r.paid_on,
  payment_ref: nul(r.payment_ref),
  note: nul(r.note),
  status: nul(r.status) as SalaryPayment['status'],
  isFinalSettlement: nul(r.is_final_settlement),
  lastWorkingDate: nul(r.last_working_date),
  created_at: r.created_at ?? '',
  updated_at: r.updated_at ?? '',
  deleted_at: r.deleted_at ?? null,
});

// ---------- the phone's writes (contract 4) ----------

export interface WriteMeta {
  deviceId: string;
  now: string;
  /** The version last pulled; never raised by the phone. */
  version?: number;
}

const stamp = (meta: WriteMeta) => ({ updated_at: meta.now, device: meta.deviceId, source: 'mobile', version: meta.version ?? 1 });

export function attendanceToRow(a: AttendanceRecord, meta: WriteMeta): AttendanceRow {
  return {
    id: a.id,
    employee_id: a.employeeId,
    date: a.date,
    status: a.status,
    deleted_at: a.deleted_at ?? null,
    ...stamp(meta),
  };
}

export function advanceToRow(a: SalaryAdvance, meta: WriteMeta): SalaryAdvanceRow {
  return {
    id: a.id,
    employee_id: a.employeeId,
    amount: a.amount,
    deducted_amount: a.deducted_amount,
    date: a.date,
    transaction_date: a.transactionDate ?? a.date,
    status: a.status ?? 'Open',
    payout_id: a.payoutId ?? null,
    reason: a.reason ?? null,
    kind: a.kind ?? 'advance',
    source_payout_id: a.sourcePayoutId ?? null,
    debt_from_cycle_index: a.debtFromCycleIndex ?? null,
    owed_by_employee: a.owedByEmployee ?? null,
    resolutions: a.resolutions ?? [],
    deleted_at: a.deleted_at ?? null,
    ...stamp(meta),
  };
}

export function borrowToRow(b: BorrowRecord, meta: WriteMeta): BorrowRow {
  return {
    id: b.id,
    employee_id: b.employeeId,
    amount: b.amount,
    repaid_amount: b.repaid_amount,
    status: b.status,
    date: b.date,
    transaction_date: b.transactionDate ?? b.date,
    payout_id: b.payoutId ?? null,
    reason: b.reason ?? null,
    deleted_at: b.deleted_at ?? null,
    ...stamp(meta),
  };
}

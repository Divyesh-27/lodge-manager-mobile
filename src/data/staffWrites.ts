import type { AttendanceRecord, BorrowRecord, Employee, SalaryAdjustment, SalaryAdvance } from '@/types';
import { removeRow } from './cache';
import type { CloudTable, EmployeeRow, SalaryAdjustmentRow } from './cloudRows';
import { adjustmentToRow, employeeToRow, paymentToRow } from './staffMappers';
import { payableCycle, payoutRecords, planPayout, type PayoutChoice } from './staffPayout';
import { reversePayment } from '@/utils/salaryReverse';
import { attendanceWeight, findRecordBeforeDate, formatDDMMYYYY, generateEmployeeCycles, PAY_BASIS_DAYS, type AttendanceMark } from '@/utils/salaryCycleUtils';
import { toLocalDateString } from '@/utils/dateUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';
import type { AttendanceRow, BorrowRow, SalaryAdvanceRow } from './cloudRows';
import { advanceToRow, attendanceToRow, borrowToRow } from './staffMappers';
import { useData } from './store';
import { cachedRow, commitRow, republish, writeContext } from './writeCore';

/**
 * Attendance, advances and borrows from the phone. Local first, then queued.
 *
 * Marking a day inside an already paid month (paid in advance) is allowed, as
 * on the desktop: the money difference becomes an auto_attendance_change
 * adjustment (copied from the desktop's markAttendance). Backdating an
 * advance into a paid month is still refused (the desktop's late_advance
 * rule is not copied). Everything else is the same rule, from src/shared.
 */

export const ATTENDANCE_ENTITY = 'attendance';
export const ADVANCE_ENTITY = 'salary_advances';
export const BORROW_ENTITY = 'borrows';

export class StaffWriteError extends Error {}

function staffData() {
  const { employees, attendance, salaryAdvances, borrows, salaryPayments, staffSynced } = useData.getState();
  if (!staffSynced) {
    throw new StaffWriteError('Staff is not synced yet, so nothing can be saved from the phone. The desktop has to publish the staff tables first.');
  }
  return { employees, attendance, salaryAdvances, borrows, salaryPayments };
}

function employeeOf(employeeId: string, employees: Employee[]): Employee {
  const emp = employees.find((e) => e.id === employeeId && !e.deleted_at);
  if (!emp) throw new StaffWriteError('That employee is not on this phone.');
  return emp;
}

/** The paid cycle covering `date`, if there is one. */
function paidCycleOn(emp: Employee, date: string, payments: ReturnType<typeof staffData>['salaryPayments'], attendance: AttendanceRecord[], today: string) {
  return generateEmployeeCycles(emp, today, payments, attendance).find((c) => c.status === 'Paid' && date >= c.startDate && date <= c.endDate);
}

/**
 * Marks (or unmarks) one day. Same bounds as the desktop: not before the
 * joining date and not in the future. `null` unmarks, which is a soft delete —
 * an unmarked day is never an absence.
 */
export async function markAttendance(employeeId: string, date: string, status: AttendanceMark | null, now: Date = new Date()): Promise<void> {
  const today = toLocalDateString(now);
  const { employees, attendance, salaryPayments } = staffData();
  const emp = employeeOf(employeeId, employees);

  if (date < emp.joiningDate) throw new StaffWriteError(`${emp.name} joined on ${formatDayLabel(emp.joiningDate)}, so ${formatDayLabel(date)} cannot be marked.`);
  if (date > today) throw new StaffWriteError('A future day cannot be marked.');

  const c = await writeContext();
  const existing = attendance.find((a) => a.employeeId === employeeId && a.date === date && !a.deleted_at);

  // A day inside an already paid month (paid in advance, for example): as the PC does,
  // the mark is saved and the money difference becomes an open adjustment that the
  // next payout settles. Absent = 1 day, Half day = 0.5, of salaryUsed / 30.
  const paid = paidCycleOn(emp, date, salaryPayments, attendance, today);
  if (paid?.payment) {
    const oldStatus = existing?.status ?? null;
    const oldWeight = attendanceWeight(oldStatus);
    const newWeight = attendanceWeight(status);
    if (oldWeight !== newWeight) {
      const salaryUsed = paid.payment.salaryUsed || emp.monthlySalary;
      const perDayPaise = Math.round((salaryUsed * 100) / PAY_BASIS_DAYS);
      const amount = Math.round(perDayPaise * (oldWeight - newWeight)) / 100;
      const iso = now.toISOString();
      const adj: SalaryAdjustment = {
        id: crypto.randomUUID(),
        employeeId,
        cycleId: paid.id,
        amount,
        reason: `Changed after payout: ${formatDDMMYYYY(date)} (${oldStatus || 'Unmarked'} -> ${status || 'Unmarked'})`,
        type: 'auto_attendance_change',
        status: 'Open',
        created_at: iso,
        updated_at: iso,
        deleted_at: null,
      };
      await commitRow(c, { table: 'salary_adjustments', entity: ADJUSTMENT_ENTITY, row: adjustmentToRow(adj, { deviceId: c.deviceId, now: iso, version: 1 }), op: 'insert' });
    }
  }

  if (status === null) {
    if (!existing) return; // nothing to unmark
    const row = await cachedRow<AttendanceRow>(c, 'attendance', existing.id);
    const next: AttendanceRow = attendanceToRow(
      { ...existing, deleted_at: now.toISOString() },
      { deviceId: c.deviceId, now: now.toISOString(), version: row?.version ?? 1 },
    );
    await commitRow(c, { table: 'attendance', entity: ATTENDANCE_ENTITY, row: next, op: 'update' });
    return;
  }

  if (existing) {
    const row = await cachedRow<AttendanceRow>(c, 'attendance', existing.id);
    const next = attendanceToRow({ ...existing, status }, { deviceId: c.deviceId, now: now.toISOString(), version: row?.version ?? 1 });
    await commitRow(c, { table: 'attendance', entity: ATTENDANCE_ENTITY, row: next, op: 'update' });
    return;
  }

  const record: AttendanceRecord = {
    id: crypto.randomUUID(),
    employeeId,
    date,
    status,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  };
  const next = attendanceToRow(record, { deviceId: c.deviceId, now: now.toISOString(), version: 1 });
  await commitRow(c, { table: 'attendance', entity: ATTENDANCE_ENTITY, row: next, op: 'insert' });
}

/** Marks every active employee who has no mark yet on `date`, as the desktop's markAllPresent does. */
export async function markAllPresent(date: string, now: Date = new Date()): Promise<number> {
  const { employees, attendance } = staffData();
  const todo = employees.filter(
    (e) => e.status === 'active' && !e.deleted_at && date >= e.joiningDate && !attendance.some((a) => a.employeeId === e.id && a.date === date && !a.deleted_at),
  );
  for (const emp of todo) await markAttendance(emp.id, date, 'Present', now);
  return todo.length;
}

export interface MoneyEntry {
  employeeId: string;
  amount: number;
  /** Local YYYY-MM-DD; may be backdated. */
  date: string;
  reason?: string;
}

function checkMoneyEntry(entry: MoneyEntry, now: Date) {
  const today = toLocalDateString(now);
  const { employees, attendance, salaryPayments } = staffData();
  const emp = employeeOf(entry.employeeId, employees);
  if (!(entry.amount > 0)) throw new StaffWriteError('Enter an amount greater than zero.');
  if (entry.date > today) throw new StaffWriteError('A future date cannot be used.');
  if (entry.date < emp.joiningDate) throw new StaffWriteError(`${emp.name} joined on ${formatDayLabel(emp.joiningDate)}.`);
  const paid = paidCycleOn(emp, entry.date, salaryPayments, attendance, today);
  if (paid) {
    throw new StaffWriteError(
      `${formatDayLabel(entry.date)} is in a cycle that has already been paid. Add it on the desktop, which carries it into the next cycle.`,
    );
  }
  return emp;
}

/** An advance, which the next payout deducts. Backdating decides its cycle. */
export async function addSalaryAdvance(entry: MoneyEntry, now: Date = new Date()): Promise<void> {
  checkMoneyEntry(entry, now);
  const c = await writeContext();
  const advance: SalaryAdvance = {
    id: crypto.randomUUID(),
    employeeId: entry.employeeId,
    amount: entry.amount,
    deducted_amount: 0,
    date: entry.date,
    transactionDate: entry.date,
    status: 'Open',
    kind: 'advance',
    reason: entry.reason || undefined,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  };
  const row: SalaryAdvanceRow = advanceToRow(advance, { deviceId: c.deviceId, now: now.toISOString(), version: 1 });
  await commitRow(c, { table: 'salary_advances', entity: ADVANCE_ENTITY, row, op: 'insert' });
}

/** A borrow, recovered only out of a positive remainder at payout. */
export async function addBorrow(entry: MoneyEntry, now: Date = new Date()): Promise<void> {
  checkMoneyEntry(entry, now);
  const c = await writeContext();
  const borrow: BorrowRecord = {
    id: crypto.randomUUID(),
    employeeId: entry.employeeId,
    amount: entry.amount,
    repaid_amount: 0,
    status: 'outstanding',
    date: entry.date,
    transactionDate: entry.date,
    reason: entry.reason || undefined,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  };
  const row: BorrowRow = borrowToRow(borrow, { deviceId: c.deviceId, now: now.toISOString(), version: 1 });
  await commitRow(c, { table: 'borrows', entity: BORROW_ENTITY, row, op: 'insert' });
}

export const EMPLOYEE_ENTITY = 'employees';
export const ADJUSTMENT_ENTITY = 'salary_adjustments';
export const PAYMENT_ENTITY = 'salary_payments';

export const STAFF_ENTITIES = [ATTENDANCE_ENTITY, ADVANCE_ENTITY, BORROW_ENTITY, EMPLOYEE_ENTITY, ADJUSTMENT_ENTITY, PAYMENT_ENTITY];

// ---------- staff screen (18 Dec 2026): add / edit / working-left / pay / delete ----------

/**
 * The day each salary month starts (the joining date), as the PC's
 * changeJoiningDate: after a payout, no attendance, advance or borrow may be
 * left before the new date. Paid slips are never changed; the next month is
 * worked out from the new day.
 */
export async function changeSalaryStart(employeeId: string, newDate: string, now: Date = new Date()): Promise<void> {
  const { employees, attendance, salaryAdvances, borrows, salaryPayments } = staffData();
  const emp = employeeOf(employeeId, employees);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) throw new StaffWriteError('Choose a valid date.');
  if (newDate === emp.joiningDate) return;
  const paid = salaryPayments.some((p) => p.employeeId === emp.id && p.status === 'Paid' && !p.deleted_at);
  if (paid) {
    const before = findRecordBeforeDate(emp.id, newDate, attendance, salaryAdvances, borrows);
    if (before) {
      throw new StaffWriteError(`${before.label} is before ${formatDDMMYYYY(newDate)}. Choose a day on or before ${formatDDMMYYYY(before.date)}.`);
    }
  }
  const c = await writeContext();
  const row = await cachedRow<EmployeeRow>(c, 'employees', emp.id);
  const iso = now.toISOString();
  const next: Employee = { ...emp, joiningDate: newDate, updated_at: iso };
  await commitRow(c, { table: 'employees', entity: EMPLOYEE_ENTITY, row: employeeToRow(next, { deviceId: c.deviceId, now: iso, version: row?.version ?? 1 }), op: 'update' });
}

/** Working / Left. Left keeps every record; the last day is today. */
export async function setEmployeeWorking(employeeId: string, working: boolean, now: Date = new Date()): Promise<void> {
  const { employees } = staffData();
  const emp = employeeOf(employeeId, employees);
  const c = await writeContext();
  const row = await cachedRow<EmployeeRow>(c, 'employees', emp.id);
  const iso = now.toISOString();
  const next: Employee = working
    ? { ...emp, status: 'active', lastWorkingDate: undefined, updated_at: iso }
    : { ...emp, status: 'inactive', lastWorkingDate: toLocalDateString(now), updated_at: iso };
  await commitRow(c, { table: 'employees', entity: EMPLOYEE_ENTITY, row: employeeToRow(next, { deviceId: c.deviceId, now: iso, version: row?.version ?? 1 }), op: 'update' });
}

/** Removes an advance that is still open (not yet cut from a salary), as the desktop allows. */
export async function removeSalaryAdvance(advanceId: string, now: Date = new Date()): Promise<void> {
  const { salaryAdvances } = staffData();
  const adv = salaryAdvances.find((a) => a.id === advanceId && !a.deleted_at);
  if (!adv) return;
  if (adv.status !== 'Open' || adv.kind === 'debt') throw new StaffWriteError('This advance is already cut from a paid salary, so it cannot be removed.');
  const c = await writeContext();
  const row = await cachedRow<SalaryAdvanceRow>(c, 'salary_advances', adv.id);
  const iso = now.toISOString();
  const next = advanceToRow({ ...adv, deleted_at: iso, updated_at: iso }, { deviceId: c.deviceId, now: iso, version: row?.version ?? 1 });
  await commitRow(c, { table: 'salary_advances', entity: ADVANCE_ENTITY, row: next, op: 'update' });
}

/**
 * Pays the oldest Due salary month, exactly as the PC does (staffPayout.ts).
 * Needs the internet, so every record reaches the cloud together and the PC
 * never sees half a payout.
 */
export async function paySalary(employeeId: string, choice: PayoutChoice, online: boolean = typeof navigator === 'undefined' ? true : navigator.onLine): Promise<{ slipNumber: string; paymentId: string; net: number }> {
  if (!online) throw new StaffWriteError('No internet. Paying salary needs the internet so the PC gets it straight away.');
  const now = choice.now ?? new Date();
  const today = toLocalDateString(now);
  const { employees, attendance, salaryAdvances, borrows, salaryPayments } = staffData();
  const { salaryAdjustments } = useData.getState();
  const data = { attendance, salaryAdvances, borrows, salaryPayments, salaryAdjustments };
  const emp = employeeOf(employeeId, employees);
  const cycle = payableCycle(emp, data, today);
  if (!cycle) throw new StaffWriteError(`${emp.name} has no salary month to pay yet.`);
  if (choice.paidOn > today) throw new StaffWriteError('The paid date cannot be in the future.');

  const plan = planPayout(emp, cycle, data, today);
  const rec = payoutRecords(plan, data, { ...choice, now });
  const c = await writeContext();
  const iso = now.toISOString();
  const meta = async (table: CloudTable, id: string) => ({ deviceId: c.deviceId, now: iso, version: (await cachedRow<{ version?: number }>(c, table, id))?.version ?? 1 });

  // The payment first, then what it settles, then the carried debt.
  await commitRow(c, { table: 'salary_payments', entity: PAYMENT_ENTITY, row: paymentToRow(rec.payment, { deviceId: c.deviceId, now: iso, version: 1 }), op: 'insert' });
  for (const a of rec.settledAdvances) {
    await commitRow(c, { table: 'salary_advances', entity: ADVANCE_ENTITY, row: advanceToRow(a, await meta('salary_advances', a.id)), op: 'update' });
  }
  for (const a of rec.appliedAdjustments) {
    const row: SalaryAdjustmentRow = adjustmentToRow(a, await meta('salary_adjustments', a.id));
    await commitRow(c, { table: 'salary_adjustments', entity: ADJUSTMENT_ENTITY, row, op: 'update' });
  }
  if (rec.newDebt) {
    await commitRow(c, { table: 'salary_advances', entity: ADVANCE_ENTITY, row: advanceToRow(rec.newDebt, { deviceId: c.deviceId, now: iso, version: 1 }), op: 'insert' });
  }
  return { slipNumber: rec.payment.slipNumber ?? '', paymentId: rec.payment.id, net: rec.payment.net_paid };
}

/**
 * Undoes a salary payment (the latest paid month), with the same shared rule
 * the PC uses (src/shared/salaryReverse.ts). Needs the internet, so the PC
 * gets every change together.
 */
export async function undoSalaryPayment(paymentId: string, reason: string, now: Date = new Date(), online: boolean = typeof navigator === 'undefined' ? true : navigator.onLine): Promise<void> {
  if (!online) throw new StaffWriteError('No internet. Undoing a payment needs the internet so the PC gets it straight away.');
  const { employees, attendance, salaryAdvances, borrows, salaryPayments } = staffData();
  const { salaryAdjustments } = useData.getState();
  const payment = salaryPayments.find((p) => p.id === paymentId);
  if (!payment) throw new StaffWriteError('Payment not found.');
  const emp = employeeOf(payment.employeeId, employees);
  const iso = now.toISOString();
  const res = reversePayment({
    employee: emp,
    paymentId,
    reason,
    payments: salaryPayments,
    advances: salaryAdvances,
    borrows,
    adjustments: salaryAdjustments,
    attendance,
    today: toLocalDateString(now),
    now: iso,
  });
  if ('error' in res) throw new StaffWriteError(res.error);

  const c = await writeContext();
  const meta = async (table: CloudTable, id: string) => ({ deviceId: c.deviceId, now: iso, version: (await cachedRow<{ version?: number }>(c, table, id))?.version ?? 1 });
  await commitRow(c, { table: 'salary_payments', entity: PAYMENT_ENTITY, row: paymentToRow(res.payment, await meta('salary_payments', paymentId)), op: 'update' });
  for (const a of res.advances) await commitRow(c, { table: 'salary_advances', entity: ADVANCE_ENTITY, row: advanceToRow(a, await meta('salary_advances', a.id)), op: 'update' });
  for (const b of res.borrows) await commitRow(c, { table: 'borrows', entity: BORROW_ENTITY, row: borrowToRow(b, await meta('borrows', b.id)), op: 'update' });
  for (const a of res.adjustments) await commitRow(c, { table: 'salary_adjustments', entity: ADJUSTMENT_ENTITY, row: adjustmentToRow(a, await meta('salary_adjustments', a.id)), op: 'update' });
}

/** Deletes a staff member and everything about them, in the cloud and on this phone. Needs the internet. */
export async function deleteEmployeeEverything(employeeId: string): Promise<void> {
  const st = useData.getState();
  const emp = employeeOf(employeeId, st.employees);
  const c = await writeContext();
  const { deleteEmployeeEverything: rpc } = await import('@/sync/cloud');
  try {
    await rpc(emp.id, c.deviceId);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new StaffWriteError(/fetch|network|failed to/i.test(msg) ? 'No internet. Deleting staff needs the internet.' : msg);
  }
  const mine = <T extends { id: string; employeeId: string }>(rows: T[]) => rows.filter((r) => r.employeeId === emp.id).map((r) => r.id);
  const gone: [CloudTable, string[]][] = [
    ['attendance', mine(st.attendance)],
    ['salary_advances', mine(st.salaryAdvances)],
    ['borrows', mine(st.borrows)],
    ['salary_adjustments', mine(st.salaryAdjustments)],
    ['salary_payments', mine(st.salaryPayments)],
    ['employees', [emp.id]],
  ];
  for (const [table, ids] of gone) {
    for (const id of ids) await removeRow(c.db, table, id);
  }
  // Drop anything still queued for them: the cloud would refuse it anyway.
  await c.db.run(`DELETE FROM outbox WHERE entity_id IN (${gone.flatMap(([, ids]) => ids).map(() => '?').join(',') || "''"})`, gone.flatMap(([, ids]) => ids));
  for (const [table] of gone) republish(table);
}

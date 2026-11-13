import type { AttendanceRecord, BorrowRecord, Employee, SalaryAdvance } from '@/types';
import { generateEmployeeCycles, type AttendanceMark } from '@/utils/salaryCycleUtils';
import { toLocalDateString } from '@/utils/dateUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';
import type { AttendanceRow, BorrowRow, SalaryAdvanceRow } from './cloudRows';
import { advanceToRow, attendanceToRow, borrowToRow } from './staffMappers';
import { useData } from './store';
import { cachedRow, commitRow, writeContext } from './writeCore';

/**
 * Attendance, advances and borrows from the phone. Local first, then queued.
 *
 * Two rules the desktop applies that the phone deliberately will NOT copy:
 * marking attendance inside an already paid cycle, and backdating an advance
 * into one, both make the desktop create a SalaryAdjustment (an
 * auto_attendance_change or a late_advance). Rather than write a second copy
 * of that money rule, the phone refuses those two cases and says to use the
 * desktop. Everything else is the same rule, from src/shared.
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

  const paid = paidCycleOn(emp, date, salaryPayments, attendance, today);
  if (paid) {
    throw new StaffWriteError(
      `${formatDayLabel(date)} is in a cycle that has already been paid (${formatDayLabel(paid.startDate)} to ${formatDayLabel(paid.endDate)}). Change it on the desktop, which adjusts the paid slip.`,
    );
  }

  const c = await writeContext();
  const existing = attendance.find((a) => a.employeeId === employeeId && a.date === date && !a.deleted_at);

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

export const STAFF_ENTITIES = [ATTENDANCE_ENTITY, ADVANCE_ENTITY, BORROW_ENTITY];

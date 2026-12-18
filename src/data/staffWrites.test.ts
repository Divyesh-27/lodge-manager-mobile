import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSqlJsDb } from '@/db/sqljs';
import { migrate } from '@/db/schema';
import { listByStatus } from '@/db/outbox';
import type { SqlDb } from '@/db/types';
import type { Employee, SalaryPayment } from '@/types';
import { sendOutbox } from '@/sync/sender';
import { FakeCloud } from '@/sync/testFakeCloud';
import { loadTable } from './cache';
import type { AttendanceRow, BorrowRow, EmployeeRow, SalaryAdjustmentRow, SalaryAdvanceRow } from './cloudRows';
import { attendanceFromRow } from './staffMappers';
import { addBorrow, addSalaryAdvance, changeSalaryStart, markAllPresent, markAttendance, StaffWriteError } from './staffWrites';
import { useData } from './store';
import { setWriteContext } from './writeCore';

const TODAY = '2026-11-14';
const NOW = new Date(2026, 10, 14, 9, 0);
const DEVICE = 'device-a';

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
const second: Employee = { ...employee, id: 'emp-2', name: 'Sita' };

let SQL: SqlJsStatic;
let db: SqlDb;

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(async () => {
  db = createSqlJsDb(new SQL.Database());
  await migrate(db);
  setWriteContext(async () => ({ db, deviceId: DEVICE }));
  useData.setState({
    employees: [employee, second],
    attendance: [],
    salaryAdvances: [],
    borrows: [],
    salaryAdjustments: [],
    salaryPayments: [],
    staffSynced: true,
  });
});

/** The store normally follows the cache through the engine; do it by hand here. */
async function refreshStore() {
  const rows = await loadTable<AttendanceRow>(db, 'attendance');
  useData.setState({ attendance: rows.map(attendanceFromRow) });
}

describe('markAttendance', () => {
  it('stores the mark and queues it, with the device and mobile source', async () => {
    await markAttendance(employee.id, '2026-11-12', 'Absent', NOW);
    const [row] = await loadTable<AttendanceRow>(db, 'attendance');
    expect(row).toMatchObject({ employee_id: 'emp-1', date: '2026-11-12', status: 'Absent', device: DEVICE, source: 'mobile', version: 1 });
    expect(row.deleted_at).toBeNull();

    const [queued] = await listByStatus(db, 'pending');
    expect(queued).toMatchObject({ entity: 'attendance', entityId: row.id, op: 'insert' });
  });

  it('changes an existing mark in place instead of adding a second one', async () => {
    await markAttendance(employee.id, '2026-11-12', 'Absent', NOW);
    await refreshStore();
    await markAttendance(employee.id, '2026-11-12', 'Half Day', NOW);

    const rows = await loadTable<AttendanceRow>(db, 'attendance');
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('Half Day');
  });

  it('unmarking soft-deletes the record, so the day is never an absence', async () => {
    await markAttendance(employee.id, '2026-11-12', 'Absent', NOW);
    await refreshStore();
    await markAttendance(employee.id, '2026-11-12', null, NOW);

    const rows = await loadTable<AttendanceRow>(db, 'attendance');
    expect(rows).toHaveLength(1);
    expect(rows[0].deleted_at).toBe(NOW.toISOString());
    expect(rows[0].status).toBe('Absent'); // the record is kept, just deleted
  });

  it('unmarking a day that was never marked does nothing', async () => {
    await markAttendance(employee.id, '2026-11-12', null, NOW);
    expect(await loadTable(db, 'attendance')).toEqual([]);
    expect(await listByStatus(db, 'pending')).toEqual([]);
  });

  it('refuses a future day and a day before the employee joined', async () => {
    await expect(markAttendance(employee.id, '2026-11-15', 'Present', NOW)).rejects.toThrow(/future/i);
    await expect(markAttendance(employee.id, '2026-01-09', 'Present', NOW)).rejects.toThrow(/joined on 10-01-2026/);
    expect(await loadTable(db, 'attendance')).toEqual([]);
  });

  it('allows backdating inside an unpaid cycle', async () => {
    await markAttendance(employee.id, '2026-09-15', 'Absent', NOW);
    const [row] = await loadTable<AttendanceRow>(db, 'attendance');
    expect(row.date).toBe('2026-09-15');
  });

  it('a day inside a paid month (paid in advance) is saved, with the PC’s adjustment for the money', async () => {
    const payment: SalaryPayment = {
      id: 'pay-1',
      employeeId: employee.id,
      month: '2026-10',
      cycleStart: '2026-10-10',
      cycleEnd: '2026-11-09',
      gross: 12000,
      advance_deducted: 0,
      borrow_deducted: 0,
      net_paid: 12000,
      salaryUsed: 12000,
      paid_on: '2026-11-10',
      status: 'Paid',
      created_at: '',
      updated_at: '',
    };
    useData.setState({ salaryPayments: [payment] });

    // Absent inside the paid month: saved, and one day's pay (12000 / 30) becomes an open cut.
    await markAttendance(employee.id, '2026-10-20', 'Absent', NOW);
    let adj = await loadTable<SalaryAdjustmentRow>(db, 'salary_adjustments');
    expect(adj).toHaveLength(1);
    expect(adj[0]).toMatchObject({
      employee_id: 'emp-1',
      cycle_id: 'emp-1_cycle_9',
      amount: -400,
      type: 'auto_attendance_change',
      status: 'Open',
      reason: 'Changed after payout: 20-10-2026 (Unmarked -> Absent)',
      source: 'mobile',
    });
    expect((await loadTable<AttendanceRow>(db, 'attendance'))[0]).toMatchObject({ date: '2026-10-20', status: 'Absent' });

    // Changing it back to Present gives the day back (+400).
    await refreshStore();
    await markAttendance(employee.id, '2026-10-20', 'Present', NOW);
    adj = await loadTable<SalaryAdjustmentRow>(db, 'salary_adjustments');
    expect(adj.map((a) => a.amount).sort()).toEqual([-400, 400]);

    // Present on an unmarked paid day changes no money: no adjustment.
    await markAttendance(employee.id, '2026-10-21', 'Present', NOW);
    expect(await loadTable(db, 'salary_adjustments')).toHaveLength(2);

    // Outside the paid month: no adjustment.
    await markAttendance(employee.id, '2026-11-12', 'Absent', NOW);
    expect(await loadTable(db, 'salary_adjustments')).toHaveLength(2);
  });

  it('refuses everything while staff is not synced', async () => {
    useData.setState({ staffSynced: false });
    await expect(markAttendance(employee.id, '2026-11-12', 'Present', NOW)).rejects.toThrow(StaffWriteError);
    await expect(addSalaryAdvance({ employeeId: employee.id, amount: 500, date: TODAY }, NOW)).rejects.toThrow(/not synced/i);
  });
});

describe('markAllPresent', () => {
  it('marks only the employees with no mark yet, and never overwrites one', async () => {
    await markAttendance(employee.id, '2026-11-13', 'Absent', NOW);
    await refreshStore();

    expect(await markAllPresent('2026-11-13', NOW)).toBe(1);
    await refreshStore();
    const rows = await loadTable<AttendanceRow>(db, 'attendance');
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.employee_id === 'emp-1')?.status).toBe('Absent');
    expect(rows.find((r) => r.employee_id === 'emp-2')?.status).toBe('Present');

    expect(await markAllPresent('2026-11-13', NOW)).toBe(0);
  });
});

describe('advances and borrows', () => {
  it('an advance is Open with nothing deducted, dated as given', async () => {
    await addSalaryAdvance({ employeeId: employee.id, amount: 2000, date: '2026-11-10', reason: 'Festival' }, NOW);
    const [row] = await loadTable<SalaryAdvanceRow>(db, 'salary_advances');
    expect(row).toMatchObject({
      employee_id: 'emp-1',
      amount: 2000,
      deducted_amount: 0,
      date: '2026-11-10',
      transaction_date: '2026-11-10',
      status: 'Open',
      kind: 'advance',
      reason: 'Festival',
      source: 'mobile',
    });
    const [queued] = await listByStatus(db, 'pending');
    expect(queued).toMatchObject({ entity: 'salary_advances', op: 'insert' });
  });

  it('a borrow is outstanding with nothing repaid', async () => {
    await addBorrow({ employeeId: employee.id, amount: 3000, date: '2026-11-01' }, NOW);
    const [row] = await loadTable<BorrowRow>(db, 'borrows');
    expect(row).toMatchObject({ employee_id: 'emp-1', amount: 3000, repaid_amount: 0, status: 'outstanding', date: '2026-11-01', transaction_date: '2026-11-01' });
  });

  it('backdating keeps the date given, which is what decides the cycle', async () => {
    await addSalaryAdvance({ employeeId: employee.id, amount: 1500, date: '2026-09-20' }, NOW);
    const [row] = await loadTable<SalaryAdvanceRow>(db, 'salary_advances');
    expect(row.transaction_date).toBe('2026-09-20');
  });

  it('refuses zero, a future date and an unknown employee', async () => {
    await expect(addSalaryAdvance({ employeeId: employee.id, amount: 0, date: TODAY }, NOW)).rejects.toThrow(/greater than zero/);
    await expect(addSalaryAdvance({ employeeId: employee.id, amount: 100, date: '2026-11-20' }, NOW)).rejects.toThrow(/future/i);
    await expect(addBorrow({ employeeId: 'nobody', amount: 100, date: TODAY }, NOW)).rejects.toThrow(/not on this phone/);
  });
});

describe('sending staff entries to the cloud', () => {
  let cloud: FakeCloud;
  beforeEach(() => {
    cloud = new FakeCloud();
  });

  it('puts each entry in its own table, in the shape the desktop reads', async () => {
    await markAttendance(employee.id, '2026-11-12', 'Half Day', NOW);
    await addSalaryAdvance({ employeeId: employee.id, amount: 2000, date: '2026-11-10' }, NOW);
    await addBorrow({ employeeId: employee.id, amount: 3000, date: '2026-11-11' }, NOW);

    const report = await sendOutbox(db, DEVICE, cloud.deps());
    expect(report).toMatchObject({ sent: 3, conflicts: 0, failed: 0 });

    expect(cloud.rows('attendance')).toHaveLength(1);
    expect(cloud.rows('attendance')[0]).toMatchObject({ employee_id: 'emp-1', date: '2026-11-12', status: 'Half Day', source: 'mobile', device: DEVICE });
    expect(cloud.rows('salary_advances')[0]).toMatchObject({ amount: 2000, status: 'Open', kind: 'advance' });
    expect(cloud.rows('borrows')[0]).toMatchObject({ amount: 3000, status: 'outstanding' });
    expect(await listByStatus(db, 'pending')).toEqual([]);
  });

  it('an unmark reaches the cloud as a soft delete, not a removed row', async () => {
    await markAttendance(employee.id, '2026-11-12', 'Absent', NOW);
    await sendOutbox(db, DEVICE, cloud.deps());
    await refreshStore();
    await markAttendance(employee.id, '2026-11-12', null, NOW);
    await sendOutbox(db, DEVICE, cloud.deps());

    const rows = cloud.rows('attendance') as unknown as AttendanceRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0].deleted_at).toBe(NOW.toISOString());
  });

  it('the desktop wins when it changed the same entry first', async () => {
    await markAttendance(employee.id, '2026-11-12', 'Absent', NOW);
    await sendOutbox(db, DEVICE, cloud.deps());
    await refreshStore();

    // The desktop edits that row and bumps its version.
    const id = (await loadTable<AttendanceRow>(db, 'attendance'))[0].id;
    const current = cloud.table('attendance').get(id) as AttendanceRow;
    const edited: AttendanceRow = { ...current, status: 'Present', version: 5, source: 'desktop' };
    cloud.table('attendance').set(id, edited);

    await markAttendance(employee.id, '2026-11-12', 'Half Day', NOW);
    const report = await sendOutbox(db, DEVICE, cloud.deps());
    expect(report).toMatchObject({ sent: 0, conflicts: 1 });
    expect((cloud.table('attendance').get(id) as AttendanceRow).status).toBe('Present');
    const [item] = await listByStatus(db, 'needs_attention');
    expect(item.conflict).toMatchObject({ kind: 'changed_on_desktop' });
  });

  it('says so when the cloud has no staff tables yet, instead of retrying forever', async () => {
    cloud.missing.add('attendance');
    await markAttendance(employee.id, '2026-11-12', 'Present', NOW);
    const report = await sendOutbox(db, DEVICE, cloud.deps());
    expect(report).toMatchObject({ sent: 0, conflicts: 1, failed: 0 });
    const [item] = await listByStatus(db, 'needs_attention');
    expect(String((item.conflict as { message: string }).message)).toContain('BACKEND_CONTRACT');
  });

  it('a duplicate key from the desktop having the same day is explained, not retried', async () => {
    await markAttendance(employee.id, '2026-11-12', 'Present', NOW);
    cloud.failNext = { ok: false, retry: false, error: '23505: duplicate key value violates unique constraint "attendance_employee_id_date_key"' };
    const report = await sendOutbox(db, DEVICE, cloud.deps());
    expect(report).toMatchObject({ conflicts: 1 });
    const [item] = await listByStatus(db, 'needs_attention');
    expect(item.conflict).toMatchObject({ kind: 'changed_on_desktop' });
    expect(String((item.conflict as { message: string }).message)).toContain('already has an entry for that day');
  });

  it('a network failure is retried, not turned into a conflict', async () => {
    await addSalaryAdvance({ employeeId: employee.id, amount: 500, date: TODAY }, NOW);
    cloud.failNext = { ok: false, retry: true, error: 'fetch failed' };
    expect(await sendOutbox(db, DEVICE, cloud.deps())).toMatchObject({ failed: 1, sent: 0, conflicts: 0 });
    expect(await sendOutbox(db, DEVICE, cloud.deps(() => Date.now() + 60_000))).toMatchObject({ sent: 1 });
    expect(cloud.rows('salary_advances')).toHaveLength(1);
  });
});

describe('changeSalaryStart', () => {
  const U = '7d0c7f8e-1b2a-4c3d-9e8f-0a1b2c3d4e5f';
  const emp = { ...employee, id: U };
  beforeEach(() => useData.setState({ employees: [emp] }));

  it('moves the salary start day and queues the employee row', async () => {
    await changeSalaryStart(U, '2026-01-01', NOW);
    const [row] = await loadTable<EmployeeRow>(db, 'employees');
    expect(row).toMatchObject({ id: U, joining_date: '2026-01-01', source: 'mobile', device: DEVICE });
  });

  it('after a payout, refuses a start day that would leave records before it (PC rule)', async () => {
    const payment = { id: 'p1', employeeId: U, month: '2026-01', cycleStart: '2026-01-10', cycleEnd: '2026-02-09', gross: 12000, advance_deducted: 0, borrow_deducted: 0, net_paid: 12000, paid_on: '2026-02-10', status: 'Paid', created_at: '', updated_at: '' } as SalaryPayment;
    useData.setState({ salaryPayments: [payment], attendance: [{ id: 'a1', employeeId: U, date: '2026-01-12', status: 'Present', created_at: '', updated_at: '' }] });
    await expect(changeSalaryStart(U, '2026-01-15', NOW)).rejects.toThrow(/before 15-01-2026/);
    await expect(changeSalaryStart(U, '2026-01-05', NOW)).resolves.toBeUndefined();
  });
});

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CloudUpload, IndianRupee, Plus } from 'lucide-react';
import { Button, Notice, Row, Section, Sheet } from '@/components/ui';
import { useData } from '@/data/store';
import { formatRupees } from '@/lib/format';
import type { Employee } from '@/types';
import { addMonths, formatDayLabel } from '@/utils/roomDayStatus';
import { formatShiftLabel, normalizeAttendanceStatus } from '@/utils/salaryCycleUtils';
import { monthTitle } from '@/lib/format';
import { AttendanceSheet } from './AttendanceSheet';
import { MoneySheet, type MoneyKind } from './MoneySheet';
import { employeeCycleSummaries, openAdvanceBalance, openBorrowBalance, payableNow, type StaffInput } from './summary';

const MARK_STYLE: Record<string, string> = {
  Present: 'bg-status-available/15 text-status-available',
  Absent: 'bg-status-occupied/15 text-status-occupied',
  'Half Day': 'bg-status-maintenance/15 text-status-maintenance',
};

function monthDays(monthStart: string): string[] {
  const y = Number(monthStart.slice(0, 4));
  const m = Number(monthStart.slice(5, 7));
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${monthStart.slice(0, 7)}-${String(i + 1).padStart(2, '0')}`);
}

export function EmployeeSheet({ employee, today, onClose }: { employee: Employee | null; today: string; onClose: () => void }) {
  const { staffRoles, shifts, attendance, salaryAdvances, borrows, salaryAdjustments, salaryPayments, pendingIds } = useData();
  const [month, setMonth] = useState(() => `${today.slice(0, 7)}-01`);
  const [markDay, setMarkDay] = useState<string | null>(null);
  const [money, setMoney] = useState<MoneyKind | null>(null);

  const data: StaffInput = { attendance, salaryAdvances, borrows, salaryAdjustments, salaryPayments };

  const marks = useMemo(() => {
    const map = new Map<string, string>();
    if (!employee) return map;
    for (const a of attendance) if (a.employeeId === employee.id && !a.deleted_at) map.set(a.date, a.status);
    return map;
  }, [attendance, employee]);

  const cycles = useMemo(() => (employee ? employeeCycleSummaries(employee, data, today) : []), [employee, attendance, salaryAdvances, salaryAdjustments, salaryPayments, today]);
  const myAdvances = useMemo(
    () => salaryAdvances.filter((a) => a.employeeId === employee?.id && !a.deleted_at).sort((a, b) => (b.transactionDate ?? b.date).localeCompare(a.transactionDate ?? a.date)),
    [salaryAdvances, employee],
  );
  const myBorrows = useMemo(
    () => borrows.filter((b) => b.employeeId === employee?.id && !b.deleted_at).sort((a, b) => (b.transactionDate ?? b.date).localeCompare(a.transactionDate ?? a.date)),
    [borrows, employee],
  );

  if (!employee) return null;
  const role = staffRoles.find((r) => r.id === employee.roleId);
  const shift = shifts.find((s) => s.id === employee.shiftId);
  const days = monthDays(month);

  return (
    <>
      <Sheet open={!markDay && !money} onClose={onClose} title={employee.name}>
        <Section title="Who">
          <Row label="Role">{role?.name ?? '-'}</Row>
          <Row label="Shift">{formatShiftLabel(shift ? { name: shift.name, startTime: shift.startTime, endTime: shift.endTime } : null)}</Row>
          <Row label="Joined">{formatDayLabel(employee.joiningDate)}</Row>
          <Row label="Monthly salary">{formatRupees(employee.monthlySalary)}</Row>
          {employee.status === 'inactive' && <Row label="Status">Former staff{employee.lastWorkingDate ? `, last day ${formatDayLabel(employee.lastWorkingDate)}` : ''}</Row>}
        </Section>

        <Section title="Now">
          <Row label="Payable for ended cycles">{formatRupees(payableNow(employee, data, today))}</Row>
          <Row label="Advance outstanding">{formatRupees(openAdvanceBalance(employee.id, salaryAdvances))}</Row>
          <Row label="Borrow outstanding">{formatRupees(openBorrowBalance(employee.id, borrows))}</Row>
        </Section>

        <Section
          title="Attendance"
          action={
            <span className="flex items-center">
              <button type="button" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))} className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
                <ChevronLeft size={20} />
              </button>
              <span className="min-w-[96px] text-center text-xs font-semibold">{monthTitle(month)}</span>
              <button type="button" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))} className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
                <ChevronRight size={20} />
              </button>
            </span>
          }
        >
          <div className="grid grid-cols-7 gap-1 p-2">
            {days.map((d) => {
              const mark = marks.get(d);
              const norm = normalizeAttendanceStatus(mark);
              const outside = d < employee.joiningDate || d > today;
              return (
                <button
                  key={d}
                  type="button"
                  disabled={outside}
                  onClick={() => setMarkDay(d)}
                  aria-label={`${formatDayLabel(d)}${mark ? `, ${mark}` : ', not marked'}`}
                  className={`flex min-h-touch flex-col items-center justify-center rounded-md text-xs font-semibold disabled:opacity-30 ${
                    norm ? MARK_STYLE[norm] : 'bg-secondary text-secondary-foreground'
                  }`}
                >
                  {Number(d.slice(8, 10))}
                  {norm && <span className="text-[9px] font-bold">{norm === 'Half Day' ? 'HD' : norm[0]}</span>}
                </button>
              );
            })}
          </div>
          <p className="px-4 pb-3 text-xs text-muted-foreground">Tap a day to mark it. Unmarked days count as present.</p>
        </Section>

        <Section title="Salary cycles">
          {cycles.slice(0, 6).map((c) => (
            <div key={c.cycle.id} className="border-b px-4 py-3 last:border-b-0">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">
                  {formatDayLabel(c.cycle.startDate)} – {formatDayLabel(c.cycle.endDate)}
                </span>
                <span className="text-xs font-semibold uppercase text-muted-foreground">{c.cycle.status}</span>
              </div>
              <dl className="mt-1 grid grid-cols-2 gap-x-4 text-sm">
                <dt className="text-muted-foreground">Earned</dt>
                <dd className="text-right">{formatRupees(c.earned)}</dd>
                {c.deduction > 0 && (
                  <>
                    <dt className="text-muted-foreground">
                      Deducted ({c.attendance.absentDays} absent{c.attendance.halfDays ? `, ${c.attendance.halfDays} half` : ''})
                    </dt>
                    <dd className="text-right text-destructive">− {formatRupees(c.deduction)}</dd>
                  </>
                )}
                {c.advances > 0 && (
                  <>
                    <dt className="text-muted-foreground">Advances</dt>
                    <dd className="text-right text-destructive">− {formatRupees(c.advances)}</dd>
                  </>
                )}
                {!!c.debtIn && (
                  <>
                    <dt className="text-muted-foreground">Debt brought in</dt>
                    <dd className="text-right text-destructive">− {formatRupees(c.debtIn)}</dd>
                  </>
                )}
                {c.payable === null ? (
                  <>
                    <dt className="text-muted-foreground">Payable</dt>
                    <dd className="text-right text-muted-foreground">still running</dd>
                  </>
                ) : (
                  <>
                    <dt className="font-semibold">{c.cycle.status === 'Paid' ? 'Paid' : 'Payable'}</dt>
                    <dd className="text-right font-bold">{formatRupees(c.netPayable ?? 0)}</dd>
                  </>
                )}
              </dl>
              {c.cycle.hasAttendanceChangedAfter && <p className="mt-1 text-xs text-status-maintenance">Attendance changed after this slip was paid. The desktop settles the difference.</p>}
            </div>
          ))}
          <p className="px-4 py-3 text-xs text-muted-foreground">Read only. Payouts and slips are done on the desktop (Phase 5).</p>
        </Section>

        <Section title="Advances">
          {myAdvances.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">None.</p>
          ) : (
            myAdvances.slice(0, 8).map((a) => (
              <Row key={a.id} label={`${formatDayLabel(a.transactionDate ?? a.date)}${a.kind === 'debt' ? ' · debt' : ''}${a.reason ? ` · ${a.reason}` : ''}`}>
                {formatRupees(a.amount)} {a.status === 'Open' ? '' : `(${a.status})`}
                {pendingIds.includes(a.id) ? <CloudUpload size={13} className="ml-1 inline text-status-reserved" aria-label="waiting to sync" /> : null}
              </Row>
            ))
          )}
        </Section>

        <Section title="Borrows">
          {myBorrows.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">None.</p>
          ) : (
            myBorrows.slice(0, 8).map((b) => (
              <Row key={b.id} label={`${formatDayLabel(b.transactionDate ?? b.date)}${b.reason ? ` · ${b.reason}` : ''}`}>
                {formatRupees(b.amount)} {b.status === 'outstanding' ? '' : `(${b.status})`}
                {pendingIds.includes(b.id) ? <CloudUpload size={13} className="ml-1 inline text-status-reserved" aria-label="waiting to sync" /> : null}
              </Row>
            ))
          )}
        </Section>

        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => setMoney('advance')}>
            <Plus size={18} aria-hidden /> Advance
          </Button>
          <Button variant="secondary" onClick={() => setMoney('borrow')}>
            <IndianRupee size={18} aria-hidden /> Borrow
          </Button>
        </div>
        <Notice>No add or edit employee, no payout and no Aadhaar on the phone.</Notice>
      </Sheet>

      <AttendanceSheet employee={markDay ? employee : null} date={markDay ?? today} current={markDay ? (marks.get(markDay) ?? null) : null} onClose={() => setMarkDay(null)} />
      <MoneySheet employee={money ? employee : null} kind={money ?? 'advance'} today={today} onClose={() => setMoney(null)} />
    </>
  );
}

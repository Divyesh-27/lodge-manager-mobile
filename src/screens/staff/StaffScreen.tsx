import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CloudUpload } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { Button, Empty, Notice, StatusPill } from '@/components/ui';
import { markAllPresent } from '@/data/staffWrites';
import { useData } from '@/data/store';
import { formatRupees, weekdayShort } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import type { Employee } from '@/types';
import { addDays, formatDayLabel } from '@/utils/roomDayStatus';
import { normalizeAttendanceStatus } from '@/utils/salaryCycleUtils';
import { AttendanceSheet } from './AttendanceSheet';
import { EmployeeSheet } from './EmployeeSheet';
import { payableNow, type StaffInput } from './summary';

const MARK_CHIP: Record<string, string> = {
  Present: 'bg-status-available/15 text-status-available',
  Absent: 'bg-status-occupied/15 text-status-occupied',
  'Half Day': 'bg-status-maintenance/15 text-status-maintenance',
};

export function StaffScreen({ onBack }: { onBack?: () => void } = {}) {
  const today = useToday();
  const { employees, attendance, salaryAdvances, borrows, salaryAdjustments, salaryPayments, staffSynced, cacheLoaded, pendingIds } = useData();
  const [date, setDate] = useState(today);
  const [open, setOpen] = useState<Employee | null>(null);
  const [marking, setMarking] = useState<Employee | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const data: StaffInput = { attendance, salaryAdvances, borrows, salaryAdjustments, salaryPayments };
  // Removed (inactive) staff are hidden, as on the desktop's attendance list.
  const active = useMemo(() => employees.filter((e) => !e.deleted_at && e.status !== 'inactive'), [employees]);

  const markOn = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of attendance) if (a.date === date && !a.deleted_at) map.set(a.employeeId, a.status);
    return map;
  }, [attendance, date]);

  const unmarkedCount = active.filter((e) => e.status === 'active' && date >= e.joiningDate && !markOn.has(e.id)).length;

  const allPresent = async () => {
    setBusy(true);
    setError(null);
    try {
      const n = await markAllPresent(date);
      if (n === 0) setError('Everyone already has a mark for this day.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Staff" onBack={onBack}>
        <div className="flex items-center justify-between px-2 pb-2">
          <Button variant="ghost" aria-label="Previous day" onClick={() => setDate((d) => addDays(d, -1))} className="w-14">
            <ChevronLeft size={26} />
          </Button>
          <div className="flex-1 text-center">
            <div className="text-lg font-bold">
              {weekdayShort(date)} {formatDayLabel(date)}
              {date === today ? <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">Today</span> : null}
            </div>
          </div>
          <Button variant="ghost" aria-label="Next day" onClick={() => setDate((d) => addDays(d, 1))} className="w-14" disabled={date >= today}>
            <ChevronRight size={26} />
          </Button>
        </div>
      </ScreenHeader>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {!staffSynced && (
          <Notice tone="warn">
            Staff is not synced yet. The desktop keeps employees, attendance and advances in its own database and does not publish them to the cloud, so this screen is empty and
            nothing can be saved from the phone. See docs/BACKEND_CONTRACT.md section 4.
          </Notice>
        )}

        {!cacheLoaded ? (
          <Empty>Loading…</Empty>
        ) : active.length === 0 ? (
          <Empty>{staffSynced ? 'No employees yet.' : 'Nothing to show until the staff tables are synced.'}</Empty>
        ) : (
          <ul className="space-y-2">
            {active.map((e) => {
              const mark = markOn.get(e.id);
              const norm = normalizeAttendanceStatus(mark);
              const beforeJoining = date < e.joiningDate;
              return (
                <li key={e.id} className="overflow-hidden rounded-xl border bg-card">
                  <button type="button" onClick={() => setOpen(e)} className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left active:bg-secondary">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-semibold">{e.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {formatRupees(e.monthlySalary)}/month · payable {formatRupees(payableNow(e, data, today))}
                      </span>
                    </span>
                    {e.status === 'inactive' && <StatusPill state="maintenance" />}
                  </button>
                  <div className="flex items-center justify-between border-t px-3 py-2">
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${norm ? MARK_CHIP[norm] : 'bg-secondary text-muted-foreground'}`}>
                      {mark ?? (beforeJoining ? 'Not joined yet' : 'Not marked (present)')}
                    </span>
                    <span className="flex items-center gap-2">
                      {pendingIds.some((id) => attendance.some((a) => a.id === id && a.employeeId === e.id && a.date === date)) && (
                        <CloudUpload size={14} className="text-status-reserved" aria-label="waiting to sync" />
                      )}
                      <Button variant="outline" className="px-3 text-sm" disabled={beforeJoining || !staffSynced} onClick={() => setMarking(e)}>
                        Mark
                      </Button>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {error && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            {error}
          </div>
        )}
      </div>

      {staffSynced && active.length > 0 && (
        <div className="pb-safe border-t bg-card px-4 pt-3">
          <Button className="mb-3 min-h-[56px] w-full" disabled={busy || unmarkedCount === 0} onClick={() => void allPresent()}>
            {unmarkedCount === 0 ? 'Everyone is marked' : `Mark ${unmarkedCount} present`}
          </Button>
        </div>
      )}

      <AttendanceSheet employee={marking} date={date} current={marking ? (markOn.get(marking.id) ?? null) : null} onClose={() => setMarking(null)} />
      <EmployeeSheet employee={open} today={today} onClose={() => setOpen(null)} />
    </div>
  );
}

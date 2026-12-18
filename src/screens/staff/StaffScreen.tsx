import { useCallback, useMemo, useRef, useState } from 'react';
import { CheckCheck, CloudUpload, Undo2, UserPlus } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { Button, Empty, Notice } from '@/components/ui';
import { markAttendance } from '@/data/staffWrites';
import { useData } from '@/data/store';
import { formatRupees, weekdayShort } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import type { Employee } from '@/types';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { normalizeAttendanceStatus, type AttendanceMark } from '@/utils/salaryCycleUtils';
import { MARKS, markInfo } from './marks';
import { EmployeeSheet } from './EmployeeForm';
import { PersonScreen } from './PersonScreen';
import { payableNow, type StaffInput } from './summary';

/** Staff, laid out like Mauli Bhoj's phone app: today at a glance, then each person. */
export function StaffScreen({ onBack }: { onBack?: () => void } = {}) {
  const today = useToday();
  const { employees, attendance, salaryAdvances, borrows, salaryAdjustments, salaryPayments, staffRoles, shifts, staffSynced, cacheLoaded, pendingIds } = useData();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<string[] | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const data: StaffInput = { attendance, salaryAdvances, borrows, salaryAdjustments, salaryPayments };
  // Working first, then those who left.
  const list = useMemo(
    () => employees.filter((e) => !e.deleted_at).sort((a, b) => (a.status === 'inactive' ? 1 : 0) - (b.status === 'inactive' ? 1 : 0) || a.name.localeCompare(b.name)),
    [employees],
  );
  const working = list.filter((e) => e.status === 'active');

  const todayMark = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of attendance) if (a.date === today && !a.deleted_at) map.set(a.employeeId, a.status);
    return map;
  }, [attendance, today]);

  const counts = useMemo(() => {
    let p = 0;
    let h = 0;
    let a = 0;
    let u = 0;
    for (const e of working) {
      if (today < e.joiningDate) continue;
      const m = normalizeAttendanceStatus(todayMark.get(e.id));
      if (m === 'Present') p++;
      else if (m === 'Half Day') h++;
      else if (m === 'Absent') a++;
      else u++;
    }
    return { p, h, a, u };
  }, [working, todayMark, today]);

  const toPay = useMemo(() => working.reduce((s, e) => s + payableNow(e, data, today), 0), [working, attendance, salaryAdvances, salaryAdjustments, salaryPayments, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const quick = (e: Employee, mark: AttendanceMark) => {
    const cur = normalizeAttendanceStatus(todayMark.get(e.id));
    void run(() => markAttendance(e.id, today, cur === mark ? null : mark));
  };

  const allPresent = () =>
    void run(async () => {
      const ids = working.filter((e) => today >= e.joiningDate && !todayMark.has(e.id)).map((e) => e.id);
      if (!ids.length) return;
      for (const id of ids) await markAttendance(id, today, 'Present');
      setUndo(ids);
      if (undoTimer.current) clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setUndo(null), 8000);
    });
  const undoAll = () =>
    void run(async () => {
      const ids = undo ?? [];
      setUndo(null);
      for (const id of ids) await markAttendance(id, today, null);
    });

  const roleOf = useCallback((e: Employee) => staffRoles.find((r) => r.id === e.roleId)?.name ?? '', [staffRoles]);
  const shiftOf = useCallback((e: Employee) => shifts.find((s) => s.id === e.shiftId)?.name ?? '', [shifts]);

  const open = openId ? list.find((e) => e.id === openId) ?? null : null;
  if (open) return <PersonScreen employee={open} onBack={() => setOpenId(null)} />;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Staff" onBack={onBack} />

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 pb-safe">
        {!staffSynced && <Notice tone="warn">Staff is not synced yet, so nothing can be saved from the phone.</Notice>}

        <div className="grid grid-cols-4 gap-2">
          <MiniStat label="Present" value={counts.p} cls="text-status-available" />
          <MiniStat label="Half day" value={counts.h} cls="text-status-maintenance" />
          <MiniStat label="Absent" value={counts.a} cls="text-status-occupied" />
          <MiniStat label="Not marked" value={counts.u} cls="text-foreground" />
        </div>

        {toPay > 0 && (
          <div className="flex items-center justify-between rounded-xl border bg-card px-4 py-3">
            <span className="text-sm font-semibold text-muted-foreground">Salary to pay now</span>
            <span className="text-xl font-bold text-accent">{formatRupees(toPay)}</span>
          </div>
        )}

        {undo ? (
          <div className="animate-in fade-in flex items-center gap-3 rounded-xl border bg-card p-3">
            <span className="flex-1 text-base font-semibold">{undo.length} marked present</span>
            <Button variant="outline" onClick={undoAll}>
              <Undo2 size={18} aria-hidden /> Undo
            </Button>
          </div>
        ) : (
          <Button className="min-h-[56px] w-full bg-status-available text-white" disabled={!staffSynced || counts.u === 0} onClick={allPresent}>
            <CheckCheck size={22} aria-hidden /> {counts.u === 0 ? 'Everyone is marked' : 'Mark everyone present'}
          </Button>
        )}

        {error && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            {error}
          </div>
        )}

        <p className="px-1 pt-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Today · {weekdayShort(today)} {formatDayLabel(today)}
        </p>

        {!cacheLoaded ? (
          <Empty>Loading…</Empty>
        ) : (
          <ul className="space-y-2">
            {list.map((e) => {
              const off = e.status === 'inactive';
              const info = markInfo(todayMark.get(e.id));
              const beforeJoining = today < e.joiningDate;
              const waiting = pendingIds.some((id) => attendance.some((a) => a.id === id && a.employeeId === e.id && a.date === today));
              return (
                <li key={e.id} className={`overflow-hidden rounded-xl border bg-card ${off ? 'opacity-60' : ''}`}>
                  <button type="button" onClick={() => setOpenId(e.id)} className="flex w-full items-center gap-3 px-3 pb-2 pt-3 text-left active:bg-secondary">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xl font-bold text-accent">{e.name.slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-lg font-bold">{e.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {[roleOf(e), shiftOf(e), off ? 'Left' : beforeJoining ? `Joins ${formatDayLabel(e.joiningDate)}` : ''].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {waiting && <CloudUpload size={14} className="text-status-reserved" aria-label="waiting to sync" />}
                    {info && <span className={`flex h-9 min-w-[2.25rem] items-center justify-center rounded-full px-2 text-sm font-bold ${info.on}`}>{info.short}</span>}
                  </button>
                  {!off && !beforeJoining && (
                    <div className="grid grid-cols-3 gap-1.5 px-3 pb-3">
                      {MARKS.map((m) => {
                        const on = info?.mark === m.mark;
                        return (
                          <button
                            key={m.mark}
                            type="button"
                            disabled={!staffSynced}
                            onClick={() => quick(e, m.mark)}
                            aria-pressed={on}
                            className={`min-h-[52px] rounded-xl text-base font-semibold transition-colors disabled:opacity-40 ${on ? m.on : 'bg-secondary text-foreground'}`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {staffSynced && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-accent/40 bg-card/60 text-lg font-bold text-accent active:bg-card"
          >
            <UserPlus size={22} aria-hidden /> Add staff
          </button>
        )}
      </div>

      {adding && <EmployeeSheet employee={null} roles={staffRoles} shifts={shifts} onClose={() => setAdding(false)} />}
    </div>
  );
}

function MiniStat({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className="rounded-xl border bg-card px-2 py-2.5 text-center">
      <div className={`text-2xl font-bold ${cls}`}>{value}</div>
      <div className="text-[0.7rem] font-bold uppercase leading-tight tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}

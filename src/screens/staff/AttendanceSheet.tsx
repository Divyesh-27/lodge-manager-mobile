import { useState } from 'react';
import { Ban, Check, CircleSlash, Clock } from 'lucide-react';
import { Notice, Sheet, SheetOption } from '@/components/ui';
import { markAttendance } from '@/data/staffWrites';
import type { Employee } from '@/types';
import { normalizeAttendanceStatus, type AttendanceMark } from '@/utils/salaryCycleUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';

/** Present, Absent, Half Day and Unmark for one employee on one day (PRD screen 8). */
export function AttendanceSheet({
  employee,
  date,
  current,
  onClose,
}: {
  employee: Employee | null;
  date: string;
  /** The stored mark, or null when the day is unmarked. */
  current: string | null;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = async (status: AttendanceMark | null) => {
    if (!employee) return;
    setBusy(true);
    setError(null);
    try {
      await markAttendance(employee.id, date, status);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const marked = normalizeAttendanceStatus(current);
  const options: { mark: AttendanceMark; icon: typeof Check; description: string }[] = [
    { mark: 'Present', icon: Check, description: 'A full day of pay' },
    { mark: 'Absent', icon: CircleSlash, description: 'One day of pay is deducted' },
    { mark: 'Half Day', icon: Clock, description: 'Half a day of pay is deducted' },
  ];

  return (
    <Sheet open={!!employee} onClose={onClose} title={employee ? `${employee.name} · ${formatDayLabel(date)}` : ''}>
      {employee && (
        <>
          <div className="text-sm text-muted-foreground">{current ? `Marked ${current}.` : 'Not marked, which counts as present.'}</div>
          {options.map(({ mark, icon: Icon, description }) => (
            <SheetOption
              key={mark}
              icon={<Icon size={26} />}
              title={marked === mark ? `${mark} (current)` : mark}
              description={description}
              disabled={busy}
              onClick={() => void apply(mark)}
            />
          ))}
          <SheetOption
            icon={<Ban size={26} />}
            title="Unmark"
            description="Back to unmarked, which still counts as present"
            tone="muted"
            disabled={busy || !current}
            onClick={() => void apply(null)}
          />
          {error && (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
              {error}
            </div>
          )}
          <Notice>An unmarked day is never an absence. Only Absent and Half Day reduce pay.</Notice>
        </>
      )}
    </Sheet>
  );
}

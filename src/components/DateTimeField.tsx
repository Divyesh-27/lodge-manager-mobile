import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { fromTimeParts, joinDateTime, splitDateTime, toTimeParts, type Meridiem } from '@/lib/datetime';
import { monthTitle } from '@/lib/format';
import { formatTime12h } from '@/utils/salaryCycleUtils';
import { addMonths, formatDayLabel, todayStr } from '@/utils/roomDayStatus';
import { Field } from './fields';
import { Button, Sheet } from './ui';

/**
 * Date and date-time pickers that always show DD-MM-YYYY and a 12-hour clock.
 * Android's own inputs follow the phone's locale (11/14/2026), so these
 * replace them everywhere. Values stay local "YYYY-MM-DD" / "YYYY-MM-DDTHH:mm".
 */

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

/** The month grid, Monday first, with blanks before the 1st. */
function monthCells(monthStart: string): (string | null)[] {
  const y = Number(monthStart.slice(0, 4));
  const m = Number(monthStart.slice(5, 7));
  const first = new Date(y, m - 1, 1).getDay(); // 0 = Sunday
  const lead = (first + 6) % 7;
  const n = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= n; d++) cells.push(`${monthStart.slice(0, 7)}-${String(d).padStart(2, '0')}`);
  return cells;
}

function CalendarGrid({ value, min, max, onPick }: { value: string; min?: string; max?: string; onPick: (date: string) => void }) {
  const [month, setMonth] = useState(() => `${(value || todayStr()).slice(0, 7)}-01`);
  const today = todayStr();
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))} className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
          <ChevronLeft size={22} />
        </button>
        <span className="text-base font-bold">{monthTitle(month)}</span>
        <button type="button" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))} className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
          <ChevronRight size={22} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-1 text-xs font-semibold text-muted-foreground">
            {w}
          </span>
        ))}
        {monthCells(month).map((d, i) => {
          if (!d) return <span key={`blank-${i}`} />;
          const off = (min && d < min) || (max && d > max);
          const on = d === value;
          return (
            <button
              key={d}
              type="button"
              disabled={!!off}
              onClick={() => onPick(d)}
              aria-label={formatDayLabel(d)}
              aria-pressed={on}
              className={`flex min-h-touch items-center justify-center rounded-lg text-sm font-semibold disabled:opacity-25 ${
                on ? 'bg-accent text-accent-foreground' : d === today ? 'border border-accent text-accent' : 'active:bg-secondary'
              }`}
            >
              {Number(d.slice(8, 10))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const triggerCls = 'flex min-h-[52px] w-full min-w-0 items-center justify-between gap-2 rounded-lg border bg-background px-4 text-left text-base';

/** A date (DD-MM-YYYY). */
export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  hint,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  hint?: string;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Field label={label} hint={hint} error={error}>
        <button type="button" onClick={() => setOpen(true)} className={triggerCls}>
          <span className="truncate">{value ? formatDayLabel(value) : 'Pick a date'}</span>
          <CalendarDays size={20} className="shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </Field>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <CalendarGrid
          value={value}
          min={min}
          max={max}
          onPick={(d) => {
            onChange(d);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

const selectCls = 'min-h-[52px] w-full min-w-0 rounded-lg border bg-background px-2 text-center text-lg font-semibold';

/** A date and a 12-hour time ("14-11-2026, 5:02 AM"). */
export function DateTimeField({
  label,
  value,
  onChange,
  min,
  max,
  hint,
  error,
}: {
  label: string;
  /** Local "YYYY-MM-DDTHH:mm". */
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  hint?: string;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const { date, time } = splitDateTime(value);
  const [draftDate, setDraftDate] = useState(date);
  const [parts, setParts] = useState(() => toTimeParts(time));

  const start = () => {
    setDraftDate(date);
    setParts(toTimeParts(time));
    setOpen(true);
  };
  const done = () => {
    onChange(joinDateTime(draftDate, fromTimeParts(parts)));
    setOpen(false);
  };

  return (
    <>
      <Field label={label} hint={hint} error={error}>
        <button type="button" onClick={start} className={triggerCls}>
          <span className="truncate">{value ? `${formatDayLabel(date)}, ${formatTime12h(time)}` : 'Pick a date and time'}</span>
          <CalendarDays size={20} className="shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </Field>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <CalendarGrid value={draftDate} min={min} max={max} onPick={setDraftDate} />
        <div>
          <div className="mb-1 text-sm font-semibold">Time</div>
          <div className="grid grid-cols-[1fr_auto_1fr_1.2fr] items-center gap-2">
            <select aria-label="Hour" value={parts.hour} onChange={(e) => setParts((p) => ({ ...p, hour: Number(e.target.value) }))} className={selectCls}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
            <span className="text-lg font-bold">:</span>
            <select aria-label="Minute" value={parts.minute} onChange={(e) => setParts((p) => ({ ...p, minute: Number(e.target.value) }))} className={selectCls}>
              {MINUTES.map((m) => (
                <option key={m} value={m}>
                  {String(m).padStart(2, '0')}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-1">
              {(['AM', 'PM'] as Meridiem[]).map((x) => (
                <button
                  key={x}
                  type="button"
                  onClick={() => setParts((p) => ({ ...p, meridiem: x }))}
                  aria-pressed={parts.meridiem === x}
                  className={`min-h-[52px] rounded-lg text-sm font-bold ${parts.meridiem === x ? 'bg-accent text-accent-foreground' : 'bg-secondary text-secondary-foreground'}`}
                >
                  {x}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="rounded-lg bg-secondary/60 px-4 py-3 text-center text-base font-semibold">
          {formatDayLabel(draftDate)}, {formatTime12h(fromTimeParts(parts))}
        </div>
        <Button className="min-h-[56px] w-full" onClick={done}>
          Done
        </Button>
      </Sheet>
    </>
  );
}

/**
 * A time of day ("HH:MM", 24-hour) shown and picked on a 12-hour clock
 * (14 Dec 2026, for the lodge checkout time). Not the phone's own picker.
 */
export function TimeField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState(() => toTimeParts(value));
  return (
    <>
      <Field label={label} hint={hint}>
        <button
          type="button"
          onClick={() => {
            setParts(toTimeParts(value));
            setOpen(true);
          }}
          className={triggerCls}
        >
          <span className="truncate">{formatTime12h(value)}</span>
          <Clock size={20} className="shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </Field>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <div className="grid grid-cols-[1fr_auto_1fr_1.2fr] items-center gap-2">
          <select aria-label="Hour" value={parts.hour} onChange={(e) => setParts((p) => ({ ...p, hour: Number(e.target.value) }))} className={selectCls}>
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
          <span className="text-lg font-bold">:</span>
          <select aria-label="Minute" value={parts.minute} onChange={(e) => setParts((p) => ({ ...p, minute: Number(e.target.value) }))} className={selectCls}>
            {MINUTES.map((m) => (
              <option key={m} value={m}>
                {String(m).padStart(2, '0')}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-1">
            {(['AM', 'PM'] as Meridiem[]).map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setParts((p) => ({ ...p, meridiem: x }))}
                aria-pressed={parts.meridiem === x}
                className={`min-h-[52px] rounded-lg text-sm font-bold ${parts.meridiem === x ? 'bg-accent text-accent-foreground' : 'bg-secondary text-secondary-foreground'}`}
              >
                {x}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-lg bg-secondary/60 px-4 py-3 text-center text-base font-semibold">{formatTime12h(fromTimeParts(parts))}</div>
        <Button
          className="w-full"
          onClick={() => {
            onChange(fromTimeParts(parts));
            setOpen(false);
          }}
        >
          Done
        </Button>
      </Sheet>
    </>
  );
}

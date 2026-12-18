import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, IndianRupee, Phone, Plus, Printer, Trash2, Undo2, UserCog, Wallet } from 'lucide-react';
import { DateField } from '@/components/DateTimeField';
import { NumberField, TextField } from '@/components/fields';
import { PdfActions } from '@/components/PdfActions';
import { ScreenHeader } from '@/components/Placeholder';
import { Button, Empty, Sheet } from '@/components/ui';
import { addSalaryAdvance, changeSalaryStart, deleteEmployeeEverything, markAttendance, paySalary, removeSalaryAdvance, setEmployeeWorking, undoSalaryPayment } from '@/data/staffWrites';
import { cyclesOf, payableCycle, planPayout, shortSlipFromPayment, shortSlipFromPlan, type ShortSlip } from '@/data/staffPayout';
import { useData } from '@/data/store';
import { useBackHandler } from '@/lib/backStack';
import { formatRupees, monthTitle } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { salarySlipJob } from '@/print/deliver';
import type { Employee, SalaryAdvance } from '@/types';
import { addMonths, formatDayLabel } from '@/utils/roomDayStatus';
import { describeJoiningDateChange, formatShiftLabel, type AttendanceMark, type SalaryCycle } from '@/utils/salaryCycleUtils';
import { EmployeeSheet } from './EmployeeForm';
import { MARKS, markInfo } from './marks';
import type { StaffInput } from './summary';

type Tab = 'att' | 'adv' | 'salary' | 'details';
const TABS: { v: Tab; label: string; icon: typeof CalendarDays }[] = [
  { v: 'att', label: 'Attendance', icon: CalendarDays },
  { v: 'adv', label: 'Advance', icon: Wallet },
  { v: 'salary', label: 'Salary', icon: IndianRupee },
  { v: 'details', label: 'Details', icon: UserCog },
];

/** "23rd" for 2026-10-23. */
export const dayOrdinal = (date: string) => {
  const d = Number(date.slice(8, 10));
  const suf = d % 100 >= 11 && d % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][d % 10] ?? 'th';
  return `${d}${suf}`;
};
const monthSpan = (start: string) => {
  const d = Number(start.slice(8, 10));
  return d === 1 ? 'the 1st to the end of the month' : `the ${dayOrdinal(start)} to the ${dayOrdinal(`2000-01-${String(d - 1).padStart(2, '0')}`)}`;
};

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One person, like Mauli Bhoj's phone app: attendance calendar, advances, salary months and details. */
export function PersonScreen({ employee, onBack }: { employee: Employee; onBack: () => void }) {
  const { staffRoles, shifts } = useData();
  const [tab, setTab] = useState<Tab>('att');
  useBackHandler(true, onBack);
  const role = staffRoles.find((r) => r.id === employee.roleId)?.name ?? '';
  const off = employee.status === 'inactive';

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        title={employee.name}
        onBack={onBack}
        right={
          employee.phone ? (
            <a href={`tel:${employee.phone}`} aria-label={`Call ${employee.name}`} className="flex h-12 w-12 items-center justify-center rounded-full text-accent active:bg-secondary">
              <Phone size={22} />
            </a>
          ) : undefined
        }
      >
        <p className="px-4 pb-2 text-sm text-muted-foreground">
          {[role, `${formatRupees(employee.monthlySalary)} a month`, off ? 'Left' : ''].filter(Boolean).join(' · ')}
        </p>
        <div className="grid grid-cols-4 gap-1 px-3 pb-2" role="tablist">
          {TABS.map(({ v, label, icon: Icon }) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={tab === v}
              onClick={() => setTab(v)}
              className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl text-[0.8rem] font-semibold ${tab === v ? 'bg-accent text-accent-foreground' : 'bg-secondary text-foreground'}`}
            >
              <Icon size={18} aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </ScreenHeader>
      <div key={tab} className="animate-in fade-in min-h-0 flex-1 space-y-3 overflow-y-auto p-4 pb-safe">
        {tab === 'att' && <Attendance e={employee} />}
        {tab === 'adv' && <Advances e={employee} />}
        {tab === 'salary' && <Salary e={employee} role={role} />}
        {tab === 'details' && <Details e={employee} role={role} shift={shifts.find((s) => s.id === employee.shiftId)} onDeleted={onBack} />}
      </div>
    </div>
  );
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
      {error}
    </div>
  ) : null;
}

/** A button that asks once before doing something that matters. */
function Confirm({ label, question, yes, onYes, danger, disabled }: { label: React.ReactNode; question: string; yes: string; onYes: () => void; danger?: boolean; disabled?: boolean }) {
  const [ask, setAsk] = useState(false);
  if (!ask)
    return (
      <Button variant={danger ? 'outline' : 'primary'} className={`min-h-[56px] w-full ${danger ? '!text-destructive' : ''}`} disabled={disabled} onClick={() => setAsk(true)}>
        {label}
      </Button>
    );
  return (
    <div className="animate-in fade-in space-y-2 rounded-xl border bg-card p-3">
      <p className="text-base font-semibold">{question}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => setAsk(false)}>
          No
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          onClick={() => {
            setAsk(false);
            onYes();
          }}
        >
          {yes}
        </Button>
      </div>
    </div>
  );
}

// ---------- Attendance ----------

function Attendance({ e }: { e: Employee }) {
  const today = useToday();
  const { attendance, salaryAdvances } = useData();
  const [month, setMonth] = useState(() => `${today.slice(0, 7)}-01`);
  const [day, setDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const marks = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of attendance) if (a.employeeId === e.id && !a.deleted_at) map.set(a.date, a.status);
    return map;
  }, [attendance, e.id]);
  const advDays = useMemo(() => {
    const set = new Set<string>();
    for (const a of salaryAdvances) if (a.employeeId === e.id && !a.deleted_at && a.kind !== 'debt') set.add(a.transactionDate || a.date);
    return set;
  }, [salaryAdvances, e.id]);

  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const days = new Date(y, m, 0).getDate();
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday first
  const dateOf = (d: number) => `${month.slice(0, 7)}-${String(d).padStart(2, '0')}`;

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (let d = 1; d <= days; d++) {
      const info = markInfo(marks.get(dateOf(d)));
      if (info) c[info.short] = (c[info.short] ?? 0) + 1;
    }
    return c;
  }, [marks, month, days]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (date: string, mark: AttendanceMark | null) => {
    setError(null);
    markAttendance(e.id, date, mark)
      .then(() => setDay(null))
      .catch((err) => setError(errText(err)));
  };
  const cur = day ? markInfo(marks.get(day)) : null;

  return (
    <>
      <div className="flex items-center justify-between rounded-xl border bg-card px-1">
        <button type="button" aria-label="Previous month" onClick={() => setMonth((v) => addMonths(v, -1))} className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
          <ChevronLeft size={22} />
        </button>
        <span className="text-base font-bold">{monthTitle(month)}</span>
        <button
          type="button"
          aria-label="Next month"
          disabled={month >= `${today.slice(0, 7)}-01`}
          onClick={() => setMonth((v) => addMonths(v, 1))}
          className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary disabled:opacity-30"
        >
          <ChevronRight size={22} />
        </button>
      </div>

      <div className="rounded-xl border bg-card p-3">
        <div className="mb-1 grid grid-cols-7 gap-1 text-center text-xs font-bold text-muted-foreground">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: lead }).map((_, i) => (
            <span key={`e${i}`} />
          ))}
          {Array.from({ length: days }).map((_, i) => {
            const date = dateOf(i + 1);
            const info = markInfo(marks.get(date));
            const blocked = date > today || date < e.joiningDate;
            return (
              <button
                key={date}
                type="button"
                disabled={blocked}
                onClick={() => setDay(date)}
                aria-label={`${formatDayLabel(date)}${info ? `, ${info.label}` : ''}`}
                className={`relative flex aspect-square flex-col items-center justify-center rounded-xl text-base font-bold leading-none disabled:opacity-30 ${info ? info.on : 'bg-secondary text-foreground'} ${
                  date === today ? 'ring-2 ring-accent ring-offset-1 ring-offset-card' : ''
                }`}
              >
                {i + 1}
                {info && <span className="mt-0.5 text-[0.6rem] font-bold opacity-90">{info.short}</span>}
                {advDays.has(date) && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-destructive" aria-label="advance given" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {MARKS.filter((x) => counts[x.short]).map((x) => (
          <span key={x.short} className={`rounded-full px-3 py-1 text-sm font-bold ${x.on}`}>
            {x.short} {counts[x.short]}
          </span>
        ))}
        <span className="px-1 py-1 text-sm text-muted-foreground">Not marked = present. Red dot = advance.</span>
      </div>
      <ErrorLine error={error} />

      <Sheet open={!!day} onClose={() => setDay(null)} title={day ? formatDayLabel(day) : ''}>
        {day && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {MARKS.map((x) => (
                <button key={x.mark} type="button" onClick={() => set(day, x.mark)} className={`min-h-[56px] rounded-xl text-base font-bold ${cur?.mark === x.mark ? x.on : 'bg-secondary text-foreground'}`}>
                  {x.label}
                </button>
              ))}
            </div>
            {cur && (
              <Button variant="ghost" className="w-full" onClick={() => set(day, null)}>
                Clear mark
              </Button>
            )}
            <ErrorLine error={error} />
          </div>
        )}
      </Sheet>
    </>
  );
}

// ---------- Advance ----------

function Advances({ e }: { e: Employee }) {
  const today = useToday();
  const { salaryAdvances } = useData();
  const [form, setForm] = useState<{ amount: number; date: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mine = useMemo(
    () =>
      salaryAdvances
        .filter((a) => a.employeeId === e.id && !a.deleted_at)
        .sort((a, b) => (b.transactionDate || b.date).localeCompare(a.transactionDate || a.date)),
    [salaryAdvances, e.id],
  );
  const openTotal = mine.filter((a) => a.status === 'Open').reduce((s, a) => s + Math.max(0, a.amount - (a.deducted_amount || 0)), 0);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      await addSalaryAdvance({ employeeId: e.id, amount: form.amount, date: form.date, reason: form.note.trim() || undefined });
      setForm(null);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = (a: SalaryAdvance) => {
    setError(null);
    removeSalaryAdvance(a.id).catch((err) => setError(errText(err)));
  };

  return (
    <>
      <div className="rounded-xl border bg-card px-4 py-3">
        <p className="text-sm font-semibold text-muted-foreground">Advance not cut yet</p>
        <p className="text-2xl font-bold text-accent">{formatRupees(openTotal)}</p>
        <p className="text-sm text-muted-foreground">Cut from the next salary.</p>
      </div>

      {form ? (
        <div className="animate-in fade-in space-y-3 rounded-xl border bg-card p-4">
          <p className="text-lg font-bold">Give advance</p>
          <NumberField label="Amount" prefix="₹" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} />
          <DateField label="Date" value={form.date} max={today} onChange={(v) => setForm({ ...form, date: v || form.date })} />
          <TextField label="Note" hint="optional" value={form.note} onChange={(v) => setForm({ ...form, note: v })} placeholder="Cash, PhonePe…" />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !(form.amount > 0)} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </div>
      ) : (
        <Button className="min-h-[56px] w-full" onClick={() => setForm({ amount: 0, date: today, note: '' })}>
          <Plus size={20} aria-hidden /> Give advance
        </Button>
      )}
      <ErrorLine error={error} />

      {mine.length === 0 ? (
        <Empty>No advances.</Empty>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {mine.map((a) => {
            const open = a.status === 'Open';
            return (
              <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold">
                    {a.kind === 'debt' ? 'Owed from last month' : 'Advance'} · {formatRupees(a.amount)}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {formatDayLabel(a.transactionDate || a.date)}
                    {a.reason && a.kind !== 'debt' ? ` · ${a.reason}` : ''}
                  </span>
                </span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${open ? 'bg-status-maintenance/15 text-status-maintenance' : 'bg-status-available/15 text-status-available'}`}>
                  {open ? 'Not cut' : 'Cut'}
                </span>
                {open && a.kind !== 'debt' && <MiniDelete onYes={() => remove(a)} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function MiniDelete({ onYes }: { onYes: () => void }) {
  const [ask, setAsk] = useState(false);
  return ask ? (
    <span className="animate-in fade-in flex gap-1">
      <button type="button" onClick={() => setAsk(false)} className="h-10 rounded-lg bg-secondary px-3 font-semibold">
        No
      </button>
      <button
        type="button"
        onClick={() => {
          setAsk(false);
          onYes();
        }}
        className="h-10 rounded-lg bg-destructive px-3 font-semibold text-destructive-foreground"
      >
        Remove
      </button>
    </span>
  ) : (
    <button type="button" onClick={() => setAsk(true)} aria-label="Remove advance" className="flex h-10 w-10 items-center justify-center text-destructive">
      <Trash2 size={18} />
    </button>
  );
}

// ---------- Salary ----------

function Salary({ e, role }: { e: Employee; role: string }) {
  const today = useToday();
  const { attendance, salaryAdvances, borrows, salaryAdjustments, salaryPayments } = useData();
  const data: StaffInput = { attendance, salaryAdvances, borrows, salaryAdjustments, salaryPayments };
  const cycles = useMemo<SalaryCycle[]>(() => cyclesOf(e, data, today), [e, attendance, salaryAdvances, salaryAdjustments, salaryPayments, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const firstDue = useMemo(() => payableCycle(e, data, today), [cycles]); // eslint-disable-line react-hooks/exhaustive-deps
  const [idx, setIdx] = useState(() => {
    const i = cycles.findIndex((c) => c.status === 'Due');
    return i >= 0 ? i : Math.max(0, cycles.length - 1);
  });
  const cycle = cycles[Math.min(idx, cycles.length - 1)] ?? null;
  const [mode, setMode] = useState<'Cash' | 'Online'>('Cash');
  const [paidOn, setPaidOn] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [slip, setSlip] = useState<ShortSlip | null>(null);
  useEffect(() => {
    setError(null);
    setDone(null);
  }, [cycle?.id]);

  if (!cycles.length || !cycle) return <Empty>No salary months yet.</Empty>;

  const paid = cycle.status === 'Paid' && cycle.payment ? cycle.payment : null;
  const plan = paid ? null : planPayout(e, cycle, data, today);
  const s: ShortSlip = paid ? shortSlipFromPayment(paid, e, role, formatDayLabel) : shortSlipFromPlan(plan!, role, formatDayLabel);
  const canPay = !paid && cycle.status === 'Due' && firstDue?.id === cycle.id;
  const lastPaidId = [...cycles].reverse().find((c) => c.status === 'Paid' && c.payment)?.payment?.id ?? null;

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await paySalary(e.id, { paymentRef: mode, paidOn });
      setDone(`Paid ${formatRupees(res.net)} · slip ${res.slipNumber}`);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const pill = (st: SalaryCycle['status']) =>
    st === 'Paid' ? 'bg-status-available/15 text-status-available' : st === 'Due' ? 'bg-status-maintenance/15 text-status-maintenance' : 'bg-status-reserved/15 text-status-reserved';
  const line = (k: string, v: string, cls = '') => (
    <div className={`flex justify-between gap-3 ${cls}`}>
      <span>{k}</span>
      <span className="font-semibold">{v}</span>
    </div>
  );
  const dd = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}`;

  return (
    <>
      <p className="px-1 text-sm text-muted-foreground">Salary month: {monthSpan(e.joiningDate)}. Change it in Details.</p>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {cycles.map((c, i) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setIdx(i)}
            className={`shrink-0 rounded-xl border-2 px-3 py-2 text-left ${c.id === cycle.id ? 'border-accent bg-card' : 'border-transparent bg-card/70'}`}
          >
            <span className="block text-sm font-bold">
              {formatDayLabel(c.startDate).slice(0, 5)} – {formatDayLabel(c.endDate).slice(0, 5)}
            </span>
            <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold ${pill(c.status)}`}>{c.status === 'Paid' ? 'Paid' : c.status === 'Due' ? 'To pay' : 'Running'}</span>
          </button>
        ))}
      </div>

      <div className="space-y-1.5 rounded-xl border bg-card p-4 text-base">
        <p className="pb-1 text-sm text-muted-foreground">
          {formatDayLabel(cycle.startDate)} to {formatDayLabel(cycle.endDate)}
          {cycle.status === 'Running' ? ` · pay day ${formatDayLabel(cycle.nextPayoutDate)}` : ''}
        </p>
        {line('Days worked', `${dd(s.daysWorked)} of ${s.totalDays}`)}
        {line('Monthly salary', formatRupees(s.monthlySalary))}
        {line(`Absent days cut (${dd(s.absentDays)})`, s.absentCut > 0 ? `- ${formatRupees(s.absentCut)}` : formatRupees(0), s.absentCut > 0 ? 'text-destructive' : '')}
        {line('Advance taken', s.advance > 0 ? `- ${formatRupees(s.advance)}` : formatRupees(0), s.advance > 0 ? 'text-destructive' : '')}
        <div className="mt-1 border-t pt-2">{line(paid ? 'Amount given' : cycle.status === 'Running' ? 'So far' : 'Amount to give', formatRupees(s.final), 'text-2xl font-bold')}</div>
        {paid && (
          <p className="text-sm text-muted-foreground">
            {s.paidBy ? `Paid in ${s.paidBy.toLowerCase()}` : 'Paid'} on {s.paidOn} · {s.slipNo}
          </p>
        )}
        {plan && plan.fin.carriedForwardAdvanceOut > 0 && (
          <p className="text-sm text-status-maintenance">Advance is more than the salary. {formatRupees(plan.fin.carriedForwardAdvanceOut)} will be cut next month.</p>
        )}
        {cycle.hasAttendanceChangedAfter && <p className="text-sm text-status-maintenance">Attendance changed after this month was paid. The PC settles the difference.</p>}
      </div>

      {cycle.status !== 'Running' && (
        <Button variant="outline" className="min-h-[56px] w-full" onClick={() => setSlip(s)}>
          <Printer size={20} aria-hidden /> {paid ? 'Salary slip' : 'Slip (not paid yet)'}
        </Button>
      )}

      {canPay && (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <p className="text-sm font-semibold text-muted-foreground">Paid in</p>
          <div className="grid grid-cols-2 gap-2">
            {(['Cash', 'Online'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} className={`min-h-[52px] rounded-xl text-base font-bold ${mode === m ? 'bg-accent text-accent-foreground' : 'bg-secondary text-foreground'}`}>
                {m}
              </button>
            ))}
          </div>
          <DateField label="Paid on" value={paidOn} max={today} onChange={(v) => setPaidOn(v || paidOn)} />
          <Confirm
            label={busy ? 'Paying…' : `Pay ${formatRupees(s.final)}`}
            disabled={busy}
            question={`Pay ${formatRupees(s.final)} to ${e.name} in ${mode.toLowerCase()}?`}
            yes="Pay"
            onYes={() => void pay()}
          />
        </div>
      )}
      {!paid && cycle.status === 'Due' && !canPay && <p className="px-1 text-sm text-muted-foreground">Pay the older month first. Salary months are paid in order.</p>}
      {paid && lastPaidId === paid.id && <UndoPayment paymentId={paid.id} amount={paid.net_paid} name={e.name} />}
      {paid && lastPaidId !== paid.id && <p className="px-1 text-sm text-muted-foreground">To undo this month, undo the later month first.</p>}
      {done && <div className="rounded-lg border border-status-available/40 bg-status-available/10 px-4 py-3 text-sm font-semibold">{done}</div>}
      <ErrorLine error={error} />

      <Sheet open={!!slip} onClose={() => setSlip(null)} title="Salary slip">
        {slip && <PdfActions job={salarySlipJob(slip)} printKind="salary_slip" />}
      </Sheet>
    </>
  );
}

/** Undo the latest payment (marked paid by mistake). The month becomes to-pay or running again. */
function UndoPayment({ paymentId, amount, name }: { paymentId: string; amount: number; name: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const undo = async () => {
    setBusy(true);
    setError(null);
    try {
      await undoSalaryPayment(paymentId, reason);
      setOpen(false);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <Button variant="outline" className="min-h-[56px] w-full !text-destructive" onClick={() => setOpen(true)}>
        <Undo2 size={20} aria-hidden /> Undo this payment
      </Button>
    );
  return (
    <div className="animate-in fade-in space-y-3 rounded-xl border bg-card p-4">
      <p className="text-base font-semibold">Undo the payment of {formatRupees(amount)} to {name}?</p>
      <p className="text-sm text-muted-foreground">
        The month will show as not paid. Advances and absences in it are worked out again when you pay. Corrections added after this payment are cancelled so nothing is cut twice.
      </p>
      <TextField label="Why?" value={reason} onChange={setReason} placeholder="Marked paid by mistake" />
      <ErrorLine error={error} />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button variant="danger" disabled={busy || !reason.trim()} onClick={() => void undo()}>
          {busy ? 'Undoing…' : 'Undo payment'}
        </Button>
      </div>
    </div>
  );
}

// ---------- Details ----------

function Details({ e, role, shift, onDeleted }: { e: Employee; role: string; shift?: { name: string; startTime?: string | null; endTime?: string | null }; onDeleted: () => void }) {
  const { staffRoles, shifts } = useData();
  const [editing, setEditing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const working = e.status !== 'inactive';

  const setWorking = (on: boolean) => {
    if (on === working) return;
    setError(null);
    setEmployeeWorking(e.id, on).catch((err) => setError(errText(err)));
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteEmployeeEverything(e.id);
      onDeleted();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  const row = (k: string, v: string) => (
    <div className="flex justify-between gap-3 px-4 py-3">
      <span className="text-muted-foreground">{k}</span>
      <span className="text-right font-semibold">{v}</span>
    </div>
  );

  return (
    <>
      <div className="divide-y overflow-hidden rounded-xl border bg-card">
        {row('Role', role || '-')}
        {row('Shift', formatShiftLabel(shift ? { name: shift.name, startTime: shift.startTime ?? undefined, endTime: shift.endTime ?? undefined } : null))}
        {row('Phone', e.phone || '-')}
        {row('Monthly salary', formatRupees(e.monthlySalary))}
        {row('Salary month', monthSpan(e.joiningDate))}
        {row('Starts from', formatDayLabel(e.joiningDate))}
        {!working && e.lastWorkingDate ? row('Last day', formatDayLabel(e.lastWorkingDate)) : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="min-h-[56px]" onClick={() => setEditing(true)}>
          <UserCog size={20} aria-hidden /> Edit details
        </Button>
        <Button variant="outline" className="min-h-[56px]" onClick={() => setStarting(true)}>
          <CalendarDays size={20} aria-hidden /> Salary start day
        </Button>
      </div>

      <p className="px-1 pt-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Status</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setWorking(true)} aria-pressed={working} className={`min-h-[56px] rounded-xl text-lg font-bold ${working ? 'bg-status-available text-white' : 'bg-secondary text-foreground'}`}>
          Working
        </button>
        <button type="button" onClick={() => setWorking(false)} aria-pressed={!working} className={`min-h-[56px] rounded-xl text-lg font-bold ${!working ? 'bg-status-occupied text-white' : 'bg-secondary text-foreground'}`}>
          Left
        </button>
      </div>

      <div className="pt-4">
        <Confirm
          danger
          disabled={busy}
          label={
            <>
              <Trash2 size={20} aria-hidden /> {busy ? 'Deleting…' : 'Delete staff'}
            </>
          }
          question={`Delete ${e.name} and all their attendance, advances and salary records? This can't be undone.`}
          yes="Delete"
          onYes={() => void remove()}
        />
      </div>
      <ErrorLine error={error} />

      {editing && <EmployeeSheet employee={e} roles={staffRoles} shifts={shifts} onClose={() => setEditing(false)} />}
      {starting && <SalaryStartSheet e={e} onClose={() => setStarting(false)} />}
    </>
  );
}

/** Pick the day each salary month starts. Shows what changes before saving, as the PC does. */
function SalaryStartSheet({ e, onClose }: { e: Employee; onClose: () => void }) {
  const today = useToday();
  const { attendance, salaryAdvances, salaryAdjustments, salaryPayments } = useData();
  const [date, setDate] = useState(e.joiningDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = date !== e.joiningDate;
  const openAdj = salaryAdjustments.filter((a) => a.employeeId === e.id && a.status === 'Open' && !a.deleted_at).reduce((s, a) => s + Number(a.amount || 0), 0);
  const effect = changed ? describeJoiningDateChange(e, date, salaryPayments, attendance, salaryAdvances, openAdj, today)?.text ?? '' : '';

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await changeSalaryStart(e.id, date);
      onClose();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title="Salary start day">
      <div className="space-y-3">
        <p className="text-base">
          Each salary month of {e.name} runs from {monthSpan(date)}.
        </p>
        <DateField label="Salary starts from" value={date} onChange={(v) => setDate(v || date)} />
        {effect && <p className="whitespace-pre-line rounded-lg bg-secondary px-3 py-2 text-sm">{effect}</p>}
        <ErrorLine error={error} />
        <Confirm
          label={busy ? 'Saving…' : 'Save start day'}
          disabled={!changed || busy}
          question={`Salary of ${e.name} will start on the ${dayOrdinal(date)} of each month. Paid slips stay as they are. Save?`}
          yes="Save"
          onYes={() => void save()}
        />
      </div>
    </Sheet>
  );
}

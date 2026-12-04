import { useMemo, useState } from 'react';
import { Banknote, CalendarDays, IndianRupee, Smartphone, X } from 'lucide-react';
import { DateField } from '@/components/DateTimeField';
import { Empty, Notice } from '@/components/ui';
import { useData } from '@/data/store';
import { useBackHandler } from '@/lib/backStack';
import { formatRupees, monthTitle } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { MonthPickerSheet } from '@/screens/roomCards/sheets';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { revenueFor, sharePercent, yearOptions, type RevenueView } from './revenue';

const VIEWS: { id: RevenueView; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
];

/** Same figures as the desktop's Revenue screen, read from revenue_daily. */
export function RevenueScreen({ onClose }: { onClose: () => void }) {
  const today = useToday();
  const { revenueDays, revenueSynced, cacheLoaded, lastSyncAt } = useData();
  const [view, setView] = useState<RevenueView>('daily');
  const [date, setDate] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(today.slice(0, 4));
  const [monthOpen, setMonthOpen] = useState(false);
  useBackHandler(true, onClose);

  const key = view === 'daily' ? date : view === 'monthly' ? month : year;
  const r = useMemo(() => revenueFor(revenueDays, view, key), [revenueDays, view, key]);
  const latest = revenueDays.length ? revenueDays[revenueDays.length - 1].day : null;

  return (
    <div className="pt-safe pb-safe fixed inset-0 z-30 flex flex-col bg-background" style={{ animation: 'slide-in-right 240ms cubic-bezier(0.22, 1, 0.36, 1) both' }}>
      <header className="flex min-h-touch items-center justify-between border-b px-2">
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
          <X size={22} />
        </button>
        <h1 className="text-lg font-bold">Revenue</h1>
        <span className="w-12" />
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {!revenueSynced && (
          <Notice tone="warn">
            Revenue is not synced yet. The desktop has to publish its daily totals (revenue_daily) before the phone can show them. See docs/BACKEND_CONTRACT.md section 5a.
          </Notice>
        )}

        <div className="grid grid-cols-3 gap-2">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              aria-pressed={view === v.id}
              className={`min-h-touch rounded-lg text-sm font-semibold ${view === v.id ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}
            >
              {v.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border bg-card p-3">
          {view === 'daily' && <DateField label="Day" value={date} max={today} onChange={setDate} />}
          {view === 'monthly' && (
            <button type="button" onClick={() => setMonthOpen(true)} className="flex min-h-[52px] w-full items-center justify-between rounded-lg border bg-background px-4 text-base">
              {monthTitle(`${month}-01`)}
              <CalendarDays size={20} className="text-muted-foreground" aria-hidden />
            </button>
          )}
          {view === 'yearly' && (
            <div className="flex flex-wrap gap-2">
              {yearOptions(Number(today.slice(0, 4))).map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setYear(y)}
                  aria-pressed={year === y}
                  className={`min-h-touch rounded-full px-4 text-sm font-semibold ${year === y ? 'bg-accent text-accent-foreground' : 'bg-secondary text-secondary-foreground'}`}
                >
                  {y}
                </button>
              ))}
            </div>
          )}
          <p className="mt-2 text-sm text-muted-foreground">
            {r.bookings} booking(s) found{r.bookingsExact ? '' : ' (may count a booking twice: the desktop sent counts, not booking ids)'}
          </p>
        </div>

        {!cacheLoaded ? (
          <Empty>Loading…</Empty>
        ) : (
          <>
            <div className="space-y-3">
              <StatCard label="Total revenue" value={r.total} tone="text-primary" icon={<IndianRupee size={30} />} />
              <div className="grid grid-cols-2 gap-3">
                <StatCard label="Cash" value={r.cash} tone="text-status-available" icon={<Banknote size={26} />} />
                <StatCard label="Online" value={r.online} tone="text-status-reserved" icon={<Smartphone size={26} />} />
              </div>
            </div>

            {r.total > 0 && (
              <div className="space-y-3 rounded-xl border bg-card p-4">
                <h2 className="text-xs font-bold uppercase text-muted-foreground">Payment breakdown</h2>
                <Share label="Cash payments" pct={sharePercent(r.cash, r.total)} bar="bg-status-available" />
                <Share label="Online payments" pct={sharePercent(r.online, r.total)} bar="bg-status-reserved" />
              </div>
            )}

            {revenueSynced && (
              <p className="text-xs text-muted-foreground">
                Daily totals from the desktop{latest ? `, latest day ${formatDayLabel(latest)}` : ''}
                {lastSyncAt ? '' : ' (not synced on this phone yet)'}. Money taken on the phone counts once the desktop has imported it.
              </p>
            )}
          </>
        )}
      </div>

      {monthOpen && (
        <MonthPickerSheet open dateStr={`${month}-01`} today={today} onPick={(d) => setMonth(d.slice(0, 7))} onClose={() => setMonthOpen(false)} />
      )}
    </div>
  );
}

function StatCard({ label, value, tone, icon }: { label: string; value: number; tone: string; icon: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between rounded-xl border bg-card p-4">
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase text-muted-foreground">{label}</p>
        <p className={`truncate text-2xl font-bold ${tone}`}>{formatRupees(value)}</p>
      </div>
      <span className={`shrink-0 opacity-30 ${tone}`} aria-hidden>
        {icon}
      </span>
    </div>
  );
}

function Share({ label, pct, bar }: { label: string; pct: number; bar: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-medium">{label}</span>
      <span className="flex items-center gap-2">
        <span className="h-2 w-28 overflow-hidden rounded-full bg-secondary">
          <span className={`block h-full ${bar}`} style={{ width: `${pct}%` }} />
        </span>
        <span className="w-12 text-right font-mono text-sm">{pct}%</span>
      </span>
    </div>
  );
}

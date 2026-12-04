import { useMemo, useState } from 'react';
import { Ban, ChevronRight, Clock, RotateCcw, Search } from 'lucide-react';
import { BookingDetailsSheet } from '@/components/BookingDetailsSheet';
import { Empty } from '@/components/ui';
import { billLabel, type MobileBooking, type MobileHistoryRecord } from '@/data/mappers';
import { restoreBooking } from '@/data/writes';
import { useData } from '@/data/store';
import { formatDateTime } from '@/lib/datetime';
import { formatRupees } from '@/lib/format';
import { RETENTION_DAYS } from '@/sync/constants';
import { matchesSearch } from './history/search';

/**
 * Checked-out stays the phone keeps (the last 30 days). Tap one for the full,
 * read-only details and its bill; nothing here can be edited.
 */
export function HistoryScreen({ onClose }: { onClose: () => void }) {
  const history = useData((s) => s.history) as MobileHistoryRecord[];
  const cancelled = useData((s) => s.cancelled);
  const [tab, setTab] = useState<'done' | 'cancelled'>('done');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<MobileHistoryRecord | null>(null);

  const filtered = useMemo(() => history.filter((b) => matchesSearch(b, query)), [history, query]);
  const filteredCancelled = useMemo(() => cancelled.filter((b) => matchesSearch(b, query)), [cancelled, query]);

  return (
    <div className="pt-safe fixed inset-0 z-40 flex flex-col bg-background" style={{ animation: 'slide-in-right 240ms cubic-bezier(0.22, 1, 0.36, 1) both' }}>
      <div className="flex min-h-[56px] items-center gap-3 border-b px-2">
        <button type="button" onClick={onClose} aria-label="Back" className="flex h-12 w-12 items-center justify-center rounded-full text-lg font-semibold active:bg-secondary">
          ←
        </button>
        <h1 className="flex-1 text-lg font-bold">History</h1>
      </div>

      <div className="grid grid-cols-2 gap-2 border-b px-4 pt-2">
        {(
          [
            ['done', `Checked out (${history.length})`],
            ['cancelled', `Cancelled (${cancelled.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`press-scale min-h-touch rounded-t-lg border-b-2 text-base font-semibold transition-colors ${tab === id ? 'border-accent text-accent' : 'border-transparent text-muted-foreground'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="border-b px-4 py-2">
        <label className="flex items-center gap-2 rounded-lg bg-secondary px-3">
          <Search size={18} className="text-muted-foreground" aria-hidden />
          <input
            type="search"
            placeholder="Name, mobile, room or bill no."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search history"
            className="min-h-touch min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/60"
          />
        </label>
      </div>

      <div key={tab} className="screen-in pb-safe flex-1 overflow-y-auto p-4">
        {tab === 'cancelled' ? (
          <CancelledList list={filteredCancelled} query={query} />
        ) : filtered.length === 0 ? (
          <Empty>
            <Clock size={40} className="mx-auto mb-2" aria-hidden />
            <div className="text-base font-semibold text-foreground">{query ? 'No matches' : 'No history yet'}</div>
            <div className="mt-1">{query ? 'Try a name, mobile, room or bill number' : `Checked-out stays from the last ${RETENTION_DAYS} days appear here`}</div>
          </Empty>
        ) : (
          <div className="space-y-2">
            <p className="mb-2 text-sm text-muted-foreground">
              {filtered.length} checked-out stay{filtered.length !== 1 ? 's' : ''} · last {RETENTION_DAYS} days
            </p>
            {filtered.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setOpen(b)}
                className="reveal press-scale flex w-full items-center gap-2 rounded-xl border bg-card p-4 text-left active:bg-secondary"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-base font-semibold">{b.guestName || 'Unknown guest'}</span>
                    <span className="shrink-0 text-base font-semibold tabular-nums">{formatRupees(b.finalAmount)}</span>
                  </div>
                  <div className="mt-0.5 text-sm text-muted-foreground">
                    Room {b.roomNos.join(', ') || '—'} · {b.days} night{b.days !== 1 ? 's' : ''}
                    {billLabel(b) ? ` · Bill ${billLabel(b)}` : ''}
                  </div>
                  <div className="mt-0.5 text-sm text-muted-foreground">
                    {formatDateTime(b.checkIn)} → {b.checkoutDate ? formatDateTime(b.checkoutDate) : '—'}
                  </div>
                  {b.mobile && <div className="mt-0.5 text-sm text-muted-foreground">{b.mobile}</div>}
                </div>
                <ChevronRight size={20} className="shrink-0 text-muted-foreground" aria-hidden />
              </button>
            ))}
          </div>
        )}
      </div>

      <BookingDetailsSheet booking={open} fromHistory onClose={() => setOpen(null)} />
    </div>
  );
}

/** Bookings cancelled on a phone or by the 7-day rule. Restore brings one back as a reservation. */
function CancelledList({ list, query }: { list: MobileBooking[]; query: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const restore = async (b: MobileBooking) => {
    if (!window.confirm(`Restore ${b.guestName}'s booking for room ${b.roomNos.join(', ')}? It comes back as a reservation.`)) return;
    setBusy(b.id);
    setError(null);
    try {
      await restoreBooking(b.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  if (list.length === 0) {
    return (
      <Empty>
        <Ban size={40} className="mx-auto mb-2" aria-hidden />
        <div className="text-base font-semibold text-foreground">{query ? 'No matches' : 'No cancelled bookings'}</div>
        <div className="mt-1">Reservations not checked in within 7 days of their date land here too.</div>
      </Empty>
    );
  }
  return (
    <div className="space-y-2">
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          {error}
        </div>
      )}
      {list.map((b) => (
        <div key={b.id} className="reveal rounded-xl border bg-card p-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-base font-semibold">{b.guestName || 'Unknown guest'}</span>
            {b.advance > 0 && <span className="shrink-0 text-sm text-muted-foreground">Advance {formatRupees(b.advance)}</span>}
          </div>
          <div className="mt-0.5 text-sm text-muted-foreground">
            Room {b.roomNos.join(', ') || '—'} · {formatDateTime(b.checkIn)} · {b.days} night{b.days !== 1 ? 's' : ''}
            {billLabel(b) ? ` · Bill ${billLabel(b)}` : ''}
          </div>
          {b.cancelReason && <div className="mt-1 text-sm text-muted-foreground">Reason: {b.cancelReason}</div>}
          {b.cancelledAt && <div className="text-sm text-muted-foreground">Cancelled {formatDateTime(b.cancelledAt)}</div>}
          <button
            type="button"
            disabled={busy === b.id}
            onClick={() => void restore(b)}
            className="press-scale mt-3 flex min-h-touch w-full items-center justify-center gap-2 rounded-lg border border-accent/40 bg-accent/5 text-base font-semibold text-accent disabled:opacity-50"
          >
            <RotateCcw size={18} aria-hidden /> {busy === b.id ? 'Restoring…' : 'Restore'}
          </button>
        </div>
      ))}
    </div>
  );
}

import { CallButton } from '@/components/CallButton';
import { useMemo, useState } from 'react';
import { CalendarPlus, CloudUpload, Plus, Search, X } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { BookingDetailsSheet } from '@/components/BookingDetailsSheet';
import { Button, Empty, StatusPill } from '@/components/ui';
import type { MobileBooking } from '@/data/mappers';
import { useData } from '@/data/store';
import { formatRupees } from '@/lib/format';
import { formatTimeOf } from '@/lib/datetime';
import { useToday } from '@/lib/useToday';
import type { BookingPrefill } from '@/screens/booking/BookingForm';
import { getCheckoutDayStr, normalizeToDayStr } from '@/utils/availabilityUtils';
import { daysFromQuery, stayCoversDay } from '@/utils/bookingDateSearch';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { DateField } from '@/components/DateTimeField';

type Filter = 'active' | 'future' | 'arrivals';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'future', label: 'Future' },
  { id: 'arrivals', label: "Today's arrivals" },
];

export function filterBookings(list: MobileBooking[], filter: Filter, query: string, today: string, onDate = ''): MobileBooking[] {
  const q = query.trim().toLowerCase();
  // A typed date ("29-12-2026", "29 dec") finds the stays on that day.
  const typedDays = daysFromQuery(q, today);
  return list.filter((b) => {
    if (filter === 'active' && b.isReservation) return false;
    if (filter === 'future' && !b.isReservation) return false;
    if (filter === 'arrivals' && normalizeToDayStr(b.checkIn) !== today) return false;
    if (onDate && !stayCoversDay(b, onDate)) return false;
    if (!q || typedDays.some((d) => stayCoversDay(b, d))) return true;
    return b.guestName.toLowerCase().includes(q) || b.mobile.includes(q) || b.roomNos.some((r) => r.toLowerCase().includes(q));
  });
}

export function BookingsScreen({ onNewBooking, onReserve }: { onNewBooking: (p: BookingPrefill) => void; onReserve: () => void }) {
  const today = useToday();
  const bookings = useData((s) => s.bookings);
  const cacheLoaded = useData((s) => s.cacheLoaded);
  const pendingIds = useData((s) => s.pendingIds);
  const [filter, setFilter] = useState<Filter>('active');
  const [query, setQuery] = useState('');
  const [pickedDate, setPickedDate] = useState('');
  const onDate = filter === 'future' ? pickedDate : '';
  const [details, setDetails] = useState<MobileBooking | null>(null);

  const list = useMemo(() => filterBookings(bookings, filter, query, today, onDate), [bookings, filter, query, today, onDate]);

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Bookings">
        <div className="space-y-2 px-4 pb-3">
          <label className="flex min-h-touch items-center gap-2 rounded-lg border bg-background px-3">
            <Search size={18} className="text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name, mobile, room or date"
              className="min-h-touch w-full min-w-0 flex-1 bg-transparent text-base outline-none"
              aria-label="Search bookings"
            />
          </label>
          <div className="flex gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                className={`min-h-touch flex-1 rounded-full px-3 text-sm font-semibold ${
                  filter === f.id ? 'bg-accent text-accent-foreground' : 'bg-secondary text-secondary-foreground'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {filter === 'future' && (
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <DateField label="Bookings on" value={pickedDate} onChange={setPickedDate} hint={onDate ? `${list.length} found` : 'all dates'} />
              </div>
              {onDate && (
                <button type="button" onClick={() => setPickedDate('')} aria-label="Clear date" className="press-scale flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-lg border bg-background">
                  <X size={20} aria-hidden />
                </button>
              )}
            </div>
          )}
        </div>
      </ScreenHeader>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {!cacheLoaded ? (
          <Empty>Loading…</Empty>
        ) : list.length === 0 ? (
          <Empty>{bookings.length === 0 ? 'No bookings in the last 30 days.' : onDate ? `No bookings on ${formatDayLabel(onDate)}.` : 'Nothing matches.'}</Empty>
        ) : (
          <ul className="space-y-2">
            {list.map((b) => (
              <li key={b.id} className="reveal flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDetails(b)}
                  className="press-scale flex min-h-[72px] min-w-0 flex-1 items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left active:bg-secondary"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-semibold">{b.guestName}</div>
                    <div className="truncate text-sm text-muted-foreground">
                      Room {b.roomNos.join(', ')} · {formatDayLabel(normalizeToDayStr(b.checkIn))}
                      {formatTimeOf(b.checkIn) ? `, ${formatTimeOf(b.checkIn)}` : ''} · {b.days} night{b.days === 1 ? '' : 's'}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {b.mobile}
                      {b.bookingNo ? ` · ${b.bookingNo}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusPill state={b.isReservation ? 'reserved' : 'occupied'} />
                    {b.holdUntil && (
                      <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-500">Awaiting advance</span>
                    )}
                    {!b.isReservation && getCheckoutDayStr(b.checkIn, b.days || 1) < today && (
                      <span className="rounded-full bg-destructive px-2.5 py-0.5 text-xs font-semibold text-white">Checkout overdue</span>
                    )}
                    {pendingIds.includes(b.id) ? (
                      <span className="flex items-center gap-1 text-xs font-medium text-status-reserved">
                        <CloudUpload size={12} aria-hidden /> Pending
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">Adv {formatRupees(b.advance)}</span>
                    )}
                  </div>
                </button>
                <CallButton mobile={b.mobile} name={b.guestName} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Primary action within thumb reach. */}
      <div className="pb-safe border-t bg-card px-4 pt-3">
        <div className="mb-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" className="min-h-[56px] w-full" onClick={onReserve}>
          <CalendarPlus size={20} aria-hidden /> Reserve
        </Button>
        <Button className="min-h-[56px] w-full" onClick={() => onNewBooking({ roomNos: [], date: today, isReservation: false })}>
          <Plus size={20} aria-hidden /> New booking
        </Button>
        </div>
      </div>

      <BookingDetailsSheet booking={details} onClose={() => setDetails(null)} />
    </div>
  );
}

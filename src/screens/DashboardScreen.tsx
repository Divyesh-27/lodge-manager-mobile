import { useCountUp } from '@/lib/motion';
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Inbox, LogOut, X } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { SyncChip } from '@/components/SyncChip';
import { Button, Empty, Notice, Row, STATE_BG, Section } from '@/components/ui';
import { useData } from '@/data/store';
import { formatRupees } from '@/lib/format';
import { useMinute, useToday } from '@/lib/useToday';
import type { SyncStatus } from '@/sync/useSyncStatus';
import type { RoomStatusType } from '@/types';
import { checkoutTimeLabel, getCheckoutFirst, getRoomStatusNow, normalizeToDayStr } from '@/utils/availabilityUtils';
import { formatTimeOf } from '@/lib/datetime';
import { getActiveRateMode, getActiveRoomRate } from '@/utils/rateModeUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';

type CountKey = RoomStatusType | 'clash';

const COUNTS: { key: CountKey; label: string; dot: string }[] = [
  { key: 'occupied', label: 'Occupied', dot: STATE_BG.occupied },
  { key: 'reserved', label: 'Reserved', dot: STATE_BG.reserved },
  { key: 'available', label: 'Available', dot: STATE_BG.free },
  { key: 'cleaning', label: 'Cleaning', dot: STATE_BG.cleaning },
  { key: 'maintenance', label: 'Maintenance', dot: STATE_BG.maintenance },
  // Guest not checked out yet while the next guest arrives today or tomorrow.
  { key: 'clash', label: 'Checkout first', dot: 'bg-amber-500' },
];

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "today, 2:00 PM" / "tomorrow, 12:00 PM" / "13-12-2026" for a check-in. */
function whenLabel(checkIn: string, today: string): string {
  const day = normalizeToDayStr(checkIn);
  const t = today.split('-').map(Number);
  const tm = new Date(t[0], t[1] - 1, t[2] + 1);
  const tomorrow = `${tm.getFullYear()}-${String(tm.getMonth() + 1).padStart(2, '0')}-${String(tm.getDate()).padStart(2, '0')}`;
  const time = formatTimeOf(checkIn);
  const d = day === today ? 'today' : day === tomorrow ? 'tomorrow' : formatDayLabel(day);
  return time ? `${d}, ${time}` : d;
}

export function DashboardScreen({ sync, onOpenRoom, onOpenRequests }: { sync: SyncStatus; onOpenRoom?: (roomNo: string) => void; onOpenRequests?: () => void }) {
  const today = useToday();
  const { rooms, bookings, roomStatus, rateModes, activeRateModeId, roomModeRates, cacheLoaded, lastSyncAt, bookingRequests, checkoutPolicy } = useData();
  const minute = useMinute();
  const toFill = bookingRequests.filter((r) => r.status === 'submitted').length;
  const awaiting = bookingRequests.filter((r) => r.status === 'offered').length;

  // Same rule as the desktop Dashboard: who is in each room right now (a guest
  // due out but not checked out still occupies it).
  const statusByRoom = useMemo(
    () => new Map(rooms.map((r) => [r.roomNo, getRoomStatusNow(r.roomNo, bookings, roomStatus)])),
    [rooms, bookings, roomStatus, today],
  );
  // Checkout first: past the checkout day, past the checkout time today, or the next guest is due (14 Dec 2026).
  const clashes = useMemo(() => getCheckoutFirst(bookings, new Date(), checkoutPolicy), [bookings, minute, checkoutPolicy]);
  const clashRooms = useMemo(() => new Set(clashes.map((c) => c.roomNo)), [clashes]);
  const counts = useMemo(() => {
    const c: Record<CountKey, number> = { available: 0, occupied: 0, reserved: 0, cleaning: 0, maintenance: 0, clash: clashRooms.size };
    for (const st of statusByRoom.values()) c[st]++;
    return c;
  }, [statusByRoom, clashRooms]);

  // Tapping a count card shows only the rooms in that state; tap it again or "Show all" to clear.
  const [filter, setFilter] = useState<CountKey | null>(null);
  const matches = (roomNo: string) => !filter || (filter === 'clash' ? clashRooms.has(roomNo) : statusByRoom.get(roomNo) === filter);
  const [ratesOpen, setRatesOpen] = useState(false);

  const byCategory = useMemo(() => {
    const groups = new Map<string, typeof rooms>();
    for (const r of rooms) {
      if (!matches(r.roomNo)) continue;
      (groups.get(r.category) ?? groups.set(r.category, []).get(r.category)!).push(r);
    }
    return [...groups.entries()];
  }, [rooms, filter, statusByRoom, clashRooms]);
  const filterLabel = COUNTS.find((c) => c.key === filter)?.label;

  const rateState = { rooms, rateModes: rateModes ?? undefined, activeRateModeId, roomModeRates };
  const activeMode = rateModes ? getActiveRateMode(rateState) : null;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Dashboard" right={<SyncChip chip={sync.chip} />} />
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="flex items-end justify-between px-1">
          <div>
            <div className="text-sm font-medium text-muted-foreground">{WEEKDAY[new Date(`${today}T12:00`).getDay()]}</div>
            <div className="text-2xl font-bold tabular-nums">{formatDayLabel(today)}</div>
          </div>
          <div className="pb-0.5 text-sm text-muted-foreground">{rooms.length} rooms</div>
        </div>

        {cacheLoaded && rooms.length === 0 && (
          <Notice tone="warn">
            {lastSyncAt ? 'The cloud has no rooms yet. Add them on the desktop; they appear here on the next sync.' : 'Not synced yet. Connect to the internet to pull the desktop data.'}
          </Notice>
        )}

        {(toFill > 0 || awaiting > 0) && (
          <button
            type="button"
            onClick={onOpenRequests}
            className="press-scale screen-in flex w-full items-center gap-3 rounded-2xl border border-accent/50 bg-accent/10 px-4 py-3 text-left active:bg-accent/20"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/20 text-accent">
              <Inbox size={20} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Booking requests</span>
              <span className="block text-sm text-muted-foreground">
                {[toFill ? `${toFill} to pick a room` : '', awaiting ? `${awaiting} awaiting advance` : ''].filter(Boolean).join(' · ')}
              </span>
            </span>
            <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
          </button>
        )}

        <div className="grid grid-cols-2 gap-3">
          {COUNTS.map((c) => {
            const on = filter === c.key;
            const alert = c.key === 'clash' && counts.clash > 0;
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(on ? null : c.key)}
                className={`press-scale flex min-h-[76px] items-center gap-3 rounded-2xl border px-4 text-left transition-colors active:bg-secondary ${
                  on ? 'border-accent bg-accent/10 ring-2 ring-accent' : alert ? 'border-amber-500/60 bg-amber-500/10' : 'bg-card'
                }`}
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${alert ? 'bg-amber-500/20' : 'bg-secondary'}`} aria-hidden>
                  <span className={`h-3 w-3 rounded-full ${c.dot}`} />
                </span>
                <span className="min-w-0">
                  <span className="block text-2xl font-bold leading-none tabular-nums"><CountUp value={counts[c.key]} /></span>
                  <span className={`mt-1 block truncate text-sm ${alert ? 'font-semibold text-amber-500' : 'text-muted-foreground'}`}>{c.label}</span>
                </span>
              </button>
            );
          })}
        </div>
        {filter && (
          <Button variant="outline" onClick={() => setFilter(null)} className="w-full">
            <X size={18} aria-hidden /> Show all rooms
          </Button>
        )}

        {clashes.length > 0 && (!filter || filter === 'clash') && (
          <section className="screen-in overflow-hidden rounded-2xl border border-amber-500/50 bg-amber-500/5">
            <div className="flex items-center gap-2 px-4 pb-1 pt-3 text-sm font-semibold uppercase tracking-wide text-amber-500">
              <LogOut size={16} aria-hidden /> Checkout first
            </div>
            {clashes.map((c) => (
              <button
                key={`${c.roomNo}:${c.staying.id}`}
                type="button"
                onClick={() => onOpenRoom?.(c.roomNo)}
                className="flex w-full items-center gap-3 border-t border-amber-500/20 px-4 py-3 text-left first:border-t-0 active:bg-amber-500/10"
              >
                <span className="flex h-12 w-14 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-lg font-bold tabular-nums">{c.roomNo}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{c.staying.guestName} not checked out</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {[
                      c.overdueDays > 0
                        ? `${c.overdueDays} day${c.overdueDays === 1 ? '' : 's'} overdue`
                        : c.pastTime
                          ? `Checkout time ${checkoutTimeLabel(checkoutPolicy.time)} passed`
                          : '',
                      c.arriving ? `${c.arriving.guestName} arrives ${whenLabel(c.arriving.checkIn, today)}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden />
              </button>
            ))}
          </section>
        )}

        {filter && byCategory.length === 0 && rooms.length > 0 && <Empty>No {filterLabel?.toLowerCase()} rooms today.</Empty>}

        {byCategory.length > 0 && (
          <Section title={filter ? `${filterLabel} rooms` : 'Rooms by category'}>
            {byCategory.map(([cat, list]) => (
              <div key={cat} className="border-b px-4 py-3 last:border-b-0">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold">{cat}</span>
                  <span className="text-sm text-muted-foreground">{list.length}</span>
                </div>
                {/* Equal boxes: four to a row, every box the same size. */}
                <div className="grid grid-cols-4 gap-2">
                  {list.map((r) => {
                    const st = statusByRoom.get(r.roomNo)!;
                    const key = st === 'available' ? 'free' : st;
                    const clash = clashRooms.has(r.roomNo);
                    return (
                      <button
                        type="button"
                        key={r.roomNo}
                        onClick={() => onOpenRoom?.(r.roomNo)}
                        aria-label={`Room ${r.roomNo}, ${st}${clash ? ', checkout first' : ''}`}
                        className={`press-scale relative flex h-14 w-full items-center justify-center gap-1.5 rounded-xl border text-base font-semibold tabular-nums active:bg-secondary ${
                          clash ? 'border-amber-500/70 bg-amber-500/10' : 'bg-background'
                        }`}
                      >
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATE_BG[key as keyof typeof STATE_BG]}`} aria-hidden />
                        {r.roomNo}
                        {clash && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </Section>
        )}

        <section className="overflow-hidden rounded-xl border bg-card">
          <button
            type="button"
            aria-expanded={ratesOpen}
            onClick={() => setRatesOpen((o) => !o)}
            className="flex min-h-touch w-full items-center justify-between gap-2 px-4 text-left active:bg-secondary"
          >
            <span className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Rates</span>
            <span className="flex items-center gap-1 text-sm text-muted-foreground">
              {rateModes && activeMode ? activeMode.name : null}
              <ChevronDown size={20} className={`transition-transform ${ratesOpen ? 'rotate-180' : ''}`} aria-hidden />
            </span>
          </button>
          {ratesOpen && (
          <div className="border-t">
          {!rateModes ? (
            <div className="p-4 text-sm text-muted-foreground">
              <div className="font-semibold text-foreground">Rates not synced yet</div>
              The desktop does not publish rate modes to the cloud yet (see docs/BACKEND_CONTRACT.md). Showing each room's Normal rate.
            </div>
          ) : (
            <Row label="Active mode">{activeMode?.name}</Row>
          )}
          {rooms.map((r) => (
            <Row key={r.roomNo} label={`Room ${r.roomNo}`}>
              {formatRupees(rateModes ? getActiveRoomRate(r, rateState) : r.rent)} / night
            </Row>
          ))}
          </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** A count that rolls up to its value and gives a small bump when it changes. */
function CountUp({ value }: { value: number }) {
  const shown = useCountUp(value);
  return (
    <span key={value} className="number-bump">
      {shown}
    </span>
  );
}

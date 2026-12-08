import { useCountUp } from '@/lib/motion';
import { useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { SyncChip } from '@/components/SyncChip';
import { Button, Empty, Notice, Row, STATE_BG, Section } from '@/components/ui';
import { useData } from '@/data/store';
import { formatRupees } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import type { SyncStatus } from '@/sync/useSyncStatus';
import type { RoomStatusType } from '@/types';
import { getRoomStatusOnDate } from '@/utils/availabilityUtils';
import { getActiveRateMode, getActiveRoomRate } from '@/utils/rateModeUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';

const COUNTS: { key: RoomStatusType; label: string; cls: string }[] = [
  { key: 'occupied', label: 'Occupied', cls: 'occupied' },
  { key: 'reserved', label: 'Reserved', cls: 'reserved' },
  { key: 'available', label: 'Available', cls: 'free' },
  { key: 'cleaning', label: 'Cleaning', cls: 'cleaning' },
  { key: 'maintenance', label: 'Maintenance', cls: 'maintenance' },
];

export function DashboardScreen({ sync, onOpenRoom }: { sync: SyncStatus; onOpenRoom?: (roomNo: string) => void }) {
  const today = useToday();
  const { rooms, bookings, roomStatus, rateModes, activeRateModeId, roomModeRates, cacheLoaded, lastSyncAt } = useData();

  // Same rule as the desktop Dashboard: getRoomStatusOnDate for today.
  const statusByRoom = useMemo(
    () => new Map(rooms.map((r) => [r.roomNo, getRoomStatusOnDate(r.roomNo, today, bookings, roomStatus)])),
    [rooms, bookings, roomStatus, today],
  );
  const counts = useMemo(() => {
    const c: Record<RoomStatusType, number> = { available: 0, occupied: 0, reserved: 0, cleaning: 0, maintenance: 0 };
    for (const st of statusByRoom.values()) c[st]++;
    return c;
  }, [statusByRoom]);

  // Tapping a count card shows only the rooms in that state; tap it again or "Show all" to clear.
  const [filter, setFilter] = useState<RoomStatusType | null>(null);
  const [ratesOpen, setRatesOpen] = useState(false);

  const byCategory = useMemo(() => {
    const groups = new Map<string, typeof rooms>();
    for (const r of rooms) {
      if (filter && statusByRoom.get(r.roomNo) !== filter) continue;
      (groups.get(r.category) ?? groups.set(r.category, []).get(r.category)!).push(r);
    }
    return [...groups.entries()];
  }, [rooms, filter, statusByRoom]);
  const filterLabel = COUNTS.find((c) => c.key === filter)?.label;

  const rateState = { rooms, rateModes: rateModes ?? undefined, activeRateModeId, roomModeRates };
  const activeMode = rateModes ? getActiveRateMode(rateState) : null;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Dashboard" right={<SyncChip chip={sync.chip} />} />
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="flex items-baseline justify-between px-1">
          <div className="text-2xl font-bold">{formatDayLabel(today)}</div>
          <div className="text-sm text-muted-foreground">{rooms.length} rooms</div>
        </div>

        {cacheLoaded && rooms.length === 0 && (
          <Notice tone="warn">
            {lastSyncAt ? 'The cloud has no rooms yet. Add them on the desktop; they appear here on the next sync.' : 'Not synced yet. Connect to the internet to pull the desktop data.'}
          </Notice>
        )}

        <div className="grid grid-cols-2 gap-3">
          {COUNTS.map((c) => {
            const on = filter === c.key;
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(on ? null : c.key)}
                className={`flex min-h-[72px] items-center gap-3 rounded-xl border px-4 text-left active:bg-secondary ${
                  on ? 'border-accent bg-accent/10 ring-2 ring-accent' : 'bg-card'
                }`}
              >
                <span className={`h-3.5 w-3.5 shrink-0 rounded-full ${STATE_BG[c.cls as keyof typeof STATE_BG]}`} aria-hidden />
                <span>
                  <span className="block text-2xl font-bold leading-none tabular-nums"><CountUp value={counts[c.key]} /></span>
                  <span className="block text-sm text-muted-foreground">{c.label}</span>
                </span>
              </button>
            );
          })}
          {filter && (
            <Button variant="outline" onClick={() => setFilter(null)} className="min-h-[72px]">
              <X size={18} aria-hidden /> Show all
            </Button>
          )}
        </div>

        {filter && byCategory.length === 0 && rooms.length > 0 && <Empty>No {filterLabel?.toLowerCase()} rooms today.</Empty>}

        {byCategory.length > 0 && (
          <Section title={filter ? `${filterLabel} rooms` : 'Rooms by category'}>
            {byCategory.map(([cat, list]) => (
              <div key={cat} className="border-b px-4 py-3 last:border-b-0">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold">{cat}</span>
                  <span className="text-sm text-muted-foreground">{list.length}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {list.map((r) => {
                    const st = statusByRoom.get(r.roomNo)!;
                    const key = st === 'available' ? 'free' : st;
                    return (
                      <button
                        type="button"
                        key={r.roomNo}
                        onClick={() => onOpenRoom?.(r.roomNo)}
                        aria-label={`Room ${r.roomNo}, ${st}`}
                        className="press-scale inline-flex min-h-touch items-center gap-1.5 rounded-lg border bg-background px-3 text-base font-semibold active:bg-secondary"
                      >
                        <span className={`h-2.5 w-2.5 rounded-full ${STATE_BG[key as keyof typeof STATE_BG]}`} aria-hidden />
                        {r.roomNo}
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

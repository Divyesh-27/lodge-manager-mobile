import { useMemo } from 'react';
import { ScreenHeader } from '@/components/Placeholder';
import { SyncChip } from '@/components/SyncChip';
import { Notice, Row, STATE_BG, Section } from '@/components/ui';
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

export function DashboardScreen({ sync }: { sync: SyncStatus }) {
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

  const byCategory = useMemo(() => {
    const groups = new Map<string, typeof rooms>();
    for (const r of rooms) (groups.get(r.category) ?? groups.set(r.category, []).get(r.category)!).push(r);
    return [...groups.entries()];
  }, [rooms]);

  const rateState = { rooms, rateModes: rateModes ?? undefined, activeRateModeId, roomModeRates };
  const activeMode = rateModes ? getActiveRateMode(rateState) : null;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Dashboard" right={<SyncChip chip={sync.chip} />} />
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="flex items-baseline justify-between px-1">
          <div className="text-2xl font-bold">{formatDayLabel(today)}</div>
          <div className="text-xs text-muted-foreground">{rooms.length} rooms</div>
        </div>

        {cacheLoaded && rooms.length === 0 && (
          <Notice tone="warn">
            {lastSyncAt ? 'The cloud has no rooms yet. Add them on the desktop; they appear here on the next sync.' : 'Not synced yet. Connect to the internet to pull the desktop data.'}
          </Notice>
        )}

        <div className="grid grid-cols-2 gap-3">
          {COUNTS.map((c) => (
            <div key={c.key} className="flex min-h-[72px] items-center gap-3 rounded-xl border bg-card px-4">
              <span className={`h-3.5 w-3.5 rounded-full ${STATE_BG[c.cls as keyof typeof STATE_BG]}`} aria-hidden />
              <div>
                <div className="text-2xl font-bold leading-none">{counts[c.key]}</div>
                <div className="text-xs text-muted-foreground">{c.label}</div>
              </div>
            </div>
          ))}
        </div>

        {byCategory.length > 0 && (
          <Section title="Rooms by category">
            {byCategory.map(([cat, list]) => (
              <div key={cat} className="border-b px-4 py-3 last:border-b-0">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold">{cat}</span>
                  <span className="text-xs text-muted-foreground">{list.length}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {list.map((r) => {
                    const st = statusByRoom.get(r.roomNo)!;
                    const key = st === 'available' ? 'free' : st;
                    return (
                      <span key={r.roomNo} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border bg-background px-2.5 text-sm font-semibold">
                        <span className={`h-2.5 w-2.5 rounded-full ${STATE_BG[key as keyof typeof STATE_BG]}`} aria-hidden />
                        {r.roomNo}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </Section>
        )}

        <Section title="Rates">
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
        </Section>
      </div>
    </div>
  );
}

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { Notice } from '@/components/ui';
import { useData } from '@/data/store';
import { formatRupees } from '@/lib/format';
import { roomsHeldByOthers } from '@/sync/holds';
import type { Room } from '@/types';
import { getAvailableRoomsForPeriod } from '@/utils/availabilityUtils';
import { getActiveRateMode, getRoomRateForMode, NORMAL_RATE_MODE_ID } from '@/utils/rateModeUtils';

/** Per-night rate of a room in the active mode, or the Normal rate while rate modes are unsynced. */
export function useRateOf(): (roomNo: string) => number {
  const { rooms, rateModes, activeRateModeId, roomModeRates } = useData();
  return useMemo(() => {
    const state = { rooms, rateModes: rateModes ?? undefined, activeRateModeId, roomModeRates };
    const modeId = rateModes ? getActiveRateMode(state).id : NORMAL_RATE_MODE_ID;
    return (roomNo: string) => getRoomRateForMode(rooms.find((r) => r.roomNo === roomNo), modeId, roomModeRates);
  }, [rooms, rateModes, activeRateModeId, roomModeRates]);
}

export function RoomPicker({
  checkIn,
  days,
  selected,
  onToggle,
  excludeId,
}: {
  checkIn: string;
  days: number;
  selected: string[];
  onToggle: (roomNo: string) => void;
  /** The booking being edited: its own rooms do not count as taken. */
  excludeId?: string;
}) {
  const { rooms, bookings: allBookings, roomStatus, holds, deviceId, rateModes } = useData();
  const bookings = useMemo(() => (excludeId ? allBookings.filter((b) => b.id !== excludeId) : allBookings), [allBookings, excludeId]);
  const rateOf = useRateOf();

  // The same rule the desktop's room list uses.
  const available = useMemo(
    () => new Set(getAvailableRoomsForPeriod(rooms, bookings, roomStatus, checkIn, days).map((r) => r.roomNo)),
    [rooms, bookings, roomStatus, checkIn, days],
  );
  const heldByOthers = useMemo(() => roomsHeldByOthers(holds, deviceId), [holds, deviceId]);

  const reasonFor = (room: Room): string | null => {
    if (heldByOthers.has(room.roomNo)) return 'Booking in progress on another device';
    if (available.has(room.roomNo)) return null;
    const st = String(roomStatus[room.roomNo] ?? '').toLowerCase();
    if (st === 'maintenance') return 'Under maintenance';
    if (st === 'cleaning') return 'Being cleaned';
    return 'Booked for these dates';
  };

  const total = selected.reduce((sum, r) => sum + rateOf(r), 0);

  return (
    <div className="space-y-3">
      {!rateModes && <Notice>Rates not synced yet, so these are the Normal rates. The booking locks in what it shows.</Notice>}
      <div className="grid grid-cols-2 gap-2">
        {rooms.map((room) => {
          const reason = reasonFor(room);
          const on = selected.includes(room.roomNo);
          return (
            <button
              key={room.roomNo}
              type="button"
              disabled={!!reason && !on}
              onClick={() => onToggle(room.roomNo)}
              aria-pressed={on}
              className={`flex min-h-[84px] flex-col justify-between rounded-xl border p-3 text-left disabled:opacity-45 ${
                on ? 'border-accent bg-accent/10 ring-2 ring-accent' : 'border-border bg-card'
              }`}
            >
              <span className="flex items-start justify-between">
                <span className="text-xl font-bold leading-none">{room.roomNo}</span>
                {on && <Check size={18} strokeWidth={3} className="text-accent" aria-hidden />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[11px] text-muted-foreground">
                  {room.category} · {room.bedType}
                </span>
                <span className="block text-sm font-semibold">{formatRupees(rateOf(room.roomNo))}/night</span>
                {reason && <span className="block text-[11px] text-muted-foreground">{reason}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {selected.length > 0 && (
        <div className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-sm">
          <span className="font-semibold">
            {selected.length} room{selected.length === 1 ? '' : 's'}: {selected.join(', ')}
          </span>
          <span className="font-bold">{formatRupees(total)}/night</span>
        </div>
      )}
    </div>
  );
}

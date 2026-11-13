import { Check, CloudUpload, Hourglass } from 'lucide-react';
import type { Room } from '@/types';
import type { RoomDayStatus } from '@/utils/roomDayStatus';
import { STATE_BG, STATE_LABEL } from '@/components/ui';

const CARD_TINT: Record<string, string> = {
  free: 'bg-card border-border',
  cleaning: 'bg-status-cleaning/10 border-status-cleaning/40',
  reserved: 'bg-status-reserved/10 border-status-reserved/40',
  occupied: 'bg-status-occupied/10 border-status-occupied/40',
  maintenance: 'bg-status-maintenance/10 border-status-maintenance/40',
};

export function RoomCard({
  room,
  status,
  disabled,
  selecting,
  selectable,
  selected,
  heldByOther,
  pending,
  onTap,
}: {
  room: Room;
  status: RoomDayStatus;
  /** Past date: shown, not tappable. */
  disabled: boolean;
  selecting: boolean;
  selectable: boolean;
  selected: boolean;
  /** Another device has the booking form open on this room. */
  heldByOther: boolean;
  /** This room's booking has a change still queued on this phone. */
  pending: boolean;
  onTap: () => void;
}) {
  const key = status.state === 'free' && status.cleaning ? 'cleaning' : status.state;
  const dim = disabled || (selecting && !selectable);
  const guest = status.booking?.guestName;
  return (
    <button
      type="button"
      disabled={disabled || (selecting && !selectable)}
      onClick={onTap}
      aria-pressed={selecting ? selected : undefined}
      aria-label={`Room ${room.roomNo}, ${heldByOther ? 'booking in progress on another device' : STATE_LABEL[key]}${guest ? `, ${guest}` : ''}`}
      className={`relative flex min-h-[104px] flex-col justify-between rounded-xl border p-3 text-left transition-shadow active:shadow-md disabled:active:shadow-none ${CARD_TINT[key]} ${
        dim ? 'opacity-45' : ''
      } ${selected ? 'ring-2 ring-accent' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-2xl font-bold leading-none">{room.roomNo}</span>
        {selecting ? (
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-md border-2 ${selected ? 'border-accent bg-accent text-accent-foreground' : 'border-muted-foreground/50'}`}
            aria-hidden
          >
            {selected && <Check size={16} strokeWidth={3} />}
          </span>
        ) : pending ? (
          <CloudUpload size={16} className="mt-0.5 text-status-reserved" aria-hidden />
        ) : (
          <span className={`mt-1 h-3 w-3 rounded-full ${STATE_BG[key]}`} aria-hidden />
        )}
      </div>
      <div className="mt-2 min-w-0">
        <div className="truncate text-[11px] text-muted-foreground">
          {room.category} · {room.bedType}
        </div>
        <div className="truncate text-sm font-semibold">{guest ?? STATE_LABEL[key]}</div>
        {heldByOther && !guest ? (
          <div className="flex items-center gap-1 text-[11px] font-medium text-status-cleaning">
            <Hourglass size={11} aria-hidden /> Booking in progress
          </div>
        ) : status.nights && status.dayIndex ? (
          <div className="text-[11px] text-muted-foreground">
            Day {status.dayIndex} of {status.nights}
          </div>
        ) : null}
      </div>
    </button>
  );
}

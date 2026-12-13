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
  index = 0,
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
  /** Position in the grid for staggered entrance animation. */
  index?: number;
}) {
  const key = status.state === 'free' && status.cleaning ? 'cleaning' : status.state;
  const dim = disabled || (selecting && !selectable);
  const guest = status.booking?.guestName;

  // Stagger: 25ms per card, max 300ms total delay, 280ms animation
  const delay = Math.min(index * 25, 300);

  return (
    <button
      type="button"
      disabled={disabled || (selecting && !selectable)}
      onClick={onTap}
      aria-pressed={selecting ? selected : undefined}
      aria-label={`Room ${room.roomNo}, ${heldByOther ? 'booking in progress on another device' : STATE_LABEL[key]}${guest ? `, ${guest}` : ''}${status.dueOut ? ', to be checked out' : ''}`}
      className={`press-scale relative flex min-h-[104px] flex-col justify-between rounded-xl border p-3 text-left transition-all duration-200 disabled:active:shadow-none ${CARD_TINT[key]} ${
        dim ? 'opacity-45' : ''
      } ${selected ? 'ring-2 ring-accent shadow-lg shadow-accent/20' : ''}`}
      style={{
        animation: `card-enter 280ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms both`,
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-2xl font-bold leading-none">{room.roomNo}</span>
        {selecting ? (
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-md border-2 transition-all duration-150 ${selected ? 'border-accent bg-accent text-accent-foreground scale-110' : 'border-muted-foreground/50'}`}
            aria-hidden
          >
            {selected && <Check size={16} strokeWidth={3} />}
          </span>
        ) : pending ? (
          <CloudUpload size={16} className="mt-0.5 animate-pulse text-status-reserved" aria-hidden />
        ) : (
          <span className={`mt-1 h-3 w-3 rounded-full transition-colors duration-300 ${STATE_BG[key]}`} aria-hidden />
        )}
      </div>
      <div className="mt-2 min-w-0">
        <div className="truncate text-[11px] text-muted-foreground">
          {room.category} · {room.bedType}
        </div>
        <div className="truncate text-sm font-semibold">{guest ?? STATE_LABEL[key]}</div>
        {status.dueOut ? (
          <div className="truncate text-[11px] font-bold text-amber-500">{status.arriving ? `Check out · next ${status.arriving.guestName}` : 'To be checked out'}</div>
        ) : heldByOther && !guest ? (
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

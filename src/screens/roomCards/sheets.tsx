import { useState } from 'react';
import { Ban, CalendarCheck, ChevronLeft, ChevronRight, Eye, ListChecks, LogIn, LogOut, Sparkles } from 'lucide-react';
import { Button, Notice, Sheet, SheetOption } from '@/components/ui';
import { MONTH_NAMES } from '@/lib/format';
import type { Room } from '@/types';
import type { RoomDayStatus } from '@/utils/roomDayStatus';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { freeCardActions } from './rules';

export type FreeChoice = 'reserve' | 'checkIn' | 'multiple' | 'nothing';

/** The four-option sheet for a free card (PRD screen 3). */
export function FreeRoomSheet({
  room,
  status,
  dateStr,
  today,
  heldByOther = false,
  allowMultiple = true,
  onChoose,
  onClose,
  onViewBooking,
}: {
  room: Room | null;
  status: RoomDayStatus | null;
  dateStr: string;
  today: string;
  heldByOther?: boolean;
  /** "Choose Multiple" needs the Rooms tab's selection mode; the calendar hides it. */
  allowMultiple?: boolean;
  onChoose: (c: FreeChoice) => void;
  onClose: () => void;
  /** Due-out room: open the staying guest's booking (to check them out). */
  onViewBooking?: () => void;
}) {
  const a = room && status ? freeCardActions(dateStr, today, status, heldByOther) : null;
  return (
    <Sheet open={!!room} onClose={onClose} title={room ? `Room ${room.roomNo} · ${formatDayLabel(dateStr)}` : ''}>
      {a && (
        <>
          {status?.dueOut && (
            <>
              <Notice tone="warn">
                {status.booking?.guestName || 'The last guest'} is still in this room (checkout due). You can reserve it for the next guest; check-in opens after they check out.
              </Notice>
              {onViewBooking && (
                <SheetOption
                  icon={<LogOut size={26} />}
                  title={`Check out ${status.booking?.guestName || 'guest'}`}
                  description="Open their booking to bill and check out"
                  onClick={onViewBooking}
                />
              )}
            </>
          )}
          {heldByOther && <Notice tone="warn">Another device has the booking form open on this room. It frees up within five minutes.</Notice>}
          <SheetOption
            icon={<CalendarCheck size={26} />}
            title="Mark Reserved"
            description={a.reserve.enabled ? 'Open the booking form as a reservation' : a.reserve.reason}
            disabled={!a.reserve.enabled}
            onClick={() => onChoose('reserve')}
          />
          <SheetOption
            icon={<LogIn size={26} />}
            title="Mark Checked In"
            description={a.checkIn.enabled ? 'Open the booking form as a check-in' : a.checkIn.reason}
            disabled={!a.checkIn.enabled}
            onClick={() => onChoose('checkIn')}
          />
          {allowMultiple && (
            <SheetOption
              icon={<ListChecks size={26} />}
              title="Choose Multiple"
              description="Select several free rooms for one booking"
              onClick={() => onChoose('multiple')}
            />
          )}
          <SheetOption icon={<Ban size={26} />} title="Nothing" description="Close, change nothing" tone="muted" onClick={() => onChoose('nothing')} />
        </>
      )}
    </Sheet>
  );
}

/**
 * A room flagged for cleaning, tapped on today's cards: mark it clean (the
 * desktop's "Mark Room X as Cleaned and Available"), or open the booking on it.
 */
export function CleaningRoomSheet({
  room,
  hasBooking,
  busy,
  error,
  onMarkClean,
  onViewBooking,
  onClose,
}: {
  room: Room | null;
  hasBooking: boolean;
  busy: boolean;
  error: string | null;
  onMarkClean: () => void;
  onViewBooking: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={!!room} onClose={onClose} title={room ? `Room ${room.roomNo} · Cleaning` : ''}>
      {room && (
        <>
          <SheetOption
            icon={<Sparkles size={26} />}
            title={busy ? 'Marking clean…' : 'Mark Clean'}
            description="The room is ready: it becomes available on both apps"
            disabled={busy}
            onClick={onMarkClean}
          />
          {hasBooking && <SheetOption icon={<Eye size={26} />} title="View booking" description="Open the booking on this room" onClick={onViewBooking} />}
          <SheetOption icon={<Ban size={26} />} title="Nothing" description="Close, change nothing" tone="muted" onClick={onClose} />
          {error && (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
              {error}
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Month picker opened from the month title. */
export function MonthPickerSheet({
  open,
  dateStr,
  today,
  onPick,
  onClose,
}: {
  open: boolean;
  dateStr: string;
  today: string;
  onPick: (dateStr: string) => void;
  onClose: () => void;
}) {
  const [year, setYear] = useState(() => Number(dateStr.slice(0, 4)));
  const curMonth = Number(dateStr.slice(5, 7));
  const curYear = Number(dateStr.slice(0, 4));
  const pick = (m: number) => {
    const mm = String(m).padStart(2, '0');
    const prefix = `${year}-${mm}`;
    // The current month opens on today, any other month on its first day.
    onPick(today.startsWith(prefix) ? today : `${prefix}-01`);
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Go to month">
      <div className="flex items-center justify-between">
        <Button variant="secondary" aria-label="Previous year" onClick={() => setYear((y) => y - 1)} className="w-14">
          <ChevronLeft />
        </Button>
        <span className="text-xl font-bold">{year}</span>
        <Button variant="secondary" aria-label="Next year" onClick={() => setYear((y) => y + 1)} className="w-14">
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {MONTH_NAMES.map((name, i) => {
          const m = i + 1;
          const isCurrent = year === curYear && m === curMonth;
          const isToday = today.startsWith(`${year}-${String(m).padStart(2, '0')}`);
          return (
            <button
              key={name}
              type="button"
              onClick={() => pick(m)}
              className={`min-h-[52px] rounded-lg border text-sm font-semibold ${
                isCurrent ? 'border-accent bg-accent text-accent-foreground' : isToday ? 'border-accent/60 bg-card' : 'border-border bg-card'
              }`}
            >
              {name.slice(0, 3)}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

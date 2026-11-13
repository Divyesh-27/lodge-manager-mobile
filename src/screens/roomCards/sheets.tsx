import { useState } from 'react';
import { Ban, CalendarCheck, ChevronLeft, ChevronRight, ListChecks, LogIn } from 'lucide-react';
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
  onChoose,
  onClose,
}: {
  room: Room | null;
  status: RoomDayStatus | null;
  dateStr: string;
  today: string;
  heldByOther?: boolean;
  onChoose: (c: FreeChoice) => void;
  onClose: () => void;
}) {
  const a = room && status ? freeCardActions(dateStr, today, status, heldByOther) : null;
  return (
    <Sheet open={!!room} onClose={onClose} title={room ? `Room ${room.roomNo} · ${formatDayLabel(dateStr)}` : ''}>
      {a && (
        <>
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
          <SheetOption
            icon={<ListChecks size={26} />}
            title="Choose Multiple"
            description="Select several free rooms for one booking"
            onClick={() => onChoose('multiple')}
          />
          <SheetOption icon={<Ban size={26} />} title="Nothing" description="Close, change nothing" tone="muted" onClick={() => onChoose('nothing')} />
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

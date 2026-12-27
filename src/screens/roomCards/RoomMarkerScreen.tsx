import { useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { DateField } from '@/components/DateTimeField';
import { ScreenHeader } from '@/components/Placeholder';
import { Button, Empty, Notice, Sheet } from '@/components/ui';
import { emptyRoomMark, markRoom } from '@/data/roomMarkWrites';
import { useData } from '@/data/store';
import { weekdayShort } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { addDays, formatDayLabel } from '@/utils/roomDayStatus';
import { markDayLabel, markOn, MAX_MARK_DAYS, type MarkKind } from '@/utils/roomMarks';

/** Room Marker (27 Dec 2026): mark rooms by hand. Separate from bookings. */
export function RoomMarkerScreen({ topBar }: { topBar?: ReactNode }) {
  const today = useToday();
  const rooms = useData((s) => s.rooms);
  const marks = useData((s) => s.roomMarks);
  const synced = useData((s) => s.roomMarksSynced);
  const cacheLoaded = useData((s) => s.cacheLoaded);
  const [date, setDate] = useState(today);
  const [room, setRoom] = useState<string | null>(null);
  const [days, setDays] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const byRoom = useMemo(() => new Map(rooms.map((r) => [r.roomNo, markOn(marks, r.roomNo, date)])), [rooms, marks, date]);
  const count = (k?: MarkKind) => [...byRoom.values()].filter((m) => m?.mark === k).length;
  const current = room ? byRoom.get(room) : undefined;
  const start = current?.start_date ?? date;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setRoom(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const save = (mark: MarkKind) => run(() => markRoom({ ...current, room_no: room!, start_date: start, days, mark }));

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Room Cards">
        {topBar}
        <div className="flex items-center justify-between px-2 pb-2">
          <Button variant="ghost" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))} className="w-14 press-scale">
            <ChevronLeft size={26} />
          </Button>
          <div className="min-w-0 flex-1">
            <DateField label={`${weekdayShort(date)}${date === today ? ' · Today' : ''}`} value={date} onChange={(d) => d && setDate(d)} />
          </div>
          <Button variant="ghost" aria-label="Next day" onClick={() => setDate(addDays(date, 1))} className="w-14 press-scale">
            <ChevronRight size={26} />
          </Button>
        </div>
      </ScreenHeader>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {!synced && cacheLoaded && <Notice tone="warn">Room Marker is not synced yet. Connect to the internet.</Notice>}
        <p className="text-sm text-muted-foreground">
          Empty <b className="text-foreground">{count()}</b> · Reserved <b className="text-foreground">{count('Reserved')}</b> · Occupied <b className="text-foreground">{count('Occupied')}</b>
          <span className="block">Only for marking. It does not change bookings.</span>
        </p>
        {!cacheLoaded ? (
          <Empty>Loading…</Empty>
        ) : rooms.length === 0 ? (
          <Empty>No rooms yet. Rooms arrive from the desktop on the first sync.</Empty>
        ) : (
          <div className="grid grid-cols-3 gap-2.5">
            {rooms.map((r) => {
              const m = byRoom.get(r.roomNo);
              return (
                <button
                  key={r.roomNo}
                  type="button"
                  disabled={!synced}
                  onClick={() => {
                    setError(null);
                    setDays(m?.days ?? 1);
                    setRoom(r.roomNo);
                  }}
                  className={`press-scale flex min-h-[92px] flex-col items-center justify-center rounded-xl border p-2 text-center ${
                    m?.mark === 'Occupied' ? 'border-transparent bg-status-occupied text-white' : m ? 'border-transparent bg-status-reserved text-white' : 'bg-card'
                  }`}
                >
                  <span className="text-2xl font-bold leading-tight">{r.roomNo}</span>
                  <span className="text-sm font-semibold">{m?.mark ?? 'Empty'}</span>
                  {m && <span className="text-xs">{markDayLabel(m, date)}</span>}
                </button>
              );
            })}
          </div>
        )}
        {date !== today && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={() => setDate(today)} className="press-scale">
              Back to today
            </Button>
          </div>
        )}
      </div>

      <Sheet open={!!room} onClose={() => setRoom(null)} title={`Room ${room ?? ''}`}>
        <div className="space-y-4">
          <p className="text-base text-muted-foreground">
            From {formatDayLabel(start)}
            {current ? ` · now ${current.mark}` : ''}
          </p>
          <div className="flex items-center justify-center gap-4">
            <Button variant="secondary" aria-label="Fewer days" disabled={days <= 1} onClick={() => setDays(days - 1)} className="h-14 w-14">
              <Minus size={22} />
            </Button>
            <span className="min-w-[7rem] text-center text-2xl font-bold">
              {days} {days === 1 ? 'day' : 'days'}
            </span>
            <Button variant="secondary" aria-label="More days" disabled={days >= MAX_MARK_DAYS} onClick={() => setDays(days + 1)} className="h-14 w-14">
              <Plus size={22} />
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button className="min-h-[60px] !bg-status-reserved text-lg !text-white" disabled={busy} onClick={() => void save('Reserved')}>
              Reserved
            </Button>
            <Button className="min-h-[60px] !bg-status-occupied text-lg !text-white" disabled={busy} onClick={() => void save('Occupied')}>
              Occupied
            </Button>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {current && (
            <Button variant="outline" className="min-h-[52px] w-full" disabled={busy} onClick={() => void run(() => emptyRoomMark(current))}>
              Make empty{current.days > 1 ? ` (all ${current.days} days)` : ''}
            </Button>
          )}
        </div>
      </Sheet>
    </div>
  );
}

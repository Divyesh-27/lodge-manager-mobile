import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { BookingDetailsSheet } from '@/components/BookingDetailsSheet';
import { Button, Empty, Notice } from '@/components/ui';
import { useData } from '@/data/store';
import type { MobileBooking, MobileHistoryRecord } from '@/data/mappers';
import { useBackHandler } from '@/lib/backStack';
import { monthTitle, weekdayShort } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { roomsHeldByOthers } from '@/sync/holds';
import type { BookingPrefill } from '@/screens/booking/BookingForm';
import type { Room } from '@/types';
import { addDays, formatDayLabel, roomStatusForDay, type RoomDayStatus } from '@/utils/roomDayStatus';
import { RoomCard } from './RoomCard';
import { canSelect, selectionCheckIn, selectionLabel, swipeDecision, toggleSelection } from './rules';
import { FreeRoomSheet, MonthPickerSheet, type FreeChoice } from './sheets';

type SheetState =
  | { kind: 'free'; room: Room; status: RoomDayStatus; heldByOther: boolean }
  | { kind: 'details'; booking: MobileBooking | MobileHistoryRecord; fromHistory: boolean }
  | { kind: 'month' }
  | null;

export function RoomCardsScreen({ onNewBooking }: { onNewBooking: (p: BookingPrefill) => void }) {
  const today = useToday();
  const rooms = useData((s) => s.rooms);
  const bookings = useData((s) => s.bookings);
  const history = useData((s) => s.history);
  const roomStatus = useData((s) => s.roomStatus);
  const cacheLoaded = useData((s) => s.cacheLoaded);
  const holds = useData((s) => s.holds);
  const deviceId = useData((s) => s.deviceId);
  const pendingIds = useData((s) => s.pendingBookingIds);

  const [date, setDate] = useState(today);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  // Selection clears when the day changes.
  useEffect(() => {
    setSelected(new Set());
    setSelecting(false);
  }, [date]);

  const cancelSelection = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
  }, []);
  // Android back leaves selection mode (sheets register their own handler on top).
  useBackHandler(selecting && !sheet, cancelSelection);

  const statuses = useMemo(
    () => new Map(rooms.map((r) => [r.roomNo, roomStatusForDay(r, date, bookings, history, roomStatus)])),
    [rooms, date, bookings, history, roomStatus],
  );
  // Holds only matter for today and later; a past day is read-only anyway.
  const held = useMemo(() => (date >= today ? roomsHeldByOthers(holds, deviceId) : new Set<string>()), [holds, deviceId, date, today]);
  const isPast = date < today;

  const open = (room: Room) => {
    const st = statuses.get(room.roomNo)!;
    const heldByOther = held.has(room.roomNo);
    if (selecting) {
      if (canSelect(date, today, st, heldByOther)) setSelected((s) => toggleSelection(s, room.roomNo));
      return;
    }
    if (st.booking) setSheet({ kind: 'details', booking: st.booking as MobileBooking, fromHistory: !!st.fromHistory });
    else if (st.state === 'free') setSheet({ kind: 'free', room, status: st, heldByOther });
    // maintenance: nothing to do on the phone in Phase 2
  };

  const choose = (c: FreeChoice) => {
    const s = sheet;
    setSheet(null);
    if (!s || s.kind !== 'free') return;
    if (c === 'reserve') onNewBooking({ roomNos: [s.room.roomNo], date, isReservation: true });
    else if (c === 'checkIn') onNewBooking({ roomNos: [s.room.roomNo], date, isReservation: false });
    else if (c === 'multiple') {
      setSelecting(true);
      setSelected(new Set([s.room.roomNo]));
    }
  };

  const continueWith = (isReservation: boolean) => {
    const roomNos = rooms.map((r) => r.roomNo).filter((n) => selected.has(n));
    if (roomNos.length === 0) return;
    cancelSelection();
    onNewBooking({ roomNos, date, isReservation });
  };

  // Swipe: left = next day, right = previous day; never from the edge zone.
  const gridRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const onDown = (e: PointerEvent) => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return;
    start.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const onUp = (e: PointerEvent) => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect || !start.current) return;
    const dir = swipeDecision(start.current, { x: e.clientX - rect.left, y: e.clientY - rect.top }, rect.width);
    start.current = null;
    if (dir === 'next') setDate((d) => addDays(d, 1));
    if (dir === 'prev') setDate((d) => addDays(d, -1));
  };

  const checkInBar = selectionCheckIn(date, today);

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Room Cards">
        <div className="flex items-center justify-between px-2 pb-2">
          <Button variant="ghost" aria-label="Previous day" onClick={() => setDate((d) => addDays(d, -1))} className="w-14">
            <ChevronLeft size={26} />
          </Button>
          <button type="button" onClick={() => setSheet({ kind: 'month' })} className="min-h-touch flex-1 text-center active:opacity-70">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{monthTitle(date)}</div>
            <div className="text-lg font-bold">
              {weekdayShort(date)} {formatDayLabel(date)}
              {date === today ? <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">Today</span> : null}
            </div>
          </button>
          <Button variant="ghost" aria-label="Next day" onClick={() => setDate((d) => addDays(d, 1))} className="w-14">
            <ChevronRight size={26} />
          </Button>
        </div>
      </ScreenHeader>

      <div
        ref={gridRef}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerCancel={() => (start.current = null)}
        className="min-h-0 flex-1 overflow-y-auto p-3"
        style={{ touchAction: 'pan-y' }}
      >
        {isPast && <Notice>Past date: cards are read-only.</Notice>}
        {selecting && <Notice>Tap free rooms to select them. Reserved, occupied, cleaning and maintenance rooms can't be selected.</Notice>}
        {!cacheLoaded ? (
          <Empty>Loading…</Empty>
        ) : rooms.length === 0 ? (
          <Empty>No rooms yet. Rooms arrive from the desktop on the first sync.</Empty>
        ) : (
          <div className="mt-3 grid grid-cols-3 gap-2.5">
            {rooms.map((room) => {
              const st = statuses.get(room.roomNo)!;
              const heldByOther = held.has(room.roomNo);
              return (
                <RoomCard
                  key={room.roomNo}
                  room={room}
                  status={st}
                  disabled={isPast}
                  selecting={selecting}
                  selectable={canSelect(date, today, st, heldByOther)}
                  selected={selected.has(room.roomNo)}
                  heldByOther={heldByOther}
                  pending={!!st.booking && pendingIds.includes(st.booking.id)}
                  onTap={() => open(room)}
                />
              );
            })}
          </div>
        )}
        {date !== today && !selecting && (
          <div className="mt-4 flex justify-center">
            <Button variant="outline" onClick={() => setDate(today)}>
              Back to today
            </Button>
          </div>
        )}
      </div>

      {selecting && (
        <div className="pb-safe border-t bg-card px-4 pt-3">
          <div className="mb-2 text-sm font-semibold">{selectionLabel(selected.size)}</div>
          <div className="grid grid-cols-2 gap-2 pb-3">
            <Button disabled={selected.size === 0} onClick={() => continueWith(true)}>
              Continue as Reservation
            </Button>
            <Button variant="secondary" disabled={selected.size === 0 || !checkInBar.enabled} onClick={() => continueWith(false)}>
              Continue as Check-In
            </Button>
            {!checkInBar.enabled && <div className="col-span-2 text-xs text-muted-foreground">{checkInBar.reason}</div>}
            <Button variant="outline" className="col-span-2" onClick={cancelSelection}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <FreeRoomSheet
        room={sheet?.kind === 'free' ? sheet.room : null}
        status={sheet?.kind === 'free' ? sheet.status : null}
        heldByOther={sheet?.kind === 'free' ? sheet.heldByOther : false}
        dateStr={date}
        today={today}
        onChoose={choose}
        onClose={() => setSheet(null)}
      />
      <BookingDetailsSheet
        booking={sheet?.kind === 'details' ? sheet.booking : null}
        fromHistory={sheet?.kind === 'details' ? sheet.fromHistory : false}
        onClose={() => setSheet(null)}
      />
      {sheet?.kind === 'month' && <MonthPickerSheet open dateStr={date} today={today} onPick={setDate} onClose={() => setSheet(null)} />}
    </div>
  );
}

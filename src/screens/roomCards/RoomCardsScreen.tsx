import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { BookingDetailsSheet } from '@/components/BookingDetailsSheet';
import { Button, Empty, Notice } from '@/components/ui';
import { markRoomsClean } from '@/data/roomStatusWrites';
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
import { CleaningRoomSheet, FreeRoomSheet, MonthPickerSheet, type FreeChoice } from './sheets';

type SheetState =
  | { kind: 'free'; room: Room; status: RoomDayStatus; heldByOther: boolean }
  | { kind: 'details'; booking: MobileBooking | MobileHistoryRecord; fromHistory: boolean }
  | { kind: 'cleaning'; room: Room; booking: MobileBooking | null }
  | { kind: 'month' }
  | null;

/** Direction the content slides in from when the date changes. */
type SlideDir = 'left' | 'right' | null;

export function RoomCardsScreen({
  onNewBooking,
  focusRoom = null,
  onFocusDone,
  topBar,
}: {
  onNewBooking: (p: BookingPrefill) => void;
  /** Room tapped on the Dashboard: open its sheet for today. */
  focusRoom?: string | null;
  onFocusDone?: () => void;
  /** The Normal / Room Marker switch. */
  topBar?: ReactNode;
}) {
  const today = useToday();
  const rooms = useData((s) => s.rooms);
  const bookings = useData((s) => s.bookings);
  const history = useData((s) => s.history);
  const roomStatus = useData((s) => s.roomStatus);
  const cacheLoaded = useData((s) => s.cacheLoaded);
  const holds = useData((s) => s.holds);
  const deviceId = useData((s) => s.deviceId);
  const pendingIds = useData((s) => s.pendingIds);

  const [date, setDate] = useState(today);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [cleaningBusy, setCleaningBusy] = useState(false);
  const [cleaningError, setCleaningError] = useState<string | null>(null);

  // Slide animation direction for day changes.
  const [slideDir, setSlideDir] = useState<SlideDir>(null);
  // Increments on each date change to force remount of the grid for fresh animations.
  const [gridKey, setGridKey] = useState(0);

  // Wrapped setDate that also triggers the slide animation.
  const goToDate = useCallback((next: string, dir: SlideDir) => {
    setSlideDir(dir);
    setGridKey((k) => k + 1);
    setDate(next);
  }, []);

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

  // Rooms flagged for cleaning right now (room_statuses, as on the desktop Dashboard).
  const cleaningRooms = useMemo(
    () => rooms.map((r) => r.roomNo).filter((n) => String(roomStatus[n] ?? '').toLowerCase() === 'cleaning'),
    [rooms, roomStatus],
  );

  const markClean = async (roomNos: string[]) => {
    setCleaningBusy(true);
    setCleaningError(null);
    try {
      await markRoomsClean(roomNos);
      setSheet(null);
    } catch (e) {
      setCleaningError(e instanceof Error ? e.message : String(e));
    } finally {
      setCleaningBusy(false);
    }
  };

  const markAllClean = () => {
    const list = cleaningRooms.join(', ');
    if (!window.confirm(`Mark ${cleaningRooms.length === 1 ? `room ${list}` : `all ${cleaningRooms.length} rooms (${list})`} as cleaned and available?`)) return;
    void markClean(cleaningRooms).then(() => undefined);
  };

  const open = (room: Room) => {
    const st = statuses.get(room.roomNo)!;
    const heldByOther = held.has(room.roomNo);
    if (selecting) {
      if (canSelect(date, today, st, heldByOther)) setSelected((s) => toggleSelection(s, room.roomNo));
      return;
    }
    // Today's cleaning flag: offer Mark Clean first.
    if (date === today && cleaningRooms.includes(room.roomNo)) {
      setCleaningError(null);
      setSheet({ kind: 'cleaning', room, booking: st.booking && !st.fromHistory ? (st.booking as MobileBooking) : null });
      return;
    }
    // Due out but still in: reserve for the next guest, or check them out.
    if (st.dueOut && date === today) setSheet({ kind: 'free', room, status: st, heldByOther });
    else if (st.booking) setSheet({ kind: 'details', booking: st.booking as MobileBooking, fromHistory: !!st.fromHistory });
    else if (st.state === 'free') setSheet({ kind: 'free', room, status: st, heldByOther });
    // maintenance: nothing to do on the phone in Phase 2
  };

  // Dashboard tap: jump to today, then open that room exactly as a tap here would.
  useEffect(() => {
    if (!focusRoom || !cacheLoaded) return;
    if (date !== today) {
      setDate(today);
      return;
    }
    const room = rooms.find((r) => r.roomNo === focusRoom);
    onFocusDone?.();
    if (room) open(room);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRoom, date, today, cacheLoaded, rooms]);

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
    if (dir === 'next') goToDate(addDays(date, 1), 'right');
    if (dir === 'prev') goToDate(addDays(date, -1), 'left');
  };

  const checkInBar = selectionCheckIn(date, today);

  // Pick the slide animation based on direction.
  const slideAnim = slideDir === 'right'
    ? 'slide-in-right 220ms cubic-bezier(0.22, 1, 0.36, 1) both'
    : slideDir === 'left'
      ? 'slide-in-left 220ms cubic-bezier(0.22, 1, 0.36, 1) both'
      : undefined;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Room Cards">
        {topBar}
        <div className="flex items-center justify-between px-2 pb-2">
          <Button variant="ghost" aria-label="Previous day" onClick={() => goToDate(addDays(date, -1), 'left')} className="w-14 press-scale">
            <ChevronLeft size={26} />
          </Button>
          <button type="button" onClick={() => setSheet({ kind: 'month' })} className="min-h-touch flex-1 text-center active:opacity-70">
            <div
              key={`month-${date}`}
              className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              style={{ animation: 'date-pop 200ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
            >
              {monthTitle(date)}
            </div>
            <div
              key={`day-${date}`}
              className="text-lg font-bold"
              style={{ animation: 'date-pop 250ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
            >
              {weekdayShort(date)} {formatDayLabel(date)}
              {date === today ? <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">Today</span> : null}
            </div>
          </button>
          <Button variant="ghost" aria-label="Next day" onClick={() => goToDate(addDays(date, 1), 'right')} className="w-14 press-scale">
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
        {date === today && !selecting && cleaningRooms.length > 0 && (
          <div className="mb-3 flex items-center gap-3 rounded-xl border border-status-cleaning/40 bg-status-cleaning/10 px-3 py-2"
            style={{ animation: 'card-enter 280ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
          >
            <Sparkles size={20} className="shrink-0 text-status-cleaning" aria-hidden />
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-semibold">
                {cleaningRooms.length} room{cleaningRooms.length === 1 ? '' : 's'} being cleaned
              </div>
              <div className="truncate text-muted-foreground">{cleaningRooms.join(', ')}</div>
            </div>
            <Button variant="secondary" className="shrink-0 text-sm press-scale" disabled={cleaningBusy} onClick={markAllClean}>
              {cleaningBusy ? 'Marking…' : cleaningRooms.length === 1 ? 'Mark clean' : 'Mark all clean'}
            </Button>
          </div>
        )}
        {cleaningError && !sheet && (
          <div role="alert" className="mb-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            {cleaningError}
          </div>
        )}
        {selecting && <Notice>Tap free rooms to select them. Reserved, occupied, cleaning and maintenance rooms can't be selected.</Notice>}
        {!cacheLoaded ? (
          <Empty>Loading…</Empty>
        ) : rooms.length === 0 ? (
          <Empty>No rooms yet. Rooms arrive from the desktop on the first sync.</Empty>
        ) : (
          <div
            key={gridKey}
            className="mt-3 grid grid-cols-3 gap-2.5"
            style={slideAnim ? { animation: slideAnim } : undefined}
          >
            {rooms.map((room, i) => {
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
                  index={i}
                />
              );
            })}
          </div>
        )}
        {date !== today && !selecting && (
          <div className="mt-4 flex justify-center">
            <Button variant="outline" onClick={() => goToDate(today, date > today ? 'left' : 'right')} className="press-scale">
              Back to today
            </Button>
          </div>
        )}
      </div>

      {selecting && (
        <div className="pb-safe border-t bg-card px-4 pt-3"
          style={{ animation: 'sheet-slide-up 200ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
        >
          <div className="mb-2 text-sm font-semibold">{selectionLabel(selected.size)}</div>
          <div className="grid grid-cols-2 gap-2 pb-3">
            <Button disabled={selected.size === 0} onClick={() => continueWith(true)} className="press-scale">
              Continue as Reservation
            </Button>
            <Button variant="secondary" disabled={selected.size === 0 || !checkInBar.enabled} onClick={() => continueWith(false)} className="press-scale">
              Continue as Check-In
            </Button>
            {!checkInBar.enabled && <div className="col-span-2 text-xs text-muted-foreground">{checkInBar.reason}</div>}
            <Button variant="outline" className="col-span-2 press-scale" onClick={cancelSelection}>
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
        allowMultiple={!(sheet?.kind === 'free' && sheet.status.dueOut)}
        onViewBooking={
          sheet?.kind === 'free' && sheet.status.dueOut && sheet.status.booking
            ? () => setSheet({ kind: 'details', booking: sheet.status.booking as MobileBooking, fromHistory: false })
            : undefined
        }
      />
      <CleaningRoomSheet
        room={sheet?.kind === 'cleaning' ? sheet.room : null}
        hasBooking={sheet?.kind === 'cleaning' && !!sheet.booking}
        busy={cleaningBusy}
        error={cleaningError}
        onMarkClean={() => sheet?.kind === 'cleaning' && void markClean([sheet.room.roomNo])}
        onViewBooking={() => sheet?.kind === 'cleaning' && sheet.booking && setSheet({ kind: 'details', booking: sheet.booking, fromHistory: false })}
        onClose={() => setSheet(null)}
      />
      <BookingDetailsSheet
        booking={sheet?.kind === 'details' ? sheet.booking : null}
        fromHistory={sheet?.kind === 'details' ? sheet.fromHistory : false}
        onClose={() => setSheet(null)}
      />
      {sheet?.kind === 'month' && <MonthPickerSheet open dateStr={date} today={today} onPick={(d) => goToDate(d, d > date ? 'right' : 'left')} onClose={() => setSheet(null)} />}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { BookingDetailsSheet } from '@/components/BookingDetailsSheet';
import { Button, Empty, STATE_BG } from '@/components/ui';
import type { MobileBooking, MobileHistoryRecord } from '@/data/mappers';
import { useData } from '@/data/store';
import { MONTH_NAMES, weekdayShort } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { roomsHeldByOthers } from '@/sync/holds';
import type { BookingPrefill } from '@/screens/booking/BookingForm';
import { swipeDecision } from '@/screens/roomCards/rules';
import { FreeRoomSheet, MonthPickerSheet, type FreeChoice } from '@/screens/roomCards/sheets';
import type { Room } from '@/types';
import { addDays, formatDayLabel, roomStatusForDay, type RoomDayStatus } from '@/utils/roomDayStatus';
import { rangeLabel, rowSegments, SPANS, windowDays, type Span } from './calendar/timeline';

const ROOM_W = 52; // room-number column
const WIDE_CELL = 48; // 30-day view: fixed columns, scrolls sideways
const ROW_H = 56;
const SPAN_KEY = 'calendarSpan';

const monthShort = (m: number) => MONTH_NAMES[m - 1].slice(0, 3);

function savedSpan(): Span {
  try {
    return localStorage.getItem(SPAN_KEY) === '30' ? 30 : 7;
  } catch {
    return 7;
  }
}

type SheetState =
  | { kind: 'free'; room: Room; status: RoomDayStatus; date: string; heldByOther: boolean }
  | { kind: 'details'; booking: MobileBooking | MobileHistoryRecord; fromHistory: boolean }
  | { kind: 'month' }
  | null;

/**
 * Rooms down the side, days across. Opens on today. 7 days fit the screen
 * (swipe or the arrows move a week); 30 days scroll sideways. Tap a bar for
 * the booking, tap a free day to start one (the Rooms tab's free-room sheet
 * and rules, so both screens book the same way).
 */
export function CalendarScreen({ onNewBooking }: { onNewBooking: (p: BookingPrefill) => void }) {
  const today = useToday();
  const rooms = useData((s) => s.rooms);
  const bookings = useData((s) => s.bookings);
  const history = useData((s) => s.history);
  const roomStatus = useData((s) => s.roomStatus);
  const cacheLoaded = useData((s) => s.cacheLoaded);
  const holds = useData((s) => s.holds);
  const deviceId = useData((s) => s.deviceId);

  const [span, setSpanState] = useState<Span>(savedSpan);
  const [start, setStart] = useState(today);
  const [sheet, setSheet] = useState<SheetState>(null);

  const setSpan = (s: Span) => {
    setSpanState(s);
    try {
      localStorage.setItem(SPAN_KEY, String(s));
    } catch {
      /* private mode: the choice just isn't remembered */
    }
  };

  const days = useMemo(() => windowDays(start, span), [start, span]);
  const rows = useMemo(
    () =>
      rooms.map((room) => ({
        room,
        statuses: days.map((d) => roomStatusForDay(room, d, bookings, history, roomStatus)),
      })),
    [rooms, days, bookings, history, roomStatus],
  );
  const segments = useMemo(() => rows.map((r) => rowSegments(days, r.statuses)), [rows, days]);
  const held = useMemo(() => roomsHeldByOthers(holds, deviceId), [holds, deviceId]);

  // 30-day view: back to the left edge whenever the window moves.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ left: 0 });
  }, [start, span]);

  // 7-day view: swipe left/right moves a week (same rule as the Rooms tab).
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const onDown = (e: PointerEvent) => {
    if (span !== 7) return;
    const rect = scrollRef.current?.getBoundingClientRect();
    if (rect) swipeStart.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const onUp = (e: PointerEvent) => {
    const rect = scrollRef.current?.getBoundingClientRect();
    if (!rect || !swipeStart.current) return;
    const dir = swipeDecision(swipeStart.current, { x: e.clientX - rect.left, y: e.clientY - rect.top }, rect.width);
    swipeStart.current = null;
    if (dir === 'next') setStart((d) => addDays(d, span));
    if (dir === 'prev') setStart((d) => addDays(d, -span));
  };

  const choose = (c: FreeChoice) => {
    const s = sheet;
    setSheet(null);
    if (!s || s.kind !== 'free') return;
    if (c === 'reserve') onNewBooking({ roomNos: [s.room.roomNo], date: s.date, isReservation: true });
    else if (c === 'checkIn') onNewBooking({ roomNos: [s.room.roomNo], date: s.date, isReservation: false });
  };

  const cols = span === 7 ? `repeat(7, minmax(0, 1fr))` : `repeat(${span}, ${WIDE_CELL}px)`;
  const gridStyle: CSSProperties = { display: 'grid', gridTemplateColumns: `${ROOM_W}px ${cols}` };
  const tableWidth = span === 7 ? '100%' : ROOM_W + span * WIDE_CELL;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        title="Calendar"
        right={
          <Button variant="outline" className="px-3 text-sm" disabled={start === today} onClick={() => setStart(today)}>
            Today
          </Button>
        }
      >
        <div className="px-4 pb-1">
          <div role="radiogroup" aria-label="Days shown" className="grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1">
            {SPANS.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={span === s}
                onClick={() => setSpan(s)}
                className={`min-h-touch rounded-md text-sm font-semibold ${span === s ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}
              >
                {s} days
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between px-2 pb-2">
          <Button variant="ghost" aria-label={`Previous ${span} days`} onClick={() => setStart((d) => addDays(d, -span))} className="w-14">
            <ChevronLeft size={26} />
          </Button>
          <button type="button" onClick={() => setSheet({ kind: 'month' })} className="min-h-touch flex-1 px-1 text-center active:opacity-70">
            <div className="text-base font-bold">{rangeLabel(days, monthShort)}</div>
            <div className="text-xs text-muted-foreground">Tap to pick a month</div>
          </button>
          <Button variant="ghost" aria-label={`Next ${span} days`} onClick={() => setStart((d) => addDays(d, span))} className="w-14">
            <ChevronRight size={26} />
          </Button>
        </div>
      </ScreenHeader>

      {!cacheLoaded ? (
        <div className="p-4">
          <Empty>Loading…</Empty>
        </div>
      ) : rooms.length === 0 ? (
        <div className="p-4">
          <Empty>No rooms yet. Rooms arrive from the desktop on the first sync.</Empty>
        </div>
      ) : (
        <div
          ref={scrollRef}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={() => (swipeStart.current = null)}
          className="min-h-0 flex-1 overflow-auto"
          style={{ touchAction: span === 7 ? 'pan-y' : 'auto' }}
        >
          <div style={{ width: tableWidth }}>
            {/* Day header */}
            <div className="sticky top-0 z-30 border-b bg-card" style={gridStyle}>
              <div className="sticky left-0 z-40 flex items-end border-r bg-card px-2 pb-1 text-[11px] font-semibold uppercase text-muted-foreground">Room</div>
              {days.map((d) => {
                const isToday = d === today;
                const firstOfMonth = d.endsWith('-01');
                return (
                  <div key={d} className={`py-1 text-center ${isToday ? 'text-accent' : ''}`}>
                    <div className={`text-[11px] font-medium ${isToday ? '' : 'text-muted-foreground'}`}>
                      {firstOfMonth ? monthShort(Number(d.slice(5, 7))) : weekdayShort(d)}
                    </div>
                    <div className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${isToday ? 'bg-accent text-accent-foreground' : ''}`}>
                      {Number(d.slice(8, 10))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* One row per room */}
            {rows.map(({ room, statuses }, ri) => (
              <div key={room.roomNo} className="border-b" style={{ ...gridStyle, height: ROW_H }}>
                <div className="sticky left-0 z-20 flex items-center border-r bg-card px-2 text-base font-bold" style={{ gridRow: 1, gridColumn: 1 }}>
                  {room.roomNo}
                </div>
                {/* Today's column tint, under everything else */}
                {days.map((d, di) =>
                  d === today ? <div key={`t-${d}`} className="bg-accent/10" style={{ gridRow: 1, gridColumn: di + 2 }} aria-hidden /> : null,
                )}
                {segments[ri].map((seg) => {
                  const col = { gridRow: 1, gridColumn: `${seg.start + 2} / span ${seg.kind === 'free' ? 1 : seg.span}` };
                  if (seg.kind === 'free') {
                    const past = seg.date < today;
                    const label = `Room ${room.roomNo}, free, ${formatDayLabel(seg.date)}${seg.cleaning ? ', cleaning' : ''}`;
                    if (past) return <div key={seg.start} style={col} className={seg.cleaning ? 'bg-status-cleaning/10' : ''} aria-label={label} />;
                    return (
                      <button
                        key={seg.start}
                        type="button"
                        style={col}
                        aria-label={`${label}. Tap to book.`}
                        onClick={() =>
                          setSheet({ kind: 'free', room, status: statuses[seg.start], date: seg.date, heldByOther: held.has(room.roomNo) })
                        }
                        className={`group flex items-center justify-center active:bg-accent/15 ${seg.cleaning ? 'bg-status-cleaning/10' : ''}`}
                      >
                        <Plus size={16} className="text-muted-foreground/30 group-active:text-accent" aria-hidden />
                      </button>
                    );
                  }
                  if (seg.kind === 'blocked') {
                    return (
                      <div key={seg.start} style={col} className="flex items-center px-0.5 py-2">
                        <div className={`flex h-full w-full items-center rounded-md px-2 text-xs font-semibold text-white opacity-60 ${STATE_BG.maintenance}`}>
                          <span className="truncate">Maintenance</span>
                        </div>
                      </div>
                    );
                  }
                  const st = seg.status;
                  const b = st.booking!;
                  const checkedOut = !!st.fromHistory;
                  const bg = STATE_BG[checkedOut ? 'occupied' : st.state];
                  const round = `${seg.continuesBefore ? 'rounded-l-none' : 'rounded-l-lg'} ${seg.continuesAfter ? 'rounded-r-none' : 'rounded-r-lg'}`;
                  const nights = st.nights ?? 1;
                  // The button fills the whole 56 dp row (the tap area); the coloured bar is drawn inset inside it.
                  return (
                    <button
                      key={seg.start}
                      type="button"
                      style={col}
                      onClick={() => setSheet({ kind: 'details', booking: b as MobileBooking, fromHistory: checkedOut })}
                      aria-label={`${b.guestName || 'Guest'}, room ${room.roomNo}, ${checkedOut ? 'checked out' : st.state}, ${nights} night${nights === 1 ? '' : 's'} from ${formatDayLabel(b.checkIn.slice(0, 10))}`}
                      className={`group z-10 flex min-w-0 items-stretch py-1.5 text-left ${seg.continuesBefore ? '' : 'pl-0.5'} ${seg.continuesAfter ? '' : 'pr-0.5'}`}
                    >
                      <span
                        style={{ animation: `cal-bar-in .35s cubic-bezier(.2,.8,.2,1) ${Math.min(ri * 25, 300)}ms both`, transformOrigin: 'left' }}
                        className={`flex min-w-0 flex-1 items-center gap-1 px-2 text-white shadow-sm group-active:opacity-80 ${st.dueOut ? 'bg-amber-500' : bg} ${round} ${checkedOut ? 'opacity-55' : ''}`}
                      >
                        {seg.continuesBefore && <ChevronLeft size={14} className="-ml-1 shrink-0" aria-hidden />}
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold leading-tight">{b.guestName || 'Guest'}</span>
                        {seg.continuesAfter && <ChevronRight size={14} className="-mr-1 shrink-0" aria-hidden />}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}

            {/* Legend */}
            <div className="sticky left-0 flex flex-wrap gap-x-4 gap-y-1 px-4 py-3 text-xs text-muted-foreground" style={{ width: 'min(100vw, 100%)' }}>
              <LegendDot className={STATE_BG.occupied} label="Occupied" />
              <LegendDot className={STATE_BG.reserved} label="Reserved" />
              <LegendDot className={`${STATE_BG.occupied} opacity-55`} label="Checked out" />
              <LegendDot className="bg-amber-500" label="To be checked out" />
              <LegendDot className={`${STATE_BG.maintenance} opacity-60`} label="Maintenance" />
              <LegendDot className="bg-status-cleaning/30" label="Cleaning" />
              <span className="flex items-center gap-1.5">
                <Plus size={12} aria-hidden /> Tap a free day to book
              </span>
            </div>
          </div>
        </div>
      )}

      <FreeRoomSheet
        room={sheet?.kind === 'free' ? sheet.room : null}
        status={sheet?.kind === 'free' ? sheet.status : null}
        heldByOther={sheet?.kind === 'free' ? sheet.heldByOther : false}
        dateStr={sheet?.kind === 'free' ? sheet.date : today}
        today={today}
        allowMultiple={false}
        onChoose={choose}
        onClose={() => setSheet(null)}
      />
      <BookingDetailsSheet
        booking={sheet?.kind === 'details' ? sheet.booking : null}
        fromHistory={sheet?.kind === 'details' ? sheet.fromHistory : false}
        onClose={() => setSheet(null)}
      />
      <MonthPickerSheet
        open={sheet?.kind === 'month'}
        dateStr={start}
        today={today}
        onPick={(d) => setStart(d)}
        onClose={() => setSheet(null)}
      />
    </div>
  );
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block h-3 w-3 rounded-sm ${className}`} aria-hidden /> {label}
    </span>
  );
}

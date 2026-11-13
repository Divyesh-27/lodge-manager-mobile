import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { BookingDetailsSheet } from '@/components/BookingDetailsSheet';
import { Button, Empty, STATE_BG } from '@/components/ui';
import type { MobileBooking, MobileHistoryRecord } from '@/data/mappers';
import { useData } from '@/data/store';
import { monthTitle, weekdayShort } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { addMonths, roomStatusForDay } from '@/utils/roomDayStatus';

const CELL_W = 44;
const ROOM_W = 72;

function monthDays(monthStart: string): string[] {
  const y = Number(monthStart.slice(0, 4));
  const m = Number(monthStart.slice(5, 7));
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${monthStart.slice(0, 7)}-${String(i + 1).padStart(2, '0')}`);
}

export function CalendarScreen() {
  const today = useToday();
  const rooms = useData((s) => s.rooms);
  const bookings = useData((s) => s.bookings);
  const history = useData((s) => s.history);
  const roomStatus = useData((s) => s.roomStatus);
  const [month, setMonth] = useState(() => `${today.slice(0, 7)}-01`);
  const [details, setDetails] = useState<{ booking: MobileBooking | MobileHistoryRecord; fromHistory: boolean } | null>(null);

  const days = useMemo(() => monthDays(month), [month]);

  // One status per (room, day). Bars are drawn cell by cell; a cell knows its
  // position in the stay through dayIndex/nights, so the bar spans every night.
  const grid = useMemo(
    () => rooms.map((room) => days.map((d) => roomStatusForDay(room, d, bookings, history, roomStatus))),
    [rooms, days, bookings, history, roomStatus],
  );

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Calendar">
        <div className="flex items-center justify-between px-2 pb-2">
          <Button variant="ghost" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))} className="w-14">
            <ChevronLeft size={26} />
          </Button>
          <div className="text-lg font-bold">{monthTitle(month)}</div>
          <Button variant="ghost" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))} className="w-14">
            <ChevronRight size={26} />
          </Button>
        </div>
      </ScreenHeader>

      {rooms.length === 0 ? (
        <div className="p-4">
          <Empty>No rooms yet. Rooms arrive from the desktop on the first sync.</Empty>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="border-separate border-spacing-0" style={{ width: ROOM_W + days.length * CELL_W }}>
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 border-b border-r bg-card p-0 text-left" style={{ width: ROOM_W, minWidth: ROOM_W }}>
                  <div className="px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">Room</div>
                </th>
                {days.map((d) => {
                  const isToday = d === today;
                  return (
                    <th key={d} className={`sticky top-0 z-10 border-b bg-card p-0 ${isToday ? 'text-accent' : ''}`} style={{ width: CELL_W, minWidth: CELL_W }}>
                      <div className="py-1 text-center">
                        <div className="text-[10px] font-medium text-muted-foreground">{weekdayShort(d)}</div>
                        <div className={`text-sm font-bold ${isToday ? 'rounded-full bg-accent/15' : ''}`}>{Number(d.slice(8, 10))}</div>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rooms.map((room, ri) => (
                <tr key={room.roomNo}>
                  <th className="sticky left-0 z-10 border-b border-r bg-card p-0 text-left" style={{ width: ROOM_W }}>
                    <div className="px-3 py-3 text-base font-bold">{room.roomNo}</div>
                  </th>
                  {days.map((d, di) => {
                    const st = grid[ri][di];
                    const key = st.state === 'free' && st.cleaning ? 'cleaning' : st.state;
                    const booked = !!st.booking;
                    const first = booked && (st.dayIndex === 1 || di === 0);
                    const last = booked && (st.dayIndex === st.nights || di === days.length - 1);
                    const isToday = d === today;
                    return (
                      <td key={d} className={`border-b p-0 ${isToday ? 'bg-accent/5' : ''}`} style={{ width: CELL_W, height: 48 }}>
                        {booked ? (
                          <button
                            type="button"
                            onClick={() => setDetails({ booking: st.booking as MobileBooking, fromHistory: !!st.fromHistory })}
                            aria-label={`${st.booking!.guestName}, room ${room.roomNo}, ${d}`}
                            className={`block h-10 w-full text-white ${STATE_BG[st.fromHistory ? 'occupied' : key]} ${first ? 'ml-1 rounded-l-md' : ''} ${
                              last ? 'mr-1 rounded-r-md' : ''
                            }`}
                            style={{ width: CELL_W - (first ? 4 : 0) - (last ? 4 : 0) }}
                          >
                            {first && <span className="block truncate px-1 text-left text-[11px] font-semibold">{st.booking!.guestName}</span>}
                          </button>
                        ) : key !== 'free' ? (
                          <div className={`mx-1 h-10 rounded-md opacity-40 ${STATE_BG[key]}`} aria-label={key} />
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <BookingDetailsSheet booking={details?.booking ?? null} fromHistory={details?.fromHistory} onClose={() => setDetails(null)} />
    </div>
  );
}

import { addDays, type RoomDayStatus } from '@/utils/roomDayStatus';

/**
 * Layout for the calendar timeline. Pure: the day-by-day status comes from
 * the desktop's roomStatusForDay (src/shared), this only groups consecutive
 * days of one stay into a single bar so the guest's name has room to show.
 */

/** Days shown: 30 only (the 7-day view was dropped, 14 Dec 2026). */
export const SPAN = 30;

/** `span` consecutive local days starting at `start` (YYYY-MM-DD). */
export function windowDays(start: string, span: number): string[] {
  return Array.from({ length: span }, (_, i) => addDays(start, i));
}

export type Segment =
  /** One stay, drawn as a bar across `span` cells. */
  | {
      kind: 'booking';
      start: number;
      span: number;
      status: RoomDayStatus;
      /** The stay began before the visible window. */
      continuesBefore: boolean;
      /** The stay runs past the visible window. */
      continuesAfter: boolean;
    }
  /** Maintenance: not bookable, drawn as a muted block. */
  | { kind: 'blocked'; start: number; span: number }
  /** A free day: tappable to start a booking. `cleaning` tints it. */
  | { kind: 'free'; start: number; date: string; cleaning: boolean };

const bookingKey = (st: RoomDayStatus) => (st.booking ? `${st.fromHistory ? 'h' : 'b'}:${st.booking.id}` : null);

/** Groups one room's statuses (one per day in `days`) into drawable segments. */
export function rowSegments(days: string[], statuses: RoomDayStatus[]): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  while (i < days.length) {
    const st = statuses[i];
    const key = bookingKey(st);
    if (key) {
      let j = i + 1;
      // A new stay of the same booking id can't follow itself, but a stay can
      // be split by its own dayIndex restarting (should not happen); stop on either.
      while (j < days.length && bookingKey(statuses[j]) === key && (statuses[j].dayIndex ?? 0) > (statuses[j - 1].dayIndex ?? 0)) j++;
      const last = statuses[j - 1];
      out.push({
        kind: 'booking',
        start: i,
        span: j - i,
        status: st,
        continuesBefore: (st.dayIndex ?? 1) > 1,
        continuesAfter: (last.dayIndex ?? 1) < (last.nights ?? 1),
      });
      i = j;
    } else if (st.state === 'maintenance') {
      let j = i + 1;
      while (j < days.length && !bookingKey(statuses[j]) && statuses[j].state === 'maintenance') j++;
      out.push({ kind: 'blocked', start: i, span: j - i });
      i = j;
    } else {
      out.push({ kind: 'free', start: i, date: days[i], cleaning: !!st.cleaning });
      i++;
    }
  }
  return out;
}

/** "02 – 08 Dec 2026", "28 Dec 2026 – 03 Jan 2027": the visible range, short. */
export function rangeLabel(days: string[], monthShort: (m: number) => string): string {
  if (days.length === 0) return '';
  const a = days[0];
  const b = days[days.length - 1];
  const [ay, am, ad] = a.split('-');
  const [by, bm, bd] = b.split('-');
  if (ay === by && am === bm) return `${ad} – ${bd} ${monthShort(Number(bm))} ${by}`;
  if (ay === by) return `${ad} ${monthShort(Number(am))} – ${bd} ${monthShort(Number(bm))} ${by}`;
  return `${ad} ${monthShort(Number(am))} ${ay} – ${bd} ${monthShort(Number(bm))} ${by}`;
}

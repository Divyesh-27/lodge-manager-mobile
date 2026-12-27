/**
 * Room Marker (27 Dec 2026): a marking board. A room is marked Reserved or
 * Occupied by hand for some days, or left empty. It is separate from bookings
 * on purpose: no booking, availability or billing rule reads these marks, and
 * the marker does not read bookings. Shared by the desktop and the phone.
 */
import { addDays, daysBetween, formatDayLabel } from '@/utils/roomDayStatus';

export type MarkKind = 'Reserved' | 'Occupied';

export interface RoomMark {
  id: string;
  room_no: string;
  /** First day, YYYY-MM-DD */
  start_date: string;
  days: number;
  mark: MarkKind;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  version?: number;
  source?: string | null;
  device?: string | null;
}

/** Which room cards to show; set in Admin, the same on every device. */
export type RoomCardView = 'normal' | 'marker' | 'both';
export const ROOM_CARD_VIEWS: { id: RoomCardView; label: string; hint: string }[] = [
  { id: 'normal', label: 'Normal cards', hint: 'The room cards that show real bookings' },
  { id: 'marker', label: 'Room Marker', hint: 'Only the marking board' },
  { id: 'both', label: 'Both', hint: 'A switch at the top of Room Cards' },
];
export const roomCardViewOf = (v: unknown): RoomCardView => (v === 'normal' || v === 'marker' ? v : 'both');

export const MAX_MARK_DAYS = 90;
/** Older marks are no longer loaded (they stay in the cloud). */
export const MARK_KEEP_DAYS = 120;

export const markFromRow = (r: any): RoomMark => ({
  ...r,
  start_date: String(r.start_date ?? '').slice(0, 10),
  days: Math.max(1, Math.floor(Number(r.days) || 1)),
  mark: r.mark === 'Occupied' ? 'Occupied' : 'Reserved',
});

const covers = (m: RoomMark, day: string) => day >= m.start_date && day < addDays(m.start_date, m.days);

/** The mark on a room for one day (the newest, if two devices marked it at once). */
export function markOn(marks: RoomMark[], roomNo: string, day: string): RoomMark | undefined {
  return marks
    .filter((m) => !m.deleted_at && m.room_no === roomNo && covers(m, day))
    .sort((a, b) => (Date.parse(b.updated_at || '') || 0) - (Date.parse(a.updated_at || '') || 0))[0];
}

/** "Day 2 of 3" */
export const markDayLabel = (m: RoomMark, day: string) => `Day ${daysBetween(m.start_date, day) + 1} of ${m.days}`;

/** Why these days cannot be marked, or null. `ownId`: the mark being changed. */
export function checkMark(marks: RoomMark[], roomNo: string, start: string, days: number, ownId?: string): string | null {
  if (!Number.isInteger(days) || days < 1 || days > MAX_MARK_DAYS) return `Days must be 1 to ${MAX_MARK_DAYS}.`;
  const end = addDays(start, days);
  const hit = marks
    .filter((m) => !m.deleted_at && m.id !== ownId && m.room_no === roomNo && m.start_date < end && addDays(m.start_date, m.days) > start)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
  return hit ? `Room ${roomNo} is already marked ${hit.mark} from ${formatDayLabel(hit.start_date)}. Choose fewer days or make that one empty first.` : null;
}

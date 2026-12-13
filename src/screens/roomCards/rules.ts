import type { RoomDayStatus } from '@/utils/roomDayStatus';

/**
 * Room Cards behaviour shared with the desktop (PRD screen 3). These are UI
 * gates only; the real availability check is getAvailableRoomsForPeriod /
 * findFirstConflictDate from src/shared, run on save.
 */

export interface ActionState {
  enabled: boolean;
  /** Short reason shown when disabled. */
  reason?: string;
}

export interface FreeCardActions {
  reserve: ActionState;
  checkIn: ActionState;
}

const no = (reason: string): ActionState => ({ enabled: false, reason });
const yes: ActionState = { enabled: true };

/**
 * Options in the free-card sheet. Check-in is only for today. A room being
 * cleaned can't take a same-day stay (desktop rule in
 * getAvailableRoomsForPeriod), but can be reserved for a later date.
 */
export function freeCardActions(dateStr: string, today: string, st: RoomDayStatus, heldByOther = false): FreeCardActions {
  if (dateStr < today) return { reserve: no('Past date'), checkIn: no('Past date') };
  // Guest still in after their checkout day: reserve yes, check in no (14 Dec 2026).
  if (st.dueOut) {
    if (heldByOther) return { reserve: no('Another device is booking this room'), checkIn: no('Another device is booking this room') };
    const who = st.booking?.guestName || 'The last guest';
    return { reserve: yes, checkIn: no(`${who} hasn't checked out yet`) };
  }
  if (st.state !== 'free') return { reserve: no('Room is not free'), checkIn: no('Room is not free') };
  // Another device has the booking form open on this room.
  if (heldByOther) {
    const why = 'Another device is booking this room';
    return { reserve: no(why), checkIn: no(why) };
  }
  const isToday = dateStr === today;
  if (st.cleaning && isToday) return { reserve: no('Room is being cleaned'), checkIn: no('Room is being cleaned') };
  return {
    reserve: yes,
    checkIn: isToday ? yes : no('Check-in is only for today'),
  };
}

/**
 * Selection mode: only free rooms (not cleaning, not held by another device)
 * on today or a future date.
 */
export function canSelect(dateStr: string, today: string, st: RoomDayStatus, heldByOther = false): boolean {
  return dateStr >= today && st.state === 'free' && !st.cleaning && !heldByOther;
}

/** The check-in button in the selection bar follows the same future-date rule. */
export function selectionCheckIn(dateStr: string, today: string): ActionState {
  return dateStr === today ? yes : no('Check-in is only for today');
}

// ---------- swipe ----------

/** A swipe must start this far from either screen edge (Android back gesture zone). */
export const SWIPE_EDGE_DP = 24;
export const SWIPE_MIN_DX = 60;

export type Swipe = 'next' | 'prev' | null;

/**
 * Left swipe = next day, right swipe = previous day. Ignored when it starts
 * in the edge zone, is too short, or is mostly vertical.
 */
export function swipeDecision(start: { x: number; y: number }, end: { x: number; y: number }, width: number): Swipe {
  if (start.x < SWIPE_EDGE_DP || start.x > width - SWIPE_EDGE_DP) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < SWIPE_MIN_DX) return null;
  if (Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? 'next' : 'prev';
}

// ---------- selection ----------

export function toggleSelection(selected: ReadonlySet<string>, roomNo: string): Set<string> {
  const next = new Set(selected);
  if (next.has(roomNo)) next.delete(roomNo);
  else next.add(roomNo);
  return next;
}

/** "1 room selected" / "3 rooms selected" */
export function selectionLabel(n: number): string {
  return `${n} room${n === 1 ? '' : 's'} selected`;
}

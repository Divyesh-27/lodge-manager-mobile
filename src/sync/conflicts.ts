import type { Booking } from '@/types';
import { findFirstConflictDate, formatDayLabel, stayOverlapMessage } from '@/utils/roomDayStatus';
import type { BookingRow } from '@/data/cloudRows';
import { bookingFromRow } from '@/data/mappers';

/**
 * Pre-send checks. A queued write is never sent blind: it is re-checked
 * against freshly pulled cloud data AND against the other outbox items that
 * were accepted earlier in the same run (PRD: SYNC AND OFFLINE > Conflicts).
 * The desktop always wins; nothing is merged or duplicated silently.
 */

export type ConflictKind = 'room_taken' | 'changed_on_desktop' | 'not_in_cloud' | 'rejected';

export interface Conflict {
  kind: ConflictKind;
  message: string;
  roomNo?: string;
  day?: string;
  /** Guest who already has the room, when we can tell. */
  otherGuest?: string;
}

export interface QueuedBooking {
  row: BookingRow;
  /** `version` of the row when the change was queued. */
  baseVersion: number;
  op: 'insert' | 'update' | 'delete';
}

/** Rows that block a room on a day: active bookings and reservations, not checked-out stays. */
export function blockingRows(rows: BookingRow[], exceptId: string): BookingRow[] {
  // Only live stays hold a room: not checked-out, cancelled or deleted bills.
  return rows.filter((r) => r.id !== exceptId && (r.status == null || r.status === 'RESERVED' || r.status === 'CHECKED_IN') && !r.cancelled_at);
}

/** The first night of this stay on which one of its rooms is already taken. */
export function findOverlap(row: BookingRow, others: BookingRow[]): Conflict | null {
  const mine = bookingFromRow(row);
  const pool: Booking[] = others.map(bookingFromRow);
  for (const roomNo of mine.roomNos) {
    const day = findFirstConflictDate(roomNo, mine.checkIn, mine.days, pool);
    if (!day) continue;
    const blocker = pool.find((b) => b.roomNos.includes(roomNo) && findFirstConflictDate(roomNo, mine.checkIn, mine.days, [b]) === day);
    return {
      kind: 'room_taken',
      roomNo,
      day,
      otherGuest: blocker?.guestName,
      message: stayOverlapMessage(roomNo, day),
    };
  }
  return null;
}

export type CheckResult = { action: 'send' } | { action: 'conflict'; conflict: Conflict } | { action: 'already_applied' };

/**
 * What to do with one queued booking write.
 * `fresh` is the cloud's current rows by id; `accepted` are rows sent earlier
 * in this run, which count as taken for the items behind them.
 */
export function checkBooking(item: QueuedBooking, fresh: Map<string, BookingRow>, accepted: BookingRow[], deviceId: string): CheckResult {
  const { row, op, baseVersion } = item;
  const cloudRow = fresh.get(row.id);

  // A user's cancel is the only delete that syncs; it needs no overlap check.
  if (op === 'delete') return { action: 'send' };

  if (op === 'insert' && cloudRow) {
    // Our own write came back (a resend after an unconfirmed send): the server
    // already has it, so this is done, not a conflict.
    if (cloudRow.device === deviceId || cloudRow.source === 'mobile') return { action: 'already_applied' };
    return { action: 'conflict', conflict: { kind: 'room_taken', message: `Booking id ${row.id} already exists in the cloud from another device.` } };
  }

  if (op === 'update') {
    if (!cloudRow) {
      return {
        action: 'conflict',
        conflict: { kind: 'not_in_cloud', message: 'This booking is no longer in the cloud, so the change was not sent. Check the desktop.' },
      };
    }
    // Desktop wins: anything that touched the row after we queued our change.
    if ((cloudRow.version ?? 1) > baseVersion) {
      return {
        action: 'conflict',
        conflict: { kind: 'changed_on_desktop', message: 'The desktop changed this booking after your edit. The desktop version was kept.' },
      };
    }
  }

  const overlap = findOverlap(row, [...blockingRows([...fresh.values()], row.id), ...blockingRows(accepted, row.id)]);
  return overlap ? { action: 'conflict', conflict: overlap } : { action: 'send' };
}

/** One line for the Needs attention list. */
export function conflictSummary(c: Conflict): string {
  if (c.kind === 'room_taken' && c.roomNo && c.day) {
    return `Room ${c.roomNo} was already booked on ${formatDayLabel(c.day)}${c.otherGuest ? ` by ${c.otherGuest}` : ''}.`;
  }
  return c.message;
}

import type { SqlDb } from '@/db/types';
import { listDue, markFailed, markNeedsAttention, markSending, markSent, ROOM_STATUS_ENTITY, unresolvedEntityIds, type OutboxItem } from '@/db/outbox';
import type { BookingRow, CloudTable } from '@/data/cloudRows';
import { replaceTable } from '@/data/cache';
import { BOOKING_ENTITY } from '@/data/writes';
import { checkBooking, type Conflict, type QueuedBooking } from './conflicts';
import type { WriteOutcome } from './cloud';

/**
 * Drains the outbox. The order is the point:
 *   1. refresh from the cloud first,
 *   2. re-check every queued write against that fresh data and against the
 *      items already accepted in this run,
 *   3. only then send.
 * So two phones (or a phone and the desktop) cannot both take the same room:
 * whoever sends second sees the first booking and goes to Needs attention.
 *
 * Staff rows (attendance, advances, borrows) carry no overlap rule, so they
 * only face the desktop-wins version check.
 */

export interface RowWithId {
  id: string;
  version?: number | null;
}

export interface SenderDeps {
  fetchBookings(): Promise<{ ok: true; rows: BookingRow[] } | { ok: false; missing: boolean; error?: string }>;
  upsertBooking(row: BookingRow): Promise<WriteOutcome>;
  deleteBooking(id: string): Promise<WriteOutcome>;
  /** Generic single-table helpers, used by the staff entities. */
  fetchRowsByIds(table: CloudTable, ids: string[]): Promise<{ ok: true; rows: RowWithId[] } | { ok: false; missing: boolean; error?: string }>;
  upsertRow(table: CloudTable, row: RowWithId): Promise<WriteOutcome>;
  /** "Mark clean": deletes the room's room_statuses row while it still says cleaning. */
  clearRoomStatus(roomNo: string): Promise<WriteOutcome>;
  now(): number;
}

export interface SendReport {
  sent: number;
  conflicts: number;
  failed: number;
  /** Set when the refresh itself failed, so nothing was sent. */
  skipped?: string;
}

interface QueuedRow {
  table: CloudTable;
  row: RowWithId;
  baseVersion: number;
}

const payloadOf = (item: OutboxItem): QueuedBooking => {
  const p = item.payload as { row: BookingRow; baseVersion?: number };
  return { row: p.row, baseVersion: p.baseVersion ?? p.row.version ?? 1, op: item.op };
};

const rowPayloadOf = (item: OutboxItem): QueuedRow => {
  const p = item.payload as { table: CloudTable; row: RowWithId; baseVersion?: number };
  return { table: p.table, row: p.row, baseVersion: p.baseVersion ?? p.row.version ?? 1 };
};

/** Turns a failed write into a retry, or into something for the user to resolve. */
async function recordOutcome(db: SqlDb, item: OutboxItem, outcome: Extract<WriteOutcome, { ok: false }>, report: SendReport) {
  if (outcome.retry) {
    await markFailed(db, item.id, outcome.error);
    report.failed++;
    return;
  }
  const duplicate = /23505|duplicate key/i.test(outcome.error);
  const conflict: Conflict = duplicate
    ? { kind: 'changed_on_desktop', message: 'The desktop already has an entry for that day. Its version was kept.' }
    : { kind: 'rejected', message: `The server refused this change: ${outcome.error}` };
  await markNeedsAttention(db, item.id, conflict);
  report.conflicts++;
}

export async function sendOutbox(db: SqlDb, deviceId: string, deps: SenderDeps): Promise<SendReport> {
  const report: SendReport = { sent: 0, conflicts: 0, failed: 0 };
  const due = await listDue(db, deps.now());
  if (due.length === 0) return report;

  const bookingItems = due.filter((i) => i.entity === BOOKING_ENTITY);
  const otherItems = due.filter((i) => i.entity !== BOOKING_ENTITY);

  if (bookingItems.length > 0) {
    // 1. Refresh first. Without fresh data a conflict check is worthless, so
    //    nothing is sent if the refresh fails.
    const fetched = await deps.fetchBookings();
    if (!fetched.ok) {
      report.skipped = fetched.error ?? 'Could not refresh before sending';
    } else {
      // The cache keeps the local version of anything still queued; the
      // conflict check below uses the freshly fetched rows, not the cache.
      await replaceTable(db, 'bookings', fetched.rows, deps.now(), await unresolvedEntityIds(db, BOOKING_ENTITY));
      const fresh = new Map(fetched.rows.map((r) => [r.id, r]));

      // 2 and 3. Items in queue order; each accepted row counts for the next.
      const accepted: BookingRow[] = [];
      for (const item of bookingItems) {
        const queued = payloadOf(item);
        await markSending(db, item.id);

        const check = checkBooking(queued, fresh, accepted, deviceId);
        if (check.action === 'conflict') {
          await markNeedsAttention(db, item.id, check.conflict satisfies Conflict);
          report.conflicts++;
          continue;
        }
        if (check.action === 'already_applied') {
          await markSent(db, item.id);
          report.sent++;
          continue;
        }

        const outcome = queued.op === 'delete' ? await deps.deleteBooking(queued.row.id) : await deps.upsertBooking(queued.row);
        if (outcome.ok) {
          await markSent(db, item.id);
          report.sent++;
          if (queued.op === 'delete') fresh.delete(queued.row.id);
          else {
            accepted.push(queued.row);
            fresh.set(queued.row.id, queued.row);
          }
        } else {
          await recordOutcome(db, item, outcome, report);
        }
      }
    }
  }

  // Staff rows and room statuses, one table at a time. The desktop still wins: a row it touched
  // after the change was queued is never overwritten.
  for (const item of otherItems) {
    const queued = rowPayloadOf(item);
    if (!queued.table) {
      await markNeedsAttention(db, item.id, { kind: 'rejected', message: 'This queued change is from an older version of the app and cannot be sent.' } satisfies Conflict);
      report.conflicts++;
      continue;
    }
    await markSending(db, item.id);

    // Mark clean: a conditional delete, so there is nothing to compare first.
    if (item.entity === ROOM_STATUS_ENTITY && item.op === 'delete') {
      const outcome = await deps.clearRoomStatus(item.entityId);
      if (outcome.ok) {
        await markSent(db, item.id);
        report.sent++;
      } else {
        await recordOutcome(db, item, outcome, report);
      }
      continue;
    }

    const fetched = await deps.fetchRowsByIds(queued.table, [queued.row.id]);
    if (!fetched.ok) {
      if (fetched.missing) {
        await markNeedsAttention(db, item.id, {
          kind: 'rejected',
          message: `The cloud has no ${queued.table} table yet, so this cannot be sent. See docs/BACKEND_CONTRACT.md section 4.`,
        } satisfies Conflict);
        report.conflicts++;
      } else {
        await markFailed(db, item.id, fetched.error ?? 'Could not refresh before sending');
        report.failed++;
      }
      continue;
    }

    const cloudRow = fetched.rows.find((r) => r.id === queued.row.id);
    if (cloudRow && (cloudRow.version ?? 1) > queued.baseVersion) {
      await markNeedsAttention(db, item.id, {
        kind: 'changed_on_desktop',
        message: 'The desktop changed this entry after you did. The desktop version was kept.',
      } satisfies Conflict);
      report.conflicts++;
      continue;
    }

    const outcome = await deps.upsertRow(queued.table, queued.row);
    if (outcome.ok) {
      await markSent(db, item.id);
      report.sent++;
    } else {
      await recordOutcome(db, item, outcome, report);
    }
  }

  return report;
}

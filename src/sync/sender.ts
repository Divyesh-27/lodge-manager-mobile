import type { SqlDb } from '@/db/types';
import { listDue, markFailed, markNeedsAttention, markSending, markSent, unresolvedEntityIds, type OutboxItem } from '@/db/outbox';
import type { BookingRow } from '@/data/cloudRows';
import { mergeBookings } from '@/data/cache';
import { BOOKING_ENTITY } from '@/data/writes';
import { checkBooking, type Conflict, type QueuedBooking } from './conflicts';
import type { WriteOutcome } from './cloud';

/**
 * Drains the outbox. The order is the point:
 *   1. refresh from the cloud first,
 *   2. re-check every queued item against that fresh data and against the
 *      items already accepted in this run,
 *   3. only then send.
 * So two phones (or a phone and the desktop) cannot both take the same room:
 * whoever sends second sees the first booking and goes to Needs attention.
 */

export interface SenderDeps {
  fetchBookings(): Promise<{ ok: true; rows: BookingRow[] } | { ok: false; missing: boolean; error?: string }>;
  upsertBooking(row: BookingRow): Promise<WriteOutcome>;
  deleteBooking(id: string): Promise<WriteOutcome>;
  now(): number;
}

export interface SendReport {
  sent: number;
  conflicts: number;
  failed: number;
  /** Set when the refresh itself failed, so nothing was sent. */
  skipped?: string;
}

const payloadOf = (item: OutboxItem): QueuedBooking => {
  const p = item.payload as { row: BookingRow; baseVersion?: number };
  return { row: p.row, baseVersion: p.baseVersion ?? p.row.version ?? 1, op: item.op };
};

export async function sendOutbox(db: SqlDb, deviceId: string, deps: SenderDeps): Promise<SendReport> {
  const report: SendReport = { sent: 0, conflicts: 0, failed: 0 };
  const due = await listDue(db, deps.now());
  const bookingItems = due.filter((i) => i.entity === BOOKING_ENTITY);
  if (bookingItems.length === 0) return report;

  // 1. Refresh first. Without fresh data a conflict check is worthless, so
  //    nothing is sent if the refresh fails.
  const fetched = await deps.fetchBookings();
  if (!fetched.ok) {
    report.skipped = fetched.error ?? 'Could not refresh before sending';
    return report;
  }
  // The cache keeps the local version of anything still queued; the conflict
  // check below uses the freshly fetched rows, not the cache.
  await mergeBookings(db, fetched.rows, deps.now(), await unresolvedEntityIds(db, BOOKING_ENTITY));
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
    } else if (outcome.retry) {
      await markFailed(db, item.id, outcome.error);
      report.failed++;
    } else {
      await markNeedsAttention(db, item.id, { kind: 'rejected', message: `The server refused this change: ${outcome.error}` } satisfies Conflict);
      report.conflicts++;
    }
  }
  return report;
}

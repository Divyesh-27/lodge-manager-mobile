import type { SqlDb } from '@/db/types';
import type { BookingRow, CloudTable } from './cloudRows';

/**
 * Local copy of cloud rows, one JSON row per (table, id). This is the
 * offline cache the screens read from; the outbox (src/db/outbox.ts) holds
 * the phone's own pending writes.
 */

interface CacheRow {
  tbl: string;
  id: string;
  row: string;
  missing_since: number | null;
}

export async function loadTable<T>(db: SqlDb, tbl: CloudTable): Promise<T[]> {
  const rows = await db.query<Pick<CacheRow, 'row'>>('SELECT row FROM cloud_cache WHERE tbl = ? ORDER BY id', [tbl]);
  return rows.map((r) => JSON.parse(r.row) as T);
}

export async function upsertRows(db: SqlDb, tbl: CloudTable, rows: { id: string; updated_at?: string | null }[], now: number): Promise<void> {
  for (const row of rows) {
    await db.run(
      `INSERT INTO cloud_cache (tbl, id, row, updated_at, pulled_at, missing_since) VALUES (?, ?, ?, ?, ?, NULL)
       ON CONFLICT(tbl, id) DO UPDATE SET row = excluded.row, updated_at = excluded.updated_at, pulled_at = excluded.pulled_at, missing_since = NULL`,
      [tbl, row.id, JSON.stringify(row), row.updated_at ?? null, now],
    );
  }
}

/** Snapshot tables: the pull is the whole truth, so rows not in it are removed. */
export async function replaceTable(db: SqlDb, tbl: CloudTable, rows: { id: string; updated_at?: string | null }[], now: number): Promise<void> {
  await db.transaction(async () => {
    await db.run('DELETE FROM cloud_cache WHERE tbl = ?', [tbl]);
    await upsertRows(db, tbl, rows, now);
  });
}

/**
 * Bookings: upsert what came back and remember when a locally known row was
 * first missing from a pull. Nothing is removed: a missing row means
 * "unknown". Phase 2 surfaces long-missing active bookings in Needs attention.
 *
 * `keepLocal` are ids with an unresolved local change (see
 * outbox.unresolvedEntityIds). They are neither overwritten by the cloud
 * version nor marked missing, so a cancel is not resurrected and an unsent
 * edit does not disappear from the screen before it is sent.
 */
export async function mergeBookings(db: SqlDb, rows: BookingRow[], now: number, keepLocal: ReadonlySet<string> = new Set()): Promise<void> {
  await db.transaction(async () => {
    await upsertRows(
      db,
      'bookings',
      rows.filter((r) => !keepLocal.has(r.id)),
      now,
    );
    // Everything the cloud returned counts as present, including the rows we
    // skipped, plus the rows holding a local change the cloud has not seen yet.
    const present = [...new Set([...rows.map((r) => r.id), ...keepLocal])];
    if (present.length === 0) {
      await db.run(`UPDATE cloud_cache SET missing_since = COALESCE(missing_since, ?) WHERE tbl = 'bookings'`, [now]);
      return;
    }
    const marks = present.map(() => '?').join(',');
    await db.run(
      `UPDATE cloud_cache SET missing_since = COALESCE(missing_since, ?) WHERE tbl = 'bookings' AND id NOT IN (${marks})`,
      [now, ...present],
    );
  });
}

export async function removeRow(db: SqlDb, tbl: CloudTable, id: string): Promise<void> {
  await db.run('DELETE FROM cloud_cache WHERE tbl = ? AND id = ?', [tbl, id]);
}

/** Phone retention: drop checked-out stays older than `cutoffIso` (30 days). Active bookings are never pruned. */
export async function pruneHistory(db: SqlDb, cutoffIso: string): Promise<number> {
  const rows = await loadTable<BookingRow>(db, 'bookings');
  const stale = rows.filter((r) => r.status === 'COMPLETED' && r.checkout_date && r.checkout_date < cutoffIso).map((r) => r.id);
  for (const id of stale) await removeRow(db, 'bookings', id);
  return stale.length;
}

/** Ids of bookings that have been missing from pulls since before `before` (epoch ms). */
export async function longMissingBookingIds(db: SqlDb, before: number): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `SELECT id FROM cloud_cache WHERE tbl = 'bookings' AND missing_since IS NOT NULL AND missing_since < ?`,
    [before],
  );
  return rows.map((r) => r.id);
}

export async function clearCache(db: SqlDb): Promise<void> {
  await db.run('DELETE FROM cloud_cache');
}

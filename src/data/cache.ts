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

/**
 * A pull is the whole truth: the local copy of `tbl` becomes exactly what the
 * cloud returned, so nothing the cloud no longer has (a booking cancelled on
 * the desktop while the phone was offline, a room status cleared, a removed
 * room) can linger on the phone.
 *
 * The one exception is `keepLocal`: ids with an unresolved local change
 * (outbox.unresolvedEntityIds). Their local state, present or deleted, stays
 * until the change is sent or discarded, so an unsent edit does not flicker
 * back and a cancel or "mark clean" is not undone by the refresh before it.
 *
 * Bookings use this too: the cloud query returns every active booking plus
 * 30 days of history, the same window the phone keeps.
 */
export async function replaceTable(
  db: SqlDb,
  tbl: CloudTable,
  rows: { id: string; updated_at?: string | null }[],
  now: number,
  keepLocal: ReadonlySet<string> = new Set(),
): Promise<void> {
  await db.transaction(async () => {
    if (keepLocal.size === 0) {
      await db.run('DELETE FROM cloud_cache WHERE tbl = ?', [tbl]);
    } else {
      const keep = [...keepLocal];
      await db.run(`DELETE FROM cloud_cache WHERE tbl = ? AND id NOT IN (${keep.map(() => '?').join(',')})`, [tbl, ...keep]);
    }
    await upsertRows(
      db,
      tbl,
      rows.filter((r) => !keepLocal.has(r.id)),
      now,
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

export async function clearCache(db: SqlDb): Promise<void> {
  await db.run('DELETE FROM cloud_cache');
}

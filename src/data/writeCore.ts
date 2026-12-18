import { getLocalDb } from '@/db';
import { enqueue, FORBIDDEN_KEY, type OutboxOp } from '@/db/outbox';
import type { SqlDb } from '@/db/types';
import { upsertRows } from './cache';
import type { CloudTable } from './cloudRows';

/**
 * The shared half of every local write: one transaction that stores the row
 * and queues it, then a republish. Used by writes.ts (bookings) and
 * staffWrites.ts (attendance, advances, borrows).
 */

export interface WriteContext {
  db: SqlDb;
  deviceId: string;
}

/** Where writes land. Swapped in tests so they never open the device database. */
let contextProvider: () => Promise<WriteContext> = async () => {
  const { db, deviceId } = await getLocalDb();
  return { db, deviceId };
};

export function setWriteContext(fn: () => Promise<WriteContext>) {
  contextProvider = fn;
}

export const writeContext = (): Promise<WriteContext> => contextProvider();

/**
 * Injected by the sync engine so this module stays free of sync code. It is
 * told which table changed so the engine can re-read just that one and the
 * screen updates at once, with or without a network.
 */
let publish: (table?: CloudTable) => void = () => undefined;
export function setPublisher(fn: (table?: CloudTable) => void) {
  publish = fn;
}

export interface CommitInput {
  table: CloudTable;
  /** Outbox entity name. Bookings use 'booking'; staff rows use the table name. */
  entity: string;
  row: { id: string; version?: number | null };
  op: OutboxOp;
  extra?: Record<string, unknown>;
}

/**
 * Strip keys the outbox privacy guard would reject. The cached cloud row may
 * carry desktop-only fields (digital_signature_url, etc.) that must never
 * reach the cloud from the phone. Stripping here — instead of throwing in
 * enqueue — means every write path is safe, including patch() which spreads
 * the full cached row.
 */
function stripForbidden<T extends Record<string, unknown>>(row: T): T {
  let dirty = false;
  for (const key of Object.keys(row)) {
    if (FORBIDDEN_KEY.test(key)) { dirty = true; break; }
  }
  if (!dirty) return row;
  const clean = {} as Record<string, unknown>;
  for (const [k, v] of Object.entries(row)) {
    if (!FORBIDDEN_KEY.test(k)) clean[k] = v;
  }
  return clean as T;
}

/**
 * Saves locally and queues in one transaction, so an app kill can never leave
 * a stored row without its outbox entry (or the other way round).
 */
export async function commitRow(c: WriteContext, input: CommitInput): Promise<void> {
  const { table, entity, row, op, extra } = input;
  const safeRow = stripForbidden(row as Record<string, unknown>) as typeof row;
  await c.db.transaction(async () => {
    if (op === 'delete') {
      await c.db.run('DELETE FROM cloud_cache WHERE tbl = ? AND id = ?', [table, row.id]);
    } else {
      await upsertRows(c.db, table, [row], Date.now());
    }
    await enqueue(c.db, {
      entity,
      entityId: row.id,
      op,
      // The row is the payload: an upsert of it is idempotent by id.
      payload: { table, row: safeRow, baseVersion: row.version ?? 1, ...extra },
    });
  });
  publish(table);
}

/** The cached cloud row, which carries the version last pulled. */
export async function cachedRow<T>(c: WriteContext, table: CloudTable, id: string): Promise<T | null> {
  const rows = await c.db.query<{ row: string }>('SELECT row FROM cloud_cache WHERE tbl = ? AND id = ?', [table, id]);
  return rows[0] ? (JSON.parse(rows[0].row) as T) : null;
}

/** Local "YYYY-MM-DDTHH:mm" of an instant, the format the desktop stores check-ins in. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Re-reads a table from the local cache into the screens (after rows were removed directly). */
export function republish(table?: CloudTable) {
  publish(table);
}

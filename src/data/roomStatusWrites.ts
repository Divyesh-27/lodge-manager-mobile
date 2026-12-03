import { ROOM_STATUS_ENTITY } from '@/db/outbox';
import type { RoomStatusRow } from './cloudRows';
import { cachedRow, commitRow, writeContext, type WriteContext } from './writeCore';

/**
 * Room status changes the phone makes, the same two the desktop makes on
 * room_statuses (id = room number, see the desktop's syncActions.ts):
 *   - checkout sets each room to 'cleaning' (BillingModal.printFinalBill),
 *   - "mark clean" deletes the row (useStore.markCleaned).
 * Each one is saved locally and queued in one transaction, like every write.
 */

/** Local room_statuses rows. The desktop keys them by room number; fall back to room_no for safety. */
async function statusRowFor(c: WriteContext, roomNo: string): Promise<RoomStatusRow | null> {
  const byId = await cachedRow<RoomStatusRow>(c, 'room_statuses', roomNo);
  if (byId) return byId;
  const rows = await c.db.query<{ row: string }>(`SELECT row FROM cloud_cache WHERE tbl = 'room_statuses'`);
  return rows.map((r) => JSON.parse(r.row) as RoomStatusRow).find((r) => r.room_no === roomNo) ?? null;
}

/**
 * Marks rooms clean (available). Only rooms that are flagged 'cleaning' on
 * this phone are touched; a room under maintenance is left alone. Returns
 * the rooms that were marked.
 */
export async function markRoomsClean(roomNos: string[]): Promise<string[]> {
  const c = await writeContext();
  const done: string[] = [];
  for (const roomNo of roomNos) {
    const row = await statusRowFor(c, roomNo);
    if (!row || String(row.status ?? '').toLowerCase() !== 'cleaning') continue;
    await commitRow(c, { table: 'room_statuses', entity: ROOM_STATUS_ENTITY, row: { ...row, id: row.id }, op: 'delete' });
    done.push(roomNo);
  }
  return done;
}

/** After a checkout on the phone: the rooms need cleaning, exactly as after a desktop checkout. */
export async function setRoomsCleaning(roomNos: string[], now: Date = new Date()): Promise<void> {
  const c = await writeContext();
  for (const roomNo of roomNos) {
    const existing = await statusRowFor(c, roomNo);
    const row: RoomStatusRow = {
      ...(existing ?? {}),
      id: existing?.id ?? roomNo,
      room_no: roomNo,
      status: 'cleaning',
      updated_at: now.toISOString(),
      device: c.deviceId,
      source: 'mobile',
      // Never bumped (CLAUDE.md): the value last pulled, or none for a new row.
      version: existing?.version ?? null,
    } as RoomStatusRow;
    await commitRow(c, { table: 'room_statuses', entity: ROOM_STATUS_ENTITY, row, op: existing ? 'update' : 'insert' });
  }
}

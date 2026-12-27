import { checkMark, type MarkKind, type RoomMark } from '@/utils/roomMarks';
import { useData } from './store';
import { cachedRow, commitRow, writeContext } from './writeCore';

/** Room Marker writes (27 Dec 2026): saved on the phone first, then queued. Never touches bookings. */

async function put(row: RoomMark, now: Date) {
  if (!useData.getState().roomMarksSynced) throw new Error('Room Marker is not synced yet. Connect to the internet and wait for the first sync.');
  const c = await writeContext();
  const prev = await cachedRow<{ version?: number; created_at?: string }>(c, 'room_marks', row.id);
  const iso = now.toISOString();
  await commitRow(c, {
    table: 'room_marks',
    entity: 'room_marks',
    row: { ...row, created_at: prev?.created_at ?? iso, updated_at: iso, device: c.deviceId, source: 'mobile', version: prev?.version ?? 1 } as { id: string; version: number },
    op: prev ? 'update' : 'insert',
  });
}

export async function markRoom(m: { id?: string; room_no: string; start_date: string; days: number; mark: MarkKind }, now: Date = new Date()): Promise<void> {
  const wrong = checkMark(useData.getState().roomMarks, m.room_no, m.start_date, m.days, m.id);
  if (wrong) throw new Error(wrong);
  await put({ ...m, id: m.id ?? crypto.randomUUID() }, now);
}

export const emptyRoomMark = (m: RoomMark, now: Date = new Date()) => put({ ...m, deleted_at: now.toISOString() }, now);

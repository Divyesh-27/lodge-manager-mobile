import type { RoomHoldRow } from '@/data/cloudRows';

/**
 * Room holds. A hold is one device saying "I am filling in a booking for this
 * room". Expiry is enforced when reading, never only on a delete event
 * (PRD: SYNC AND OFFLINE > Holds), because a device that goes offline mid-form
 * never gets to release its hold.
 */

export const HOLD_MINUTES = 5;
/** Renewed well inside the expiry so a slow form never loses its hold. */
export const HOLD_RENEW_MS = 2 * 60_000;

export const holdExpiresAt = (now: Date = new Date()): string => new Date(now.getTime() + HOLD_MINUTES * 60_000).toISOString();

const isLive = (h: RoomHoldRow, nowMs: number): boolean => h.status === 'active' && new Date(h.expires_at).getTime() > nowMs;

/** Holds that are still in force right now. */
export function activeHolds(holds: RoomHoldRow[], now: number = Date.now()): RoomHoldRow[] {
  return holds.filter((h) => isLive(h, now));
}

/** True when another device is filling in a booking for this room. Our own holds never block us. */
export function isHeldByOther(holds: RoomHoldRow[], roomNo: string, deviceId: string, now: number = Date.now()): boolean {
  return holds.some((h) => h.room_no === roomNo && h.device_id !== deviceId && isLive(h, now));
}

/** Room numbers another device is holding, for the "booking in progress" marker. */
export function roomsHeldByOthers(holds: RoomHoldRow[], deviceId: string, now: number = Date.now()): Set<string> {
  const out = new Set<string>();
  for (const h of holds) if (h.device_id !== deviceId && isLive(h, now)) out.add(h.room_no);
  return out;
}

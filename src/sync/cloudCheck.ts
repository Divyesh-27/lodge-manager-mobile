import type { DerivedData } from '@/data/derive';
import type { OutboxItem } from '@/db/outbox';
import type { CountKey, CountResult } from './cloud';

/**
 * More > Cloud check: does the phone hold what the cloud holds? Five counts,
 * each taken the same way on both sides (active bookings, history over the
 * same 30 days, employees not deleted).
 */

export const CHECK_ITEMS: { key: CountKey; label: string }[] = [
  { key: 'rooms', label: 'Rooms' },
  { key: 'activeBookings', label: 'Active bookings' },
  { key: 'history', label: 'History (30 days)' },
  { key: 'employees', label: 'Employees' },
  { key: 'revenueDays', label: 'Revenue days' },
];

export type LocalCounts = Record<CountKey, number>;

export function localCounts(d: Pick<DerivedData, 'rooms' | 'bookings' | 'history' | 'employees' | 'revenueDays'>): LocalCounts {
  return {
    rooms: d.rooms.length,
    activeBookings: d.bookings.length,
    history: d.history.length,
    employees: d.employees.filter((e) => !e.deleted_at).length,
    revenueDays: d.revenueDays.length,
  };
}

export type CheckState = 'match' | 'pending' | 'differs' | 'missing' | 'error';

export interface CheckRow {
  key: CountKey;
  label: string;
  local: number;
  cloud: number | null;
  state: CheckState;
  note?: string;
}

/**
 * Bookings made or cancelled on the phone but not sent yet explain a
 * difference in active bookings; anything else is a real difference.
 */
export function compareCounts(local: LocalCounts, cloud: Record<CountKey, CountResult>, outbox: OutboxItem[] = []): CheckRow[] {
  const queued = outbox.filter((i) => i.entity === 'booking' && (i.status === 'pending' || i.status === 'sending'));
  const queuedNew = queued.filter((i) => i.op === 'insert').length;
  const queuedCancel = queued.filter((i) => i.op === 'delete').length;

  return CHECK_ITEMS.map(({ key, label }): CheckRow => {
    const res = cloud[key];
    const mine = local[key];
    if (!res.ok) {
      return res.missing
        ? { key, label, local: mine, cloud: null, state: 'missing', note: 'Not in the cloud yet (desktop work pending).' }
        : { key, label, local: mine, cloud: null, state: 'error', note: res.error };
    }
    if (res.count === mine) return { key, label, local: mine, cloud: res.count, state: 'match' };
    if (key === 'activeBookings' && (queuedNew || queuedCancel) && mine - res.count === queuedNew - queuedCancel) {
      return { key, label, local: mine, cloud: res.count, state: 'pending', note: `${queued.length} change${queued.length === 1 ? '' : 's'} waiting to send.` };
    }
    const diff = mine - res.count;
    return {
      key,
      label,
      local: mine,
      cloud: res.count,
      state: 'differs',
      note: diff > 0 ? `The phone has ${diff} more. Sync now, then check again.` : `The cloud has ${-diff} more. Sync now, then check again.`,
    };
  });
}

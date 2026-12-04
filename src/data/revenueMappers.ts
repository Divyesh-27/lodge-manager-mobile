import type { RevenueDailyRow } from './cloudRows';

export interface RevenueDay {
  /** Local 'YYYY-MM-DD'. */
  day: string;
  cash: number;
  online: number;
  /** Distinct bookings with money that day; null when the desktop sent only a count. */
  bookingIds: string[] | null;
  bookingCount: number;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Cloud row -> one day. Rows without a readable YYYY-MM-DD day are skipped.
 * The desktop writes the weekday name ("Tuesday") into `day` and the date into
 * `date`/`id`, so take the first field that is actually a date.
 */
export function revenueDayFromRow(r: RevenueDailyRow): RevenueDay | null {
  const day = [r.date, r.id, r.day]
    .map((v) => String(v ?? '').slice(0, 10))
    .find((v) => ISO_DAY.test(v));
  if (!day) return null;
  const ids = Array.isArray(r.booking_ids) ? r.booking_ids.map(String) : null;
  return {
    day,
    cash: num(r.cash),
    online: num(r.online),
    bookingIds: ids,
    bookingCount: ids ? new Set(ids).size : num(r.booking_count),
  };
}

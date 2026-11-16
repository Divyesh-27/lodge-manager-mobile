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

/** Cloud row -> one day. Rows without a readable YYYY-MM-DD day are skipped. */
export function revenueDayFromRow(r: RevenueDailyRow): RevenueDay | null {
  const day = String(r.day ?? r.date ?? r.id ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ids = Array.isArray(r.booking_ids) ? r.booking_ids.map(String) : null;
  return {
    day,
    cash: num(r.cash),
    online: num(r.online),
    bookingIds: ids,
    bookingCount: ids ? new Set(ids).size : num(r.booking_count),
  };
}

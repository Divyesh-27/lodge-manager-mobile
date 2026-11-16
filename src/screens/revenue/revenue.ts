import type { RevenueDay } from '@/data/revenueMappers';

/**
 * The phone's Revenue screen, matching the desktop's (Revenue.tsx):
 *   - views Daily (one day), Monthly ('YYYY-MM'), Yearly ('YYYY');
 *   - Total is Cash + Online;
 *   - "N booking(s) found" counts each booking once in the period, even when
 *     it paid an advance one day and settled at checkout on another;
 *   - the breakdown percentages are Math.round(part / total * 100).
 * The per-day figures themselves come from the desktop (revenue_daily), so
 * the same advances, checkout remainders and cash/online split are used.
 */

export type RevenueView = 'daily' | 'monthly' | 'yearly';

export interface RevenueTotals {
  total: number;
  cash: number;
  online: number;
  bookings: number;
  /** False when a day had only a count, so the period's booking number may count one booking twice. */
  bookingsExact: boolean;
  /** Days in the period that had money. */
  days: number;
}

/** Round to paise once, at the end, so summing days cannot leave float dust. */
const paise = (n: number) => Math.round(n * 100) / 100;

export function inPeriod(day: string, view: RevenueView, key: string): boolean {
  if (view === 'daily') return day === key;
  if (view === 'monthly') return day.slice(0, 7) === key;
  return day.slice(0, 4) === key;
}

export function revenueFor(days: RevenueDay[], view: RevenueView, key: string): RevenueTotals {
  let cash = 0;
  let online = 0;
  let exact = true;
  let countSum = 0;
  const ids = new Set<string>();
  let n = 0;
  for (const d of days) {
    if (!inPeriod(d.day, view, key)) continue;
    n++;
    cash += d.cash;
    online += d.online;
    if (d.bookingIds) d.bookingIds.forEach((id) => ids.add(id));
    else {
      exact = false;
      countSum += d.bookingCount;
    }
  }
  return {
    cash: paise(cash),
    online: paise(online),
    total: paise(cash + online),
    bookings: ids.size + countSum,
    bookingsExact: exact,
    days: n,
  };
}

/** The desktop's breakdown percentage. */
export const sharePercent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** The desktop offers the current year and the nine before it. */
export function yearOptions(currentYear: number): string[] {
  return Array.from({ length: 10 }, (_, i) => String(currentYear - i));
}

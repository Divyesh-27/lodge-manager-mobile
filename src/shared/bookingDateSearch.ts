/**
 * Finding bookings by date (27 Dec 2026). A booking is "on" a day when its
 * stay covers it: check-in day up to, not including, the checkout day.
 */
import { getCheckoutDayStr, normalizeToDayStr } from '@/utils/availabilityUtils';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function stayCoversDay(b: { checkIn: string; days?: number }, day: string): boolean {
  return day >= normalizeToDayStr(b.checkIn) && day < getCheckoutDayStr(b.checkIn, Number(b.days) || 1);
}

function ymd(y: number, m: number, d: number): string | null {
  const t = new Date(y, m - 1, d);
  if (t.getFullYear() !== y || t.getMonth() !== m - 1 || t.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * The days a typed text can mean: "29-12-2026", "29/12/26", "29-12", "29 dec",
 * "dec 29". Without a year: last, this and next year. Empty when not a date.
 */
export function daysFromQuery(query: string, today: string): string[] {
  const q = query.trim().toLowerCase().replace(/[/.,\s]+/g, '-');
  let d = 0;
  let m = 0;
  let y: string | undefined;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(q);
  const num = /^(\d{1,2})-(\d{1,2})(?:-(\d{4}|\d{2}))?$/.exec(q);
  const name = /^(\d{1,2})(?:st|nd|rd|th)?-?([a-z]{3,9})(?:-(\d{4}|\d{2}))?$/.exec(q);
  const rev = /^([a-z]{3,9})-(\d{1,2})(?:-(\d{4}|\d{2}))?$/.exec(q);
  const monthNo = (s: string) => {
    const full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    return full.some((f) => f.startsWith(s)) ? MONTHS.indexOf(s.slice(0, 3)) + 1 : 0;
  };
  if (iso) [y, m, d] = [iso[1], Number(iso[2]), Number(iso[3])];
  else if (num) [d, m, y] = [Number(num[1]), Number(num[2]), num[3]];
  else if (name) [d, m, y] = [Number(name[1]), monthNo(name[2]), name[3]];
  else if (rev) [m, d, y] = [monthNo(rev[1]), Number(rev[2]), rev[3]];
  if (!d || !m) return [];
  const now = Number(today.slice(0, 4));
  const years = y ? [y.length === 2 ? 2000 + Number(y) : Number(y)] : [now - 1, now, now + 1];
  return years.map((yy) => ymd(yy, m, d)).filter((x): x is string => !!x);
}

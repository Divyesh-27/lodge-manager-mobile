import { formatInstant } from './datetime';

/** Rupees for the UI: ₹1,600 or ₹1,600.50. Invoices use the desktop's own formatting. */
export function formatRupees(n: number | null | undefined): string {
  const v = Number(n) || 0;
  const whole = Number.isInteger(v);
  return `₹${Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`.replace('₹', v < 0 ? '-₹' : '₹');
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const MONTH_NAMES = MONTHS;

const parse = (dateStr: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

/** "November 2026" */
export function monthTitle(dateStr: string): string {
  const d = parse(dateStr);
  return d ? `${MONTHS[d.getMonth()]} ${d.getFullYear()}` : dateStr;
}

/** "Thu" */
export function weekdayShort(dateStr: string): string {
  const d = parse(dateStr);
  return d ? DAYS[d.getDay()] : '';
}


/** "2 min ago", "Just now", "3 h ago", or "16-11-2026, 10:04 AM". */
export function relativeTime(epochMs: number, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - epochMs) / 1000));
  if (s < 45) return 'Just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return formatInstant(epochMs);
}

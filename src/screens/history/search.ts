import { billLabel } from '@/data/mappers';

export interface Searchable {
  guestName: string;
  mobile: string;
  roomNos: string[];
  billNo?: number | null;
  billPrefix?: string | null;
}

const digits = (s: string) => s.replace(/\D/g, '');

/**
 * History search: guest name, mobile, room number or bill number.
 * - name: any part, any case ("asha", "PATIL")
 * - mobile: by digits, so "98765 43210" and "+91 9876543210" both match
 * - room: "101"
 * - bill: "M-7", "m7", or just "7"
 */
export function matchesSearch(b: Searchable, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (b.guestName.toLowerCase().includes(q)) return true;
  if (b.roomNos.some((r) => String(r).toLowerCase().includes(q))) return true;

  const bill = billLabel(b).toLowerCase();
  const compact = q.replace(/[\s#-]/g, '');
  if (bill && (bill.includes(q) || bill.replace(/-/g, '') === compact || String(b.billNo ?? '') === compact)) return true;

  const qd = digits(q);
  if (qd.length >= 3) {
    const md = digits(b.mobile);
    // A country code typed in front ("+91 98765…") still finds the number.
    if (md.includes(qd) || (qd.length > 10 && md.length >= 10 && qd.endsWith(md.slice(-10)))) return true;
  }
  return false;
}

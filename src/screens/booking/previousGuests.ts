import type { Booking } from '@/types';

/** The guest fields carried over to a new booking. Room, dates and money are never copied: they change every visit. */
export interface PreviousGuest {
  guestName: string;
  mobile: string;
  address: string;
  identityProofType: string;
  carNo: string;
  carModel: string;
  /** The stay this came from (latest check-in), for the list. */
  lastCheckIn: string;
  lastRooms: string[];
  visits: number;
}

type Source = Pick<Booking, 'guestName' | 'mobile' | 'address' | 'identityProofType' | 'carNo' | 'carModel' | 'checkIn' | 'roomNos'>;

const digits = (s: string) => s.replace(/\D/g, '');
/** One guest per mobile number (last 10 digits); without a mobile, per name. */
const keyOf = (b: Source) => {
  const d = digits(b.mobile ?? '');
  return d.length >= 10 ? `m:${d.slice(-10)}` : `n:${(b.guestName ?? '').trim().toLowerCase()}`;
};

/**
 * Guests from the stays on this phone (active bookings and the 30 days of
 * history it keeps), newest first, one entry per guest. The newest stay's
 * details win; an empty field there falls back to an older stay's value.
 */
export function previousGuests(stays: Source[]): PreviousGuest[] {
  const sorted = [...stays].filter((s) => (s.guestName ?? '').trim()).sort((a, b) => String(b.checkIn).localeCompare(String(a.checkIn)));
  const byKey = new Map<string, PreviousGuest>();
  for (const s of sorted) {
    const k = keyOf(s);
    const g = byKey.get(k);
    if (!g) {
      byKey.set(k, {
        guestName: s.guestName.trim(),
        mobile: s.mobile ?? '',
        address: s.address ?? '',
        identityProofType: s.identityProofType ?? '',
        carNo: s.carNo ?? '',
        carModel: s.carModel ?? '',
        lastCheckIn: s.checkIn,
        lastRooms: s.roomNos ?? [],
        visits: 1,
      });
      continue;
    }
    g.visits++;
    g.address ||= s.address ?? '';
    g.identityProofType ||= s.identityProofType ?? '';
    g.carNo ||= s.carNo ?? '';
    g.carModel ||= s.carModel ?? '';
  }
  return [...byKey.values()];
}

/** Name (any part, any case) or mobile (by digits). Needs 2 letters or 3 digits. */
export function searchGuests(guests: PreviousGuest[], query: string, limit = 30): PreviousGuest[] {
  const q = query.trim().toLowerCase();
  if (!q) return guests.slice(0, limit);
  const qd = digits(q);
  const byDigits = qd.length >= 3 && qd.length === q.replace(/[\s+-]/g, '').length;
  return guests
    .filter((g) => (byDigits ? digits(g.mobile).includes(qd.length > 10 ? qd.slice(-10) : qd) : q.length >= 2 && g.guestName.toLowerCase().includes(q)))
    .slice(0, limit);
}

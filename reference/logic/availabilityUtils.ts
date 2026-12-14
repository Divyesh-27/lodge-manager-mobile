import { Room, Booking, RoomStatusType } from '@/types';
import { toLocalDateString } from '@/utils/dateUtils';

/**
 * Normalizes any date input (Date object, ISO string, or YYYY-MM-DD string)
 * to exact local date string `YYYY-MM-DD`.
 * Prevents timezone shifts, UTC offsets, midnight shifts, and DST issues.
 */
export function normalizeToDayStr(input: Date | string | undefined | null): string {
  return toLocalDateString(input);
}

/**
 * Calculates checkout day string given checkIn and duration in days.
 * E.g., checkIn = '2026-07-25', days = 1 -> '2026-07-26'.
 */
export function getCheckoutDayStr(checkInInput: Date | string, days: number = 1): string {
  const dayStr = normalizeToDayStr(checkInInput);
  if (!dayStr) return '';
  const parts = dayStr.split('-').map(Number);
  if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
    // Month is 0-indexed in Date constructor
    const d = new Date(parts[0], parts[1] - 1, parts[2] + (Number(days) || 1));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return '';
}

/**
 * Checks if two date intervals overlap.
 * Rule: New Check-in < Existing Checkout AND New Checkout > Existing Check-in
 */
export function isDateOverlap(
  newCheckIn: Date | string,
  newDaysOrCheckout: number | string,
  existingCheckIn: Date | string,
  existingDaysOrCheckout: number | string
): boolean {
  const nIn = normalizeToDayStr(newCheckIn);
  const nOut = typeof newDaysOrCheckout === 'number' || !isNaN(Number(newDaysOrCheckout))
    ? getCheckoutDayStr(newCheckIn, Number(newDaysOrCheckout))
    : normalizeToDayStr(newDaysOrCheckout);

  const eIn = normalizeToDayStr(existingCheckIn);
  const eOut = typeof existingDaysOrCheckout === 'number' || !isNaN(Number(existingDaysOrCheckout))
    ? getCheckoutDayStr(existingCheckIn, Number(existingDaysOrCheckout))
    : normalizeToDayStr(existingDaysOrCheckout);

  if (!nIn || !nOut || !eIn || !eOut) return false;

  return nIn < eOut && nOut > eIn;
}

/**
 * Returns exact room status ('available' | 'occupied' | 'reserved' | 'cleaning' | 'maintenance')
 * on a target date (defaults to Today).
 */
export function getRoomStatusOnDate(
  roomNo: string,
  targetDate: Date | string,
  bookings: Booking[],
  roomStatus: Record<string, string | undefined>
): RoomStatusType {
  const targetStr = normalizeToDayStr(targetDate);
  const todayStr = normalizeToDayStr(new Date());

  // Check active bookings / reservations whose interval [checkIn, checkOut) covers targetDate
  for (const b of bookings) {
    if (!b.roomNos.includes(roomNo)) continue;
    const bIn = normalizeToDayStr(b.checkIn);
    const bOut = getCheckoutDayStr(b.checkIn, b.days || 1);

    if (targetStr >= bIn && targetStr < bOut) {
      if (b.isReservation) {
        return 'reserved';
      } else {
        return 'occupied';
      }
    }
  }

  // Check manual room status (maintenance or cleaning)
  if (roomStatus[roomNo]) {
    const st = String(roomStatus[roomNo]).toLowerCase();
    if (st === 'maintenance') {
      return 'maintenance';
    }
    if (st === 'cleaning' || st === 'dirty') {
      // Cleaning status applies to Today or future dates until cleared
      if (targetStr >= todayStr) {
        return 'cleaning';
      }
    }
  }

  return 'available';
}

/**
 * Returns available rooms for a requested check-in date and duration,
 * applying exact overlap detection.
 */
export function getAvailableRoomsForPeriod(
  rooms: Room[],
  bookings: Booking[],
  roomStatus: Record<string, string | undefined>,
  newCheckIn: Date | string,
  newDaysOrCheckout: number | string
): Room[] {
  const nIn = normalizeToDayStr(newCheckIn);
  const todayStr = normalizeToDayStr(new Date());

  return rooms.filter((room) => {
    if (roomStatus[room.roomNo]) {
      const st = String(roomStatus[room.roomNo]).toLowerCase();
      if (st === 'maintenance') return false;
      if (nIn === todayStr && (st === 'cleaning' || st === 'dirty')) return false;
    }

    for (const b of bookings) {
      if (!b.roomNos.includes(room.roomNo)) continue;
      if (isDateOverlap(newCheckIn, newDaysOrCheckout, b.checkIn, b.days || 1)) {
        return false;
      }
    }
    return true;
  });
}

// ---------- live status and change-over clashes (11 Dec 2026) ----------

/**
 * A checked-in guest whose checkout day has come (or passed) but who has not
 * been checked out yet. getRoomStatusOnDate frees the room on the checkout
 * day; the guest is still in it until the desk checks them out.
 */
export function isStayDueOut(b: Booking, todayStr: string = normalizeToDayStr(new Date())): boolean {
  return !b.isReservation && getCheckoutDayStr(b.checkIn, b.days || 1) <= todayStr;
}

/**
 * What a room is right now, for live counts (dashboards): like
 * getRoomStatusOnDate for today, except a guest who is due out but not yet
 * checked out still makes the room occupied.
 */
export function getRoomStatusNow(
  roomNo: string,
  bookings: Booking[],
  roomStatus: Record<string, string | undefined>,
  now: Date = new Date()
): RoomStatusType {
  const todayStr = normalizeToDayStr(now);
  if (bookings.some(b => b.roomNos.includes(roomNo) && isStayDueOut(b, todayStr))) return 'occupied';
  return getRoomStatusOnDate(roomNo, todayStr, bookings, roomStatus);
}

/**
 * The lodge's checkout time (14 Dec 2026), set in Admin and shared by every
 * device through the cloud. `time` is 24-hour "HH:MM".
 */
export interface CheckoutPolicy {
  enabled: boolean;
  time: string;
}
export const DEFAULT_CHECKOUT_POLICY: CheckoutPolicy = { enabled: true, time: '12:00' };

/** "12:00" -> [12, 0]; anything else falls back to noon. */
export function parseCheckoutTime(time: string | null | undefined): [number, number] {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((time ?? '').trim());
  return m ? [Number(m[1]), Number(m[2])] : [12, 0];
}

/** "12:00" -> "12:00 PM". */
export function checkoutTimeLabel(time: string | null | undefined): string {
  const [h, m] = parseCheckoutTime(time);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** When the checkout time passes on this guest's last day (local), or null when the rule is off. */
export function checkoutDeadline(b: Pick<Booking, 'checkIn' | 'days'>, policy: CheckoutPolicy): Date | null {
  if (!policy.enabled) return null;
  const day = getCheckoutDayStr(b.checkIn, b.days || 1);
  const p = day.split('-').map(Number);
  if (p.length !== 3 || p.some((n) => !Number.isFinite(n))) return null;
  const [h, m] = parseCheckoutTime(policy.time);
  return new Date(p[0], p[1] - 1, p[2], h, m, 0, 0);
}

/** One room in the "Checkout first" list. */
export interface CheckoutFirstItem {
  roomNo: string;
  staying: Booking;
  /** The next guest for this room today or tomorrow, if any. */
  arriving?: Booking;
  /** Days past the checkout day (0 on the checkout day itself). */
  overdueDays: number;
  /** On the checkout day: the lodge's checkout time has passed. */
  pastTime: boolean;
}

/**
 * Rooms whose guest should be checked out now (14 Dec 2026), for the
 * Dashboard's "Checkout first" and its notifications. A guest still in is
 * listed when:
 * - their checkout day has passed (always), or
 * - it is their checkout day and the lodge checkout time has passed (when on), or
 * - the next guest for the room arrives today or tomorrow (getCheckoutClashes).
 * The room still counts as occupied too. Clears once the guest is checked out.
 */
export function getCheckoutFirst(bookings: Booking[], now: Date = new Date(), policy: CheckoutPolicy = DEFAULT_CHECKOUT_POLICY): CheckoutFirstItem[] {
  const todayStr = normalizeToDayStr(now);
  const items = new Map<string, CheckoutFirstItem>();
  for (const c of getCheckoutClashes(bookings, now)) {
    const deadline = checkoutDeadline(c.staying, policy);
    items.set(`${c.roomNo}|${c.staying.id}`, { ...c, pastTime: !!deadline && now >= deadline });
  }
  for (const b of bookings) {
    if (b.isReservation) continue;
    const outDay = getCheckoutDayStr(b.checkIn, b.days || 1);
    if (!outDay || outDay > todayStr) continue;
    const deadline = checkoutDeadline(b, policy);
    const pastTime = !!deadline && now >= deadline;
    if (outDay === todayStr && !pastTime) continue;
    const overdueDays = Math.max(0, Math.round((Date.parse(todayStr) - Date.parse(outDay)) / 86_400_000));
    for (const roomNo of b.roomNos) {
      const key = `${roomNo}|${b.id}`;
      if (!items.has(key)) items.set(key, { roomNo, staying: b, overdueDays, pastTime });
    }
  }
  return [...items.values()].sort(
    (a, b) => b.overdueDays - a.overdueDays || Number(!!b.arriving) - Number(!!a.arriving) || a.roomNo.localeCompare(b.roomNo, undefined, { numeric: true })
  );
}

/**
 * The guest still in one of these rooms (checked in, not yet checked out),
 * or null. A new check-in can't go into the room until they leave; a
 * reservation can (14 Dec 2026). `excludeId` is the booking being checked in.
 */
export function guestStillIn(
  roomNos: string[],
  bookings: Booking[],
  excludeId?: string,
  now: Date = new Date()
): { booking: Booking; roomNo: string } | null {
  const todayStr = normalizeToDayStr(now);
  for (const b of bookings) {
    if (b.id === excludeId || b.isReservation) continue;
    if (normalizeToDayStr(b.checkIn) > todayStr) continue;
    const roomNo = b.roomNos.find((r) => roomNos.includes(r));
    if (roomNo) return { booking: b, roomNo };
  }
  return null;
}

/** "Room 201: Shobha hasn't checked out yet. Check them out first." */
export function stillInMessage(hit: { booking: Booking; roomNo: string }): string {
  return `Room ${hit.roomNo}: ${hit.booking.guestName || 'the last guest'} hasn't checked out yet. Check them out first; until then the room can only be reserved.`;
}

export interface CheckoutClash {
  roomNo: string;
  /** The guest still in the room, due out today or earlier. */
  staying: Booking;
  /** The next reservation for the room, arriving today or tomorrow. */
  arriving: Booking;
  /** Days the staying guest is past their checkout day (0 = due today). */
  overdueDays: number;
}

/**
 * Rooms where the guest has not been checked out and the next guest arrives
 * today or tomorrow. Clears itself once the staying guest is checked out.
 */
export function getCheckoutClashes(bookings: Booking[], now: Date = new Date()): CheckoutClash[] {
  const todayStr = normalizeToDayStr(now);
  const t = todayStr.split('-').map(Number);
  const tomorrow = new Date(t[0], t[1] - 1, t[2] + 1);
  const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  const clashes: CheckoutClash[] = [];
  for (const staying of bookings) {
    if (staying.isReservation) continue;
    const outDay = getCheckoutDayStr(staying.checkIn, staying.days || 1);
    // Due out today or earlier, or due tomorrow with the next guest also tomorrow.
    if (!outDay || outDay > tomorrowStr) continue;
    for (const roomNo of staying.roomNos) {
      const next = bookings
        .filter(b => b.isReservation && b.id !== staying.id && b.roomNos.includes(roomNo))
        .filter(b => {
          const inDay = normalizeToDayStr(b.checkIn);
          return inDay >= normalizeToDayStr(staying.checkIn) && inDay <= tomorrowStr;
        })
        .sort((a, b) => normalizeToDayStr(a.checkIn).localeCompare(normalizeToDayStr(b.checkIn)))[0];
      // A guest due out tomorrow only clashes if the next guest is also tomorrow
      // (that is the normal change-over); due today or overdue always counts.
      if (!next) continue;
      if (outDay > todayStr && normalizeToDayStr(next.checkIn) > todayStr && outDay !== normalizeToDayStr(next.checkIn)) continue;
      const overdueDays = Math.max(0, Math.round((Date.parse(todayStr) - Date.parse(outDay)) / 86_400_000));
      clashes.push({ roomNo, staying, arriving: next, overdueDays });
    }
  }
  return clashes.sort((a, b) => normalizeToDayStr(a.arriving.checkIn).localeCompare(normalizeToDayStr(b.arriving.checkIn)) || a.roomNo.localeCompare(b.roomNo));
}

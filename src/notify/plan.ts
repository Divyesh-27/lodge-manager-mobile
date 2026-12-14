import {
  checkoutDeadline,
  checkoutTimeLabel,
  DEFAULT_CHECKOUT_POLICY,
  getCheckoutDayStr,
  getCheckoutFirst,
  normalizeToDayStr,
  type CheckoutFirstItem,
  type CheckoutPolicy,
} from '@/utils/availabilityUtils';
import { formatTimeOf } from '@/lib/datetime';
import type { MobileBooking } from '@/data/mappers';

/**
 * What the phone's notification panel should show (8 Dec 2026). Pure: the
 * Android side is ./notify.ts. Scheduled alerts are planned from the current
 * bookings on every sync, so they fire even when the app is closed.
 */

export type AlertKind = 'arrival' | 'checkout' | 'summary' | 'newBooking' | 'guestForm' | 'clash' | 'request';

export interface AlertSettings {
  arrival: boolean;
  checkout: boolean;
  summary: boolean;
  newBooking: boolean;
  guestForm: boolean;
  /** "Checkout first": guest still in past the checkout time or day, or the next guest is due. */
  clash: boolean;
  /** A guest filled a Reserve booking request. */
  request: boolean;
}

export const DEFAULT_ALERTS: AlertSettings = { arrival: true, checkout: true, summary: true, newBooking: true, guestForm: true, clash: true, request: true };

/** Clash reminders repeat at these hours (local) until the guest is checked out. */
export const CLASH_HOURS = [9, 12, 15, 18, 21];

export interface PlannedAlert {
  /** Android notification id: a stable positive 31-bit number per alert. */
  id: number;
  kind: AlertKind;
  at: Date;
  title: string;
  body: string;
  bookingId?: string;
}

/** Arrival alerts go this long before check-in. */
export const ARRIVAL_LEAD_MIN = 60;
/** The day's summary goes at this hour (local time). */
export const SUMMARY_HOUR = 8;
/** Only plan this far ahead; every sync plans again. */
export const PLAN_DAYS = 7;

/** Stable notification id from a text key (FNV-1a, kept positive and 31-bit). */
export function alertId(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 2_000_000_000) + 1;
}

/** "2026-12-10T14:30" (local) -> Date; a date alone means 12:00 noon. */
export function parseLocal(value: string | undefined | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(value ?? '');
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] != null ? +m[4] : 12, m[5] != null ? +m[5] : 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * When a checked-in guest is due out: the check-out day at the lodge checkout
 * time (Admin, 14 Dec 2026), or at the check-in time when that rule is off.
 */
export function checkoutAt(b: Pick<MobileBooking, 'checkIn' | 'days'>, policy: CheckoutPolicy = { enabled: false, time: '12:00' }): Date | null {
  const deadline = checkoutDeadline(b, policy);
  if (deadline) return deadline;
  const start = parseLocal(b.checkIn);
  const day = parseLocal(getCheckoutDayStr(b.checkIn, b.days || 1));
  if (!start || !day) return null;
  day.setHours(start.getHours(), start.getMinutes(), 0, 0);
  return day;
}

const rooms = (b: MobileBooking) => `Room ${b.roomNos.join(', ') || '-'}`;
const dayStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Alerts to schedule from now on, soonest first. `bookings` are the open ones (reserved or staying). */
export function planAlerts(
  bookings: MobileBooking[],
  now: Date,
  settings: AlertSettings = DEFAULT_ALERTS,
  policy: CheckoutPolicy = DEFAULT_CHECKOUT_POLICY,
): PlannedAlert[] {
  const out: PlannedAlert[] = [];
  const horizon = now.getTime() + PLAN_DAYS * 86_400_000;
  const live = bookings;

  for (const b of live) {
    if (settings.arrival && b.isReservation) {
      const inAt = parseLocal(b.checkIn);
      if (inAt) {
        const at = new Date(inAt.getTime() - ARRIVAL_LEAD_MIN * 60_000);
        if (at > now && at.getTime() <= horizon) {
          out.push({
            id: alertId(`arrival:${b.id}:${b.checkIn}`),
            kind: 'arrival',
            at,
            title: `Arriving at ${formatTimeOf(b.checkIn) || 'today'}: ${b.guestName}`,
            body: `${rooms(b)} · ${b.days} night${b.days === 1 ? '' : 's'}${b.mobile ? ` · ${b.mobile}` : ''}`,
            bookingId: b.id,
          });
        }
      }
    }
    if (settings.checkout && !b.isReservation) {
      const at = checkoutAt(b, policy);
      if (at && at > now && at.getTime() <= horizon) {
        out.push({
          id: alertId(`checkout:${b.id}:${b.checkIn}:${b.days}:${policy.enabled ? policy.time : ''}`),
          kind: 'checkout',
          at,
          title: policy.enabled ? `Checkout time ${checkoutTimeLabel(policy.time)}: ${rooms(b)}` : `Checkout due: ${rooms(b)}`,
          body: `${b.guestName} · due out now. If they are still in, the room goes to Checkout first.`,
          bookingId: b.id,
        });
      }
    }
  }

  if (settings.summary) {
    for (let i = 0; i <= PLAN_DAYS; i++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, SUMMARY_HOUR, 0, 0, 0);
      if (at <= now || at.getTime() > horizon) continue;
      const day = dayStr(at);
      const arriving = live.filter((b) => b.isReservation && normalizeToDayStr(b.checkIn) === day).length;
      const leaving = live.filter((b) => !b.isReservation && getCheckoutDayStr(b.checkIn, b.days || 1) === day).length;
      if (!arriving && !leaving) continue;
      const parts = [
        arriving ? `${arriving} arrival${arriving === 1 ? '' : 's'}` : '',
        leaving ? `${leaving} checkout${leaving === 1 ? '' : 's'}` : '',
      ].filter(Boolean);
      out.push({ id: alertId(`summary:${day}`), kind: 'summary', at, title: 'Today at the lodge', body: parts.join(' · ') });
    }
  }

  if (settings.clash) {
    // Reminders through the day (CLASH_HOURS) for every room that will be in
    // "Checkout first" at that hour, for today and the next two days. Every
    // sync plans again, so a guest checked out drops out of the plan.
    const seen = new Set<number>();
    for (let i = 0; i <= 2; i++) {
      for (const h of CLASH_HOURS) {
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, 0, 0, 0);
        if (at <= now || at.getTime() > horizon) continue;
        // One reminder per guest (all their rooms together).
        const byGuest = new Map<string, CheckoutFirstItem[]>();
        for (const c of getCheckoutFirst(live, at, policy)) (byGuest.get(c.staying.id) ?? byGuest.set(c.staying.id, []).get(c.staying.id)!).push(c);
        for (const [guestId, items] of byGuest) {
          const c: CheckoutFirstItem = { ...items[0], roomNo: items.map((x) => x.roomNo).join(', '), arriving: items.find((x) => x.arriving)?.arriving };
          // The "checkout time" alert already fires at that exact minute.
          if (c.overdueDays === 0 && !c.arriving && checkoutDeadline(c.staying, policy)?.getTime() === at.getTime()) continue;
          const id = alertId(`clash:${guestId}:${at.getTime()}`);
          if (seen.has(id)) continue;
          seen.add(id);
          out.push({ ...clashAlert(c, at, policy), id, at });
        }
      }
    }
  }

  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** "Room 207: check out Omkar first": past the checkout time/day, or the next guest is due. */
export function clashAlert(c: CheckoutFirstItem, now: Date, policy: CheckoutPolicy = DEFAULT_CHECKOUT_POLICY): PlannedAlert {
  const why =
    c.overdueDays > 0
      ? ` (${c.overdueDays} day${c.overdueDays === 1 ? '' : 's'} overdue)`
      : c.pastTime
        ? ` (checkout time ${checkoutTimeLabel(policy.time)} has passed)`
        : '';
  let next = '';
  if (c.arriving) {
    const arriveDay = normalizeToDayStr(c.arriving.checkIn);
    const tm = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const when = arriveDay === dayStr(now) ? 'today' : arriveDay === dayStr(tm) ? 'tomorrow' : arriveDay.split('-').reverse().join('-');
    const time = formatTimeOf(c.arriving.checkIn);
    next = ` ${c.arriving.guestName} arrives ${when}${time ? `, ${time}` : ''}.`;
  }
  return {
    id: alertId(`clash:${c.roomNo}:${c.staying.id}`),
    kind: 'clash',
    at: now,
    title: `Room ${c.roomNo}: check out ${c.staying.guestName} first`,
    body: `${c.staying.guestName} is not checked out${why}.${next}`,
    bookingId: c.staying.id,
  };
}

/**
 * Bookings made on another device since the last look. `seen` is null on the
 * first run (everything is just remembered, nothing is announced).
 */
export function newFromOthers(bookings: MobileBooking[], seen: Set<string> | null, deviceId: string): MobileBooking[] {
  if (!seen) return [];
  return bookings.filter((b) => !seen.has(b.id) && !!b.device && b.device !== deviceId);
}

export function newBookingAlert(b: MobileBooking, now: Date): PlannedAlert {
  return {
    id: alertId(`new:${b.id}`),
    kind: 'newBooking',
    at: now,
    title: `${b.isReservation ? 'New reservation' : 'New check-in'}: ${b.guestName}`,
    body: `${rooms(b)} · ${normalizeToDayStr(b.checkIn).split('-').reverse().join('-')}${formatTimeOf(b.checkIn) ? `, ${formatTimeOf(b.checkIn)}` : ''} · ${b.days} night${b.days === 1 ? '' : 's'}`,
    bookingId: b.id,
  };
}

export function guestFormAlert(form: { id: string; booking_id: string; room_nos: string[]; data: { guest_name?: string } | null }, now: Date): PlannedAlert {
  return {
    id: alertId(`form:${form.id}`),
    kind: 'guestForm',
    at: now,
    title: `Guest form filled: ${form.data?.guest_name || 'Guest'}`,
    body: `Room ${form.room_nos.join(', ') || '-'} · check the details and check them in.`,
    bookingId: form.booking_id,
  };
}

export function requestAlert(r: { id: string; data: { guest_name?: string; nights?: string; check_in_date?: string; room_type?: string } | null }, now: Date): PlannedAlert {
  const d = r.data ?? {};
  const nights = Number(d.nights) || 1;
  return {
    id: alertId(`request:${r.id}`),
    kind: 'request',
    at: now,
    title: `New booking request: ${d.guest_name || 'Guest'}`,
    body: `${d.check_in_date ? d.check_in_date.split('-').reverse().join('-') : ''} · ${nights} night${nights === 1 ? '' : 's'}${d.room_type && d.room_type !== 'Any' ? ` · ${d.room_type}` : ''}. Pick a room and send the payment request.`,
  };
}

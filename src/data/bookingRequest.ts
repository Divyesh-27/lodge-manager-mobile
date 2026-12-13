import type { Booking, Room } from '@/types';
import { findFirstConflictDate, formatDayLabel } from '@/utils/roomDayStatus';
import { formatTimeOf } from '@/lib/datetime';
import { formatRupees } from '@/lib/format';
import { GUEST_FORM_PAGE } from './guestForm';

/**
 * "Reserve booking" by request link (13 Dec 2026, changed 14 Dec). The desk
 * sends a link; the guest fills their details (adults, children, ID photos);
 * the desk picks the dates, rooms, total and advance and holds the room; the
 * guest pays the advance (50%); the desk marks it received and the booking is
 * confirmed with a booking number. Old requests may still carry the 13 Dec
 * room requirements (type, floor, beds, dates).
 * Cloud side: public.booking_requests and the booking_request_* functions
 * (desktop repo, supabase/migrations/20261213100000_booking_requests_qr_links.sql).
 */

export type RequestStatus = 'pending' | 'submitted' | 'offered' | 'confirmed' | 'expired' | 'declined' | 'cancelled';

export interface RequestData {
  guest_name?: string;
  mobile?: string;
  address?: string;
  persons?: string;
  adults?: string;
  children?: string;
  age?: string;
  other_persons?: string;
  occupation?: string;
  identity_proof_type?: string;
  coming_from?: string;
  going_to?: string;
  car_no?: string;
  car_model?: string;
  customer_gstin?: string;
  check_in_date?: string;
  check_in_time?: string;
  nights?: string;
  rooms_needed?: string;
  beds_per_room?: string;
  /** 'AC' | 'Air Cooled' | 'Hall' | 'Any' */
  room_type?: string;
  /** 'Ground' | '1st' | '2nd' | 'Any' */
  floor?: string;
  notes?: string;
}

export interface RequestOffer {
  room_nos: string[];
  check_in: string;
  days: number;
  total: number;
  advance_due: number;
}

export interface BookingRequestRow {
  id: string;
  token: string;
  mobile: string | null;
  hotel_name: string | null;
  prefill: { guest_name?: string; mobile?: string };
  status: RequestStatus;
  opened_at: string | null;
  first_input_at: string | null;
  submitted_at: string | null;
  data: RequestData | null;
  /** ID photos the guest sent (private 'guest-id-photos' folder). */
  photo_paths?: string[] | null;
  offer: RequestOffer | null;
  offered_at: string | null;
  hold_until: string | null;
  booking_id: string | null;
  booking_no: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
  device: string | null;
  source: string | null;
}

/** How long a picked room stays held while the advance is awaited. */
export const HOLD_HOURS = 3;
export const NO_REFUND = 'No refund on cancellation.';
export const CONFIRM_RULE = 'Booking will be confirmed after the advance payment only.';
/** WhatsApp shows *text* in bold. */
const POLICY_BOLD = `*${CONFIRM_RULE}*\n*${NO_REFUND}*`;

export const requestLink = (token: string): string => `${GUEST_FORM_PAGE}#r=${token}`;

export const holdUntil = (now: Date, hours = HOLD_HOURS): string => new Date(now.getTime() + hours * 3_600_000).toISOString();

/** Suggested advance: half the total, rounded to the rupee. */
export const suggestedAdvance = (total: number): number => (total > 0 ? Math.round(total / 2) : 0);

/** The stay the guest asked for, as the app's local "YYYY-MM-DDTHH:mm". */
export function requestedCheckIn(d: RequestData | null): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(d?.check_in_date ?? '') ? d!.check_in_date! : '';
  if (!day) return '';
  const t = /^(\d{1,2}):(\d{2})/.exec(d?.check_in_time ?? '');
  return `${day}T${t ? `${t[1].padStart(2, '0')}:${t[2]}` : '12:00'}`;
}

export const requestedNights = (d: RequestData | null): number => Math.max(1, Math.min(60, Math.floor(Number(d?.nights) || 1)));
export const requestedRooms = (d: RequestData | null): number => Math.max(1, Math.min(10, Math.floor(Number(d?.rooms_needed) || 1)));

/** Beds in a room from its bed type: "Single" 1, "Double" 2, "Triple" 3, or the first number in it. */
export function bedsOf(bedType: string | undefined): number | null {
  const t = (bedType ?? '').toLowerCase();
  const n = /(\d+)/.exec(t);
  if (n) return Number(n[1]);
  if (/single/.test(t)) return 1;
  if (/double|twin|queen|king/.test(t)) return 2;
  if (/triple/.test(t)) return 3;
  if (/four|quad/.test(t)) return 4;
  return null;
}

/** "Ground" | "1st" | "2nd" | "3rd"... from a room's floor field, or null when not set. */
export function floorOf(floor: string | undefined): string | null {
  const t = (floor ?? '').trim().toLowerCase();
  if (!t) return null;
  if (/^(g|gr|ground|0)/.test(t)) return 'Ground';
  const n = /(\d+)/.exec(t)?.[1] ?? (/first/.test(t) ? '1' : /second/.test(t) ? '2' : /third/.test(t) ? '3' : '');
  if (!n) return null;
  const k = Number(n);
  return `${k}${k === 1 ? 'st' : k === 2 ? 'nd' : k === 3 ? 'rd' : 'th'}`;
}

const sameType = (category: string, wanted: string) => {
  const c = category.toLowerCase().replace(/[^a-z]/g, '');
  const w = wanted.toLowerCase().replace(/[^a-z]/g, '');
  if (w === 'nonac') return c === 'aircooled' || c === 'nonac';
  return c === w;
};

export interface RoomMatch {
  room: Room;
  /** Higher is better: type 4, floor 2, beds 1. */
  score: number;
  /** What doesn't match, for the desk: "Ground floor", "2 beds". */
  misses: string[];
}

/**
 * Rooms free for the whole requested stay, best match first. Availability is
 * the shared desktop rule (findFirstConflictDate); rooms in maintenance are
 * left out.
 */
export function matchRooms(
  d: RequestData | null,
  rooms: Room[],
  bookings: Booking[],
  roomStatus: Record<string, string | undefined>,
): RoomMatch[] {
  const checkIn = requestedCheckIn(d);
  if (!checkIn) return [];
  const nights = requestedNights(d);
  const type = d?.room_type && d.room_type !== 'Any' ? d.room_type : '';
  const floor = d?.floor && d.floor !== 'Any' ? d.floor : '';
  const beds = Number(d?.beds_per_room) || 0;
  return rooms
    .filter((r) => String(roomStatus[r.roomNo] ?? '').toLowerCase() !== 'maintenance')
    .filter((r) => findFirstConflictDate(r.roomNo, checkIn, nights, bookings) === null)
    .map((room) => {
      const misses: string[] = [];
      let score = 0;
      if (!type || sameType(room.category, type)) score += 4;
      else misses.push(room.category);
      const f = floorOf(room.floor);
      if (!floor || f === floor) score += 2;
      else misses.push(f ? `${f} floor` : 'floor not set');
      const b = bedsOf(room.bedType);
      if (!beds || b === beds) score += 1;
      else misses.push(b ? `${b} bed${b === 1 ? '' : 's'}` : 'beds not set');
      return { room, score, misses };
    })
    .sort((a, b) => b.score - a.score || a.room.roomNo.localeCompare(b.room.roomNo, undefined, { numeric: true }));
}

/** Room requirements as one line: "2 rooms · AC · 2 beds · Ground floor". */
export function requirementsLine(d: RequestData | null): string {
  if (!d) return '';
  // 14 Dec links don't ask for requirements.
  if (!d.room_type && !d.beds_per_room && !d.floor && !d.rooms_needed) return '';
  const rooms = requestedRooms(d);
  return [
    `${rooms} room${rooms === 1 ? '' : 's'}`,
    d.room_type && d.room_type !== 'Any' ? d.room_type : 'any type',
    d.beds_per_room ? `${d.beds_per_room} bed${d.beds_per_room === '1' ? '' : 's'} per room` : '',
    d.floor && d.floor !== 'Any' ? `${d.floor === 'Ground' ? 'Ground' : d.floor} floor` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

const stayLine = (checkIn: string, days: number) => {
  const day = formatDayLabel(checkIn.slice(0, 10));
  const time = formatTimeOf(checkIn);
  return `${day}${time ? `, ${time}` : ''} · ${days} night${days === 1 ? '' : 's'}`;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'Guest';
const hotelOf = (h: string) => h.trim() || 'Hotel Mauli Guest House';

export function requestMessage(guestName: string, hotelName: string, link: string): string {
  return (
    `Namaste ${firstName(guestName)}, thank you for choosing ${hotelOf(hotelName)}! ` +
    `Please fill in your details and ID proof here:\n${link}\n\n` +
    POLICY_BOLD
  );
}

export function paymentRequestMessage(guestName: string, hotelName: string, offer: RequestOffer, holdTill: string, link: string): string {
  const until = formatTimeOf(holdTill);
  return [
    `Namaste ${firstName(guestName)}, your room at ${hotelOf(hotelName)} is ready:`,
    `Room ${offer.room_nos.join(', ')} · ${stayLine(offer.check_in, offer.days)}`,
    `Total: ${formatRupees(offer.total)}`,
    `Advance to confirm: ${formatRupees(offer.advance_due)}`,
    '',
    `Payment details:\n${link}`,
    '',
    `The room is held for you for ${HOLD_HOURS} hours${until ? ` (till ${until})` : ''}.`,
    POLICY_BOLD,
  ].join('\n');
}

export function confirmationMessage(guestName: string, hotelName: string, bookingNo: string, offer: RequestOffer, advancePaid: number): string {
  const balance = Math.max(0, offer.total - advancePaid);
  return [
    `Booking confirmed ✅`,
    `${hotelOf(hotelName)}`,
    `Booking no. ${bookingNo}`,
    `Guest: ${guestName.trim()}`,
    `Room ${offer.room_nos.join(', ')} · ${stayLine(offer.check_in, offer.days)}`,
    `Advance received: ${formatRupees(advancePaid)}`,
    `Balance at check-in: ${formatRupees(balance)}`,
    '',
    `*${NO_REFUND}*`,
  ].join('\n');
}

/** Per-night rate per room so the bill comes to the desk's total. */
export function ratesForTotal(roomNos: string[], days: number, total: number): Record<string, number> {
  const per = Math.round((total / Math.max(1, days) / Math.max(1, roomNos.length)) * 100) / 100;
  return Object.fromEntries(roomNos.map((r) => [r, per]));
}

/** Default check-in for a request with no date: tomorrow, 12:00 local. */
export function defaultRequestCheckIn(now: Date = new Date()): string {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}T12:00`;
}

/** The guest's answers as booking fields (adults and children make `persons`). */
export function bookingFieldsFromRequest(d: RequestData | null) {
  const adults = Math.max(1, parseInt(d?.adults ?? d?.persons ?? '1', 10) || 1);
  const children = Math.max(0, parseInt(d?.children ?? '0', 10) || 0);
  const s = (v: string | undefined) => (v ?? '').trim();
  return {
    address: s(d?.address),
    persons: String(adults + children),
    adults,
    children,
    age: s(d?.age),
    otherPersons: s(d?.other_persons),
    occupation: s(d?.occupation),
    identityProofType: s(d?.identity_proof_type),
    coming: s(d?.coming_from),
    going: s(d?.going_to),
    carNo: s(d?.car_no).toUpperCase(),
    carModel: s(d?.car_model),
    customerGstin: s(d?.customer_gstin).toUpperCase(),
  };
}

export const requestNeedsDesk = (r: BookingRequestRow): boolean => r.status === 'submitted' || r.status === 'offered';

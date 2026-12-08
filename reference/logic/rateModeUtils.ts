import { BookingRateSnapshot, RateMode, RateRule, Room, RoomModeRates } from '@/types';
import { normalizeToDayStr } from '@/utils/availabilityUtils';

/** The built-in mode. Its rate is always `Room.rent`; it can be renamed but not deleted. */
export const NORMAL_RATE_MODE_ID = 'normal';

export const DEFAULT_RATE_MODES: RateMode[] = [
  { id: NORMAL_RATE_MODE_ID, name: 'Normal' },
  { id: 'summer', name: 'Summer' },
  { id: 'diwali', name: 'Diwali' },
  { id: 'navratri', name: 'Navratri' },
];

interface RateState {
  rooms: Room[];
  rateModes?: RateMode[];
  activeRateModeId?: string;
  roomModeRates?: RoomModeRates;
  bookingRateSnapshots?: Record<string, BookingRateSnapshot>;
}

const isValidRate = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** The mode currently used for new bookings (falls back to Normal if the stored id is stale). */
export function getActiveRateMode(state: RateState): RateMode {
  const modes = state.rateModes && state.rateModes.length > 0 ? state.rateModes : DEFAULT_RATE_MODES;
  return modes.find((m) => m.id === state.activeRateModeId) || modes.find((m) => m.id === NORMAL_RATE_MODE_ID) || modes[0];
}

/** A room's explicitly stored rate for a mode, or undefined when it inherits the Normal rate. */
export function getExplicitModeRate(roomNo: string, modeId: string, roomModeRates?: RoomModeRates): number | undefined {
  if (modeId === NORMAL_RATE_MODE_ID) return undefined;
  const rate = roomModeRates?.[modeId]?.[roomNo];
  return isValidRate(rate) ? rate : undefined;
}

/** A room's per-night rate in a given mode. Modes without their own rate use the Normal rate. */
export function getRoomRateForMode(room: Room | undefined, modeId: string, roomModeRates?: RoomModeRates): number {
  if (!room) return 0;
  return getExplicitModeRate(room.roomNo, modeId, roomModeRates) ?? (Number(room.rent) || 0);
}

/** A room's per-night rate in the currently active mode — what a NEW booking will be charged. */
export function getActiveRoomRate(room: Room | undefined, state: RateState): number {
  return getRoomRateForMode(room, getActiveRateMode(state).id, state.roomModeRates);
}

/**
 * Per-night rate of one room for an EXISTING booking or history record.
 * Uses the rate locked in when the booking was created. Records without a
 * snapshot fall back to the room's Normal rate — never the active mode — so
 * switching modes cannot change them.
 */
export function getBookingRoomRate(bookingId: string | undefined, roomNo: string, state: RateState): number {
  const locked = bookingId ? state.bookingRateSnapshots?.[bookingId]?.rates?.[roomNo] : undefined;
  if (typeof locked === 'number' && Number.isFinite(locked)) return locked;
  const room = state.rooms.find((r) => r.roomNo === roomNo);
  return Number(room?.rent) || 0;
}

/** Sum of the locked per-night rates of all rooms in a booking. */
export function getBookingDailyRate(bookingId: string | undefined, roomNos: string[] | undefined, state: RateState): number {
  return (roomNos || []).reduce((sum, rNo) => sum + getBookingRoomRate(bookingId, rNo, state), 0);
}

/** Snapshot of the given rooms' rates in one mode, to lock into a booking. */
export function buildRateSnapshot(roomNos: string[], mode: RateMode, state: RateState): BookingRateSnapshot {
  const rates: Record<string, number> = {};
  for (const rNo of roomNos || []) {
    const room = state.rooms.find((r) => r.roomNo === rNo);
    if (room) rates[rNo] = getRoomRateForMode(room, mode.id, state.roomModeRates);
  }
  return { modeId: mode.id, modeName: mode.name, rates, created_at: new Date().toISOString() };
}

// ---------- rate periods and weekends (8 Dec 2026) ----------

/** The date of each night of a stay: check-in day, then the next days. */
export function stayNights(checkIn: string | Date | undefined, days: number): string[] {
  const start = normalizeToDayStr(checkIn ?? '');
  const p = start.split('-').map(Number);
  if (p.length !== 3 || p.some((n) => Number.isNaN(n))) return [];
  const out: string[] = [];
  for (let i = 0; i < Math.max(0, Math.floor(Number(days) || 0)); i++) {
    const d = new Date(p[0], p[1] - 1, p[2] + i);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return out;
}

/** Saturday and Sunday nights. */
export function isWeekendNight(day: string): boolean {
  const p = day.split('-').map(Number);
  const wd = new Date(p[0], p[1] - 1, p[2]).getDay();
  return wd === 6 || wd === 0;
}

/**
 * The season a night is charged at: a rate period covering it (the one that
 * starts latest wins), else the weekend season on Saturday/Sunday nights,
 * else the booking's own season.
 */
export function modeIdForNight(day: string, baseModeId: string, rules: RateRule[] | undefined, knownModeIds?: string[]): string {
  const usable = (rules || []).filter((r) => r.isActive && (!knownModeIds || knownModeIds.includes(r.modeId)));
  let best: RateRule | undefined;
  for (const r of usable) {
    if (r.kind !== 'period' || !r.startDate || !r.endDate) continue;
    if (day < r.startDate || day > r.endDate) continue;
    if (!best || r.startDate > best.startDate! || (r.startDate === best.startDate && r.id > best.id)) best = r;
  }
  if (best) return best.modeId;
  const weekend = usable.find((r) => r.kind === 'weekend');
  if (weekend && isWeekendNight(day)) return weekend.modeId;
  return baseModeId;
}

/**
 * Nights of a new booking priced differently from its season's rates,
 * because of a rate period or the weekend rule. Empty when every night costs
 * the same, so the booking bills exactly as before.
 */
export function buildNightRates(
  roomNos: string[],
  checkIn: string | Date | undefined,
  days: number,
  baseRates: Record<string, number>,
  baseModeId: string,
  rules: RateRule[] | undefined,
  state: { rooms: Room[]; rateModes?: RateMode[]; roomModeRates?: RoomModeRates },
): Record<string, Record<string, number>> {
  const nights: Record<string, Record<string, number>> = {};
  if (!rules || rules.length === 0) return nights;
  const known = (state.rateModes && state.rateModes.length > 0 ? state.rateModes : DEFAULT_RATE_MODES).map((m) => m.id);
  for (const day of stayNights(checkIn, days)) {
    const modeId = modeIdForNight(day, baseModeId, rules, known);
    if (modeId === baseModeId) continue;
    for (const rNo of roomNos || []) {
      const room = state.rooms.find((r) => r.roomNo === rNo);
      if (!room) continue;
      const rate = getRoomRateForMode(room, modeId, state.roomModeRates);
      if (rate !== baseRates[rNo]) (nights[day] ||= {})[rNo] = rate;
    }
  }
  return nights;
}

/** A booking's room charges for its nights, using its locked per-night prices. */
export function getBookingRoomTotal(
  bookingId: string | undefined,
  roomNos: string[] | undefined,
  checkIn: string | Date | undefined,
  days: number,
  state: RateState,
): number {
  const daily = getBookingDailyRate(bookingId, roomNos, state);
  const nights = bookingId ? state.bookingRateSnapshots?.[bookingId]?.nights : undefined;
  if (!nights || Object.keys(nights).length === 0) return daily * days;
  let total = 0;
  for (const day of stayNights(checkIn, days)) {
    for (const rNo of roomNos || []) {
      const n = nights[day]?.[rNo];
      total += typeof n === 'number' && Number.isFinite(n) ? n : getBookingRoomRate(bookingId, rNo, state);
    }
  }
  return total;
}

/**
 * The per-night rent the bill and GST use. Without per-night prices this is
 * exactly getBookingDailyRate (bookings made before 8 Dec 2026 bill the same);
 * with them it is the stay's room charges spread evenly over its nights.
 */
export function getBookingStayDailyRate(
  bookingId: string | undefined,
  roomNos: string[] | undefined,
  checkIn: string | Date | undefined,
  days: number,
  state: RateState,
): number {
  const nights = bookingId ? state.bookingRateSnapshots?.[bookingId]?.nights : undefined;
  if (!nights || Object.keys(nights).length === 0 || !(days > 0)) return getBookingDailyRate(bookingId, roomNos, state);
  return getBookingRoomTotal(bookingId, roomNos, checkIn, days, state) / days;
}

import type { BookingRateSnapshot, RateMode } from '@/types';

/** Snapshot mode id for a booking whose rate was typed by hand at the desk. */
export const CUSTOM_RATE_MODE_ID = 'custom';
export const CUSTOM_RATE_MODE_NAME = 'Custom';

/**
 * The last hand-typed rate used for a room, newest booking first, so the desk
 * can reuse it with one tap. Null when the room never had a custom rate.
 */
export function lastCustomRate(roomNo: string, snapshots: Record<string, BookingRateSnapshot>): number | null {
  let best: { at: string; rate: number } | null = null;
  for (const s of Object.values(snapshots)) {
    if (s.modeId !== CUSTOM_RATE_MODE_ID) continue;
    const rate = s.rates?.[roomNo];
    if (!(rate > 0)) continue;
    const at = s.created_at ?? '';
    if (!best || at > best.at) best = { at, rate };
  }
  return best ? best.rate : null;
}

/**
 * The rates to lock into a new booking: the chosen season's rate for each room,
 * with any hand-typed overrides on top. Any override that differs from the
 * season rate makes the whole booking a Custom-rate booking.
 */
export function snapshotWithOverrides(base: BookingRateSnapshot, overrides: Record<string, number>, now: Date = new Date()): BookingRateSnapshot {
  const rates = { ...base.rates };
  let custom = false;
  for (const [roomNo, rate] of Object.entries(overrides)) {
    if (!(roomNo in rates) || !(rate > 0)) continue;
    if (rate !== rates[roomNo]) custom = true;
    rates[roomNo] = rate;
  }
  return custom
    ? { modeId: CUSTOM_RATE_MODE_ID, modeName: CUSTOM_RATE_MODE_NAME, rates, created_at: now.toISOString() }
    : { ...base, rates };
}

/**
 * The most a guest can pay in advance: room rent for the stay minus the
 * discount. GST and extras only ever add to the bill, so an advance up to this
 * amount can never leave the checkout balance below zero.
 */
export function maxAdvance(ratePerNight: number, nights: number, discount: number): number {
  return Math.max(0, ratePerNight * Math.max(1, nights) - Math.max(0, discount));
}

/** The season list to offer: the synced modes, or Normal alone before they sync. */
export function modeOptions(rateModes: RateMode[] | null): RateMode[] {
  return rateModes && rateModes.length ? rateModes : [{ id: 'normal', name: 'Normal' }];
}

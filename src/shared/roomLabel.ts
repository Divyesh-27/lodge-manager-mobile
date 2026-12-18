import type { Room } from '@/types';

/**
 * Room details for bills and receipts (18 Dec 2026): floor, type and beds
 * always print next to the room number. Only what is filled in Admin → Rooms
 * is shown; nothing is guessed.
 */
/** The booking's discount reason when an AC (or Air Cooled) room is given as Non-AC. */
export const AC_TO_NON_AC_REASON = 'AC to Non AC Conversion';

/** True when the booking was given as Non-AC ("Convert AC to Non-AC"). */
export function isConvertedToNonAc(booking: { discountReason?: string | null } | null | undefined): boolean {
  return (booking?.discountReason ?? '').trim() === AC_TO_NON_AC_REASON;
}

export interface RoomDetailOptions {
  /**
   * The room was given as Non-AC (18 Dec 2026): print "Non-AC" in place of
   * its AC or Air Cooled type, so the bill never says AC for a Non-AC stay.
   */
  asNonAc?: boolean;
}

export function roomDetail(room: Pick<Room, 'floor' | 'category' | 'bedType'> | undefined, opts: RoomDetailOptions = {}): string {
  if (!room) return '';
  const floor = (room.floor ?? '').trim();
  const raw = floor ? (/floor/i.test(floor) ? floor : /^g(round)?$/i.test(floor) ? 'Ground floor' : `${floor} floor`) : '';
  // "FIRST FLOOR" -> "First floor".
  const floorText = raw ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() : '';
  let bed = (room.bedType ?? '').trim();
  let type = (room.category ?? '').trim();
  if (opts.asNonAc) {
    // "9 Bed Hall (AC)" -> "9 Bed Hall (Non-AC)"; "AC" / "Air Cooled" -> "Non-AC".
    bed = bed.replace(/\b(?<!non[- ])(a\.?c\.?|air[- ]?cooled|air[- ]?conditioned)\b/gi, 'Non-AC');
    if (/^(a\.?c\.?|air[- ]?cooled|air[- ]?conditioned)$/i.test(type) || !type) type = 'Non-AC';
    else if (!/non[- ]?ac/i.test(`${type} ${bed}`)) type = `${type}, Non-AC`;
  }
  // "9 Bed Hall (AC)" already says the type: don't repeat it.
  const parts = [floorText, type && !bed.toLowerCase().includes(type.toLowerCase()) ? type : '', bed].filter(Boolean);
  return parts.join(', ');
}

/** "201 (1st floor, AC, Double Bed), 202 (…)". */
export function roomsWithDetails(roomNos: string[], rooms: Pick<Room, 'roomNo' | 'floor' | 'category' | 'bedType'>[], opts: RoomDetailOptions = {}): string {
  return (roomNos || [])
    .map((no) => {
      const d = roomDetail(rooms.find((r) => r.roomNo === no), opts);
      return d ? `${no} (${d})` : no;
    })
    .join(', ');
}

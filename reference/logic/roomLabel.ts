import type { Room } from '@/types';

/**
 * Room details for bills and receipts (18 Dec 2026): floor, type and beds
 * always print next to the room number. Only what is filled in Admin → Rooms
 * is shown; nothing is guessed.
 */
export function roomDetail(room: Pick<Room, 'floor' | 'category' | 'bedType'> | undefined): string {
  if (!room) return '';
  const floor = (room.floor ?? '').trim();
  const raw = floor ? (/floor/i.test(floor) ? floor : /^g(round)?$/i.test(floor) ? 'Ground floor' : `${floor} floor`) : '';
  // "FIRST FLOOR" -> "First floor".
  const floorText = raw ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() : '';
  const bed = (room.bedType ?? '').trim();
  const type = (room.category ?? '').trim();
  // "9 Bed Hall (AC)" already says the type: don't repeat it.
  const parts = [floorText, type && !bed.toLowerCase().includes(type.toLowerCase()) ? type : '', bed].filter(Boolean);
  return parts.join(', ');
}

/** "201 (1st floor, AC, Double Bed), 202 (…)". */
export function roomsWithDetails(roomNos: string[], rooms: Pick<Room, 'roomNo' | 'floor' | 'category' | 'bedType'>[]): string {
  return (roomNos || [])
    .map((no) => {
      const d = roomDetail(rooms.find((r) => r.roomNo === no));
      return d ? `${no} (${d})` : no;
    })
    .join(', ');
}

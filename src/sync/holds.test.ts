import { describe, expect, it } from 'vitest';
import type { RoomHoldRow } from '@/data/cloudRows';
import { activeHolds, holdExpiresAt, isHeldByOther, roomsHeldByOthers } from './holds';

const NOW = Date.UTC(2026, 10, 14, 10, 0, 0);
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

const hold = (p: Partial<RoomHoldRow> & Pick<RoomHoldRow, 'room_no' | 'device_id'>): RoomHoldRow => ({
  id: `${p.room_no}-${p.device_id}`,
  status: 'active',
  expires_at: at(3),
  ...p,
});

describe('holds', () => {
  it('a hold expires by the clock, not by a delete event', () => {
    const list = [hold({ room_no: '101', device_id: 'other', expires_at: at(-1) }), hold({ room_no: '102', device_id: 'other', expires_at: at(1) })];
    expect(activeHolds(list, NOW).map((h) => h.room_no)).toEqual(['102']);
    expect(isHeldByOther(list, '101', 'me', NOW)).toBe(false);
    expect(isHeldByOther(list, '102', 'me', NOW)).toBe(true);
  });
  it('our own hold never blocks us', () => {
    const list = [hold({ room_no: '101', device_id: 'me' })];
    expect(isHeldByOther(list, '101', 'me', NOW)).toBe(false);
    expect(isHeldByOther(list, '101', 'other', NOW)).toBe(true);
  });
  it('a released or converted hold does not block', () => {
    const list = [hold({ room_no: '101', device_id: 'other', status: 'released' }), hold({ room_no: '102', device_id: 'other', status: 'converted' })];
    expect(roomsHeldByOthers(list, 'me', NOW).size).toBe(0);
  });
  it('lists the rooms other devices are holding', () => {
    const list = [
      hold({ room_no: '101', device_id: 'other' }),
      hold({ room_no: '102', device_id: 'me' }),
      hold({ room_no: '103', device_id: 'third', expires_at: at(-5) }),
    ];
    expect([...roomsHeldByOthers(list, 'me', NOW)]).toEqual(['101']);
  });
  it('a new hold lasts five minutes', () => {
    expect(holdExpiresAt(new Date(NOW))).toBe(new Date(NOW + 5 * 60_000).toISOString());
  });
});

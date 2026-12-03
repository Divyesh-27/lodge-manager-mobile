import { describe, expect, it } from 'vitest';
import { previousGuests, searchGuests } from './previousGuests';

const stay = (p: Record<string, unknown>) =>
  ({ guestName: 'Asha Patil', mobile: '9876543210', address: 'Nanded', identityProofType: 'Aadhaar Card', carNo: '', carModel: '', checkIn: '2026-11-01T10:00', roomNos: ['101'], ...p }) as never;

describe('previousGuests', () => {
  it('one entry per mobile, newest stay first, newest details win', () => {
    const list = previousGuests([
      stay({ checkIn: '2026-10-01T10:00', address: 'Old address', carNo: 'MH26AB1234', carModel: 'Swift' }),
      stay({ checkIn: '2026-11-10T10:00', address: 'Latur', roomNos: ['203'] }),
      stay({ guestName: 'Ravi Kumar', mobile: '98220 11223', checkIn: '2026-11-05T09:00' }),
    ]);
    expect(list.map((g) => g.guestName)).toEqual(['Asha Patil', 'Ravi Kumar']);
    expect(list[0]).toMatchObject({ address: 'Latur', lastRooms: ['203'], visits: 2, lastCheckIn: '2026-11-10T10:00' });
    // An empty field on the newest stay falls back to an older one.
    expect(list[0]).toMatchObject({ carNo: 'MH26AB1234', carModel: 'Swift' });
  });
  it('the same number written with +91 or spaces is one guest', () => {
    expect(previousGuests([stay({ mobile: '+91 98765 43210' }), stay({ mobile: '9876543210' })])).toHaveLength(1);
  });
  it('without a mobile, guests are told apart by name', () => {
    expect(previousGuests([stay({ mobile: '', guestName: 'A' }), stay({ mobile: '', guestName: 'B' })])).toHaveLength(2);
  });
  it('never carries room-stay data beyond the list label', () => {
    const [g] = previousGuests([stay({ advance: 500, days: 3 })]);
    expect(Object.keys(g).sort()).toEqual(['address', 'carModel', 'carNo', 'guestName', 'identityProofType', 'lastCheckIn', 'lastRooms', 'mobile', 'visits']);
  });
});

describe('searchGuests', () => {
  const guests = previousGuests([stay({}), stay({ guestName: 'Ravi Kumar', mobile: '9822011223' })]);
  it('by name, any part and case', () => {
    expect(searchGuests(guests, 'kum').map((g) => g.guestName)).toEqual(['Ravi Kumar']);
    expect(searchGuests(guests, 'a')).toEqual([]); // one letter is too few
  });
  it('by mobile digits, with +91 or spaces', () => {
    expect(searchGuests(guests, '98765').map((g) => g.guestName)).toEqual(['Asha Patil']);
    expect(searchGuests(guests, '+91 98220 11223').map((g) => g.guestName)).toEqual(['Ravi Kumar']);
  });
  it('an empty search lists the most recent guests', () => {
    expect(searchGuests(guests, '')).toHaveLength(2);
  });
});

import { describe, expect, it } from 'vitest';
import { bookingFromRow } from '@/data/mappers';
import { desktopRow } from '@/data/testFixtures';
import { acToNonAcDiscount, allProblems, duplicateMobileWarning, emptyForm, missingAtCheckIn, stepProblems } from './validate';

const form = (p: Partial<ReturnType<typeof emptyForm>> = {}) => ({
  ...emptyForm('2026-11-20T12:00', true),
  guestName: 'Asha Patil',
  mobile: '9876543210',
  address: 'Nanded',
  persons: '2',
  ...p,
});

// Room 101 is taken on 21 and 22 November.
const taken = [bookingFromRow(desktopRow({ id: 'other', room_nos: ['101'], check_in: '2026-11-21T12:00', days: 2, guest_name: 'Ravi' }))];

describe('stepProblems: stay', () => {
  it('needs a room', () => {
    expect(stepProblems('stay', form(), [], []).map((p) => p.message)).toContain('Select at least one room.');
  });
  it('needs at least one night', () => {
    expect(stepProblems('stay', form({ days: 0 }), ['102'], []).map((p) => p.message)).toContain('A stay is at least one night.');
  });
  it('re-checks the overlap for every selected room, in the desktop wording', () => {
    const problems = stepProblems('stay', form({ checkIn: '2026-11-20T12:00', days: 3 }), ['101'], taken);
    expect(problems).toHaveLength(1);
    expect(problems[0].message).toContain('Room 101 is already booked on 21-11-2026');
  });
  it('passes when the stay ends before the other booking starts', () => {
    expect(stepProblems('stay', form({ checkIn: '2026-11-19T12:00', days: 2 }), ['101'], taken)).toEqual([]);
  });
  it('passes for a different room', () => {
    expect(stepProblems('stay', form({ days: 3 }), ['102'], taken)).toEqual([]);
  });
});

describe('stepProblems: guest and money', () => {
  it('requires only name and mobile; address and persons are optional', () => {
    const problems = stepProblems('guest', form({ guestName: '  ', mobile: '', address: '', persons: '' }), ['101'], []);
    expect(problems.map((p) => p.field)).toEqual(['guestName', 'mobile']);
  });
  it('refuses negative money and an unnamed extra charge', () => {
    const problems = stepProblems('money', form({ advance: -1, discount: -5, extraAmt: 300, extraNote: '' }), ['101'], []);
    expect(problems.map((p) => p.field)).toEqual(['advance', 'discount', 'extraNote']);
  });
  it('a complete form has no problems at all', () => {
    expect(allProblems(form({ days: 1, checkIn: '2026-11-25T12:00' }), ['101'], taken)).toEqual([]);
  });
});

describe('duplicateMobileWarning', () => {
  it('asks when the same mobile is already staying', () => {
    expect(duplicateMobileWarning('9876543210', taken)).toContain('Room 101');
  });
  it('says nothing for a new number or a blank one', () => {
    expect(duplicateMobileWarning('9000000000', taken)).toBeNull();
    expect(duplicateMobileWarning('  ', taken)).toBeNull();
  });
});

describe('acToNonAcDiscount', () => {
  const rates = [
    { rent: 1600, discount: 400 },
    { rent: 2500, discount: 500 },
  ];
  it('adds up the configured discount for each room', () => {
    expect(acToNonAcDiscount(['101', '102'], () => 1600, rates)).toEqual({ ok: true, discount: 800 });
    expect(acToNonAcDiscount(['101'], () => 2500, rates)).toEqual({ ok: true, discount: 500 });
  });
  it('applies nothing and names the rate when one is not configured', () => {
    expect(acToNonAcDiscount(['101'], () => 1234, rates)).toEqual({ ok: false, missingRent: 1234 });
  });
  it('falls back to the desktop defaults when none are configured', () => {
    expect(acToNonAcDiscount(['101'], () => 3500, [])).toEqual({ ok: true, discount: 1000 });
  });
});

describe('missingAtCheckIn', () => {
  it('lists empty address and ID proof', () => {
    expect(missingAtCheckIn({ address: ' ', identityProofType: '' })).toEqual(['address', 'ID proof']);
    expect(missingAtCheckIn({ address: 'Nanded', identityProofType: 'Aadhaar Card' })).toEqual([]);
  });
});

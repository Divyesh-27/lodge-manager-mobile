import { describe, expect, it } from 'vitest';
import { peopleLabel, peopleOf, personsForBill, personsText } from './people';

describe('people', () => {
  it('reads the new fields, else the old total', () => {
    expect(peopleOf({ adults: 2, children: 1, persons: '3' })).toEqual({ adults: 2, children: 1 });
    expect(peopleOf({ persons: '4' })).toEqual({ adults: 4, children: 0 });
    expect(peopleOf({ persons: '' })).toEqual({ adults: 1, children: 0 });
    expect(peopleOf({ adults: 0, children: 2 })).toEqual({ adults: 1, children: 2 });
  });
  it('labels and totals', () => {
    expect(personsText({ adults: 2, children: 1 })).toBe('3');
    expect(peopleLabel({ adults: 1, children: 0 })).toBe('1 adult');
    expect(peopleLabel({ adults: 2, children: 2 })).toBe('2 adults, 2 children');
    expect(personsForBill({ adults: 2, children: 1, persons: '3' })).toBe('3 (2 adults, 1 child)');
    expect(personsForBill({ adults: 2, children: 0, persons: '2' })).toBe('2 (2 adults, 0 children)');
    expect(personsForBill({ persons: '5' })).toBe('5');
  });
});

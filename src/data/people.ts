/**
 * Adults and children (14 Dec 2026). `persons` keeps the total, so old bills,
 * old app versions and the desktop's "No. of Persons" keep working.
 */
export interface People {
  adults: number;
  children: number;
}

const count = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Adults and children of a booking, from the new fields or the old total. */
export function peopleOf(b: { adults?: number | null; children?: number | null; persons?: string | number | null }): People {
  const adults = count(b.adults);
  const children = count(b.children);
  if (adults !== null) return { adults: Math.max(1, adults), children: children ?? 0 };
  const total = count(b.persons);
  return { adults: total && total > 0 ? total : 1, children: children ?? 0 };
}

export const personsText = (p: People): string => String(p.adults + p.children);

/** "2 adults, 1 child". */
export function peopleLabel(p: People): string {
  const a = `${p.adults} adult${p.adults === 1 ? '' : 's'}`;
  if (!p.children) return a;
  return `${a}, ${p.children} child${p.children === 1 ? '' : 'ren'}`;
}

/** "1 day", "2 days". */
export const daysLabel = (days: number | string | null | undefined): string => {
  const d = Math.max(1, Number(days) || 1);
  return `${d} day${d === 1 ? '' : 's'}`;
};

/** For bills and receipts: "3 (2 adults, 1 child)". Always split, also with no children: "2 (2 adults, 0 children)". */
export function personsForBill(b: { adults?: number | null; children?: number | null; persons?: string | number | null }): string {
  if (count(b.adults) === null) return String(b.persons ?? '');
  const p = peopleOf(b);
  return `${personsText(p)} (${p.adults} adult${p.adults === 1 ? '' : 's'}, ${p.children} child${p.children === 1 ? '' : 'ren'})`;
}

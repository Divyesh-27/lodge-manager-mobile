/**
 * Inventory (22 Dec 2026): the same as Mauli Bhoj's Inventory, without gas.
 * A purchase is a bill: up to 3 photos, what it cost, the vendor, how it was
 * paid (Cash, Online or Pay later) and a note. Shared by the desktop and the
 * phone (copied byte for byte to the phone's src/shared).
 */

export type PurchaseMode = 'Cash' | 'Online';

export interface InventoryPurchase {
  id: string;
  /** YYYY-MM-DD */
  bill_date: string;
  /** 0 = not entered yet */
  amount: number;
  shop: string;
  /** For a Pay later bill: the mode it was last set to, not yet paid. */
  payment_mode: PurchaseMode;
  note: string;
  /**
   * File names, e.g. "<id>-0.jpg". Not called "photos": the phone's privacy
   * guard strips every field whose name starts with "photo".
   */
  bill_photos: string[];
  /** Pay later: the vendor is not paid yet. */
  due: boolean;
  /** Day a Pay later bill was paid (YYYY-MM-DD). */
  paid_on: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  version?: number;
  source?: string | null;
  device?: string | null;
}

export interface InventoryVendor {
  id: string;
  name: string;
  phone: string;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  version?: number;
  source?: string | null;
  device?: string | null;
}

export const MAX_BILL_PHOTOS = 3;
/** What the "Paid by" switch offers. */
export type PayChoice = PurchaseMode | 'Later';

const PHOTO_NAME = /^[A-Za-z0-9_-]{1,80}\.jpg$/;
export const isPhotoName = (name: unknown): name is string => typeof name === 'string' && PHOTO_NAME.test(name);

/** Free file name for the next photo of a bill. */
export function nextPhotoName(id: string, taken: readonly string[]): string {
  let n = 0;
  while (taken.includes(`${id}-${n}.jpg`)) n++;
  return `${id}-${n}.jpg`;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round2 = (v: number) => Math.round(v * 100) / 100;

export function purchaseFromRow(r: any): InventoryPurchase {
  return {
    ...r,
    bill_date: String(r.bill_date ?? '').slice(0, 10),
    amount: num(r.amount),
    shop: r.shop ?? '',
    payment_mode: r.payment_mode === 'Online' ? 'Online' : 'Cash',
    note: r.note ?? '',
    bill_photos: (Array.isArray(r.bill_photos) ? r.bill_photos : []).filter(isPhotoName).slice(0, MAX_BILL_PHOTOS),
    due: r.due === true,
    paid_on: r.paid_on ?? null,
  };
}

export const vendorFromRow = (r: any): InventoryVendor => ({ ...r, name: r.name ?? '', phone: r.phone ?? '' });

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const monthOf = (ymd: string) => ymd.slice(0, 7);

/** "2026-12" moved by whole months. */
export function shiftMonth(ym: string, by: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const purchaseTotal = (list: InventoryPurchase[], ym: string) =>
  round2(list.filter((p) => monthOf(p.bill_date) === ym).reduce((s, p) => s + p.amount, 0));

/** One month's bills, newest first. */
export const purchasesInMonth = (list: InventoryPurchase[], ym: string) =>
  list
    .filter((p) => monthOf(p.bill_date) === ym)
    .sort((a, b) => b.bill_date.localeCompare(a.bill_date) || Date.parse(b.created_at || '') - Date.parse(a.created_at || '') || 0);

/** Still to pay to vendors (Pay later bills). */
export function dueSummary(list: InventoryPurchase[]): { count: number; total: number } {
  const due = list.filter((p) => p.due);
  return { count: due.length, total: round2(due.reduce((s, p) => s + p.amount, 0)) };
}

/** Vendors first, then shops only used on older bills. */
export function shopNames(vendors: InventoryVendor[], list: InventoryPurchase[]): string[] {
  const names = vendors.map((v) => v.name.trim());
  const old = [...new Set(list.map((p) => p.shop.trim()).filter(Boolean))].filter((s) => !names.some((v) => same(v, s))).sort();
  return [...names, ...old];
}

export const hasVendor = (vendors: InventoryVendor[], name: string) => vendors.some((v) => same(v.name, name));
export const billsOfVendor = (list: InventoryPurchase[], name: string) => list.filter((p) => same(p.shop, name));

export interface PurchaseDraft {
  bill_date: string;
  amount: number;
  shop: string;
  pay: PayChoice;
  note: string;
  photos: string[];
}

export const payChoiceOf = (p: Pick<InventoryPurchase, 'due' | 'payment_mode'>): PayChoice => (p.due ? 'Later' : p.payment_mode);

/** What is wrong with a bill, or null when it can be saved. */
export function checkPurchase(d: { amount: number; bill_date: string; photoCount: number }, today: string): string | null {
  if (!d.photoCount && !(d.amount > 0)) return 'Add a bill photo or the amount.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.bill_date)) return 'Pick the date of the bill.';
  if (d.bill_date > today) return 'The bill date cannot be in the future.';
  return null;
}

/** The row to save. Changing a Pay later bill to Cash or Online marks it paid today. */
export function buildPurchase(id: string, d: PurchaseDraft, prev: InventoryPurchase | undefined, today: string): InventoryPurchase {
  const later = d.pay === 'Later';
  return {
    ...prev,
    id,
    bill_date: d.bill_date,
    amount: d.amount > 0 ? round2(d.amount) : 0,
    shop: d.shop.trim(),
    payment_mode: d.pay === 'Later' ? prev?.payment_mode ?? 'Cash' : d.pay,
    note: d.note.trim(),
    bill_photos: d.photos.slice(0, MAX_BILL_PHOTOS),
    due: later,
    paid_on: later ? null : prev?.due ? today : prev?.paid_on ?? null,
  };
}

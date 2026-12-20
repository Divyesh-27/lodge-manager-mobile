/**
 * Purchase (20 Dec 2026): stock items, purchase bills and stock in/out, copied
 * from Mauli Bhoj's Inventory tab. Shared by the desktop and the phone (copied
 * byte for byte to the phone's src/shared).
 *
 * Current stock is never stored: it is the item's opening quantity plus every
 * "in" minus every "out", so the PC and the phone can both add moves without
 * overwriting each other's count.
 */

export interface PurchaseItem {
  id: string;
  item_name: string;
  category: string;
  unit: string;
  /** Stock when the item was added. */
  opening_quantity: number;
  min_quantity: number;
  purchase_price: number;
  supplier: string;
  notes: string;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  version?: number;
  source?: string | null;
  device?: string | null;
}

export type PurchasePaymentStatus = 'Paid' | 'Unpaid' | 'Partial';
export const PURCHASE_PAYMENT_STATUSES: PurchasePaymentStatus[] = ['Paid', 'Unpaid', 'Partial'];

export interface PurchaseBill {
  id: string;
  bill_number: string;
  vendor: string;
  /** YYYY-MM-DD */
  bill_date: string;
  invoice_amount: number;
  gst_amount: number;
  total_amount: number;
  payment_status: PurchasePaymentStatus;
  notes: string;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  version?: number;
  source?: string | null;
  device?: string | null;
}

export interface StockMove {
  id: string;
  /** YYYY-MM-DD */
  move_date: string;
  item_id: string;
  item_name: string;
  quantity_added: number;
  quantity_removed: number;
  reason: string;
  user_name: string;
  remarks: string;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  version?: number;
  source?: string | null;
  device?: string | null;
}

/** Mauli Bhoj's reasons, with the direction each one moves stock. */
export const STOCK_REASONS: { reason: string; label: string; direction: 'in' | 'out' | 'both' }[] = [
  { reason: 'Purchase', label: 'Purchase (Add)', direction: 'in' },
  { reason: 'Consumed', label: 'Used (Remove)', direction: 'out' },
  { reason: 'Damage/Spoilage', label: 'Damaged / lost (Remove)', direction: 'out' },
  { reason: 'Adjustment', label: 'Adjustment', direction: 'both' },
];

const live = <T extends { deleted_at?: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Current stock of every item, by id. */
export function stockByItem(items: PurchaseItem[], moves: StockMove[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const i of live(items)) out.set(i.id, n(i.opening_quantity));
  for (const m of live(moves)) {
    if (!out.has(m.item_id)) continue;
    out.set(m.item_id, round3((out.get(m.item_id) ?? 0) + n(m.quantity_added) - n(m.quantity_removed)));
  }
  return out;
}

export type StockLevel = 'ok' | 'low' | 'out';

/** As Mauli Bhoj: out at 0 or below; low at or under the minimum. */
export function stockLevel(current: number, min: number): StockLevel {
  if (current <= 0) return 'out';
  if (current <= n(min)) return 'low';
  return 'ok';
}

export interface PurchaseDashboard {
  totalItems: number;
  inventoryValue: number;
  purchasesThisMonth: number;
  unpaidTotal: number;
  low: { item: PurchaseItem; current: number }[];
  out: { item: PurchaseItem; current: number }[];
}

/** The dashboard numbers. `today` is YYYY-MM-DD (local). */
export function purchaseDashboard(items: PurchaseItem[], bills: PurchaseBill[], moves: StockMove[], today: string): PurchaseDashboard {
  const stock = stockByItem(items, moves);
  const liveItems = live(items);
  const month = today.slice(0, 7);
  const liveBills = live(bills);
  const low: PurchaseDashboard['low'] = [];
  const out: PurchaseDashboard['out'] = [];
  let value = 0;
  for (const i of liveItems) {
    const cur = stock.get(i.id) ?? 0;
    value += Math.max(0, cur) * n(i.purchase_price);
    const lv = stockLevel(cur, i.min_quantity);
    if (lv === 'out') out.push({ item: i, current: cur });
    else if (lv === 'low') low.push({ item: i, current: cur });
  }
  return {
    totalItems: liveItems.length,
    inventoryValue: round2(value),
    purchasesThisMonth: round2(liveBills.filter((b) => b.bill_date.startsWith(month)).reduce((s, b) => s + n(b.total_amount), 0)),
    unpaidTotal: round2(liveBills.filter((b) => b.payment_status !== 'Paid').reduce((s, b) => s + n(b.total_amount), 0)),
    low,
    out,
  };
}

/** Stock value by category (Mauli Bhoj's "Category Summary"). Largest first. */
export function valueByCategory(items: PurchaseItem[], moves: StockMove[]): [string, number][] {
  const stock = stockByItem(items, moves);
  const acc = new Map<string, number>();
  for (const i of live(items)) {
    const cat = i.category.trim() || 'Uncategorized';
    acc.set(cat, round2((acc.get(cat) ?? 0) + Math.max(0, stock.get(i.id) ?? 0) * n(i.purchase_price)));
  }
  return [...acc.entries()].sort((a, b) => b[1] - a[1]);
}

/** Total bought from each vendor (Mauli Bhoj's "Top Vendors"). Largest first. */
export function totalByVendor(bills: PurchaseBill[]): [string, number][] {
  const acc = new Map<string, number>();
  for (const b of live(bills)) {
    const v = b.vendor.trim() || 'Unknown';
    acc.set(v, round2((acc.get(v) ?? 0) + n(b.total_amount)));
  }
  return [...acc.entries()].sort((a, b) => b[1] - a[1]);
}

/** Total of purchase bills per month (YYYY-MM), newest first. */
export function totalByMonth(bills: PurchaseBill[]): [string, number][] {
  const acc = new Map<string, number>();
  for (const b of live(bills)) {
    const m = b.bill_date.slice(0, 7);
    acc.set(m, round2((acc.get(m) ?? 0) + n(b.total_amount)));
  }
  return [...acc.entries()].sort((a, b) => b[0].localeCompare(a[0]));
}

/** How much of each item came in and went out, for a month (YYYY-MM). */
export function itemUseInMonth(items: PurchaseItem[], moves: StockMove[], month: string): { item: PurchaseItem; added: number; removed: number }[] {
  const acc = new Map<string, { added: number; removed: number }>();
  for (const m of live(moves)) {
    if (!m.move_date.startsWith(month)) continue;
    const a = acc.get(m.item_id) ?? { added: 0, removed: 0 };
    a.added = round3(a.added + n(m.quantity_added));
    a.removed = round3(a.removed + n(m.quantity_removed));
    acc.set(m.item_id, a);
  }
  return live(items)
    .filter((i) => acc.has(i.id))
    .map((i) => ({ item: i, ...acc.get(i.id)! }))
    .sort((a, b) => b.removed - a.removed || a.item.item_name.localeCompare(b.item.item_name));
}

export type PurchaseCheck = { ok: true } | { ok: false; error: string };

export function checkItem(i: Pick<PurchaseItem, 'item_name' | 'opening_quantity' | 'min_quantity' | 'purchase_price'>): PurchaseCheck {
  if (!i.item_name.trim()) return { ok: false, error: 'Enter the item name.' };
  if (n(i.min_quantity) < 0 || n(i.purchase_price) < 0) return { ok: false, error: 'Minimum stock and price cannot be below 0.' };
  return { ok: true };
}

export function checkBill(b: Pick<PurchaseBill, 'vendor' | 'bill_date' | 'total_amount' | 'invoice_amount' | 'gst_amount'>): PurchaseCheck {
  if (!b.vendor.trim()) return { ok: false, error: 'Enter the vendor / supplier.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.bill_date)) return { ok: false, error: 'Choose the bill date.' };
  if (!(n(b.total_amount) > 0)) return { ok: false, error: 'Enter the total amount.' };
  if (n(b.invoice_amount) < 0 || n(b.gst_amount) < 0) return { ok: false, error: 'Amounts cannot be below 0.' };
  return { ok: true };
}

/**
 * A stock in/out. `current` is the item's stock now; taking out more than
 * there is is refused (Mauli Bhoj allowed it and went negative).
 */
export function checkMove(m: Pick<StockMove, 'item_id' | 'move_date' | 'quantity_added' | 'quantity_removed'>, current: number | undefined): PurchaseCheck {
  if (!m.item_id || current === undefined) return { ok: false, error: 'Choose the item.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.move_date)) return { ok: false, error: 'Choose the date.' };
  const add = n(m.quantity_added);
  const rem = n(m.quantity_removed);
  if (add < 0 || rem < 0) return { ok: false, error: 'Quantities cannot be below 0.' };
  if (add === 0 && rem === 0) return { ok: false, error: 'Enter how much came in or went out.' };
  if (rem > 0 && round3(current + add - rem) < 0) return { ok: false, error: `Only ${current} in stock.` };
  return { ok: true };
}

/**
 * Editing an item's stock count makes an Adjustment move for the difference
 * (so the history still adds up). null when the count did not change.
 */
export function adjustmentFor(item: PurchaseItem, current: number, wanted: number, date: string, id: string): StockMove | null {
  const diff = round3(n(wanted) - current);
  if (diff === 0) return null;
  return {
    id,
    move_date: date,
    item_id: item.id,
    item_name: item.item_name,
    quantity_added: diff > 0 ? diff : 0,
    quantity_removed: diff < 0 ? -diff : 0,
    reason: 'Adjustment',
    user_name: '',
    remarks: `Stock count changed from ${current} to ${round3(n(wanted))}`,
  };
}

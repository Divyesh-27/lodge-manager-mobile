import { toLocalDateString } from '@/utils/dateUtils';
import {
  adjustmentFor,
  checkBill,
  checkItem,
  checkMove,
  stockByItem,
  type PurchaseBill,
  type PurchaseItem,
  type StockMove,
} from '@/utils/purchaseUtils';
import type { CloudTable } from './cloudRows';
import { useData } from './store';
import { cachedRow, commitRow, writeContext, type WriteContext } from './writeCore';

/**
 * Purchase writes on the phone (20 Dec 2026). Saved on the phone first and
 * queued, like every other write; the PC gets them through the cloud. The
 * rules (stock, checks) are the shared src/shared/purchaseUtils.ts.
 */

export class PurchaseWriteError extends Error {}

const fail = (r: { ok: true } | { ok: false; error: string }) => {
  if (!r.ok) throw new PurchaseWriteError(r.error);
};

function ready() {
  if (!useData.getState().purchaseSynced) throw new PurchaseWriteError('Inventory is not synced yet. Connect to the internet and wait for the first sync.');
}

async function put<T extends { id: string }>(c: WriteContext, table: CloudTable, row: T, isNew: boolean, now: Date) {
  const prev = isNew ? null : await cachedRow<{ version?: number; created_at?: string }>(c, table, row.id);
  const iso = now.toISOString();
  await commitRow(c, {
    table,
    entity: table,
    row: { ...row, created_at: prev?.created_at ?? iso, updated_at: iso, device: c.deviceId, source: 'mobile', version: prev?.version ?? 1 },
    op: isNew ? 'insert' : 'update',
  });
}

const strip = <T extends Record<string, unknown>>(r: T) => {
  const { deleted_at: _d, created_at: _c, updated_at: _u, version: _v, source: _s, device: _dv, ...cols } = r;
  return cols;
};

/**
 * Adds or edits an item. For a new item `stockNow` is its opening stock; for
 * an existing one a changed count is saved as an Adjustment in Stock in / out.
 */
export async function savePurchaseItem(input: Omit<PurchaseItem, 'id' | 'opening_quantity'> & { id?: string }, stockNow: number, now: Date = new Date()): Promise<void> {
  ready();
  const { purchaseItems, stockMoves } = useData.getState();
  const prev = input.id ? purchaseItems.find((i) => i.id === input.id) : undefined;
  const item: PurchaseItem = {
    ...strip(input as Record<string, unknown>),
    id: prev?.id ?? crypto.randomUUID(),
    item_name: input.item_name.trim(),
    category: input.category.trim(),
    unit: input.unit.trim(),
    supplier: input.supplier.trim(),
    notes: input.notes.trim(),
    min_quantity: Number(input.min_quantity) || 0,
    purchase_price: Number(input.purchase_price) || 0,
    opening_quantity: prev ? prev.opening_quantity : Number(stockNow) || 0,
  } as PurchaseItem;
  fail(checkItem(item));
  const c = await writeContext();
  await put(c, 'purchase_items', item, !prev, now);
  if (prev) {
    const current = stockByItem(purchaseItems, stockMoves).get(prev.id) ?? 0;
    const adj = adjustmentFor(item, current, stockNow, toLocalDateString(now), crypto.randomUUID());
    if (adj) await put(c, 'purchase_stock_moves', adj, true, now);
  }
}

export async function deletePurchaseItem(id: string, now: Date = new Date()): Promise<void> {
  ready();
  const prev = useData.getState().purchaseItems.find((i) => i.id === id);
  if (!prev) return;
  const c = await writeContext();
  await put(c, 'purchase_items', { ...strip(prev as unknown as Record<string, unknown>), id, deleted_at: now.toISOString() } as unknown as PurchaseItem, false, now);
}

export async function savePurchaseBill(input: Omit<PurchaseBill, 'id'> & { id?: string }, now: Date = new Date()): Promise<void> {
  ready();
  const prev = input.id ? useData.getState().purchaseBills.find((b) => b.id === input.id) : undefined;
  const bill = {
    ...strip(input as Record<string, unknown>),
    id: prev?.id ?? crypto.randomUUID(),
    vendor: input.vendor.trim(),
    bill_number: input.bill_number.trim(),
    notes: input.notes.trim(),
    invoice_amount: Number(input.invoice_amount) || 0,
    gst_amount: Number(input.gst_amount) || 0,
    total_amount: Number(input.total_amount) || 0,
  } as PurchaseBill;
  fail(checkBill(bill));
  if (bill.bill_date > toLocalDateString(now)) throw new PurchaseWriteError('The bill date cannot be in the future.');
  const c = await writeContext();
  await put(c, 'purchase_bills', bill, !prev, now);
}

export async function deletePurchaseBill(id: string, now: Date = new Date()): Promise<void> {
  ready();
  const prev = useData.getState().purchaseBills.find((b) => b.id === id);
  if (!prev) return;
  const c = await writeContext();
  await put(c, 'purchase_bills', { ...strip(prev as unknown as Record<string, unknown>), id, deleted_at: now.toISOString() } as unknown as PurchaseBill, false, now);
}

export async function addStockMove(input: Omit<StockMove, 'id' | 'item_name'>, now: Date = new Date()): Promise<void> {
  ready();
  const { purchaseItems, stockMoves } = useData.getState();
  const item = purchaseItems.find((i) => i.id === input.item_id);
  const current = item ? stockByItem(purchaseItems, stockMoves).get(item.id) : undefined;
  const move = {
    ...input,
    quantity_added: Number(input.quantity_added) || 0,
    quantity_removed: Number(input.quantity_removed) || 0,
    user_name: input.user_name.trim(),
    remarks: input.remarks.trim(),
  };
  fail(checkMove(move, current));
  if (move.move_date > toLocalDateString(now)) throw new PurchaseWriteError('The date cannot be in the future.');
  const c = await writeContext();
  await put(c, 'purchase_stock_moves', { ...move, id: crypto.randomUUID(), item_name: item!.item_name } as StockMove, true, now);
}

export async function deleteStockMove(id: string, now: Date = new Date()): Promise<void> {
  ready();
  const prev = useData.getState().stockMoves.find((m) => m.id === id);
  if (!prev) return;
  const c = await writeContext();
  await put(c, 'purchase_stock_moves', { ...strip(prev as unknown as Record<string, unknown>), id, deleted_at: now.toISOString() } as unknown as StockMove, false, now);
}

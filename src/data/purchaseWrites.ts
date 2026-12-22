import { toLocalDateString } from '@/utils/dateUtils';
import { buildPurchase, checkPurchase, hasVendor, type InventoryPurchase, type InventoryVendor, type PurchaseDraft, type PurchaseMode } from '@/utils/purchaseUtils';
import type { CloudTable } from './cloudRows';
import { useData } from './store';
import { cachedRow, commitRow, writeContext } from './writeCore';

/**
 * Inventory writes on the phone (22 Dec 2026). Saved on the phone first and
 * queued, like every other write; the PC gets them through the cloud. The
 * rules are the shared src/shared/purchaseUtils.ts.
 */

export class PurchaseWriteError extends Error {}

function ready() {
  if (!useData.getState().purchaseSynced) throw new PurchaseWriteError('Inventory is not synced yet. Connect to the internet and wait for the first sync.');
}

async function put(table: CloudTable, row: { id: string }, now: Date) {
  const c = await writeContext();
  const prev = await cachedRow<{ version?: number; created_at?: string }>(c, table, row.id);
  const iso = now.toISOString();
  await commitRow(c, {
    table,
    entity: table,
    row: { ...row, created_at: prev?.created_at ?? iso, updated_at: iso, device: c.deviceId, source: 'mobile', version: prev?.version ?? 1 } as { id: string; version: number },
    op: prev ? 'update' : 'insert',
  });
}

export async function savePurchase(id: string, draft: PurchaseDraft, now: Date = new Date()): Promise<InventoryPurchase> {
  ready();
  const today = toLocalDateString(now);
  const wrong = checkPurchase({ amount: draft.amount, bill_date: draft.bill_date, photoCount: draft.photos.length }, today);
  if (wrong) throw new PurchaseWriteError(wrong);
  const { purchases, vendors } = useData.getState();
  const row = buildPurchase(id, draft, purchases.find((p) => p.id === id), today);
  await put('inventory_purchases', row, now);
  // A new shop name becomes a vendor, so it can be picked next time.
  if (row.shop && !hasVendor(vendors, row.shop)) await put('inventory_vendors', { id: crypto.randomUUID(), name: row.shop, phone: '' } as InventoryVendor, now);
  return row;
}

/** A Pay later bill paid now. */
export async function payPurchase(p: InventoryPurchase, mode: PurchaseMode, now: Date = new Date()): Promise<InventoryPurchase> {
  ready();
  const row: InventoryPurchase = { ...p, due: false, payment_mode: mode, paid_on: toLocalDateString(now) };
  await put('inventory_purchases', row, now);
  return row;
}

export async function deletePurchase(p: InventoryPurchase, now: Date = new Date()): Promise<void> {
  ready();
  await put('inventory_purchases', { ...p, deleted_at: now.toISOString() } as InventoryPurchase, now);
}

export async function addVendor(name: string, phone: string, now: Date = new Date()): Promise<void> {
  ready();
  const n = name.trim();
  if (!n) throw new PurchaseWriteError('Enter the vendor / shop name.');
  if (hasVendor(useData.getState().vendors, n)) throw new PurchaseWriteError('This vendor is already there.');
  await put('inventory_vendors', { id: crypto.randomUUID(), name: n, phone: phone.trim() } as InventoryVendor, now);
}

/** Its bills stay. */
export async function deleteVendor(v: InventoryVendor, now: Date = new Date()): Promise<void> {
  ready();
  await put('inventory_vendors', { ...v, deleted_at: now.toISOString() } as InventoryVendor, now);
}

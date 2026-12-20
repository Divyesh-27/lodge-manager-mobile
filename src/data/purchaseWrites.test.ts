import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSqlJsDb } from '@/db/sqljs';
import { migrate } from '@/db/schema';
import type { SqlDb } from '@/db/types';
import { purchaseDashboard, stockByItem, totalByVendor, valueByCategory, type PurchaseItem, type StockMove } from '@/utils/purchaseUtils';
import { loadTable } from './cache';
import { addStockMove, deletePurchaseItem, savePurchaseBill, savePurchaseItem } from './purchaseWrites';
import { useData } from './store';
import { setWriteContext } from './writeCore';

const NOW = new Date(2026, 11, 20, 21, 0);
let SQL: SqlJsStatic;
let db: SqlDb;
const soap: PurchaseItem = { id: '11111111-1111-4111-8111-111111111111', item_name: 'Soap', category: 'Toiletries', unit: 'Pcs', opening_quantity: 100, min_quantity: 40, purchase_price: 8, supplier: 'Sai', notes: '' };

beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  db = createSqlJsDb(new SQL.Database());
  await migrate(db);
  setWriteContext(async () => ({ db, deviceId: 'dev' }));
  useData.setState({ purchaseItems: [soap], purchaseBills: [], stockMoves: [], purchaseSynced: true });
});

const mv = (id: string, add: number, rem: number, deleted = false): StockMove => ({
  id, move_date: '2026-12-19', item_id: soap.id, item_name: 'Soap', quantity_added: add, quantity_removed: rem, reason: '', user_name: '', remarks: '', deleted_at: deleted ? 'x' : null,
});

describe('purchase rules (shared with the PC)', () => {
  it('stock = opening + in - out, ignoring deleted entries', () => {
    expect(stockByItem([soap], [mv('a', 20, 0), mv('b', 0, 85), mv('c', 0, 50, true)]).get(soap.id)).toBe(35);
  });
  it('dashboard: value, this month, unpaid, low and out', () => {
    const tissue = { ...soap, id: 't', item_name: 'Tissue', opening_quantity: 0, min_quantity: 10, purchase_price: 20 };
    const d = purchaseDashboard(
      [soap, tissue],
      [
        { id: 'b1', bill_number: '', vendor: 'Sai', bill_date: '2026-12-18', invoice_amount: 0, gst_amount: 0, total_amount: 2360, payment_status: 'Paid', notes: '' },
        { id: 'b2', bill_number: '', vendor: 'Cloth', bill_date: '2026-11-05', invoice_amount: 0, gst_amount: 0, total_amount: 7350, payment_status: 'Unpaid', notes: '' },
      ],
      [mv('a', 0, 70)],
      '2026-12-20',
    );
    expect(d).toMatchObject({ totalItems: 2, inventoryValue: 240, purchasesThisMonth: 2360, unpaidTotal: 7350 });
    expect(d.low.map((x) => x.item.item_name)).toEqual(['Soap']);
    expect(d.out.map((x) => x.item.item_name)).toEqual(['Tissue']);
    expect(valueByCategory([soap], [])).toEqual([['Toiletries', 800]]);
    expect(totalByVendor([{ id: 'b', bill_number: '', vendor: ' Sai ', bill_date: '2026-12-01', invoice_amount: 0, gst_amount: 0, total_amount: 10, payment_status: 'Paid', notes: '' }])).toEqual([['Sai', 10]]);
  });
});

describe('purchase writes on the phone', () => {
  it('a new item is queued with its opening stock', async () => {
    useData.setState({ purchaseItems: [] });
    await savePurchaseItem({ item_name: ' Bedsheet ', category: 'Linen', unit: 'Pcs', min_quantity: 10, purchase_price: 350, supplier: '', notes: '' }, 30, NOW);
    const [row] = await loadTable<PurchaseItem & { source: string }>(db, 'purchase_items');
    expect(row).toMatchObject({ item_name: 'Bedsheet', opening_quantity: 30, source: 'mobile', device: 'dev' });
  });

  it('changing the stock count of an item saves an Adjustment, not a new opening stock', async () => {
    await savePurchaseItem({ ...soap }, 90, NOW);
    const [item] = await loadTable<PurchaseItem>(db, 'purchase_items');
    expect(item.opening_quantity).toBe(100);
    const [adj] = await loadTable<StockMove>(db, 'purchase_stock_moves');
    expect(adj).toMatchObject({ item_id: soap.id, quantity_added: 0, quantity_removed: 10, reason: 'Adjustment', move_date: '2026-12-20' });
  });

  it('refuses taking out more than is in stock, and future dates', async () => {
    await expect(addStockMove({ move_date: '2026-12-20', item_id: soap.id, quantity_added: 0, quantity_removed: 101, reason: 'Consumed', user_name: '', remarks: '' }, NOW)).rejects.toThrow('Only 100 in stock.');
    await expect(addStockMove({ move_date: '2026-12-21', item_id: soap.id, quantity_added: 5, quantity_removed: 0, reason: 'Purchase', user_name: '', remarks: '' }, NOW)).rejects.toThrow(/future/);
    await addStockMove({ move_date: '2026-12-20', item_id: soap.id, quantity_added: 0, quantity_removed: 60, reason: 'Consumed', user_name: 'Ambadas', remarks: '' }, NOW);
    expect(await loadTable(db, 'purchase_stock_moves')).toHaveLength(1);
  });

  it('bills need a vendor and total; delete is a soft delete', async () => {
    await expect(savePurchaseBill({ bill_number: '', vendor: ' ', bill_date: '2026-12-20', invoice_amount: 0, gst_amount: 0, total_amount: 100, payment_status: 'Paid', notes: '' }, NOW)).rejects.toThrow(/vendor/);
    await savePurchaseBill({ bill_number: 'ST-1', vendor: 'Sai', bill_date: '2026-12-20', invoice_amount: 2000, gst_amount: 360, total_amount: 2360, payment_status: 'Unpaid', notes: '' }, NOW);
    expect(await loadTable(db, 'purchase_bills')).toHaveLength(1);
    await deletePurchaseItem(soap.id, NOW);
    const [item] = await loadTable<PurchaseItem>(db, 'purchase_items');
    expect(item.deleted_at).toBe(NOW.toISOString());
  });

  it('nothing is written before Purchase has synced', async () => {
    useData.setState({ purchaseSynced: false });
    await expect(savePurchaseBill({ bill_number: '', vendor: 'Sai', bill_date: '2026-12-20', invoice_amount: 0, gst_amount: 0, total_amount: 1, payment_status: 'Paid', notes: '' }, NOW)).rejects.toThrow(/not synced/);
  });
});

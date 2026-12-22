import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { listByStatus } from '@/db/outbox';
import { migrate } from '@/db/schema';
import { createSqlJsDb } from '@/db/sqljs';
import type { SqlDb } from '@/db/types';
import { purchaseFileName } from '@/print/purchaseFileName';
import { purchaseRows } from '@/print/purchasePdf';
import { dueSummary, nextPhotoName, purchaseFromRow, purchasesInMonth, purchaseTotal, shiftMonth, shopNames, type InventoryPurchase, type InventoryVendor } from '@/utils/purchaseUtils';
import { loadTable } from './cache';
import { addVendor, deletePurchase, deleteVendor, payPurchase, savePurchase } from './purchaseWrites';
import { useData } from './store';
import { setWriteContext } from './writeCore';

const NOW = new Date(2026, 11, 22, 21, 0);
const ID = '11111111-1111-4111-8111-111111111111';
let SQL: SqlJsStatic;
let db: SqlDb;
const bill = (o: Partial<InventoryPurchase>): InventoryPurchase => ({ id: ID, bill_date: '2026-12-20', amount: 100, shop: 'Sai', payment_mode: 'Cash', note: '', bill_photos: [], due: false, paid_on: null, ...o });
const draft = { bill_date: '2026-12-22', amount: 450.505, shop: ' Sai Traders ', pay: 'Cash' as const, note: ' soap ', photos: [`${ID}-0.jpg`] };
const bills = () => loadTable<InventoryPurchase>(db, 'inventory_purchases');
const shops = () => loadTable<InventoryVendor>(db, 'inventory_vendors');

beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  db = createSqlJsDb(new SQL.Database());
  await migrate(db);
  setWriteContext(async () => ({ db, deviceId: 'dev' }));
  useData.setState({ purchases: [], vendors: [], purchaseSynced: true });
});

describe('inventory rules (shared with the PC)', () => {
  it('month totals, order and Pay later total', () => {
    const list = [bill({ id: 'a' }), bill({ id: 'b', bill_date: '2026-12-22', amount: 50.5, due: true }), bill({ id: 'c', bill_date: '2026-11-30', amount: 9, due: true })];
    expect(purchaseTotal(list, '2026-12')).toBe(150.5);
    expect(purchasesInMonth(list, '2026-12').map((p) => p.id)).toEqual(['b', 'a']);
    expect(dueSummary(list)).toEqual({ count: 2, total: 59.5 });
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
  it('vendors first, then shops from older bills, no doubles', () => {
    expect(shopNames([{ id: 'v', name: 'Sai', phone: '' }], [bill({ shop: 'sai ' }), bill({ shop: 'Om' })])).toEqual(['Sai', 'Om']);
  });
  it('photo names never reuse one already taken; bad names are dropped', () => {
    expect(nextPhotoName('x', ['x-0.jpg', 'x-1.jpg'])).toBe('x-2.jpg');
    expect(purchaseFromRow({ bill_photos: ['../a.jpg', 'ok-0.jpg'], amount: '12.5' })).toMatchObject({ bill_photos: ['ok-0.jpg'], amount: 12.5, due: false });
  });
});

describe('inventory writes on the phone', () => {
  it('a bill is queued, and its new shop becomes a vendor', async () => {
    await savePurchase(ID, draft, NOW);
    expect((await bills())[0]).toMatchObject({ amount: 450.51, shop: 'Sai Traders', note: 'soap', payment_mode: 'Cash', due: false, source: 'mobile', device: 'dev' });
    expect((await shops()).map((v) => v.name)).toEqual(['Sai Traders']);
    const queued = await listByStatus(db, 'pending');
    expect(queued).toHaveLength(2);
    // The photo names must survive the phone's privacy guard, or the PC never gets the pictures.
    expect(JSON.stringify(queued)).toContain(`${ID}-0.jpg`);
  });
  it('needs a photo or the amount, and no future date', async () => {
    await expect(savePurchase(ID, { ...draft, amount: 0, photos: [] }, NOW)).rejects.toThrow(/photo or the amount/);
    await expect(savePurchase(ID, { ...draft, bill_date: '2026-12-23' }, NOW)).rejects.toThrow(/future/);
    await savePurchase(ID, { ...draft, amount: 0 }, NOW);
    expect((await bills())[0].amount).toBe(0);
  });
  it('Pay later: due until paid, then marked paid that day', async () => {
    const due = await savePurchase(ID, { ...draft, pay: 'Later' }, NOW);
    expect(due).toMatchObject({ due: true, paid_on: null });
    useData.setState({ purchases: [due] });
    expect(await payPurchase(due, 'Online', NOW)).toMatchObject({ due: false, payment_mode: 'Online', paid_on: '2026-12-22' });
    // The same through Edit.
    expect(await savePurchase(ID, { ...draft, pay: 'Cash' }, NOW)).toMatchObject({ due: false, paid_on: '2026-12-22' });
  });
  it('delete is a soft delete; deleting a vendor leaves its bills', async () => {
    const p = await savePurchase(ID, draft, NOW);
    const [v] = await shops();
    await deleteVendor(v, NOW);
    expect((await bills())[0].deleted_at ?? null).toBeNull();
    await deletePurchase(p, NOW);
    expect((await bills())[0].deleted_at).toBe(NOW.toISOString());
  });
  it('the same vendor is not added twice', async () => {
    useData.setState({ vendors: [{ id: 'v', name: 'Sai', phone: '' }] });
    await expect(addVendor(' SAI ', '', NOW)).rejects.toThrow(/already/);
  });
  it('nothing is written before the first sync', async () => {
    useData.setState({ purchaseSynced: false });
    await expect(savePurchase(ID, draft, NOW)).rejects.toThrow(/not synced/);
  });
});

it('the PDF says when a bill is not paid', () => {
  expect(purchaseRows(bill({ due: true }))).toContainEqual(['Payment', 'Pay later (NOT PAID)', true]);
  expect(purchaseRows(bill({ paid_on: '2026-12-21' }))).toContainEqual(['Payment', 'Cash · paid 21-12-2026', false]);
  expect(purchaseFileName(bill({ shop: 'साई & Co.' }))).toBe('Purchase-20-12-2026-Co.pdf');
});

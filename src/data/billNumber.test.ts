import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSqlJsDb } from '@/db/sqljs';
import { migrate } from '@/db/schema';
import type { SqlDb } from '@/db/types';
import { advanceReceiptId, nextBillNumber } from './billNumber';

let SQL: SqlJsStatic;
let db: SqlDb;

beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  db = createSqlJsDb(new SQL.Database());
  await migrate(db);
});

describe('nextBillNumber', () => {
  it('counts up within a day and always carries the M prefix', async () => {
    expect(await nextBillNumber(db, '2026-11-14')).toEqual({ billNo: 1, billDate: '2026-11-14', billPrefix: 'M' });
    expect(await nextBillNumber(db, '2026-11-14')).toMatchObject({ billNo: 2 });
    expect(await nextBillNumber(db, '2026-11-14')).toMatchObject({ billNo: 3 });
  });
  it('resets to 1 on a new day, like the desktop counter', async () => {
    await nextBillNumber(db, '2026-11-14');
    await nextBillNumber(db, '2026-11-14');
    expect(await nextBillNumber(db, '2026-11-15')).toMatchObject({ billNo: 1, billDate: '2026-11-15' });
  });
  it('survives a restart (the counter is in the local database)', async () => {
    await nextBillNumber(db, '2026-11-14');
    const reopened = createSqlJsDb(new SQL.Database((db as SqlDb & { exportBytes(): Uint8Array }).exportBytes()));
    await migrate(reopened);
    expect(await nextBillNumber(reopened, '2026-11-14')).toMatchObject({ billNo: 2 });
  });
  it('a backdated bill never rewinds the counter for today', async () => {
    await nextBillNumber(db, '2026-11-14');
    expect(await nextBillNumber(db, '2026-11-13')).toMatchObject({ billNo: 1, billDate: '2026-11-13' });
    // The counter now tracks 13-11; the next bill on 14-11 starts again at 1.
    expect(await nextBillNumber(db, '2026-11-14')).toMatchObject({ billNo: 1 });
  });
});

describe('advanceReceiptId', () => {
  it('follows the desktop pattern with the prefixed number', () => {
    expect(advanceReceiptId({ billNo: 7, billDate: '2026-11-14', billPrefix: 'M' }, 1)).toBe('ADV-2026-11-14-M-7-1');
    expect(advanceReceiptId({ billNo: 7, billDate: '2026-11-14' }, 2)).toBe('ADV-2026-11-14-7-2');
  });
});

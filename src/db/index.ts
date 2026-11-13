import { Capacitor } from '@capacitor/core';
import { ensureDeviceId, migrate } from './schema';
import { recoverInterrupted } from './outbox';
import type { SqlDb } from './types';

export interface LocalDb {
  db: SqlDb;
  deviceId: string;
  schemaVersion: number;
}

let opening: Promise<LocalDb> | null = null;

async function openRaw(): Promise<SqlDb> {
  if (Capacitor.isNativePlatform()) {
    const { openNativeDb } = await import('./native');
    return openNativeDb();
  }
  // Browser preview only: in-memory, lost on reload.
  const [{ default: initSqlJs }, { default: wasmUrl }, { createSqlJsDb }] = await Promise.all([
    import('sql.js'),
    import('sql.js/dist/sql-wasm.wasm?url'),
    import('./sqljs'),
  ]);
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  return createSqlJsDb(new SQL.Database());
}

/** Opens (once) the local database, runs migrations and recovers interrupted sends. */
export function getLocalDb(): Promise<LocalDb> {
  opening ??= (async () => {
    const db = await openRaw();
    const schemaVersion = await migrate(db);
    const deviceId = await ensureDeviceId(db);
    await recoverInterrupted(db);
    return { db, deviceId, schemaVersion };
  })();
  opening.catch(() => {
    opening = null; // allow a retry after a failed open
  });
  return opening;
}

export type { SqlDb } from './types';

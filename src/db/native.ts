import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { SqlDb, SqlValue } from './types';

const DB_NAME = 'lodge_mobile';

/**
 * Opens the on-device SQLite database. The plugin stores it in the app's
 * private `databases` directory (not the cache), so Android does not delete
 * it under storage pressure, and each committed statement survives an app
 * kill or reboot.
 */
export async function openNativeDb(): Promise<SqlDb> {
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  await sqlite.checkConnectionsConsistency().catch(() => undefined);
  const existing = (await sqlite.isConnection(DB_NAME, false)).result;
  const conn: SQLiteDBConnection = existing
    ? await sqlite.retrieveConnection(DB_NAME, false)
    : await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);
  await conn.open();

  let chain: Promise<unknown> = Promise.resolve();

  return {
    persistent: true,
    async exec(sql) {
      await conn.execute(sql, false);
    },
    async run(sql, params: SqlValue[] = []) {
      // transaction=false: each statement autocommits, or joins the
      // explicit transaction opened by `transaction()` below.
      const res = await conn.run(sql, params, false);
      return { changes: res.changes?.changes ?? 0 };
    },
    async query<T>(sql: string, params: SqlValue[] = []) {
      const res = await conn.query(sql, params);
      return (res.values ?? []) as T[];
    },
    transaction<T>(fn: () => Promise<T>): Promise<T> {
      const next = chain.then(async () => {
        await conn.beginTransaction();
        try {
          const out = await fn();
          await conn.commitTransaction();
          return out;
        } catch (e) {
          await conn.rollbackTransaction().catch(() => undefined);
          throw e;
        }
      });
      chain = next.catch(() => undefined);
      return next;
    },
  };
}

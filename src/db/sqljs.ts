import type { Database } from 'sql.js';
import type { SqlDb, SqlValue } from './types';

/** Wraps a sql.js Database. In-memory only: used by tests and the browser preview. */
export function createSqlJsDb(raw: Database): SqlDb & { exportBytes(): Uint8Array } {
  let chain: Promise<unknown> = Promise.resolve();

  const db = {
    persistent: false,
    exportBytes: () => raw.export(),
    async exec(sql: string) {
      raw.exec(sql);
    },
    async run(sql: string, params: SqlValue[] = []) {
      raw.run(sql, params);
      return { changes: raw.getRowsModified() };
    },
    async query<T>(sql: string, params: SqlValue[] = []) {
      const stmt = raw.prepare(sql);
      try {
        stmt.bind(params);
        const rows: T[] = [];
        while (stmt.step()) rows.push(stmt.getAsObject() as T);
        return rows;
      } finally {
        stmt.free();
      }
    },
    transaction<T>(fn: () => Promise<T>): Promise<T> {
      // Serialise transactions so two callers never interleave BEGINs.
      const next = chain.then(async () => {
        raw.exec('BEGIN');
        try {
          const out = await fn();
          raw.exec('COMMIT');
          return out;
        } catch (e) {
          raw.exec('ROLLBACK');
          throw e;
        }
      });
      chain = next.catch(() => undefined);
      return next;
    },
  };
  return db;
}

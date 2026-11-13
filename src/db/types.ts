export type SqlValue = string | number | null;

/**
 * Minimal SQLite surface used by the app. Two implementations:
 * - native.ts  — @capacitor-community/sqlite on Android (persistent)
 * - sqljs.ts   — sql.js (in memory) for tests and the browser preview
 */
export interface SqlDb {
  /** Runs one or more statements without parameters. */
  exec(sql: string): Promise<void>;
  /** Runs one statement with parameters. */
  run(sql: string, params?: SqlValue[]): Promise<{ changes: number }>;
  /** Runs a SELECT and returns the rows as objects. */
  query<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** Runs `fn` inside BEGIN/COMMIT, rolling back if it throws. */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  /** True when data survives an app restart. */
  readonly persistent: boolean;
}

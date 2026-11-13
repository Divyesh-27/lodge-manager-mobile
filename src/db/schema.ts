import type { SqlDb } from './types';

/**
 * Local (phone-only) schema. This is NOT the Supabase schema — that is owned
 * by the desktop repo and never created or altered from here.
 *
 * Append new migrations; never edit a shipped one.
 */
export const MIGRATIONS: string[] = [
  // 1: meta + outbox
  `
  CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS outbox (
    id              TEXT PRIMARY KEY,               -- client UUID; the idempotency key
    entity          TEXT NOT NULL,                  -- e.g. 'booking', 'attendance'
    entity_id       TEXT NOT NULL,                  -- UUID of the row being written
    op              TEXT NOT NULL CHECK (op IN ('insert', 'update', 'delete')),
    payload         TEXT NOT NULL,                  -- JSON
    status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'sending', 'needs_attention')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,     -- epoch ms
    last_error      TEXT,
    conflict        TEXT,                           -- JSON, set when status = needs_attention
    created_at      INTEGER NOT NULL,               -- epoch ms
    updated_at      INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox (status, next_attempt_at);
  CREATE INDEX IF NOT EXISTS idx_outbox_entity ON outbox (entity, entity_id);
  `,
  // 2: offline cache of cloud rows (see src/data/cache.ts)
  `
  CREATE TABLE IF NOT EXISTS cloud_cache (
    tbl           TEXT NOT NULL,
    id            TEXT NOT NULL,
    row           TEXT NOT NULL,                  -- JSON, the cloud row as pulled
    updated_at    TEXT,
    pulled_at     INTEGER NOT NULL,               -- epoch ms of the last pull/event that touched it
    missing_since INTEGER,                        -- epoch ms when first absent from a pull (bookings only)
    PRIMARY KEY (tbl, id)
  );
  `,
];

export async function getMeta(db: SqlDb, key: string): Promise<string | null> {
  const rows = await db.query<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
  return rows[0]?.value ?? null;
}

export async function setMeta(db: SqlDb, key: string, value: string): Promise<void> {
  await db.run(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

/** Applies pending migrations in order. Safe to call on every start. */
export async function migrate(db: SqlDb): Promise<number> {
  await db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);');
  const current = Number((await getMeta(db, 'schema_version')) ?? 0);
  for (let v = current; v < MIGRATIONS.length; v++) {
    await db.transaction(async () => {
      await db.exec(MIGRATIONS[v]);
      await setMeta(db, 'schema_version', String(v + 1));
    });
  }
  return MIGRATIONS.length;
}

/** Stable per-install id, used later for room_holds.device_id and echo detection. */
export async function ensureDeviceId(db: SqlDb, newId: () => string = () => crypto.randomUUID()): Promise<string> {
  const existing = await getMeta(db, 'device_id');
  if (existing) return existing;
  const id = newId();
  await setMeta(db, 'device_id', id);
  return id;
}

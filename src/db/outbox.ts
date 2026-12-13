import type { SqlDb } from './types';

export type OutboxOp = 'insert' | 'update' | 'delete';
export type OutboxStatus = 'pending' | 'sending' | 'needs_attention';

export interface OutboxItem<P = unknown> {
  id: string;
  entity: string;
  entityId: string;
  op: OutboxOp;
  payload: P;
  status: OutboxStatus;
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
  conflict: unknown;
  createdAt: number;
  updatedAt: number;
}

interface Row {
  id: string;
  entity: string;
  entity_id: string;
  op: OutboxOp;
  payload: string;
  status: OutboxStatus;
  attempts: number;
  next_attempt_at: number;
  last_error: string | null;
  conflict: string | null;
  created_at: number;
  updated_at: number;
}

const fromRow = (r: Row): OutboxItem => ({
  id: r.id,
  entity: r.entity,
  entityId: r.entity_id,
  op: r.op,
  payload: JSON.parse(r.payload),
  status: r.status,
  attempts: Number(r.attempts),
  nextAttemptAt: Number(r.next_attempt_at),
  lastError: r.last_error,
  conflict: r.conflict ? JSON.parse(r.conflict) : null,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

// ---------- change notification (UI refresh, no network) ----------

type Listener = () => void;
const listeners = new Set<Listener>();
export function onOutboxChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const notify = () => listeners.forEach((fn) => fn());

// ---------- privacy guard ----------

/**
 * Keys that must never reach the outbox (and so never the cloud): the ID
 * image itself (base64), signatures, photos, Aadhaar. The ID proof TYPE and
 * the storage PATH of an uploaded ID photo (`identity_proof_url`) are allowed
 * (PRD: ID PHOTO PIPELINE).
 */
export const FORBIDDEN_KEY = /^(identityproof|identity_proof|digitalsignature(url)?|digital_signature(_url)?|photo.*|.*aadhaar.*|.*aadhar.*|signature.*|idimage.*|id_image.*|.*base64.*)$/i;

export function findForbiddenKey(value: unknown, path = ''): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findForbiddenKey(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(k)) return path ? `${path}.${k}` : k;
      const hit = findForbiddenKey(v, path ? `${path}.${k}` : k);
      if (hit) return hit;
    }
  }
  return null;
}

// ---------- retry backoff ----------

const BASE_MS = 2_000;
const MAX_MS = 5 * 60_000;

/** Delay before retry number `attempts` (1-based): 2s, 4s, 8s … capped at 5 min, +0–20% jitter. */
export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const exp = Math.min(MAX_MS, BASE_MS * 2 ** Math.max(0, attempts - 1));
  return Math.round(exp * (1 + 0.2 * random()));
}

// ---------- API ----------

export interface EnqueueInput<P> {
  entity: string;
  entityId: string;
  op: OutboxOp;
  payload: P;
  /** Defaults to a new UUID. Pass an existing id to make a retry of the same write idempotent. */
  id?: string;
}

export interface Clock {
  now(): number;
  uuid(): string;
}
const systemClock: Clock = { now: () => Date.now(), uuid: () => crypto.randomUUID() };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Outbox entity for room_statuses rows. */
export const ROOM_STATUS_ENTITY = 'room_statuses';
/**
 * room_statuses is the one table whose id the desktop sets to the room number
 * ("101"), so the phone has to write that id, not a UUID.
 */
const ROOM_NO_RE = /^[A-Za-z0-9][A-Za-z0-9 _./-]{0,31}$/;
/**
 * Settings tables keyed by the desktop's own ids: seasons ("normal",
 * "mode-<uuid>"), season rates ("<mode>:<room>"), rooms (room number) and
 * invoice settings ("default-settings").
 */
export const CONFIG_ENTITIES = new Set(['rate_modes', 'room_mode_rates', 'rate_rules', 'payment_qrs', 'rooms', 'invoice_settings']);
const CONFIG_ID_RE = /^[A-Za-z0-9][A-Za-z0-9 _./:-]{0,80}$/;
const validEntityId = (entity: string, id: string) =>
  UUID_RE.test(id) || (entity === ROOM_STATUS_ENTITY && ROOM_NO_RE.test(id)) || (CONFIG_ENTITIES.has(entity) && CONFIG_ID_RE.test(id));

/**
 * Queues a write. The same `id` enqueued twice is stored once (idempotent).
 * Call inside the same `db.transaction` as the local write it mirrors.
 */
export async function enqueue<P>(db: SqlDb, input: EnqueueInput<P>, clock: Clock = systemClock): Promise<OutboxItem<P>> {
  if (!validEntityId(input.entity, input.entityId)) {
    throw new Error(`Outbox entityId must be a UUID, got "${input.entityId}"`);
  }
  const bad = findForbiddenKey(input.payload);
  if (bad) throw new Error(`Refusing to queue "${bad}": ID images, signatures, photos and Aadhaar never leave the desktop.`);

  const id = input.id ?? clock.uuid();
  if (!UUID_RE.test(id)) throw new Error(`Outbox id must be a UUID, got "${id}"`);
  const now = clock.now();
  await db.run(
    `INSERT INTO outbox (id, entity, entity_id, op, payload, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
    [id, input.entity, input.entityId, input.op, JSON.stringify(input.payload), now, now, now],
  );
  notify();
  const [row] = await db.query<Row>('SELECT * FROM outbox WHERE id = ?', [id]);
  return fromRow(row) as OutboxItem<P>;
}

/** Pending items whose retry time has come, oldest first. */
export async function listDue(db: SqlDb, now: number = Date.now(), limit = 50): Promise<OutboxItem[]> {
  // rowid breaks ties: two writes in the same millisecond must still go out in
  // the order they were made, because the first one accepted wins a conflict.
  const rows = await db.query<Row>(
    `SELECT * FROM outbox WHERE status = 'pending' AND next_attempt_at <= ?
     ORDER BY created_at, rowid LIMIT ?`,
    [now, limit],
  );
  return rows.map(fromRow);
}

/**
 * Ids of an entity with an unresolved local change (queued, being sent, or
 * waiting in Needs attention). A pull must not overwrite these rows: the
 * user's own unsent change stays on screen until it is sent or discarded.
 */
export async function unresolvedEntityIds(db: SqlDb, entity: string): Promise<Set<string>> {
  const rows = await db.query<{ entity_id: string }>(
    `SELECT DISTINCT entity_id FROM outbox WHERE entity = ? AND status IN ('pending', 'sending', 'needs_attention')`,
    [entity],
  );
  return new Set(rows.map((r) => r.entity_id));
}

/** When the earliest pending retry is due (epoch ms), or null when nothing is pending. */
export async function nextDueAt(db: SqlDb): Promise<number | null> {
  const [row] = await db.query<{ t: number | null }>(`SELECT MIN(next_attempt_at) AS t FROM outbox WHERE status = 'pending'`);
  return row && row.t !== null && row.t !== undefined ? Number(row.t) : null;
}

export async function listByStatus(db: SqlDb, status: OutboxStatus): Promise<OutboxItem[]> {
  const rows = await db.query<Row>('SELECT * FROM outbox WHERE status = ? ORDER BY created_at, rowid', [status]);
  return rows.map(fromRow);
}

export async function markSending(db: SqlDb, id: string, clock: Clock = systemClock): Promise<void> {
  await db.run(`UPDATE outbox SET status = 'sending', updated_at = ? WHERE id = ? AND status = 'pending'`, [clock.now(), id]);
  notify();
}

/** The server accepted the write: drop it from the outbox. */
export async function markSent(db: SqlDb, id: string): Promise<void> {
  await db.run('DELETE FROM outbox WHERE id = ?', [id]);
  notify();
}

/** A transient failure (network, 5xx): back to pending with a backoff. */
export async function markFailed(db: SqlDb, id: string, error: string, clock: Clock = systemClock, random?: () => number): Promise<void> {
  const [row] = await db.query<{ attempts: number }>('SELECT attempts FROM outbox WHERE id = ?', [id]);
  if (!row) return;
  const attempts = Number(row.attempts) + 1;
  const now = clock.now();
  await db.run(
    `UPDATE outbox SET status = 'pending', attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
    [attempts, now + backoffMs(attempts, random), error, now, id],
  );
  notify();
}

/** A conflict the user must resolve. It is not retried until resolved. */
export async function markNeedsAttention(db: SqlDb, id: string, conflict: unknown, clock: Clock = systemClock): Promise<void> {
  await db.run(
    `UPDATE outbox SET status = 'needs_attention', conflict = ?, updated_at = ? WHERE id = ?`,
    [JSON.stringify(conflict ?? null), clock.now(), id],
  );
  notify();
}

/** User chose Discard on a Needs attention item. */
export async function discard(db: SqlDb, id: string): Promise<void> {
  await db.run('DELETE FROM outbox WHERE id = ?', [id]);
  notify();
}

/**
 * On start-up: items left in 'sending' were interrupted (app killed mid-send).
 * Put them back to pending; the server dedupes by id, so resending is safe.
 */
export async function recoverInterrupted(db: SqlDb): Promise<number> {
  const { changes } = await db.run(`UPDATE outbox SET status = 'pending', next_attempt_at = 0 WHERE status = 'sending'`);
  if (changes) notify();
  return changes;
}

export interface OutboxCounts {
  pending: number;
  needsAttention: number;
}

export async function counts(db: SqlDb): Promise<OutboxCounts> {
  const rows = await db.query<{ status: OutboxStatus; n: number }>(
    'SELECT status, COUNT(*) AS n FROM outbox GROUP BY status',
  );
  const by = Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  return {
    pending: (by.pending ?? 0) + (by.sending ?? 0),
    needsAttention: by.needs_attention ?? 0,
  };
}

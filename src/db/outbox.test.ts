import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSqlJsDb } from './sqljs';
import { ensureDeviceId, getMeta, migrate, MIGRATIONS } from './schema';
import {
  backoffMs,
  counts,
  discard,
  enqueue,
  findForbiddenKey,
  listByStatus,
  listDue,
  markFailed,
  markNeedsAttention,
  markSending,
  markSent,
  recoverInterrupted,
  type Clock,
} from './outbox';
import type { SqlDb } from './types';

let SQL: SqlJsStatic;
let db: SqlDb;
let t: number;
let n: number;
const clock: Clock = {
  now: () => t,
  uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
};
const entityId = (i: number) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`;

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(async () => {
  db = createSqlJsDb(new SQL.Database());
  await migrate(db);
  t = 1_000_000;
  n = 0;
});

describe('schema', () => {
  it('migrates once and records the version', async () => {
    expect(await getMeta(db, 'schema_version')).toBe(String(MIGRATIONS.length));
    await migrate(db); // second run is a no-op
    expect(await getMeta(db, 'schema_version')).toBe(String(MIGRATIONS.length));
  });
  it('keeps one device id per install', async () => {
    const a = await ensureDeviceId(db, () => 'dev-a');
    const b = await ensureDeviceId(db, () => 'dev-b');
    expect(a).toBe('dev-a');
    expect(b).toBe('dev-a');
  });
});

describe('outbox', () => {
  it('queues a write with a client UUID and counts it as pending', async () => {
    const item = await enqueue(db, { entity: 'booking', entityId: entityId(1), op: 'insert', payload: { guestName: 'Asha' } }, clock);
    expect(item.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(item).toMatchObject({ status: 'pending', attempts: 0, payload: { guestName: 'Asha' } });
    expect(await counts(db)).toEqual({ pending: 1, needsAttention: 0 });
  });

  it('is idempotent for the same id', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    await enqueue(db, { id, entity: 'booking', entityId: entityId(1), op: 'insert', payload: { v: 1 } }, clock);
    const again = await enqueue(db, { id, entity: 'booking', entityId: entityId(1), op: 'insert', payload: { v: 2 } }, clock);
    expect(again.payload).toEqual({ v: 1 });
    expect((await counts(db)).pending).toBe(1);
  });

  it('rejects non-UUID ids (no array indexes as ids)', async () => {
    await expect(enqueue(db, { entity: 'booking', entityId: '0', op: 'insert', payload: {} }, clock)).rejects.toThrow(/UUID/);
    await expect(enqueue(db, { id: '3', entity: 'booking', entityId: entityId(1), op: 'insert', payload: {} }, clock)).rejects.toThrow(/UUID/);
  });

  it('refuses the ID image, signatures and Aadhaar but allows the ID proof type and the storage path', async () => {
    const base = { entity: 'booking', entityId: entityId(1), op: 'insert' as const };
    await expect(enqueue(db, { ...base, payload: { identityProof: 'data:image/png;base64,…' } }, clock)).rejects.toThrow(/identityProof/);
    await expect(enqueue(db, { ...base, payload: { identity_proof: 'data:…' } }, clock)).rejects.toThrow(/identity_proof/);
    await expect(enqueue(db, { ...base, payload: { guest: { digital_signature_url: 'x' } } }, clock)).rejects.toThrow(/digital_signature_url/);
    await expect(enqueue(db, { ...base, payload: { aadhaarLast4: '1234' } }, clock)).rejects.toThrow(/aadhaar/i);
    await expect(
      enqueue(db, { ...base, payload: { identityProofType: 'Driving Licence', identity_proof_type: 'PAN Card', identity_proof_url: 'bookings/x/id.jpg' } }, clock),
    ).resolves.toBeTruthy();
    expect(findForbiddenKey([{ ok: 1 }, { photoUrl: 'x' }])).toBe('[1].photoUrl');
  });

  it('lists due items oldest first and skips items waiting for backoff', async () => {
    const a = await enqueue(db, { entity: 'booking', entityId: entityId(1), op: 'insert', payload: {} }, clock);
    t += 10;
    const b = await enqueue(db, { entity: 'booking', entityId: entityId(2), op: 'insert', payload: {} }, clock);
    expect((await listDue(db, t)).map((i) => i.id)).toEqual([a.id, b.id]);

    await markSending(db, a.id, clock);
    await markFailed(db, a.id, 'network down', clock, () => 0);
    const [failed] = await listByStatus(db, 'pending');
    expect(failed).toMatchObject({ id: a.id, attempts: 1, lastError: 'network down', nextAttemptAt: t + 2000 });
    expect((await listDue(db, t)).map((i) => i.id)).toEqual([b.id]);
    expect((await listDue(db, t + 2000)).map((i) => i.id)).toEqual([a.id, b.id]);
  });

  it('removes an item once sent', async () => {
    const a = await enqueue(db, { entity: 'booking', entityId: entityId(1), op: 'insert', payload: {} }, clock);
    await markSending(db, a.id, clock);
    await markSent(db, a.id);
    expect(await counts(db)).toEqual({ pending: 0, needsAttention: 0 });
  });

  it('moves conflicts to needs attention and stops retrying them', async () => {
    const a = await enqueue(db, { entity: 'booking', entityId: entityId(1), op: 'insert', payload: {} }, clock);
    await markNeedsAttention(db, a.id, { reason: 'room_taken', roomNo: '101' }, clock);
    expect(await counts(db)).toEqual({ pending: 0, needsAttention: 1 });
    expect(await listDue(db, t + 1e9)).toEqual([]);
    const [item] = await listByStatus(db, 'needs_attention');
    expect(item.conflict).toEqual({ reason: 'room_taken', roomNo: '101' });
    await discard(db, a.id);
    expect(await counts(db)).toEqual({ pending: 0, needsAttention: 0 });
  });

  it('recovers items interrupted mid-send (app killed)', async () => {
    const a = await enqueue(db, { entity: 'booking', entityId: entityId(1), op: 'insert', payload: {} }, clock);
    await markSending(db, a.id, clock);
    expect(await listDue(db, t)).toEqual([]);
    expect(await recoverInterrupted(db)).toBe(1);
    expect((await listDue(db, t)).map((i) => i.id)).toEqual([a.id]);
  });

  it('survives closing and reopening the database file', async () => {
    const first = createSqlJsDb(new SQL.Database());
    await migrate(first);
    await enqueue(first, { entity: 'booking', entityId: entityId(1), op: 'insert', payload: { keep: true } }, clock);
    // sql.js stands in for the device file here: export the bytes and reopen.
    const reopened = createSqlJsDb(new SQL.Database(first.exportBytes()));
    await migrate(reopened);
    const [item] = await listByStatus(reopened, 'pending');
    expect(item.payload).toEqual({ keep: true });
  });

  it('rolls back a transaction that throws, so a local write and its outbox entry stay together', async () => {
    await expect(
      db.transaction(async () => {
        await enqueue(db, { entity: 'booking', entityId: entityId(1), op: 'insert', payload: {} }, clock);
        throw new Error('local write failed');
      }),
    ).rejects.toThrow('local write failed');
    expect((await counts(db)).pending).toBe(0);
  });
});

describe('backoffMs', () => {
  it('doubles from 2 s and caps at 5 min', () => {
    const none = () => 0;
    expect([1, 2, 3, 4].map((a) => backoffMs(a, none))).toEqual([2000, 4000, 8000, 16000]);
    expect(backoffMs(30, none)).toBe(300_000);
  });
  it('adds at most 20% jitter', () => {
    expect(backoffMs(1, () => 1)).toBe(2400);
  });
});

describe('settings ids (Admin Controls)', () => {
  it('accepts the desktop ids of seasons, season rates, rooms and invoice settings', async () => {
    for (const [entity, id] of [
      ['rate_modes', 'normal'],
      ['rate_modes', 'mode-1fac6f85-e634-44d4-aa80-7a6500f264ce'],
      ['room_mode_rates', 'mode-1fac6f85-e634-44d4-aa80-7a6500f264ce:201'],
      ['room_mode_rates', 'summer:215'],
      ['rooms', '201'],
      ['invoice_settings', 'default-settings'],
    ] as const) {
      await expect(enqueue(db, { entity, entityId: id, op: 'update', payload: { table: entity } }, clock)).resolves.toMatchObject({ entityId: id });
    }
  });
  it('still refuses non-UUID ids for bookings and staff', async () => {
    await expect(enqueue(db, { entity: 'employees', entityId: 'summer:215', op: 'insert', payload: {} }, clock)).rejects.toThrow(/UUID/);
  });
});

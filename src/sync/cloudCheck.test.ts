import { describe, expect, it } from 'vitest';
import type { OutboxItem } from '@/db/outbox';
import type { CountKey, CountResult } from './cloud';
import { compareCounts, localCounts, type LocalCounts } from './cloudCheck';

const ok = (count: number): CountResult => ({ ok: true, count });
const local: LocalCounts = { rooms: 25, activeBookings: 7, history: 40, employees: 6, revenueDays: 120 };
const allOk = (p: Partial<Record<CountKey, CountResult>> = {}): Record<CountKey, CountResult> => ({
  rooms: ok(25),
  activeBookings: ok(7),
  history: ok(40),
  employees: ok(6),
  revenueDays: ok(120),
  ...p,
});

const queued = (op: OutboxItem['op'], status: OutboxItem['status'] = 'pending'): OutboxItem => ({
  id: `${op}-${Math.random()}`,
  entity: 'booking',
  entityId: 'x',
  op,
  payload: {},
  status,
  attempts: 0,
  nextAttemptAt: 0,
  lastError: null,
  conflict: null,
  createdAt: 0,
  updatedAt: 0,
});

describe('compareCounts', () => {
  it('every count matching is a clean bill of health', () => {
    expect(compareCounts(local, allOk()).every((r) => r.state === 'match')).toBe(true);
  });

  it('names a real difference and which side has more', () => {
    const rows = compareCounts(local, allOk({ rooms: ok(26), history: ok(38) }));
    expect(rows.find((r) => r.key === 'rooms')).toMatchObject({ state: 'differs', local: 25, cloud: 26 });
    expect(rows.find((r) => r.key === 'rooms')?.note).toContain('cloud has 1 more');
    expect(rows.find((r) => r.key === 'history')?.note).toContain('phone has 2 more');
  });

  it('active bookings made or cancelled on the phone but not sent explain the gap', () => {
    // 2 new bookings and 1 cancel waiting: the phone shows one more than the cloud.
    const rows = compareCounts(local, allOk({ activeBookings: ok(6) }), [queued('insert'), queued('insert', 'sending'), queued('delete')]);
    expect(rows.find((r) => r.key === 'activeBookings')).toMatchObject({ state: 'pending', note: '3 changes waiting to send.' });
  });

  it('a queued change that does not explain the gap is still a difference', () => {
    const rows = compareCounts(local, allOk({ activeBookings: ok(3) }), [queued('insert')]);
    expect(rows.find((r) => r.key === 'activeBookings')?.state).toBe('differs');
  });

  it('a change waiting in Needs attention does not count as waiting to send', () => {
    const rows = compareCounts(local, allOk({ activeBookings: ok(6) }), [queued('insert', 'needs_attention')]);
    expect(rows.find((r) => r.key === 'activeBookings')?.state).toBe('differs');
  });

  it('a table the cloud does not have yet, and an error, are said plainly', () => {
    const rows = compareCounts(local, allOk({ employees: { ok: false, missing: true }, revenueDays: { ok: false, missing: false, error: 'fetch failed' } }));
    expect(rows.find((r) => r.key === 'employees')).toMatchObject({ state: 'missing', cloud: null });
    expect(rows.find((r) => r.key === 'revenueDays')).toMatchObject({ state: 'error', note: 'fetch failed' });
  });
});

describe('localCounts', () => {
  it('counts employees that are not soft-deleted', () => {
    const counts = localCounts({
      rooms: [{}, {}] as never,
      bookings: [{}] as never,
      history: [] as never,
      employees: [{ deleted_at: null }, { deleted_at: '2026-01-01' }, {}] as never,
      revenueDays: [{}, {}, {}] as never,
    });
    expect(counts).toEqual({ rooms: 2, activeBookings: 1, history: 0, employees: 2, revenueDays: 3 });
  });
});

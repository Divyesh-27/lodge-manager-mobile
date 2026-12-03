import type { BookingRow, CloudTable } from '@/data/cloudRows';
import type { RowWithId, SenderDeps } from './sender';
import type { WriteOutcome } from './cloud';

/**
 * Test-only stand-in for Supabase, shared by the sync tests. Everything below
 * the network boundary is the real code; this is just the server's memory.
 */
export class FakeCloud {
  tables = new Map<CloudTable, Map<string, RowWithId>>();
  /** Tables the cloud does not have yet (docs/BACKEND_CONTRACT.md). */
  missing = new Set<CloudTable>();
  /** Set to make the next write fail. */
  failNext: WriteOutcome | null = null;
  fetches = 0;

  table(name: CloudTable): Map<string, RowWithId> {
    let t = this.tables.get(name);
    if (!t) this.tables.set(name, (t = new Map()));
    return t;
  }

  get bookings(): Map<string, BookingRow> {
    return this.table('bookings') as Map<string, BookingRow>;
  }

  rows(name: CloudTable): RowWithId[] {
    return [...this.table(name).values()];
  }

  private take(): WriteOutcome | null {
    const fail = this.failNext;
    this.failNext = null;
    return fail;
  }

  deps(now: () => number = Date.now): SenderDeps {
    return {
      fetchBookings: async () => {
        this.fetches++;
        return { ok: true as const, rows: [...this.bookings.values()] };
      },
      upsertBooking: async (row) => {
        const fail = this.take();
        if (fail) return fail;
        this.bookings.set(row.id, { ...row });
        return { ok: true };
      },
      deleteBooking: async (id) => {
        const fail = this.take();
        if (fail) return fail;
        this.bookings.delete(id);
        return { ok: true };
      },
      fetchRowsByIds: async (table, ids) => {
        this.fetches++;
        if (this.missing.has(table)) return { ok: false as const, missing: true };
        const t = this.table(table);
        return { ok: true as const, rows: ids.map((id) => t.get(id)).filter((r): r is RowWithId => !!r) };
      },
      upsertRow: async (table, row) => {
        const fail = this.take();
        if (fail) return fail;
        if (this.missing.has(table)) return { ok: false, retry: false, error: `PGRST205: ${table} not found` };
        this.table(table).set(row.id, { ...row });
        return { ok: true };
      },
      clearRoomStatus: async (roomNo) => {
        const fail = this.take();
        if (fail) return fail;
        const t = this.table('room_statuses');
        const row = t.get(roomNo) as (RowWithId & { status?: string }) | undefined;
        // Same filter as cloud.clearRoomStatus: only while it still says cleaning.
        if (row?.status === 'cleaning') t.delete(roomNo);
        return { ok: true };
      },
      now,
    };
  }
}

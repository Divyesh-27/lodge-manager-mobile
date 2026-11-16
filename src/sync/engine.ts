import { App as CapApp } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { getLocalDb } from '@/db';
import { getMeta, setMeta } from '@/db/schema';
import { counts, listByStatus, onOutboxChange, unresolvedEntityIds } from '@/db/outbox';
import type { SqlDb } from '@/db/types';
import { CLOUD_TABLES, OPTIONAL_TABLES, SNAPSHOT_TABLES, type BookingRow, type CloudTable, type RoomHoldRow } from '@/data/cloudRows';
import * as cache from '@/data/cache';
import { deriveData, type RowsByTable } from '@/data/derive';
import { useData } from '@/data/store';
import { BOOKING_ENTITY, setPublisher } from '@/data/writes';
import * as cloud from './cloud';
import { POLL_MS, RETENTION_DAYS } from './constants';
import { sendOutbox } from './sender';

/**
 * Pulls the cloud into the local cache, keeps the store in step, and drains
 * the outbox.
 *   - on start: load the cache (works offline), then pull and send
 *   - realtime changes applied row by row
 *   - pull and send on foreground, on reconnect, and every 60 s while open
 * Realtime echoes only update the cache; they never queue a write, so the
 * device's own writes cannot loop.
 */

export { RETENTION_DAYS } from './constants';

let db: SqlDb | null = null;
let rows: RowsByTable = {};
let holds: RoomHoldRow[] = [];
const missing = new Set<CloudTable>();
let unsubscribeRealtime: (() => void) | null = null;
let poll: ReturnType<typeof setInterval> | null = null;
const listeners: Array<() => void> = [];
let pullInFlight: Promise<void> | null = null;
let sendInFlight: Promise<void> | null = null;
let running = false;
/** Confirmed once per session; a pull never runs for an account that is not allowed. */
let access: 'unknown' | 'staff' | 'open' | 'denied' = 'unknown';

async function ensureAccess(): Promise<boolean> {
  if (access === 'staff' || access === 'open') return true;
  const res = await cloud.claimSeat();
  if (res.kind === 'error') return false; // offline: keep the cache, ask again later
  access = res.kind;
  useData.setState({ access });
  return access !== 'denied';
}

/** Asks again (after the owner has added the account to the allowlist). */
export async function retryAccess(): Promise<boolean> {
  access = 'unknown';
  useData.setState({ access: 'unknown' });
  const ok = await ensureAccess();
  if (ok) await syncNow();
  return ok;
}

function publish() {
  useData.setState({ ...deriveData(rows, missing), missingTables: [...missing], holds: [...holds] });
}

/**
 * A local write republishes at once, with or without a network: re-read the
 * one table it touched from SQLite, then publish.
 */
setPublisher((table?: CloudTable) => {
  if (!db || !table) {
    publish();
    return;
  }
  const localDb = db;
  void cache
    .loadTable(localDb, table)
    .then((list) => {
      (rows as Record<string, unknown[]>)[table] = list;
      publish();
    })
    .catch(() => publish());
});

async function refreshOutboxState(localDb: SqlDb) {
  const [pending, sending, attention] = await Promise.all([
    listByStatus(localDb, 'pending'),
    listByStatus(localDb, 'sending'),
    listByStatus(localDb, 'needs_attention'),
  ]);
  const ids = [...pending, ...sending].map((i) => i.entityId);
  useData.setState({ pendingIds: [...new Set(ids)], needsAttention: attention });
}

async function loadCache(localDb: SqlDb) {
  const next: RowsByTable = {};
  for (const t of CLOUD_TABLES) {
    (next as Record<string, unknown[]>)[t] = await cache.loadTable(localDb, t);
  }
  rows = next;
  const last = await getMeta(localDb, 'last_sync_at');
  const missingMeta = await getMeta(localDb, 'missing_tables');
  missing.clear();
  for (const t of missingMeta ? (JSON.parse(missingMeta) as CloudTable[]) : []) missing.add(t);
  const { deviceId } = await getLocalDb();
  useData.setState({ cacheLoaded: true, lastSyncAt: last ? Number(last) : null, deviceId });
  await refreshOutboxState(localDb);
  publish();
}

/** Full pull of every table. Safe to call often; concurrent calls share one run. */
export function pullAll(): Promise<void> {
  if (pullInFlight) return pullInFlight;
  pullInFlight = doPull().finally(() => {
    pullInFlight = null;
  });
  return pullInFlight;
}

async function doPull() {
  if (!db || !cloud.cloudAvailable) return;
  if (!(await ensureAccess())) return;
  const localDb = db;
  const now = Date.now();
  useData.setState({ pulling: true, pullError: null });
  let firstError: string | null = null;

  for (const table of CLOUD_TABLES) {
    const res = table === 'bookings' ? await cloud.fetchBookings(RETENTION_DAYS) : await cloud.fetchTable(table);
    if (!res.ok) {
      if (res.missing && OPTIONAL_TABLES.has(table)) {
        missing.add(table);
        continue;
      }
      firstError ??= res.missing ? `Table ${table} is missing in the cloud` : res.error;
      continue;
    }
    missing.delete(table);
    if (SNAPSHOT_TABLES.has(table)) {
      await cache.replaceTable(localDb, table, res.rows, now);
      (rows as Record<string, unknown[]>)[table] = res.rows;
    } else {
      await cache.mergeBookings(localDb, res.rows as BookingRow[], now, await unresolvedEntityIds(localDb, BOOKING_ENTITY));
      await cache.pruneHistory(localDb, new Date(now - RETENTION_DAYS * 86_400_000).toISOString());
      rows.bookings = await cache.loadTable<BookingRow>(localDb, 'bookings');
    }
  }

  const holdRes = await cloud.fetchHolds();
  if (holdRes.ok) holds = holdRes.rows;

  await setMeta(localDb, 'missing_tables', JSON.stringify([...missing]));
  if (!firstError) {
    await setMeta(localDb, 'last_sync_at', String(now));
    useData.setState({ lastSyncAt: now });
  }
  useData.setState({ pulling: false, pullError: firstError });
  publish();
}

/** Sends everything due in the outbox (refreshing first). Concurrent calls share one run. */
export function sendNow(): Promise<void> {
  if (sendInFlight) return sendInFlight;
  sendInFlight = doSend().finally(() => {
    sendInFlight = null;
  });
  return sendInFlight;
}

async function doSend() {
  if (!db || !cloud.cloudAvailable) return;
  if (!(await ensureAccess())) return;
  const localDb = db;
  const { pending } = await counts(localDb);
  if (pending === 0) return;
  useData.setState({ sending: true });
  try {
    await sendOutbox(localDb, useData.getState().deviceId, {
      fetchBookings: () => cloud.fetchBookings(RETENTION_DAYS),
      upsertBooking: cloud.upsertBooking,
      deleteBooking: cloud.deleteBooking,
      fetchRowsByIds: cloud.fetchRowsByIds,
      upsertRow: cloud.upsertRow,
      now: Date.now,
    });
    rows.bookings = await cache.loadTable<BookingRow>(localDb, 'bookings');
  } finally {
    useData.setState({ sending: false });
    await refreshOutboxState(localDb);
    publish();
  }
}

/** Pull, then send. The order matters for the conflict check. */
export async function syncNow(): Promise<void> {
  await pullAll();
  await sendNow();
}

async function applyChange(c: cloud.Change) {
  if (!db) return;
  if (c.table === 'room_holds') {
    const row = c.row as RoomHoldRow | null;
    if (c.event === 'DELETE') holds = holds.filter((h) => h.id !== c.oldId);
    else if (row) holds = [...holds.filter((h) => h.id !== row.id), row];
    publish();
    return;
  }
  const table = c.table as CloudTable;
  const list = ((rows as Record<string, { id: string }[]>)[table] ??= []);
  if (c.event === 'DELETE') {
    if (!c.oldId) return; // needs REPLICA IDENTITY FULL on the table (contract 2.7)
    await cache.removeRow(db, table, c.oldId);
    (rows as Record<string, { id: string }[]>)[table] = list.filter((r) => r.id !== c.oldId);
  } else if (c.row) {
    const row = c.row as { id: string };
    await cache.upsertRows(db, table, [row], Date.now());
    const i = list.findIndex((r) => r.id === row.id);
    if (i >= 0) list[i] = row;
    else list.push(row);
  }
  publish();
}

function connectRealtime() {
  unsubscribeRealtime?.();
  const tables: cloud.RealtimeTable[] = [...CLOUD_TABLES.filter((t) => !missing.has(t)), 'room_holds'];
  unsubscribeRealtime = cloud.subscribe(
    tables,
    (c) => void applyChange(c),
    (s) => useData.setState({ realtime: s }),
  );
}

/** Starts the engine for a signed-in session. Idempotent. */
export async function startSync(): Promise<void> {
  if (running) return;
  running = true;
  db = (await getLocalDb()).db;
  await loadCache(db);
  if (!running) return;
  await syncNow();
  if (!running) return;
  connectRealtime();

  const localDb = db;
  poll = setInterval(() => void syncNow(), POLL_MS);
  const app = await CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      void syncNow();
      connectRealtime();
      poll ??= setInterval(() => void syncNow(), POLL_MS);
    } else if (poll) {
      clearInterval(poll); // no polling in the background
      poll = null;
    }
  });
  const net = await Network.addListener('networkStatusChange', ({ connected }) => {
    if (connected) {
      void syncNow();
      connectRealtime();
    }
  });
  // A new local write should go out without waiting for the next poll.
  const offOutbox = onOutboxChange(() => {
    void refreshOutboxState(localDb);
    void sendNow();
  });
  listeners.push(() => void app.remove(), () => void net.remove(), offOutbox);
}

export function stopSync(): void {
  running = false;
  access = 'unknown';
  unsubscribeRealtime?.();
  unsubscribeRealtime = null;
  if (poll) clearInterval(poll);
  poll = null;
  listeners.splice(0).forEach((off) => off());
  useData.setState({ realtime: 'off', pulling: false, sending: false, access: 'unknown' });
}

/** Sign-out: wipe the cached cloud rows and the in-memory copy. The outbox is cleared by the caller. */
export async function clearLocalData(): Promise<void> {
  const localDb = db ?? (await getLocalDb()).db;
  await cache.clearCache(localDb);
  await setMeta(localDb, 'last_sync_at', '');
  rows = {};
  holds = [];
  missing.clear();
}

import { App as CapApp } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { getLocalDb } from '@/db';
import { getMeta, setMeta } from '@/db/schema';
import { counts, listByStatus, nextDueAt, onOutboxChange, unresolvedEntityIds } from '@/db/outbox';
import type { SqlDb } from '@/db/types';
import { CLOUD_TABLES, OPTIONAL_TABLES, type BookingRow, type CloudTable, type RoomHoldRow } from '@/data/cloudRows';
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
 *   - realtime is the primary path: changes applied row by row, and a full
 *     pull whenever the channel comes back after dropping (to catch what was
 *     missed while it was down)
 *   - pull and send on foreground, on reconnect, and every 60 s while open
 *     (the fallback)
 *   - a local write is sent at once; a failed send is retried when its
 *     backoff ends, not at the next poll
 * Every pull REPLACES the local copy of each table (cache.replaceTable), so
 * nothing the cloud no longer has survives on the phone. Rows with an unsent
 * local change are the only exception, until that change is sent.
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
/** A send was asked for while one was running: run again when it ends, so a fresh write is not left for the next poll. */
let sendAgain = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let lastRealtime: 'off' | cloud.ChannelState = 'off';
let running = false;
/** Confirmed once per session; a pull never runs for an account that is not allowed. */
let access: 'unknown' | 'staff' | 'open' | 'denied' = 'unknown';

async function ensureAccess(): Promise<boolean> {
  if (access === 'staff' || access === 'open') return true;
  const res = await cloud.claimSeat();
  if (res.kind === 'error') {
    // Offline or the server is down: keep the cache, ask again later, and say so.
    useData.setState({ pullError: `Can't reach the cloud: ${res.message}` });
    return false;
  }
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
/** Outbox entity of a table's rows: bookings use 'booking', every other table its own name. */
const entityOf = (table: CloudTable) => (table === 'bookings' ? BOOKING_ENTITY : table);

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

  try {
    for (const table of CLOUD_TABLES) {
      const res = table === 'bookings' ? await cloud.fetchBookings(RETENTION_DAYS) : await cloud.fetchTable(table);
      if (!res.ok) {
        if (res.missing && OPTIONAL_TABLES.has(table)) {
          missing.add(table);
          continue;
        }
        // Keep the last good copy of this table; say which one failed.
        firstError ??= res.missing ? `Table ${table} is missing in the cloud` : `Could not read ${table}: ${res.error}`;
        continue;
      }
      missing.delete(table);
      await cache.replaceTable(localDb, table, res.rows, now, await unresolvedEntityIds(localDb, entityOf(table)));
      if (table === 'bookings') await cache.pruneHistory(localDb, new Date(now - RETENTION_DAYS * 86_400_000).toISOString());
      (rows as Record<string, unknown[]>)[table] = await cache.loadTable(localDb, table);
    }

    const holdRes = await cloud.fetchHolds();
    if (holdRes.ok) holds = holdRes.rows;

    await setMeta(localDb, 'missing_tables', JSON.stringify([...missing]));
    if (!firstError) {
      await setMeta(localDb, 'last_sync_at', String(now));
      useData.setState({ lastSyncAt: now });
    }
  } catch (e) {
    firstError = `Sync failed: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    useData.setState({ pulling: false, pullError: firstError });
    publish();
  }
}

/** Sends everything due in the outbox (refreshing first). Concurrent calls share one run. */
export function sendNow(): Promise<void> {
  if (sendInFlight) {
    sendAgain = true;
    return sendInFlight;
  }
  sendAgain = false;
  sendInFlight = doSend().finally(() => {
    sendInFlight = null;
    if (sendAgain && running) void sendNow();
  });
  return sendInFlight;
}

/** Wakes the sender when the earliest failed write's backoff ends (2 s, 4 s, 8 s …), instead of waiting for the 60 s poll. */
async function scheduleRetry(localDb: SqlDb) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (!running) return;
  const due = await nextDueAt(localDb);
  if (due === null) return;
  const wait = Math.max(0, due - Date.now());
  if (wait >= POLL_MS) return; // the poll gets there first
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void sendNow();
  }, wait + 50);
}

async function doSend() {
  if (!db || !cloud.cloudAvailable) return;
  if (!(await ensureAccess())) return;
  const localDb = db;
  const { pending } = await counts(localDb);
  if (pending === 0) return;
  useData.setState({ sending: true });
  let sendError: string | null = null;
  try {
    const report = await sendOutbox(localDb, useData.getState().deviceId, {
      fetchBookings: () => cloud.fetchBookings(RETENTION_DAYS),
      upsertBooking: cloud.upsertBooking,
      deleteBooking: cloud.deleteBooking,
      fetchRowsByIds: cloud.fetchRowsByIds,
      upsertRow: cloud.upsertRow,
      clearRoomStatus: cloud.clearRoomStatus,
      now: Date.now,
    });
    if (report.skipped) sendError = `Changes not sent: ${report.skipped}`;
    else if (report.failed > 0) {
      const waiting = await listByStatus(localDb, 'pending');
      const why = waiting.find((i) => i.lastError)?.lastError ?? 'no connection';
      sendError = `${report.failed} change${report.failed === 1 ? '' : 's'} not sent yet (${why}). Retrying.`;
    }
    rows.bookings = await cache.loadTable<BookingRow>(localDb, 'bookings');
  } catch (e) {
    sendError = `Changes not sent: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    useData.setState({ sending: false, sendError });
    await refreshOutboxState(localDb);
    await scheduleRetry(localDb);
    publish();
  }
}

/** Pull, then send. The order matters for the conflict check. */
export async function syncNow(): Promise<void> {
  await pullAll();
  await sendNow();
  // Desk ID photos taken offline go up with the sync (14 Dec 2026).
  void import('@/data/deskIdPhotos').then((m) => m.flushDeskIdPhotos()).catch(() => undefined);
  void import('@/data/purchasePhotos').then((m) => m.retryPhotoUploads()).catch(() => undefined);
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
  // An unsent local change to this row wins until it is sent (as on a pull).
  const changedId = c.event === 'DELETE' ? c.oldId : (c.row as { id: string } | null)?.id;
  if (changedId && (await unresolvedEntityIds(db, entityOf(table))).has(changedId)) return;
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
    (s) => {
      // Back after a drop: events sent while it was down are lost, so pull once.
      if (s === 'live' && lastRealtime === 'down') void syncNow();
      lastRealtime = s;
      useData.setState({ realtime: s });
    },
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
  lastRealtime = 'off';
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (poll) clearInterval(poll);
  poll = null;
  listeners.splice(0).forEach((off) => off());
  useData.setState({ realtime: 'off', pulling: false, sending: false, access: 'unknown', pullError: null, sendError: null });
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

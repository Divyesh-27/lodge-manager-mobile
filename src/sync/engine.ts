import { App as CapApp } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { getLocalDb } from '@/db';
import { getMeta, setMeta } from '@/db/schema';
import type { SqlDb } from '@/db/types';
import { CLOUD_TABLES, OPTIONAL_TABLES, SNAPSHOT_TABLES, type BookingRow, type CloudTable } from '@/data/cloudRows';
import * as cache from '@/data/cache';
import { deriveData, type RowsByTable } from '@/data/derive';
import { useData } from '@/data/store';
import * as cloud from './cloud';

/**
 * Pulls the cloud into the local cache and keeps the store in step.
 *   - on start: load the cache (works offline), then pull
 *   - realtime changes applied row by row
 *   - pull on foreground, on reconnect, and every 60 s while the app is open
 * Nothing here writes to the cloud; the outbox sender arrives in Phase 2.
 */

export const RETENTION_DAYS = 30;
const POLL_MS = 60_000;

let db: SqlDb | null = null;
let rows: RowsByTable = {};
const missing = new Set<CloudTable>();
let unsubscribeRealtime: (() => void) | null = null;
let poll: ReturnType<typeof setInterval> | null = null;
const listeners: Array<() => void> = [];
let pullInFlight: Promise<void> | null = null;
let running = false;

function publish() {
  useData.setState({ ...deriveData(rows, missing), missingTables: [...missing] });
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
  for (const t of (missingMeta ? (JSON.parse(missingMeta) as CloudTable[]) : [])) missing.add(t);
  useData.setState({ cacheLoaded: true, lastSyncAt: last ? Number(last) : null });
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
      await cache.mergeBookings(localDb, res.rows as BookingRow[], now);
      await cache.pruneHistory(localDb, new Date(now - RETENTION_DAYS * 86_400_000).toISOString());
      rows.bookings = await cache.loadTable<BookingRow>(localDb, 'bookings');
    }
  }

  await setMeta(localDb, 'missing_tables', JSON.stringify([...missing]));
  if (!firstError) {
    await setMeta(localDb, 'last_sync_at', String(now));
    useData.setState({ lastSyncAt: now });
  }
  useData.setState({ pulling: false, pullError: firstError });
  publish();
}

async function applyChange(c: cloud.Change) {
  if (!db) return;
  const list = ((rows as Record<string, { id: string }[]>)[c.table] ??= []);
  if (c.event === 'DELETE') {
    if (!c.oldId) return; // needs REPLICA IDENTITY FULL on the table (contract 2.7)
    await cache.removeRow(db, c.table, c.oldId);
    (rows as Record<string, { id: string }[]>)[c.table] = list.filter((r) => r.id !== c.oldId);
  } else if (c.row) {
    await cache.upsertRows(db, c.table, [c.row], Date.now());
    const i = list.findIndex((r) => r.id === c.row!.id);
    if (i >= 0) list[i] = c.row;
    else list.push(c.row);
  }
  publish();
}

function connectRealtime() {
  unsubscribeRealtime?.();
  unsubscribeRealtime = cloud.subscribe(
    CLOUD_TABLES.filter((t) => !missing.has(t)),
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
  await pullAll();
  if (!running) return;
  connectRealtime();

  poll = setInterval(() => void pullAll(), POLL_MS);
  const app = await CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      void pullAll();
      connectRealtime();
      poll ??= setInterval(() => void pullAll(), POLL_MS);
    } else if (poll) {
      clearInterval(poll); // no polling in the background
      poll = null;
    }
  });
  const net = await Network.addListener('networkStatusChange', ({ connected }) => {
    if (connected) {
      void pullAll();
      connectRealtime();
    }
  });
  listeners.push(() => void app.remove(), () => void net.remove());
}

export function stopSync(): void {
  running = false;
  unsubscribeRealtime?.();
  unsubscribeRealtime = null;
  if (poll) clearInterval(poll);
  poll = null;
  listeners.splice(0).forEach((off) => off());
  useData.setState({ realtime: 'off', pulling: false });
}

/** Sign-out: wipe the cached cloud rows and the in-memory copy. The outbox is cleared by the caller. */
export async function clearLocalData(): Promise<void> {
  const localDb = db ?? (await getLocalDb()).db;
  await cache.clearCache(localDb);
  await setMeta(localDb, 'last_sync_at', '');
  rows = {};
  missing.clear();
}

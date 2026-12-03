import { create } from 'zustand';
import type { OutboxItem } from '@/db/outbox';
import type { CloudTable, RoomHoldRow } from './cloudRows';
import { EMPTY_DATA, type DerivedData } from './derive';

export interface SyncMeta {
  /** True once the local cache has been read, even if it was empty. */
  cacheLoaded: boolean;
  lastSyncAt: number | null;
  pulling: boolean;
  sending: boolean;
  pullError: string | null;
  /** Why queued changes did not go out on the last send (null when they did, or nothing was queued). */
  sendError: string | null;
  realtime: 'off' | 'connecting' | 'live' | 'down';
  /** Backend tables that do not exist yet (docs/BACKEND_CONTRACT.md). */
  missingTables: CloudTable[];
  /** This device's id, used for room holds and echo detection. */
  deviceId: string;
  /** Room holds from every device, expiry enforced when read (src/sync/holds.ts). */
  holds: RoomHoldRow[];
  /** Rows with a queued change (any table), shown as "Pending" until sent. */
  pendingIds: string[];
  /** Conflicts waiting for the user (More > Needs attention). */
  needsAttention: OutboxItem[];
  /** Whether the signed-in account may sync (see cloud.claimSeat). */
  access: 'unknown' | 'staff' | 'open' | 'denied';
}

export type DataState = DerivedData & SyncMeta;

export const useData = create<DataState>()(() => ({
  ...EMPTY_DATA,
  cacheLoaded: false,
  lastSyncAt: null,
  pulling: false,
  sending: false,
  pullError: null,
  sendError: null,
  realtime: 'off',
  missingTables: [],
  deviceId: '',
  holds: [],
  pendingIds: [],
  needsAttention: [],
  access: 'unknown',
}));

export function resetData() {
  useData.setState({
    ...EMPTY_DATA,
    cacheLoaded: true,
    lastSyncAt: null,
    pullError: null,
    sendError: null,
    missingTables: [],
    holds: [],
    pendingIds: [],
    needsAttention: [],
    access: 'unknown',
  });
}

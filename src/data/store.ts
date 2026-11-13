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
  realtime: 'off' | 'connecting' | 'live' | 'down';
  /** Backend tables that do not exist yet (docs/BACKEND_CONTRACT.md). */
  missingTables: CloudTable[];
  /** This device's id, used for room holds and echo detection. */
  deviceId: string;
  /** Room holds from every device, expiry enforced when read (src/sync/holds.ts). */
  holds: RoomHoldRow[];
  /** Bookings with a queued change, shown as "Pending" until sent. */
  pendingBookingIds: string[];
  /** Conflicts waiting for the user (More > Needs attention). */
  needsAttention: OutboxItem[];
}

export type DataState = DerivedData & SyncMeta;

export const useData = create<DataState>()(() => ({
  ...EMPTY_DATA,
  cacheLoaded: false,
  lastSyncAt: null,
  pulling: false,
  sending: false,
  pullError: null,
  realtime: 'off',
  missingTables: [],
  deviceId: '',
  holds: [],
  pendingBookingIds: [],
  needsAttention: [],
}));

export function resetData() {
  useData.setState({
    ...EMPTY_DATA,
    cacheLoaded: true,
    lastSyncAt: null,
    pullError: null,
    missingTables: [],
    holds: [],
    pendingBookingIds: [],
    needsAttention: [],
  });
}

import { create } from 'zustand';
import type { CloudTable } from './cloudRows';
import { EMPTY_DATA, type DerivedData } from './derive';

export interface SyncMeta {
  /** True once the local cache has been read, even if it was empty. */
  cacheLoaded: boolean;
  lastSyncAt: number | null;
  pulling: boolean;
  pullError: string | null;
  realtime: 'off' | 'connecting' | 'live' | 'down';
  /** Backend tables that do not exist yet (docs/BACKEND_CONTRACT.md). */
  missingTables: CloudTable[];
}

export type DataState = DerivedData & SyncMeta;

export const useData = create<DataState>()(() => ({
  ...EMPTY_DATA,
  cacheLoaded: false,
  lastSyncAt: null,
  pulling: false,
  pullError: null,
  realtime: 'off',
  missingTables: [],
}));

export function resetData() {
  useData.setState({ ...EMPTY_DATA, cacheLoaded: true, lastSyncAt: null, pullError: null, missingTables: [] });
}

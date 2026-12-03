import { useEffect, useState } from 'react';
import { Network } from '@capacitor/network';
import { getLocalDb } from '@/db';
import { counts, onOutboxChange, type OutboxCounts } from '@/db/outbox';
import { useData } from '@/data/store';
import { syncChip, type SyncChip } from './chip';

export interface SyncStatus {
  chip: SyncChip;
  counts: OutboxCounts;
  online: boolean;
  dbError: string | null;
  /** Phase 0: nothing syncs yet, so this stays null. */
  lastSyncAt: number | null;
}

/** Live sync chip state from the local outbox and the phone's connectivity. No network calls. */
export function useSyncStatus(): SyncStatus {
  const [online, setOnline] = useState(true);
  const [c, setC] = useState<OutboxCounts>({ pending: 0, needsAttention: 0 });
  const [dbError, setDbError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const { db } = await getLocalDb();
        const next = await counts(db);
        if (alive) {
          setC(next);
          setDbError(null);
        }
      } catch (e) {
        if (alive) setDbError(e instanceof Error ? e.message : String(e));
      }
    };
    void refresh();
    const off = onOutboxChange(() => void refresh());
    return () => {
      alive = false;
      off();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void Network.getStatus().then((s) => alive && setOnline(s.connected)).catch(() => undefined);
    const handle = Network.addListener('networkStatusChange', (s) => setOnline(s.connected));
    return () => {
      alive = false;
      void handle.then((h) => h.remove());
    };
  }, []);

  const error = useData((s) => !!(s.pullError || s.sendError));
  return { chip: syncChip({ online, ...c, error }), counts: c, online, dbError, lastSyncAt: null };
}

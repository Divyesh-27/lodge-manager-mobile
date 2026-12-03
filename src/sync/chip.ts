export type SyncChipKind = 'synced' | 'pending' | 'offline' | 'attention' | 'error';

export interface SyncChipInput {
  online: boolean;
  pending: number;
  needsAttention: number;
  /** The last pull or send failed while online (useData pullError / sendError). */
  error?: boolean;
}

export interface SyncChip {
  kind: SyncChipKind;
  label: string;
}

/**
 * What the sync chip shows. Needs attention wins (the user must act), then
 * Offline, then Sync error (online but the cloud did not answer), then
 * Pending N, else Synced.
 */
export function syncChip({ online, pending, needsAttention, error = false }: SyncChipInput): SyncChip {
  if (needsAttention > 0) return { kind: 'attention', label: `Needs attention ${needsAttention}` };
  if (!online) return { kind: 'offline', label: 'Offline' };
  if (error) return { kind: 'error', label: pending > 0 ? `Sync error · ${pending} waiting` : 'Sync error' };
  if (pending > 0) return { kind: 'pending', label: `Pending ${pending}` };
  return { kind: 'synced', label: 'Synced' };
}

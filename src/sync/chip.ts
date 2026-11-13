export type SyncChipKind = 'synced' | 'pending' | 'offline' | 'attention';

export interface SyncChipInput {
  online: boolean;
  pending: number;
  needsAttention: number;
}

export interface SyncChip {
  kind: SyncChipKind;
  label: string;
}

/**
 * What the sync chip shows. Needs attention wins (the user must act), then
 * Offline, then Pending N, else Synced.
 */
export function syncChip({ online, pending, needsAttention }: SyncChipInput): SyncChip {
  if (needsAttention > 0) return { kind: 'attention', label: `Needs attention ${needsAttention}` };
  if (!online) return { kind: 'offline', label: 'Offline' };
  if (pending > 0) return { kind: 'pending', label: `Pending ${pending}` };
  return { kind: 'synced', label: 'Synced' };
}

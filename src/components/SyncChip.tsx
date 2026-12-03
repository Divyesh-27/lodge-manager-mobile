import { CloudCheck, CloudOff, CloudUpload, TriangleAlert } from 'lucide-react';
import type { SyncChip as Chip } from '@/sync/chip';

const STYLE: Record<Chip['kind'], { cls: string; Icon: typeof CloudCheck }> = {
  synced: { cls: 'bg-status-available/15 text-status-available', Icon: CloudCheck },
  pending: { cls: 'bg-status-reserved/15 text-status-reserved', Icon: CloudUpload },
  offline: { cls: 'bg-muted/30 text-muted-foreground', Icon: CloudOff },
  attention: { cls: 'bg-status-maintenance/15 text-status-maintenance', Icon: TriangleAlert },
  error: { cls: 'bg-destructive/15 text-destructive', Icon: TriangleAlert },
};

export function SyncChip({ chip }: { chip: Chip }) {
  const { cls, Icon } = STYLE[chip.kind];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${cls}`}>
      <Icon size={14} aria-hidden />
      {chip.label}
    </span>
  );
}

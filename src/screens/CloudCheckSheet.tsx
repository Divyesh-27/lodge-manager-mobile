import { useState } from 'react';
import { CircleAlert, CircleCheck, Clock, RefreshCw } from 'lucide-react';
import { Button, Notice, Sheet } from '@/components/ui';
import { useData } from '@/data/store';
import { getLocalDb } from '@/db';
import { listByStatus } from '@/db/outbox';
import { formatInstant } from '@/lib/datetime';
import * as cloud from '@/sync/cloud';
import { CHECK_ITEMS, compareCounts, localCounts, type CheckRow, type CheckState } from '@/sync/cloudCheck';
import { syncNow } from '@/sync/engine';

const STATE: Record<CheckState, { cls: string; Icon: typeof CircleCheck; label: string }> = {
  match: { cls: 'text-status-available', Icon: CircleCheck, label: 'Same' },
  pending: { cls: 'text-status-reserved', Icon: Clock, label: 'Waiting to send' },
  differs: { cls: 'text-status-maintenance', Icon: CircleAlert, label: 'Different' },
  missing: { cls: 'text-muted-foreground', Icon: CircleAlert, label: 'Not in cloud yet' },
  error: { cls: 'text-destructive', Icon: CircleAlert, label: 'Could not check' },
};

/** Counts on the phone next to counts in the cloud (More > Cloud check). */
export function CloudCheckSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<CheckRow[] | null>(null);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (syncFirst: boolean) => {
    setBusy(true);
    try {
      if (syncFirst) await syncNow();
      const results = await Promise.all(CHECK_ITEMS.map((i) => cloud.countCloud(i.key)));
      const byKey = Object.fromEntries(CHECK_ITEMS.map((i, n) => [i.key, results[n]])) as Parameters<typeof compareCounts>[1];
      const { db } = await getLocalDb();
      const outbox = [...(await listByStatus(db, 'pending')), ...(await listByStatus(db, 'sending'))];
      setRows(compareCounts(localCounts(useData.getState()), byKey, outbox));
      setCheckedAt(Date.now());
    } finally {
      setBusy(false);
    }
  };

  const allSame = rows?.every((r) => r.state === 'match');

  return (
    <Sheet open={open} onClose={onClose} title="Cloud check">
      <p className="text-sm text-muted-foreground">Counts what this phone holds against what the cloud holds, the same way on both sides.</p>

      {rows && (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="grid grid-cols-[1fr_56px_56px] gap-2 border-b px-4 py-2 text-xs font-semibold uppercase text-muted-foreground">
            <span>What</span>
            <span className="text-right">Phone</span>
            <span className="text-right">Cloud</span>
          </div>
          {rows.map((r) => {
            const s = STATE[r.state];
            return (
              <div key={r.key} className="border-b px-4 py-3 last:border-b-0">
                <div className="grid grid-cols-[1fr_56px_56px] items-center gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                    <s.Icon size={16} className={`shrink-0 ${s.cls}`} aria-label={s.label} />
                    <span className="truncate">{r.label}</span>
                  </span>
                  <span className="text-right font-mono text-sm">{r.local}</span>
                  <span className="text-right font-mono text-sm">{r.cloud ?? '–'}</span>
                </div>
                {r.note && <p className={`mt-1 pl-6 text-xs ${s.cls}`}>{r.note}</p>}
              </div>
            );
          })}
        </div>
      )}

      {rows && (
        <Notice tone={allSame ? 'info' : 'warn'}>
          {allSame ? 'The phone and the cloud agree.' : 'Something differs. Sync first and check again; anything still different needs a look on the desktop.'}
          {checkedAt ? ` Checked ${formatInstant(checkedAt)}.` : ''}
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => void run(false)}>
          Check now
        </Button>
        <Button disabled={busy} onClick={() => void run(true)}>
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} aria-hidden /> Sync, then check
        </Button>
      </div>
    </Sheet>
  );
}

import { RefreshCw, TriangleAlert } from 'lucide-react';
import { useData } from '@/data/store';
import { syncNow } from '@/sync/engine';

/**
 * A failed pull or send, said out loud above the tab bar instead of only in
 * the menu. Offline is not an error (the chip already says Offline), so this
 * shows only while the phone has a connection and the cloud still failed.
 * Saved changes are safe in the outbox either way.
 */
export function SyncErrorBanner({ online }: { online: boolean }) {
  const pullError = useData((s) => s.pullError);
  const sendError = useData((s) => s.sendError);
  const busy = useData((s) => s.pulling || s.sending);
  const message = sendError ?? pullError;
  if (!online || !message) return null;

  return (
    <div role="alert" className="flex items-center gap-3 border-t border-destructive/40 bg-destructive/10 px-4 py-2">
      <TriangleAlert size={20} className="shrink-0 text-destructive" aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">Sync problem</div>
        <div className="break-words text-muted-foreground">{message}</div>
      </div>
      <button
        type="button"
        onClick={() => void syncNow()}
        disabled={busy}
        className="flex min-h-touch min-w-touch shrink-0 items-center justify-center gap-1 rounded-lg px-3 text-sm font-semibold text-accent active:bg-accent/10 disabled:opacity-50"
      >
        <RefreshCw size={16} className={busy ? 'animate-spin' : ''} aria-hidden /> {busy ? 'Trying' : 'Retry'}
      </button>
    </div>
  );
}

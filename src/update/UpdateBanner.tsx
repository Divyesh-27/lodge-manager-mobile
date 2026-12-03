import { Download } from 'lucide-react';
import { Button } from '@/components/ui';
import { formatBytes } from './release';
import { dismissUpdate, downloadUpdate, installUpdate, useUpdate } from './updater';

/** The "Update available" strip above the tab bar. Hidden after "Later" until the next app start. */
export function UpdateBanner() {
  const { status, update, progress, error, dismissedVersion } = useUpdate();
  if (!update || dismissedVersion === update.version) return null;
  if (!['available', 'downloading', 'ready', 'needsPermission', 'error'].includes(status)) return null;

  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : null;

  return (
    <div role="status" className="border-t border-accent/30 bg-accent/10 px-4 py-3">
      <div className="flex items-start gap-3">
        <Download size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">Update available (v{update.version})</div>
          <div className="text-sm text-muted-foreground">
            {status === 'downloading'
              ? `Downloading… ${pct ?? 0}% of ${formatBytes(progress?.total || update.apk.size)}`
              : status === 'ready'
                ? 'Downloaded. Tap Install, then confirm in Android.'
                : status === 'needsPermission'
                  ? 'In the settings that opened, turn on "Allow from this source", come back, then tap Install.'
                  : status === 'error'
                    ? error
                    : `${formatBytes(update.apk.size)} · You are on v${__APP_VERSION__}`}
          </div>
          {status === 'downloading' && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-accent/20" aria-hidden>
              <div className="h-full bg-accent transition-[width]" style={{ width: `${pct ?? 0}%` }} />
            </div>
          )}
        </div>
      </div>
      {status !== 'downloading' && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={dismissUpdate}>
            Later
          </Button>
          {status === 'ready' || status === 'needsPermission' ? (
            <Button onClick={() => void installUpdate()}>Install</Button>
          ) : (
            <Button onClick={() => void downloadUpdate()}>{status === 'error' ? 'Try again' : 'Update'}</Button>
          )}
        </div>
      )}
    </div>
  );
}

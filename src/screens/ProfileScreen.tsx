import { useEffect, useState } from 'react';
import { Download, LogOut, RefreshCw } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { SyncChip } from '@/components/SyncChip';
import { Button, Row, Section } from '@/components/ui';
import { getLocalDb, type LocalDb } from '@/db';
import { useData } from '@/data/store';
import { useBackHandler } from '@/lib/backStack';
import { relativeTime } from '@/lib/format';
import { supabaseHost } from '@/lib/supabase';
import { HOTEL } from '@/print/advanceReceipt';
import logoUrl from '@/print/assets/mauli-logo.png?url';
import * as cloud from '@/sync/cloud';
import { clearLocalData, stopSync, syncNow } from '@/sync/engine';
import type { SyncStatus } from '@/sync/useSyncStatus';
import { checkForUpdate, downloadUpdate, installUpdate, useUpdate, type UpdateState } from '@/update/updater';

const ACCESS_LABEL: Record<string, string> = {
  unknown: 'Checking…',
  staff: 'Staff (lodge account)',
  open: 'Open (staff-only not on yet)',
  denied: 'Not on the staff list',
};

const REALTIME_LABEL: Record<string, string> = {
  off: 'Off',
  connecting: 'Connecting…',
  live: 'Live',
  down: 'Down (checking every 60 s)',
};

/** The hotel and this phone at a glance: hotel details, account, app version and update, device and sync. */
export function ProfileScreen({ onClose, sync, email }: { onClose: () => void; sync: SyncStatus; email: string | null }) {
  const { invoiceSettings, lastSyncAt, pulling, sending, pullError, sendError, realtime, missingTables, access } = useData();
  const [local, setLocal] = useState<LocalDb | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const busy = pulling || sending;
  useBackHandler(true, onClose);

  useEffect(() => {
    void getLocalDb().then(setLocal).catch(() => undefined);
  }, []);

  const signOut = async () => {
    const n = sync.counts.pending + sync.counts.needsAttention;
    if (n > 0 && !window.confirm(`${n} change${n === 1 ? ' has' : 's have'} not synced yet and will be lost. Sign out anyway?`)) return;
    setSigningOut(true);
    try {
      stopSync();
      await cloud.signOut();
      await clearLocalData();
      if (local) await local.db.run('DELETE FROM outbox');
    } finally {
      setSigningOut(false);
    }
  };

  const gstin = invoiceSettings?.gst_number?.trim();

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background" style={{ animation: 'slide-in-right 220ms cubic-bezier(0.22, 1, 0.36, 1) both' }}>
      <ScreenHeader title="Profile" onBack={onClose} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 pb-safe stagger">
        {/* Hotel */}
        <div className="flex flex-col items-center gap-2 rounded-2xl border bg-card px-4 py-5 text-center">
          <img src={logoUrl} alt="" className="h-20 w-20 rounded-full bg-white object-contain p-1 shadow" />
          <p className="text-xl font-bold">{HOTEL.name}</p>
          <p className="text-sm text-muted-foreground">{HOTEL.proprietor}</p>
          <p className="text-sm text-muted-foreground">{HOTEL.address}</p>
          <p className="text-sm text-muted-foreground">{HOTEL.mobile}</p>
          <p className="rounded-full bg-secondary px-3 py-1 text-sm font-bold">GSTIN: {gstin || 'not set (Admin → Invoice)'}</p>
        </div>

        <Section title="Account">
          <Row label="Signed in as"><span className="truncate">{email ?? 'Not signed in'}</span></Row>
          <Row label="Access">{ACCESS_LABEL[access] ?? access}</Row>
          <div className="p-2">
            <Button variant="outline" className="w-full" onClick={() => void signOut()} disabled={signingOut}>
              <LogOut size={18} aria-hidden /> {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
          </div>
        </Section>

        <Section title="App">
          <Row label="Version">v{__APP_VERSION__}</Row>
          <UpdateRow />
        </Section>

        <Section
          title="This device and sync"
          action={
            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={busy || !sync.online}
              className="flex min-h-touch items-center gap-1 px-2 text-sm font-semibold text-accent disabled:opacity-40"
            >
              <RefreshCw size={14} className={busy ? 'animate-spin' : ''} aria-hidden /> {pulling ? 'Syncing…' : sending ? 'Sending…' : 'Sync now'}
            </button>
          }
        >
          <Row label="Status"><SyncChip chip={sync.chip} /></Row>
          <Row label="Last sync">{lastSyncAt ? relativeTime(lastSyncAt) : 'Never'}</Row>
          <Row label="Live updates">{REALTIME_LABEL[realtime]}</Row>
          <Row label="Waiting to send">{sync.counts.pending}</Row>
          {pullError && <Row label="Last error">{pullError}</Row>}
          {sendError && <Row label="Sending">{sendError}</Row>}
          {missingTables.length > 0 && <Row label="Not synced yet">{missingTables.join(', ')}</Row>}
          <Row label="Device id"><span className="truncate">{local?.deviceId ?? '…'}</span></Row>
          <Row label="Local database">
            {sync.dbError ? `Error: ${sync.dbError}` : local ? `v${local.schemaVersion}${local.db.persistent ? '' : ' (browser preview)'}` : 'Opening…'}
          </Row>
          <Row label="Server"><span className="truncate">{supabaseHost}</span></Row>
        </Section>
      </div>
    </div>
  );
}

const UPDATE_TEXT: Partial<Record<UpdateState['status'], string>> = {
  checking: 'Checking…',
  upToDate: 'This is the latest version.',
  noReleases: 'No releases published yet.',
  downloading: 'Downloading…',
  ready: 'Downloaded, ready to install.',
  needsPermission: 'Allow "Install unknown apps" for this app, then tap Install.',
};

/** "Check for updates", and what the last check found. */
function UpdateRow() {
  const { status, update, error, lastCheckedAt } = useUpdate();
  const text =
    status === 'available' && update
      ? `Version ${update.version} is available.`
      : status === 'error'
        ? error
        : UPDATE_TEXT[status] ?? (lastCheckedAt ? `Checked ${relativeTime(lastCheckedAt)}` : null);
  const action =
    status === 'available' || (status === 'error' && update)
      ? { label: `Update to v${update!.version}`, run: downloadUpdate }
      : status === 'ready' || status === 'needsPermission'
        ? { label: 'Install update', run: installUpdate }
        : { label: 'Check for updates', run: () => checkForUpdate() };
  const busy = status === 'checking' || status === 'downloading';
  return (
    <div className="space-y-2 p-2">
      <Button variant={status === 'available' || status === 'ready' ? 'primary' : 'outline'} className="w-full" disabled={busy} onClick={() => void action.run()}>
        <Download size={18} aria-hidden /> {busy ? UPDATE_TEXT[status] : action.label}
      </Button>
      {text && !busy && <p className="px-2 text-sm text-muted-foreground">{text}</p>}
    </div>
  );
}

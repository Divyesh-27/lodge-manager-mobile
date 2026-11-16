import { useEffect, useState } from 'react';
import { ChartColumn, ChevronRight, CloudCheck, LogOut, Moon, RefreshCw, Sun, SunMoon, TriangleAlert } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { SyncChip } from '@/components/SyncChip';
import { Button, Row, Section } from '@/components/ui';
import { getLocalDb, type LocalDb } from '@/db';
import { useData } from '@/data/store';
import { relativeTime } from '@/lib/format';
import { supabaseHost } from '@/lib/supabase';
import * as cloud from '@/sync/cloud';
import { clearLocalData, stopSync, syncNow } from '@/sync/engine';
import type { SyncStatus } from '@/sync/useSyncStatus';
import type { ThemePref } from '@/theme/theme';
import { CloudCheckSheet } from './CloudCheckSheet';
import { NeedsAttentionSheet } from './NeedsAttentionSheet';
import { RevenueScreen } from './revenue/RevenueScreen';

const THEMES: { id: ThemePref; label: string; Icon: typeof Sun }[] = [
  { id: 'system', label: 'System', Icon: SunMoon },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
];

const ACCESS_LABEL = {
  unknown: 'Checking…',
  staff: 'The lodge account (staff list)',
  open: 'Open (staff-only not switched on yet)',
  denied: 'Not on the staff list',
};

function NavRow({ icon, title, subtitle, onClick }: { icon: React.ReactNode; title: string; subtitle: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[64px] w-full items-center gap-3 border-b px-4 text-left last:border-b-0 active:bg-secondary">
      <span className="text-accent" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{title}</span>
        <span className="block truncate text-sm text-muted-foreground">{subtitle}</span>
      </span>
      <ChevronRight size={20} aria-hidden />
    </button>
  );
}

const REALTIME_LABEL = { off: 'Off', connecting: 'Connecting…', live: 'Live', down: 'Down (polling every 60 s)' };

export function MoreScreen({ sync, theme, onTheme, email }: { sync: SyncStatus; theme: ThemePref; onTheme: (t: ThemePref) => void; email: string | null }) {
  const [local, setLocal] = useState<LocalDb | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [attentionOpen, setAttentionOpen] = useState(false);
  const [revenueOpen, setRevenueOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const { lastSyncAt, pulling, sending, pullError, realtime, missingTables, needsAttention, access } = useData();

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

  const busy = pulling || sending;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="More" right={<SyncChip chip={sync.chip} />} />
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {needsAttention.length > 0 && (
          <button
            type="button"
            onClick={() => setAttentionOpen(true)}
            className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-status-maintenance/40 bg-status-maintenance/10 px-4 text-left"
          >
            <TriangleAlert size={22} className="text-status-maintenance" aria-hidden />
            <span className="flex-1">
              <span className="block text-base font-semibold">
                {needsAttention.length} change{needsAttention.length === 1 ? '' : 's'} need attention
              </span>
              <span className="block text-sm text-muted-foreground">The desktop kept its version. Decide what happens to yours.</span>
            </span>
            <ChevronRight size={20} aria-hidden />
          </button>
        )}

        <div className="overflow-hidden rounded-xl border bg-card">
          <NavRow icon={<ChartColumn size={20} />} title="Revenue" subtitle="Daily, monthly and yearly, as on the desktop" onClick={() => setRevenueOpen(true)} />
          <NavRow icon={<CloudCheck size={20} />} title="Cloud check" subtitle="Counts on this phone next to the cloud" onClick={() => setCheckOpen(true)} />
        </div>

        <Section
          title="Sync"
          action={
            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={busy || !sync.online}
              className="flex min-h-touch items-center gap-1 px-2 text-sm font-semibold text-accent disabled:opacity-40"
            >
              <RefreshCw size={16} className={busy ? 'animate-spin' : ''} aria-hidden /> {pulling ? 'Syncing…' : sending ? 'Sending…' : 'Sync now'}
            </button>
          }
        >
          <Row label="Status">
            <SyncChip chip={sync.chip} />
          </Row>
          <Row label="Last sync">{lastSyncAt ? relativeTime(lastSyncAt) : 'Never'}</Row>
          <Row label="Live updates">{REALTIME_LABEL[realtime]}</Row>
          {pullError && <Row label="Last error">{pullError}</Row>}
          <Row label="Waiting to send">{sync.counts.pending}</Row>
          <Row label="Needs attention">{sync.counts.needsAttention}</Row>
          {missingTables.length > 0 && <Row label="Not synced yet">{missingTables.join(', ')} (backend pending)</Row>}
          <Row label="Server">{supabaseHost}</Row>
        </Section>

        <Section title="Account">
          <Row label="Signed in as">{email ?? '-'}</Row>
          <Row label="Access">{ACCESS_LABEL[access]}</Row>
          <div className="p-2">
            <Button variant="outline" className="w-full" onClick={() => void signOut()} disabled={signingOut}>
              <LogOut size={18} aria-hidden /> {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
          </div>
        </Section>

        <Section title="Appearance">
          <div className="grid grid-cols-3 gap-2 p-2">
            {THEMES.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onTheme(id)}
                aria-pressed={theme === id}
                className={`flex min-h-touch flex-col items-center justify-center gap-1 rounded-lg text-sm font-medium ${
                  theme === id ? 'bg-accent text-accent-foreground' : 'bg-secondary text-secondary-foreground'
                }`}
              >
                <Icon size={18} aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Device">
          <Row label="App version">{__APP_VERSION__}</Row>
          <Row label="Local database">
            {sync.dbError ? `Error: ${sync.dbError}` : local ? `v${local.schemaVersion}${local.db.persistent ? '' : ' (browser preview, not saved)'}` : 'Opening…'}
          </Row>
          <Row label="Device id">{local?.deviceId ?? '…'}</Row>
        </Section>
      </div>

      <NeedsAttentionSheet open={attentionOpen} onClose={() => setAttentionOpen(false)} />
      <CloudCheckSheet open={checkOpen} onClose={() => setCheckOpen(false)} />
      {revenueOpen && <RevenueScreen onClose={() => setRevenueOpen(false)} />}
    </div>
  );
}

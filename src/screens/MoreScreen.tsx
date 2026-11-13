import { useEffect, useState } from 'react';
import { LogOut, Moon, RefreshCw, Sun, SunMoon } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { SyncChip } from '@/components/SyncChip';
import { Button, Row, Section } from '@/components/ui';
import { getLocalDb, type LocalDb } from '@/db';
import { discard, enqueue, listByStatus } from '@/db/outbox';
import { useData } from '@/data/store';
import { relativeTime } from '@/lib/format';
import { supabaseHost } from '@/lib/supabase';
import * as cloud from '@/sync/cloud';
import { clearLocalData, pullAll, stopSync } from '@/sync/engine';
import type { SyncStatus } from '@/sync/useSyncStatus';
import type { ThemePref } from '@/theme/theme';

/** Phase 0 only: entity name of the on-device outbox test rows. Remove with the dev section in Phase 2. */
const DEV_TEST_ENTITY = 'phase0_test';

const THEMES: { id: ThemePref; label: string; Icon: typeof Sun }[] = [
  { id: 'system', label: 'System', Icon: SunMoon },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
];

const REALTIME_LABEL = { off: 'Off', connecting: 'Connecting…', live: 'Live', down: 'Down (polling every 60 s)' };

export function MoreScreen({ sync, theme, onTheme, email }: { sync: SyncStatus; theme: ThemePref; onTheme: (t: ThemePref) => void; email: string | null }) {
  const [local, setLocal] = useState<LocalDb | null>(null);
  const [devCount, setDevCount] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const { lastSyncAt, pulling, pullError, realtime, missingTables } = useData();

  useEffect(() => {
    void getLocalDb().then(setLocal).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!local) return;
    void listByStatus(local.db, 'pending').then((items) => setDevCount(items.filter((i) => i.entity === DEV_TEST_ENTITY).length));
  }, [local, sync.counts]);

  const addTest = async () => {
    if (!local) return;
    await enqueue(local.db, { entity: DEV_TEST_ENTITY, entityId: crypto.randomUUID(), op: 'insert', payload: { note: 'outbox persistence test' } });
  };
  const clearTests = async () => {
    if (!local) return;
    const items = await listByStatus(local.db, 'pending');
    for (const i of items) if (i.entity === DEV_TEST_ENTITY) await discard(local.db, i.id);
  };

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

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="More" right={<SyncChip chip={sync.chip} />} />
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <Section
          title="Sync"
          action={
            <button type="button" onClick={() => void pullAll()} disabled={pulling || !sync.online} className="flex min-h-touch items-center gap-1 px-2 text-sm font-semibold text-accent disabled:opacity-40">
              <RefreshCw size={16} className={pulling ? 'animate-spin' : ''} aria-hidden /> {pulling ? 'Syncing…' : 'Sync now'}
            </button>
          }
        >
          <Row label="Status">
            <SyncChip chip={sync.chip} />
          </Row>
          <Row label="Last sync">{lastSyncAt ? relativeTime(lastSyncAt) : 'Never'}</Row>
          <Row label="Live updates">{REALTIME_LABEL[realtime]}</Row>
          {pullError && <Row label="Last error">{pullError}</Row>}
          <Row label="Needs attention">{sync.counts.needsAttention}</Row>
          {missingTables.length > 0 && <Row label="Not synced yet">{missingTables.join(', ')} (backend pending)</Row>}
          <Row label="Server">{supabaseHost}</Row>
        </Section>

        <Section title="Account">
          <Row label="Signed in as">{email ?? '-'}</Row>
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

        <Section title="Phase 0 outbox test">
          <Row label="Test items queued">{devCount}</Row>
          <div className="grid grid-cols-2 gap-2 p-2">
            <Button onClick={() => void addTest()}>Queue test item</Button>
            <Button variant="secondary" onClick={() => void clearTests()}>
              Clear test items
            </Button>
          </div>
          <p className="px-4 pb-3 text-xs text-muted-foreground">Queue an item, force-stop the app or reboot, and reopen: the count should still be there.</p>
        </Section>
      </div>
    </div>
  );
}

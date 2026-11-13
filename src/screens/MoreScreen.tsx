import { useEffect, useState, type ReactNode } from 'react';
import { Moon, Sun, SunMoon } from 'lucide-react';
import { ScreenHeader } from '@/components/Placeholder';
import { SyncChip } from '@/components/SyncChip';
import { getLocalDb, type LocalDb } from '@/db';
import { discard, enqueue, listByStatus } from '@/db/outbox';
import { supabaseHost, supabaseProblem } from '@/lib/supabase';
import type { SyncStatus } from '@/sync/useSyncStatus';
import type { ThemePref } from '@/theme/theme';

/** Phase 0 only: entity name of the on-device outbox test rows. Remove with the dev section in Phase 2. */
const DEV_TEST_ENTITY = 'phase0_test';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-touch items-center justify-between gap-4 border-b px-4 py-2 last:border-b-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium break-all">{children}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      <div className="overflow-hidden rounded-xl border bg-card">{children}</div>
    </section>
  );
}

const THEMES: { id: ThemePref; label: string; Icon: typeof Sun }[] = [
  { id: 'system', label: 'System', Icon: SunMoon },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
];

export function MoreScreen({ sync, theme, onTheme }: { sync: SyncStatus; theme: ThemePref; onTheme: (t: ThemePref) => void }) {
  const [local, setLocal] = useState<LocalDb | null>(null);
  const [devCount, setDevCount] = useState(0);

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

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="More" right={<SyncChip chip={sync.chip} />} />
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <Section title="Sync">
          <Row label="Status"><SyncChip chip={sync.chip} /></Row>
          <Row label="Last sync">{sync.lastSyncAt ? new Date(sync.lastSyncAt).toLocaleString() : 'Never (sync arrives in Phase 1)'}</Row>
          <Row label="Needs attention">{sync.counts.needsAttention}</Row>
          <Row label="Supabase">{supabaseProblem ? `Not configured — ${supabaseProblem}` : `${supabaseHost} (not signed in)`}</Row>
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
            <button type="button" onClick={addTest} className="min-h-touch rounded-lg bg-primary text-sm font-semibold text-primary-foreground">
              Queue test item
            </button>
            <button type="button" onClick={clearTests} className="min-h-touch rounded-lg bg-secondary text-sm font-semibold text-secondary-foreground">
              Clear test items
            </button>
          </div>
          <p className="px-4 pb-3 text-xs text-muted-foreground">
            Queue an item, force-stop the app or reboot, and reopen: the count should still be there.
          </p>
        </Section>
      </div>
    </div>
  );
}

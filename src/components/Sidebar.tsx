import { usePresence } from '@/lib/usePresence';
import { useCallback, useEffect, useState } from 'react';
import {
  ChartColumn,
  ChevronRight,
  Clock,
  CloudCheck,
  Download,
  LogOut,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  SunMoon,
  TriangleAlert,
  Users,
  X,
  Bell,
  Inbox,
} from 'lucide-react';
import { Button, Row, Section } from '@/components/ui';
import { SyncChip } from '@/components/SyncChip';
import { getLocalDb, type LocalDb } from '@/db';
import { useData } from '@/data/store';
import { relativeTime } from '@/lib/format';
import { supabaseHost } from '@/lib/supabase';
import { useBackHandler } from '@/lib/backStack';
import * as cloud from '@/sync/cloud';
import { clearLocalData, stopSync, syncNow } from '@/sync/engine';
import type { SyncStatus } from '@/sync/useSyncStatus';
import type { ThemePref } from '@/theme/theme';
import { checkForUpdate, downloadUpdate, installUpdate, useUpdate, type UpdateState } from '@/update/updater';

export type SidebarPage = 'staff' | 'history' | 'revenue' | 'admin' | 'cloud-check' | 'needs-attention' | 'notifications' | 'requests' | 'reserve';

const THEMES: { id: ThemePref; label: string; Icon: typeof Sun }[] = [
  { id: 'system', label: 'System', Icon: SunMoon },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
];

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
  down: 'Down (polling every 60 s)',
};

function NavItem({
  icon,
  label,
  subtitle,
  badge,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  subtitle?: string;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[60px] w-full items-center gap-3 border-b border-border/50 px-5 text-left last:border-b-0 active:bg-secondary"
    >
      <span className="text-accent" aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{label}</span>
        {subtitle && <span className="block truncate text-sm text-muted-foreground">{subtitle}</span>}
      </span>
      {badge != null && badge > 0 && (
        <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-status-maintenance px-1.5 text-[11px] font-bold text-white">
          {badge}
        </span>
      )}
      <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
    </button>
  );
}

export function Sidebar({
  open,
  onClose,
  onNavigate,
  sync,
  theme,
  onTheme,
  email,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (page: SidebarPage) => void;
  sync: SyncStatus;
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  email: string | null;
}) {
  const [local, setLocal] = useState<LocalDb | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const { lastSyncAt, pulling, sending, pullError, sendError, realtime, missingTables, needsAttention, access } = useData();
  const busy = pulling || sending;
  const { mounted, closing } = usePresence(open, 200);

  const close = useCallback(() => onClose(), [onClose]);
  useBackHandler(open, close);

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

  const go = (page: SidebarPage) => {
    onClose();
    // Small delay so the sidebar close animation finishes
    setTimeout(() => onNavigate(page), 150);
  };

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Menu">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close menu"
        className="absolute inset-0 bg-black/40"
        onClick={close}
        style={{ animation: closing ? 'backdrop-fade-out 200ms ease-in both' : 'backdrop-fade 220ms ease-out both' }}
      />

      {/* Drawer from the right */}
      <div
        className="pb-safe relative ml-auto flex h-full w-[85vw] max-w-[360px] flex-col overflow-y-auto bg-background shadow-2xl"
        style={{ animation: closing ? 'drawer-out 200ms cubic-bezier(0.4, 0, 1, 1) both' : 'drawer-in 300ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-lg font-bold">Menu</div>
            <div className="truncate text-sm text-muted-foreground">{email ?? 'Not signed in'}</div>
            <div className="text-xs text-muted-foreground">App version {__APP_VERSION__}</div>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
            <X size={22} />
          </button>
        </div>

        <div className={`flex-1 space-y-4 p-4 ${closing ? '' : 'stagger'}`}>
          {/* Needs attention banner */}
          {needsAttention.length > 0 && (
            <button
              type="button"
              onClick={() => go('needs-attention')}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-status-maintenance/40 bg-status-maintenance/10 px-4 text-left"
            >
              <TriangleAlert size={20} className="text-status-maintenance" aria-hidden />
              <span className="flex-1 text-sm font-semibold">
                {needsAttention.length} change{needsAttention.length === 1 ? '' : 's'} need attention
              </span>
              <ChevronRight size={18} aria-hidden />
            </button>
          )}

          {/* Main navigation */}
          <div className="overflow-hidden rounded-xl border bg-card">
            <NavItem icon={<Users size={20} />} label="Staff" subtitle="Attendance, salary, advances" onClick={() => go('staff')} />
            <NavItem icon={<Settings size={20} />} label="Admin Controls" subtitle="Rates, staff management, settings" onClick={() => go('admin')} />
            <NavItem icon={<Clock size={20} />} label="History" subtitle="Past bookings and changes" onClick={() => go('history')} />
            <NavItem icon={<ChartColumn size={20} />} label="Revenue" subtitle="Daily, monthly, yearly earnings" onClick={() => go('revenue')} />
            <NavItem icon={<CloudCheck size={20} />} label="Cloud Check" subtitle="Phone vs cloud row counts" onClick={() => go('cloud-check')} />
            <NavItem icon={<Inbox size={20} />} label="Booking requests" subtitle="Reserve booking links and payments" onClick={() => go('requests')} />
            <NavItem icon={<Bell size={20} />} label="Notifications" subtitle="Arrivals, checkouts, new bookings" onClick={() => go('notifications')} />
          </div>

          {/* Sync status */}
          <Section
            title="Sync"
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
            {pullError && <Row label="Last error">{pullError}</Row>}
            {sendError && <Row label="Sending">{sendError}</Row>}
            <Row label="Waiting to send">{sync.counts.pending}</Row>
            {missingTables.length > 0 && <Row label="Not synced yet">{missingTables.join(', ')}</Row>}
            <Row label="Server">{supabaseHost}</Row>
          </Section>

          {/* Appearance */}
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

          {/* Account & device */}
          <Section title="Account">
            <Row label="Access">{ACCESS_LABEL[access] ?? access}</Row>
            <div className="p-2">
              <Button variant="outline" className="w-full" onClick={() => void signOut()} disabled={signingOut}>
                <LogOut size={18} aria-hidden /> {signingOut ? 'Signing out…' : 'Sign out'}
              </Button>
            </div>
          </Section>

          <Section title="Device">
            <Row label="App version">v{__APP_VERSION__}</Row>
            <UpdateRow />
            <Row label="Local database">
              {sync.dbError ? `Error: ${sync.dbError}` : local ? `v${local.schemaVersion}${local.db.persistent ? '' : ' (browser preview)'}` : 'Opening…'}
            </Row>
            <Row label="Device id">{local?.deviceId ?? '…'}</Row>
          </Section>
        </div>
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
    <div className="space-y-2 border-b border-border/60 p-2">
      <Button variant={status === 'available' || status === 'ready' ? 'primary' : 'outline'} className="w-full" disabled={busy} onClick={() => void action.run()}>
        <Download size={18} aria-hidden /> {busy ? UPDATE_TEXT[status] : action.label}
      </Button>
      {text && !busy && <p className="px-2 text-sm text-muted-foreground">{text}</p>}
    </div>
  );
}

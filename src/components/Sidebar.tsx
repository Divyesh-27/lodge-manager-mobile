import { usePresence } from '@/lib/usePresence';
import { useCallback } from 'react';
import {
  ChartColumn,
  ChevronRight,
  Clock,
  CloudCheck,
  Moon,
  Settings,
  ShoppingCart,
  Sun,
  SunMoon,
  TriangleAlert,
  Users,
  X,
  Bell,
  Inbox,
} from 'lucide-react';
import { Section } from '@/components/ui';
import { SyncChip } from '@/components/SyncChip';
import { useData } from '@/data/store';
import { relativeTime } from '@/lib/format';
import { useBackHandler } from '@/lib/backStack';
import { HOTEL } from '@/print/advanceReceipt';
import logoUrl from '@/print/assets/mauli-logo.png?url';
import type { SyncStatus } from '@/sync/useSyncStatus';
import type { ThemePref } from '@/theme/theme';
import { useUpdate } from '@/update/updater';

export type SidebarPage = 'profile' | 'purchase' | 'staff' | 'history' | 'revenue' | 'admin' | 'cloud-check' | 'needs-attention' | 'notifications' | 'requests' | 'reserve';

const THEMES: { id: ThemePref; label: string; Icon: typeof Sun }[] = [
  { id: 'system', label: 'System', Icon: SunMoon },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
];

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
  const { lastSyncAt, needsAttention } = useData();
  const update = useUpdate();
  const { mounted, closing } = usePresence(open, 200);

  const close = useCallback(() => onClose(), [onClose]);
  useBackHandler(open, close);

  const go = (page: SidebarPage) => {
    onClose();
    // Small delay so the sidebar close animation finishes
    setTimeout(() => onNavigate(page), 150);
  };

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="More">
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
          <div className="text-xl font-bold">More</div>
          <button type="button" onClick={close} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
            <X size={22} />
          </button>
        </div>

        <div className={`flex-1 space-y-4 p-4 ${closing ? '' : 'stagger'}`}>
          {/* Profile card: opens the profile page */}
          <button
            type="button"
            onClick={() => go('profile')}
            className="flex w-full items-center gap-3 rounded-2xl border bg-card p-4 text-left active:bg-secondary"
          >
            <img src={logoUrl} alt="" className="h-14 w-14 shrink-0 rounded-full bg-white object-contain p-0.5 shadow" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-lg font-bold">{HOTEL.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{email ?? 'Not signed in'}</span>
              <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                <SyncChip chip={sync.chip} />
                <span>v{__APP_VERSION__}{update.status === 'available' ? ' · update ready' : ''}</span>
              </span>
              <span className="block text-xs text-muted-foreground">Last sync {lastSyncAt ? relativeTime(lastSyncAt) : 'never'}</span>
            </span>
            <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
          </button>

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
            <NavItem icon={<ShoppingCart size={20} />} label="Purchase" subtitle="Stock, purchase bills, in / out" onClick={() => go('purchase')} />
            <NavItem icon={<Settings size={20} />} label="Admin Controls" subtitle="Rates, staff management, settings" onClick={() => go('admin')} />
            <NavItem icon={<Clock size={20} />} label="History" subtitle="Past bookings and changes" onClick={() => go('history')} />
            <NavItem icon={<ChartColumn size={20} />} label="Revenue" subtitle="Daily, monthly, yearly earnings" onClick={() => go('revenue')} />
            <NavItem icon={<CloudCheck size={20} />} label="Cloud Check" subtitle="Phone vs cloud row counts" onClick={() => go('cloud-check')} />
            <NavItem icon={<Inbox size={20} />} label="Booking requests" subtitle="Reserve booking links and payments" onClick={() => go('requests')} />
            <NavItem icon={<Bell size={20} />} label="Notifications" subtitle="Arrivals, checkouts, new bookings" onClick={() => go('notifications')} />
          </div>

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

        </div>
      </div>
    </div>
  );
}

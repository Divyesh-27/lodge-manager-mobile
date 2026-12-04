import { ChevronRight, Clock, DollarSign, Settings, Shield, Users } from 'lucide-react';
import { Section } from '@/components/ui';

function AdminItem({
  icon,
  label,
  subtitle,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  subtitle: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[60px] w-full items-center gap-3 border-b border-border/50 px-4 text-left last:border-b-0 active:bg-secondary disabled:opacity-50"
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/10 text-accent" aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{label}</span>
        <span className="block text-sm text-muted-foreground">{subtitle}</span>
      </span>
      <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
    </button>
  );
}

export function AdminScreen({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background" style={{ animation: 'slide-in-right 240ms cubic-bezier(0.22, 1, 0.36, 1) both' }}>
      {/* Header */}
      <div className="flex min-h-[56px] items-center gap-3 border-b px-4">
        <button type="button" onClick={onClose} className="flex h-12 w-12 items-center justify-center rounded-full text-lg font-semibold active:bg-secondary">
          ←
        </button>
        <h1 className="flex-1 text-lg font-bold">Admin Controls</h1>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <Section title="Rates & Pricing">
          <div className="overflow-hidden rounded-xl border bg-card">
            <AdminItem
              icon={<DollarSign size={20} />}
              label="Seasonal Rates"
              subtitle="Set room rates for Normal, Summer, Diwali, Navratri"
              disabled
              onClick={() => {/* TODO: open rate modes editor */}}
            />
            <AdminItem
              icon={<Clock size={20} />}
              label="Rate Periods"
              subtitle="Configure date ranges for each season"
              disabled
              onClick={() => {/* TODO: open rate periods */}}
            />
          </div>
          <p className="mt-2 px-2 text-xs text-muted-foreground">
            Rate modes are synced from the desktop app. Editing will be available soon.
          </p>
        </Section>

        <Section title="Staff Management">
          <div className="overflow-hidden rounded-xl border bg-card">
            <AdminItem
              icon={<Users size={20} />}
              label="Employees"
              subtitle="Manage staff, roles, and joining dates"
              disabled
              onClick={() => {/* TODO: open employee management */}}
            />
            <AdminItem
              icon={<Shield size={20} />}
              label="Staff Allowlist"
              subtitle="Control who can access the mobile app"
              disabled
              onClick={() => {/* TODO: open allowlist */}}
            />
          </div>
          <p className="mt-2 px-2 text-xs text-muted-foreground">
            Staff management is synced from the desktop. Full mobile editing coming soon.
          </p>
        </Section>

        <Section title="App Settings">
          <div className="overflow-hidden rounded-xl border bg-card">
            <AdminItem
              icon={<Settings size={20} />}
              label="Invoice Settings"
              subtitle="Hotel name, address, GST number for bills"
              disabled
              onClick={() => {/* TODO: open invoice settings */}}
            />
          </div>
        </Section>
      </div>
    </div>
  );
}

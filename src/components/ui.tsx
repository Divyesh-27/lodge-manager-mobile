import { usePresence } from '@/lib/usePresence';
import { useSwipeToClose } from '@/lib/motion';
import { useCallback, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useBackHandler } from '@/lib/backStack';
import type { RoomDayState } from '@/utils/roomDayStatus';

// ---------- buttons ----------

type Variant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-accent-foreground active:opacity-90',
  secondary: 'bg-secondary text-secondary-foreground active:bg-secondary/80',
  outline: 'border border-border bg-card text-foreground active:bg-secondary',
  danger: 'bg-destructive text-destructive-foreground active:opacity-90',
  ghost: 'text-foreground active:bg-secondary',
};

export function Button({
  variant = 'primary',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-touch min-w-touch items-center justify-center gap-2 rounded-lg px-4 text-base font-semibold transition-opacity disabled:opacity-40 ${VARIANT[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/** A large sheet option: icon, title and a one-line description, all within thumb reach. */
export function SheetOption({
  icon,
  title,
  description,
  disabled,
  onClick,
  tone = 'default',
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  disabled?: boolean;
  onClick: () => void;
  tone?: 'default' | 'muted';
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`press-scale flex min-h-[64px] w-full items-center gap-4 rounded-xl border px-4 py-3 text-left active:bg-secondary disabled:opacity-50 ${
        tone === 'muted' ? 'border-transparent bg-secondary/60' : 'border-border bg-card'
      }`}
    >
      <span className="text-accent" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{title}</span>
        {description && <span className="block text-sm text-muted-foreground">{description}</span>}
      </span>
    </button>
  );
}

// ---------- bottom sheet ----------

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const close = useCallback(() => onClose(), [onClose]);
  useBackHandler(open, close);
  const { mounted, closing } = usePresence(open, 200);
  const panel = useSwipeToClose(close);
  if (!mounted) return null;
  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/40"
        onClick={close}
        style={{ animation: closing ? 'backdrop-fade-out 200ms ease-in both' : 'backdrop-fade 180ms ease-out both' }}
      />
      <div
        ref={panel}
        className="pb-safe relative max-h-[85vh] overflow-y-auto overscroll-contain rounded-t-3xl bg-background shadow-2xl"
        style={{ animation: closing ? 'sheet-slide-down 200ms cubic-bezier(0.4, 0, 1, 1) both' : 'sheet-spring-up 420ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
      >
        <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-muted/60" aria-hidden />
        <div className="flex items-center justify-between px-4 pt-2">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={close} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary press-scale">
            <X size={22} />
          </button>
        </div>
        <div className={`space-y-3 p-4 ${closing ? '' : 'stagger'}`}>{children}</div>
      </div>
    </div>
  );
}

// ---------- status ----------

export const STATE_LABEL: Record<RoomDayState | 'cleaning', string> = {
  free: 'Free',
  reserved: 'Reserved',
  occupied: 'Occupied',
  maintenance: 'Maintenance',
  cleaning: 'Cleaning',
};

export const STATE_BG: Record<RoomDayState | 'cleaning', string> = {
  free: 'bg-status-available',
  reserved: 'bg-status-reserved',
  occupied: 'bg-status-occupied',
  maintenance: 'bg-status-maintenance',
  cleaning: 'bg-status-cleaning',
};

export const STATE_TEXT: Record<RoomDayState | 'cleaning', string> = {
  free: 'text-status-available',
  reserved: 'text-status-reserved',
  occupied: 'text-status-occupied',
  maintenance: 'text-status-maintenance',
  cleaning: 'text-status-cleaning',
};

export function StatusPill({ state }: { state: RoomDayState | 'cleaning' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white ${STATE_BG[state]}`}>
      {STATE_LABEL[state]}
    </span>
  );
}

// ---------- layout ----------

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="reveal">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
        {action}
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">{children}</div>
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-touch items-center justify-between gap-4 border-b px-4 py-2 last:border-b-0">
      <span className="shrink-0 text-sm text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right text-sm font-medium break-words">{children}</span>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">{children}</div>;
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return (
    <div
      className={`rounded-xl border px-4 py-3 text-sm ${
        tone === 'warn' ? 'border-status-maintenance/40 bg-status-maintenance/10' : 'border-border bg-secondary/60 text-muted-foreground'
      }`}
    >
      {children}
    </div>
  );
}
